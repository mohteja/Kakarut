import { and, eq, lt, or, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../../db/client";
import { syncCommands } from "../../db/schema";

/**
 * Ledger idempotensi BERSAMA dengan /api/sync — kunci `(company_id, client_ref)`.
 *
 * Endpoint ONLINE (penjualan/absensi) memakai ledger yang sama supaya retry —
 * baik retry online maupun antrean yang jatuh ke /sync setelah `receiveTimeout`
 * — mengenali perintah yang SUDAH sukses dan tidak menggandakannya. `/sync`
 * sendiri sudah membaca ledger ini lebih dulu, jadi begitu jalur online mencatat
 * di sini, retry lewat /sync otomatis membalas `sudah_ada`.
 */

/**
 * Field `client_ref` opsional (UUID v4 dari perangkat). Kosong/absen → diabaikan
 * (perilaku lama untuk klien tanpa field ini tidak berubah).
 */
export const clientRefField = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().uuid().optional(),
);

/** Field `device_id` opsional (metadata ledger, tidak wajib). */
export const deviceIdField = z.string().trim().max(200).nullish();

/**
 * Hasil SUKSES yang sudah tercatat untuk `client_ref` ini, atau `null` bila belum
 * pernah ada. Membungkus dalam objek supaya "ada tapi hasilJson null" tetap
 * dikenali sebagai HIT (jangan sampai dieksekusi ulang).
 */
export async function cariHasilIdempoten(
  companyId: string,
  clientRef: string,
): Promise<{ hasilJson: unknown } | null> {
  const [ada] = await db
    .select({ status: syncCommands.status, hasilJson: syncCommands.hasilJson })
    .from(syncCommands)
    .where(and(eq(syncCommands.companyId, companyId), eq(syncCommands.clientRef, clientRef)));
  return ada && ada.status === "ok" ? { hasilJson: ada.hasilJson ?? null } : null;
}

/**
 * Catat hasil SUKSES jalur online ke ledger bersama. Idempoten via unique index
 * `(company_id, client_ref)` + `onConflictDoNothing` (aman bila ada balapan/retry).
 */
export async function catatHasilIdempoten(p: {
  companyId: string;
  clientRef: string;
  userId: string;
  deviceId?: string | null;
  tipe: string;
  hasilJson: unknown;
  kode?: number;
}): Promise<void> {
  await db
    .insert(syncCommands)
    .values({
      companyId: p.companyId,
      clientRef: p.clientRef,
      deviceId: p.deviceId ?? null,
      userId: p.userId,
      tipe: p.tipe,
      waktu: new Date(),
      status: "ok",
      kode: p.kode ?? 201,
      hasilJson: p.hasilJson as object,
    })
    .onConflictDoNothing();
}

/**
 * Status ledger untuk perintah yang SEDANG dieksekusi — baris dipesan sebelum
 * eksekusi dimulai, lalu ditutup jadi 'ok' (atau dilepas lagi) setelahnya.
 */
export const BERJALAN = "berjalan";

/**
 * Klaim yang lebih tua dari ini dianggap ditinggalkan (proses mati / di-deploy
 * ulang di tengah jalan) dan boleh diambil alih. Harus JAUH lebih lama daripada
 * satu permintaan terpanjang — kalau terlalu pendek, retry sah bisa merebut
 * klaim yang sebenarnya masih berjalan dan justru menggandakan yang dijaga.
 */
export const KLAIM_BASI_MENIT = 15;

/**
 * DITAHAN, bukan ditolak: pengirimnya diminta menegaskan dengan mengirim
 * `client_ref` yang sama sekali lagi (pembayaran kembar, `penjualan/kembar.ts`).
 * `titipan` disimpan di ledger dan diserahkan ke percobaan berikutnya itu.
 */
export class Ditahan extends HTTPException {
  constructor(
    status: 400 | 409,
    message: string,
    readonly sebab: string,
    readonly titipan: object,
  ) {
    super(status, { message });
  }
}

/**
 * Baris ledger yang sedang ditahan. Statusnya tetap 'gagal': jalur online memang
 * mengambil alih baris 'gagal', dan server versi lama yang membacanya tidak
 * mengiranya sukses. `/sync` memeriksa syarat ini sendiri, sebab di sana 'gagal'
 * biasanya diputar ulang.
 */
export const DITAHAN = and(
  eq(syncCommands.status, "gagal"),
  sql`${syncCommands.hasilJson} -> 'tahan' IS NOT NULL`,
)!;

/** Titipan sebuah baris ledger yang sedang ditahan; `null` bila bukan. */
export function titipanTahan(baris: { status: string; hasilJson: unknown } | undefined): unknown {
  return baris?.status === "gagal" ? ((baris.hasilJson as { tahan?: unknown } | null)?.tahan ?? null) : null;
}

/**
 * Penolakan "perintahmu sedang dikerjakan permintaan lain".
 *
 * `sebab` dipasang sebagai PROPERTI, bukan `cause`: `app.onError` membacanya
 * lewat `(err as { sebab?: string }).sebab` dan hanya properti itu yang sampai
 * ke badan respons — sama seperti `PenjualanGagal`. Sebabnya sengaja sama
 * dengan yang dipakai `/sync` supaya klien offline mengenalinya tanpa
 * mencocokkan teks pesan.
 *
 * Kode 409 (bukan 4xx lain) juga disengaja: mobile memperlakukan kode ≥ 400
 * sebagai BELUM selesai, jadi perintahnya tetap di antrean dan terkirim lagi
 * pada tick berikutnya — tepat yang diinginkan.
 */
export class SedangDiproses extends HTTPException {
  readonly sebab = "sedang_diproses";
  constructor() {
    super(409, { message: "Perintah ini sedang diproses — coba lagi sebentar lagi" });
  }
}

/**
 * KLAIM ATOMIK sebelum eksekusi — bukan sekadar "periksa dulu".
 *
 * `cariHasilIdempoten` (SELECT) hanyalah jalur cepat. Ia TIDAK menjaga apa pun
 * dari eksekusi ganda: dua permintaan ber-`client_ref` sama yang datang
 * bersamaan sama-sama melihat ledger kosong, sama-sama menjalankan perintahnya,
 * lalu yang kedua kalah di unique index dan hasilnya DIBUANG diam-diam oleh
 * `onConflictDoNothing`. Ledger terlihat rapi satu baris; penjualannya dua.
 *
 * `/sync` sudah dijaga begini sejak lama. TUJUH jalur ONLINE memakai pola
 * SELECT-lalu-eksekusi-lalu-INSERT itu — penjualan, refund, absensi (×2),
 * opname, transfer, rencana — jadi lubangnya terbuka di ketujuhnya. Semuanya
 * kini lewat fungsi ini, dan alasannya dibagi (bukan disalin) supaya jalur
 * KEDELAPAN yang muncul kelak tidak bisa lagi lupa memakainya.
 *
 * `cariHasilIdempoten`/`catatHasilIdempoten` sengaja DIPERTAHANKAN sebagai
 * ekspor: `/sync` masih memakainya untuk membaca ledger dan menyimpan
 * penolakan sebagai 'gagal' — kontrak yang memang berbeda (lihat di bawah).
 * Yang tak boleh lagi adalah memakai keduanya sebagai penjaga jalur online.
 *
 * Kontrak "lepas saat gagal" DISENGAJA dan berbeda dari `/sync`:
 * `/sync` menyimpan penolakan sebagai 'gagal' agar mobile mendapat sebab yang
 * sama tanpa mengeksekusi ulang. Jalur online tidak boleh begitu — web menahan
 * `client_ref` yang SAMA selama pesanannya masih yang itu (`kunciPesanan` di
 * `lib/idempoten.ts`-nya web). Kalau penolakan disimpan dan diputar ulang,
 * kasir yang ditolak karena stok kurang lalu memperbaiki keranjangnya akan
 * mendapat penolakan lama itu SELAMANYA. Maka bila `jalankan` melempar,
 * barisnya DILEPAS: perintahnya memang tidak berefek (transaksinya rollback),
 * dan percobaan berikutnya berhak dieksekusi sungguhan.
 *
 * Satu pengecualian, dan itu pun tidak diputar ulang: `Ditahan` meninggalkan
 * titipannya, dan percobaan berikutnya dieksekusi sambil membacanya.
 */
export async function denganKlaimIdempoten<T>(
  p: {
    companyId: string;
    /** Tanpa ini idempotensi dimatikan — `jalankan` dieksekusi apa adanya. */
    clientRef?: string;
    userId: string;
    deviceId?: string | null;
    tipe: string;
  },
  /** `titipan` hanya ada bila `client_ref` ini sedang ditahan (lihat `Ditahan`). */
  jalankan: (titipan?: unknown) => Promise<T>,
): Promise<{ data: T; baru: boolean }> {
  const { companyId, clientRef } = p;
  if (!clientRef) return { data: await jalankan(), baru: true };

  const kunci = and(eq(syncCommands.companyId, companyId), eq(syncCommands.clientRef, clientRef));

  // Jalur cepat: sudah pernah SUKSES → putar ulang hasilnya, jangan eksekusi.
  const [ada] = await db
    .select({ status: syncCommands.status, hasilJson: syncCommands.hasilJson })
    .from(syncCommands)
    .where(kunci);
  if (ada?.status === "ok") return { data: ada.hasilJson as T, baru: false };

  const sekarang = Date.now();
  const [klaim] = await db
    .insert(syncCommands)
    .values({
      companyId,
      clientRef,
      deviceId: p.deviceId ?? null,
      userId: p.userId,
      tipe: p.tipe,
      waktu: new Date(),
      status: BERJALAN,
      kode: 0,
    })
    .onConflictDoNothing()
    .returning({ id: syncCommands.id });

  if (!klaim) {
    /*
     * Kalah klaim. Tiga kemungkinan; hanya dua yang boleh dieksekusi:
     *   - baris 'gagal' dari `/sync` → boleh diambil alih. Jalur online memang
     *     selalu mengeksekusi ulang percobaan yang ditolak (perilaku lama
     *     `cariHasilIdempoten`, yang memulangkan null untuk status 'gagal');
     *   - klaim 'berjalan' yang BASI, pengeklaimnya mati sebelum menutup
     *     barisnya → boleh diambil alih sesudah `KLAIM_BASI_MENIT`;
     *   - klaim 'berjalan' yang masih segar → JANGAN sentuh, ini justru yang
     *     dijaga. Suruh klien coba lagi sebentar lagi.
     *
     * UPDATE bersyarat, bukan baca-lalu-tulis: dua pengambil-alih yang datang
     * bersamaan pun tetap hanya satu yang mendapat barisnya.
     */
    const [rebut] = await db
      .update(syncCommands)
      .set({ status: BERJALAN, kode: 0, hasilJson: null, createdAt: new Date() })
      .where(
        and(
          kunci,
          or(
            eq(syncCommands.status, "gagal"),
            and(
              eq(syncCommands.status, BERJALAN),
              lt(syncCommands.createdAt, new Date(sekarang - KLAIM_BASI_MENIT * 60_000)),
            ),
          ),
        ),
      )
      .returning({ id: syncCommands.id });
    if (!rebut) {
      /*
       * SENGAJA tidak disimpan sebagai 'gagal': ini bukan penolakan
       * perintahnya, cuma "sedang dikerjakan". Menyimpannya akan membekukan
       * perintah yang sebenarnya sedang sukses. Sebab `sedang_diproses` sama
       * dengan yang dipakai `/sync`, jadi klien offline mengenalinya.
       */
      throw new SedangDiproses();
    }
  }

  let data: T;
  try {
    data = await jalankan(titipanTahan(ada));
  } catch (e) {
    if (e instanceof Ditahan) {
      await db
        .update(syncCommands)
        .set({ status: "gagal", kode: e.status, hasilJson: { tahan: e.titipan } })
        .where(and(kunci, eq(syncCommands.status, BERJALAN)));
      throw e;
    }
    // Lihat kontrak "lepas saat gagal" di atas — barisnya dihapus supaya
    // percobaan berikutnya ber-`client_ref` sama benar-benar dieksekusi.
    // Dibatasi `status = BERJALAN` agar tak menyentuh baris yang sudah ditutup
    // pihak lain, dan kegagalan pelepasannya tak boleh menelan galat aslinya.
    await db
      .delete(syncCommands)
      .where(and(kunci, eq(syncCommands.status, BERJALAN)))
      .catch(() => {});
    throw e;
  }

  // Tutup baris yang tadi diklaim. Barisnya sudah ADA sejak sebelum eksekusi,
  // jadi di sini cukup UPDATE — tak ada lagi INSERT yang bisa kalah balapan dan
  // membuang hasilnya diam-diam.
  await db
    .update(syncCommands)
    .set({ status: "ok", kode: 201, hasilJson: data as object })
    .where(kunci);
  return { data, baru: true };
}

/**
 * RETENSI LEDGER — saudara `pangkasErrorLog`, `BACKUP_KEEP`, dan pembersih
 * `rate_limits`: tiga tabel debu operasional lain semuanya dipangkas, dan
 * ledger ini — ≈ satu baris per transaksi ponsel, membawa `hasil_json` UTUH —
 * tidak pernah (satu-satunya `delete` di atas hanya melepas klaim gagal).
 * Terukur: satu run verify-api (118 penjualan) = 108 baris / 136 kB; warung
 * 200 transaksi/hari ≈ 73 rb baris (~90 MB) per tahun per penyewa, ikut
 * membengkakkan tiap cadangan selamanya.
 *
 * Jendelanya MENGHORMATI kontrak antrean offline, dan itu yang membuat
 * pemangkasan aman: usia perintah maksimum di /sync adalah 30 hari
 * (penjualan; tipe lain 7), jadi replay atas ref yang barisnya sudah
 * terpangkas TIDAK BISA dieksekusi ulang — gerbang usia menolaknya 400
 * sebelum menyentuh eksekutor. Yang berubah bagi perangkat yang offline
 * lebih lama dari retensi hanyalah label ("gagal usia" alih-alih
 * "sudah_ada") — datanya sendiri memang sudah kedaluwarsa. Karena itu
 * konstanta ini WAJIB ≥ 2× usia maksimum itu; uji retensinya memaku rasio
 * tersebut.
 */
export const RETENSI_LEDGER_HARI = 60;

/**
 * Buang baris ledger yang lebih tua dari retensi — SEMUA status: baris
 * `berjalan` seusia itu adalah klaim yatim (ambang basi cuma 15 menit).
 * Dipanggil lepas-tangan (`void …`) di ekor handler /sync, pola yang sama
 * dengan `pangkasErrorLog` yang menumpang pada penulisnya.
 */
export async function pangkasLedgerSync(): Promise<number> {
  const batas = new Date(Date.now() - RETENSI_LEDGER_HARI * 86_400_000);
  const lama = await db
    .delete(syncCommands)
    .where(lt(syncCommands.createdAt, batas))
    .returning({ id: syncCommands.id });
  return lama.length;
}
