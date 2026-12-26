import type { LaporanHarian, LaporanTutupToko, NotaLaporanRow } from "@kakarut/shared";
import { selCsv, selTeks } from "./bahanCsv";

/**
 * CSV LAPORAN (unduh ke Excel, 2026-12) — penjualan (ringkasan & per nota)
 * dan tutup toko. Angka ditulis polos tanpa pemisah ribuan supaya Excel
 * membacanya sebagai angka; teks ketikan orang dinetralkan `selTeks`.
 */

const baris = (sel: (string | number | null | undefined)[]) =>
  sel.map((v) => (typeof v === "number" ? String(v) : selCsv(selTeks(v ?? "")))).join(",");

/** "HH:MM" waktu lokal peramban — kolom jam terpisah supaya mudah disaring di Excel. */
const jam = (isoWaktu: string) =>
  new Date(isoWaktu).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

/** Ringkasan laporan Penjualan: bagian-bagian layar, dipisah baris kosong. */
export function csvRingkasanPenjualan(lap: LaporanHarian, cabang: string): string {
  const b: string[] = [];
  b.push(baris(["Laporan Penjualan", `${lap.dari} s.d. ${lap.sampai}`, cabang]));
  b.push("");
  b.push(baris(["Ringkasan", "Nilai"]));
  for (const [k, v] of [
    ["Omzet", lap.omzet],
    ["Omzet sebelum refund", lap.omzet_sebelum_refund],
    ["Jumlah transaksi", lap.jumlah_transaksi],
    ["Diskon", lap.total_diskon],
    ["Refund", lap.total_refund],
    ["Kejadian refund", lap.jumlah_refund],
    ["PB1 terkumpul", lap.pb1_terkumpul],
    ["HPP terpakai", lap.total_hpp],
    ["Estimasi profit", lap.estimasi_profit],
  ] as const)
    b.push(baris([k, v]));
  b.push("");
  b.push(baris(["Jenis", "Porsi", "Omzet", "HPP", "Laba kotor"]));
  for (const j of lap.per_jenis) b.push(baris([j.jenis, j.qty, j.omzet, j.hpp, j.laba_kotor]));
  b.push("");
  b.push(baris(["Metode bayar", "Transaksi", "Total"]));
  for (const m of lap.per_metode) b.push(baris([m.metode, m.jumlah, m.total]));
  b.push("");
  b.push(baris(["Kanal", "Transaksi", "Bruto", "Bersih menu", "Service", "Komisi", "Penerimaan"]));
  for (const k of lap.per_kanal)
    b.push(baris([k.kanal, k.jumlah, k.bruto, k.bersih_menu, k.service, k.komisi, k.penerimaan]));
  b.push("");
  b.push(baris(["Menu", "Jenis", "Porsi", "Omzet"]));
  for (const it of lap.item_terjual) b.push(baris([it.menu_nama, it.jenis, it.qty, it.omzet]));
  b.push("");
  b.push(baris(["Bahan terpakai", "Qty"]));
  for (const k of lap.konsumsi_bahan) b.push(baris([k.nama, k.qty]));
  return b.join("\n");
}

/** Satu baris per nota — bentuk yang biasa diminta akuntan. */
export function csvNota(rows: NotaLaporanRow[]): string {
  const kepala = [
    "tanggal",
    "jam",
    "nomor",
    "cabang",
    "kasir",
    "pelanggan",
    "kanal",
    "metode",
    "subtotal",
    "diskon",
    "service",
    "pb1",
    "total",
    "refund",
    "dibatalkan",
  ];
  return [
    kepala.join(","),
    ...rows.map((r) =>
      baris([
        r.tanggal,
        jam(r.waktu),
        r.nomor,
        r.cabang,
        r.kasir,
        r.pelanggan,
        r.kanal,
        r.metode,
        r.subtotal,
        r.diskon,
        r.service,
        r.pb1,
        r.total,
        r.refund,
        r.dibatalkan ? "ya" : "",
      ]),
    ),
  ].join("\n");
}

/** Laporan tutup toko satu hari: penerimaan, metode, shift, lalu rincian sumber. */
export function csvTutupToko(d: LaporanTutupToko, cabang: string): string {
  const b: string[] = [];
  b.push(baris(["Laporan Tutup Toko", d.tanggal, cabang]));
  b.push("");
  b.push(baris(["Penerimaan", "Nilai"]));
  for (const [k, v] of [
    ["Jumlah nota", d.jumlah_nota],
    ["Tagihan saat penjualan", d.penjualan],
    ["Diskon saat penjualan", d.diskon],
    ["Refund", d.refund],
    ["Void", d.void],
    ["Penerimaan bersih", d.penerimaan_bersih],
    ["Kas masuk", d.kas_masuk],
    ["Kas keluar", d.kas_keluar],
  ] as const)
    b.push(baris([k, v]));
  b.push("");
  b.push(
    baris([
      "Metode",
      "Diterima",
      "Dikembalikan",
      "Bersih",
      "DP reservasi di luar laci",
      "Pelunasan piutang di luar laci",
      "Total",
    ]),
  );
  for (const m of d.per_metode)
    b.push(
      baris([
        m.metode,
        m.diterima,
        m.dikembalikan,
        m.bersih,
        m.dp_reservasi,
        m.pelunasan_piutang,
        m.total,
      ]),
    );
  b.push("");
  b.push(
    baris([
      "Shift cabang",
      "Dibuka",
      "Ditutup",
      "Kas terkini",
      "Uang fisik",
      "Kas saat tutup",
      "Selisih saat tutup",
      "Penyesuaian susulan",
    ]),
  );
  for (const s of d.shift)
    b.push(
      baris([
        s.cabang,
        s.dibuka_pada,
        s.ditutup_pada,
        s.kas_terkini,
        s.uang_fisik,
        s.kas_saat_tutup,
        s.selisih_saat_tutup,
        s.penyesuaian,
      ]),
    );
  b.push("");
  b.push(baris(["Waktu", "Jam", "Cabang", "Jenis", "Keterangan", "Nominal"]));
  for (const r of d.sumber)
    b.push(baris([r.waktu, jam(r.waktu), r.cabang, r.jenis, r.keterangan, r.nominal]));
  if (d.sumber_terpotong) b.push(baris([`Rincian dipotong: ${d.sumber.length} kejadian terakhir`]));
  return b.join("\n");
}
