import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { CircleCheckIcon } from "lucide-react";
import { saveAuth, type AuthState } from "../lib/api";
import { Ikon } from "./Ikon";
import { ErrorText, InputPassword, btnPrimary } from "./ui";

/** Balasan ganti password: sesi baru, sebab yang lama ikut dicabut server. */
export type HasilGantiPassword = { ok: true } & Partial<AuthState>;

/**
 * Formulir ganti password akun sendiri — dipakai Profil Saya dan halaman Ganti
 * Password super admin. Yang berbeda hanya pintu servernya (`kirim`): super
 * admin tak punya perusahaan, jadi pintu Profil menolaknya.
 */
export function FormGantiPassword({
  kirim,
  onBerhasil,
}: {
  kirim: (isi: { password_lama: string; password_baru: string }) => Promise<HasilGantiPassword>;
  onBerhasil?: () => void;
}) {
  const [lama, setLama] = useState("");
  const [baru, setBaru] = useState("");
  const [konfirmasi, setKonfirmasi] = useState("");
  const [sukses, setSukses] = useState(false);
  const ganti = useMutation({
    mutationFn: () => kirim({ password_lama: lama, password_baru: baru }),
    onSuccess: (res) => {
      // Server menaikkan token_version (mencabut sesi lama) & mengembalikan sesi
      // baru; simpan token baru agar tab ini tetap masuk (tanpa re-login).
      if (res?.token && res.user) saveAuth(res as AuthState);
      setLama("");
      setBaru("");
      setKonfirmasi("");
      setSukses(true);
      onBerhasil?.();
    },
  });
  const tidakCocok = konfirmasi.length > 0 && baru !== konfirmasi;
  const terlaluPendek = baru.length > 0 && baru.length < 8;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSukses(false);
    if (baru.length >= 8 && baru === konfirmasi) ganti.mutate();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div>
        <label className="mb-1 block text-sm font-medium" htmlFor="password-lama">
          Password sekarang
        </label>
        <InputPassword
          id="password-lama"
          required
          value={lama}
          onChange={(e) => setLama(e.target.value)}
          autoComplete="current-password"
        />
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium" htmlFor="password-baru">
          Password baru
        </label>
        <InputPassword
          id="password-baru"
          required
          minLength={8}
          value={baru}
          onChange={(e) => setBaru(e.target.value)}
          autoComplete="new-password"
        />
        {terlaluPendek && <p className="mt-1 text-xs text-red-600">Minimal 8 karakter.</p>}
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium" htmlFor="password-konfirmasi">
          Ulangi password baru
        </label>
        <InputPassword
          id="password-konfirmasi"
          required
          value={konfirmasi}
          onChange={(e) => setKonfirmasi(e.target.value)}
          autoComplete="new-password"
        />
        {tidakCocok && <p className="mt-1 text-xs text-red-600">Password baru tidak sama.</p>}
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
  );
}
