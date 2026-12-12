/**
 * NEGARA PERUSAHAAN — satu setelan yang menurunkan mata uang, pecahan uang,
 * dan jenis pajaknya.
 *
 * Aplikasi ini lahir untuk Indonesia: rupiah tanpa pecahan, PB1 ditambahkan di
 * atas harga. Edisi Arab Saudi memakai kode yang SAMA dengan setelan per
 * perusahaan, bukan cabang kode tersendiri — perbaikan cukup ditulis sekali.
 *
 * Yang berbeda antarnegara dikumpulkan DI SINI, supaya tak ada berkas lain
 * yang bertanya `negara === "SA"` untuk urusan uang:
 *
 *   - `mataUang`  kode ISO 4217, ikut terkirim ke TeraKuntansi dan ZATCA
 *   - `pecahan`   jumlah angka di belakang koma yang BISA dibayarkan
 *                 (rupiah 0, riyal 2 — halalah)
 *   - `pajak`     jenis pajak penjualan: PB1 (pajak daerah) atau VAT
 *
 * `negara` yang tak dikenal jatuh ke Indonesia: kolomnya ber-CHECK di basis
 * data, jadi nilai asing hanya mungkin datang dari klien lama yang belum
 * mengirimnya sama sekali — dan bagi mereka Indonesia memang jawabannya.
 */
export const NEGARA = ["ID", "SA"] as const;
export type Negara = (typeof NEGARA)[number];

export interface ProfilNegara {
  negara: Negara;
  mataUang: "IDR" | "SAR";
  /** imbuhan yang dicetak di depan angka: "Rp" / "SAR" */
  simbol: string;
  pecahan: 0 | 2;
  pajak: "pb1" | "vat";
  labelPajak: string;
  /** tarif yang dipasang saat negara dipilih; pemilik tetap bisa mengubahnya */
  tarifPajakBawaan: number;
  zonaBawaan: string;
  /** kaidah pemisah angka di layar: "id-ID" 1.234,5 · "en-US" 1,234.5 */
  lokalAngka: "id-ID" | "en-US";
}

const PROFIL: Record<Negara, ProfilNegara> = {
  ID: {
    negara: "ID",
    mataUang: "IDR",
    simbol: "Rp",
    pecahan: 0,
    pajak: "pb1",
    labelPajak: "PB1",
    tarifPajakBawaan: 10,
    zonaBawaan: "Asia/Jakarta",
    lokalAngka: "id-ID",
  },
  SA: {
    negara: "SA",
    mataUang: "SAR",
    simbol: "SAR",
    pecahan: 2,
    pajak: "vat",
    labelPajak: "VAT",
    tarifPajakBawaan: 15,
    zonaBawaan: "Asia/Riyadh",
    lokalAngka: "en-US",
  },
};

export function negaraDikenal(n: unknown): n is Negara {
  return typeof n === "string" && (NEGARA as readonly string[]).includes(n);
}

export function profilNegara(negara: string | null | undefined): ProfilNegara {
  return negaraDikenal(negara) ? PROFIL[negara] : PROFIL.ID;
}

/**
 * Bulatkan nominal ke pecahan mata uangnya.
 *
 * `pecahan` 0 SENGAJA memakai `Math.round` polos — persis yang dipakai seluruh
 * rumus uang sebelum negara kedua ada. Pembulatan rupiah tak boleh bergeser
 * satu pun oleh hadirnya riyal: angkanya dicocokkan dengan salinan Dart di
 * ponsel (`acuan-uang-mobile`) dan dengan struk yang sudah tercetak.
 */
export function bulatUang(nilai: number, pecahan = 0): number {
  if (pecahan <= 0) return Math.round(nilai);
  const f = 10 ** pecahan;
  return Math.round(nilai * f) / f;
}

/**
 * `persen`% dari `nilai`, dibulatkan ke pecahan mata uang — HANYA untuk
 * pecahan > 0.
 *
 * Dihitung dalam bilangan bulat (satuan terkecil × persen ber-dua-desimal),
 * bukan `nilai * persen / 100` lalu dibulatkan: 15% dari 12,50 adalah 1,875
 * dan harus jadi 1,88, tetapi `12.5 * 0.15` di floating point adalah
 * 1,8749999999999998 dan membulat ke 1,87. Selisih satu halalah itu tak
 * terlihat di kasir dan DITOLAK otoritas pajak, yang menghitung ulang VAT
 * tiap faktur dari dasar pengenaannya.
 *
 * Titik tengah dibulatkan menjauhi nol (setengah ke atas), kaidah yang sama
 * dengan `Math.round` untuk nilai positif.
 */
export function persenUang(nilai: number, persen: number, pecahan: number): number {
  const f = 10 ** pecahan;
  const kecil = Math.round(nilai * f);
  const basis = Math.round(persen * 100);
  return Math.round((kecil * basis) / 10000) / f;
}
