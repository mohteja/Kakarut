import type { GrupAturan } from "./addon";
import type { PilihanAddon } from "./types";

export interface MenuMejaQr {
  id: string;
  nama: string;
  kategori: string;
  deskripsi: string | null;
  gambar: string | null;
  harga: number;
  grup: (Omit<GrupAturan, "addons"> & {
    addons: (GrupAturan["addons"][number] & { harga: number })[];
  })[];
}

export interface ItemPesanMeja {
  menu_id: string;
  nama: string;
  qty: number;
  harga: number;
  catatan: string;
  addons: PilihanAddon[];
  tambahan: string[];
}
