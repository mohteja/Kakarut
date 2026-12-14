import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type {
  DaftarReservasiDto,
  HasilDpReservasi,
  KeputusanDp,
  MejaDto,
  ReservasiDetail,
  ReservasiRow,
  RiwayatDpReservasi,
  StatusReservasi,
  TautanReservasiCabang,
} from "@kakarut/shared";
import { Card, ErrorText, Modal, PageTitle, Spinner, btnPrimary, btnSecondary, inputClass } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useCabangData } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { formatRupiah, formatTanggalJam, hariIniWIB, isoDariJamZona, jamDiZona, tanggalDiZona } from "../../lib/format";
import { uuidV4 } from "../../lib/idempoten";
import { Ikon } from "../../components/Ikon";
import { BanknoteIcon, GlobeIcon, LandmarkIcon, LinkIcon, SmartphoneIcon } from "lucide-react";

/**
 * RESERVASI MEJA — daftar per tanggal, permintaan online yang menunggu, dan
 * buku DP tiap reservasi.
 *
 * Alur: staf (atau pelanggan lewat tautan publik) mencatat reservasi → staf
 * menerima DP (tunai masuk kas shift yang buka; QRIS/transfer dicatat) → saat
 * tamu membayar di kasir, DP dipotong dari tagihan sebagai metode "DP
 * reservasi". Sisa DP reservasi yang batal/tidak datang diputuskan owner/admin:
 * dikembalikan atau hangus. Saldo DP selalu dihitung server dari buku
 * `mutasi_dp_reservasi` — halaman ini tak pernah menjumlah sendiri.
 */
const LABEL_STATUS: Record<StatusReservasi, string> = {
  menunggu: "Menunggu konfirmasi",
  dikonfirmasi: "Terkonfirmasi",
  datang: "Sudah datang",
  batal: "Batal",
  tidak_datang: "Tidak datang",
};
const WARNA_STATUS: Record<StatusReservasi, string> = {
  menunggu: "bg-amber-100 text-amber-800",
  dikonfirmasi: "bg-emerald-100 text-emerald-800",
  datang: "bg-sky-100 text-sky-800",
  batal: "bg-stone-200 text-stone-600",
  tidak_datang: "bg-red-100 text-red-700",
};
const LABEL_JENIS: Record<RiwayatDpReservasi["jenis"], string> = {
  terima: "DP diterima",
  pakai: "Dipakai bayar nota",
  refund: "Kembali dari refund nota",
  kembali: "Dikembalikan ke tamu",
  hangus: "Hangus",
};

type Tab = "tanggal" | "menunggu" | "perlu_keputusan";

export function ReservasiPage() {
  const role = useAuth().auth?.user.role;
  const manajemen = role === "owner" || role === "admin";
  const cabang = useCabangData();
  const [tab, setTab] = useState<Tab>("tanggal");
  const [tanggal, setTanggal] = useState(() => hariIniWIB());
  const [detailId, setDetailId] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const [tautan, setTautan] = useState(false);

  const sambung = cabang.query ? "&" + cabang.query.slice(1) : "";
  const saring = tab === "tanggal" ? `tanggal=${tanggal}` : `status=${tab}`;
  const daftar = useQuery({
    queryKey: ["reservasi", saring, cabang.query],
    queryFn: () => api<DaftarReservasiDto>(`/reservasi?${saring}${sambung}`),
    refetchInterval: 60_000,
  });

  return (
    <div className="space-y-4">
      <PageTitle
        aksi={
          <div className="flex gap-2">
            {manajemen && (
              <button type="button" className={btnSecondary} onClick={() => setTautan(true)}>
                <Ikon i={LinkIcon} /> Tautan online
              </button>
            )}
            <button type="button" className={btnPrimary} onClick={() => setForm(true)} data-testid="reservasi-baru">
              + Reservasi
            </button>
          </div>
        }
      >
        Reservasi Meja
      </PageTitle>

      {cabang.dariKantor && (
        <select
          className={`${inputClass} max-w-xs`}
          aria-label="Cabang"
          value={cabang.id ?? ""}
          onChange={(e) => cabang.pilih(e.target.value)}
        >
          {cabang.opsi.map((b) => (
            <option key={b.id} value={b.id}>
              {b.nama}
            </option>
          ))}
        </select>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["tanggal", "Per tanggal"],
              ["menunggu", `Menunggu (${daftar.data?.menunggu ?? 0})`],
              ...(manajemen ? [["perlu_keputusan", `DP perlu keputusan (${daftar.data?.perlu_keputusan ?? 0})`]] : []),
            ] as [Tab, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              data-testid={`tab-reservasi-${k}`}
              onClick={() => setTab(k)}
              className={`rounded-full border px-3 py-1 text-sm font-semibold ${
                tab === k ? "border-orange-600 bg-orange-600 text-white" : "border-stone-300 bg-white text-stone-700"
              }`}
            >
              {label}
            </button>
          ))}
          {tab === "tanggal" && (
            <input
              type="date"
              className={`${inputClass} ml-auto max-w-[11rem]`}
              aria-label="Tanggal reservasi"
              value={tanggal}
              onChange={(e) => e.target.value && setTanggal(e.target.value)}
            />
          )}
        </div>
      </Card>

      <ErrorText error={daftar.error} />
      {daftar.isLoading ? (
        <Spinner />
      ) : (
        <Card>
          {(daftar.data?.items ?? []).length === 0 ? (
            <div className="py-6 text-center text-sm text-stone-500">Belum ada reservasi.</div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {daftar.data!.items.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 py-2 text-left hover:bg-stone-50"
                    onClick={() => setDetailId(r.id)}
                    data-testid={`baris-reservasi-${r.nomor}`}
                  >
                    <div>
                      <div className="font-medium">
                        {tab === "tanggal" ? jamDiZona(r.waktu) : formatTanggalJam(r.waktu)} · {r.nama} · {r.jumlah_orang} org
                      </div>
                      <div className="text-xs text-stone-500">
                        {r.meja_nama ?? "Meja belum dipilih"} · {r.wa} {r.sumber === "online" && <>· <Ikon i={GlobeIcon} /> online</>}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${WARNA_STATUS[r.status]}`}>
                        {LABEL_STATUS[r.status]}
                      </span>
                      {r.saldo_dp > 0 && <div className="mt-1 text-xs font-semibold text-emerald-700">DP {formatRupiah(r.saldo_dp)}</div>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {daftar.data?.rows_terpotong && (
            <p className="mt-2 text-xs text-stone-500">Menampilkan {daftar.data.items.length} reservasi pertama.</p>
          )}
        </Card>
      )}

      {form && (
        <FormReservasi
          branchId={cabang.id}
          branchQuery={cabang.query}
          onTutup={() => setForm(false)}
          onSimpan={(r) => {
            setForm(false);
            setTab("tanggal");
            setTanggal(tanggalDiZona(r.waktu));
            setDetailId(r.id);
          }}
        />
      )}
      {detailId && (
        <DetailReservasi id={detailId} branchQuery={cabang.query} manajemen={manajemen} onTutup={() => setDetailId(null)} />
      )}
      {tautan && <TautanOnline onTutup={() => setTautan(false)} />}
    </div>
  );
}

function PilihMeja({ branchQuery, value, ubah }: { branchQuery: string; value: string; ubah: (v: string) => void }) {
  const { data: daftarMeja, error: galatMeja } = useQuery({
    queryKey: ["meja", branchQuery],
    queryFn: () => api<MejaDto[]>(`/meja${branchQuery}`),
    select: (rows) => rows.filter((m) => m.tipe === "dine_in" && m.is_active),
  });
  return (
    <label className="block text-sm">
      Meja
      <ErrorText error={galatMeja} />
      <select className={inputClass} value={value} onChange={(e) => ubah(e.target.value)} data-testid="reservasi-meja">
        <option value="">Belum dipilih</option>
        {(daftarMeja ?? []).map((m) => (
          <option key={m.id} value={m.id}>
            {m.nama}
          </option>
        ))}
      </select>
    </label>
  );
}

function FormReservasi({
  branchId,
  branchQuery,
  onTutup,
  onSimpan,
}: {
  branchId: string | null;
  branchQuery: string;
  onTutup: () => void;
  onSimpan: (r: ReservasiRow) => void;
}) {
  const qc = useQueryClient();
  const [nama, setNama] = useState("");
  const [wa, setWa] = useState("");
  const [jumlah, setJumlah] = useState("2");
  const [tanggal, setTanggal] = useState(() => hariIniWIB());
  const [jam, setJam] = useState("19:00");
  const [mejaId, setMejaId] = useState("");
  const [catatan, setCatatan] = useState("");
  const ref = useRef<string | null>(null);
  const waktu = isoDariJamZona(tanggal, jam);
  const n = Number(jumlah);
  const simpan = useMutation({
    mutationFn: () => {
      ref.current ??= uuidV4();
      return api<ReservasiRow>("/reservasi", {
        method: "POST",
        body: {
          client_ref: ref.current,
          ...(branchQuery && branchId ? { branch_id: branchId } : {}),
          nama: nama.trim(),
          wa: wa.trim(),
          jumlah_orang: n,
          waktu,
          meja_id: mejaId || null,
          catatan: catatan.trim() || null,
        },
      });
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["reservasi"] });
      void qc.invalidateQueries({ queryKey: ["meja-status"] });
      onSimpan(r);
    },
    onError: () => {
      ref.current = null;
    },
  });
  const sah = nama.trim() && wa.trim() && waktu && Number.isInteger(n) && n >= 1;
  return (
    <Modal open title="Reservasi baru" onClose={onTutup}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (sah && !simpan.isPending) simpan.mutate();
        }}
      >
        <label className="block text-sm">
          Nama tamu
          <input className={inputClass} value={nama} maxLength={80} onChange={(e) => setNama(e.target.value)} data-testid="reservasi-nama" />
        </label>
        <label className="block text-sm">
          No. WhatsApp
          <input className={inputClass} inputMode="tel" value={wa} maxLength={30} onChange={(e) => setWa(e.target.value)} data-testid="reservasi-wa" />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <label className="block text-sm">
            Tanggal
            <input className={inputClass} type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} data-testid="reservasi-tanggal" />
          </label>
          <label className="block text-sm">
            Jam
            <input className={inputClass} type="time" value={jam} onChange={(e) => setJam(e.target.value)} data-testid="reservasi-jam" />
          </label>
          <label className="block text-sm">
            Orang
            <input
              className={inputClass}
              inputMode="numeric"
              value={jumlah}
              onChange={(e) => /^\d{0,4}$/.test(e.target.value) && setJumlah(e.target.value)}
              data-testid="reservasi-jumlah"
            />
          </label>
        </div>
        <PilihMeja branchQuery={branchQuery} value={mejaId} ubah={setMejaId} />
        <label className="block text-sm">
          Catatan
          <textarea className={inputClass} rows={2} maxLength={300} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
        </label>
        <ErrorText error={simpan.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={btnSecondary} onClick={onTutup}>
            Batal
          </button>
          <button type="submit" className={btnPrimary} disabled={!sah || simpan.isPending} data-testid="reservasi-simpan">
            Simpan
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DetailReservasi({
  id,
  branchQuery,
  manajemen,
  onTutup,
}: {
  id: string;
  branchQuery: string;
  manajemen: boolean;
  onTutup: () => void;
}) {
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: ["reservasi-detail", id],
    queryFn: () => api<ReservasiDetail>(`/reservasi/${id}`),
  });
  const segarkan = () => {
    void qc.invalidateQueries({ queryKey: ["reservasi"] });
    void qc.invalidateQueries({ queryKey: ["reservasi-detail", id] });
    void qc.invalidateQueries({ queryKey: ["meja-status"] });
  };
  const aksi = useMutation({
    mutationFn: (a: { path: string; body?: unknown }) => api(`/reservasi/${id}/${a.path}`, { method: "POST", body: a.body ?? {} }),
    onSuccess: segarkan,
  });

  const [mejaId, setMejaId] = useState<string | null>(null);
  const [dpNominal, setDpNominal] = useState("");
  const [dpMetode, setDpMetode] = useState<"tunai" | "qris" | "transfer">("transfer");
  const [dpHasil, setDpHasil] = useState<HasilDpReservasi | null>(null);
  const refDp = useRef<string | null>(null);
  const terimaDp = useMutation({
    mutationFn: (nominal: number) => {
      refDp.current ??= uuidV4();
      return api<HasilDpReservasi>(`/reservasi/${id}/dp`, {
        method: "POST",
        body: { client_ref: refDp.current, metode: dpMetode, nominal },
      });
    },
    onSuccess: (h) => {
      refDp.current = null;
      setDpNominal("");
      setDpHasil(h);
      segarkan();
    },
  });

  const [keputusan, setKeputusan] = useState<KeputusanDp>("kembalikan");
  const [metodeKembali, setMetodeKembali] = useState<"tunai" | "qris" | "transfer">("transfer");
  const refTutup = useRef<string | null>(null);
  const tutupDp = useMutation({
    mutationFn: () => {
      refTutup.current ??= uuidV4();
      return api<HasilDpReservasi>(`/reservasi/${id}/tutup-dp`, {
        method: "POST",
        body: {
          client_ref: refTutup.current,
          keputusan,
          ...(keputusan === "kembalikan" ? { metode: metodeKembali } : {}),
        },
      });
    },
    onSuccess: () => {
      refTutup.current = null;
      segarkan();
    },
  });

  const r = detail.data;
  const aktif = r && (r.status === "menunggu" || r.status === "dikonfirmasi");
  const bolehDp = r && (aktif || r.status === "datang");
  const nominalDp = Number(dpNominal);
  return (
    <Modal open title={r ? `Reservasi ${r.nomor}` : "Reservasi"} onClose={onTutup}>
      {detail.isLoading || !r ? (
        <>
          <ErrorText error={detail.error} />
          {detail.isLoading && <Spinner />}
        </>
      ) : (
        <div className="space-y-4 text-sm" data-testid="detail-reservasi">
          <div>
            <div className="text-lg font-bold">{r.nama}</div>
            <div className="text-stone-600">
              {formatTanggalJam(r.waktu)} · {r.jumlah_orang} orang · {r.meja_nama ?? "meja belum dipilih"}
            </div>
            <div className="text-stone-600">
              WA{" "}
              <a className="text-emerald-700 underline" href={`https://wa.me/${r.wa.replace(/^0/, "62")}`} target="_blank" rel="noreferrer">
                {r.wa}
              </a>
              {r.sumber === "online" && " · dari formulir online"}
            </div>
            {r.catatan && <div className="mt-1 rounded bg-stone-50 p-2 text-stone-700">{r.catatan}</div>}
            <div className="mt-2 flex items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${WARNA_STATUS[r.status]}`} data-testid="status-reservasi">
                {LABEL_STATUS[r.status]}
              </span>
              <span className="font-semibold text-emerald-700" data-testid="saldo-dp">
                Saldo DP {formatRupiah(r.saldo_dp)}
              </span>
            </div>
          </div>

          <ErrorText error={aksi.error} />
          {r.status === "menunggu" && (
            <div className="space-y-2 rounded-lg bg-amber-50 p-3">
              <div className="text-xs text-amber-900">Hubungi tamu lewat WhatsApp, lalu konfirmasi dan pilih meja.</div>
              <PilihMeja branchQuery={branchQuery} value={mejaId ?? r.meja_id ?? ""} ubah={setMejaId} />
              <button
                type="button"
                className={btnPrimary}
                disabled={aksi.isPending}
                data-testid="reservasi-konfirmasi"
                onClick={() => aksi.mutate({ path: "konfirmasi", body: { meja_id: (mejaId ?? r.meja_id) || null } })}
              >
                Konfirmasi
              </button>
            </div>
          )}

          {bolehDp && (
            <div className="space-y-2 rounded-lg bg-emerald-50 p-3">
              <div className="font-semibold text-emerald-900">Terima DP</div>
              <div className="flex flex-wrap gap-2">
                {(["transfer", "qris", "tunai"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDpMetode(m)}
                    data-testid={`dp-metode-${m}`}
                    className={`rounded-lg border px-3 py-1 text-xs font-semibold ${
                      dpMetode === m ? "border-emerald-700 bg-emerald-700 text-white" : "border-emerald-300 bg-white text-emerald-900"
                    }`}
                  >
                    {m === "tunai" ? <><Ikon i={BanknoteIcon} /> Tunai</> : m === "qris" ? <><Ikon i={SmartphoneIcon} /> QRIS</> : <><Ikon i={LandmarkIcon} /> Transfer</>}
                  </button>
                ))}
              </div>
              <input
                className={inputClass}
                inputMode="numeric"
                placeholder="Nominal DP"
                aria-label="Nominal DP"
                value={dpNominal}
                onChange={(e) => {
                  if (/^\d{0,10}$/.test(e.target.value)) {
                    refDp.current = null;
                    setDpNominal(e.target.value);
                  }
                }}
                data-testid="dp-nominal"
              />
              {dpMetode === "tunai" && <div className="text-[11px] text-emerald-800">DP tunai masuk kas shift yang sedang buka.</div>}
              <ErrorText error={terimaDp.error} />
              {dpHasil && <div className="text-xs text-emerald-800">DP tercatat. Saldo {formatRupiah(dpHasil.saldo_dp)}.</div>}
              <button
                type="button"
                className={btnPrimary}
                disabled={!(nominalDp > 0) || terimaDp.isPending}
                onClick={() => terimaDp.mutate(nominalDp)}
                data-testid="dp-simpan"
              >
                Catat DP
              </button>
            </div>
          )}

          {aktif && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={btnSecondary}
                disabled={aksi.isPending}
                onClick={() => aksi.mutate({ path: "datang" })}
                data-testid="reservasi-datang"
              >
                ✓ Tamu datang
              </button>
              <button
                type="button"
                className={btnSecondary}
                disabled={aksi.isPending}
                onClick={() => aksi.mutate({ path: "batal", body: { status: "tidak_datang" } })}
                data-testid="reservasi-tidak-datang"
              >
                Tidak datang
              </button>
              <button
                type="button"
                className={btnSecondary}
                disabled={aksi.isPending}
                onClick={() => aksi.mutate({ path: "batal", body: { status: "batal" } })}
                data-testid="reservasi-batal"
              >
                Batalkan
              </button>
            </div>
          )}

          {manajemen && !aktif && r.saldo_dp > 0 && (
            <div className="space-y-2 rounded-lg bg-red-50 p-3" data-testid="panel-tutup-dp">
              <div className="font-semibold text-red-900">Sisa DP {formatRupiah(r.saldo_dp)}</div>
              <div className="flex gap-2">
                {(["kembalikan", "hangus"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      refTutup.current = null;
                      setKeputusan(k);
                    }}
                    data-testid={`tutup-dp-${k}`}
                    className={`rounded-lg border px-3 py-1 text-xs font-semibold ${
                      keputusan === k ? "border-red-700 bg-red-700 text-white" : "border-red-300 bg-white text-red-900"
                    }`}
                  >
                    {k === "kembalikan" ? "Kembalikan ke tamu" : "Hangus (jadi pendapatan)"}
                  </button>
                ))}
              </div>
              {keputusan === "kembalikan" && (
                <select
                  className={inputClass}
                  aria-label="Cara mengembalikan DP"
                  value={metodeKembali}
                  onChange={(e) => {
                    refTutup.current = null;
                    setMetodeKembali(e.target.value as "tunai" | "qris" | "transfer");
                  }}
                >
                  <option value="transfer">Transfer</option>
                  <option value="qris">QRIS</option>
                  <option value="tunai">Tunai dari laci (kas shift)</option>
                </select>
              )}
              <ErrorText error={tutupDp.error} />
              <button type="button" className={btnPrimary} disabled={tutupDp.isPending} onClick={() => tutupDp.mutate()} data-testid="tutup-dp-simpan">
                Simpan keputusan
              </button>
            </div>
          )}

          {r.riwayat_dp.length > 0 && (
            <div>
              <div className="mb-1 font-semibold">Riwayat DP</div>
              <ul className="divide-y divide-stone-100">
                {r.riwayat_dp.map((x, i) => (
                  <li key={i} className="flex justify-between gap-2 py-1">
                    <div>
                      <div>
                        {LABEL_JENIS[x.jenis]}
                        {x.metode && x.jenis !== "pakai" ? ` · ${x.metode}` : ""}
                      </div>
                      <div className="text-xs text-stone-500">
                        {formatTanggalJam(x.waktu)}
                        {x.oleh ? ` · ${x.oleh}` : ""}
                        {x.jenis === "pakai" || x.jenis === "refund" ? ` · ${x.nomor}` : ""}
                      </div>
                    </div>
                    <div className={`tabular-nums ${x.perubahan < 0 ? "text-red-700" : "text-emerald-700"}`}>
                      {x.perubahan < 0 ? "−" : "+"}
                      {formatRupiah(Math.abs(x.perubahan))}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function TautanOnline({ onTutup }: { onTutup: () => void }) {
  const qc = useQueryClient();
  const daftar = useQuery({
    queryKey: ["reservasi-tautan"],
    queryFn: () => api<TautanReservasiCabang[]>("/reservasi/tautan"),
  });
  const ubah = useMutation({
    mutationFn: (b: { branch_id: string; aktif: boolean }) => api("/reservasi/tautan", { method: "PUT", body: b }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["reservasi-tautan"] }),
  });
  return (
    <Modal open title="Tautan reservasi online" onClose={onTutup}>
      <p className="mb-3 text-sm text-stone-600">
        Bagikan tautan ini (Instagram, Google Maps, WhatsApp). Permintaan masuk sebagai “menunggu” sampai staf
        mengonfirmasi. Menonaktifkan lalu mengaktifkan lagi membuat tautan baru — tautan lama tak berlaku.
      </p>
      <ErrorText error={daftar.error ?? ubah.error} />
      <ul className="space-y-3">
        {(daftar.data ?? []).map((b) => {
          const url = b.token ? `${location.origin}/pesan-tempat#${b.token}` : null;
          return (
            <li key={b.branch_id} className="rounded-lg border border-stone-200 p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <b>{b.nama}</b>
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={ubah.isPending}
                  onClick={() => ubah.mutate({ branch_id: b.branch_id, aktif: !b.token })}
                >
                  {b.token ? "Nonaktifkan" : "Aktifkan"}
                </button>
              </div>
              {url && (
                <div className="mt-2 flex gap-2">
                  <input className={inputClass} readOnly value={url} aria-label={`Tautan ${b.nama}`} onFocus={(e) => e.target.select()} />
                  <button type="button" className={btnSecondary} onClick={() => void navigator.clipboard?.writeText(url)}>
                    Salin
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
