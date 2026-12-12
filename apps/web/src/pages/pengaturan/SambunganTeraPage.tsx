import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import type { KejadianTeraDto, PutusTeraDto, SambunganTeraDto } from "@kakarut/shared";
import {
  ErrorText,
  InputPassword,
  Modal,
  PageTitle,
  Spinner,
  StatCard,
  btnPrimary,
  btnSecondary,
} from "../../components/ui";
import { TabelResponsif } from "../../components/TabelResponsif";
import { Ikon } from "../../components/Ikon";
import { api, bacaTerpotong } from "../../lib/api";
import { formatRupiah, formatTanggalJam } from "../../lib/format";
import { LinkIcon, RefreshCwIcon, UnlinkIcon } from "lucide-react";

type Saring = "semua" | KejadianTeraDto["status"];

const JENIS: Record<KejadianTeraDto["jenis"], string> = {
  jual: "Penjualan",
  refund: "Refund",
  batal: "Pembatalan",
  hapus: "Dihapus",
  pulih: "Dipulihkan",
};

const STATUS: Record<KejadianTeraDto["status"], { label: string; cls: string }> = {
  menunggu: { label: "Menunggu dikirim", cls: "bg-stone-100 text-stone-700" },
  terkirim: { label: "Dibukukan", cls: "bg-emerald-100 text-emerald-700" },
  ditahan: { label: "Ditahan di TeraKuntansi", cls: "bg-yellow-100 text-yellow-800" },
  ditolak: { label: "Ditolak", cls: "bg-red-100 text-red-700" },
};

const SARING: { nilai: Saring; label: string }[] = [
  { nilai: "semua", label: "Semua" },
  { nilai: "menunggu", label: "Menunggu" },
  { nilai: "ditahan", label: "Ditahan" },
  { nilai: "ditolak", label: "Ditolak" },
  { nilai: "terkirim", label: "Dibukukan" },
];

/** Nama peran akun di TeraKuntansi, seperti tertulis di layar pemetaannya. */
const PERAN: Record<string, string> = {
  cash: "Kas tunai",
  qris: "QRIS",
  transfer: "Transfer bank",
  revenue: "Pendapatan penjualan",
  tax: "Pajak penjualan",
  discount: "Diskon penjualan",
  service: "Biaya layanan",
};

type BalasanSambung = SambunganTeraDto & { siap?: boolean; belum_dipetakan?: string[] };

/**
 * Sambungan TeraKuntansi — khusus pemilik.
 *
 * Kunci sambungan hanya DITEMPEL di sini, tak pernah ditampilkan lagi: server
 * menyimpannya tersegel dan layar ini cuma menerima awalannya (`petunjuk`)
 * supaya pemilik tahu kunci mana yang terpasang. Kotak isiannya dikosongkan
 * begitu terkirim, berhasil maupun gagal.
 */
export function SambunganTeraPage() {
  const queryClient = useQueryClient();
  const [kunci, setKunci] = useState("");
  const [gantiKunci, setGantiKunci] = useState(false);
  const [konfirmasiPutus, setKonfirmasiPutus] = useState(false);
  const [saring, setSaring] = useState<Saring>("semua");
  const [hasilSambung, setHasilSambung] = useState<BalasanSambung | null>(null);
  // Daftarnya berlangit-langit di server; pemotongannya datang lewat header.
  const [terpotong, setTerpotong] = useState<number | null>(null);

  const sambungan = useQuery({
    queryKey: ["integrasi-tera"],
    queryFn: () => api<SambunganTeraDto>("/integrasi/tera"),
    // Antrean bergerak sendiri di server; layar yang dibiarkan terbuka ikut.
    refetchInterval: 30_000,
  });
  const s = sambungan.data;

  const kejadian = useQuery({
    queryKey: ["integrasi-tera", "kejadian", saring],
    queryFn: () =>
      api<KejadianTeraDto[]>(`/integrasi/tera/kejadian${saring === "semua" ? "" : `?status=${saring}`}`, {
        bacaHeader: bacaTerpotong(setTerpotong),
      }),
    enabled: !!s?.tersambung || (s?.antrean.dibukukan ?? 0) + (s?.antrean.ditolak ?? 0) + (s?.antrean.ditahan ?? 0) > 0,
    refetchInterval: 30_000,
  });

  const segarkan = () => queryClient.invalidateQueries({ queryKey: ["integrasi-tera"] });

  const sambung = useMutation({
    mutationFn: (nilai: string) =>
      api<BalasanSambung>("/integrasi/tera", { method: "PUT", body: { kunci: nilai.trim() } }),
    onSuccess: (hasil) => {
      setHasilSambung(hasil);
      setGantiKunci(false);
      segarkan();
    },
    // Berhasil atau gagal, kunci tak ditinggal di layar.
    onSettled: () => setKunci(""),
  });

  const putus = useMutation({
    mutationFn: () => api<PutusTeraDto>("/integrasi/tera", { method: "DELETE" }),
    onSuccess: () => {
      setKonfirmasiPutus(false);
      setHasilSambung(null);
      segarkan();
    },
  });

  const kirimUlang = useMutation({
    mutationFn: (id: string) => api(`/integrasi/tera/kejadian/${id}/ulang`, { method: "POST" }),
    onSuccess: segarkan,
  });

  const periksaDitahan = useMutation({
    mutationFn: () => api("/integrasi/tera/kejadian/periksa-ditahan", { method: "POST" }),
    onSuccess: segarkan,
  });

  const kirim = (e: FormEvent) => {
    e.preventDefault();
    if (kunci.trim()) sambung.mutate(kunci);
  };

  const formKunci = (
    <form onSubmit={kirim} className="space-y-3">
      <label className="block text-sm font-medium text-stone-700" htmlFor="kunci-tera">
        Kunci sambungan
      </label>
      <InputPassword
        id="kunci-tera"
        value={kunci}
        onChange={(e) => setKunci(e.target.value)}
        placeholder="tks_…"
        autoComplete="off"
        spellCheck={false}
        maxLength={200}
      />
      <p className="text-xs text-stone-500">
        Buat di TeraKuntansi: Pengaturan → Integrasi → Sambungan TeraKasir → Buat kunci. Kunci hanya
        ditampilkan sekali di sana, dan tidak akan ditampilkan lagi di sini.
      </p>
      <ErrorText error={sambung.error} />
      <button type="submit" className={btnPrimary} disabled={sambung.isPending || !kunci.trim()}>
        <Ikon i={LinkIcon} /> {sambung.isPending ? "Memeriksa kunci…" : "Sambungkan"}
      </button>
    </form>
  );

  if (sambungan.isLoading) return <Spinner />;

  return (
    <div className="max-w-5xl">
      <PageTitle
        aksi={
          s?.tersambung ? (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setGantiKunci(true)} className={btnSecondary} disabled={!s.tersedia}>
                Ganti kunci
              </button>
              <button
                onClick={() => setKonfirmasiPutus(true)}
                className="rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
              >
                <Ikon i={UnlinkIcon} /> Putuskan
              </button>
            </div>
          ) : undefined
        }
      >
        Sambungan TeraKuntansi
      </PageTitle>

      <ErrorText error={sambungan.error} />

      {s && !s.tersedia && (
        <div className="mb-3 rounded-lg bg-yellow-50 px-4 py-2 text-sm text-yellow-800">
          Integrasi TeraKuntansi belum disiapkan di server ini. Hubungi pengelola Terakasir untuk
          mengaktifkannya.
        </div>
      )}

      {s && !s.tersambung && (
        <>
          <div className="mb-4 rounded-lg bg-stone-50 px-4 py-3 text-sm text-stone-700">
            Setelah tersambung, setiap penjualan, refund, pembatalan, dan penghapusan struk dikirim
            ke TeraKuntansi dan dibukukan sebagai jurnal di perusahaan pemilik kunci. Yang dikirim
            hanya angka transaksi dan nama menu — data pelanggan tidak ikut.
          </div>
          {s.tersedia && <div className="max-w-xl rounded-xl border border-stone-200 bg-white p-4">{formKunci}</div>}
        </>
      )}

      {s?.tersambung && (
        <>
          <div className="mb-4 rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-700">
            <div className="text-base font-semibold text-stone-800">{s.nama_tera ?? "TeraKuntansi"}</div>
            <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
              <div>
                <dt className="inline text-stone-500">Kunci terpasang: </dt>
                <dd className="inline font-mono">{s.petunjuk}…</dd>
              </div>
              <div>
                <dt className="inline text-stone-500">Disambung: </dt>
                <dd className="inline">{s.disambung_pada ? formatTanggalJam(s.disambung_pada) : "—"}</dd>
              </div>
              <div>
                <dt className="inline text-stone-500">Terakhir terkirim: </dt>
                <dd className="inline">
                  {s.terakhir_sukses ? formatTanggalJam(s.terakhir_sukses) : "belum ada"}
                </dd>
              </div>
            </dl>
            {s.galat && (
              <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700">
                Pengiriman sedang tertahan: {s.galat}
              </div>
            )}
          </div>

          {hasilSambung?.siap === false && (
            <div className="mb-4 rounded-lg bg-yellow-50 px-4 py-2 text-sm text-yellow-800">
              Tersambung, tetapi pemetaan akun di TeraKuntansi belum lengkap
              {hasilSambung.belum_dipetakan?.length
                ? `: ${hasilSambung.belum_dipetakan.map((p) => PERAN[p] ?? p).join(", ")}`
                : ""}
              . Transaksi tetap dikirim dan ditahan di sana sampai akunnya dipilih, lalu dibukukan
              tanpa perlu dikirim ulang.
            </div>
          )}
        </>
      )}

      {s && (s.tersambung || s.antrean.dibukukan + s.antrean.ditahan + s.antrean.ditolak > 0) && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="Menunggu dikirim" value={String(s.antrean.menunggu)} />
            <StatCard label="Dibukukan" value={String(s.antrean.dibukukan)} warna="text-emerald-700" />
            <StatCard
              label="Ditahan"
              value={String(s.antrean.ditahan)}
              warna={s.antrean.ditahan > 0 ? "text-yellow-700" : undefined}
              sub="menunggu dibereskan di TeraKuntansi"
            />
            <StatCard
              label="Ditolak"
              value={String(s.antrean.ditolak)}
              warna={s.antrean.ditolak > 0 ? "text-red-700" : undefined}
              sub="tidak dibukukan"
            />
          </div>

          <div className="mb-3 flex flex-wrap gap-2">
            {SARING.map((o) => (
              <button
                key={o.nilai}
                onClick={() => setSaring(o.nilai)}
                aria-pressed={saring === o.nilai}
                className={`rounded-full px-3 py-1 text-sm font-medium ${
                  saring === o.nilai
                    ? "bg-orange-600 text-white"
                    : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>

          {s.tersambung && s.antrean.ditahan > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-yellow-50 px-4 py-2 text-sm text-yellow-800">
              <span>
                Transaksi yang ditahan sudah sampai di TeraKuntansi tetapi belum menjadi jurnal.
                Bereskan penyebabnya di sana (lihat kolom Keterangan); statusnya diperiksa ulang
                tiap jam.
              </span>
              <button
                onClick={() => periksaDitahan.mutate()}
                disabled={periksaDitahan.isPending}
                className="font-semibold underline disabled:opacity-50"
              >
                {periksaDitahan.isSuccess ? "Sedang diperiksa…" : "Periksa sekarang"}
              </button>
            </div>
          )}
          <ErrorText error={kejadian.error ?? kirimUlang.error ?? periksaDitahan.error} />
          {kejadian.isLoading ? (
            <Spinner />
          ) : (
            <>
              <TabelResponsif
                data={kejadian.data ?? []}
                kunci={(r) => r.id}
                kosong="Belum ada transaksi yang dikirim."
                kolom={[
                  { judul: "Struk", hp: "judul", kelasSel: "font-medium", sel: (r) => r.nomor || "—" },
                  {
                    judul: "Status",
                    hp: "sub",
                    sel: (r) => (
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[r.status].cls}`}>
                        {STATUS[r.status].label}
                      </span>
                    ),
                  },
                  { judul: "Jenis", sel: (r) => JENIS[r.jenis] },
                  { judul: "Nilai", kanan: true, sel: (r) => formatRupiah(r.total) },
                  { judul: "Dibuat", sel: (r) => formatTanggalJam(r.dibuat) },
                  { judul: "Jurnal", sel: (r) => r.jurnal ?? "—" },
                  {
                    judul: "Keterangan",
                    kelasSel: "max-w-xs",
                    sel: (r) => r.keterangan ?? "—",
                  },
                  {
                    hp: "aksi",
                    kelasSel: "text-right",
                    sel: (r) =>
                      r.status === "ditolak" && s.tersambung ? (
                        <button
                          onClick={() => kirimUlang.mutate(r.id)}
                          disabled={kirimUlang.isPending}
                          className="text-sm font-medium text-orange-700 hover:underline disabled:opacity-50"
                        >
                          <Ikon i={RefreshCwIcon} /> Kirim ulang
                        </button>
                      ) : null,
                  },
                ]}
              />
              {terpotong !== null && (
                <p className="mt-2 text-xs text-stone-500">
                  Menampilkan {terpotong} terbaru. Pakai saringan di atas untuk melihat yang lain.
                </p>
              )}
            </>
          )}
        </>
      )}

      {gantiKunci && (
        <Modal open onClose={() => setGantiKunci(false)} title="Ganti kunci sambungan">
          <p className="mb-3 text-sm text-stone-600">
            Kunci baru diperiksa dulu ke TeraKuntansi. Bila ditolak, kunci lama tetap terpasang.
            Kunci dari perusahaan lain akan mengalihkan pembukuan ke perusahaan itu.
          </p>
          {formKunci}
        </Modal>
      )}

      {konfirmasiPutus && s && (
        <Modal open onClose={() => setKonfirmasiPutus(false)} title="Putuskan sambungan?">
          <p className="text-sm text-stone-700">
            Transaksi baru tidak lagi dikirim ke TeraKuntansi. Jurnal yang sudah dibukukan di sana
            tidak berubah.
          </p>
          {s.antrean.menunggu > 0 && (
            <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              <b>{s.antrean.menunggu} transaksi</b> yang belum terkirim akan dibuang dari antrean
              dan tidak pernah dibukukan.
            </p>
          )}
          <ErrorText error={putus.error} />
          <div className="mt-4 flex justify-end gap-2">
            <button onClick={() => setKonfirmasiPutus(false)} className={btnSecondary}>
              Batal
            </button>
            <button
              onClick={() => putus.mutate()}
              disabled={putus.isPending}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {putus.isPending ? "Memutuskan…" : "Putuskan"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
