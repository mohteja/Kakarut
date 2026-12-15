import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { and, eq, isNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { SesiLogin, UserRole } from "@kakarut/shared";
import { db } from "../../db/client";
import { branches, companies, memberships, uatLoginLinks, users } from "../../db/schema";
import { kunciAntrean } from "../../lib/kunci";
import { uatLoginAktif } from "../../lib/uat-login";
import { buatSesi } from "../auth/session";
import { resolveKodeKaryawan } from "../users/service";

/** Peran lantai wajib punya cabang — cermin `memberships_cashier_branch_ck`. */
const PERAN_LANTAI: readonly UserRole[] = ["cashier", "tim", "kitchen", "bar"];

export function tokenUatBaru(): string {
  return randomBytes(24).toString("hex");
}

/**
 * Email akun uji — DETERMINISTIK per (perusahaan, peran, cabang), jadi membuka
 * dua tautan untuk peran yang sama memakai akun yang sama (bukan menumpuk akun
 * uji). Dibuat mencolok (`uat+…@uat.local`) agar gampang dibedakan dari akun
 * sungguhan di daftar karyawan.
 */
function emailUji(companyId: string, role: UserRole, branchId: string | null): string {
  const cab = branchId ? branchId.slice(0, 8) : "x";
  return `uat+${role}.${cab}.${companyId.slice(0, 8)}@uat.local`;
}

/**
 * Tukar token tautan UAT dengan sesi login — TANPA password & OTP. Dipakai
 * `POST /auth/uat-login`. Menolak (404, seolah rute tak ada) bila pintu UAT
 * mati di server ini (produksi normal), jadi bukan pintu belakang.
 */
export async function tukarTokenUat(token: string): Promise<SesiLogin> {
  if (!uatLoginAktif()) {
    throw new HTTPException(404, { message: "Tidak ditemukan" });
  }
  const [link] = await db
    .select()
    .from(uatLoginLinks)
    .where(and(eq(uatLoginLinks.token, token), isNull(uatLoginLinks.revokedAt)))
    .limit(1);
  if (!link) throw new HTTPException(404, { message: "Tautan UAT tidak berlaku" });

  const [company] = await db
    .select({ id: companies.id, isActive: companies.isActive })
    .from(companies)
    .where(eq(companies.id, link.companyId))
    .limit(1);
  if (!company || !company.isActive) {
    throw new HTTPException(409, { message: "Perusahaan tautan ini tidak aktif" });
  }

  const email = emailUji(link.companyId, link.role, link.branchId);
  const user = await db.transaction(async (tx) => {
    // Dua pembukaan tautan serentak = keadaan normal (demo diklik banyak orang).
    await kunciAntrean(tx, `uat-login:${email}`);
    let [u] = await tx.select().from(users).where(eq(users.email, email)).limit(1);
    if (!u) {
      // Password acak yang TAK PERNAH dipakai: akun uji hanya masuk via tautan.
      const hash = await bcrypt.hash(randomBytes(18).toString("hex"), 10);
      [u] = await tx
        .insert(users)
        .values({
          email,
          passwordHash: hash,
          nama: `UAT ${link.role}`,
          emailVerifiedAt: new Date(),
          isActive: true,
        })
        .returning();
    }
    // Keanggotaan (satu per user+perusahaan) — selaraskan peran & cabang tautan.
    const branchId = PERAN_LANTAI.includes(link.role) ? link.branchId : null;
    const [m] = await tx
      .select({ id: memberships.id, kode: memberships.employeeCode })
      .from(memberships)
      .where(and(eq(memberships.userId, u.id), eq(memberships.companyId, link.companyId)))
      .limit(1);
    // Kode karyawan wajib untuk absen (dan absen wajib sebelum buka kasir).
    // Tanpa ini akun uji kasir/tim mentok di "Kode karyawan Anda belum
    // diatur" sampai server di-restart (backfill boot). Akun uji lama yang
    // terlanjur tanpa kode ikut dilengkapi saat tautannya dibuka lagi.
    const employeeCode = m?.kode ?? (await resolveKodeKaryawan(tx, link.companyId));
    if (m) {
      await tx
        .update(memberships)
        .set({ role: link.role, branchId, archivedAt: null, employeeCode })
        .where(eq(memberships.id, m.id));
    } else {
      await tx.insert(memberships).values({
        userId: u.id,
        companyId: link.companyId,
        role: link.role,
        branchId,
        employeeCode,
      });
    }
    return u;
  });

  await db
    .update(uatLoginLinks)
    .set({ lastUsedAt: new Date() })
    .where(eq(uatLoginLinks.id, link.id));

  return buatSesi(user, link.companyId);
}

/** Validasi: peran lantai butuh cabang milik perusahaan itu. */
export async function cabangSahUntuk(
  companyId: string,
  role: UserRole,
  branchId: string | null,
): Promise<boolean> {
  if (!PERAN_LANTAI.includes(role)) return true;
  if (!branchId) return false;
  const [b] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.companyId, companyId)))
    .limit(1);
  return Boolean(b);
}
