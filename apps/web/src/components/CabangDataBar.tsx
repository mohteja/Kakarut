import { labelCabang, useCabangData } from "../context/BranchContext";
import { PemilihLokasi } from "./PemilihLokasi";

/**
 * Bilah pemilih "cabang data" — tampil hanya saat manajemen bekerja DARI
 * Kantor pada halaman yang datanya per cabang (stok, meja, kasir, dst.).
 * Kantor = pusat: bisa membuka data cabang mana pun tanpa pindah divisi.
 *
 * Rupanya milik `PemilihLokasi` (satu bentuk untuk semua halaman); berkas ini
 * hanya menyambungkannya ke `useCabangData`.
 */
export function CabangDataBar({ fokus }: { fokus?: "produksi" | "beli" } = {}) {
  const { id, dariKantor, opsi, pilih } = useCabangData(fokus);
  if (!dariKantor) return null;
  return (
    <PemilihLokasi
      label={
        fokus === "produksi" ? "Central Kitchen" : fokus === "beli" ? "Lokasi pembelian" : "Data cabang"
      }
      ariaLabel="Pilih cabang data"
      value={id ?? ""}
      opsi={opsi.map((b) => ({ id: b.id, label: labelCabang(b) }))}
      onChange={pilih}
    />
  );
}
