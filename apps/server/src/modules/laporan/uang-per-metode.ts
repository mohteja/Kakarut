import { sql, type SQL } from "drizzle-orm";

/**
 * UANG NOTA PER METODE BAYAR — satu hitungan untuk `per_metode` di Laporan dan
 * tunai/non-tunai di Operasional Cabang.
 *
 * Refund mengurangi metode yang MENGEMBALIKAN uangnya. `sales.total` memang
 * sudah dipotong refund, tetapi di metode notanya, dan kedua layar itu dulu
 * memakainya apa adanya: nota QRIS yang dikembalikan tunai mengurangi QRIS,
 * padahal uangnya keluar dari laci. Rekap shift dan Tutup Toko sudah mencatat
 * tunainya, jadi layar yang sama-sama berbunyi "tunai" berselisih (UAT
 * 2026-12-24: Rp18.700 dari satu refund).
 *
 * Maka refund lewat metode LAIN dipindahkan: kembali ke metode notanya, keluar
 * dari metode pengembaliannya. `metode_kembali` kosong (baris lama) berarti
 * metode notanya, jadi tak ada yang dipindah.
 *
 * `masuk` menandai pembayaran. Jumlah semua barisnya = jumlah `sales.total`.
 *
 * Refund ikut TANGGAL NOTANYA, seperti angka lain di kedua layar. Tutup Toko
 * memakai hari uangnya keluar, jadi refund di hari lain memang jatuh berbeda.
 *
 * Tenant dan Tempat Sampah disaring di sini supaya tak ada pemanggil yang lupa.
 *
 * `NOT MATERIALIZED` dan syarat campuran/`refund_total` membuat hanya nota yang
 * punya pecahan atau refund yang dicari pasangannya. Diukur pada 300 ribu nota:
 * sehari 3 ms, setahun 54 ms; tanpa itu 12 dan 198 ms.
 */
export function uangPerMetode(companyId: string, saring: SQL): SQL {
  return sql`(
    WITH nota AS NOT MATERIALIZED (
      SELECT sales.id, sales.branch_id, sales.metode_bayar, sales.total, sales.refund_total
      FROM sales WHERE sales.company_id = ${companyId} AND sales.deleted_at IS NULL AND ${saring}
    )
    SELECT n.id AS sale_id, n.branch_id, n.metode_bayar AS metode, n.total AS nominal, true AS masuk
    FROM nota n WHERE n.metode_bayar <> 'campuran'
    UNION ALL
    SELECT n.id, n.branch_id, pindah.metode, pindah.nominal, false
    FROM nota n JOIN sale_refunds r ON r.sale_id = n.id
    CROSS JOIN LATERAL (VALUES (n.metode_bayar, r.nominal), (r.metode_kembali, -r.nominal)) pindah(metode, nominal)
    WHERE n.metode_bayar <> 'campuran' AND n.refund_total > 0 AND r.metode_kembali <> n.metode_bayar
    UNION ALL
    SELECT n.id, n.branch_id, p.metode, p.nominal, true
    FROM nota n JOIN sale_payments p ON p.sale_id = n.id WHERE n.metode_bayar = 'campuran'
    UNION ALL
    SELECT n.id, n.branch_id, p.metode, -p.nominal, false
    FROM nota n JOIN sale_refunds r ON r.sale_id = n.id JOIN refund_payments p ON p.refund_id = r.id
    WHERE n.metode_bayar = 'campuran' AND n.refund_total > 0
  ) uang`;
}
