/**
 * Galat mesin fiskal yang kalimatnya KITA tulis sendiri.
 *
 * Bedanya dengan `Error` biasa penting di tepi HTTP: pesan `GalatZatca` boleh
 * dibaca pemilik toko ("VAT tidak cocok dengan dasar pajaknya"), sedangkan
 * galat lain (pustaka kripto, TypeError) tidak — teksnya bukan kita yang
 * menentukan. `alasanZatca` memisahkan keduanya: yang pertama diteruskan,
 * yang kedua diganti kalimat bawaan.
 */
export class GalatZatca extends Error {
  constructor(readonly alasan: string) {
    super(alasan);
    this.name = "GalatZatca";
  }
}

export function alasanZatca(e: unknown, bawaan = "sebab tidak dikenali"): string {
  return e instanceof GalatZatca ? e.alasan : bawaan;
}
