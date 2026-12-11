import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { LabaRugiBaris, LabaRugiDto, NilaiKategoriBiaya } from "@kakarut/shared";
import { LABEL_KATEGORI_BIAYA } from "@kakarut/shared";
import { Card, ErrorText, PageTitle, Spinner, inputClass } from "../../components/ui";
import { useBranch } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { formatRupiah, formatTanggal } from "../../lib/format";
import { LaporanTabs } from "./LaporanTabs";

/**
 * LAPORAN LABA RUGI BULANAN (permintaan pemilik 2026-12-11). Semua angka —
 * termasuk subtotal dan laba — dihitung server (`/laporan/laba-rugi`); layar
 * ini hanya menata.
 */
function Baris({ label, nilai, kurang, tebal, uji }: {
  label: string;
  nilai: number;
  kurang?: boolean;
  tebal?: boolean;
  uji?: string;
}) {
  return (
    <div className={`flex justify-between py-1 text-sm ${tebal ? "border-t font-semibold" : ""}`}>
      <span className={kurang ? "pl-3 text-stone-600" : ""}>{label}</span>
      <span data-testid={uji} className={nilai < 0 ? "text-red-600" : ""}>
        {kurang && nilai > 0 ? "− " : ""}{formatRupiah(nilai)}
      </span>
    </div>
  );
}

function DaftarKategori({ biaya }: { biaya: NilaiKategoriBiaya[] }) {
  return (
    <>
      {biaya.map((b) => (
        <Baris key={b.kategori} label={LABEL_KATEGORI_BIAYA[b.kategori]} nilai={b.nominal} kurang
          uji={`biaya-${b.kategori}`} />
      ))}
    </>
  );
}

function KartuLabaRugi({ r, judul }: { r: LabaRugiBaris; judul: string }) {
  return (
    <Card className="p-4" data-testid={`laba-rugi-${r.branch_id ?? "total"}`}>
      <div className="mb-2 font-semibold">{judul}</div>
      <Baris label="Omzet menu" nilai={r.omzet} />
      <Baris label="Diskon" nilai={r.diskon} kurang />
      <Baris label="Service charge" nilai={r.service} />
      <Baris label="Pendapatan" nilai={r.pendapatan} tebal uji="pendapatan" />
      <Baris label="HPP (bahan terpakai)" nilai={r.hpp} kurang />
      <Baris label="Laba kotor" nilai={r.laba_kotor} tebal uji="laba-kotor" />
      <div className="mt-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Biaya</div>
      <Baris label="Komisi ojol" nilai={r.komisi_ojol} kurang />
      <Baris label="Gaji karyawan" nilai={r.gaji} kurang uji="gaji" />
      <DaftarKategori biaya={r.biaya} />
      <Baris label="Bagian biaya bersama" nilai={r.biaya_bersama} kurang uji="biaya-bersama" />
      <Baris label="Total biaya" nilai={r.total_biaya} tebal uji="total-biaya" />
      <div className={`mt-2 flex justify-between rounded-lg px-3 py-2 text-base font-bold ${
        r.laba_bersih < 0 ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800"}`}>
        <span>{r.laba_bersih < 0 ? "Rugi bersih" : "Laba bersih"}</span>
        <span data-testid="laba-bersih">{formatRupiah(r.laba_bersih)}</span>
      </div>
    </Card>
  );
}

export function LaporanLabaRugiPage() {
  const { cabang } = useBranch();
  const [bulan, setBulan] = useState("");
  const [cabangFilter, setCabangFilter] = useState("all");
  const saring = `branch_id=${cabangFilter}${bulan ? `&bulan=${bulan}` : ""}`;
  const { data: lap, isLoading, error } = useQuery({
    queryKey: ["laporan-laba-rugi", saring],
    queryFn: () => api<LabaRugiDto>(`/laporan/laba-rugi?${saring}`),
  });

  return (
    <div>
      <PageTitle>Laporan</PageTitle>
      <LaporanTabs />
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-500">Bulan</label>
          <input type="month" data-testid="laba-rugi-bulan" className={inputClass}
            value={bulan || lap?.bulan || ""} onChange={(e) => setBulan(e.target.value)} />
        </div>
        {cabang.length > 0 && (
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-500">Cabang</label>
            <select value={cabangFilter} onChange={(e) => setCabangFilter(e.target.value)} className={inputClass}
              data-testid="laba-rugi-cabang">
              <option value="all">Semua cabang</option>
              {cabang.filter((b) => b.is_active).map((b) => (
                <option key={b.id} value={b.id}>{b.nama}</option>
              ))}
            </select>
          </div>
        )}
        <Link to="/laporan/biaya" className="text-sm text-orange-700 underline">Catat biaya →</Link>
      </Card>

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
          <div className="mb-3 text-sm text-stone-500">
            {formatTanggal(lap.dari)} – {formatTanggal(lap.sampai)}
          </div>
          {(lap.kas_laci_belum_dipilah.jumlah > 0 || lap.rutin_belum > 0 || lap.gaji_draft > 0) && (
            <Card className="mb-4 border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="laba-rugi-peringatan">
              <div className="font-semibold">Belum dihitung di laporan ini:</div>
              <ul className="ml-5 list-disc">
                {lap.kas_laci_belum_dipilah.jumlah > 0 && (
                  <li>
                    {lap.kas_laci_belum_dipilah.jumlah} kas keluar laci ({formatRupiah(lap.kas_laci_belum_dipilah.nominal)})
                    belum dipilah biaya atau setoran.
                  </li>
                )}
                {lap.rutin_belum > 0 && <li>{lap.rutin_belum} biaya rutin belum dicatat bulan ini.</li>}
                {lap.gaji_draft > 0 && <li>{lap.gaji_draft} periode gaji masih draft (belum final).</li>}
              </ul>
              <Link to="/laporan/biaya" className="underline">Lengkapi di halaman Biaya →</Link>
            </Card>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <KartuLabaRugi r={lap.total}
              judul={cabangFilter === "all" ? "Semua cabang" : lap.total.cabang_nama} />
            {lap.bersama.total > 0 && (
              <Card className="p-4">
                <div className="mb-2 font-semibold">Biaya bersama (sebelum dibagi)</div>
                <Baris label="Gaji kantor/pusat" nilai={lap.bersama.gaji} kurang />
                <DaftarKategori biaya={lap.bersama.biaya} />
                <Baris label="Total biaya bersama" nilai={lap.bersama.total} tebal uji="total-bersama" />
                <p className="mt-2 text-xs text-stone-500">
                  Dibagi ke cabang menurut porsi pendapatannya bulan ini.
                </p>
              </Card>
            )}
            {cabangFilter === "all" && lap.cabang.map((r) => (
              <KartuLabaRugi key={r.branch_id} r={r} judul={r.cabang_nama} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
