import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import type {
  BiayaRow,
  BiayaRutinRow,
  DaftarBiayaDto,
  KasLaciBiayaRow,
  KategoriBiaya,
} from "@kakarut/shared";
import { KATEGORI_BIAYA, LABEL_KATEGORI_BIAYA, MAKS_JUMLAH_BULAN_BIAYA } from "@kakarut/shared";
import {
  Card,
  ErrorText,
  PageTitle,
  Spinner,
  btnPrimary,
  btnSecondary,
  inputClass,
  tdClass,
  thClass,
} from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useBranch } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { formatRupiah, formatTanggalJam } from "../../lib/format";
import { uuidV4 } from "../../lib/idempoten";
import { LaporanTabs } from "./LaporanTabs";

/**
 * BIAYA OPERASIONAL (permintaan pemilik 2026-12-11) — bahan laporan laba rugi:
 * catatan biaya bulan ini, biaya rutin yang belum dicatat, dan pemilahan kas
 * keluar laci. Porsi per bulan dihitung server.
 */
const SEGARKAN = ["biaya", "biaya-rutin", "laporan-laba-rugi"];

function labelCabang(r: { branch_id: string | null; cabang_nama: string | null }) {
  return r.branch_id ? r.cabang_nama ?? "—" : "Bersama";
}

function PilihKategori({ nilai, ubah, uji }: { nilai: KategoriBiaya; ubah: (k: KategoriBiaya) => void; uji?: string }) {
  return (
    <select className={inputClass} value={nilai} data-testid={uji}
      onChange={(e) => ubah(e.target.value as KategoriBiaya)}>
      {KATEGORI_BIAYA.map((k) => <option key={k} value={k}>{LABEL_KATEGORI_BIAYA[k]}</option>)}
    </select>
  );
}

function PilihCabangBiaya({ nilai, ubah, uji }: { nilai: string; ubah: (v: string) => void; uji?: string }) {
  const { cabang } = useBranch();
  return (
    <select className={inputClass} value={nilai} data-testid={uji} onChange={(e) => ubah(e.target.value)}>
      <option value="">Bersama (dibagi ke semua cabang)</option>
      {cabang.filter((b) => b.is_active).map((b) => <option key={b.id} value={b.id}>{b.nama}</option>)}
    </select>
  );
}

function useSegarkan() {
  const qc = useQueryClient();
  return () => {
    for (const k of SEGARKAN) qc.invalidateQueries({ queryKey: [k] });
  };
}

function FormBiaya({ bulan }: { bulan: string }) {
  const segarkan = useSegarkan();
  const [kunci, setKunci] = useState(uuidV4);
  const [kategori, setKategori] = useState<KategoriBiaya>("sewa");
  const [nama, setNama] = useState("");
  const [angka, setAngka] = useState("");
  const [cabangId, setCabangId] = useState("");
  const [jumlahBulan, setJumlahBulan] = useState("1");
  const [catatan, setCatatan] = useState("");
  const simpan = useMutation({
    mutationFn: () => api<BiayaRow>("/biaya", {
      method: "POST",
      body: {
        client_ref: kunci, branch_id: cabangId || null, kategori, nama: nama.trim(), nominal: Number(angka),
        bulan, jumlah_bulan: Number(jumlahBulan) || 1, catatan: catatan.trim() || null,
      },
    }),
    onSuccess: () => {
      setKunci(uuidV4());
      setNama("");
      setAngka("");
      setCatatan("");
      setJumlahBulan("1");
      segarkan();
    },
  });
  return (
    <Card className="p-4">
      <div className="mb-2 font-semibold">Catat biaya {bulan}</div>
      <fieldset className="grid gap-2 sm:grid-cols-2" disabled={simpan.isPending}>
        <label className="text-sm">Kategori<PilihKategori nilai={kategori} ubah={setKategori} uji="biaya-kategori" /></label>
        <label className="text-sm">Nama biaya
          <input className={inputClass} value={nama} maxLength={120} data-testid="biaya-nama"
            placeholder="mis. Sewa ruko Januari" onChange={(e) => setNama(e.target.value)} />
        </label>
        <label className="text-sm">Nominal (Rp)
          <input className={inputClass} inputMode="numeric" value={angka} data-testid="biaya-nominal"
            onChange={(e) => setAngka(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label className="text-sm">Cabang<PilihCabangBiaya nilai={cabangId} ubah={setCabangId} uji="biaya-cabang" /></label>
        <label className="text-sm">Dibagi rata ke (bulan)
          <input className={inputClass} inputMode="numeric" value={jumlahBulan} data-testid="biaya-jumlah-bulan"
            onChange={(e) => setJumlahBulan(e.target.value.replace(/\D/g, "").slice(0, 2))} />
          <span className="text-xs text-stone-500">
            1 = bulan ini saja; 12 untuk sewa setahun (maks. {MAKS_JUMLAH_BULAN_BIAYA}).
          </span>
        </label>
        <label className="text-sm">Catatan
          <input className={inputClass} value={catatan} maxLength={300} onChange={(e) => setCatatan(e.target.value)} />
        </label>
        <div className="sm:col-span-2">
          <button type="button" className={btnPrimary} data-testid="biaya-simpan"
            disabled={!nama.trim() || !Number(angka)} onClick={() => simpan.mutate()}>
            {simpan.isPending ? "Menyimpan…" : "Simpan biaya"}
          </button>
          <ErrorText error={simpan.error} />
        </div>
      </fieldset>
    </Card>
  );
}

function RutinBelum({ r, bulan }: { r: BiayaRutinRow; bulan: string }) {
  const segarkan = useSegarkan();
  const [kunci] = useState(uuidV4);
  const [angka, setAngka] = useState(r.nominal_perkiraan ? String(Math.round(r.nominal_perkiraan)) : "");
  const catat = useMutation({
    mutationFn: () => api<BiayaRow>("/biaya", {
      method: "POST",
      body: {
        client_ref: kunci, branch_id: r.branch_id, kategori: r.kategori, nama: r.nama,
        nominal: Number(angka), bulan, jumlah_bulan: 1, rutin_id: r.id,
      },
    }),
    onSuccess: segarkan,
  });
  return (
    <div className="flex flex-wrap items-center gap-2 border-t py-2 text-sm" data-testid={`rutin-belum-${r.id}`}>
      <div className="min-w-40 flex-1">
        <div className="font-medium">{r.nama}</div>
        <div className="text-xs text-stone-500">{LABEL_KATEGORI_BIAYA[r.kategori]} · {labelCabang(r)}</div>
      </div>
      <input className={`${inputClass} w-36`} inputMode="numeric" value={angka} aria-label={`Nominal ${r.nama}`}
        data-testid="rutin-nominal" onChange={(e) => setAngka(e.target.value.replace(/\D/g, ""))} />
      <button type="button" className={btnSecondary} disabled={!Number(angka) || catat.isPending}
        data-testid="rutin-catat" onClick={() => catat.mutate()}>
        {catat.isPending ? "Mencatat…" : "Catat"}
      </button>
      <ErrorText error={catat.error} />
    </div>
  );
}

function PilahKas({ r }: { r: KasLaciBiayaRow }) {
  const segarkan = useSegarkan();
  const nilai = r.jenis_keluar === "biaya" ? `biaya:${r.kategori_biaya}` : r.jenis_keluar ?? "";
  const pilah = useMutation({
    mutationFn: (v: string) => api<KasLaciBiayaRow>(`/biaya/kas-laci/${r.id}`, {
      method: "PATCH",
      body: v === "setoran"
        ? { jenis_keluar: "setoran", kategori_biaya: null }
        : { jenis_keluar: "biaya", kategori_biaya: v.slice("biaya:".length) },
    }),
    onSuccess: segarkan,
  });
  return (
    <tr className={r.jenis_keluar ? "" : "bg-amber-50"} data-testid={`kas-laci-${r.id}`}>
      <td className={tdClass}>{formatTanggalJam(r.waktu)}</td>
      <td className={tdClass}>{r.cabang_nama}</td>
      <td className={tdClass}>{r.alasan}<div className="text-xs text-stone-500">{r.kasir}</div></td>
      <td className={`${tdClass} text-right`}>{formatRupiah(r.nominal)}</td>
      <td className={tdClass}>
        <select className={inputClass} value={nilai} disabled={pilah.isPending} data-testid="kas-laci-jenis"
          onChange={(e) => e.target.value && pilah.mutate(e.target.value)}>
          {!r.jenis_keluar && <option value="">— Belum dipilah —</option>}
          <option value="setoran">Setoran / ambil uang (bukan biaya)</option>
          {KATEGORI_BIAYA.map((k) => <option key={k} value={`biaya:${k}`}>Biaya: {LABEL_KATEGORI_BIAYA[k]}</option>)}
        </select>
        <ErrorText error={pilah.error} />
      </td>
    </tr>
  );
}

function KelolaRutin() {
  const segarkan = useSegarkan();
  const { data: rutin, error } = useQuery({
    queryKey: ["biaya-rutin"],
    queryFn: () => api<BiayaRutinRow[]>("/biaya/rutin"),
  });
  const [kategori, setKategori] = useState<KategoriBiaya>("listrik_air");
  const [nama, setNama] = useState("");
  const [angka, setAngka] = useState("");
  const [cabangId, setCabangId] = useState("");
  const tambah = useMutation({
    mutationFn: () => api<BiayaRutinRow>("/biaya/rutin", {
      method: "POST",
      body: { branch_id: cabangId || null, kategori, nama: nama.trim(), nominal_perkiraan: Number(angka) || 0 },
    }),
    onSuccess: () => {
      setNama("");
      setAngka("");
      segarkan();
    },
  });
  const ubahAktif = useMutation({
    mutationFn: (r: BiayaRutinRow) => api<BiayaRutinRow>(`/biaya/rutin/${r.id}`, {
      method: "PUT",
      body: {
        branch_id: r.branch_id, kategori: r.kategori, nama: r.nama,
        nominal_perkiraan: r.nominal_perkiraan, aktif: !r.aktif,
      },
    }),
    onSuccess: segarkan,
  });
  return (
    <details className="rounded-lg border bg-white p-4">
      <summary className="font-semibold">Daftar biaya rutin</summary>
      <p className="my-2 text-sm text-stone-500">
        Biaya yang muncul tiap bulan (sewa, listrik, internet). Setiap bulan ia tampil sebagai
        "belum dicatat" sampai nominalnya diisi.
      </p>
      <ErrorText error={error ?? ubahAktif.error} />
      {rutin?.map((r) => (
        <div key={r.id} className="flex items-center justify-between border-t py-2 text-sm">
          <div className={r.aktif ? "" : "text-stone-400 line-through"}>
            {r.nama} · {LABEL_KATEGORI_BIAYA[r.kategori]} · {labelCabang(r)}
            {r.nominal_perkiraan > 0 && <> · ± {formatRupiah(r.nominal_perkiraan)}</>}
          </div>
          <button type="button" className={btnSecondary} onClick={() => ubahAktif.mutate(r)}>
            {r.aktif ? "Nonaktifkan" : "Aktifkan"}
          </button>
        </div>
      ))}
      <fieldset className="mt-3 grid gap-2 sm:grid-cols-2" disabled={tambah.isPending}>
        <label className="text-sm">Kategori<PilihKategori nilai={kategori} ubah={setKategori} uji="rutin-kategori" /></label>
        <label className="text-sm">Nama
          <input className={inputClass} value={nama} maxLength={120} data-testid="rutin-nama"
            onChange={(e) => setNama(e.target.value)} />
        </label>
        <label className="text-sm">Perkiraan per bulan (Rp)
          <input className={inputClass} inputMode="numeric" value={angka} data-testid="rutin-perkiraan"
            onChange={(e) => setAngka(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label className="text-sm">Cabang<PilihCabangBiaya nilai={cabangId} ubah={setCabangId} /></label>
        <div className="sm:col-span-2">
          <button type="button" className={btnSecondary} disabled={!nama.trim()} data-testid="rutin-tambah"
            onClick={() => tambah.mutate()}>
            {tambah.isPending ? "Menyimpan…" : "Tambah biaya rutin"}
          </button>
          <ErrorText error={tambah.error} />
        </div>
      </fieldset>
    </details>
  );
}

export function BiayaPage() {
  const { auth } = useAuth();
  const { cabang } = useBranch();
  const segarkan = useSegarkan();
  const [bulan, setBulan] = useState("");
  const [cabangFilter, setCabangFilter] = useState("all");
  const saring = `branch_id=${cabangFilter}${bulan ? `&bulan=${bulan}` : ""}`;
  const { data: d, isLoading, error } = useQuery({
    queryKey: ["biaya", saring],
    queryFn: () => api<DaftarBiayaDto>(`/biaya?${saring}`),
  });
  const hapus = useMutation({
    mutationFn: (id: string) => api(`/biaya/${id}`, { method: "DELETE" }),
    onSuccess: segarkan,
  });

  return (
    <div>
      <PageTitle>Laporan</PageTitle>
      <LaporanTabs />
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-500">Bulan</label>
          <input type="month" className={inputClass} data-testid="biaya-bulan"
            value={bulan || d?.bulan || ""} onChange={(e) => setBulan(e.target.value)} />
        </div>
        {cabang.length > 0 && (
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-500">Cabang</label>
            <select value={cabangFilter} onChange={(e) => setCabangFilter(e.target.value)} className={inputClass}>
              <option value="all">Semua cabang</option>
              {cabang.filter((b) => b.is_active).map((b) => <option key={b.id} value={b.id}>{b.nama}</option>)}
            </select>
          </div>
        )}
        {/* Laba rugi memuat gaji — admin ditolak server (cermin LaporanTabs). */}
        {auth?.user.role !== "admin" && (
          <Link to="/laporan/laba-rugi" className="text-sm text-orange-700 underline">Lihat laba rugi →</Link>
        )}
      </Card>

      {isLoading ? (
        <Spinner />
      ) : error || !d ? (
        <Card className="p-4">
          <ErrorText error={error ?? new Error("Daftar biaya tidak dapat dimuat")} />
        </Card>
      ) : (
        <div className="grid gap-4">
          {d.rutin_belum.length > 0 && (
            <Card className="border-amber-300 p-4">
              <div className="font-semibold">Biaya rutin belum dicatat ({d.rutin_belum.length})</div>
              {d.rutin_belum.map((r) => <RutinBelum key={r.id} r={r} bulan={d.bulan} />)}
            </Card>
          )}
          <FormBiaya bulan={d.bulan} />
          <Card className="overflow-x-auto p-4">
            <div className="mb-2 font-semibold">Biaya yang ditanggung bulan {d.bulan}</div>
            <ErrorText error={hapus.error} />
            {d.items.length === 0 ? (
              <p className="text-sm text-stone-500">Belum ada biaya tercatat untuk bulan ini.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={thClass}>Biaya</th>
                    <th className={thClass}>Cabang</th>
                    <th className={`${thClass} text-right`}>Nominal</th>
                    <th className={`${thClass} text-right`}>Bulan ini</th>
                    <th className={thClass} />
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((r) => (
                    <tr key={r.id} data-testid={`biaya-${r.id}`}>
                      <td className={tdClass}>
                        {r.nama}
                        <div className="text-xs text-stone-500">
                          {LABEL_KATEGORI_BIAYA[r.kategori]} · {r.dicatat_oleh}
                          {r.jumlah_bulan > 1 && <> · dibagi {r.jumlah_bulan} bulan mulai {r.bulan}</>}
                        </div>
                      </td>
                      <td className={tdClass}>{labelCabang(r)}</td>
                      <td className={`${tdClass} text-right`}>{formatRupiah(r.nominal)}</td>
                      <td className={`${tdClass} text-right font-medium`} data-testid="biaya-porsi">
                        {formatRupiah(r.porsi_bulan)}
                      </td>
                      <td className={tdClass}>
                        <button type="button" className="text-xs text-red-600 underline" data-testid="biaya-hapus"
                          disabled={hapus.isPending}
                          onClick={() => window.confirm(`Hapus biaya "${r.nama}"?`) && hapus.mutate(r.id)}>
                          Hapus
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card className="overflow-x-auto p-4">
            <div className="mb-1 font-semibold">Kas keluar dari laci kasir</div>
            <p className="mb-2 text-sm text-stone-500">
              Hanya yang dipilah sebagai biaya yang masuk laba rugi. Setoran atau uang yang diambil owner bukan biaya.
            </p>
            {d.kas_laci.length === 0 ? (
              <p className="text-sm text-stone-500">Tidak ada kas keluar bulan ini.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={thClass}>Waktu</th>
                    <th className={thClass}>Cabang</th>
                    <th className={thClass}>Alasan</th>
                    <th className={`${thClass} text-right`}>Nominal</th>
                    <th className={thClass}>Jenis</th>
                  </tr>
                </thead>
                <tbody>{d.kas_laci.map((r) => <PilahKas key={r.id} r={r} />)}</tbody>
              </table>
            )}
            {d.kas_laci_terpotong && (
              <p className="mt-2 text-xs text-amber-700">
                Daftar dipotong pada {d.kas_laci.length} kas keluar (yang belum dipilah ditampilkan lebih dulu).
              </p>
            )}
          </Card>
          <KelolaRutin />
        </div>
      )}
    </div>
  );
}
