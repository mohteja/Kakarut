import { type SQL, sql } from "drizzle-orm";
import { sales } from "../../db/schema";

/**
 * PORSI BERSIH SATU METODE dari satu transaksi (pembayaran campuran,
 * 2026-12-11).
 *
 * Kartu yang menjumlah `sales.total` (nilai SESUDAH refund) per metode dulu
 * mengelompokkan per `metode_bayar`. Transaksi campuran tak punya satu metode,
 * jadi total bersihnya dibagi SEBANDING porsi yang ditagih:
 * `total × bayar_m ÷ (total + refund_total)`. Untuk transaksi satu metode
 * hasilnya persis `total` di metodenya dan 0 di metode lain — sama dengan
 * pengelompokan lama.
 */
export function porsiBersih(m: "tunai" | "qris" | "transfer"): SQL<number> {
  const kolom = m === "tunai" ? sales.bayarTunai : m === "qris" ? sales.bayarQris : sales.bayarTransfer;
  return sql<number>`(CASE WHEN ${sales.total} + ${sales.refundTotal} > 0
    THEN ${sales.total} * ${kolom} / (${sales.total} + ${sales.refundTotal}) ELSE 0 END)::float8`;
}
