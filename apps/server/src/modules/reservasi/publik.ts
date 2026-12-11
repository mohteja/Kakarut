/**
 * Formulir reservasi PUBLIK (tanpa login) — `/api/reservasi-publik`.
 *
 * Cabang diturunkan dari token reservasi cabang di header `X-Reservasi`
 * (bukan parameter pengguna). Permintaan masuk berstatus MENUNGGU; staf
 * menghubungi tamu, menerima DP, lalu mengonfirmasi di `/api/reservasi`.
 */
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { HasilReservasiPublik, InfoReservasiPublik } from "@kakarut/shared";
import { db } from "../../db/client";
import { branches, companies, reservasi } from "../../db/schema";
import { zValidator } from "../../lib/validator";
import { zStempelRencana } from "../../lib/waktu-kejadian";
import type { AppEnv } from "../../middleware/auth";
import { ipKlien, rateLimit } from "../../middleware/rateLimit";
import { normalizeWa } from "../customer/service";
import { kunciAntrean } from "../../lib/kunci";
import { nomorReservasi } from "./service";

/** Reservasi online paling jauh 60 hari ke depan. */
const HARI_DEPAN_ONLINE = 60;

function waSah(wa: string) {
  const n = normalizeWa(wa);
  if (!n) throw new HTTPException(400, { message: "Nomor WhatsApp tidak valid" });
  return n;
}

/** Cabang tujuan tautan publik — 404 yang sama untuk token salah & nonaktif. */
async function cabangPublik(token: string | undefined) {
  if (!token || !z.uuid().safeParse(token).success) throw new HTTPException(404, { message: "Tautan reservasi tidak aktif" });
  const [b] = await db
    .select({
      id: branches.id,
      companyId: branches.companyId,
      nama: branches.nama,
      alamat: branches.alamat,
      jamBuka: branches.jamBuka,
      jamTutup: branches.jamTutup,
      usaha: companies.nama,
      zona: companies.timezone,
    })
    .from(branches)
    .innerJoin(companies, eq(companies.id, branches.companyId))
    .where(and(eq(branches.reservasiToken, token), eq(branches.isActive, true)));
  if (!b) throw new HTTPException(404, { message: "Tautan reservasi tidak aktif" });
  return b;
}

/** Batas antrean per nomor WA — form publik tak boleh jadi pembanjir daftar staf. */
const MAKS_MENUNGGU_PER_WA = 3;
/**
 * Langit-langit permintaan online yang menunggu per cabang. Batas per IP bisa
 * dilewati dengan banyak IP; tanpa batas ini daftar staf bisa dibanjiri nama &
 * nomor WA orang lain. Jauh di atas pemakaian wajar satu cabang.
 */
const MAKS_MENUNGGU_ONLINE_CABANG = 100;

export const reservasiPublik = new Hono<AppEnv>()
  .use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  })
  .get("/", async (c) => {
    const b = await cabangPublik(c.req.header("X-Reservasi"));
    return c.json({
      usaha: b.usaha,
      cabang: b.nama,
      alamat: b.alamat,
      jam_buka: b.jamBuka,
      jam_tutup: b.jamTutup,
      zona: b.zona,
    } satisfies InfoReservasiPublik);
  })
  .post(
    "/",
    rateLimit({ key: (c) => "reservasi-publik:" + ipKlien(c), windowMs: 3_600_000, max: 10 }),
    zValidator(
      "json",
      z
        .object({
          client_ref: z.uuid(),
          nama: z.string().trim().min(1).max(80),
          wa: z.string().trim().min(1).max(30),
          jumlah_orang: z.number().int().min(1).max(100),
          waktu: zStempelRencana(HARI_DEPAN_ONLINE),
          catatan: z.string().trim().max(300).nullish(),
        })
        .strict(),
    ),
    async (c) => {
      const b = await cabangPublik(c.req.header("X-Reservasi"));
      const body = c.req.valid("json");
      const wa = waSah(body.wa);
      const waktu = new Date(body.waktu);
      if (waktu.getTime() < Date.now() + 30 * 60_000) {
        throw new HTTPException(400, { message: "Pilih waktu paling cepat 30 menit dari sekarang" });
      }
      const nomor = nomorReservasi(body.client_ref);
      await db.transaction(async (tx) => {
        // Hitungan "menunggu per WA" dan sisipan sesudahnya satu langkah.
        // Kunci nasihat per NOMOR, bukan `branches FOR UPDATE`: baris cabang
        // itu dikunci tiap transaksi POS, dan formulir publik tak boleh
        // membuat kasir antre di belakangnya.
        await kunciAntrean(tx, "reservasi-publik", b.companyId, b.id, wa);
        const [ada] = await tx
          .select({ id: reservasi.id, branchId: reservasi.branchId })
          .from(reservasi)
          .where(and(eq(reservasi.companyId, b.companyId), eq(reservasi.clientRef, body.client_ref)));
        if (ada) {
          if (ada.branchId !== b.id) throw new HTTPException(409, { message: "Referensi sudah dipakai" });
          return;
        }
        const [n] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(reservasi)
          .where(and(eq(reservasi.branchId, b.id), eq(reservasi.wa, wa), eq(reservasi.status, "menunggu")));
        const [nCabang] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(reservasi)
          .where(and(eq(reservasi.branchId, b.id), eq(reservasi.status, "menunggu"), eq(reservasi.sumber, "online")));
        if ((nCabang?.n ?? 0) >= MAKS_MENUNGGU_ONLINE_CABANG) {
          throw new HTTPException(429, {
            message: "Permintaan reservasi online cabang ini sedang penuh. Silakan hubungi cabang langsung.",
          });
        }
        if ((n?.n ?? 0) >= MAKS_MENUNGGU_PER_WA) {
          throw new HTTPException(429, { message: "Nomor ini sudah punya beberapa permintaan yang menunggu. Tunggu dihubungi staf." });
        }
        await tx.insert(reservasi).values({
          companyId: b.companyId,
          branchId: b.id,
          nomor,
          nama: body.nama,
          wa,
          jumlahOrang: body.jumlah_orang,
          waktu,
          catatan: body.catatan || null,
          status: "menunggu",
          sumber: "online",
          clientRef: body.client_ref,
        });
      });
      return c.json({ nomor, status: "menunggu" } satisfies HasilReservasiPublik, 201);
    },
  );
