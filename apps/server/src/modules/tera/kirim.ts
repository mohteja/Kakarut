/**
 * Pengirim antrean keluar ke TeraKuntansi.
 *
 * Berjalan di latar, terpisah dari kasir: penjualan TIDAK menunggu
 * TeraKuntansi. Kalau TeraKuntansi mati seharian, kasir tetap berjualan dan
 * antreannya terkirim sendiri begitu tersambung lagi.
 *
 * Aturan hasil:
 *   2xx                → terkirim (simpan status buku: dibukukan / ditahan).
 *                        Yang DITAHAN ditanyakan lagi tiap jam dengan id yang
 *                        sama: TeraKuntansi mencoba membukukannya lagi dan
 *                        menjawab keadaan terkininya, jadi layar di sini tidak
 *                        terus berkata "ditahan" sesudah dibereskan di sana
 *   409, 422           → ditolak permanen; mengulang tidak akan mengubah hasil,
 *                        jadi berhenti dan tampilkan ke pemilik
 *   401, 403           → kunci dicabut/salah: tandai sambungannya, tahan
 *                        seluruh antrean perusahaan itu, coba lagi nanti
 *   429, 5xx, jaringan → coba lagi dengan jeda yang makin panjang
 */
import { and, asc, eq, inArray, lte, or, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { antreanTera, sambunganTera } from "../../db/schema";
import { balasanKejadian, bukaKunci, panggilTera, pesanGalat, teraTersedia } from "./klien";

const SEKALI_AMBIL = 25;
/** Sewa klaim: baris yang prosesnya mati di tengah jalan muncul lagi sesudah ini. */
const SEWA_MS = 60_000;
const JEDA_KUNCI_DITOLAK_MS = 15 * 60_000;
export const JEDA_PERIKSA_DITAHAN_MS = 60 * 60_000;

/** Kejadian yang sudah sampai tetapi masih ditahan di buku TeraKuntansi. */
export const masihDitahan = sql`(${antreanTera.status} = 'terkirim' AND ${antreanTera.balasan}->>'status' = 'held')`;

/** 30 dtk, 1 mnt, 2 mnt, … dibatasi 1 jam. */
export function jedaCobaLagi(percobaan: number): number {
  return Math.min(60 * 60_000, 30_000 * 2 ** Math.max(0, Math.min(percobaan - 1, 10)));
}

type Baris = { id: string; companyId: string; isi: unknown; percobaan: number };

async function klaim(): Promise<Baris[]> {
  return db.transaction(async (tx) => {
    // Lintas perusahaan dengan sengaja: ini antrean sistem, bukan permintaan
    // pengguna. Tiap baris tetap diproses dengan kunci perusahaannya sendiri.
    const rows = await tx
      .select({ id: antreanTera.id })
      .from(antreanTera)
      .where(and(or(eq(antreanTera.status, "menunggu"), masihDitahan), lte(antreanTera.cobaLagi, new Date())))
      // Yang belum pernah sampai selalu didahulukan; pemeriksaan ulang yang
      // ditahan tidak boleh menunda penjualan baru.
      .orderBy(asc(antreanTera.status), asc(antreanTera.dibuat), asc(antreanTera.urutan), asc(antreanTera.id))
      .limit(SEKALI_AMBIL)
      .for("update", { skipLocked: true });
    if (!rows.length) return [];
    const diklaim = await tx
      .update(antreanTera)
      .set({ cobaLagi: new Date(Date.now() + SEWA_MS), percobaan: sql`${antreanTera.percobaan} + 1` })
      .where(inArray(antreanTera.id, rows.map((r) => r.id)))
      .returning({
        id: antreanTera.id,
        companyId: antreanTera.companyId,
        isi: antreanTera.isi,
        percobaan: antreanTera.percobaan,
      });
    if (!diklaim.length) return [];
    // UPDATE … RETURNING tidak menjamin urutan; urutan kirim = urutan klaim.
    const posisi = new Map(rows.map((r, i) => [r.id, i]));
    return diklaim.sort((a, b) => posisi.get(a.id)! - posisi.get(b.id)!);
  });
}

type Hasil = "lanjut" | "berhenti";

async function kirimSatu(kunci: string, b: Baris): Promise<Hasil> {
  let balasan;
  try {
    balasan = await panggilTera(kunci, "/api/kasir/v1/events", { event_id: b.id, ...(b.isi as object) });
  } catch {
    await tunda(b, "TeraKuntansi belum dapat dihubungi", jedaCobaLagi(b.percobaan));
    return "berhenti";
  }
  const { status, isi } = balasan;
  if (status >= 200 && status < 300) {
    const hasil = balasanKejadian.safeParse(isi);
    if (!hasil.success) {
      await tunda(b, "Balasan TeraKuntansi tidak dikenali", jedaCobaLagi(b.percobaan));
      return "berhenti";
    }
    await db
      .update(antreanTera)
      .set({
        status: "terkirim",
        terkirim: new Date(),
        galat: null,
        // Hanya berarti bagi yang ditahan: kapan ditanyakan lagi.
        cobaLagi: new Date(Date.now() + JEDA_PERIKSA_DITAHAN_MS),
        balasan: {
          status: hasil.data.status,
          jurnal: hasil.data.journal_number ?? null,
          alasan: hasil.data.reason ?? null,
        },
      })
      .where(and(eq(antreanTera.id, b.id), eq(antreanTera.companyId, b.companyId)));
    await db
      .update(sambunganTera)
      .set({ terakhirSukses: new Date(), galat: null, galatPada: null })
      .where(eq(sambunganTera.companyId, b.companyId));
    return "lanjut";
  }
  if (status === 409 || status === 422) {
    await db
      .update(antreanTera)
      .set({ status: "ditolak", galat: pesanGalat(isi) || `Ditolak TeraKuntansi (${status})` })
      .where(and(eq(antreanTera.id, b.id), eq(antreanTera.companyId, b.companyId)));
    return "lanjut";
  }
  if (status === 401 || status === 403) {
    await catatGalatSambungan(b.companyId, "Kunci sambungan ditolak TeraKuntansi. Buat kunci baru lalu sambungkan ulang.");
    // Semua yang menunggu milik perusahaan ini ikut ditahan — tanpa menambah
    // hitungan percobaannya; salahnya di kunci, bukan di kejadiannya.
    await db
      .update(antreanTera)
      .set({ cobaLagi: new Date(Date.now() + JEDA_KUNCI_DITOLAK_MS) })
      .where(and(eq(antreanTera.companyId, b.companyId), eq(antreanTera.status, "menunggu")));
    return "berhenti";
  }
  await tunda(b, pesanGalat(isi) || `TeraKuntansi membalas ${status}`, jedaCobaLagi(b.percobaan));
  return "berhenti";
}

/** Keterangan gangguan di tingkat sambungan — yang dibaca pemilik di layar setelan. */
async function catatGalatSambungan(companyId: string, galat: string) {
  await db
    .update(sambunganTera)
    .set({ galat, galatPada: new Date() })
    .where(eq(sambunganTera.companyId, companyId));
}

async function tunda(b: Baris, galat: string, jedaMs: number) {
  await db
    .update(antreanTera)
    .set({ galat, cobaLagi: new Date(Date.now() + jedaMs) })
    .where(and(eq(antreanTera.id, b.id), eq(antreanTera.companyId, b.companyId)));
}

/** Satu putaran. Dipulangkan jumlah yang diklaim (untuk uji dan pemicu manual). */
export async function kirimAntreanTera(): Promise<number> {
  if (!teraTersedia()) return 0;
  const baris = await klaim();
  const perPerusahaan = new Map<string, Baris[]>();
  for (const b of baris) perPerusahaan.set(b.companyId, [...(perPerusahaan.get(b.companyId) ?? []), b]);

  await Promise.all(
    [...perPerusahaan].map(async ([companyId, punya]) => {
      const [s] = await db
        .select({ kunci: sambunganTera.kunci })
        .from(sambunganTera)
        .where(eq(sambunganTera.companyId, companyId));
      // Sambungan diputus sesudah baris diklaim: tidak ada kunci, tidak dikirim.
      if (!s) return;
      let kunci: string;
      try {
        kunci = bukaKunci(companyId, s.kunci);
      } catch {
        await catatGalatSambungan(companyId, "Kunci tersimpan tidak dapat dibuka. Sambungkan ulang.");
        return;
      }
      // Berurutan per perusahaan: kejadian satu nota tiba sesuai urutannya,
      // dan gangguan pertama menghentikan sisanya (tak membakar percobaan).
      for (const b of punya) {
        if ((await kirimSatu(kunci, b)) === "berhenti") break;
      }
    }),
  );
  return baris.length;
}

export function jadwalkanKirimTera() {
  if (!teraTersedia()) return;
  let berjalan = false;
  setInterval(async () => {
    if (berjalan) return;
    berjalan = true;
    try {
      await kirimAntreanTera();
    } catch {
      console.warn("Antrean TeraKuntansi belum dapat diperiksa");
    } finally {
      berjalan = false;
    }
  }, 5000).unref();
}
