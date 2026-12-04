import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../../db/client";
import {
  buktiQrStatis as bukti,
  pembayaranMeja as bayar,
  perubahanQrStatis as versi,
  pesananMejaQr as order,
  meja,
} from "../../db/schema";
import { tanpaBentrok } from "../../lib/pg-galat";
import { zValidator } from "../../lib/validator";
import {
  requireRole,
  resolveBranchId,
  type AppEnv,
} from "../../middleware/auth";
import { kunciCabangBill } from "../open-bill/routes";
import { bukukanQris } from "../qris/service";
import {
  bersihkanBukti,
  buka,
  sama,
  sembunyikan,
  sidik,
  tanda,
} from "./keamanan";
import { konteksQr } from "./pengaturan";

type Meja = { companyId: string; branch: string; id: string };
const hilang = () =>
  new HTTPException(404, { message: "Tagihan QRIS statis tidak ditemukan." });
function dariTamu(m: Meja, ref: string) {
  return and(
    eq(bayar.companyId, m.companyId),
    eq(bayar.branchId, m.branch),
    eq(order.mejaId, m.id),
    eq(order.ref, ref),
    isNotNull(bayar.versiStatisId),
  );
}
export async function gambarUntukTamu(m: Meja, ref: string) {
  const [r] = await db
    .select({
      id: versi.id,
      isi: versi.isi,
      merchant: versi.merchant,
      status: versi.status,
      tagihan: bayar.status,
      berakhir: bayar.berakhir,
      catatan: bukti.catatan,
    })
    .from(bayar)
    .innerJoin(order, eq(order.id, bayar.id))
    .innerJoin(
      versi,
      and(
        eq(versi.id, bayar.versiStatisId),
        eq(versi.companyId, m.companyId),
        eq(versi.branchId, m.branch),
      ),
    )
    .leftJoin(bukti, eq(bukti.id, bayar.id))
    .where(dariTamu(m, ref));
  if (!r) throw hilang();
  const boleh =
    r.tagihan === "pending" &&
    r.status === "aktif" &&
    r.berakhir.getTime() > Date.now();
  return {
    merchant: r.merchant,
    payload:
      boleh && r.isi
        ? buka(konteksQr(m.companyId, m.branch, r.id), r.isi)
        : null,
    catatan: r.catatan,
  };
}

function konteksBukti(company: string, branch: string, id: string) {
  return ["bukti", company, branch, id].join("/");
}
export async function unggahBukti(m: Meja, ref: string, png: string) {
  return db.transaction(async (tx) => {
    const [t] = await tx
      .select({ id: bayar.id, status: bayar.status, berakhir: bayar.berakhir })
      .from(bayar)
      .innerJoin(order, eq(order.id, bayar.id))
      .where(dariTamu(m, ref))
      .for("update", { of: bayar });
    if (!t) throw hilang();
    if (t.status === "verifikasi") return { ok: true };
    if (t.status !== "pending" || t.berakhir.getTime() <= Date.now())
      throw new HTTPException(409, {
        message:
          "Pengiriman bukti sudah ditutup. Jika sudah membayar, hubungi kasir.",
      });
    const bersih = bersihkanBukti(png),
      hash = sidik(Buffer.from(bersih, "base64"));
    const data = {
      isi: sembunyikan(konteksBukti(m.companyId, m.branch, t.id), bersih),
      sidik: hash,
      diunggah: new Date(),
      catatan: null,
    };
    await tx
      .insert(bukti)
      .values({ companyId: m.companyId, id: t.id, ...data })
      .onConflictDoUpdate({
        target: bukti.id,
        set: data,
        setWhere: and(
          eq(bukti.companyId, m.companyId),
          sql`${bukti.referensi} is null`,
        ),
      });
    await tx
      .update(bayar)
      .set({ status: "verifikasi" })
      .where(and(eq(bayar.companyId, m.companyId), eq(bayar.id, t.id)));
    return { ok: true };
  });
}

function tokenLihat(
  t: { id: string; companyId: string; branchId: string },
  hash: string,
  unggah: Date,
  kasir: string,
  waktu: string,
) {
  return tanda(
    "pemeriksaan",
    t.companyId,
    t.branchId,
    t.id,
    hash,
    unggah.toISOString(),
    kasir,
    waktu,
  );
}
const tinjauBody = z.object({ id: z.uuid() }).strict();
const putusBody = z
  .object({
    id: z.uuid(),
    aksi: z.enum(["terima", "ulang"]),
    tiket: z.string().regex(/^\d{13}\.[a-f0-9]{64}$/),
    referensi: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{6,64}$/)
      .transform((s) => s.replaceAll("-", ""))
      .pipe(z.string().min(6))
      .optional(),
    alasan: z.string().trim().min(3).max(150).optional(),
  })
  .strict();
export const tinjauStatis = new Hono<AppEnv>()
  .use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "private, no-store");
    c.header("X-Content-Type-Options", "nosniff");
  })
  .post(
    "/lihat",
    requireRole("cashier"),
    zValidator("json", tinjauBody),
    async (c) => {
      const auth = c.get("auth"),
        companyId = auth.company_id!,
        branch = await resolveBranchId(c),
        { id } = c.req.valid("json");
      const [r] = await db
        .select({
          id: bayar.id,
          companyId: bayar.companyId,
          branchId: bayar.branchId,
          merchant: versi.merchant,
          nominal: bayar.nominal,
          isi: bukti.isi,
          sidik: bukti.sidik,
          diunggah: bukti.diunggah,
        })
        .from(bayar)
        .innerJoin(
          bukti,
          and(eq(bukti.id, bayar.id), eq(bukti.companyId, companyId)),
        )
        .innerJoin(versi, eq(versi.id, bayar.versiStatisId))
        .where(
          and(
            eq(bayar.id, id),
            eq(bayar.companyId, companyId),
            eq(bayar.branchId, branch),
            eq(bayar.status, "verifikasi"),
          ),
        );
      if (!r?.isi) throw hilang();
      const waktu = String(Date.now());
      return c.json({
        png: buka(konteksBukti(companyId, branch, id), r.isi),
        merchant: r.merchant,
        nominal: r.nominal,
        tiket:
          waktu + "." + tokenLihat(r, r.sidik, r.diunggah, auth.sub, waktu),
      });
    },
  )
  .post(
    "/putus",
    requireRole("cashier"),
    zValidator("json", putusBody),
    async (c) => {
      const auth = c.get("auth"),
        companyId = auth.company_id!,
        branch = await resolveBranchId(c),
        v = c.req.valid("json");
      return tanpaBentrok(
        "Referensi atau bukti ini sudah dipakai untuk pembayaran lain.",
        () =>
          db.transaction(async (tx) => {
            await kunciCabangBill(tx, companyId, branch);
            const [t] = await tx
              .select()
              .from(bayar)
              .where(
                and(
                  eq(bayar.id, v.id),
                  eq(bayar.branchId, branch),
                  eq(bayar.companyId, companyId),
                  isNotNull(bayar.versiStatisId),
                ),
              )
              .for("update");
            if (!t) throw hilang();
            const [b] = await tx
              .select()
              .from(bukti)
              .where(and(eq(bukti.id, t.id), eq(bukti.companyId, companyId)));
            if (
              t.status === "lunas" &&
              v.aksi === "terima" &&
              b?.referensi === v.referensi &&
              b.kasirId === auth.sub
            )
              return c.json({ ok: true });
            if (t.status !== "verifikasi" || !b?.isi)
              throw new HTTPException(409, {
                message: "Bukti sudah ditangani.",
              });
            const [waktu, checksum] = v.tiket.split(".");
            if (
              Date.now() - Number(waktu) > 600_000 ||
              Number(waktu) > Date.now() ||
              !sama(
                checksum,
                tokenLihat(t, b.sidik, b.diunggah, auth.sub, waktu),
              )
            )
              throw new HTTPException(403, {
                message: "Buka kembali bukti pembayaran sebelum memutuskan.",
              });
            const kini = new Date();
            if (v.aksi === "ulang") {
              if (!v.alasan)
                throw new HTTPException(400, {
                  message: "Tuliskan alasan untuk pelanggan.",
                });
              await tx
                .update(bukti)
                .set({
                  isi: null,
                  catatan: v.alasan,
                  kasirId: auth.sub,
                  diputus: kini,
                })
                .where(and(eq(bukti.companyId, companyId), eq(bukti.id, t.id)));
              await tx
                .update(bayar)
                .set({
                  status: "pending",
                  berakhir: new Date(Date.now() + 30 * 60_000),
                })
                .where(and(eq(bayar.companyId, companyId), eq(bayar.id, t.id)));
            } else {
              if (!v.referensi)
                throw new HTTPException(400, {
                  message:
                    "Isi nomor referensi transaksi dari aplikasi merchant.",
                });
              await tx
                .update(bukti)
                .set({
                  isi: null,
                  referensi: v.referensi,
                  kasirId: auth.sub,
                  diputus: kini,
                })
                .where(and(eq(bukti.companyId, companyId), eq(bukti.id, t.id)));
              const saleId = await bukukanQris(
                tx,
                auth.company_id!,
                t,
                v.referensi,
                kini,
                auth.sub,
              );
              await tx
                .update(bayar)
                .set({
                  status: "lunas",
                  saleId,
                  transaksi: v.referensi,
                  diterimaPada: kini,
                })
                .where(and(eq(bayar.companyId, companyId), eq(bayar.id, t.id)));
              const [diterima] = await tx
                .update(order)
                .set({ status: "diterima" })
                .where(
                  and(
                    eq(order.id, t.id),
                    inArray(
                      order.mejaId,
                      tx
                        .select({ id: meja.id })
                        .from(meja)
                        .where(
                          and(
                            eq(meja.companyId, companyId),
                            eq(meja.branchId, branch),
                          ),
                        ),
                    ),
                  ),
                )
                .returning({ id: order.id });
              if (!diterima) throw hilang();
            }
            return c.json({ ok: true });
          }),
        "bukti_statis_ref",
        "bukti_statis_terpakai",
      );
    },
  );
