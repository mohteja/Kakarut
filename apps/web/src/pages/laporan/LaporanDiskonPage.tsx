import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { DiskonRow, LaporanDiskon } from "@kakarut/shared";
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
import { selCsv, selTeks } from "../../lib/bahanCsv";
import {
  formatAngka,
  formatRupiah,
  formatTanggal,
  formatTanggalJam,
} from "../../lib/format";
import { unduhCsv } from "../../lib/unduh";
import { LaporanTabs } from "./LaporanTabs";
import { PilihPeriode, usePeriodeLaporan } from "./PilihPeriode";
import { Ikon } from "../../components/Ikon";
import { ArrowDownIcon, CheckIcon, XIcon } from "lucide-react";

/**
 * LAPORAN DISKON (permintaan pemilik 2026-12-03) — tiap transaksi berdiskon:
 * kasir, besar diskon, alasan, dan pemberi PIN bila di atas batas kasir.
 * Semua angka dari server.
 */
function csvDiskon(rows: DiskonRow[]): string {
  const kepala = [
    "waktu",
    "nomor",
    "cabang",
    "kasir",
    "subtotal",
    "diskon",
    "persen",
    "alasan",
    "disetujui_oleh",
    "dibatalkan",
  ];
  const baris = rows.map((r) =>
    [
      r.waktu,
      selTeks(r.nomor),
      selTeks(r.cabang ?? ""),
      selTeks(r.kasir ?? ""),
      String(r.subtotal),
      String(r.diskon),
      String(r.persen),
      selTeks(r.alasan ?? ""),
      selTeks(r.disetujui_oleh ?? ""),
      r.dibatalkan ? "ya" : "",
    ]
      .map(selCsv)
      .join(","),
  );
  return [kepala.join(","), ...baris].join("\n");
}

export function LaporanDiskonPage() {
  const { auth } = useAuth();
  const { cabang } = useBranch();
  const pilihCabang = bolehUrusKeuangan(auth?.user.role);
  const periode = usePeriodeLaporan();
  const { dari, sampai } = periode;
  const [cabangFilter, setCabangFilter] = useState("all");
  const branchParam = pilihCabang ? `&branch_id=${cabangFilter}` : "";
  const {
    data: lap,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["laporan-diskon", dari, sampai, cabangFilter],
    queryFn: () =>
      api<LaporanDiskon>(
        `/laporan/diskon?dari=${dari}&sampai=${sampai}${branchParam}`,
      ),
  });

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
        {lap && lap.rows.length > 0 && (
          <button
            type="button"
            data-testid="unduh-csv-diskon"
            onClick={() =>
              unduhCsv(`diskon-${dari}_${sampai}.csv`, csvDiskon(lap.rows))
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
                Total diskon
              </div>
              <div
                className="mt-1 text-xl font-bold text-orange-600"
                data-testid="total-diskon"
              >
                {formatRupiah(lap.total_diskon)}
              </div>
              <div className="text-[11px] text-stone-400">
                {lap.jumlah} transaksi
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Dengan PIN
              </div>
              <div className="mt-1 text-xl font-bold text-stone-800">
                {lap.jumlah_dengan_pin}
              </div>
              <div className="text-[11px] text-stone-400">
                di atas batas kasir {formatAngka(lap.batas_persen)}%
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Tanpa alasan
              </div>
              <div className="mt-1 text-xl font-bold text-red-600">
                {lap.jumlah_tanpa_alasan}
              </div>
              <div className="text-[11px] text-stone-400">
                transaksi offline aplikasi lama
              </div>
            </Card>
          </div>
          {(lap.per_promo.length > 0 || lap.poin_ditukar.jumlah > 0) && (
            <Card className="mb-4 overflow-x-auto" data-testid="ringkasan-promo">
              <div className="border-b border-stone-200 px-4 py-2 text-sm font-semibold text-stone-700">
                Promo otomatis & poin member
                <span className="ml-2 text-[11px] font-normal text-stone-400">
                  tanpa nota dibatalkan
                </span>
              </div>
              <table className="w-full">
                <thead className="border-b border-stone-200 bg-stone-50">
                  <tr>
                    <th className={thClass}>Promo</th>
                    <th className={`${thClass} text-right`}>Nota</th>
                    <th className={`${thClass} text-right`}>Potongan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {lap.per_promo.map((p) => (
                    <tr key={p.promo_id} data-testid="baris-promo">
                      <td className={`${tdClass} text-sm`}>{p.nama}</td>
                      <td className={`${tdClass} text-right text-sm`}>{p.jumlah}</td>
                      <td className={`${tdClass} text-right text-sm font-semibold text-orange-700`}>
                        −{formatRupiah(p.total)}
                      </td>
                    </tr>
                  ))}
                  {lap.poin_ditukar.jumlah > 0 && (
                    <tr data-testid="baris-poin">
                      <td className={`${tdClass} text-sm`}>Penukaran poin member</td>
                      <td className={`${tdClass} text-right text-sm`}>{lap.poin_ditukar.jumlah}</td>
                      <td className={`${tdClass} text-right text-sm font-semibold text-orange-700`}>
                        −{formatRupiah(lap.poin_ditukar.total)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </Card>
          )}
          {lap.rows_terpotong && (
            <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Hanya 2000 transaksi terbaru yang ditampilkan — ringkasan di atas
              tetap dihitung dari semuanya.
            </div>
          )}
          {lap.rows.length === 0 ? (
            <Card className="p-10 text-center text-sm text-stone-400">
              Tidak ada diskon pada rentang ini.
            </Card>
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[820px]">
                <thead className="border-b border-stone-200 bg-stone-50">
                  <tr>
                    <th className={thClass}>Waktu</th>
                    <th className={thClass}>Struk</th>
                    <th className={thClass}>Kasir</th>
                    <th className={`${thClass} text-right`}>Subtotal</th>
                    <th className={`${thClass} text-right`}>Diskon</th>
                    <th className={thClass}>Alasan</th>
                    <th className={thClass}>Izin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {lap.rows.map((r) => (
                    <tr key={r.sale_id} data-testid="baris-diskon">
                      <td className={`${tdClass} whitespace-nowrap text-sm`}>
                        {formatTanggalJam(r.waktu)}
                      </td>
                      <td className={`${tdClass} text-sm`}>
                        <div className="font-medium">{r.nomor}</div>
                        {r.cabang && (
                          <div className="text-[11px] text-stone-400">
                            {r.cabang}
                          </div>
                        )}
                        {r.dibatalkan && (
                          <div className="text-[11px] font-semibold text-red-600">
                            <Ikon i={XIcon} /> dibatalkan
                          </div>
                        )}
                      </td>
                      <td className={`${tdClass} text-sm`}>{r.kasir ?? "—"}</td>
                      <td className={`${tdClass} text-right text-sm`}>
                        {formatRupiah(r.subtotal)}
                      </td>
                      <td className={`${tdClass} text-right text-sm`}>
                        <div className="font-semibold text-orange-700">
                          −{formatRupiah(r.diskon)}
                        </div>
                        <div className="text-[11px] text-stone-500">
                          {formatAngka(r.persen)}%
                        </div>
                      </td>
                      <td className={`${tdClass} text-sm`}>
                        {r.alasan ?? (
                          <span className="font-semibold text-red-600">
                            tanpa alasan
                          </span>
                        )}
                      </td>
                      <td className={`${tdClass} text-sm`}>
                        {r.disetujui_oleh ? (
                          <><Ikon i={CheckIcon} /> PIN {r.disetujui_oleh}</>
                        ) : (
                          <span className="text-stone-300">—</span>
                        )}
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
