import { useQuery } from "@tanstack/react-query";
import { bolehUrusKeuangan } from "@kakarut/shared";
import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import type { LaporanSelisihPemakaian, SelisihPemakaianRow, StatusSelisihPemakaian } from "@kakarut/shared";
import { AMBANG_SELISIH_PERSEN } from "@kakarut/shared";
import { Card, ErrorText, PageTitle, Spinner, inputClass, tdClass, thClass } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useBranch } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { formatAngka, formatRupiah, formatTanggal } from "../../lib/format";
import { LaporanTabs } from "./LaporanTabs";
import { PilihPeriode, usePeriodeLaporan } from "./PilihPeriode";
import { Penjelasan } from "../../components/Penjelasan";

/**
 * LAPORAN SELISIH PEMAKAIAN (permintaan pemilik 2026-12-01) — pemakaian bahan
 * menurut RESEP dibanding NYATA (hasil opname yang disetujui). Semua angka dari
 * server; layar ini hanya menampilkan.
 */
const STATUS: Record<StatusSelisihPemakaian, { label: string; kelas: string }> = {
  lebih: { label: "⬆ Pakai lebih", kelas: "bg-red-100 text-red-700" },
  kurang: { label: "⬇ Pakai kurang", kelas: "bg-sky-100 text-sky-700" },
  wajar: { label: "✓ Wajar", kelas: "bg-green-100 text-green-700" },
  belum_dihitung: { label: "Belum dihitung", kelas: "bg-stone-100 text-stone-500" },
  tanpa_resep: { label: "Tanpa resep", kelas: "bg-amber-100 text-amber-700" },
};

function qty(n: number | null, satuan: string) {
  return n === null ? "—" : `${formatAngka(n)} ${satuan}`;
}

export function LaporanSelisihPage() {
  const { auth } = useAuth();
  const { cabang } = useBranch();
  // Finance (2026-12-02) memilih cabang seperti manajemen.
  const isManajemen = bolehUrusKeuangan(auth?.user.role);
  const periode = usePeriodeLaporan();
  const { dari, sampai } = periode;
  const [cabangFilter, setCabangFilter] = useState("all");
  const [ambang, setAmbang] = useState(String(AMBANG_SELISIH_PERSEN));
  const [dibuka, setDibuka] = useState<string | null>(null);
  const ambangKirim = /^\d+(\.\d+)?$/.test(ambang) ? ambang : String(AMBANG_SELISIH_PERSEN);

  const branchParam = isManajemen ? `&branch_id=${cabangFilter}` : "";
  const { data: lap, isLoading, error } = useQuery({
    queryKey: ["selisih-pemakaian", dari, sampai, cabangFilter, ambangKirim],
    queryFn: () =>
      api<LaporanSelisihPemakaian>(
        `/laporan/selisih-pemakaian?dari=${dari}&sampai=${sampai}&ambang=${ambangKirim}${branchParam}`,
      ),
  });

  return (
    <div>
      <PageTitle>Laporan</PageTitle>
      <LaporanTabs />
      <div className="mb-3 text-sm text-stone-500">
        {dari === sampai ? formatTanggal(dari) : `${formatTanggal(dari)} – ${formatTanggal(sampai)}`}
      </div>

      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <PilihPeriode periode={periode} />
        {isManajemen && cabang.length > 0 && (
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-500">Cabang</label>
            <select value={cabangFilter} onChange={(e) => setCabangFilter(e.target.value)} className={inputClass}>
              <option value="all">Semua cabang</option>
              {cabang.filter((b) => b.is_active).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nama}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-500">Batas wajar (±%)</label>
          <input
            inputMode="decimal"
            value={ambang}
            onChange={(e) => setAmbang(e.target.value)}
            className={`${inputClass} w-24`}
            aria-label="Batas wajar persen"
          />
        </div>
      </Card>

      <Penjelasan id="laporan-selisih" judul="Cara membaca" className="mb-4">
        <b>Cara membaca:</b> <b>Resep</b> = pemakaian menurut resep dari penjualan. <b>Nyata</b> = resep
        ditambah selisih <b>opname yang sudah disetujui</b> (di luar waste &amp; koreksi pencatatan).
        <b> Pakai lebih</b> = di dapur dipakai lebih banyak dari resep (mis. kuah dituang lebih);{" "}
        <b>pakai kurang</b> = lebih sedikit (mis. seledri tak dipakai). Bahan tanpa opname pada
        periode ini <b>belum dihitung</b> — selisihnya tidak diketahui, bukan nol. Bahan yang
        <b> Lacak stok</b>-nya dimatikan tidak ikut.
      </Penjelasan>

      {isLoading ? (
        <Spinner />
      ) : error || !lap ? (
        <Card className="p-4">
          <ErrorText error={error ?? new Error("Laporan tidak dapat dimuat")} />
          <div className="mt-2 text-sm text-stone-500">
            Angkanya tidak ditampilkan karena datanya gagal dimuat — <b>bukan</b> berarti nol.
          </div>
        </Card>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Nilai selisih</div>
              <div
                className={`mt-1 text-xl font-bold ${lap.total_nilai_selisih > 0 ? "text-red-600" : "text-stone-800"}`}
                data-testid="total-nilai-selisih"
              >
                {formatRupiah(lap.total_nilai_selisih)}
              </div>
              <div className="text-[11px] text-stone-400">positif = bahan terpakai lebih dari resep</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Waste tercatat</div>
              <div className="mt-1 text-xl font-bold text-stone-800">{formatRupiah(lap.total_nilai_waste)}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Lewat batas</div>
              <div className="mt-1 text-xl font-bold text-orange-600" data-testid="jumlah-lewat-ambang">
                {lap.jumlah_lewat_ambang} bahan
              </div>
              <div className="text-[11px] text-stone-400">selisih lebih dari ±{lap.ambang_persen}%</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Belum dihitung</div>
              <div className="mt-1 text-xl font-bold text-stone-500">{lap.jumlah_belum_dihitung} bahan</div>
              <div className="text-[11px] text-stone-400">tak ada opname di periode ini</div>
            </Card>
          </div>

          {lap.rows.length === 0 ? (
            <Card className="p-10 text-center text-sm text-stone-400">
              Belum ada pemakaian bahan maupun opname pada rentang ini.
            </Card>
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[720px]">
                <thead className="border-b border-stone-200 bg-stone-50">
                  <tr>
                    <th className={thClass}>Bahan</th>
                    <th className={`${thClass} text-right`}>Resep</th>
                    <th className={`${thClass} text-right`}>Nyata</th>
                    <th className={`${thClass} text-right`}>Selisih</th>
                    <th className={`${thClass} text-right`}>Nilai</th>
                    <th className={`${thClass} text-right`}>Waste</th>
                    <th className={thClass}>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {lap.rows.map((r) => (
                    <BarisSelisih
                      key={r.ingredient_id}
                      r={r}
                      terbuka={dibuka === r.ingredient_id}
                      onToggle={() => setDibuka(dibuka === r.ingredient_id ? null : r.ingredient_id)}
                    />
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

function BarisSelisih({ r, terbuka, onToggle }: { r: SelisihPemakaianRow; terbuka: boolean; onToggle: () => void }) {
  const st = STATUS[r.status];
  const adaSaran = r.saran.length > 0;
  return (
    <Fragment>
      <tr data-testid="baris-selisih" data-status={r.status}>
        <td className={`${tdClass} font-medium`}>
          {r.nama}
          {r.kali_opname > 0 && (
            <div className="text-[11px] font-normal text-stone-400">{r.kali_opname}× opname</div>
          )}
        </td>
        <td className={`${tdClass} text-right`}>{qty(r.pakai_resep, r.satuan)}</td>
        <td className={`${tdClass} text-right`}>{qty(r.pakai_nyata, r.satuan)}</td>
        <td className={`${tdClass} text-right`}>
          {r.status === "belum_dihitung" ? (
            "—"
          ) : (
            <>
              <div className={r.selisih > 0 ? "text-red-700" : r.selisih < 0 ? "text-sky-700" : ""}>
                {r.selisih > 0 ? "+" : ""}
                {qty(r.selisih, r.satuan)}
              </div>
              {r.persen !== null && (
                <div className="text-[11px] text-stone-500">
                  {r.persen > 0 ? "+" : ""}
                  {formatAngka(r.persen)}%
                </div>
              )}
            </>
          )}
        </td>
        <td className={`${tdClass} text-right`}>
          {r.status === "belum_dihitung" ? "—" : formatRupiah(r.nilai_selisih)}
        </td>
        <td className={`${tdClass} text-right`}>{r.waste > 0 ? qty(r.waste, r.satuan) : "—"}</td>
        <td className={tdClass}>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${st.kelas}`}>{st.label}</span>
          {adaSaran && (
            <button
              type="button"
              onClick={onToggle}
              data-testid="tombol-saran"
              className="ml-2 text-xs font-medium text-orange-600 hover:underline"
            >
              {terbuka ? "Tutup" : "Saran resep"}
            </button>
          )}
        </td>
      </tr>
      {terbuka && adaSaran && (
        <tr className="bg-orange-50/50" data-testid="saran-resep">
          <td colSpan={7} className="px-4 py-3 text-sm">
            <div className="mb-1 text-stone-600">
              Pemakaian nyata ≈ <b>{formatAngka(r.faktor ?? 0)}×</b> resep. Takaran per porsi yang
              sesuai kenyataan:
            </div>
            <ul className="space-y-1">
              {r.saran.map((s) => (
                <li key={s.menu_id} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-stone-800">{s.menu_nama}</span>
                  <span className="text-stone-500">
                    {formatAngka(s.qty_resep)} → <b className="text-stone-800">{formatAngka(s.qty_saran)}</b>{" "}
                    {r.satuan}
                  </span>
                  <Link to={`/menu/${s.menu_id}/edit`} className="text-xs font-medium text-orange-600 hover:underline">
                    Ubah resep →
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mt-2 text-xs text-stone-500">
              Saran ini dari satu periode; pastikan polanya berulang sebelum mengubah resep. Kalau
              bahannya sering tak dipakai sesuai permintaan tamu, pertimbangkan add-on "Tanpa …" (angka
              minus) daripada mengecilkan resep.
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}
