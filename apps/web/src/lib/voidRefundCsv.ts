import type { VoidRefundRow } from "@kakarut/shared";
import { selCsv, selTeks } from "./bahanCsv";

/**
 * CSV LAPORAN VOID & REFUND untuk aplikasi akuntan (2026-12-03). Angka dari
 * server; berkas ini hanya menuliskannya. Sel teks dinetralkan dari rumus.
 */
export const KOLOM_CSV_VOID_REFUND = [
  "waktu",
  "jenis",
  "nomor",
  "cabang",
  "kasir",
  "oleh",
  "disetujui_oleh",
  "alasan",
  "metode_kembali",
  "nominal",
  "item",
] as const;

export function buatCsvVoidRefund(rows: VoidRefundRow[]): string {
  const baris = rows.map((r) =>
    [
      r.waktu,
      r.jenis,
      selTeks(r.nomor),
      selTeks(r.cabang ?? ""),
      selTeks(r.kasir ?? ""),
      selTeks(r.oleh ?? ""),
      selTeks(r.disetujui_oleh ?? ""),
      selTeks(r.alasan ?? ""),
      r.alokasi_kembali?.map((b) => `${b.metode} ${b.nominal}`).join(" + ") ?? r.metode_kembali ?? "",
      String(r.nominal),
      selTeks(r.item),
    ]
      .map(selCsv)
      .join(","),
  );
  return [KOLOM_CSV_VOID_REFUND.join(","), ...baris].join("\n");
}
