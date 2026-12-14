import { env } from "../config/env";

/**
 * Apakah tautan login UAT (tanpa password & OTP) boleh diterima di server ini.
 *
 * Permintaan pemilik 2026-12-14: super admin bisa menambah tautan untuk UAT &
 * menguji tiap peran tanpa password/OTP — TAPI itu pintu belakang, jadi:
 *   - di non-produksi (`NODE_ENV !== "production"`) selalu aktif (dev/staging);
 *   - di produksi HANYA bila `UAT_LOGIN=1` di-set khusus (box UAT yang
 *     kebetulan berjalan sebagai production).
 *
 * Produksi normal (NODE_ENV=production, UAT_LOGIN tak di-set) → SELALU false:
 * endpoint & panelnya menolak, jadi tak ada pintu belakang.
 */
export function uatLoginAktif(): boolean {
  return process.env.NODE_ENV !== "production" || env.UAT_LOGIN;
}
