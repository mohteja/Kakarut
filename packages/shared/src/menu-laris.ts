import type { MenuLarisRow } from "./types";

/**
 * URUTAN MENU TERLARIS — satu rumah untuk server (urutan bawaan balasan) dan
 * layar (tombol "Porsi terjual" / "Omzet"). `qty_total` = porsi langsung +
 * porsi sebagai isi paket (permintaan pemilik 2026-12-01).
 */
export function urutMenuLaris<T extends Pick<MenuLarisRow, "qty_total" | "omzet" | "nama">>(
  items: readonly T[],
  urut: "qty" | "omzet" = "qty",
): T[] {
  return [...items].sort((a, b) => {
    const porsi = b.qty_total - a.qty_total;
    const uang = b.omzet - a.omzet;
    const utama = urut === "qty" ? porsi || uang : uang || porsi;
    return utama || a.nama.localeCompare(b.nama);
  });
}
