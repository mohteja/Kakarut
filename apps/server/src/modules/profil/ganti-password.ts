import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { AuthUser } from "@kakarut/shared";
import { db } from "../../db/client";
import { users } from "../../db/schema";
import { verifikasiPassword } from "../../middleware/auth";
import { buatSesi } from "../auth/session";

export const GantiPasswordBody = z.object({
  password_lama: z.string(),
  password_baru: z.string().min(8, "password baru minimal 8 karakter"),
}).strict();

/**
 * Ganti password akun SENDIRI: password lama dibuktikan dulu, lalu semua sesi
 * lain dicabut. Satu rumah untuk dua pintunya, supaya keduanya tak pernah
 * berbeda aturan:
 *
 *   · `POST /profil/password` — akun yang punya perusahaan;
 *   · `POST /admin/akun/password` — super admin. Ia tak punya perusahaan, jadi
 *     pintu pertama menolaknya (`requireCompany`), dan sampai 2026-12-31 satu-
 *     satunya jalannya adalah "Lupa password" lewat email.
 */
export async function gantiPasswordSendiri(auth: AuthUser, body: z.infer<typeof GantiPasswordBody>) {
  await verifikasiPassword(auth.sub, body.password_lama, "Password sekarang salah");
  // Naikkan token_version → semua token lama (perangkat/tab lain, atau token
  // yang bocor) langsung batal. Kembalikan baris terbaru untuk re-issue sesi.
  const [updated] = await db
    .update(users)
    .set({
      passwordHash: bcrypt.hashSync(body.password_baru, 10),
      tokenVersion: sql`${users.tokenVersion} + 1`,
    })
    .where(eq(users.id, auth.sub))
    .returning();
  // Re-issue sesi untuk TAB INI (token baru berversi terbaru) agar user yang
  // baru mengganti password tidak ikut ter-logout. Pertahankan perusahaan
  // aktif saat ini (penting untuk akun multi-perusahaan).
  return buatSesi(updated, auth.company_id ?? undefined);
}
