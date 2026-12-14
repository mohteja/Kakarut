import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import QRCode from "qrcode";
import type { AktivitasRow, ProfilDto, SlipGajiSayaRow } from "@kakarut/shared";
import { SlipGajiModal } from "../../components/SlipGajiModal";
import {
  Card,
  ErrorText,
  PageTitle,
  Spinner,
  SpinnerAtauGalat,
  InputPassword,
  btnPrimary,
  inputClass,
} from "../../components/ui";
import { HapusAkunButton } from "../../components/HapusAkunButton";
import { useAuth } from "../../context/AuthContext";
import { api, saveAuth, type AuthState } from "../../lib/api";
import { formatRupiah, formatTanggal, formatTanggalRingkas, formatWaktu } from "../../lib/format";
import { Ikon } from "../../components/Ikon";
import { CircleCheckIcon, FactoryIcon, KeyRoundIcon, LockIcon, ScrollTextIcon, ShoppingCartIcon, StoreIcon, TriangleAlertIcon, UserRoundIcon, WalletIcon } from "lucide-react";

const LABEL_ROLE: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  cashier: "Kasir",
};

/**
 * Profil akun sendiri — semua peran: identitas, kode karyawan + QR untuk
 * absen (ditunjukkan ke admin/kasir untuk dipindai), dan ganti password.
 */
export function ProfilPage() {
  // Akun demo bersama: ganti password & hapus akun ditolak server (`akun_tamu`).
  const tamu = useAuth().auth?.user.is_tamu === true;
  const { data: profil, isLoading, error } = useQuery({
    queryKey: ["profil"],
    queryFn: () => api<ProfilDto>("/profil"),
  });
  // kegiatan terakhir akun ini (jejak log faktur: buat/ubah tahap/terima)
  const { data: aktivitas, error: aktivitasGagal } = useQuery({
    queryKey: ["profil-aktivitas"],
    queryFn: () => api<{ rows: AktivitasRow[] }>("/profil/aktivitas"),
  });

  // QR kode karyawan (payload sama dengan QR di halaman Kelola Karyawan)
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!profil?.employee_code) return;
    QRCode.toDataURL(profil.employee_code, { margin: 1, width: 320 })
      .then(setQrUrl)
      .catch(() => setQrUrl(null));
  }, [profil?.employee_code]);

  // form ganti password
  const [lama, setLama] = useState("");
  const [baru, setBaru] = useState("");
  const [konfirmasi, setKonfirmasi] = useState("");
  const [sukses, setSukses] = useState(false);
  const ganti = useMutation({
    mutationFn: () =>
      api<{ ok: true } & Partial<AuthState>>("/profil/password", {
        method: "POST",
        body: { password_lama: lama, password_baru: baru },
      }),
    onSuccess: (res) => {
      // Server menaikkan token_version (mencabut sesi lama) & mengembalikan sesi
      // baru; simpan token baru agar tab ini tetap masuk (tanpa re-login).
      if (res?.token && res.user) saveAuth(res as AuthState);
      setLama("");
      setBaru("");
      setKonfirmasi("");
      setSukses(true);
    },
  });
  const tidakCocok = konfirmasi.length > 0 && baru !== konfirmasi;
  const terlaluPendek = baru.length > 0 && baru.length < 8;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSukses(false);
    if (baru.length >= 8 && baru === konfirmasi) ganti.mutate();
  }

  if (!profil) return <SpinnerAtauGalat error={error} apa="Profil" />;

  return (
    <div className="max-w-xl">
      <PageTitle><Ikon i={UserRoundIcon} /> Profil Saya</PageTitle>

      {/* Identitas */}
      <Card className="mb-4 p-4">
        <div className="text-lg font-bold text-stone-800">{profil.nama}</div>
        <div className="text-sm text-stone-500">{profil.email}</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {profil.role && (
            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-700">
              {LABEL_ROLE[profil.role] ?? profil.role}
            </span>
          )}
          {profil.cabang && (
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-600">
              <Ikon i={StoreIcon} /> {profil.cabang}
            </span>
          )}
        </div>
      </Card>

      {/* Kode & QR absen */}
      {profil.employee_code && (
        <Card className="mb-4 p-4 text-center">
          <h2 className="mb-1 font-bold text-stone-800">QR Absen Saya</h2>
          <p className="mb-3 text-sm text-stone-500">
            Tunjukkan QR ini ke <b>admin</b> atau <b>kasir</b> untuk dipindai saat absen
            masuk/pulang. Kode karyawan di bawah juga bisa mereka ketik manual.
          </p>
          {qrUrl ? (
            <img
              src={qrUrl}
              alt={`QR absen ${profil.nama}`}
              className="mx-auto h-52 w-52 rounded-lg border border-stone-200"
            />
          ) : (
            <div className="py-14 text-sm text-stone-400">Membuat QR…</div>
          )}
          <div className="mt-3 inline-block rounded-lg bg-stone-100 px-4 py-1.5 font-mono text-xl font-bold tracking-widest text-stone-800">
            {profil.employee_code}
          </div>
        </Card>
      )}

      {/* Aktivitas terakhir (jejak kegiatan faktur) */}
      <ErrorText error={aktivitasGagal} />
      {aktivitas && aktivitas.rows.length > 0 && (
        <Card className="mb-4 p-4">
          <h2 className="mb-2 font-bold text-stone-800"><Ikon i={ScrollTextIcon} /> Aktivitas Saya</h2>
          <ol className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
            {aktivitas.rows.map((a) => (
              <li key={a.id} className="rounded-lg border border-stone-100 px-2.5 py-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span>{a.jalur === "beli" ? <Ikon i={ShoppingCartIcon} /> : <Ikon i={FactoryIcon} />}</span>
                  <span className="font-medium text-stone-700">{a.aksi}</span>
                  <span className="ml-auto shrink-0 font-mono text-[11px] text-stone-400">
                    {formatTanggalRingkas(a.waktu)} {formatWaktu(a.waktu)}
                  </span>
                </div>
                {(a.detail || a.cabang) && (
                  <div className="text-xs text-stone-500">
                    {a.detail}
                    {a.cabang && <span className="text-stone-400"> · {a.cabang}</span>}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </Card>
      )}

      {/* PIN refund — owner/admin. Kasir yang mengembalikan uang wajib
          mengetikkan PIN owner/admin yang hadir. */}
      {(profil.role === "owner" || profil.role === "admin") && !tamu && (
        <AturPinRefund sudahDiatur={profil.pin_refund_diatur} />
      )}

      <SlipGajiSaya />

      {/* Ganti password */}
      {tamu ? (
        <Card className="p-4">
          <h2 className="mb-2 font-bold text-stone-800"><Ikon i={LockIcon} /> Ganti Password</h2>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid="catatan-tamu">
          Tidak tersedia di akun demo — daftar akun sendiri untuk memakai fitur ini.
        </p>
        </Card>
      ) : (
      <Card className="p-4">
        <h2 className="mb-2 font-bold text-stone-800"><Ikon i={LockIcon} /> Ganti Password</h2>
        <form onSubmit={onSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium">Password sekarang</label>
            <InputPassword
              required
              value={lama}
              onChange={(e) => setLama(e.target.value)}
              autoComplete="current-password"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Password baru</label>
            <InputPassword
              required
              minLength={8}
              value={baru}
              onChange={(e) => setBaru(e.target.value)}
              autoComplete="new-password"
            />
            {terlaluPendek && (
              <p className="mt-1 text-xs text-red-600">Minimal 8 karakter.</p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Ulangi password baru</label>
            <InputPassword
              required
              value={konfirmasi}
              onChange={(e) => setKonfirmasi(e.target.value)}
              autoComplete="new-password"
            />
            {tidakCocok && (
              <p className="mt-1 text-xs text-red-600">Password baru tidak sama.</p>
            )}
          </div>
          <ErrorText error={ganti.error} />
          {sukses && (
            <div className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700">
              <Ikon i={CircleCheckIcon} /> Password berhasil diganti — pakai password baru saat login berikutnya.
            </div>
          )}
          <button
            type="submit"
            disabled={ganti.isPending || tidakCocok || terlaluPendek}
            className={`${btnPrimary} w-full`}
          >
            {ganti.isPending ? "Menyimpan…" : "Simpan Password Baru"}
          </button>
        </form>
      </Card>
      )}

      {/* Zona bahaya: hapus akun sendiri */}
      <Card className="mt-4 border-red-200 p-4">
        <h2 className="mb-1 font-bold text-red-700"><Ikon i={TriangleAlertIcon} /> Hapus Akun</h2>
        <p className="mb-3 text-sm text-stone-500">
          Menghapus akun berarti Anda tak bisa login lagi. Owner terakhir sebuah perusahaan
          harus menyerahkan kepemilikan atau menghapus perusahaan lebih dulu.
        </p>
        {tamu ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Tidak tersedia di akun demo — daftar akun sendiri untuk memakai fitur ini.
          </p>
        ) : (
          <HapusAkunButton />
        )}
      </Card>
    </div>
  );
}

/**
 * SLIP GAJI SAYA — slip periode final/dibayar milik sendiri. Server tak
 * mengirim slip draft; daftar kosong = bagian ini disembunyikan.
 */
function SlipGajiSaya() {
  const { data, error } = useQuery({
    queryKey: ["slip-gaji", "saya"],
    queryFn: () => api<SlipGajiSayaRow[]>("/profil/slip-gaji"),
  });
  const [lihat, setLihat] = useState<string | null>(null);
  // Gagal dimuat ≠ belum punya slip: galatnya ditampilkan, bukan disembunyikan.
  if (error) {
    return (
      <Card className="mb-4 p-4">
        <h2 className="mb-2 font-bold text-stone-800"><Ikon i={WalletIcon} /> Slip Gaji Saya</h2>
        <ErrorText error={error} />
      </Card>
    );
  }
  if (!data || data.length === 0) return null;
  return (
    <Card className="mb-4 p-4">
      <h2 className="mb-2 font-bold text-stone-800"><Ikon i={WalletIcon} /> Slip Gaji Saya</h2>
      <ul className="divide-y divide-stone-100" data-testid="slip-gaji-saya">
        {data.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => setLihat(s.id)}
              className="flex w-full items-center justify-between gap-3 py-2 text-left text-sm hover:bg-stone-50"
            >
              <span>
                {formatTanggal(s.mulai)} – {formatTanggal(s.selesai)}
                <span className="ml-2 text-xs text-stone-500">{s.status === "dibayar" ? "Dibayar" : "Final"}</span>
              </span>
              <span className="font-semibold text-stone-800">{formatRupiah(s.total)}</span>
            </button>
          </li>
        ))}
      </ul>
      <SlipGajiModal sumber="profil" slipId={lihat} onClose={() => setLihat(null)} />
    </Card>
  );
}

/** Atur / ganti PIN refund (6 angka) — butuh password akun. */
function AturPinRefund({ sudahDiatur }: { sudahDiatur: boolean }) {
  const queryClient = useQueryClient();
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const simpan = useMutation({
    mutationFn: () => api("/profil/pin", { method: "PUT", body: { pin, password } }),
    onSuccess: () => {
      setPin("");
      setPassword("");
      // Hanya profil yang berubah (bendera PIN); aktivitas akun tak tersentuh,
      // tapi kuncinya disebut juga supaya awalan yang mirip tak menipu.
      void queryClient.invalidateQueries({ queryKey: ["profil"] });
      void queryClient.invalidateQueries({ queryKey: ["profil-aktivitas"] });
    },
  });
  return (
    <Card className="mb-4 p-4">
      <h2 className="mb-1 font-bold text-stone-800"><Ikon i={KeyRoundIcon} /> PIN Refund</h2>
      <p className="mb-3 text-sm text-stone-500">
        Kasir yang mengembalikan uang pembeli wajib mengetikkan PIN owner/admin.{" "}
        {sudahDiatur ? (
          <span className="font-medium text-green-700">PIN Anda sudah diatur.</span>
        ) : (
          <span className="font-medium text-amber-700">PIN Anda belum diatur.</span>
        )}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          simpan.mutate();
        }}
        className="space-y-3"
      >
        <input
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          type="password"
          autoComplete="off"
          placeholder="PIN baru (6 angka)"
          aria-label="PIN baru"
          className={inputClass}
        />
        <InputPassword
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password akun Anda"
          autoComplete="current-password"
        />
        <ErrorText error={simpan.error} />
        {simpan.isSuccess && <p className="text-sm text-green-700">PIN tersimpan ✓</p>}
        <button
          type="submit"
          disabled={pin.length !== 6 || !password || simpan.isPending}
          className={`${btnPrimary} w-full`}
        >
          {simpan.isPending ? "Menyimpan…" : sudahDiatur ? "Ganti PIN" : "Atur PIN"}
        </button>
      </form>
    </Card>
  );
}
