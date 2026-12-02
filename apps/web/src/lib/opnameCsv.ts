import type { OpnameSesiDetail, OpnameSesiRow } from "@kakarut/shared";
import { selCsv, selTeks } from "./bahanCsv";

/**
 * CSV RIWAYAT STOCK OPNAME untuk aplikasi akuntan (permintaan pemilik
 * 2026-12-02): detail perubahan stok dan nominalnya. Semua angka dari server
 * (nilai = selisih × harga beli per satuan saat ini); berkas ini hanya
 * menuliskannya. Sel teks dinetralkan dari rumus (`selTeks`).
 */
export const KOLOM_CSV_OPNAME_SESI = [
  "nomor",
  "waktu",
  "bahan",
  "satuan",
  "stok_sistem",
  "stok_fisik",
  "selisih",
  "harga_satuan",
  "nilai_selisih",
  "status",
  "alasan",
] as const;

const angka = (n: number | null) => (n === null ? "" : String(n));

export function buatCsvOpnameSesi(d: OpnameSesiDetail): string {
  const baris = d.items.map((it) =>
    [
      selTeks(d.nomor ?? ""),
      d.waktu,
      selTeks(it.nama),
      selTeks(it.satuan),
      angka(it.system_qty),
      angka(it.qty_fisik),
      angka(it.selisih),
      angka(it.harga_satuan),
      angka(it.nilai_selisih),
      it.penyesuaian_status,
      selTeks(it.alasan ?? ""),
    ]
      .map(selCsv)
      .join(","),
  );
  return [KOLOM_CSV_OPNAME_SESI.join(","), ...baris].join("\n");
}

export const KOLOM_CSV_OPNAME_RIWAYAT = [
  "nomor",
  "waktu",
  "oleh",
  "jumlah_item",
  "jumlah_selisih",
  "status",
  "nilai_bertambah",
  "nilai_berkurang",
  "nilai_bersih",
  "catatan",
] as const;

export function buatCsvOpnameRiwayat(rows: OpnameSesiRow[]): string {
  const baris = rows.map((r) =>
    [
      selTeks(r.nomor ?? ""),
      r.waktu,
      selTeks(r.oleh ?? ""),
      String(r.jumlah_item),
      String(r.jumlah_selisih),
      r.status,
      angka(r.nilai?.nilai_bertambah ?? null),
      angka(r.nilai?.nilai_berkurang ?? null),
      angka(r.nilai?.nilai_bersih ?? null),
      selTeks(r.catatan ?? ""),
    ]
      .map(selCsv)
      .join(","),
  );
  return [KOLOM_CSV_OPNAME_RIWAYAT.join(","), ...baris].join("\n");
}

export function namaBerkasOpname(nomor: string | null, waktu: string): string {
  return `stock-opname-${(nomor ?? "sesi").replace(/[^\w-]/g, "")}-${waktu.slice(0, 10)}.csv`;
}
