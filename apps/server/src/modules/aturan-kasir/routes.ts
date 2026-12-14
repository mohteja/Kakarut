import { tolakTamu } from "../../lib/tamu";
import { deskripsiMutasiPoin } from "./poin";
import { Hono } from "hono";
import { z } from "zod";
import { HTTPException } from "hono/http-exception";
import { and, desc, eq, inArray } from "drizzle-orm";
import { aturanUntukCabang, KANAL_JUAL, type SaldoPoinMember, type StatusMemberDto } from "@kakarut/shared";
import { cabangDariQuery, requireRole, resolveBranchId, type AppEnv } from "../../middleware/auth";
import { zValidator } from "../../lib/validator";
import { SEPULUH_TAHUN, SETAHUN, zTanggalRencana } from "../../lib/waktu-kejadian";
import { db } from "../../db/client";
import { aturanKasir, branches, companies, customers, menus, mutasiPoin } from "../../db/schema";
import { bacaAturan, saldoPoin, statusMemberDariId } from "./service";
import { cariCustomerSetara, normalizeWa } from "../customer/service";

const persen = z.number().min(0).max(100);
const rupiah = z.number().int().nonnegative().max(9999999999);
const ojol = z.enum(["gofood", "grabfood", "shopeefood"]);
const tanggalPromo = zTanggalRencana(SETAHUN, SEPULUH_TAHUN);
const jam = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const promo = z
  .object({
    id: z.uuid(),
    nama: z.string().trim().min(1).max(80),
    aktif: z.boolean(),
    jenis: z.enum(["happy_hour", "beli_gratis", "voucher"]),
    menu_id: z.uuid().nullable(),
    branch_id: z.uuid().nullable(),
    persen,
    mulai: jam,
    selesai: jam,
    beli: z.number().int().positive().max(1000),
    gratis: z.number().int().positive().max(1000),
    kode: z.string().trim().max(50),
    kuota: z.number().int().positive().max(10000000),
    // Jadwal & kanal (opsional — aturan lama tanpa medan ini tetap sah).
    hari: z.array(z.number().int().min(1).max(7)).max(7)
      .refine((h) => new Set(h).size === h.length, "Hari promo tidak boleh berulang")
      .nullable().optional(),
    // Kedua ujung dibatasi (tahun 1900/9999 ditolak). Batas lampau longgar
    // karena aturan disimpan UTUH: promo lama yang ikut tersimpan ulang
    // bertahun-tahun kemudian tak boleh membuat simpanannya ditolak.
    tanggal_mulai: tanggalPromo.nullable().optional(),
    tanggal_selesai: tanggalPromo.nullable().optional(),
    kanal: z.array(z.enum(KANAL_JUAL)).max(KANAL_JUAL.length)
      .refine((k) => new Set(k).size === k.length, "Kanal promo tidak boleh berulang")
      .nullable().optional(),
    sasaran: z.enum(["semua", "member", "level"]).default("semua"),
    level_id: z.uuid().nullable().default(null),
    ulang_tahun: z.boolean().default(false),
  })
  .strict()
  .refine((p) => !p.tanggal_mulai || !p.tanggal_selesai || p.tanggal_mulai <= p.tanggal_selesai, {
    message: "Tanggal mulai promo harus sebelum atau sama dengan tanggal selesai",
    path: ["tanggal_selesai"],
  });
const levelMember = z
  .object({
    id: z.uuid(),
    nama: z.string().trim().min(1).max(40),
    min_belanja: rupiah,
  })
  .strict();
const aturan = z
  .object({
    cabang_aktif: z.array(z.uuid()).max(100).nullable().optional(),
    harga: z.partialRecord(ojol, z.record(z.uuid(), rupiah)),
    komisi: z.partialRecord(ojol, persen),
    service_persen: persen,
    service_kena_pb1: z.boolean(),
    rupiah_per_poin: rupiah,
    nilai_poin: rupiah,
    promo: z.array(promo).max(100),
    level_member: z.array(levelMember).max(10).default([]),
  })
  .strict();

export const aturanKasirRoutes = new Hono<AppEnv>()
  .get("/", requireRole("owner", "cashier", "admin"), async (c) => {
    const auth = c.get("auth");
    const versi = await bacaAturan(db, auth.company_id!);
    const branchId = auth.role === "cashier" || c.req.query("mode") === "kasir"
      ? await resolveBranchId(c)
      : await cabangDariQuery(c);
    return c.json(branchId ? { ...versi, aturan: aturanUntukCabang(versi.aturan, branchId) } : versi);
  })
  .put(
    "/",
    requireRole("owner"),
    tolakTamu,
    zValidator("json", z.object({ versi: z.uuid().nullable(), aturan }).strict()),
    async (c) => {
      const auth = c.get("auth");
      const companyId = auth.company_id!;
      const body = c.req.valid("json");
      const a = body.aturan;
      const ids = new Set(Object.values(a.harga).flatMap((v) => Object.keys(v)));
      const lokasi = new Set<string>(a.cabang_aktif ?? []),
        unik = new Set<string>(),
        kode = new Set<string>();
      const idLevel = new Set<string>(),
        namaLevel = new Set<string>();
      for (const l of a.level_member) {
        const n = l.nama.toLowerCase();
        if (idLevel.has(l.id) || namaLevel.has(n)) throw new HTTPException(400, { message: "Nama level member ganda" });
        idLevel.add(l.id);
        namaLevel.add(n);
      }
      for (const p of a.promo) {
        if (p.sasaran === "level" && (!p.level_id || !idLevel.has(p.level_id))) {
          throw new HTTPException(400, { message: `Pilih level member yang ada untuk promo "${p.nama}"` });
        }
        if (p.sasaran !== "level") p.level_id = null;
        if (p.menu_id) ids.add(p.menu_id);
        if (p.branch_id) lokasi.add(p.branch_id);
        if (unik.has(p.id)) throw new HTTPException(400, { message: "ID promo ganda" });
        unik.add(p.id);
        if (p.jenis === "voucher") {
          const k = p.kode.toUpperCase();
          if (!k || kode.has(k)) throw new HTTPException(400, { message: "Isi kode voucher yang unik" });
          kode.add(k);
        }
      }
      const hasil = await db.transaction(async (tx) => {
        await tx
          .select({ id: companies.id })
          .from(companies)
          .where(eq(companies.id, companyId))
          .for("update");
        const lama = await bacaAturan(tx, companyId);
        if (lama.versi !== body.versi)
          throw new HTTPException(409, { message: "Aturan berubah. Muat ulang sebelum menyimpan." });
        if (
          ids.size &&
          (
            await tx
              .select({ id: menus.id })
              .from(menus)
              .where(and(eq(menus.companyId, companyId), inArray(menus.id, [...ids])))
          ).length !== ids.size
        )
          throw new HTTPException(400, { message: "Menu tidak tersedia di usaha ini" });
        if (
          lokasi.size &&
          (
            await tx
              .select({ id: branches.id })
              .from(branches)
              .where(and(eq(branches.companyId, companyId), inArray(branches.id, [...lokasi])))
          ).length !== lokasi.size
        )
          throw new HTTPException(400, { message: "Cabang tidak tersedia di usaha ini" });
        const [row] = await tx
          .insert(aturanKasir)
          .values({ companyId: auth.company_id!, aturan: {
            ...a,
            cabang_aktif: a.cabang_aktif === undefined ? lama.aturan.cabang_aktif : a.cabang_aktif,
          }, waktu: new Date() })
          .returning();
        return { versi: row.id, aturan: row.aturan };
      });
      return c.json(hasil);
    },
  )
  /**
   * Status member untuk promo bersasaran (level, ulang tahun) — dicari dari
   * nomor WA yang diketik kasir, karena kasir tak selalu memilih dari daftar.
   * Nomor yang belum terdaftar → `terdaftar: false` (bukan 404): tamu baru
   * memang member tanpa level.
   */
  .get("/status-member", requireRole("owner", "admin", "cashier"), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    const wa = normalizeWa(c.req.query("wa") ?? "");
    const kosong: StatusMemberDto = {
      terdaftar: false,
      member_id: null,
      level_id: null,
      level_nama: null,
      level_dikunci: false,
      belanja_12_bulan: 0,
      ulang_tahun: false,
    };
    const member = wa ? await cariCustomerSetara(db, companyId, wa) : null;
    if (!member) return c.json(kosong);
    const branchId = auth.role === "cashier" || c.req.query("mode") === "kasir"
      ? await resolveBranchId(c)
      : await cabangDariQuery(c);
    const { aturan: tersimpan } = await bacaAturan(db, companyId);
    const aturan = branchId ? aturanUntukCabang(tersimpan, branchId) : tersimpan;
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, companyId));
    const s = await statusMemberDariId(db, companyId, member.id, aturan.level_member ?? [], company?.timezone ?? "Asia/Jakarta");
    if (!s) return c.json(kosong);
    return c.json({
      terdaftar: true,
      member_id: member.id,
      level_id: s.level?.id ?? null,
      level_nama: s.level?.nama ?? null,
      level_dikunci: s.levelDikunci,
      belanja_12_bulan: s.belanja,
      ulang_tahun: s.ulangTahun,
    } satisfies StatusMemberDto);
  })
  .get("/member/:id", requireRole("owner", "admin", "cashier"), async (c) => {
    const companyId = c.get("auth").company_id!,
      id = c.req.param("id");
    const [member] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.companyId, companyId), eq(customers.id, id)));
    if (!member) throw new HTTPException(404, { message: "Member tidak ditemukan" });
    const rows = await db
      .select({
        nomor: mutasiPoin.nomor,
        waktu: mutasiPoin.waktu,
        perubahan: mutasiPoin.perubahan,
        jenis: mutasiPoin.jenis,
      })
      .from(mutasiPoin)
      .where(and(eq(mutasiPoin.companyId, companyId), eq(mutasiPoin.memberId, id)))
      .orderBy(desc(mutasiPoin.waktu), desc(mutasiPoin.id))
      .limit(101);
    return c.json({
      saldo: await saldoPoin(db, companyId, id),
      riwayat: rows.slice(0, 100).map((r) => ({ ...r, ...deskripsiMutasiPoin(r.jenis), waktu: r.waktu.toISOString() })),
      riwayat_terpotong: rows.length > 100,
    } satisfies SaldoPoinMember);
  });
