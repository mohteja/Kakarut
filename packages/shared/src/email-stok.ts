/** Jam (zona waktu usaha) email stok harian dikirim. */
export const JAM_EMAIL_STOK = 7;
/** Banyak bahan per cabang yang ditulis di email; sisanya "dan N lainnya". */
export const BATAS_BAHAN_EMAIL_STOK = 40;
/** Langit-langit `GET /laporan/nota` — satu unduhan CSV. */
export const BATAS_NOTA_LAPORAN = 20000;
/** Rentang terlebar `GET /laporan/nota` (hari, inklusif) — satu kuartal; lebih dari itu diunduh bertahap. */
export const MAKS_HARI_NOTA_LAPORAN = 92;
/** Banyak bahan bermasalah (habis + menipis) satu cabang, sebelum dipotong batas email. */
export function jumlahBahanStok(c: { habis: number; menipis: number }): number {
  return c.habis + c.menipis;
}
