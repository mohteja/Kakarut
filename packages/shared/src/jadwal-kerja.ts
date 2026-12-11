/**
 * JADWAL KERJA (2026-12-11) — aturan murni yang dipakai server (rekap absen)
 * dan web/mobile (tampilan). Gaji sengaja TIDAK memakainya.
 */

/** Rentang terlebar satu permintaan grid / salin jadwal. */
export const MAKS_HARI_JADWAL = 42;
/** Sel terbanyak dalam satu `PUT /jadwal-kerja`. */
export const MAKS_SEL_JADWAL = 1000;

export const POLA_JAM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "07:30" → 450. */
export function jamKeMenit(jam: string): number {
  const [h, m] = jam.split(":").map(Number);
  return h * 60 + m;
}

/** Senin pada minggu `tanggal` (YYYY-MM-DD, kalender, tanpa zona). */
export function seninDari(tanggal: string): string {
  const d = new Date(`${tanggal}T00:00:00Z`);
  const geser = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - geser);
  return d.toISOString().slice(0, 10);
}

/** `tanggal` + `n` hari. */
export function tambahHari(tanggal: string, n: number): string {
  const d = new Date(`${tanggal}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Menit terlambat masuk terhadap jadwal hari itu, atau null bila tidak
 * terlambat (masih dalam toleransi), tak ada jadwal kerja, atau tak ada cap
 * masuk. Angkanya dihitung dari JAM MULAI, bukan dari batas toleransi:
 * masuk 07:20 pada shift 07:00 bertoleransi 10 menit = terlambat 20 menit.
 *
 * `masukMenit` = menit lokal sejak tengah malam tanggal itu.
 */
export function terlambatMenit(
  jadwal: { libur: boolean; jam_mulai: string | null; toleransi_telat_menit: number | null } | null,
  masukMenit: number | null,
): number | null {
  if (!jadwal || jadwal.libur || jadwal.jam_mulai == null || masukMenit == null) return null;
  const telat = masukMenit - jamKeMenit(jadwal.jam_mulai);
  return telat > (jadwal.toleransi_telat_menit ?? 0) ? telat : null;
}
