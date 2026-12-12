import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { btnPrimary, inputClass, InputPassword } from "../components/ui";
import { Logo } from "../components/Logo";
import { useAuth } from "../context/AuthContext";
import { tulisLokal } from "../lib/simpanan";
import { SEBAB_DAFTAR } from "@kakarut/shared";
import { PESAN_DAFTAR, PESAN_SUDAH_AKTIF } from "../lib/pesan-verifikasi";
import { Ikon } from "../components/Ikon";
import { CircleCheckIcon, MailIcon } from "lucide-react";

/**
 * Daftar akun sendiri (self sign-up). TIDAK langsung login: server mengirim
 * KODE 6 ANGKA ke email. Sesudah kodenya dimasukkan barulah akunnya aktif
 * (dan sesinya langsung diberikan). Respons daftar SELALU netral — tak
 * membocorkan apakah email sudah terdaftar (anti-enumerasi). Bila email
 * diundang, otomatis bergabung.
 *
 * Layar sukses membawa orangnya LANGSUNG ke halaman kode dengan emailnya sudah
 * terisi, bukan menyuruhnya "cek email lalu klik tautan": tab ini adalah tab
 * tempat ia akan mengetik kodenya, dan mengembalikannya ke sini kemudian
 * berarti mengetik ulang emailnya.
 */
export function SignupPage() {
  const { register } = useAuth();
  const [nama, setNama] = useState("");
  /*
   * EMAILNYA IKUT DARI LAYAR MASUK, dan itu sepasang dengan tautan di sana.
   *
   * `LoginPage` menawarkan "Daftar dengan email ini →" saat server menjawab
   * `PESAN_LOGIN.takTerdaftar`. Tautan yang menjanjikan "email ini" lalu
   * membuka formulir kosong adalah tautan yang berbohong, dan orangnya
   * mengetik ulang alamat yang barusan ditolak — persis kesempatan kedua untuk
   * salah ketik yang membuatnya sampai ke sini.
   *
   * Dibaca SEKALI sebagai nilai awal, bukan disinkronkan terus: sesudah layar
   * ini terbuka, yang berkuasa atas isiannya adalah orangnya.
   */
  const [paramDaftar] = useSearchParams();
  const [email, setEmail] = useState(() => paramDaftar.get("email")?.trim().toLowerCase() ?? "");
  const [password, setPassword] = useState("");
  const [konfirmasi, setKonfirmasi] = useState("");
  // Persetujuan Syarat & Kebijakan Privasi — wajib dicentang sebelum daftar
  // (laporan uji 31 Okt 2026: form daftar tak punya persetujuan apa pun).
  const [setuju, setSetuju] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [devKode, setDevKode] = useState<string | null>(null);
  const [sudahAktif, setSudahAktif] = useState(false);
  /** `akun_terverifikasi`: tawarkan Masuk, jangan layar kode. */
  const [sudahTerdaftar, setSudahTerdaftar] = useState(false);
  const navigate = useNavigate();

  const terlaluPendek = password.length > 0 && password.length < 8;
  const tidakCocok = konfirmasi.length > 0 && password !== konfirmasi;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8 || password !== konfirmasi) return;
    setError(null);
    setSudahTerdaftar(false);
    setLoading(true);
    try {
      const res = await register(nama, email, password);
      if ("token" in res) {
        /*
         * Akun sudah aktif dan passwordnya cocok: sesinya sudah disimpan oleh
         * `register()`. Diberi tahu sesaat, lalu masuk — bukan diarahkan ke
         * layar kode untuk akun yang tak butuh kode. Tujuannya sama persis
         * dengan halaman Masuk supaya tak ada dua aturan pengarahan.
         */
        setSudahAktif(true);
        window.setTimeout(
          () => navigate(res.user.is_super_admin ? "/superadmin" : "/kasir", { replace: true }),
          1200,
        );
        return;
      }
      /*
       * TIGA KEADAAN YANG TAK MENGIRIM KODE — dan sampai 2026-09-05 ketiganya
       * mendarat di layar "cek email Anda", menyuruh orang menunggu surat yang
       * secara struktural tak akan berangkat. Server kini menyebut `sebab`
       * (keputusan pemilik), jadi layarnya bisa berhenti menebak. Cermin
       * `LoginPage`, yang menawarkan "Daftar dengan email ini →" pada
       * `email_tak_dikenal`.
       */
      if (
        res.sebab === SEBAB_DAFTAR.terverifikasi ||
        res.sebab === SEBAB_DAFTAR.nonaktif ||
        res.sebab === SEBAB_DAFTAR.terhapus
      ) {
        setError(res.message ?? "Pendaftaran tidak dilanjutkan");
        setSudahTerdaftar(res.sebab === SEBAB_DAFTAR.terverifikasi);
        return;
      }
      setSent(true);
      setDevKode(res.dev_verify_kode ?? null);
      // Pendaftaran BARU SAJA mengirim kode, jadi jaraknya sudah berjalan.
      // Tenggatnya ditulis di sini supaya layar kode menampilkan hitung
      // mundurnya sejak detik pertama, alih-alih tombol yang tampak siap
      // ditekan lalu ditolak diam-diam oleh servernya.
      if (res.retry_after_detik) {
        tulisLokal(
          `kakarut.verifJeda:${email.trim().toLowerCase()}`,
          String(Date.now() + res.retry_after_detik * 1000),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mendaftar");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-900 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-2xl">
        <Link
          to="/"
          className="mb-4 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-orange-600 hover:underline"
        >
          ← Kembali ke beranda
        </Link>
        <div className="mb-6 text-center">
          <Logo className="mx-auto h-16 w-16 shadow-lg" />
          <h1 className="mt-3 text-2xl font-bold text-stone-800">Daftar Akun</h1>
          <p className="text-sm text-stone-500">Buat akun untuk mulai memakai Terakasir</p>
        </div>

        {sudahAktif ? (
          <div className="rounded-lg bg-green-50 px-3 py-3 text-sm text-green-700">
            <Ikon i={CircleCheckIcon} className="text-green-600" /> {PESAN_SUDAH_AKTIF}
          </div>
        ) : sent ? (
          <div className="space-y-4">
            {/*
              SATU jalan. Keadaan "akun sudah aktif" ditangani sebelum layar ini
              (lihat `lib/pesan-verifikasi.ts`), jadi yang sampai ke sini memang
              sedang menunggu kode.
            */}
            <div className="rounded-lg bg-green-50 px-3 py-3 text-sm text-green-700">
              <Ikon i={MailIcon} /> <b>{email}</b> — {PESAN_DAFTAR}
            </div>
            {devKode && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <div className="mb-1 font-semibold">Mode dev (email belum dikonfigurasi):</div>
                <span className="font-mono text-lg tracking-widest text-amber-700">{devKode}</span>
              </div>
            )}
            <Link
              to={`/verifikasi-email?email=${encodeURIComponent(email)}`}
              className={`${btnPrimary} block w-full text-center`}
            >
              Masukkan kode verifikasi
            </Link>
            {/*
              Tombol "Akun sudah aktif?" sengaja TIDAK ada di sini: akun aktif
              sudah dimasukkan sebelum layar ini tampil. Tautan kecil "Sudah
              punya akun? Masuk" di bawah tetap ada untuk pemegang password
              yang salah — satu-satunya keadaan yang memang tak bisa dibedakan.
            */}
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <div>
              <label htmlFor="nama" className="mb-1 block text-sm font-medium text-stone-700">
                Nama
              </label>
              <input
                id="nama"
                type="text"
                required
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                className={inputClass}
                placeholder="Nama lengkap"
              />
            </div>
            <div>
              <label htmlFor="email" className="mb-1 block text-sm font-medium text-stone-700">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
                placeholder="anda@email.com"
                autoComplete="email"
              />
            </div>
            <div>
              <label htmlFor="password" className="mb-1 block text-sm font-medium text-stone-700">
                Password
              </label>
              <InputPassword
                id="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                autoComplete="new-password"
              />
              {terlaluPendek && <p className="mt-1 text-xs text-red-600">Minimal 8 karakter.</p>}
            </div>
            <div>
              <label htmlFor="konfirmasi" className="mb-1 block text-sm font-medium text-stone-700">
                Ulangi password
              </label>
              <InputPassword
                id="konfirmasi"
                required
                value={konfirmasi}
                onChange={(e) => setKonfirmasi(e.target.value)}
                placeholder="••••••••"
                autoComplete="new-password"
              />
              {tidakCocok && <p className="mt-1 text-xs text-red-600">Password tidak sama.</p>}
            </div>
            <label className="flex items-start gap-2 text-sm text-stone-600">
              <input
                type="checkbox"
                required
                checked={setuju}
                onChange={(e) => setSetuju(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Saya menyetujui{" "}
                <a href="/syarat" target="_blank" rel="noreferrer" className="font-medium text-orange-600 underline">
                  Syarat &amp; Ketentuan
                </a>{" "}
                dan{" "}
                <a href="/privasi" target="_blank" rel="noreferrer" className="font-medium text-orange-600 underline">
                  Kebijakan Privasi
                </a>
                .
              </span>
            </label>
            {error && (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {error}
                {sudahTerdaftar && (
                  <Link
                    to={`/login?email=${encodeURIComponent(email)}`}
                    className="mt-1 block font-semibold underline"
                  >
                    Masuk dengan email ini →
                  </Link>
                )}
              </div>
            )}
            <button
              type="submit"
              disabled={loading || terlaluPendek || tidakCocok || !setuju}
              className={`${btnPrimary} w-full`}
            >
              {loading ? "Mendaftar…" : "Daftar"}
            </button>
          </form>
        )}
        <p className="mt-4 text-center text-sm text-stone-500">
          Sudah punya akun?{" "}
          <Link to="/login" className="font-semibold text-orange-600 hover:underline">
            Masuk
          </Link>
        </p>
      </div>
    </div>
  );
}
