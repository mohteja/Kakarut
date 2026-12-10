import type { MetodeBayar, PerMetode } from "./types";

/**
 * PEMBAYARAN CAMPURAN (split payment) — permintaan pemilik 2026-12-11, poin 3
 * perbandingan POS.
 *
 * Bentuknya mengikuti cara kasir bicara: "QRIS 50 ribu, SISANYA tunai".
 * `metodeSisa` (= `metode_bayar` di kawat) membayar sisanya; `lain` adalah
 * porsi metode lain dengan nominal TETAP. Server menghitung total sendiri, jadi
 * klien tak perlu tahu total persis sampai sen — cukup porsi tetapnya.
 *
 * Satu rumah untuk server dan web, supaya tak ada dua aturan pembagian.
 */
export const METODE_BAYAR: readonly MetodeBayar[] = [
  "tunai",
  "qris",
  "transfer",
];

export interface PorsiBayar {
  metode: MetodeBayar;
  nominal: number;
}

export type HasilBagiBayar =
  | { ok: true; bayar: PerMetode }
  | { ok: false; pesan: string };

const sen = (n: number) => Math.round(n * 100) / 100;

export function bagiPembayaran(
  total: number,
  metodeSisa: MetodeBayar,
  lain: readonly PorsiBayar[] = [],
): HasilBagiBayar {
  const bayar: PerMetode = { tunai: 0, qris: 0, transfer: 0 };
  const dilihat = new Set<MetodeBayar>([metodeSisa]);
  let tetap = 0;
  for (const p of lain) {
    if (dilihat.has(p.metode)) {
      return {
        ok: false,
        pesan: `Metode ${p.metode} disebut dua kali — satu metode satu porsi`,
      };
    }
    dilihat.add(p.metode);
    if (!(p.nominal > 0))
      return {
        ok: false,
        pesan: "Nominal tiap porsi pembayaran harus lebih dari 0",
      };
    bayar[p.metode] = sen(p.nominal);
    tetap = sen(tetap + bayar[p.metode]);
  }
  const sisa = sen(total - tetap);
  if (lain.length > 0 && sisa <= 0) {
    return {
      ok: false,
      pesan: `Porsi pembayaran lain (${tetap}) sudah menutup total (${total}) — kurangi, atau bayar satu metode saja`,
    };
  }
  bayar[metodeSisa] = Math.max(0, sisa);
  return { ok: true, bayar };
}

/** true bila lebih dari satu metode menanggung transaksi ini. */
export function bayarCampuran(b: PerMetode): boolean {
  return [b.tunai, b.qris, b.transfer].filter((n) => n > 0).length > 1;
}
