import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../../db/client";
import { akunQris, cabangQris, companies } from "../../db/schema";
import {
  requireRole,
  resolveBranchId,
  type AppEnv,
} from "../../middleware/auth";
import { zValidator } from "../../lib/validator";
import { randomUUID } from "node:crypto";
import { segel, statusGateway } from "./midtrans";
import { setelanCabang } from "./service";

const body = z
  .object({
    aktif: z.boolean(),
    merchant_id: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{2,80}$/)
      .optional(),
    server_key: z
      .string()
      .trim()
      .regex(
        /^SB-Mid-server-[A-Za-z0-9_-]{8,160}$/,
        "Gunakan Server Key sandbox Midtrans.",
      )
      .optional(),
  })
  .strict()
  .refine((v) => !!v.merchant_id === !!v.server_key, {
    message: "Isi Merchant ID dan Server Key bersamaan.",
  });

export const pengaturanQris = new Hono<AppEnv>()
  .get("/", requireRole("owner"), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!,
      branch = await resolveBranchId(c);
    const [akun] = await db
      .select({ merchant: akunQris.merchant })
      .from(akunQris)
      .where(eq(akunQris.companyId, companyId))
      .orderBy(desc(akunQris.dibuat), desc(akunQris.id))
      .limit(1);
    const [cfg] = await setelanCabang(db, companyId, branch);
    return c.json({
      aktif: cfg?.aktif ?? false,
      merchant_id: akun?.merchant ?? null,
    });
  })
  .put("/", requireRole("owner"), zValidator("json", body), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!,
      branch = await resolveBranchId(c),
      v = c.req.valid("json");
    if (v.server_key) {
      // Status id acak = 404 setelah Blackbox Midtrans mengautentikasi Server Key.
      const cek = await statusGateway(v.server_key, randomUUID()).catch(
        () => null,
      );
      if (cek?.status_code === "401" || cek?.status_code === "403")
        throw new HTTPException(400, {
          message: "Server Key sandbox ditolak Midtrans.",
        });
      if (cek?.status_code !== "404")
        throw new HTTPException(503, {
          message:
            "Midtrans sandbox belum dapat memverifikasi kunci. Coba lagi.",
        });
    }
    return db.transaction(async (tx) => {
      await tx
        .select({ id: companies.id })
        .from(companies)
        .where(eq(companies.id, companyId))
        .for("update");
      const [lama] = await tx
        .select({ id: akunQris.id })
        .from(akunQris)
        .where(eq(akunQris.companyId, companyId))
        .orderBy(desc(akunQris.dibuat), desc(akunQris.id))
        .limit(1);
      let akun = lama;
      if (v.server_key && v.merchant_id) {
        [akun] = await tx
          .insert(akunQris)
          .values({
            companyId: auth.company_id!,
            merchant: v.merchant_id,
            kunci: segel(companyId, v.server_key),
          })
          .returning({ id: akunQris.id });
        await tx
          .update(cabangQris)
          .set({ akunId: akun.id })
          .where(eq(cabangQris.companyId, companyId));
      }
      if (!akun && v.aktif)
        throw new HTTPException(400, {
          message: "Hubungkan akun Midtrans sandbox terlebih dahulu.",
        });
      if (akun)
        await tx
          .insert(cabangQris)
          .values({
            companyId: auth.company_id!,
            branchId: branch,
            akunId: akun.id,
            aktif: v.aktif,
          })
          .onConflictDoUpdate({
            target: cabangQris.branchId,
            set: { akunId: akun.id, aktif: v.aktif },
            setWhere: and(
              eq(cabangQris.companyId, companyId),
              eq(cabangQris.branchId, branch),
            ),
          });
      return c.json({ ok: true });
    });
  });
