import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import type { DokumenZatcaDto, PenjualZatcaDto, StatusZatcaDto, UnitZatcaDto } from "@kakarut/shared";
import { ErrorText, Modal, PageTitle, Spinner, btnPrimary, btnSecondary, inputClass } from "../../components/ui";
import { TabelResponsif } from "../../components/TabelResponsif";
import { Ikon } from "../../components/Ikon";
import { api, bacaTerpotong, loadAuth } from "../../lib/api";
import { formatRupiah, formatTanggalJam } from "../../lib/format";
import { DownloadIcon, RefreshCwIcon } from "lucide-react";

type Saring = "semua" | DokumenZatcaDto["status"];

const STATUS_DOK: Record<DokumenZatcaDto["status"], { label: string; cls: string }> = {
  menunggu: { label: "Menunggu dilaporkan", cls: "bg-stone-100 text-stone-700" },
  dilaporkan: { label: "Dilaporkan", cls: "bg-emerald-100 text-emerald-700" },
  ditolak: { label: "Ditolak ZATCA", cls: "bg-red-100 text-red-700" },
};
const JENIS_DOK: Record<DokumenZatcaDto["jenis"], string> = { faktur: "Faktur", nota_kredit: "Nota kredit" };
const SARING: { nilai: Saring; label: string }[] = [
  { nilai: "semua", label: "Semua" },
  { nilai: "menunggu", label: "Menunggu" },
  { nilai: "ditolak", label: "Ditolak" },
  { nilai: "dilaporkan", label: "Dilaporkan" },
];
const LINGKUNGAN: Record<StatusZatcaDto["lingkungan"], string> = {
  sandbox: "Sandbox (uji pengembang)",
  simulation: "Simulasi",
  production: "Produksi",
};

const PENJUAL_KOSONG: PenjualZatcaDto = {
  nama: "",
  nomorVat: "",
  crn: "",
  bidangUsaha: "",
  jalan: "",
  noBangunan: "",
  distrik: "",
  kota: "",
  kodePos: "",
};

/** Isian data penjual: label, kunci, petunjuk, dan pola yang sama dengan server. */
const ISIAN: { kunci: keyof PenjualZatcaDto; label: string; petunjuk?: string; pola?: string; maks: number; angka?: boolean }[] = [
  { kunci: "nama", label: "Nama wajib pajak terdaftar", petunjuk: "Persis seperti di sertifikat VAT.", maks: 200 },
  { kunci: "nomorVat", label: "Nomor VAT", petunjuk: "15 angka, diawali dan diakhiri 3.", pola: "3[0-9]{13}3", maks: 15, angka: true },
  { kunci: "crn", label: "Nomor registrasi dagang (CRN)", pola: "[A-Za-z0-9]{1,30}", maks: 30 },
  { kunci: "bidangUsaha", label: "Bidang usaha", petunjuk: "Mis. Restaurant, Cafe.", maks: 100 },
  { kunci: "jalan", label: "Nama jalan", maks: 200 },
  { kunci: "noBangunan", label: "Nomor bangunan", petunjuk: "4 angka.", pola: "[0-9]{4}", maks: 4, angka: true },
  { kunci: "distrik", label: "Distrik", maks: 100 },
  { kunci: "kota", label: "Kota", maks: 100 },
  { kunci: "kodePos", label: "Kode pos", petunjuk: "5 angka.", pola: "[0-9]{5}", maks: 5, angka: true },
];

const HARI_MS = 86_400_000;
/** Mulai kapan kartu unit mengingatkan bahwa sertifikatnya akan habis. */
const HARI_INGATKAN = 30;

/** Sisa hari sertifikat (dibulatkan ke atas); ≤ 0 = sudah berakhir. */
function sisaHariSertifikat(sampai: string | null, kini: number): number | null {
  if (!sampai) return null;
  const t = Date.parse(sampai);
  return Number.isFinite(t) ? Math.ceil((t - kini) / HARI_MS) : null;
}

/**
 * Faktur ZATCA — khusus pemilik perusahaan Arab Saudi.
 *
 * Tiap cabang = satu unit penerbit. Kunci penandanya dibuat dan disimpan di
 * server; layar ini tak pernah menerima kunci, sertifikat, maupun rahasia API —
 * hanya data penjual, status, dan arsip dokumennya.
 */
export function FakturZatcaPage() {
  const queryClient = useQueryClient();
  const [isiUnit, setIsiUnit] = useState<UnitZatcaDto | null>(null);
  const [penjual, setPenjual] = useState<PenjualZatcaDto>(PENJUAL_KOSONG);
  // Satu modal OTP untuk dua keperluan: mengaktifkan unit draf, dan
  // memperbarui sertifikat unit yang sudah aktif.
  const [otpUnit, setOtpUnit] = useState<{ unit: UnitZatcaDto; untuk: "aktifkan" | "perbarui" } | null>(null);
  const [baruDiperbarui, setBaruDiperbarui] = useState<string | null>(null);
  const [otp, setOtp] = useState("");
  const [hapusUnit, setHapusUnit] = useState<UnitZatcaDto | null>(null);
  const [saring, setSaring] = useState<Saring>("semua");
  const [terpotong, setTerpotong] = useState<number | null>(null);
  const [galatUnduh, setGalatUnduh] = useState<Error | null>(null);

  const status = useQuery({
    queryKey: ["zatca"],
    queryFn: () => api<StatusZatcaDto>("/zatca"),
    // Pelapor bergerak sendiri di server; layar yang dibiarkan terbuka ikut.
    refetchInterval: 30_000,
  });
  const s = status.data;
  const adaUnit = !!s?.unit.some((u) => u.status);

  const dokumen = useQuery({
    queryKey: ["zatca", "dokumen", saring],
    queryFn: () =>
      api<DokumenZatcaDto[]>(`/zatca/dokumen${saring === "semua" ? "" : `?status=${saring}`}`, {
        bacaHeader: bacaTerpotong(setTerpotong),
      }),
    enabled: adaUnit,
    refetchInterval: 30_000,
  });

  const segarkan = () => queryClient.invalidateQueries({ queryKey: ["zatca"] });

  const simpan = useMutation({
    mutationFn: (p: { branchId: string; penjual: PenjualZatcaDto }) =>
      api<StatusZatcaDto>(`/zatca/unit/${p.branchId}`, { method: "PUT", body: p.penjual }),
    onSuccess: () => {
      setIsiUnit(null);
      segarkan();
    },
  });

  const aktifkan = useMutation({
    mutationFn: (p: { branchId: string; otp: string; untuk: "aktifkan" | "perbarui" }) =>
      api<StatusZatcaDto>(`/zatca/unit/${p.branchId}/${p.untuk}`, { method: "POST", body: { otp: p.otp } }),
    onSuccess: (_d, p) => {
      setBaruDiperbarui(p.untuk === "perbarui" ? p.branchId : null);
      setOtpUnit(null);
    },
    // OTP sekali pakai: berhasil atau gagal, tak ditinggal di layar. Unit ikut
    // disegarkan juga saat gagal — sebab penolakannya tercatat di sana.
    onSettled: () => {
      setOtp("");
      segarkan();
    },
  });

  const hapus = useMutation({
    mutationFn: (branchId: string) => api(`/zatca/unit/${branchId}`, { method: "DELETE" }),
    onSuccess: () => {
      setHapusUnit(null);
      segarkan();
    },
  });

  const kirimUlang = useMutation({
    mutationFn: (id: string) => api(`/zatca/dokumen/${id}/ulang`, { method: "POST" }),
    onSuccess: segarkan,
  });

  // XML bertanda: fetch ber-token → blob → unduhan browser.
  async function unduhXml(d: DokumenZatcaDto) {
    setGalatUnduh(null);
    try {
      const token = loadAuth()?.token;
      const res = await fetch(`/api/zatca/dokumen/${d.id}/xml`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error("Gagal mengunduh XML dokumen ini.");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${d.nomor.replace(/[^A-Za-z0-9._-]/g, "_")}.xml`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setGalatUnduh(e instanceof Error ? e : new Error("Gagal mengunduh XML dokumen ini."));
    }
  }

  const bukaIsian = (u: UnitZatcaDto) => {
    simpan.reset();
    setPenjual(u.penjual ?? PENJUAL_KOSONG);
    setIsiUnit(u);
  };
  const kirimPenjual = (e: FormEvent) => {
    e.preventDefault();
    if (!isiUnit) return;
    const bersih = Object.fromEntries(Object.entries(penjual).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));
    simpan.mutate({ branchId: isiUnit.branch_id, penjual: bersih as unknown as PenjualZatcaDto });
  };
  const kirimOtp = (e: FormEvent) => {
    e.preventDefault();
    if (otpUnit && /^\d{6}$/.test(otp)) aktifkan.mutate({ branchId: otpUnit.unit.branch_id, otp, untuk: otpUnit.untuk });
  };
  const bukaOtp = (unit: UnitZatcaDto, untuk: "aktifkan" | "perbarui") => {
    aktifkan.reset();
    setOtp("");
    setBaruDiperbarui(null);
    setOtpUnit({ unit, untuk });
  };
  const kini = Date.now();

  if (status.isLoading) return <Spinner />;

  return (
    <div className="max-w-5xl">
      <PageTitle>Faktur ZATCA</PageTitle>
      <ErrorText error={status.error} />

      {s && !s.berlaku && (
        <div className="rounded-lg bg-stone-50 px-4 py-3 text-sm text-stone-700">
          Faktur elektronik ZATCA hanya untuk perusahaan yang terdaftar di Arab Saudi.
        </div>
      )}

      {s?.berlaku && !s.tersedia && (
        <div className="mb-3 rounded-lg bg-yellow-50 px-4 py-2 text-sm text-yellow-800">
          Faktur ZATCA belum disiapkan di server ini. Hubungi pengelola Terakasir untuk mengaktifkannya.
        </div>
      )}

      {s?.berlaku && (
        <>
          <div className="mb-4 rounded-lg bg-stone-50 px-4 py-3 text-sm text-stone-700">
            Setiap cabang didaftarkan ke ZATCA sebagai satu unit penerbit. Sesudah aktif, tiap penjualan
            menerbitkan faktur pajak sederhana ber-QR, tiap refund atau pembatalan menerbitkan nota kredit,
            dan semuanya dilaporkan ke ZATCA secara otomatis. Lingkungan server: <b>{LINGKUNGAN[s.lingkungan]}</b>.
          </div>

          <div className="mb-6 grid gap-3 md:grid-cols-2">
            {s.unit.map((u) => (
              <div key={u.branch_id} className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-700" data-uji="unit-zatca">
                <div className="flex items-start justify-between gap-3">
                  <div className="text-base font-semibold text-stone-800">{u.cabang}</div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                      u.status === "aktif"
                        ? "bg-emerald-100 text-emerald-700"
                        : u.status === "draf"
                          ? "bg-yellow-100 text-yellow-800"
                          : "bg-stone-100 text-stone-600"
                    }`}
                  >
                    {u.status === "aktif" ? "Aktif" : u.status === "draf" ? "Menunggu aktivasi" : "Belum didaftarkan"}
                  </span>
                </div>

                {u.penjual && (
                  <dl className="mt-2 space-y-0.5">
                    <div>
                      <dt className="inline text-stone-500">Penjual: </dt>
                      <dd className="inline">{u.penjual.nama}</dd>
                    </div>
                    <div>
                      <dt className="inline text-stone-500">Nomor VAT: </dt>
                      <dd className="inline font-mono">{u.penjual.nomorVat}</dd>
                    </div>
                    {u.status === "aktif" && (
                      <>
                        <div>
                          <dt className="inline text-stone-500">Dokumen terbit: </dt>
                          <dd className="inline">{u.icv}</dd>
                        </div>
                        <div>
                          <dt className="inline text-stone-500">Sertifikat berlaku sampai: </dt>
                          <dd className="inline">{u.sertifikat_sampai ? formatTanggalJam(u.sertifikat_sampai) : "—"}</dd>
                        </div>
                      </>
                    )}
                  </dl>
                )}

                {u.status === "aktif" && (
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    <span>Menunggu: <b>{u.dokumen.menunggu}</b></span>
                    <span className="text-emerald-700">Dilaporkan: <b>{u.dokumen.dilaporkan}</b></span>
                    <span className={u.dokumen.ditolak > 0 ? "text-red-700" : undefined}>Ditolak: <b>{u.dokumen.ditolak}</b></span>
                  </div>
                )}

                {u.galat && <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700">{u.galat}</div>}

                {u.status === "aktif" &&
                  (() => {
                    const sisa = sisaHariSertifikat(u.sertifikat_sampai, kini);
                    if (sisa === null || sisa > HARI_INGATKAN) return null;
                    return sisa <= 0 ? (
                      <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700" data-uji="sertifikat-berakhir">
                        Sertifikat unit ini sudah berakhir. Perbarui sekarang supaya faktur cabang ini tetap bisa dilaporkan ke ZATCA.
                      </div>
                    ) : (
                      <div className="mt-3 rounded-lg bg-yellow-50 px-3 py-2 text-yellow-800" data-uji="sertifikat-hampir-berakhir">
                        Sertifikat unit ini berakhir {sisa === 1 ? "besok" : `${sisa} hari lagi`}. Perbarui sebelum itu.
                      </div>
                    );
                  })()}

                {baruDiperbarui === u.branch_id && u.status === "aktif" && (
                  <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-emerald-800" role="status">
                    Sertifikat diperbarui. Faktur yang masih menunggu sekarang dilaporkan ke ZATCA.
                  </div>
                )}

                {u.status === "aktif" && s.tersedia && (
                  <div className="mt-3">
                    <button onClick={() => bukaOtp(u, "perbarui")} className={btnSecondary}>
                      Perbarui sertifikat
                    </button>
                  </div>
                )}

                {u.status !== "aktif" && s.tersedia && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button onClick={() => bukaIsian(u)} className={u.status ? btnSecondary : btnPrimary}>
                      {u.status ? "Ubah data penjual" : "Daftarkan cabang ini"}
                    </button>
                    {u.status === "draf" && (
                      <>
                        <button onClick={() => bukaOtp(u, "aktifkan")} className={btnPrimary}>
                          Aktifkan dengan OTP
                        </button>
                        <button
                          onClick={() => {
                            hapus.reset();
                            setHapusUnit(u);
                          }}
                          className="rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
                        >
                          Hapus draf
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {s?.berlaku && adaUnit && (
        <>
          <h2 className="mb-2 text-base font-semibold text-stone-800">Arsip dokumen</h2>
          <div className="mb-3 flex flex-wrap gap-2">
            {SARING.map((o) => (
              <button
                key={o.nilai}
                onClick={() => setSaring(o.nilai)}
                aria-pressed={saring === o.nilai}
                className={`rounded-full px-3 py-1 text-sm font-medium ${
                  saring === o.nilai ? "bg-orange-600 text-white" : "border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <ErrorText error={dokumen.error ?? kirimUlang.error ?? galatUnduh} />
          {dokumen.isLoading ? (
            <Spinner />
          ) : (
            <>
              <TabelResponsif
                data={dokumen.data ?? []}
                galat={dokumen.error}
                kunci={(r) => r.id}
                kosong="Belum ada dokumen yang diterbitkan."
                kolom={[
                  { judul: "Nomor", hp: "judul", kelasSel: "font-medium whitespace-nowrap", sel: (r) => r.nomor },
                  {
                    judul: "Status",
                    hp: "sub",
                    sel: (r) => (
                      <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_DOK[r.status].cls}`}>
                        {STATUS_DOK[r.status].label}
                      </span>
                    ),
                  },
                  { judul: "Jenis", sel: (r) => JENIS_DOK[r.jenis] },
                  { judul: "Total", kanan: true, sel: (r) => formatRupiah(r.total) },
                  { judul: "VAT", kanan: true, sel: (r) => formatRupiah(r.vat) },
                  { judul: "Terbit", kelasSel: "whitespace-nowrap", sel: (r) => formatTanggalJam(r.terbit) },
                  {
                    judul: "Keterangan",
                    kelasSel: "max-w-xs",
                    sel: (r) =>
                      r.keterangan ?? (r.catatan.length ? r.catatan.map((c) => [c.kode, c.pesan].filter(Boolean).join(": ")).join("; ") : "—"),
                  },
                  {
                    hp: "aksi",
                    kelasSel: "text-right whitespace-nowrap",
                    sel: (r) => (
                      <span className="inline-flex flex-wrap justify-end gap-x-3 gap-y-1">
                        <button onClick={() => unduhXml(r)} className="text-sm font-medium text-orange-700 hover:underline">
                          <Ikon i={DownloadIcon} /> XML
                        </button>
                        {r.status === "ditolak" && (
                          <button
                            onClick={() => kirimUlang.mutate(r.id)}
                            disabled={kirimUlang.isPending}
                            className="text-sm font-medium text-orange-700 hover:underline disabled:opacity-50"
                          >
                            <Ikon i={RefreshCwIcon} /> Kirim ulang
                          </button>
                        )}
                      </span>
                    ),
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

      {isiUnit && (
        <Modal open onClose={() => setIsiUnit(null)} title={`Data penjual — ${isiUnit.cabang}`} lebar="max-w-2xl">
          <form onSubmit={kirimPenjual} className="space-y-3">
            <p className="text-sm text-stone-600">
              Data ini tercetak di setiap faktur dan terikat pada sertifikat ZATCA. Sesudah unit aktif,
              data tidak dapat diubah.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {ISIAN.map((f) => (
                <div key={f.kunci} className={f.kunci === "nama" || f.kunci === "jalan" ? "sm:col-span-2" : undefined}>
                  <label className="mb-1 block text-sm font-medium text-stone-700" htmlFor={`zatca-${f.kunci}`}>
                    {f.label}
                  </label>
                  <input
                    id={`zatca-${f.kunci}`}
                    className={inputClass}
                    value={penjual[f.kunci] ?? ""}
                    onChange={(e) => setPenjual((p) => ({ ...p, [f.kunci]: e.target.value }))}
                    required
                    maxLength={f.maks}
                    pattern={f.pola}
                    inputMode={f.angka ? "numeric" : undefined}
                    autoComplete="off"
                  />
                  {f.petunjuk && <p className="mt-1 text-xs text-stone-500">{f.petunjuk}</p>}
                </div>
              ))}
            </div>
            <ErrorText error={simpan.error} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setIsiUnit(null)} className={btnSecondary}>
                Batal
              </button>
              <button type="submit" className={btnPrimary} disabled={simpan.isPending}>
                {simpan.isPending ? "Menyimpan…" : "Simpan"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {otpUnit && (
        <Modal
          open
          onClose={() => setOtpUnit(null)}
          title={`${otpUnit.untuk === "perbarui" ? "Perbarui sertifikat" : "Aktifkan unit"} — ${otpUnit.unit.cabang}`}
        >
          <form onSubmit={kirimOtp} className="space-y-3">
            {otpUnit.untuk === "perbarui" ? (
              <p className="text-sm text-stone-600">
                Buat kode OTP baru di portal Fatoora — OTP pendaftaran unit (Onboard new solution unit), bukan
                OTP perpanjangan — lalu masukkan di sini. Server membuat kunci penanda baru, meminta sertifikat
                baru, dan mengirim tiga dokumen contoh untuk diuji ZATCA. Selama itu kasir tetap bisa berjualan;
                nomor urut faktur dan arsipnya berlanjut.
              </p>
            ) : (
              <p className="text-sm text-stone-600">
                Buat kode OTP di portal Fatoora (Onboard new solution unit), lalu masukkan di sini. Kode berlaku
                satu jam dan hanya sekali pakai. Server akan meminta sertifikat, mengirim tiga dokumen contoh
                untuk diuji ZATCA, lalu mengaktifkan unit ini.
              </p>
            )}
            <label className="block text-sm font-medium text-stone-700" htmlFor="zatca-otp">
              Kode OTP
            </label>
            <input
              id="zatca-otp"
              className={`${inputClass} font-mono tracking-widest`}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6 angka"
            />
            <ErrorText error={aktifkan.error} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOtpUnit(null)} className={btnSecondary}>
                Batal
              </button>
              <button type="submit" className={btnPrimary} disabled={aktifkan.isPending || !/^\d{6}$/.test(otp)}>
                {aktifkan.isPending ? "Menghubungi ZATCA…" : otpUnit.untuk === "perbarui" ? "Perbarui" : "Aktifkan"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {hapusUnit && (
        <Modal open onClose={() => setHapusUnit(null)} title="Hapus draf unit?">
          <p className="text-sm text-stone-700">
            Data penjual dan kunci penanda cabang <b>{hapusUnit.cabang}</b> yang belum diaktifkan akan dihapus.
            Cabang ini bisa didaftarkan lagi kapan saja.
          </p>
          <ErrorText error={hapus.error} />
          <div className="mt-4 flex justify-end gap-2">
            <button onClick={() => setHapusUnit(null)} className={btnSecondary}>
              Batal
            </button>
            <button
              onClick={() => hapus.mutate(hapusUnit.branch_id)}
              disabled={hapus.isPending}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {hapus.isPending ? "Menghapus…" : "Hapus draf"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
