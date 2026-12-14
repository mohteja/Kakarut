import { zValidator } from "../../lib/validator";
import { and, desc, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { UserRole } from "@kakarut/shared";
import { db } from "../../db/client";
import { branches, companies, uatLoginLinks } from "../../db/schema";
import { appBaseUrl } from "../../lib/base-url";
import { uatLoginAktif } from "../../lib/uat-login";
import type { AppEnv } from "../../middleware/auth";
import { cabangSahUntuk, tokenUatBaru } from "./service";

/**
 * PANEL TAUTAN LOGIN UAT — super admin. Gerbang `/admin/*` (requireAuth +
 * requireSuperAdmin) dipasang di app.ts. Daftar & URL-nya tetap tampil di mana
 * pun agar bisa dikelola, TAPI membuat tautan baru & menukarnya dengan sesi
 * (`/auth/uat-login`) hanya jalan saat `uatLoginAktif()` — produksi normal
 * menolak, jadi bukan pintu belakang.
 */

/**
 * TAUTAN LOGIN UAT — bentuk data panel super admin. DISENGAJA lokal (bukan di
 * `packages/shared/types.ts`): ini pintu uji khusus WEB; tim mobile tak
 * memakainya, jadi tak perlu masuk kontrak lintas-klien (Lampiran A). `url`
 * dirakit server dari APP_BASE_URL + token supaya klien tak perlu tahu
 * bentuk tautannya.
 */
interface UatLoginLinkDto {
  id: string;
  label: string;
  company_id: string;
  company_nama: string;
  role: UserRole;
  branch_id: string | null;
  branch_nama: string | null;
  url: string;
  created_at: string;
  last_used_at: string | null;
}

const PERAN: readonly UserRole[] = [
  "owner",
  "admin",
  "cashier",
  "tim",
  "kitchen",
  "bar",
  "hrd",
  "finance",
];

const BuatBody = z
  .object({
    label: z.string().trim().min(1, "Label wajib").max(80),
    company_id: z.string().uuid(),
    role: z.enum(PERAN as [UserRole, ...UserRole[]]),
    branch_id: z.string().uuid().nullable().optional(),
  })
  .strict();

function dto(
  row: typeof uatLoginLinks.$inferSelect,
  companyNama: string,
  branchNama: string | null,
  base: string,
): UatLoginLinkDto {
  return {
    id: row.id,
    label: row.label,
    company_id: row.companyId,
    company_nama: companyNama,
    role: row.role,
    branch_id: row.branchId,
    branch_nama: branchNama,
    url: `${base}/uat-login?token=${row.token}`,
    created_at: row.createdAt.toISOString(),
    last_used_at: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
  };
}

export const uatLoginAdminRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const rows = await db
      .select({
        link: uatLoginLinks,
        companyNama: companies.nama,
        branchNama: branches.nama,
      })
      .from(uatLoginLinks)
      .innerJoin(companies, eq(uatLoginLinks.companyId, companies.id))
      .leftJoin(branches, eq(uatLoginLinks.branchId, branches.id))
      .where(isNull(uatLoginLinks.revokedAt))
      .orderBy(desc(uatLoginLinks.createdAt));
    const base = appBaseUrl(c);
    return c.json({
      aktif: uatLoginAktif(),
      links: rows.map((r) => dto(r.link, r.companyNama, r.branchNama, base)),
    });
  })
  .post("/", zValidator("json", BuatBody), async (c) => {
    if (!uatLoginAktif()) {
      throw new HTTPException(403, {
        message: "Pintu login UAT nonaktif di server ini (produksi). Set UAT_LOGIN=1 di box UAT.",
      });
    }
    const body = c.req.valid("json");
    const [company] = await db
      .select({ id: companies.id, nama: companies.nama })
      .from(companies)
      .where(eq(companies.id, body.company_id))
      .limit(1);
    if (!company) throw new HTTPException(404, { message: "Perusahaan tidak ditemukan" });

    const branchId = body.branch_id ?? null;
    if (!(await cabangSahUntuk(body.company_id, body.role, branchId))) {
      throw new HTTPException(400, {
        message: "Peran kasir/tim/kitchen/bar wajib memilih cabang milik perusahaan ini",
      });
    }
    const [row] = await db
      .insert(uatLoginLinks)
      .values({
        token: tokenUatBaru(),
        label: body.label,
        // Dari baris `companies` yang BARU diperiksa ada di atas (super admin
        // memilih perusahaan mana pun), bukan langsung dari badan permintaan.
        companyId: company.id,
        role: body.role,
        branchId: ["cashier", "tim", "kitchen", "bar"].includes(body.role) ? branchId : null,
        createdBy: c.get("auth").sub,
      })
      .returning();
    let branchNama: string | null = null;
    if (row.branchId) {
      const [b] = await db
        .select({ nama: branches.nama })
        .from(branches)
        .where(eq(branches.id, row.branchId))
        .limit(1);
      branchNama = b?.nama ?? null;
    }
    return c.json(dto(row, company.nama, branchNama, appBaseUrl(c)), 201);
  })
  .delete("/:id", async (c) => {
    const [row] = await db
      .update(uatLoginLinks)
      .set({ revokedAt: new Date() })
      .where(and(eq(uatLoginLinks.id, c.req.param("id")), isNull(uatLoginLinks.revokedAt)))
      .returning({ id: uatLoginLinks.id });
    if (!row) throw new HTTPException(404, { message: "Tautan tidak ditemukan" });
    return c.json({ ok: true });
  });
