import {
  BATAS_ULASAN_BURUK,
  MAKS_KOMENTAR_ULASAN,
  MASA_UBAH_ULASAN_HARI,
  type LaporanUlasanDto,
  type UlasanItemDto,
  type UlasanKelompok,
  type UlasanPublikDto,
  type UlasanRingkasDto,
} from "@kakarut/shared";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../../db/client";
import { branches, companies, saleItems, sales, ulasan } from "../../db/schema";
import { tanggalQuery } from "../../lib/tanggal-query";
import { iso, tanggalDi } from "../../lib/time";
import { zValidator } from "../../lib/validator";
import { resolveBranchId, type AppEnv } from "../../middleware/auth";
import { ipKlien, rateLimit } from "../../middleware/rateLimit";

/** Langit-langit daftar ulasan di laporan (ringkasan tetap atas seluruh periode). */
const BATAS_DAFTAR_ULASAN = 300;
const MASA_UBAH_MS = MASA_UBAH_ULASAN_HARI * 24 * 60 * 60 * 1000;

const tidakAda = () =>
  new HTTPException(404, { message: "Tautan ulasan tidak berlaku. Minta struk baru ke kasir." });

/**
 * Nota di balik token. 404 yang SAMA untuk semua sebab (token asing, fitur
 * mati, usaha nonaktif, nota dihapus/dibatalkan) — pemegang tautan tak perlu
 * tahu bedanya, dan tebakan token tak mendapat petunjuk apa pun.
 */
async function notaPublik(token: string | undefined) {
  if (!z.uuid().safeParse(token).success) throw tidakAda();
  const [n] = await db
    .select({
      id: sales.id,
      companyId: sales.companyId,
      nomor: sales.nomor,
      waktu: sales.waktu,
      usaha: companies.nama,
      cabang: branches.nama,
    })
    .from(sales)
    .innerJoin(companies, eq(companies.id, sales.companyId))
    .innerJoin(branches, eq(branches.id, sales.branchId))
    .where(
      and(
        eq(sales.ulasanKode, token!),
        isNull(sales.deletedAt),
        isNull(sales.dibatalkanAt),
        eq(companies.isActive, true),
        eq(companies.ulasanAktif, true),
      ),
    );
  if (!n) throw tidakAda();
  return n;
}

async function dtoPublik(n: Awaited<ReturnType<typeof notaPublik>>): Promise<UlasanPublikDto> {
  const items = await db
    .select({ nama: saleItems.menuNama, qty: saleItems.qty })
    .from(saleItems)
    .where(eq(saleItems.saleId, n.id))
    .orderBy(asc(saleItems.pesananMasukAt), asc(saleItems.id));
  const [u] = await db
    .select({ rating: ulasan.rating, komentar: ulasan.komentar })
    .from(ulasan)
    .where(eq(ulasan.saleId, n.id));
  const batas = new Date(n.waktu.getTime() + MASA_UBAH_MS);
  return {
    usaha: n.usaha,
    cabang: n.cabang,
    nomor: n.nomor,
    waktu: iso(n.waktu),
    items,
    ulasan: u ?? null,
    bisa_ubah: Date.now() <= batas.getTime(),
    batas: iso(batas),
  };
}

const UlasanBody = z
  .object({
    rating: z.number().int().min(1).max(5),
    komentar: z.string().trim().max(MAKS_KOMENTAR_ULASAN).nullish(),
  })
  .strict();

/**
 * PUBLIK (tanpa login) — dipasang sebelum gerbang auth, seperti `/pesan-meja`.
 * Token dibawa header `X-Ulasan` (dari hash URL halaman `/ulasan`), bukan path,
 * supaya tak tercatat di log akses.
 */
export const ulasanPublik = new Hono<AppEnv>()
  .use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  })
  .use("*", rateLimit({ key: (c) => "ulasan:" + ipKlien(c), windowMs: 60000, max: 30 }))
  .get("/", async (c) => {
    return c.json(await dtoPublik(await notaPublik(c.req.header("X-Ulasan"))));
  })
  .put("/", zValidator("json", UlasanBody), async (c) => {
    const n = await notaPublik(c.req.header("X-Ulasan"));
    if (Date.now() > n.waktu.getTime() + MASA_UBAH_MS) {
      throw new HTTPException(409, {
        message: `Ulasan hanya bisa ditulis/diubah ${MASA_UBAH_ULASAN_HARI} hari sejak nota.`,
      });
    }
    const body = c.req.valid("json");
    const komentar = body.komentar?.trim() || null;
    await db
      .insert(ulasan)
      .values({ companyId: n.companyId, saleId: n.id, rating: body.rating, komentar })
      .onConflictDoUpdate({
        target: ulasan.saleId,
        set: {
          rating: body.rating,
          komentar,
          updatedAt: new Date(),
          // Isi yang berubah = keluhan baru: tindak lanjut lama tak lagi menjawabnya.
          ditindaklanjutiAt: sql`CASE WHEN ${ulasan.rating} = ${body.rating}
            AND ${ulasan.komentar} IS NOT DISTINCT FROM ${komentar}::text
            THEN ${ulasan.ditindaklanjutiAt} END`,
          ditindaklanjutiOleh: sql`CASE WHEN ${ulasan.rating} = ${body.rating}
            AND ${ulasan.komentar} IS NOT DISTINCT FROM ${komentar}::text
            THEN ${ulasan.ditindaklanjutiOleh} END`,
          catatanTindakLanjut: sql`CASE WHEN ${ulasan.rating} = ${body.rating}
            AND ${ulasan.komentar} IS NOT DISTINCT FROM ${komentar}::text
            THEN ${ulasan.catatanTindakLanjut} END`,
        },
      });
    return c.json(await dtoPublik(n));
  });

async function hitungBurukTerbuka(companyId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(ulasan)
    .innerJoin(sales, eq(sales.id, ulasan.saleId))
    .where(
      and(
        eq(ulasan.companyId, companyId),
        sql`${ulasan.rating} <= ${BATAS_ULASAN_BURUK}`,
        isNull(ulasan.ditindaklanjutiAt),
        isNull(sales.deletedAt),
      ),
    );
  return r?.n ?? 0;
}

const TindakLanjutBody = z.object({ catatan: z.string().trim().min(1).max(MAKS_KOMENTAR_ULASAN) }).strict();

type Baris = Record<string, unknown>;
/** Kolom satu baris `UlasanItemDto` — dipakai daftar laporan & balasan tindak lanjut. */
const PILIH_ITEM = sql`
  SELECT u.id, u.sale_id, s.nomor, to_char(s.sale_date, 'YYYY-MM-DD') AS tanggal,
         b.nama AS cabang, k.nama AS kasir, u.rating, u.komentar, u.updated_at,
         u.ditindaklanjuti_at, t.nama AS ditindaklanjuti_oleh, u.catatan_tindak_lanjut
  FROM ulasan u
  JOIN sales s ON s.id = u.sale_id
  JOIN branches b ON b.id = s.branch_id
  LEFT JOIN users k ON k.id = s.cashier_user_id
  LEFT JOIN users t ON t.id = u.ditindaklanjuti_oleh
`;
const kelompok = (rows: Baris[]): UlasanKelompok[] =>
  rows.map((r) => ({
    kunci: String(r.kunci),
    nama: String(r.nama ?? ""),
    jumlah: Number(r.jumlah),
    rata: Number(r.rata),
  }));

/** STAF — di bawah `/laporan/*` (owner/admin/finance, digerbang di app.ts). */
export const ulasanLaporan = new Hono<AppEnv>()
  .get("/ringkas", async (c) => {
    const auth = c.get("auth");
    const dto: UlasanRingkasDto = { buruk_terbuka: await hitungBurukTerbuka(auth.company_id!) };
    return c.json(dto);
  })
  .get("/", async (c) => {
    const auth = c.get("auth");
    const semua = c.req.query("branch_id") === "all";
    const branchId = semua ? null : await resolveBranchId(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
    const sampai = tanggalQuery(c, "sampai") ?? today;
    const dari = tanggalQuery(c, "dari") ?? sampai;
    const condCabang = branchId ? sql`AND s.branch_id = ${branchId}` : sql``;
    const dasar = sql`
      FROM ulasan u
      JOIN sales s ON s.id = u.sale_id
      JOIN branches b ON b.id = s.branch_id
      LEFT JOIN users k ON k.id = s.cashier_user_id
      WHERE u.company_id = ${auth.company_id!}
        AND s.company_id = ${auth.company_id!}
        AND s.deleted_at IS NULL
        AND s.sale_date BETWEEN ${dari}::date AND ${sampai}::date
        ${condCabang}
    `;
    const [agg] = (
      await db.execute(sql`
        SELECT count(*)::int AS jumlah,
               avg(u.rating)::float8 AS rata,
               ARRAY[
                 count(*) FILTER (WHERE u.rating = 1)::int, count(*) FILTER (WHERE u.rating = 2)::int,
                 count(*) FILTER (WHERE u.rating = 3)::int, count(*) FILTER (WHERE u.rating = 4)::int,
                 count(*) FILTER (WHERE u.rating = 5)::int
               ]::int[] AS per_bintang
        ${dasar}
      `)
    ).rows as Baris[];
    const perHari = await db.execute(sql`
      SELECT to_char(s.sale_date, 'YYYY-MM-DD') AS kunci, to_char(s.sale_date, 'YYYY-MM-DD') AS nama,
             count(*)::int AS jumlah, avg(u.rating)::float8 AS rata
      ${dasar}
      GROUP BY s.sale_date ORDER BY s.sale_date
    `);
    const perCabang = await db.execute(sql`
      SELECT s.branch_id AS kunci, min(b.nama) AS nama,
             count(*)::int AS jumlah, avg(u.rating)::float8 AS rata
      ${dasar}
      GROUP BY s.branch_id ORDER BY rata, nama, s.branch_id
    `);
    const perKasir = await db.execute(sql`
      SELECT s.cashier_user_id AS kunci, min(k.nama) AS nama,
             count(*)::int AS jumlah, avg(u.rating)::float8 AS rata
      ${dasar}
      GROUP BY s.cashier_user_id ORDER BY rata, nama, s.cashier_user_id
    `);
    const daftar = await db.execute(sql`
      ${PILIH_ITEM}
      WHERE u.company_id = ${auth.company_id!}
        AND s.company_id = ${auth.company_id!}
        AND s.deleted_at IS NULL
        AND s.sale_date BETWEEN ${dari}::date AND ${sampai}::date
        ${condCabang}
      ORDER BY (u.rating <= ${BATAS_ULASAN_BURUK} AND u.ditindaklanjuti_at IS NULL) DESC, u.updated_at DESC, u.id DESC
      LIMIT ${BATAS_DAFTAR_ULASAN + 1}
    `);
    const rows = daftar.rows as Baris[];
    const dto: LaporanUlasanDto = {
      dari,
      sampai,
      ringkas: {
        jumlah: Number(agg?.jumlah ?? 0),
        rata: agg?.rata == null ? null : Number(agg.rata),
        per_bintang: ((agg?.per_bintang as number[] | undefined) ?? [0, 0, 0, 0, 0]).map(Number),
      },
      per_hari: kelompok(perHari.rows as Baris[]),
      per_cabang: kelompok(perCabang.rows as Baris[]),
      per_kasir: kelompok(perKasir.rows as Baris[]),
      items: rows.slice(0, BATAS_DAFTAR_ULASAN).map(itemDto),
      terpotong: rows.length > BATAS_DAFTAR_ULASAN,
      buruk_terbuka: await hitungBurukTerbuka(auth.company_id!),
    };
    return c.json(dto);
  })
  .patch("/:id/tindak-lanjut", zValidator("json", TindakLanjutBody), async (c) => {
    const auth = c.get("auth");
    const id = c.req.param("id");
    if (!z.uuid().safeParse(id).success) throw new HTTPException(404, { message: "Ulasan tidak ditemukan" });
    const [u] = await db
      .update(ulasan)
      .set({
        ditindaklanjutiAt: new Date(),
        ditindaklanjutiOleh: auth.sub,
        catatanTindakLanjut: c.req.valid("json").catatan,
      })
      .where(and(eq(ulasan.id, id), eq(ulasan.companyId, auth.company_id!)))
      .returning({ id: ulasan.id });
    if (!u) throw new HTTPException(404, { message: "Ulasan tidak ditemukan" });
    const daftar = await db.execute(sql`
      ${PILIH_ITEM}
      WHERE u.id = ${u.id}
    `);
    const dto: UlasanItemDto = itemDto((daftar.rows as Baris[])[0]!);
    return c.json(dto);
  });

function itemDto(r: Baris): UlasanItemDto {
  const waktu = (v: unknown) => (v == null ? null : iso(v as Date | string));
  return {
    id: String(r.id),
    sale_id: String(r.sale_id),
    nomor: String(r.nomor),
    tanggal: String(r.tanggal),
    cabang: String(r.cabang ?? ""),
    kasir: r.kasir == null ? null : String(r.kasir),
    rating: Number(r.rating),
    komentar: r.komentar == null ? null : String(r.komentar),
    diubah_at: waktu(r.updated_at)!,
    ditindaklanjuti_at: waktu(r.ditindaklanjuti_at),
    ditindaklanjuti_oleh: r.ditindaklanjuti_oleh == null ? null : String(r.ditindaklanjuti_oleh),
    catatan_tindak_lanjut: r.catatan_tindak_lanjut == null ? null : String(r.catatan_tindak_lanjut),
  };
}
