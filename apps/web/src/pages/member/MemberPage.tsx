import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { CustomerDetail, CustomerListDto, SaldoPoinMember, VersiAturanKasir } from "@kakarut/shared";
import {
  Card,
  ErrorText,
  PageTitle,
  Spinner,
  btnPrimary,
  btnSecondary,
  inputClass,
} from "../../components/ui";
import { api } from "../../lib/api";
import { formatRupiah, formatTanggalRingkas, formatWaktu } from "../../lib/format";
import { Ikon } from "../../components/Ikon";
import { CakeIcon, PencilIcon, SmartphoneIcon, Trash2Icon } from "lucide-react";

type IsianMember = { id: string; nama: string; wa: string; catatan: string | null; tanggal_lahir?: string | null; level_kunci?: string | null };

export function MemberPage() {
  const qc = useQueryClient();
  const [cari, setCari] = useState("");

  /*
    PENCARIAN DIKERJAKAN SERVER, BUKAN BROWSER.
    Dulu halaman ini menarik SELURUH member lalu menyaringnya dengan
    `useMemo` — 1,61 MB sekali muat pada warung dengan 10.000 member. Server
    kini membatasi daftarnya di 300; menyaring sisa di browser jadi mustahil,
    sebab yang ke-301 memang tak pernah terkirim. Karena itu kata kunci ikut
    ke server, dan ikut pula ke `queryKey` supaya tiap kata kunci punya
    cache-nya sendiri.
  */
  const q = cari.trim();
  const { data, isLoading, error: gagalMuat } = useQuery({
    queryKey: ["customer", { q }],
    queryFn: () =>
      api<CustomerListDto>(q ? `/customer?q=${encodeURIComponent(q)}` : "/customer"),
    placeholderData: (sebelumnya) => sebelumnya,
  });
  const tampil = data?.items ?? [];
  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const [nama, setNama] = useState("");
  const [wa, setWa] = useState("");
  const [catatan, setCatatan] = useState("");
  const [tanggalLahir, setTanggalLahir] = useState("");
  const [levelKunci, setLevelKunci] = useState("");
  const aturan = useQuery({
    queryKey: ["aturan-kasir"],
    queryFn: () => api<VersiAturanKasir>("/aturan-kasir"),
    enabled: formOpen,
  });
  const levels = aturan.data?.aturan.level_member ?? [];

  function bukaTambah() {
    setEditId(null);
    setNama("");
    setWa("");
    setCatatan("");
    setTanggalLahir("");
    setLevelKunci("");
    setFormOpen(true);
  }
  function bukaEdit(m: IsianMember) {
    setEditId(m.id);
    setNama(m.nama);
    setWa(m.wa);
    setCatatan(m.catatan ?? "");
    setTanggalLahir(m.tanggal_lahir ?? "");
    setLevelKunci(m.level_kunci ?? "");
    setDetailId(null);
    setFormOpen(true);
  }

  const simpan = useMutation({
    mutationFn: () =>
      api(editId ? `/customer/${editId}` : "/customer", {
        method: editId ? "PUT" : "POST",
        body: {
          nama,
          wa,
          catatan: catatan || null,
          tanggal_lahir: tanggalLahir || null,
          level_kunci: levelKunci || null,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customer"] });
      setFormOpen(false);
    },
  });

  const hapus = useMutation({
    mutationFn: (id: string) => api(`/customer/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customer"] });
      setDetailId(null);
    },
  });

  if (isLoading) return <Spinner />;

  return (
    <div className="max-w-3xl">
      <div className="mb-4 flex items-center justify-between gap-3">
        <PageTitle>Member ({data?.total ?? 0})</PageTitle>
        <button onClick={bukaTambah} className={btnPrimary}>
          + Tambah Member
        </button>
      </div>

      <input
        value={cari}
        onChange={(e) => setCari(e.target.value)}
        placeholder="Cari nama / nomor WA…"
        className="mb-3 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
      />

      {/*
        GAGAL DIBACA ≠ BELUM ADA MEMBER. `members ?? []` menyamakan keduanya,
        jadi permintaan yang ditolak berbunyi "Belum ada member" lengkap dengan
        penjelasan cara membuatnya — kalimat yang meyakinkan pemiliknya bahwa
        daftar pelanggannya memang kosong.
      */}
      {gagalMuat ? (
        <Card className="p-4">
          <ErrorText error={gagalMuat} />
          <div className="mt-2 text-sm text-stone-500">
            Daftar member tidak dapat dimuat — <b>bukan</b> berarti kosong. Muat ulang halaman
            setelah masalahnya beres.
          </div>
        </Card>
      ) : tampil.length === 0 ? (
        <Card className="p-8 text-center text-sm text-stone-400">
          {cari ? `Member "${cari}" tidak ditemukan.` : "Belum ada member. Member otomatis dibuat saat kasir mengisi No. WhatsApp konsumen."}
        </Card>
      ) : (
        <div className="space-y-2">
          {/*
            DIPOTONG HARUS TERBACA. Tanpa baris ini, daftar 300 pada warung
            dengan 10.000 member tampak seperti seluruh member — dan orang yang
            mencari member ke-301 menyimpulkan datanya hilang.
          */}
          {data?.terpotong && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Menampilkan {tampil.length} dari {data.total} member (yang terbaru
              bertransaksi). Pakai kotak pencarian di atas untuk menemukan member lain —
              pencariannya menjangkau <b>seluruh</b> member, bukan cuma yang tampil di sini.
            </div>
          )}
          {tampil.map((m) => (
            <button
              key={m.id}
              onClick={() => setDetailId(m.id)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-3 text-left shadow-sm transition hover:border-orange-400 hover:shadow"
            >
              <div className="min-w-0">
                <div className="truncate font-semibold text-stone-800">{m.nama}</div>
                <div className="text-xs text-stone-500"><Ikon i={SmartphoneIcon} /> {m.wa}</div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-bold text-orange-600">{formatRupiah(m.total_belanja)}</div>
                <div className="text-xs text-stone-500">
                  {m.jumlah_transaksi}× ·{" "}
                  {m.terakhir ? formatTanggalRingkas(m.terakhir) : "belum ada"}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Modal detail member */}
      {detailId && (
        <MemberDetailModal
          id={detailId}
          onClose={() => setDetailId(null)}
          onEdit={bukaEdit}
          onHapus={(id) => {
            if (confirm("Hapus member ini? Transaksi lamanya tetap tersimpan (tanpa link member).")) {
              hapus.mutate(id);
            }
          }}
          hapusPending={hapus.isPending}
          hapusError={hapus.error}
        />
      )}

      {/* Modal form tambah/edit */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setFormOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="mb-4 text-lg font-bold text-stone-800">
              {editId ? "Ubah Member" : "Tambah Member"}
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                simpan.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-sm font-medium">Nama</label>
                <input required value={nama} onChange={(e) => setNama(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium">Nomor WhatsApp</label>
                <input
                  required
                  value={wa}
                  onChange={(e) => setWa(e.target.value)}
                  inputMode="tel"
                  placeholder="mis. 08123456789"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium">
                  Catatan <span className="font-normal text-stone-400">(opsional)</span>
                </label>
                <input value={catatan} onChange={(e) => setCatatan(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium" htmlFor="tanggal-lahir">
                  Tanggal lahir <span className="font-normal text-stone-400">(untuk promo ulang tahun)</span>
                </label>
                <input
                  id="tanggal-lahir"
                  type="date"
                  value={tanggalLahir}
                  onChange={(e) => setTanggalLahir(e.target.value)}
                  className={inputClass}
                />
              </div>
              {levels.length > 0 && (
                <div>
                  <label className="mb-1 block text-sm font-medium" htmlFor="level-kunci">
                    Level member
                  </label>
                  <select
                    id="level-kunci"
                    value={levelKunci}
                    onChange={(e) => setLevelKunci(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Otomatis dari belanja 12 bulan</option>
                    {levels.map((l) => (
                      <option key={l.id} value={l.id}>
                        Kunci di {l.nama}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <ErrorText error={aturan.error} />
              <ErrorText error={simpan.error} />
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => setFormOpen(false)} className={`${btnSecondary} flex-1`}>
                  Batal
                </button>
                <button type="submit" disabled={simpan.isPending} className={`${btnPrimary} flex-1`}>
                  {simpan.isPending ? "Menyimpan…" : "Simpan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function MemberDetailModal({
  id,
  onClose,
  onEdit,
  onHapus,
  hapusPending,
  hapusError,
}: {
  id: string;
  onClose: () => void;
  onEdit: (m: IsianMember) => void;
  onHapus: (id: string) => void;
  hapusPending: boolean;
  hapusError: unknown;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["customer", id],
    queryFn: () => api<CustomerDetail>(`/customer/${id}`),
  });
  const poin = useQuery({queryKey:["poin-member",id],queryFn:()=>api<SaldoPoinMember>(`/aturan-kasir/member/${id}`)});

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/*
          MENUNGGU vs GAGAL. `isLoading || !data` menyatukan keduanya, jadi
          permintaan yang ditolak membiarkan modal berputar selamanya — tanpa
          pesan, dan tanpa cara tahu bahwa mencoba lagi tak akan menolong.
        */}
        {error ? (
          <div>
            <div className="mb-2 flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-stone-800">Detail member</h2>
              <button onClick={onClose} className="text-stone-400 hover:text-stone-700" aria-label="Tutup">
                ✕
              </button>
            </div>
            <ErrorText error={error} />
          </div>
        ) : isLoading || !data ? (
          <Spinner />
        ) : (
          <>
            <div className="mb-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-lg font-bold text-stone-800">{data.nama}</h2>
                <div className="text-sm text-stone-500"><Ikon i={SmartphoneIcon} /> {data.wa}</div>
                {data.catatan && <div className="mt-1 text-xs text-stone-500">{data.catatan}</div>}
              </div>
              <button onClick={onClose} className="text-stone-400 hover:text-stone-700" aria-label="Tutup">
                ✕
              </button>
            </div>

            <div className="mb-3 grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-stone-50 p-3">
                <div className="text-xs text-stone-500">Total belanja</div>
                <div className="font-bold text-orange-600">{formatRupiah(data.total_belanja)}</div>
              </div>
              <div className="rounded-lg bg-stone-50 p-3">
                <div className="text-xs text-stone-500">Jumlah transaksi</div>
                <div className="font-bold text-stone-800">{data.jumlah_transaksi}×</div>
              </div>
            </div>

            <div className="mb-3 rounded-lg bg-stone-50 p-3 text-sm" data-testid="level-member-detail">
              <div>
                Level:{" "}
                <b>{data.status.level_nama ?? "Belum ada"}</b>
                {data.status.level_dikunci && " (dikunci)"}
                {data.status.ulang_tahun && <> · <Ikon i={CakeIcon} /> bulan ulang tahun</>}
              </div>
              <div className="text-xs text-stone-500">
                Belanja 12 bulan terakhir {formatRupiah(data.status.belanja_12_bulan)}
                {data.tanggal_lahir && ` · lahir ${formatTanggalRingkas(data.tanggal_lahir)}`}
              </div>
            </div>
            <ErrorText error={poin.error}/>
            {poin.data && <details className="mb-3 rounded-lg bg-stone-50 p-3">
              <summary className="cursor-pointer font-semibold">Saldo member · {poin.data.saldo} poin</summary>
              {poin.data.riwayat.length === 0 && <p>Belum ada mutasi poin.</p>}
              {poin.data.riwayat_terpotong && <small>100 mutasi terbaru</small>}
              {poin.data.riwayat.map((r,i)=><div key={i} className="mt-1 text-sm">{formatTanggalRingkas(r.waktu)} · {r.nomor} · {r.keterangan ?? r.jenis} · {r.perubahan > 0 ? "+" : ""}{r.perubahan}</div>)}
            </details>}
            <div className="mb-2 text-sm font-semibold text-stone-700">
              Riwayat transaksi{" "}
              {data.transaksi_terpotong && (
                <span className="font-normal text-stone-400">
                  ({data.transaksi.length} terbaru)
                </span>
              )}
            </div>
            {/*
              "Jumlah transaksi 420x" di kotak atas berasal dari agregat tanpa
              batas; daftar di bawah dipotong 300. Berdampingan tanpa penjelasan,
              selisihnya terbaca sebagai transaksi yang HILANG.
            */}
            {data.transaksi_terpotong && (
              <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Hanya {data.transaksi.length} transaksi terbaru yang ditampilkan.
                Total belanja dan jumlah transaksi di atas tetap menghitung{" "}
                <b>seluruh</b> {data.jumlah_transaksi} transaksinya.
              </div>
            )}
            {data.transaksi.length === 0 ? (
              <div className="rounded-lg bg-stone-50 p-4 text-center text-sm text-stone-400">
                Belum ada transaksi.
              </div>
            ) : (
              <div className="space-y-1.5">
                {data.transaksi.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs font-semibold text-stone-700">
                        {t.nomor}
                      </div>
                      <div className="text-xs text-stone-500">
                        {formatTanggalRingkas(t.waktu)} · {formatWaktu(t.waktu)} · {t.cabang}
                      </div>
                    </div>
                    <div className="shrink-0 font-bold text-stone-800">{formatRupiah(t.total)}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex gap-2">
              <button
                onClick={() => onHapus(data.id)}
                disabled={hapusPending}
                className="rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                <Ikon i={Trash2Icon} /> Hapus
              </button>
              <button
                onClick={() =>
                  onEdit({
                    id: data.id,
                    nama: data.nama,
                    wa: data.wa,
                    catatan: data.catatan,
                    tanggal_lahir: data.tanggal_lahir,
                    level_kunci: data.level_kunci,
                  })
                }
                className={`${btnSecondary} flex-1`}
              >
                <Ikon i={PencilIcon} /> Ubah
              </button>
            </div>
            {/*
              HAPUS YANG GAGAL TANPA JEJAK. `hapus.error` tak pernah dirender:
              modal tetap terbuka, membernya masih ada, dan tak ada satu pun
              petunjuk bahwa servernya menolak. Yang menekannya menyimpulkan
              tombolnya tak berfungsi, lalu menekan berkali-kali.
            */}
            <ErrorText error={hapusError} />
          </>
        )}
      </div>
    </div>
  );
}
