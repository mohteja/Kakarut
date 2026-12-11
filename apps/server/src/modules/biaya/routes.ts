/**
 * BIAYA OPERASIONAL — catatan biaya, daftar biaya rutin, dan pemilahan kas
 * keluar laci. Owner, admin, dan finance. Laporannya: `/laporan/laba-rugi`
 * (`laba-rugi.ts`).
 */
import {
  KATEGORI_BIAYA,
  MAKS_JUMLAH_BULAN_BIAYA,
  porsiBiayaBulan,
  type BiayaRow,
  type BiayaRutinRow,
  type DaftarBiayaDto,
  type KasLaciBiayaRow,
} from "@kakarut/shared";
import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../../db/client";
import { biaya, biayaRutin, branches, companies, kasShift, shifts, users } from "../../db/schema";
import { BATAS_UANG } from "../../lib/batas-angka";
import { tanggalDi } from "../../lib/time";
import { bulanQuery, bulanSah } from "../../lib/tanggal-query";
import { zTanggalKejadian } from "../../lib/waktu-kejadian";
import { kunciAntrean } from "../../lib/kunci";
import { zValidator } from "../../lib/validator";
import { cabangDariQuery, pastikanCabang, requireRole, type AppEnv } from "../../middleware/auth";
import { biayaMenanggung, rentangBulan } from "./laba-rugi";

/** Kas laci per bulan yang ditampilkan untuk dipilah. */
const BATAS_KAS_LACI = 300;

export const zBulan = z.string().refine(bulanSah, "Format bulan harus YYYY-MM");

/** `?bulan=YYYY-MM`, bawaan bulan berjalan di zona perusahaan. */
export async function bulanLaporan(c: Context<AppEnv>): Promise<{ bulan: string; tz: string }> {
  const [comp] = await db
    .select({ tz: companies.timezone })
    .from(companies)
    .where(eq(companies.id, c.get("auth").company_id!));
  const tz = comp?.tz ?? "Asia/Jakarta";
  return { bulan: bulanQuery(c, "bulan") ?? tanggalDi(tz).slice(0, 7), tz };
}

const zCabang = z.uuid().nullable();

const IsiBiaya = z
  .object({
    client_ref: z.uuid(),
    branch_id: zCabang,
    kategori: z.enum(KATEGORI_BIAYA),
    nama: z.string().trim().min(1).max(120),
    nominal: z.number().positive().max(BATAS_UANG).multipleOf(0.01),
    bulan: zBulan,
    jumlah_bulan: z.number().int().min(1).max(MAKS_JUMLAH_BULAN_BIAYA).default(1),
    /** tanggal biaya dibayar — kejadian, boleh mundur sampai setahun lebih */
    tanggal: zTanggalKejadian(400).nullish(),
    catatan: z.string().trim().max(300).nullish(),
    rutin_id: z.uuid().nullish(),
  })
  .strict();

const IsiRutin = z
  .object({
    branch_id: zCabang,
    kategori: z.enum(KATEGORI_BIAYA),
    nama: z.string().trim().min(1).max(120),
    nominal_perkiraan: z.number().min(0).max(BATAS_UANG).multipleOf(0.01),
  })
  .strict();

async function cabangSah(companyId: string, branchId: string | null) {
  return branchId ? pastikanCabang(branchId, companyId) : null;
}

const kolomRutin = {
  id: biayaRutin.id,
  branch_id: biayaRutin.branchId,
  cabang_nama: branches.nama,
  kategori: biayaRutin.kategori,
  nama: biayaRutin.nama,
  nominal_perkiraan: biayaRutin.nominalPerkiraan,
  aktif: biayaRutin.aktif,
};

async function satuBiaya(companyId: string, id: string, bulan: string): Promise<BiayaRow> {
  const [r] = await db
    .select({
      id: biaya.id,
      branch_id: biaya.branchId,
      cabang_nama: branches.nama,
      kategori: biaya.kategori,
      nama: biaya.nama,
      nominal: biaya.nominal,
      bulan: biaya.bulan,
      jumlah_bulan: biaya.jumlahBulan,
      tanggal: biaya.tanggal,
      catatan: biaya.catatan,
      rutin_id: biaya.rutinId,
      dicatat_oleh: users.nama,
      dibuat_pada: biaya.createdAt,
    })
    .from(biaya)
    .innerJoin(users, eq(users.id, biaya.userId))
    .leftJoin(branches, eq(branches.id, biaya.branchId))
    .where(and(eq(biaya.id, id), eq(biaya.companyId, companyId)));
  if (!r) throw new HTTPException(404, { message: "Biaya tidak ditemukan" });
  return keBiayaRow(r, bulan);
}

type BiayaMentah = Omit<BiayaRow, "porsi_bulan" | "dibuat_pada"> & { dibuat_pada: Date };
function keBiayaRow(r: BiayaMentah, bulan: string): BiayaRow {
  return {
    ...r,
    bulan: r.bulan.slice(0, 7),
    porsi_bulan: porsiBiayaBulan(r.nominal, r.bulan, r.jumlah_bulan, bulan),
    dibuat_pada: r.dibuat_pada.toISOString(),
  };
}

export const biayaRoutes = new Hono<AppEnv>()
  .get("/", requireRole("owner", "admin", "finance"), async (c) => {
    const companyId = c.get("auth").company_id!;
    const { bulan, tz } = await bulanLaporan(c);
    const cabang = await cabangDariQuery(c);
    const { dari, sampai } = rentangBulan(bulan);
    const milikCabang = (kolom: typeof biaya.branchId | typeof biayaRutin.branchId) =>
      cabang ? or(eq(kolom, cabang), isNull(kolom)) : undefined;

    const items = await db
      .select({
        id: biaya.id,
        branch_id: biaya.branchId,
        cabang_nama: branches.nama,
        kategori: biaya.kategori,
        nama: biaya.nama,
        nominal: biaya.nominal,
        bulan: biaya.bulan,
        jumlah_bulan: biaya.jumlahBulan,
        tanggal: biaya.tanggal,
        catatan: biaya.catatan,
        rutin_id: biaya.rutinId,
        dicatat_oleh: users.nama,
        dibuat_pada: biaya.createdAt,
      })
      .from(biaya)
      .innerJoin(users, eq(users.id, biaya.userId))
      .leftJoin(branches, eq(branches.id, biaya.branchId))
      .where(and(eq(biaya.companyId, companyId), biayaMenanggung(dari), milikCabang(biaya.branchId)))
      .orderBy(desc(biaya.createdAt), desc(biaya.id));

    const rutinBelum = await db
      .select(kolomRutin)
      .from(biayaRutin)
      .leftJoin(branches, eq(branches.id, biayaRutin.branchId))
      .where(
        and(
          eq(biayaRutin.companyId, companyId),
          eq(biayaRutin.aktif, true),
          milikCabang(biayaRutin.branchId),
          sql`not exists (select 1 from ${biaya} where ${biaya.rutinId} = ${biayaRutin.id} and ${biaya.bulan} = ${dari}::date)`,
        ),
      )
      .orderBy(biayaRutin.nama, biayaRutin.id);

    const tanggalKas = sql`(${kasShift.waktu} at time zone ${tz})::date`;
    const kas = await db
      .select({
        id: kasShift.id,
        branch_id: shifts.branchId,
        cabang_nama: branches.nama,
        nominal: kasShift.nominal,
        alasan: kasShift.alasan,
        kasir: users.nama,
        waktu: kasShift.waktu,
        jenis_keluar: kasShift.jenisKeluar,
        kategori_biaya: kasShift.kategoriBiaya,
      })
      .from(kasShift)
      .innerJoin(shifts, eq(shifts.id, kasShift.shiftId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .innerJoin(users, eq(users.id, kasShift.userId))
      .where(
        and(
          eq(shifts.companyId, companyId),
          eq(kasShift.jenis, "keluar"),
          cabang ? eq(shifts.branchId, cabang) : undefined,
          sql`${tanggalKas} between ${dari}::date and ${sampai}::date`,
        ),
      )
      // yang belum dipilah lebih dulu — itulah yang perlu dikerjakan
      .orderBy(sql`${kasShift.jenisKeluar} is not null`, desc(kasShift.waktu), desc(kasShift.id))
      .limit(BATAS_KAS_LACI + 1);

    return c.json({
      bulan,
      items: items.map((r) => keBiayaRow(r, bulan)),
      rutin_belum: rutinBelum,
      kas_laci: kas.slice(0, BATAS_KAS_LACI).map((r): KasLaciBiayaRow => ({ ...r, waktu: r.waktu.toISOString() })),
      kas_laci_terpotong: kas.length > BATAS_KAS_LACI,
    } satisfies DaftarBiayaDto);
  })
  .post("/", requireRole("owner", "admin", "finance"), zValidator("json", IsiBiaya), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    const body = c.req.valid("json");
    const branchId = await cabangSah(companyId, body.branch_id);
    const id = await db.transaction(async (tx) => {
      // Dua kiriman ber-client_ref sama (ketuk ganda, ulang sesudah timeout)
      // diserialkan di sini; yang kedua lalu membaca catatan yang pertama.
      await kunciAntrean(tx, "biaya", companyId, body.client_ref);
      const [lama] = await tx
        .select()
        .from(biaya)
        .where(and(eq(biaya.companyId, companyId), eq(biaya.clientRef, body.client_ref)));
      if (lama) {
        if (lama.nominal !== body.nominal || lama.nama !== body.nama || lama.kategori !== body.kategori ||
            lama.branchId !== branchId || lama.bulan.slice(0, 7) !== body.bulan ||
            lama.jumlahBulan !== body.jumlah_bulan || lama.rutinId !== (body.rutin_id ?? null)) {
          throw new HTTPException(409, { message: "Referensi biaya sudah dipakai untuk catatan lain" });
        }
        return lama.id;
      }
      if (body.rutin_id) {
        const [r] = await tx
          .select({ id: biayaRutin.id, branchId: biayaRutin.branchId })
          .from(biayaRutin)
          .where(and(eq(biayaRutin.id, body.rutin_id), eq(biayaRutin.companyId, companyId)))
          .for("update");
        if (!r) throw new HTTPException(404, { message: "Biaya rutin tidak ditemukan" });
        if (r.branchId !== branchId) {
          throw new HTTPException(400, { message: "Cabang biaya harus sama dengan cabang biaya rutinnya" });
        }
        const [sudah] = await tx
          .select({ id: biaya.id })
          .from(biaya)
          .where(and(eq(biaya.companyId, companyId), eq(biaya.rutinId, r.id), eq(biaya.bulan, `${body.bulan}-01`)));
        if (sudah) throw new HTTPException(409, { message: "Biaya rutin ini sudah dicatat untuk bulan tersebut" });
      }
      const [baru] = await tx
        .insert(biaya)
        .values({
          companyId,
          branchId,
          clientRef: body.client_ref,
          kategori: body.kategori,
          nama: body.nama,
          nominal: body.nominal,
          bulan: `${body.bulan}-01`,
          jumlahBulan: body.jumlah_bulan,
          tanggal: body.tanggal ?? null,
          catatan: body.catatan || null,
          rutinId: body.rutin_id ?? null,
          userId: auth.sub,
        })
        .returning({ id: biaya.id });
      return baru.id;
    });
    return c.json(await satuBiaya(companyId, id, body.bulan), 201);
  })
  .delete("/:id", requireRole("owner", "admin", "finance"), async (c) => {
    const companyId = c.get("auth").company_id!;
    const id = c.req.param("id");
    if (!z.uuid().safeParse(id).success) throw new HTTPException(404, { message: "Biaya tidak ditemukan" });
    const [r] = await db
      .delete(biaya)
      .where(and(eq(biaya.id, id), eq(biaya.companyId, companyId)))
      .returning({ id: biaya.id });
    if (!r) throw new HTTPException(404, { message: "Biaya tidak ditemukan" });
    return c.json({ id: r.id });
  })
  .get("/rutin", requireRole("owner", "admin", "finance"), async (c) => {
    const rows = await db
      .select(kolomRutin)
      .from(biayaRutin)
      .leftJoin(branches, eq(branches.id, biayaRutin.branchId))
      .where(eq(biayaRutin.companyId, c.get("auth").company_id!))
      .orderBy(desc(biayaRutin.aktif), biayaRutin.nama, biayaRutin.id);
    return c.json(rows satisfies BiayaRutinRow[]);
  })
  .post("/rutin", requireRole("owner", "admin", "finance"), zValidator("json", IsiRutin), async (c) => {
    const companyId = c.get("auth").company_id!;
    const body = c.req.valid("json");
    const [r] = await db
      .insert(biayaRutin)
      .values({
        companyId,
        branchId: await cabangSah(companyId, body.branch_id),
        kategori: body.kategori,
        nama: body.nama,
        nominalPerkiraan: body.nominal_perkiraan,
      })
      .returning({ id: biayaRutin.id });
    return c.json(await satuRutin(companyId, r.id), 201);
  })
  .put(
    "/rutin/:id",
    requireRole("owner", "admin", "finance"),
    zValidator("json", IsiRutin.extend({ aktif: z.boolean() })),
    async (c) => {
      const companyId = c.get("auth").company_id!;
      const id = c.req.param("id");
      if (!z.uuid().safeParse(id).success) throw new HTTPException(404, { message: "Biaya rutin tidak ditemukan" });
      const body = c.req.valid("json");
      const [r] = await db
        .update(biayaRutin)
        .set({
          branchId: await cabangSah(companyId, body.branch_id),
          kategori: body.kategori,
          nama: body.nama,
          nominalPerkiraan: body.nominal_perkiraan,
          aktif: body.aktif,
        })
        .where(and(eq(biayaRutin.id, id), eq(biayaRutin.companyId, companyId)))
        .returning({ id: biayaRutin.id });
      if (!r) throw new HTTPException(404, { message: "Biaya rutin tidak ditemukan" });
      return c.json(await satuRutin(companyId, r.id));
    },
  )
  .patch(
    "/kas-laci/:id",
    requireRole("owner", "admin", "finance"),
    zValidator(
      "json",
      z
        .object({ jenis_keluar: z.enum(["biaya", "setoran"]), kategori_biaya: z.enum(KATEGORI_BIAYA).nullish() })
        .strict()
        .refine((b) => (b.jenis_keluar === "biaya") === (b.kategori_biaya != null), {
          message: "Pilih kategori biaya untuk kas keluar ber-jenis biaya",
          path: ["kategori_biaya"],
        }),
    ),
    async (c) => {
      const companyId = c.get("auth").company_id!;
      const id = c.req.param("id");
      if (!z.uuid().safeParse(id).success) throw new HTTPException(404, { message: "Kas keluar tidak ditemukan" });
      const body = c.req.valid("json");
      const [r] = await db
        .update(kasShift)
        .set({ jenisKeluar: body.jenis_keluar, kategoriBiaya: body.kategori_biaya ?? null })
        .where(
          and(
            eq(kasShift.id, id),
            eq(kasShift.jenis, "keluar"),
            sql`exists (select 1 from ${shifts} where ${shifts.id} = ${kasShift.shiftId} and ${shifts.companyId} = ${companyId})`,
          ),
        )
        .returning({ id: kasShift.id });
      if (!r) throw new HTTPException(404, { message: "Kas keluar tidak ditemukan" });
      const [row] = await db
        .select({
          id: kasShift.id,
          branch_id: shifts.branchId,
          cabang_nama: branches.nama,
          nominal: kasShift.nominal,
          alasan: kasShift.alasan,
          kasir: users.nama,
          waktu: kasShift.waktu,
          jenis_keluar: kasShift.jenisKeluar,
          kategori_biaya: kasShift.kategoriBiaya,
        })
        .from(kasShift)
        .innerJoin(shifts, eq(shifts.id, kasShift.shiftId))
        .innerJoin(branches, eq(branches.id, shifts.branchId))
        .innerJoin(users, eq(users.id, kasShift.userId))
        .where(and(eq(kasShift.id, r.id), eq(shifts.companyId, companyId)));
      return c.json({ ...row, waktu: row.waktu.toISOString() } satisfies KasLaciBiayaRow);
    },
  );

async function satuRutin(companyId: string, id: string): Promise<BiayaRutinRow> {
  const [r] = await db
    .select(kolomRutin)
    .from(biayaRutin)
    .leftJoin(branches, eq(branches.id, biayaRutin.branchId))
    .where(and(eq(biayaRutin.id, id), eq(biayaRutin.companyId, companyId)));
  return r;
}
