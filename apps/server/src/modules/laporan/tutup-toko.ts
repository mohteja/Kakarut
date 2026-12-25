import { and, asc, eq, sql } from "drizzle-orm";
import type { LaporanTutupToko, TutupTokoShift } from "@kakarut/shared";
import { db } from "../../db/client";
import { branches, companies, shifts } from "../../db/schema";
import { tanggalDi } from "../../lib/time";
import { kasRekap, rekapWindow } from "../shift/routes";

const BATAS_SUMBER = 300;

/**
 * Penjualan ikut tanggal nota, pengembalian dan mutasi ikut tanggal uang berpindah.
 *
 * DP reservasi dan pelunasan piutang TUNAI punya baris `kas_shift`, jadi tampil
 * sebagai kas masuk/keluar. Yang lewat QRIS/transfer tak punya, dan dulu tak
 * tampil di mana pun: QRIS di laporan lebih kecil daripada yang masuk rekening
 * (UAT 2026-12-24: Rp38.700). `luar_laci` membacanya langsung dari bukunya;
 * `kas_shift_id IS NULL` menjaga uang yang sudah ada di laci tak tampil dua
 * kali, sekaligus menangkap pelunasan tunai yang diterima saat kasir tutup.
 */
export async function tutupToko(companyId: string, branchId: string | null, hari?: string): Promise<LaporanTutupToko> {
  return db.transaction(async (tx) => {
    const [company] = await tx.select({ zona: companies.timezone }).from(companies)
      .where(eq(companies.id, companyId));
    const zona = company.zona;
    const sekarang = new Date();
    const tanggal = hari ?? tanggalDi(zona, sekarang);
    const awal = sql`(${tanggal}::date::timestamp AT TIME ZONE ${zona})`;
    const akhir = sql`((${tanggal}::date + 1)::timestamp AT TIME ZONE ${zona})`;
    const cabang = branchId ? sql`AND b.id = ${branchId}` : sql``;
    const result = await tx.execute(sql`
      WITH cabang AS (
        SELECT b.id, b.nama FROM branches b WHERE b.company_id = ${companyId} ${cabang}
      ), nota AS (
        SELECT s.*, b.nama AS cabang FROM sales s JOIN cabang b ON b.id = s.branch_id
        WHERE s.company_id = ${companyId} AND s.sale_date = ${tanggal}::date AND s.deleted_at IS NULL
      ), kembali AS (
        SELECT r.*, s.nomor, s.metode_bayar, b.nama AS cabang FROM sale_refunds r
        JOIN sales s ON s.id = r.sale_id JOIN cabang b ON b.id = r.branch_id
        WHERE r.company_id = ${companyId} AND s.deleted_at IS NULL
          AND r.created_at >= ${awal} AND r.created_at < ${akhir}
      ), tender AS (
        SELECT n.metode_bayar AS metode, n.total + n.refund_total AS masuk, 0::numeric AS keluar
        FROM nota n WHERE n.metode_bayar <> 'campuran'
        UNION ALL SELECT p.metode, p.nominal, 0 FROM nota n JOIN sale_payments p ON p.sale_id = n.id
        UNION ALL SELECT COALESCE(k.metode_kembali, k.metode_bayar), 0, k.nominal FROM kembali k
        WHERE COALESCE(k.metode_kembali, k.metode_bayar) <> 'campuran'
        UNION ALL SELECT p.metode, 0, p.nominal FROM kembali k JOIN refund_payments p ON p.refund_id = k.id
      ), luar_laci AS (
        SELECT m.id, m.waktu, b.nama AS cabang, m.metode, m.perubahan AS dp, 0::numeric AS pelunasan, m.user_id,
               CASE m.jenis WHEN 'terima' THEN 'dp_masuk' ELSE 'dp_keluar' END AS jenis,
               r.nama || ' (' || m.nomor || ')' AS pihak
        FROM mutasi_dp_reservasi m JOIN cabang b ON b.id = m.branch_id JOIN reservasi r ON r.id = m.reservasi_id
        WHERE m.company_id = ${companyId} AND m.jenis IN ('terima','kembali') AND m.kas_shift_id IS NULL
          AND m.waktu >= ${awal} AND m.waktu < ${akhir}
        UNION ALL
        SELECT m.id, m.waktu, b.nama, m.metode, 0, -m.perubahan, m.user_id, 'pelunasan', c.nama || ' (' || m.nomor || ')'
        FROM mutasi_piutang m JOIN cabang b ON b.id = m.branch_id JOIN customers c ON c.id = m.member_id
        WHERE m.company_id = ${companyId} AND m.jenis = 'pelunasan' AND m.kas_shift_id IS NULL
          AND m.waktu >= ${awal} AND m.waktu < ${akhir}
      ), kejadian AS (
        SELECT n.id, n.waktu, n.cabang, 'penjualan' AS jenis, n.nomor AS keterangan,
               n.total + n.refund_total AS nominal FROM nota n
        UNION ALL
        SELECT k.sale_id, k.created_at, k.cabang, k.jenis::text, k.nomor, sum(k.nominal)
        FROM kembali k GROUP BY k.sale_id, k.created_at, k.cabang, k.jenis, k.nomor
        UNION ALL
        SELECT s.id, s.dibatalkan_at, b.nama, 'void', s.nomor, 0 FROM sales s
        JOIN cabang b ON b.id = s.branch_id WHERE s.company_id = ${companyId} AND s.deleted_at IS NULL
          AND s.dibatalkan_at >= ${awal} AND s.dibatalkan_at < ${akhir}
          AND NOT EXISTS (SELECT 1 FROM sale_refunds r WHERE r.sale_id = s.id AND r.jenis = 'void')
        UNION ALL
        SELECT k.id, k.waktu, b.nama, 'kas_' || k.jenis, k.alasan || ' · ' || u.nama, k.nominal
        FROM kas_shift k JOIN shifts h ON h.id = k.shift_id JOIN cabang b ON b.id = h.branch_id
        JOIN users u ON u.id = k.user_id WHERE h.company_id = ${companyId} AND k.waktu >= ${awal} AND k.waktu < ${akhir}
        UNION ALL
        SELECT l.id, l.waktu, l.cabang, l.jenis, concat_ws(' · ', upper(l.metode::text), l.pihak, u.nama), abs(l.dp + l.pelunasan)
        FROM luar_laci l LEFT JOIN users u ON u.id = l.user_id
      )
      SELECT count(*) FILTER (WHERE jenis = 'penjualan')::int AS jumlah_nota,
        COALESCE(sum(nominal) FILTER (WHERE jenis = 'penjualan'), 0)::float8 AS penjualan,
        COALESCE((SELECT sum(COALESCE(diskon_asal, diskon)) FROM nota), 0)::float8 AS diskon,
        COALESCE(sum(nominal) FILTER (WHERE jenis = 'refund'), 0)::float8 AS refund,
        COALESCE(sum(nominal) FILTER (WHERE jenis = 'void'), 0)::float8 AS void,
        COALESCE(sum(nominal) FILTER (WHERE jenis = 'kas_masuk'), 0)::float8 AS kas_masuk,
        COALESCE(sum(nominal) FILTER (WHERE jenis = 'kas_keluar'), 0)::float8 AS kas_keluar,
        count(*) > ${BATAS_SUMBER} AS sumber_terpotong,
        COALESCE(sum(CASE WHEN jenis = 'penjualan' THEN nominal WHEN jenis IN ('refund','void') THEN -nominal ELSE 0 END),0)::float8 AS penerimaan_bersih,
        COALESCE((SELECT json_agg(m) FROM (
          SELECT metode, sum(masuk) AS diterima, sum(keluar) AS dikembalikan, sum(masuk - keluar) AS bersih,
            sum(dp) AS dp_reservasi, sum(pelunasan) AS pelunasan_piutang, sum(masuk - keluar + dp + pelunasan) AS total
          FROM (SELECT metode, masuk, keluar, 0 AS dp, 0 AS pelunasan FROM tender
                UNION ALL SELECT metode, 0, 0, dp, pelunasan FROM luar_laci) t GROUP BY metode ORDER BY metode
        ) m), '[]') AS per_metode,
        COALESCE((SELECT json_agg(k) FROM (
          SELECT * FROM kejadian ORDER BY waktu DESC, id, jenis LIMIT ${BATAS_SUMBER}
        ) k), '[]') AS sumber
      FROM kejadian
    `);
    const rows = await tx.select({ shift: shifts, cabang: branches.nama }).from(shifts)
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .where(and(eq(shifts.companyId, companyId), branchId ? eq(shifts.branchId, branchId) : undefined,
        sql`${shifts.openedAt} < ${akhir} AND (${shifts.closedAt} IS NULL OR ${shifts.closedAt} >= ${awal})`))
      .orderBy(asc(shifts.openedAt), asc(shifts.id));
    const shift: TutupTokoShift[] = [];
    for (const { shift: h, cabang } of rows) {
      const rekap = await rekapWindow(tx, companyId, h.branchId, h.id, h.openedAt, h.closedAt);
      const kas = kasRekap(h.modalAwal, rekap);
      const termasuk = h.closedAt !== null && tanggalDi(zona, h.openedAt) === tanggal;
      // Untuk data lama dengan susulan, nilai pada saat penutupan tidak dapat direkonstruksi.
      const saatTutup = termasuk ? h.kasSaatTutup ?? (h.adaTransaksiSusulan ? null : kas) : null;
      shift.push({ id: h.id, cabang, dibuka_pada: h.openedAt.toISOString(), ditutup_pada: h.closedAt?.toISOString() ?? null,
        uang_fisik: termasuk ? h.uangFisik : null, kas_terkini: kas, kas_saat_tutup: saatTutup,
        selisih_saat_tutup: saatTutup !== null && h.uangFisik !== null ? h.uangFisik - saatTutup : null,
        penyesuaian: saatTutup === null ? null : kas - saatTutup, ada_susulan: h.adaTransaksiSusulan });
    }
    const ringkasan = result.rows[0] as Omit<LaporanTutupToko, "tanggal" | "diperbarui_pada" | "shift">;
    return { ...ringkasan, sumber_terpotong: ringkasan.sumber_terpotong, tanggal, diperbarui_pada: sekarang.toISOString(), shift };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
