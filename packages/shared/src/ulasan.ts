/**
 * ULASAN PELANGGAN (2026-12) — pembeli memberi bintang 1–5 + komentar lewat
 * tautan di struk WA atau QR di struk cetak. Satu ulasan per nota, tanpa
 * login; boleh diubah sampai `MASA_UBAH_ULASAN_HARI` hari sejak nota.
 */

/** Berapa hari sejak nota ulasan masih boleh ditulis/diubah. */
export const MASA_UBAH_ULASAN_HARI = 7;
/** Panjang maksimum komentar ulasan (karakter). */
export const MAKS_KOMENTAR_ULASAN = 500;
/** Bintang yang dihitung "ulasan buruk" — muncul di lencana menu Laporan. */
export const BATAS_ULASAN_BURUK = 2;

/** Halaman publik ulasan; token di hash supaya tak ikut tercatat di log server. */
export function tautanUlasan(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/ulasan#${token}`;
}
