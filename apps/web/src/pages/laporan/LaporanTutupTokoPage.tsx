import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { LaporanTutupToko, PerMetode } from "@kakarut/shared";
import { bolehUrusKeuangan } from "@kakarut/shared";
import {
  Card,
  ErrorText,
  PageTitle,
  Spinner,
  btnSecondary,
  inputClass,
  tdClass,
  thClass,
} from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useBranch } from "../../context/BranchContext";
import { api } from "../../lib/api";
import {
  formatRupiah,
  formatTanggal,
  formatTanggalJam,
  hariIniWIB,
} from "../../lib/format";
import { LaporanTabs } from "./LaporanTabs";

/**
 * LAPORAN TUTUP TOKO (permintaan pemilik 2026-12-10, poin 5 perbandingan POS)
 * — satu hari, semua shift digabung. Semua angka dari server; layar ini hanya
 * menampilkan dan mencetak.
 */
const LABEL_METODE: Record<keyof PerMetode, string> = {
  tunai: "Tunai",
  qris: "QRIS",
  transfer: "Transfer",
};
const METODE: (keyof PerMetode)[] = ["tunai", "qris", "transfer"];
const LABEL_STATUS: Record<string, string> = {
  pas: "Pas",
  menunggu: "Menunggu ACC",
  disetujui: "Disetujui",
  ditolak: "Ditolak",
};

function Baris({
  label,
  nilai,
  tebal,
  warna,
}: {
  label: string;
  nilai: string;
  tebal?: boolean;
  warna?: string;
}) {
  return (
    <div
      className={`flex justify-between py-0.5 text-sm ${tebal ? "font-bold" : ""}`}
    >
      <span className="text-stone-600">{label}</span>
      <span className={`tabular-nums ${warna ?? "text-stone-800"}`}>
        {nilai}
      </span>
    </div>
  );
}

export function LaporanTutupTokoPage() {
  const { auth } = useAuth();
  const { cabang } = useBranch();
  const pilihCabang = bolehUrusKeuangan(auth?.user.role);
  const [tanggal, setTanggal] = useState(hariIniWIB());
  const [cabangFilter, setCabangFilter] = useState("all");
  const branchParam = pilihCabang ? `&branch_id=${cabangFilter}` : "";
  const {
    data: lap,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["laporan-tutup-toko", tanggal, cabangFilter],
    queryFn: () =>
      api<LaporanTutupToko>(
        `/laporan/tutup-toko?tanggal=${tanggal}${branchParam}`,
      ),
  });
  const namaCabang =
    cabangFilter === "all"
      ? "Semua cabang"
      : (cabang.find((b) => b.id === cabangFilter)?.nama ?? "");

  return (
    <div>
      <div className="print:hidden">
        <PageTitle>Laporan</PageTitle>
        <LaporanTabs />
      </div>
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3 print:hidden">
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-500">
            Tanggal
          </label>
          <input
            type="date"
            value={tanggal}
            max={hariIniWIB()}
            onChange={(e) => e.target.value && setTanggal(e.target.value)}
            className={inputClass}
            aria-label="Tanggal tutup toko"
          />
        </div>
        {pilihCabang && cabang.length > 0 && (
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-500">
              Cabang
            </label>
            <select
              value={cabangFilter}
              onChange={(e) => setCabangFilter(e.target.value)}
              className={inputClass}
            >
              <option value="all">Semua cabang</option>
              {cabang
                .filter((b) => b.is_active)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nama}
                  </option>
                ))}
            </select>
          </div>
        )}
        <button
          type="button"
          onClick={() => window.print()}
          className={btnSecondary}
          data-testid="cetak-tutup-toko"
        >
          🖨 Cetak
        </button>
      </Card>

      {isLoading ? (
        <Spinner />
      ) : error || !lap ? (
        <Card className="p-4">
          <ErrorText error={error ?? new Error("Laporan tidak dapat dimuat")} />
          <div className="mt-2 text-sm text-stone-500">
            Angkanya tidak ditampilkan karena datanya gagal dimuat —{" "}
            <b>bukan</b> berarti nol.
          </div>
        </Card>
      ) : (
        <div className="space-y-4" data-testid="laporan-tutup-toko">
          <div>
            <h2 className="text-lg font-bold text-stone-800">
              Laporan Tutup Toko
            </h2>
            <div className="text-sm text-stone-500">
              {formatTanggal(lap.tanggal)} · {namaCabang}
            </div>
          </div>
          {lap.shift_masih_terbuka > 0 && (
            <div
              className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"
              data-testid="shift-masih-terbuka"
            >
              ⚠ {lap.shift_masih_terbuka} shift masih terbuka — angka hari ini
              belum final.
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
                Penjualan
              </div>
              {METODE.map((m) => (
                <Baris
                  key={m}
                  label={LABEL_METODE[m]}
                  nilai={formatRupiah(lap.penjualan.per_metode[m])}
                />
              ))}
              <div className="my-1 border-t border-stone-200" />
              <Baris
                label="Total penjualan"
                nilai={formatRupiah(lap.penjualan.total_kotor)}
                tebal
              />
              <Baris
                label="Transaksi"
                nilai={`${lap.penjualan.jumlah_transaksi}×`}
              />
              <Baris
                label="Diskon diberikan"
                nilai={formatRupiah(lap.penjualan.diskon)}
                warna="text-orange-700"
              />
              {lap.penjualan.service > 0 && (
                <Baris label="Service" nilai={formatRupiah(lap.penjualan.service)} />
              )}
              <Baris label="PB1" nilai={formatRupiah(lap.penjualan.pb1)} />
            </Card>
            <Card className="p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
                Uang kembali &amp; pembatalan
              </div>
              <Baris
                label={`Void (${lap.pengembalian.void_jumlah})`}
                nilai={formatRupiah(lap.pengembalian.void_total)}
                warna="text-red-600"
              />
              <Baris
                label={`Refund (${lap.pengembalian.refund_jumlah})`}
                nilai={formatRupiah(lap.pengembalian.refund_total)}
                warna="text-amber-700"
              />
              {METODE.map((m) => (
                <Baris
                  key={m}
                  label={`· kembali lewat ${LABEL_METODE[m]}`}
                  nilai={formatRupiah(lap.pengembalian.per_metode[m])}
                />
              ))}
              <Baris
                label={`Batal sebelum bayar (${lap.batal_pesanan.jumlah})`}
                nilai={formatRupiah(lap.batal_pesanan.nilai)}
              />
              <div className="my-1 border-t border-stone-200" />
              <Baris
                label="Kas masuk laci"
                nilai={formatRupiah(lap.kas.masuk)}
                warna="text-green-700"
              />
              <Baris
                label="Kas keluar laci"
                nilai={formatRupiah(lap.kas.keluar)}
                warna="text-red-600"
              />
            </Card>
          </div>
          <Card className="p-4">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
              Penerimaan bersih (penjualan − uang kembali)
            </div>
            <div className="grid gap-x-6 sm:grid-cols-4">
              {METODE.map((m) => (
                <Baris
                  key={m}
                  label={LABEL_METODE[m]}
                  nilai={formatRupiah(lap.bersih[m])}
                />
              ))}
              <Baris
                label="Total"
                nilai={formatRupiah(lap.total_bersih)}
                tebal
              />
            </div>
          </Card>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead className="border-b border-stone-200 bg-stone-50">
                <tr>
                  <th className={thClass}>Shift</th>
                  <th className={`${thClass} text-right`}>Modal</th>
                  <th className={`${thClass} text-right`}>Tunai</th>
                  <th className={`${thClass} text-right`}>Kas ±</th>
                  <th className={`${thClass} text-right`}>Kas seharusnya</th>
                  <th className={`${thClass} text-right`}>Uang fisik</th>
                  <th className={`${thClass} text-right`}>Selisih</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {lap.shift.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="p-6 text-center text-sm text-stone-400"
                    >
                      Tidak ada shift dibuka pada tanggal ini.
                    </td>
                  </tr>
                ) : (
                  lap.shift.map((s) => (
                    <tr key={s.id} data-testid="baris-shift-tutup-toko">
                      <td className={`${tdClass} text-sm`}>
                        <div className="font-medium">{s.dibuka_oleh}</div>
                        <div className="text-[11px] text-stone-500">
                          {s.branch_nama} · {formatTanggalJam(s.dibuka_pada)} →{" "}
                          {s.ditutup_pada
                            ? formatTanggalJam(s.ditutup_pada)
                            : "masih terbuka"}
                        </div>
                      </td>
                      <td className={`${tdClass} text-right text-sm`}>
                        {formatRupiah(s.modal_awal)}
                      </td>
                      <td className={`${tdClass} text-right text-sm`}>
                        {formatRupiah(s.penjualan_tunai)}
                      </td>
                      <td className={`${tdClass} text-right text-xs`}>
                        <div className="text-green-700">
                          +{formatRupiah(s.kas_masuk)}
                        </div>
                        <div className="text-red-600">
                          −{formatRupiah(s.kas_keluar)}
                        </div>
                      </td>
                      <td
                        className={`${tdClass} text-right text-sm font-semibold`}
                      >
                        {formatRupiah(s.kas_sistem)}
                      </td>
                      <td className={`${tdClass} text-right text-sm`}>
                        {s.uang_fisik != null
                          ? formatRupiah(s.uang_fisik)
                          : "—"}
                      </td>
                      <td className={`${tdClass} text-right text-sm`}>
                        {s.selisih == null ? (
                          "—"
                        ) : (
                          <span
                            className={
                              Math.abs(s.selisih) < 1
                                ? "text-green-700"
                                : s.selisih < 0
                                  ? "text-red-600"
                                  : "text-amber-700"
                            }
                          >
                            {formatRupiah(s.selisih)}
                          </span>
                        )}
                        {s.status_selisih && (
                          <div className="text-[11px] text-stone-500">
                            {LABEL_STATUS[s.status_selisih]}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <div
              className="flex justify-end border-t border-stone-200 px-4 py-2 text-sm font-bold"
              data-testid="total-selisih"
            >
              {lap.shift_terpotong && (
                <span className="mr-auto font-normal text-amber-700">
                  Daftar shift dipotong — terlalu banyak shift hari ini; total
                  dari yang tampil.
                </span>
              )}
              Total selisih: {formatRupiah(lap.total_selisih)}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
