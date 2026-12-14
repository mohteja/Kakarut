/**
 * BIAYA OPERASIONAL & LABA RUGI — keputusan pemilik 2026-12-11:
 *
 * - gaji diambil OTOMATIS dari slip periode gaji yang sudah final/dibayar,
 *   dibagi per hari ke bulan dan ke cabang karyawannya;
 * - kas keluar laci dipilah kasir: `biaya` (masuk laba rugi) atau `setoran`;
 * - biaya rutin (sewa, listrik, internet) didaftar sekali, tiap bulan muncul
 *   "belum dicatat" sampai owner mengisi nominalnya;
 * - biaya bersama (tanpa cabang) dibagi ke cabang menurut porsi pendapatan.
 *
 * Rumus pembagian ada DI SINI, satu tempat, dan bekerja dalam SEN bulat:
 * jumlah seluruh bagian selalu PERSIS sama dengan yang dibagi — tak ada rupiah
 * yang lahir atau hilang karena pembulatan.
 */

export const KATEGORI_BIAYA = [
  "sewa",
  "listrik_air",
  "gas_bbm",
  "internet_telepon",
  "perawatan",
  "kebersihan",
  "pemasaran",
  "transportasi",
  "perlengkapan",
  "pajak_retribusi",
  "lainnya",
] as const;
export type KategoriBiaya = (typeof KATEGORI_BIAYA)[number];

export const LABEL_KATEGORI_BIAYA: Record<KategoriBiaya, string> = {
  sewa: "Sewa tempat",
  listrik_air: "Listrik & air",
  gas_bbm: "Gas & BBM",
  internet_telepon: "Internet & telepon",
  perawatan: "Perawatan & perbaikan",
  kebersihan: "Kebersihan & sampah",
  pemasaran: "Pemasaran & promosi",
  transportasi: "Transportasi & ongkir",
  perlengkapan: "Perlengkapan kecil",
  pajak_retribusi: "Pajak & retribusi",
  lainnya: "Lainnya",
};

export type JenisKasKeluar = "biaya" | "setoran";

/** Paling banyak berapa bulan satu catatan biaya boleh dibagi (sewa 3 tahun). */
export const MAKS_JUMLAH_BULAN_BIAYA = 36;

const keSen = (n: number) => Math.round(n * 100);

/** `YYYY-MM` → indeks bulan absolut (tahun × 12 + bulan − 1). */
export function indeksBulan(bulan: string): number {
  const [t, b] = bulan.slice(0, 7).split("-").map(Number);
  return t * 12 + (b - 1);
}

/** Indeks bulan absolut → `YYYY-MM`. */
export function bulanDariIndeks(i: number): string {
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/**
 * Porsi `nominal` yang ditanggung `bulan`, bila biaya mulai `mulai` dibagi
 * rata ke `jumlahBulan` bulan. Sen sisa pembulatan jatuh ke bulan TERAKHIR.
 * Di luar rentangnya: 0.
 */
export function porsiBiayaBulan(nominal: number, mulai: string, jumlahBulan: number, bulan: string): number {
  const ke = indeksBulan(bulan) - indeksBulan(mulai);
  if (ke < 0 || ke >= jumlahBulan) return 0;
  const total = keSen(nominal);
  const dasar = Math.floor(total / jumlahBulan);
  const sen = ke === jumlahBulan - 1 ? total - dasar * (jumlahBulan - 1) : dasar;
  return sen / 100;
}

/**
 * Bagi `nominal` ke beberapa penerima menurut `bobot` (sisa terbesar). Bobot
 * negatif diperlakukan nol; bila semua bobot nol, dibagi rata. Jumlah hasilnya
 * PERSIS `nominal` (dalam sen). Daftar kosong → daftar kosong.
 */
export function bagiMenurutBobot(nominal: number, bobot: number[]): number[] {
  if (bobot.length === 0) return [];
  const b = bobot.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const jumlah = b.reduce((a, x) => a + x, 0);
  const pakai = jumlah > 0 ? b : b.map(() => 1);
  const total = pakai.reduce((a, x) => a + x, 0);
  const sen = keSen(nominal);
  const mentah = pakai.map((x) => (sen * x) / total);
  const hasil = mentah.map((x) => Math.floor(x));
  let sisa = sen - hasil.reduce((a, x) => a + x, 0);
  const urut = mentah.map((x, i) => ({ i, pecahan: x - Math.floor(x) })).sort((p, q) => q.pecahan - p.pecahan || p.i - q.i);
  for (let k = 0; sisa > 0; k = (k + 1) % urut.length, sisa--) hasil[urut[k].i] += 1;
  return hasil.map((x) => x / 100);
}

/**
 * Berapa hari periode `[mulai, selesai]` (tanggal `YYYY-MM-DD`, inklusif)
 * yang jatuh di `bulan`, dan berapa panjang periodenya.
 */
export function hariPeriodeDiBulan(mulai: string, selesai: string, bulan: string): { hari: number; panjang: number } {
  const hariKe = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86_400_000;
  const awal = hariKe(`${bulan.slice(0, 7)}-01`);
  const [t, b] = bulan.slice(0, 7).split("-").map(Number);
  const akhir = Date.UTC(t, b, 0) / 86_400_000;
  const m = hariKe(mulai);
  const s = hariKe(selesai);
  const panjang = Math.max(0, s - m + 1);
  const hari = Math.max(0, Math.min(s, akhir) - Math.max(m, awal) + 1);
  return { hari, panjang };
}
