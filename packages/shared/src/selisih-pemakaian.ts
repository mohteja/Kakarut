import { bagiAtauNull } from "./angka";
import type { StatusSelisihPemakaian } from "./types";

/**
 * LAPORAN SELISIH PEMAKAIAN (permintaan pemilik 2026-12-01) — resep vs nyata.
 *
 * Resep memotong stok menurut "teori" (kuah 150 ml/porsi); opname menemukan
 * stok fisik. Selisih opname yang BUKAN waste dan BUKAN koreksi pencatatan
 * adalah pemakaian yang tak tercatat resep: positif = dipakai lebih banyak
 * (kuah dituang lebih), negatif = dipakai lebih sedikit (seledri tak dipakai).
 */

/** Ambang bawaan: selisih di atas ±5% dari pemakaian resep ditandai. */
export const AMBANG_SELISIH_PERSEN = 5;

/** Kategori penyesuaian opname yang merupakan waste (kerugian yang DIKETAHUI). */
export const KATEGORI_WASTE = ["waste_bahan", "waste_matang", "waste_gagal"] as const;

export function nilaiSelisihPemakaian(p: {
  /** berapa baris opname non-waste bahan ini pada rentang (0 = belum dihitung) */
  kaliOpname: number;
  pakaiResep: number;
  selisih: number;
  ambangPersen: number;
}): { status: StatusSelisihPemakaian; persen: number | null; faktor: number | null } {
  // Satu pembagian saja (selisih ÷ resep); persen & faktor turunan darinya.
  const rasio = bagiAtauNull(p.selisih, p.pakaiResep);
  const persen = rasio === null ? null : Math.round(rasio * 1000) / 10;
  const faktor = rasio === null ? null : 1 + rasio;
  // Tanpa opname, selisihnya TIDAK DIKETAHUI — bukan nol.
  if (p.kaliOpname === 0) return { status: "belum_dihitung", persen: null, faktor: null };
  if (persen === null) {
    return { status: p.selisih === 0 ? "wajar" : "tanpa_resep", persen: null, faktor: null };
  }
  if (persen > p.ambangPersen) return { status: "lebih", persen, faktor };
  if (persen < -p.ambangPersen) return { status: "kurang", persen, faktor };
  return { status: "wajar", persen, faktor };
}

/** Takaran resep yang disarankan: takaran sekarang × faktor, 2 desimal. */
export function takaranSaran(qtyResep: number, faktor: number): number {
  return Math.round(qtyResep * faktor * 100) / 100;
}
