import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { LaporanVoidRefund } from "@kakarut/shared";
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
} from "../../lib/format";
import { unduhCsv } from "../../lib/unduh";
import { buatCsvVoidRefund } from "../../lib/voidRefundCsv";
import { LaporanTabs } from "./LaporanTabs";
import { PilihPeriode, usePeriodeLaporan } from "./PilihPeriode";
import { Ikon } from "../../components/Ikon";
import { ArrowDownIcon, BanIcon, CheckIcon, XIcon } from "lucide-react";

/**
 * LAPORAN VOID & REFUND (permintaan pemilik 2026-12-03) — setiap pengembalian
 * uang: pembatalan transaksi (void) dan refund sajian, dengan kasir, pelaku,
 * pemberi izin (PIN), alasan, dan nominal. Semua angka dari server.
 */
const METODE: Record<string, string> = {
  tunai: "Tunai",
  qris: "QRIS",
  transfer: "Transfer",
};

export function LaporanVoidRefundPage() {
  const { auth } = useAuth();
  const { cabang } = useBranch();
  const pilihCabang = bolehUrusKeuangan(auth?.user.role);
  const periode = usePeriodeLaporan();
  const { dari, sampai } = periode;
  const [cabangFilter, setCabangFilter] = useState("all");
  const [jenis, setJenis] = useState<
    "semua" | "void" | "refund" | "batal_pesanan"
  >("semua");
  const branchParam = pilihCabang ? `&branch_id=${cabangFilter}` : "";
  const {
    data: lap,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["laporan-void-refund", dari, sampai, cabangFilter],
    queryFn: () =>
      api<LaporanVoidRefund>(
        `/laporan/void-refund?dari=${dari}&sampai=${sampai}${branchParam}`,
      ),
  });
  const rows = (lap?.rows ?? []).filter(
    (r) => jenis === "semua" || r.jenis === jenis,
  );

  return (
    <div>
      <PageTitle>Laporan</PageTitle>
      <LaporanTabs />
      <div className="mb-3 text-sm text-stone-500">
        {dari === sampai
          ? formatTanggal(dari)
          : `${formatTanggal(dari)} – ${formatTanggal(sampai)}`}
      </div>
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <PilihPeriode periode={periode} />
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
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-500">
            Jenis
          </label>
          <select
            value={jenis}
            onChange={(e) => setJenis(e.target.value as typeof jenis)}
            className={inputClass}
            aria-label="Saring jenis"
          >
            <option value="semua">Void &amp; refund</option>
            <option value="void">Void (batal transaksi)</option>
            <option value="refund">Refund sajian</option>
            <option value="batal_pesanan">Batal sebelum bayar</option>
          </select>
        </div>
        {lap && rows.length > 0 && (
          <button
            type="button"
            data-testid="unduh-csv-void-refund"
            onClick={() =>
              unduhCsv(
                `void-refund-${dari}_${sampai}.csv`,
                buatCsvVoidRefund(rows),
              )
            }
            className={btnSecondary}
          >
            <Ikon i={ArrowDownIcon} /> Unduh CSV
          </button>
        )}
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
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Void
              </div>
              <div
                className="mt-1 text-xl font-bold text-red-600"
                data-testid="total-void"
              >
                {formatRupiah(lap.total_void)}
              </div>
              <div className="text-[11px] text-stone-400">
                {lap.jumlah_void} transaksi dibatalkan
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Refund
              </div>
              <div
                className="mt-1 text-xl font-bold text-amber-600"
                data-testid="total-refund"
              >
                {formatRupiah(lap.total_refund)}
              </div>
              <div className="text-[11px] text-stone-400">
                {lap.jumlah_refund} kejadian
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Batal sebelum bayar
              </div>
              <div
                className="mt-1 text-xl font-bold text-stone-700"
                data-testid="total-batal-pesanan"
              >
                {formatRupiah(lap.total_batal_pesanan)}
              </div>
              <div className="text-[11px] text-stone-400">
                {lap.jumlah_batal_pesanan} pesanan dapur · tak ada uang
                berpindah
              </div>
            </Card>
          </div>
          {lap.rows_terpotong && (
            <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Hanya 2000 kejadian terbaru yang ditampilkan — persempit
              periodenya.
            </div>
          )}
          {rows.length === 0 ? (
            <Card className="p-10 text-center text-sm text-stone-400">
              Tidak ada void maupun refund pada rentang ini.
            </Card>
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[860px]">
                <thead className="border-b border-stone-200 bg-stone-50">
                  <tr>
                    <th className={thClass}>Waktu</th>
                    <th className={thClass}>Jenis</th>
                    <th className={thClass}>Struk</th>
                    <th className={thClass}>Kasir</th>
                    <th className={thClass}>Oleh / Disetujui</th>
                    <th className={thClass}>Alasan</th>
                    <th className={`${thClass} text-right`}>Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {rows.map((r) => (
                    <tr
                      key={`${r.sale_id}:${r.waktu}:${r.jenis}`}
                      data-testid="baris-void-refund"
                      data-jenis={r.jenis}
                    >
                      <td className={`${tdClass} whitespace-nowrap text-sm`}>
                        {formatTanggalJam(r.waktu)}
                      </td>
                      <td className={tdClass}>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            r.jenis === "void"
                              ? "bg-red-100 text-red-700"
                              : r.jenis === "batal_pesanan"
                                ? "bg-stone-200 text-stone-700"
                                : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {r.jenis === "void"
                            ? <><Ikon i={XIcon} /> Void</>
                            : r.jenis === "batal_pesanan"
                              ? <><Ikon i={BanIcon} /> Batal pesanan</>
                              : "↩ Refund"}
                        </span>
                      </td>
                      <td className={`${tdClass} text-sm`}>
                        <div className="font-medium">{r.nomor}</div>
                        {r.cabang && (
                          <div className="text-[11px] text-stone-400">
                            {r.cabang}
                          </div>
                        )}
                        <div className="text-[11px] text-stone-500">
                          {r.item}
                        </div>
                      </td>
                      <td className={`${tdClass} text-sm`}>{r.kasir ?? "—"}</td>
                      <td className={`${tdClass} text-sm`}>
                        {r.oleh ?? "—"}
                        {r.disetujui_oleh && (
                          <div className="text-[11px] text-stone-500">
                            <Ikon i={CheckIcon} /> PIN {r.disetujui_oleh}
                          </div>
                        )}
                      </td>
                      <td className={`${tdClass} text-sm`}>
                        {r.alasan ?? <span className="text-stone-300">—</span>}
                      </td>
                      <td className={`${tdClass} text-right text-sm`}>
                        <div className="font-semibold">
                          {formatRupiah(r.nominal)}
                        </div>
                        <div className="text-[11px] text-stone-500">
                          {r.alokasi_kembali?.length
                            ? r.alokasi_kembali.map((b) => `${METODE[b.metode]} ${formatRupiah(b.nominal)}`).join(" · ")
                            : r.metode_kembali === null
                            ? "belum dibayar"
                            : (METODE[r.metode_kembali] ?? r.metode_kembali)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
