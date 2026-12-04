import { lolosHtml } from "@kakarut/shared";
import { randomInt, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db, type Db, type Tx } from "../../db/client";
import {
  branches,
  memberships,
  perubahanQrStatis,
  users,
} from "../../db/schema";
import { tolakTamu } from "../../lib/tamu";
import { zValidator } from "../../lib/validator";
import {
  requireRole,
  resolveBranchId,
  verifikasiPassword,
  type AppEnv,
} from "../../middleware/auth";
import { rateLimit } from "../../middleware/rateLimit";
import { kirimEmail } from "../mail/service";
import { kunciCabangBill } from "../open-bill/routes";
import { merchantStatis, sama, sembunyikan, sidik, tanda } from "./keamanan";

export const konteksQr = (company: string, branch: string, id: string) =>
  ["qr", company, branch, id].join("/");
export async function qrAktif(
  exec: Db | Tx,
  companyId: string,
  branchId: string,
) {
  const [row] = await exec
    .select({
      id: perubahanQrStatis.id,
      merchant: perubahanQrStatis.merchant,
      sidik: perubahanQrStatis.sidik,
    })
    .from(perubahanQrStatis)
    .where(
      and(
        eq(perubahanQrStatis.companyId, companyId),
        eq(perubahanQrStatis.branchId, branchId),
        eq(perubahanQrStatis.status, "aktif"),
      ),
    );
  return row;
}
const usulBody = z
  .object({
    aksi: z.enum(["pasang", "nonaktif"]),
    payload: z.string().max(2048).optional(),
    password: z.string().min(1).max(200),
  })
  .strict();
const kodeBody = z
  .object({ id: z.uuid(), kode: z.string().regex(/^\d{8}$/) })
  .strict();
const wajibPilihCabang = zValidator("query", z.object({branch_id:z.uuid("Pilih cabang sebelum mengubah QRIS.")}));
const batasOwnerQr = rateLimit({
  key: (c) => "qr-statis-owner:" + c.get("auth").sub,
  windowMs: 600_000,
  max: 20,
});
function ikat(
  r: {
    id: string;
    companyId: string;
    branchId: string;
    ownerId: string;
    email: string;
    aksi: string;
    sidik: string;
  },
  kode: string,
) {
  return tanda(
    "otorisasi",
    r.id,
    r.companyId,
    r.branchId,
    r.ownerId,
    r.email,
    r.aksi,
    r.sidik,
    kode,
  );
}
export const pengaturanStatis = new Hono<AppEnv>()
  .use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "private, no-store");
  })
  .get("/", requireRole("owner"), async (c) => {
    const auth = c.get("auth"),
      branchId = await resolveBranchId(c);
    const aktif = await qrAktif(db, auth.company_id!, branchId);
    const riwayat = await db
      .select({
        id: perubahanQrStatis.id,
        aksi: perubahanQrStatis.aksi,
        status: perubahanQrStatis.status,
        merchant: perubahanQrStatis.merchant,
        sidik: perubahanQrStatis.sidik,
        owner: users.nama,
        waktu: perubahanQrStatis.dibuat,
      })
      .from(perubahanQrStatis)
      .innerJoin(users, eq(users.id, perubahanQrStatis.ownerId))
      .where(
        and(
          eq(perubahanQrStatis.companyId, auth.company_id!),
          eq(perubahanQrStatis.branchId, branchId),
        ),
      )
      .orderBy(desc(perubahanQrStatis.dibuat), desc(perubahanQrStatis.id))
      .limit(10);
    return c.json({
      merchant: aktif?.merchant ?? null,
      riwayat: riwayat.map((r) => ({ ...r, sidik: r.sidik.slice(0, 12) })),
    });
  })
  .post(
    "/usul",
    requireRole("owner"),
    tolakTamu,
    wajibPilihCabang,
    batasOwnerQr,
    zValidator("json", usulBody),
    async (c) => {
      const auth = c.get("auth"),
        companyId = auth.company_id!,
        branchId = await resolveBranchId(c),
        v = c.req.valid("json");
      try {
        await verifikasiPassword(auth.sub, v.password);
      } catch (e) {
        if (e instanceof HTTPException && e.status === 401)
          throw new HTTPException(403, {
            message: "Password owner tidak cocok.",
          });
        throw e;
      }
      const [owner] = await db
        .select({ email: users.email, terverifikasi: users.emailVerifiedAt })
        .from(users)
        .innerJoin(memberships, eq(memberships.userId, users.id))
        .where(
          and(
            eq(users.id, auth.sub),
            isNull(memberships.archivedAt),
            isNull(users.deletedAt),
            eq(users.isActive, true),
            eq(memberships.role, "owner"),
            eq(memberships.companyId, companyId),
          ),
        );
      if (!owner?.terverifikasi)
        throw new HTTPException(403, {
          message: "Verifikasi email akun owner terlebih dahulu.",
        });
      const [cabang] = await db
        .select({ nama: branches.nama })
        .from(branches)
        .where(
          and(eq(branches.id, branchId), eq(branches.companyId, companyId)),
        );
      const kode = randomInt(100_000_000).toString().padStart(8, "0"),
        id = randomUUID();
      const target = await db.transaction(async (tx) => {
        await kunciCabangBill(tx, companyId, branchId);
        const [recent] = await tx
          .select({ id: perubahanQrStatis.id })
          .from(perubahanQrStatis)
          .where(
            and(
              eq(perubahanQrStatis.companyId, companyId),
              eq(perubahanQrStatis.branchId, branchId),
              gt(perubahanQrStatis.dibuat, new Date(Date.now() - 60_000)),
            ),
          )
          .limit(1);
        if (recent)
          throw new HTTPException(429, {
            message: "Tunggu satu menit sebelum meminta kode baru.",
          });
        const aktif = await qrAktif(tx, companyId, branchId);
        if (v.aksi === "nonaktif" && !aktif)
          throw new HTTPException(409, {
            message: "QRIS cabang sudah nonaktif.",
          });
        const merchant =
          v.aksi === "pasang"
            ? merchantStatis(v.payload ?? "")
            : aktif!.merchant;
        const fingerprint =
          v.aksi === "pasang" ? sidik(v.payload!) : aktif!.sidik;
        if (v.aksi === "pasang" && fingerprint === aktif?.sidik)
          throw new HTTPException(409, { message: "QRIS ini sudah aktif." });
        const usul = {
          id,
          companyId: auth.company_id!,
          branchId,
          ownerId: auth.sub,
          email: owner.email,
          aksi: v.aksi,
          merchant,
          sidik: fingerprint,
        };
        await tx
          .update(perubahanQrStatis)
          .set({ status: "batal", isi: null, otp: null })
          .where(
            and(
              eq(perubahanQrStatis.companyId, companyId),
              eq(perubahanQrStatis.branchId, branchId),
              eq(perubahanQrStatis.status, "usulan"),
            ),
          );
        await tx.insert(perubahanQrStatis).values({
          ...usul,
          companyId: auth.company_id!,
          status: "usulan",
          otp: ikat(usul, kode),
          isi:
            v.aksi === "pasang"
              ? sembunyikan(konteksQr(companyId, branchId, id), v.payload!)
              : null,
        });
        return { merchant, fingerprint };
      });
      const pesan = [
        v.aksi === "pasang" ? "Pasang QRIS statis" : "Nonaktifkan QRIS statis",
        cabang.nama,
        target.merchant,
        "Sidik " + target.fingerprint.slice(0, 12),
        "Kode " +
          kode +
          " berlaku 10 menit. Gunakan hanya jika Anda mengajukan perubahan ini.",
      ].join("\n");
      try {
        await kirimEmail(
          {
            to: owner.email,
            subject: "Otorisasi perubahan QRIS cabang",
            text: pesan,
            html: "<pre>" + lolosHtml(pesan) + "</pre>",
          },
          "otorisasi-qris-statis",
        );
      } catch {
        await db
          .update(perubahanQrStatis)
          .set({ status: "batal", otp: null, isi: null })
          .where(
            and(
              eq(perubahanQrStatis.companyId, companyId),
              eq(perubahanQrStatis.id, id),
              eq(perubahanQrStatis.status, "usulan"),
            ),
          );
        throw new HTTPException(503, {
          message:
            "Kode gagal dikirim ke email owner. Periksa layanan email dan coba lagi.",
        });
      }
      return c.json({
        id,
        merchant: target.merchant,
        sidik: target.fingerprint.slice(0, 12),
      });
    },
  )
  .post(
    "/sahkan",
    requireRole("owner"),
    tolakTamu,
    wajibPilihCabang,
    batasOwnerQr,
    zValidator("json", kodeBody),
    async (c) => {
      const auth = c.get("auth"),
        companyId = auth.company_id!,
        branchId = await resolveBranchId(c),
        v = c.req.valid("json");
      const ok = await db.transaction(async (tx) => {
        await kunciCabangBill(tx, companyId, branchId);
        const [r] = await tx
          .select()
          .from(perubahanQrStatis)
          .where(
            and(
              eq(perubahanQrStatis.id, v.id),
              eq(perubahanQrStatis.ownerId, auth.sub),
              eq(perubahanQrStatis.companyId, companyId),
              eq(perubahanQrStatis.branchId, branchId),
              eq(perubahanQrStatis.status, "usulan"),
            ),
          )
          .for("update");
        if (!r?.otp || r.email !== auth.email) return false;
        const valid =
          Date.now() - r.dibuat.getTime() < 600_000 &&
          r.percobaan < 5 &&
          sama(r.otp, ikat(r, v.kode));
        if (!valid) {
          const habis =
            r.percobaan >= 4 || Date.now() - r.dibuat.getTime() >= 600_000;
          await tx
            .update(perubahanQrStatis)
            .set({
              percobaan: r.percobaan + 1,
              ...(habis && { status: "batal", otp: null, isi: null }),
            })
            .where(
              and(
                eq(perubahanQrStatis.companyId, companyId),
                eq(perubahanQrStatis.id, r.id),
              ),
            );
          return false;
        }
        await tx
          .update(perubahanQrStatis)
          .set({ status: "diganti", isi: null })
          .where(
            and(
              eq(perubahanQrStatis.companyId, companyId),
              eq(perubahanQrStatis.branchId, branchId),
              eq(perubahanQrStatis.status, "aktif"),
            ),
          );
        await tx
          .update(perubahanQrStatis)
          .set({
            status: r.aksi === "pasang" ? "aktif" : "nonaktif",
            otp: null,
            diputus: new Date(),
          })
          .where(
            and(
              eq(perubahanQrStatis.companyId, companyId),
              eq(perubahanQrStatis.id, r.id),
            ),
          );
        return true;
      });
      if (!ok)
        throw new HTTPException(403, {
          message: "Kode tidak cocok, sudah dipakai, atau kedaluwarsa.",
        });
      return c.json({ ok: true });
    },
  );
