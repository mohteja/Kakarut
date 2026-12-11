import { and, eq, inArray } from "drizzle-orm";
import type { KanalOjol, KanalOjolDto, KanalPenjualan, UserRole } from "@kakarut/shared";
import { KANAL_OJOL, bolehLihatBiaya } from "@kakarut/shared";
import { db, type Tx } from "../../db/client";
import { kanalOjol, menuHargaKanal } from "../../db/schema";

type Pembaca = typeof db | Tx;

/**
 * Setelan ketiga kanal ojol perusahaan — SELALU tiga baris; kanal tanpa baris
 * di basis data = mati dengan komisi bawaan 20%.
 */
export async function muatSetelanKanal(
  q: Pembaca,
  companyId: string,
): Promise<{ kanal: KanalOjol; aktif: boolean; komisiPersen: number }[]> {
  const rows = await q
    .select({ kanal: kanalOjol.kanal, aktif: kanalOjol.aktif, komisiPersen: kanalOjol.komisiPersen })
    .from(kanalOjol)
    .where(eq(kanalOjol.companyId, companyId));
  const per = new Map(rows.map((r) => [r.kanal, r]));
  return KANAL_OJOL.map((k) => ({
    kanal: k,
    aktif: per.get(k)?.aktif ?? false,
    komisiPersen: per.get(k)?.komisiPersen ?? 20,
  }));
}

/** Bentuk kawat; komisi hanya untuk peran yang boleh melihat angka biaya. */
export function kanalDto(
  role: UserRole | null | undefined,
  s: { kanal: KanalOjol; aktif: boolean; komisiPersen: number },
): KanalOjolDto {
  return { kanal: s.kanal, aktif: s.aktif, komisi_persen: bolehLihatBiaya(role) ? s.komisiPersen : null };
}

/**
 * Komisi kanal untuk transaksi baru — `null` bila kanal itu tak aktif (yang
 * memanggil menolaknya). `langsung` selalu 0.
 */
export async function komisiKanalAktif(
  q: Pembaca,
  companyId: string,
  kanal: KanalPenjualan,
): Promise<number | null> {
  if (kanal === "langsung") return 0;
  const [r] = await q
    .select({ aktif: kanalOjol.aktif, komisiPersen: kanalOjol.komisiPersen })
    .from(kanalOjol)
    .where(and(eq(kanalOjol.companyId, companyId), eq(kanalOjol.kanal, kanal)));
  return r?.aktif ? r.komisiPersen : null;
}

/**
 * Harga khusus satu kanal untuk sekumpulan menu: menuId → harga. Menu tanpa
 * baris tak masuk peta (pemanggil memakai harga jual biasa).
 */
export async function hargaKanalMenu(
  q: Pembaca,
  kanal: KanalPenjualan,
  menuIds: readonly string[],
): Promise<Map<string, number>> {
  if (kanal === "langsung" || menuIds.length === 0) return new Map();
  const rows = await q
    .select({ menuId: menuHargaKanal.menuId, harga: menuHargaKanal.harga })
    .from(menuHargaKanal)
    .where(and(eq(menuHargaKanal.kanal, kanal), inArray(menuHargaKanal.menuId, [...menuIds])));
  return new Map(rows.map((r) => [r.menuId, r.harga]));
}
