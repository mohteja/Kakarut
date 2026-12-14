import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { SesiLogin } from "@kakarut/shared";
import { Logo } from "../components/Logo";
import { api } from "../lib/api";
import { useAuth } from "../context/AuthContext";

/**
 * PINTU MASUK UJI (UAT) — buka tautan `/uat-login?token=…` → tukar dengan sesi
 * untuk peran tautan itu TANPA password & OTP, lalu masuk aplikasi.
 *
 * Dibuat super admin di `/superadmin/uat-login`. Server menolak (404) bila
 * pintu UAT mati (produksi normal), jadi tautannya tak berguna di sana.
 *
 * Layar penuh, jalan baik saat belum login maupun sudah (menimpa sesi lama) —
 * seperti `/verifikasi-email`.
 */
export function UatLoginLanding() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [galat, setGalat] = useState<string | null>(null);
  // StrictMode merender efek dua kali di dev; token sekali tukar tak masalah
  // (idempoten), tapi cukup satu permintaan.
  const jalan = useRef(false);

  useEffect(() => {
    if (jalan.current) return;
    jalan.current = true;
    if (!token) {
      setGalat("Tautan UAT tidak lengkap (token kosong).");
      return;
    }
    (async () => {
      try {
        const sesi = await api<SesiLogin>("/auth/uat-login", {
          method: "POST",
          body: { token },
        });
        setSession(sesi);
        navigate("/", { replace: true });
      } catch (e) {
        setGalat(e instanceof Error ? e.message : "Tautan UAT tidak berlaku.");
      }
    })();
  }, [token, setSession, navigate]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-stone-50 p-6 text-center">
      <Logo />
      {galat ? (
        <>
          <p className="max-w-sm text-sm text-red-700">{galat}</p>
          <a href="/login" className="text-sm font-semibold text-orange-600 underline">
            Ke halaman Masuk
          </a>
        </>
      ) : (
        <p className="text-sm text-stone-600">Masuk sebagai akun uji…</p>
      )}
    </div>
  );
}
