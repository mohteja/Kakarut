import type { OpnameSesiStatus, PenyesuaianStatus, RingkasNilaiOpname } from "./types";

/**
 * ATURAN PENCARIAN & SARINGAN RIWAYAT STOCK OPNAME — satu rumah untuk dua tab.
 *
 * Riwayat SO punya DUA sisi dengan bentuk baris yang mirip tapi tak sama:
 * bahan baku (`OpnameSesiRow`, 4 keadaan, punya `catatan`) dan perlengkapan
 * (`OpnamePerlengkapanSesiRow`, 3 keadaan, tanpa `catatan`). Menyalin aturan
 * pencariannya ke masing-masing tab adalah bentuk yang sudah dua kali dibayar
 * repo ini: dua salinan yang lahir kembar lalu menjawab beda tanpa ada yang
 * memberi tahu.
 */

/** Pecah kata kunci jadi token huruf kecil; spasi beruntun dirapatkan. */
function token(cari: string): string[] {
  return cari.toLowerCase().split(/\s+/).filter((t) => t.length > 0);
}

/**
 * Baris riwayat SO yang bisa dicari — irisan medan yang dimiliki KEDUA sisi,
 * ditambah `catatan` yang hanya ada di sisi bahan baku (opsional).
 */
export interface BarisCariOpname {
  nomor: string | null;
  oleh: string | null;
  catatan?: string | null;
}

/**
 * Apakah satu baris cocok dengan kata kunci.
 *
 * Aturannya:
 *
 * - kata kunci kosong (atau spasi saja) cocok dengan SEMUA — kotak pencarian
 *   yang belum diketik tak boleh mengosongkan daftar;
 * - beberapa kata di-AND, bukan di-OR. "SO-0007 owner" mencari sesi SO-0007
 *   milik Owner, bukan "semua SO-0007 DITAMBAH semua milik Owner" — yang kedua
 *   memulangkan lebih banyak baris justru saat pencariannya dipersempit, dan
 *   itu terbaca seperti pencarian yang rusak;
 * - dicocokkan ke `nomor`, `oleh`, dan `catatan` (bila ada). `session_id`
 *   SENGAJA tidak ikut: ia uuid yang tak pernah dilihat orang, dan
 *   memasukkannya membuat kata kunci pendek seperti "a" cocok dengan hampir
 *   semua baris;
 * - `null` diperlakukan sebagai teks kosong, bukan sebagai "cocok apa saja".
 */
export function cocokCariOpname(baris: BarisCariOpname, cari: string): boolean {
  const t = token(cari);
  if (t.length === 0) return true;
  const heystack = [baris.nomor ?? "", baris.oleh ?? "", baris.catatan ?? ""]
    .join(" ")
    .toLowerCase();
  return t.every((x) => heystack.includes(x));
}

/** Pilihan saringan status sisi BAHAN BAKU — "semua" plus keempat keadaannya. */
export const SARINGAN_STATUS_OPNAME_BAHAN = [
  "semua",
  "cocok",
  "menunggu",
  "disetujui",
  "ditolak",
] as const satisfies readonly ("semua" | OpnameSesiStatus)[];

/** Pilihan saringan status sisi PERLENGKAPAN — "semua" plus ketiga keadaannya. */
export const SARINGAN_STATUS_OPNAME_PERLENGKAPAN = [
  "semua",
  "menunggu",
  "disetujui",
  "ditolak",
] as const satisfies readonly ("semua" | PenyesuaianStatus)[];

export type SaringanStatusOpnameBahan = (typeof SARINGAN_STATUS_OPNAME_BAHAN)[number];
export type SaringanStatusOpnamePerlengkapan =
  (typeof SARINGAN_STATUS_OPNAME_PERLENGKAPAN)[number];

/**
 * Apakah baris berstatus `status` lolos saringan `pilihan`.
 *
 * Dipisah jadi fungsi sendiri (bukan `pilihan === status` di tempat pemakaian)
 * supaya kata ajaib `"semua"` hanya ditulis SEKALI. Sebuah tab yang lupa
 * menangani "semua" akan menyaring habis daftarnya dan terbaca sebagai
 * "belum ada riwayat" — pernyataan yang salah.
 */
export function lolosSaringanStatus(status: string, pilihan: string): boolean {
  return pilihan === "semua" || status === pilihan;
}

/**
 * Opname JUMLAH (hitung fisik lengkap) jatuh tempo tiap sekian hari —
 * permintaan pemilik (2026-11-11): harian cukup cek sesuai/tidak sesuai,
 * hitung jumlahnya mingguan.
 */
export const OPNAME_JUMLAH_TIAP_HARI = 7;

/**
 * NILAI RUPIAH PERUBAHAN STOK DARI OPNAME (permintaan pemilik 2026-12-02):
 * "riwayat stock opname ini bertambah nilainya atau berkurang nilainya — perlu
 * diinput ke aplikasi akuntan, detail perubahannya dan nominalnya".
 *
 * Satu rumah untuk daftar riwayat dan detail sesi. Nilai = selisih × harga
 * per satuan kerja (`harga_beli / isi`, harga beli master SAAT INI — sama
 * dengan Nilai Stok & Laporan Selisih Pemakaian). Baris DITOLAK tidak
 * mengubah stok, jadi tidak ikut dinilai.
 */
export interface BarisNilaiOpname {
  selisih: number | null;
  penyesuaian_status: PenyesuaianStatus;
  /** rupiah per satuan kerja; null = harga tak diketahui */
  harga_satuan: number | null;
}

/** Nilai rupiah satu baris (dibulatkan); null bila tak berselisih / tanpa harga; ditolak = 0. */
export function nilaiBarisOpname(b: BarisNilaiOpname): number | null {
  if (b.selisih === null || b.harga_satuan === null) return null;
  if (b.penyesuaian_status === "ditolak") return 0;
  return Math.round(b.selisih * b.harga_satuan);
}

export function ringkasNilaiOpname(rows: BarisNilaiOpname[]): RingkasNilaiOpname {
  let tambah = 0;
  let kurang = 0;
  for (const r of rows) {
    const n = nilaiBarisOpname(r);
    if (n === null) continue;
    if (n > 0) tambah += n;
    else kurang += -n;
  }
  return { nilai_bertambah: tambah, nilai_berkurang: kurang, nilai_bersih: tambah - kurang };
}
