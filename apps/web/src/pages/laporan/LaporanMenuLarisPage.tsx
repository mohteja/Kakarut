import { useQuery } from "@tanstack/react-query";
import { bolehUrusKeuangan } from "@kakarut/shared";
import { useState } from "react";
import { urutMenuLaris, type MenuLaris } from "@kakarut/shared";
import { Card, ErrorText, PageTitle, Spinner, inputClass } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useBranch } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { formatAngka, formatRupiah, formatTanggal } from "../../lib/format";
import { LaporanTabs } from "./LaporanTabs";
import { PilihPeriode, usePeriodeLaporan } from "./PilihPeriode";
import { Ikon } from "../../components/Ikon";
import { PackageIcon } from "lucide-react";

const MEDALI = ["🥇", "🥈", "🥉"];

export function LaporanMenuLarisPage() {
  const { auth } = useAuth();
  const { cabang } = useBranch();
  // Finance (2026-12-02) memilih cabang seperti manajemen.
  const isManajemen = bolehUrusKeuangan(auth?.user.role);
  // Periode tinggal di URL — terbawa antar tab laporan (lihat usePeriodeLaporan).
  const periode = usePeriodeLaporan();
  const { dari, sampai } = periode;
  const [cabangFilter, setCabangFilter] = useState("all");
  // metrik urut: "qty" (paling laris) atau "omzet" (paling cuan)
  const [urut, setUrut] = useState<"qty" | "omzet">("qty");

  const branchParam = isManajemen ? `&branch_id=${cabangFilter}` : "";

  const { data: lap, isLoading, error } = useQuery({
    queryKey: ["menu-laris", dari, sampai, isManajemen ? cabangFilter : "self"],
    queryFn: () => api<MenuLaris>(`/laporan/menu-laris?dari=${dari}&sampai=${sampai}${branchParam}`),
  });

  const items = urutMenuLaris(lap?.items ?? [], urut);
  const maks = items.length > 0 ? (urut === "qty" ? items[0].qty_total : items[0].omzet) : 0;

  return (
    <div>
      <PageTitle>Laporan</PageTitle>
      <LaporanTabs />
      <div className="mb-3 text-sm text-stone-500">
        {dari === sampai ? formatTanggal(dari) : `${formatTanggal(dari)} – ${formatTanggal(sampai)}`}
      </div>

      <Card className="mb-5 flex flex-wrap items-end gap-3 p-3">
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
          <label className="mb-1 block text-xs font-medium text-stone-500">Urutkan</label>
          <div className="flex overflow-hidden rounded-lg border border-stone-300 text-sm">
            <button
              onClick={() => setUrut("qty")}
              className={`px-3 py-2 font-medium ${urut === "qty" ? "bg-orange-600 text-white" : "bg-white text-stone-600 hover:bg-stone-50"}`}
            >
              Porsi terjual
            </button>
            <button
              onClick={() => setUrut("omzet")}
              className={`px-3 py-2 font-medium ${urut === "omzet" ? "bg-orange-600 text-white" : "bg-white text-stone-600 hover:bg-stone-50"}`}
            >
              Omzet
            </button>
          </div>
        </div>
      </Card>

      {/*
        MENUNGGU vs GAGAL. `isLoading || !lap` menyatukan keduanya, jadi
        permintaan yang ditolak membuat `lap` tetap `undefined` dan halaman
        berputar selamanya — TanStack sudah berhenti mencoba, layarnya tak
        pernah mengatakannya.
      */}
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
          <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-md">
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Total porsi</div>
              <div className="mt-1 text-xl font-bold text-stone-800">{formatAngka(lap.total_qty)}</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Total omzet</div>
              <div className="mt-1 text-xl font-bold text-orange-600">{formatRupiah(lap.total_omzet)}</div>
            </Card>
          </div>

          {items.length === 0 ? (
            <Card className="p-10 text-center text-sm text-stone-400">
              Belum ada penjualan pada rentang ini.
            </Card>
          ) : (
            <div className="space-y-1.5">
              {items.map((m, i) => {
                const nilai = urut === "qty" ? m.qty_total : m.omzet;
                const lebar = maks > 0 ? Math.max(4, Math.round((nilai / maks) * 100)) : 0;
                return (
                  <Card key={m.menu_id} className="relative overflow-hidden p-3">
                    {/* bar latar proporsional terhadap peringkat teratas */}
                    <div
                      className="absolute inset-y-0 left-0 bg-orange-50"
                      style={{ width: `${lebar}%` }}
                      aria-hidden
                    />
                    <div className="relative flex items-center gap-3">
                      <div className="w-7 shrink-0 text-center text-lg font-bold text-stone-400">
                        {i < 3 ? MEDALI[i] : i + 1}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {m.kode && (
                            <span className="shrink-0 rounded bg-orange-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-orange-700">
                              {m.kode}
                            </span>
                          )}
                          <span className="truncate font-semibold text-stone-800">{m.nama}</span>
                        </div>
                        {m.kategori && <div className="text-xs text-stone-400">{m.kategori}</div>}
                        {m.isi_paket && (
                          <div className="text-xs text-stone-500" data-testid="isi-paket">
                            <Ikon i={PackageIcon} /> Isi paket: {m.isi_paket}
                          </div>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-bold text-stone-800" data-testid="porsi-total">
                          {formatAngka(m.qty_total)} porsi
                        </div>
                        {m.qty_paket > 0 && (
                          <div className="text-[11px] text-stone-500" data-testid="porsi-paket">
                            {formatAngka(m.qty)} langsung + {formatAngka(m.qty_paket)} dari paket
                          </div>
                        )}
                        <div className="text-xs text-orange-600">{formatRupiah(m.omzet)}</div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
          <p className="mt-3 text-xs text-stone-500">
            Porsi menu yang keluar sebagai <b>isi paket</b> ikut dihitung di menu dasarnya
            (mis. paket Bakso + Es Teh menambah porsi Bakso), tapi omzetnya tetap milik baris paket.
            Kartu ringkasan di atas tidak menghitungnya dua kali.
          </p>

          {/* ADD-ON TERLARIS (permintaan pemilik 2026-12-01) */}
          <div className="mt-6" data-testid="addon-laris">
            <h2 className="mb-2 text-lg font-semibold text-stone-700">Add-on terlaris</h2>
            {lap.addons.length === 0 ? (
              <Card className="p-6 text-center text-sm text-stone-400">
                Tidak ada add-on terjual pada rentang ini.
              </Card>
            ) : (
              <Card className="divide-y divide-stone-100">
                {lap.addons.map((a) => (
                  <div key={`${a.grup}:${a.nama}`} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-stone-800">{a.nama}</div>
                      <div className="text-xs text-stone-400">{a.grup}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-bold text-stone-800">{formatAngka(a.jumlah)}×</div>
                      <div className="text-xs text-orange-600">
                        {a.omzet > 0 ? formatRupiah(a.omzet) : "gratis"}
                      </div>
                    </div>
                  </div>
                ))}
              </Card>
            )}
            <p className="mt-2 text-xs text-stone-500">
              Harga add-on sudah termasuk di omzet menunya — angka ini rinciannya, bukan tambahan.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
