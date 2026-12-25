import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { LaporanTutupToko, TutupTokoMetode } from "@kakarut/shared";
import { AreaCetak } from "../../components/AreaCetak";
import { Card, ErrorText, PageTitle, Spinner, btnSecondary, inputClass } from "../../components/ui";
import { useBranch } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { formatRupiah, formatTanggal, formatTanggalJam } from "../../lib/format";
import { LaporanTabs } from "./LaporanTabs";
import { csvTutupToko } from "../../lib/csv-laporan";
import { unduhCsv } from "../../lib/unduh";
import { usePeriodeLaporan } from "./PilihPeriode";
import { Ikon } from "../../components/Ikon";
import { DownloadIcon } from "lucide-react";

/**
 * DP reservasi dan pelunasan piutang yang tak lewat laci. Totalnya hanya untuk
 * non-tunai, yaitu angka yang dicocokkan dengan rekening; uang tunai
 * dicocokkan di Rekonsiliasi shift.
 */
function bukanPenjualan(m: TutupTokoMetode): string | null {
  const bagian = [
    m.dp_reservasi !== 0 && `DP reservasi ${formatRupiah(m.dp_reservasi)}`,
    m.pelunasan_piutang !== 0 && `Pelunasan piutang ${formatRupiah(m.pelunasan_piutang)}`,
  ].filter(Boolean);
  if (bagian.length === 0) return null;
  return m.metode === "tunai"
    ? `Di luar laci: ${bagian.join(" · ")}`
    : `Ditambah ${bagian.join(" · ")} · Total ${m.metode.toUpperCase()} ${formatRupiah(m.total)}`;
}

export function TutupTokoPage() {
  const { cabang } = useBranch();
  const periode = usePeriodeLaporan();
  const tanggal = periode.sampai;
  const [branch, setBranch] = useState("all");
  const { data, error, isLoading } = useQuery({
    queryKey: ["laporan-tutup-toko", branch, tanggal],
    queryFn: () => api<LaporanTutupToko>(`/laporan/tutup-toko?tanggal=${tanggal}&branch_id=${branch}`),
  });
  const isiLaporan = data && (
    <div className="space-y-4">
      <p>
        {formatTanggal(data.tanggal)} · {cabang.find((b) => b.id === branch)?.nama ?? "Semua cabang"} ·
        Diperbarui {formatTanggalJam(data.diperbarui_pada)}
      </p>
      <Card className="p-4">
        <h2 className="break-after-avoid font-semibold">Penerimaan</h2>
        <dl className="grid grid-cols-2 gap-2">
          {Object.entries({
            "Jumlah nota": String(data.jumlah_nota),
            "Tagihan saat penjualan": formatRupiah(data.penjualan),
            "Diskon saat penjualan": formatRupiah(data.diskon),
            Refund: formatRupiah(data.refund),
            Void: formatRupiah(data.void),
            "Penerimaan bersih": formatRupiah(data.penerimaan_bersih),
            "Kas masuk": formatRupiah(data.kas_masuk),
            "Kas keluar": formatRupiah(data.kas_keluar),
          }).map(([label, nilai]) => (
            <div key={label}>
              <dt className="text-sm text-stone-500">{label}</dt>
              <dd>{nilai}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card className="p-4">
        <h2 className="break-after-avoid font-semibold">Metode pembayaran</h2>
        {data.per_metode.length === 0 && <p>Belum ada pembayaran.</p>}
        {data.per_metode.map((m) => {
          const lain = bukanPenjualan(m);
          return (
            <div key={m.metode}>
              {m.metode.toUpperCase()} · Diterima {formatRupiah(m.diterima)} · Dikembalikan{" "}
              {formatRupiah(m.dikembalikan)} · Bersih {formatRupiah(m.bersih)}
              {lain && <p className="pl-4">{lain}</p>}
            </div>
          );
        })}
      </Card>
      <Card className="space-y-2 p-4">
        <h2 className="break-after-avoid font-semibold">Rekonsiliasi shift</h2>
        {data.shift.length === 0 && <p>Belum ada shift.</p>}
        {data.shift.map((s) => (
          <div key={s.id} className="break-inside-avoid border-t pt-2">
            <strong>{s.cabang}</strong> · {formatTanggalJam(s.dibuka_pada)} –{" "}
            {s.ditutup_pada ? formatTanggalJam(s.ditutup_pada) : "Masih terbuka"}
            <p>Kas terkini {formatRupiah(s.kas_terkini)}</p>
            {s.uang_fisik !== null && (
              <p>
                Fisik {formatRupiah(s.uang_fisik)} · Sistem saat tutup {formatRupiah(s.kas_saat_tutup)} ·
                Selisih saat tutup {formatRupiah(s.selisih_saat_tutup)}
              </p>
            )}
            {s.ada_susulan && <p>Kiriman offline susulan · Penyesuaian kas {formatRupiah(s.penyesuaian)}</p>}
          </div>
        ))}
      </Card>
      <Card className="p-4">
        <h2 className="break-after-avoid font-semibold">Rincian sumber</h2>
        {data.sumber.length === 0 && <p>Belum ada transaksi atau mutasi kas.</p>}
        {data.sumber.map((r) => (
          <div className="border-t py-1 text-sm" key={r.id + r.waktu + r.jenis}>
            {formatTanggalJam(r.waktu)} · {r.cabang} · {r.jenis.replace("_", " ")} · {r.keterangan} ·{" "}
            {formatRupiah(r.nominal)}
          </div>
        ))}
        {data.sumber_terpotong && (
          <p>Menampilkan {data.sumber.length} kejadian terakhir. Ringkasan mencakup seluruh hari.</p>
        )}
      </Card>
    </div>
  );
  return (
    <div className="space-y-4">
      <PageTitle>Laporan tutup toko</PageTitle>
      <div className="print:hidden">
        <LaporanTabs />
      </div>
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <label>
          Tanggal
          <input
            type="date"
            className={inputClass}
            value={tanggal}
            onChange={(e) => e.target.value && periode.ubah({ dari: e.target.value, sampai: e.target.value })}
          />
        </label>
        <label>
          Cabang
          <select className={inputClass} value={branch} onChange={(e) => setBranch(e.target.value)}>
            <option value="all">Semua cabang</option>
            {cabang.map((b) => (
              <option value={b.id} key={b.id}>
                {b.nama}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={btnSecondary} disabled={!data} onClick={() => window.print()}>
          Cetak laporan
        </button>
        <button
          type="button"
          className={btnSecondary}
          disabled={!data}
          data-testid="unduh-csv-tutup-toko"
          onClick={() =>
            data &&
            unduhCsv(
              `tutup-toko-${data.tanggal}.csv`,
              csvTutupToko(data, cabang.find((b) => b.id === branch)?.nama ?? "Semua cabang"),
            )
          }
        >
          <Ikon i={DownloadIcon} /> Unduh CSV
        </button>
      </div>
      <ErrorText error={error} />
      {isLoading && <Spinner />}
      {isiLaporan}
      {data && (
        <AreaCetak id="dokumen-print" data-laporan="tutup-toko">
          <h1 className="mb-2 text-xl font-bold">Laporan tutup toko</h1>
          {isiLaporan}
        </AreaCetak>
      )}
    </div>
  );
}
