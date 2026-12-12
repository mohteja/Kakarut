/**
 * Pelapor dokumen ZATCA (reporting) — berjalan di latar.
 *
 * Faktur sederhana DITERBITKAN dulu ke pembeli, lalu dilaporkan ke ZATCA
 * paling lambat 24 jam. Kasir tidak menunggu ZATCA: bila Fatoora mati,
 * penjualan tetap jalan dan antreannya terkirim sendiri begitu tersambung.
 *
 * Aturan hasil:
 *   200 / 202 tanpa galat → dilaporkan (peringatan ZATCA disimpan untuk dilihat)
 *   409                   → sudah pernah dilaporkan (kiriman ulang) → dilaporkan
 *   400 / galat validasi  → ditolak; mengulang tak mengubah hasil, tampilkan
 *                           ke pemilik. Dokumen BERIKUTNYA tetap dikirim.
 *   401 / 403             → kredensial unit ditolak: catat di unit, tahan
 *                           seluruh antrean unit itu, coba lagi nanti. Jalan
 *                           pulihnya: pemilik memperbarui sertifikat unit
 *                           (`POST /zatca/unit/:branchId/perbarui`), yang
 *                           sekaligus melepas tahanan antrean ini
 *   429, 5xx, jaringan    → coba lagi dengan jeda yang makin panjang
 *
 * Per unit dikirim BERURUTAN menurut ICV — urutan lapor = urutan terbit:
 * dokumen yang sedang ditunda menahan penerusnya (lihat `klaim`).
 */
import { and, asc, eq, gt, inArray, lt, lte, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../db/client";
import { zatcaDokumen, zatcaUnit } from "../../db/schema";
import { bacaHasilDokumen, bukaZatca, panggilZatca, ringkasGalat, zatcaTersedia, type KredZatca } from "./klien";

const SEKALI_AMBIL = 25;
/** Lama sebuah dokumen dipegang satu pelapor sebelum boleh diambil lagi. */
export const SEWA_MS = 90_000;
const JEDA_KRED_DITOLAK_MS = 15 * 60_000;

/** 30 dtk, 1 mnt, 2 mnt, … dibatasi 1 jam — jauh di dalam tenggat 24 jam. */
export function jedaLaporLagi(percobaan: number): number {
  return Math.min(60 * 60_000, 30_000 * 2 ** Math.max(0, Math.min(percobaan - 1, 10)));
}

type Baris = { id: string; companyId: string; unitId: string; hash: string; xml: string; percobaan: number; icv: number };

async function klaim(): Promise<Baris[]> {
  return db.transaction(async (tx) => {
    // Lintas perusahaan dengan sengaja: ini antrean sistem. Tiap dokumen tetap
    // dikirim dengan kredensial unitnya sendiri.
    // URUTAN LAPOR = URUTAN TERBIT: dokumen tak diambil selama unitnya masih
    // punya dokumen ber-ICV lebih kecil yang menunggu (sedang ditunda, atau
    // sedang dipegang pekerja lain). Yang DITOLAK tidak menahan penerusnya.
    const lebihAwal = alias(zatcaDokumen, "lebih_awal");
    const rows = await tx
      .select({ id: zatcaDokumen.id })
      .from(zatcaDokumen)
      .where(
        and(
          eq(zatcaDokumen.status, "menunggu"),
          lte(zatcaDokumen.cobaLagi, new Date()),
          notExists(
            tx
              .select({ id: lebihAwal.id })
              .from(lebihAwal)
              .where(
                and(
                  eq(lebihAwal.unitId, zatcaDokumen.unitId),
                  eq(lebihAwal.status, "menunggu"),
                  lt(lebihAwal.icv, zatcaDokumen.icv),
                  gt(lebihAwal.cobaLagi, new Date()),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(zatcaDokumen.terbit), asc(zatcaDokumen.icv), asc(zatcaDokumen.id))
      .limit(SEKALI_AMBIL)
      .for("update", { skipLocked: true });
    if (!rows.length) return [];
    // Baris-baris ini sedang dipegang FOR UPDATE oleh transaksi ini; sewa
    // (coba_lagi maju) yang membuatnya tak diambil pekerja lain sesudah commit.
    const diklaim = await tx
      .update(zatcaDokumen)
      .set({ cobaLagi: new Date(Date.now() + SEWA_MS), percobaan: sql`${zatcaDokumen.percobaan} + 1` })
      .where(inArray(zatcaDokumen.id, rows.map((r) => r.id)))
      .returning({
        id: zatcaDokumen.id,
        companyId: zatcaDokumen.companyId,
        unitId: zatcaDokumen.unitId,
        hash: zatcaDokumen.hash,
        xml: zatcaDokumen.xml,
        percobaan: zatcaDokumen.percobaan,
        icv: zatcaDokumen.icv,
      });
    if (!diklaim.length) return [];
    return diklaim;
  });
}

type Hasil = "lanjut" | "berhenti";
const milik = (b: Baris) => and(eq(zatcaDokumen.id, b.id), eq(zatcaDokumen.companyId, b.companyId));

async function tunda(b: Baris, galat: string, jedaMs: number) {
  await db.update(zatcaDokumen).set({ galat, cobaLagi: new Date(Date.now() + jedaMs) }).where(milik(b));
}

async function laporSatu(kred: KredZatca, b: Baris): Promise<Hasil> {
  let balasan;
  try {
    balasan = await panggilZatca(
      "/invoices/reporting/single",
      { invoiceHash: b.hash, uuid: b.id, invoice: Buffer.from(b.xml, "utf8").toString("base64") },
      { kred, laporan: true },
    );
  } catch {
    await tunda(b, "ZATCA belum dapat dihubungi", jedaLaporLagi(b.percobaan));
    return "berhenti";
  }
  const { status } = balasan;
  if (status === 401 || status === 403) {
    await db
      .update(zatcaUnit)
      .set({ galat: "Kredensial unit ditolak ZATCA. Faktur tetap terbit dan antre untuk dilaporkan. Perbarui sertifikat unit ini dengan OTP baru dari portal Fatoora.", galatPada: new Date() })
      .where(and(eq(zatcaUnit.id, b.unitId), eq(zatcaUnit.companyId, b.companyId)));
    // Salahnya di kredensial, bukan di dokumennya: seluruh antrean unit ditahan.
    await db
      .update(zatcaDokumen)
      .set({ cobaLagi: new Date(Date.now() + JEDA_KRED_DITOLAK_MS) })
      .where(and(eq(zatcaDokumen.unitId, b.unitId), eq(zatcaDokumen.companyId, b.companyId), eq(zatcaDokumen.status, "menunggu")));
    return "berhenti";
  }
  if (status === 429 || status >= 500) {
    await tunda(b, ringkasGalat(balasan) || `ZATCA membalas ${status}`, jedaLaporLagi(b.percobaan));
    return "berhenti";
  }
  const hasil = bacaHasilDokumen(balasan);
  if (hasil.diterima) {
    await db
      .update(zatcaDokumen)
      .set({ status: "dilaporkan", dilaporkan: new Date(), galat: null, catatan: hasil.peringatan.length ? hasil.peringatan : null })
      .where(milik(b));
    await db
      .update(zatcaUnit)
      .set({ galat: null, galatPada: null })
      .where(and(eq(zatcaUnit.id, b.unitId), eq(zatcaUnit.companyId, b.companyId)));
    return "lanjut";
  }
  await db
    .update(zatcaDokumen)
    .set({
      status: "ditolak",
      galat: ringkasGalat(balasan) || `Ditolak ZATCA (${status})`,
      catatan: [...hasil.galat, ...hasil.peringatan].slice(0, 20),
    })
    .where(milik(b));
  return "lanjut";
}

/** Satu putaran. Dipulangkan jumlah yang diklaim (untuk uji dan pemicu manual). */
export async function laporkanDokumenZatca(): Promise<number> {
  if (!zatcaTersedia()) return 0;
  const baris = await klaim();
  const perUnit = new Map<string, Baris[]>();
  for (const b of baris) perUnit.set(b.unitId, [...(perUnit.get(b.unitId) ?? []), b]);

  await Promise.all(
    [...perUnit].map(async ([unitId, punya]) => {
      const [u] = await db
        .select({ companyId: zatcaUnit.companyId, branchId: zatcaUnit.branchId, sertifikat: zatcaUnit.sertifikat, rahasia: zatcaUnit.rahasia })
        .from(zatcaUnit)
        .where(and(eq(zatcaUnit.id, unitId), eq(zatcaUnit.companyId, punya[0].companyId)));
      if (!u?.sertifikat || !u.rahasia) return;
      let kred: KredZatca;
      try {
        kred = { token: u.sertifikat, rahasia: bukaZatca(u.companyId, u.branchId, "rahasia", u.rahasia) };
      } catch {
        await db
          .update(zatcaUnit)
          .set({ galat: "Rahasia unit tidak dapat dibuka di server ini. Faktur tetap terbit dan antre untuk dilaporkan; hubungi pengelola Terakasir.", galatPada: new Date() })
          .where(and(eq(zatcaUnit.id, unitId), eq(zatcaUnit.companyId, u.companyId)));
        return;
      }
      for (const b of punya.sort((a, c) => a.icv - c.icv)) {
        if ((await laporSatu(kred, b)) === "berhenti") break;
      }
    }),
  );
  return baris.length;
}

export function jadwalkanLaporZatca() {
  if (!zatcaTersedia()) return;
  let berjalan = false;
  setInterval(async () => {
    if (berjalan) return;
    berjalan = true;
    try {
      await laporkanDokumenZatca();
    } catch {
      console.warn("Antrean ZATCA belum dapat diperiksa");
    } finally {
      berjalan = false;
    }
  }, 5000).unref();
}
