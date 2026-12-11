/**
 * KANAL PENJUALAN (2026-12-11, poin 6 perbandingan POS): pesanan yang masuk
 * lewat aplikasi ojek online dijual dengan HARGA KANAL (biasanya lebih tinggi
 * dari harga di toko, untuk menutup komisi aplikasinya) dan komisinya dicatat
 * supaya laba di laporan tak terlihat lebih besar dari kenyataannya.
 *
 * `langsung` = penjualan di toko (dine-in / take away / kasir) — perilaku lama.
 *
 * Satu rumah untuk server dan web; ponsel menyalin aturannya di
 * `lib/core/kanal.dart`.
 */
import type { KanalOjol, KanalPenjualan } from "./types";

export const KANAL_OJOL: readonly KanalOjol[] = ["gofood", "grabfood", "shopeefood"];
export const KANAL_PENJUALAN: readonly KanalPenjualan[] = ["langsung", ...KANAL_OJOL];

export const LABEL_KANAL: Record<KanalPenjualan, string> = {
  langsung: "Langsung",
  gofood: "GoFood",
  grabfood: "GrabFood",
  shopeefood: "ShopeeFood",
};

/** Harga override per kanal ojol; kanal yang tak disebut memakai harga jual biasa. */
export type HargaKanal = Partial<Record<KanalOjol, number>>;

/**
 * Harga dasar satu menu pada kanal tertentu (sebelum add-on).
 *
 * Tanpa harga khusus → harga jual biasa. Itu bawaan yang disengaja: owner yang
 * baru menyalakan GoFood tak dipaksa mengisi harga seluruh menunya dulu, dan
 * menu yang tak diisi tetap bisa dijual — dengan harga toko.
 */
export function hargaDasarKanal(
  hargaJual: number,
  hargaKanal: HargaKanal | null | undefined,
  kanal: KanalPenjualan,
): number {
  if (kanal === "langsung") return hargaJual;
  return hargaKanal?.[kanal] ?? hargaJual;
}

/** Penjualan lewat aplikasi ojol? (service charge tak berlaku di sana). */
export function kanalOjol(kanal: KanalPenjualan | null | undefined): kanal is KanalOjol {
  return kanal != null && kanal !== "langsung";
}
