import { zValidator } from "../../lib/validator";
import { cabangDto } from "../branches/dto";
import { companyRow } from "../company/routes";
import type { TenantDetail, TenantRow } from "@kakarut/shared";
import bcrypt from "bcryptjs";
import { desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { SEPULUH_TAHUN, zStempelRencana } from "../../lib/waktu-kejadian";
import { db } from "../../db/client";
import { KOLOM_COMPANY } from "../../db/kolom-publik";
import { bentrokUnikPada } from "../../lib/pg-galat";
import { branches, companies, memberships, users } from "../../db/schema";
import type { AppEnv } from "../../middleware/auth";
import { seedMejaDefault } from "../meja/defaults";
import { seedUnitsPerusahaan } from "../satuan/service";
import { seedKategoriBahanPerusahaan } from "../kategori-bahan/service";
import { resolveKodeKaryawan } from "../users/service";

/**
 * Nilai `plan` yang SAH — dan daftarnya harus tetap sama persis dengan yang
 * dikenali `modeDariPlan`, yang memutuskan mode tenant dari satu perbandingan
 * ketat (`plan === "pro"`). Apa pun di luar daftar ini berarti LITE.
 *
 * Dulu kolom ini menerima `z.string()` bebas, dan itu cukup untuk menurunkan
 * pelanggan yang membayar tanpa satu pun peringatan. TERUKUR: tenant dengan
 * 28 cabang aktif dikirimi `{"plan":"Pro"}` (huruf besar) → dibalas 200, dan
 * `GET /company` seketika berbunyi `mode: "lite"`. `isPro` menggerbangi
 * PEMILIH CABANG di layar, jadi pemiliknya mendadak cuma bisa menjangkau satu
 * dari 28 cabangnya — karena sebuah string tak cocok.
 *
 * Penurunan yang DISENGAJA tetap boleh (ini alat penagihan; memblokirnya
 * membuat tenant menunggak tak bisa ditertibkan). Yang ditutup cuma bedanya
 * antara "sengaja diturunkan" dan "salah ketik".
 */
const PLAN = z.enum(["lite", "pro"]);

const CreateTenantBody = z.object({
  nama: z.string().trim().min(1),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, "slug hanya huruf kecil, angka, tanda hubung")
    .optional(),
  cabang_nama: z.string().trim().min(1).default("Pusat"),
  owner_nama: z.string().trim().min(1),
  owner_email: z.string().trim().toLowerCase(),
  owner_password: z.string().min(8, "password minimal 8 karakter"),
  plan: PLAN.default("lite"),
}).strict();

const PatchTenantBody = z.object({
  nama: z.string().trim().min(1).optional(),
  plan: PLAN.optional(),
  /*
   * Masa berlaku paket = RENCANA milik super admin, jadi ia MEMANG menunjuk
   * ke depan — `null` sudah berarti "tanpa kedaluwarsa", sehingga tak ada
   * alasan sah untuk tahun 9999. Langit-langitnya dipasang, bukan dibiarkan
   * bebas lalu didaftarkan sebagai pengecualian.
   */
  plan_expires_at: zStempelRencana(SEPULUH_TAHUN).nullish(),
  is_active: z.boolean().optional(),
}).strict();

export const adminTenantsRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const rows = await db
      .select({
        id: companies.id,
        nama: companies.nama,
        slug: companies.slug,
        plan: companies.plan,
        plan_expires_at: companies.planExpiresAt,
        is_active: companies.isActive,
        created_at: companies.createdAt,
        // `companies.id` DITULIS, bukan diinterpolasi: di select satu tabel drizzle
        // merendernya jadi "id" saja, yaitu `b.id` / `m.id`, dan hitungannya selalu 0.
        jumlah_cabang: sql<number>`(SELECT count(*)::int FROM branches b WHERE b.company_id = companies.id)`,
        jumlah_user: sql<number>`(SELECT count(*)::int FROM memberships m WHERE m.company_id = companies.id)`,
      })
      .from(companies)
      .orderBy(desc(companies.createdAt));
    /*
     * Stempel waktu DITERJEMAHKAN, tak diserahkan ke serialisasi: kolomnya
     * `timestamp` (Drizzle → `Date`) sementara yang sampai ke kawat ISO-8601.
     * Kelas KELIMA berturut-turut sesudah `planExpiresAt` (#99), `archived_at`
     * (#101), `waktu` penerimaan (#106), `waktu` dana (#107).
     */
    return c.json(
      rows.map(
        (r): TenantRow => ({
          id: r.id,
          nama: r.nama,
          slug: r.slug,
          plan: r.plan,
          plan_expires_at: r.plan_expires_at === null ? null : r.plan_expires_at.toISOString(),
          is_active: r.is_active,
          created_at: r.created_at.toISOString(),
          jumlah_cabang: r.jumlah_cabang,
          jumlah_user: r.jumlah_user,
        }),
      ),
    );
  })
  .post("/", zValidator("json", CreateTenantBody), async (c) => {
    const body = c.req.valid("json");
    const slug =
      body.slug ?? body.nama.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

    /*
     * TERJEMAHAN BENTROK UNIK HIDUP DI DALAM `jalankan`, bukan di situs
     * panggilnya — dan itu satu-satunya perbedaan dari versi sebelumnya.
     *
     * Perilakunya identik: `.catch` yang sama, pesan yang sama, kode yang sama.
     * Yang berubah siapa yang bisa MEMBACANYA. Pemindai balapan
     * (`test/util/lomba.ts`) berlingkup satu fungsi, jadi selama penjaganya
     * menempel di luar `jalankan`, situs ini terbaca "periksa-dulu-baru-tulis
     * tanpa penahan" dan harus dititipkan ke daftar adjudikasi tangan —
     * bertahun-tahun sebagai `utang`, padahal indeks uniknya sudah menahannya
     * sejak awal dan §213 sudah mengukurnya lewat HTTP (3 pembuatan tenant
     * kembar → tak ada 5xx, tepat satu lahir).
     */
    const jalankan = () =>
      db.transaction(async (tx) => {
      const [existingCompany] = await tx
        .select({ id: companies.id })
        .from(companies)
        .where(eq(companies.slug, slug));
      if (existingCompany) {
        throw new HTTPException(409, { message: `Slug "${slug}" sudah dipakai` });
      }
      const [existingUser] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, body.owner_email));
      if (existingUser) {
        throw new HTTPException(409, {
          message: `Email ${body.owner_email} sudah terdaftar`,
        });
      }

      const [company] = await tx
        .insert(companies)
        .values({ nama: body.nama, slug, plan: body.plan })
        .returning();
      const [branch] = await tx
        .insert(branches)
        .values({ companyId: company.id, nama: body.cabang_nama })
        .returning();
      // Meja bawaan (Kasir & Take Away + Meja 1) supaya usaha take away langsung bisa jualan.
      await seedMejaDefault(tx, company.id, branch.id);
      // Master satuan + kategori bahan bawaan untuk dropdown Bahan Baku.
      await seedUnitsPerusahaan(tx, company.id);
      await seedKategoriBahanPerusahaan(tx, company.id);
      const [owner] = await tx
        .insert(users)
        .values({
          email: body.owner_email,
          passwordHash: bcrypt.hashSync(body.owner_password, 10),
          nama: body.owner_nama,
          // Dibuat oleh super admin → langsung terverifikasi (boleh login).
          emailVerifiedAt: new Date(),
          emailDibuktikanAt: new Date(),
        })
        .returning();
      // Owner langsung dapat kode karyawan (barcode/QR absen)
      const employeeCode = await resolveKodeKaryawan(tx, company.id);
      await tx
        .insert(memberships)
        .values({ userId: owner.id, companyId: company.id, role: "owner", employeeCode });

      return { company, branch, owner: { id: owner.id, email: owner.email } };
    })
        /*
         * Dua pra-cek di dalam transaksi itu (slug & email) sama-sama punya
         * jeda sebelum tulisannya; yang benar-benar menjaga keduanya adalah
         * `companies_slug_unique` dan `users_email_unique`. Yang KALAH balapan
         * dulu menerima 23505 mentah alias 500.
         *
         * Diterjemahkan PER INDEKS, bukan lewat satu pesan seragam: "slug
         * sudah dipakai" dan "email sudah terdaftar" menuntun ke perbaikan
         * yang berbeda, dan super admin yang membuat tenant baru tak punya
         * cara lain menebaknya.
         */
        .catch((e: unknown) => {
          if (bentrokUnikPada(e, "companies_slug_unique")) {
            throw new HTTPException(409, { message: `Slug "${slug}" sudah dipakai` });
          }
          if (bentrokUnikPada(e, "users_email_unique")) {
            throw new HTTPException(409, { message: `Email ${body.owner_email} sudah terdaftar` });
          }
          throw e;
        });
    const result = await jalankan();
    return c.json(result, 201);
  })
  .get("/:id", async (c) => {
    const [company] = await db
      .select()
      .from(companies)
      .where(eq(companies.id, c.req.param("id")));
    if (!company) throw new HTTPException(404, { message: "Tenant tidak ditemukan" });
    const cabang = await db
      .select()
      .from(branches)
      .where(eq(branches.companyId, company.id));
    const anggota = await db
      .select({
        user_id: users.id,
        nama: users.nama,
        email: users.email,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(eq(memberships.companyId, company.id));
    /*
     * `company` & `cabang` dulu dikirim sebagai BARIS TABEL APA ADANYA —
     * `db.select()` telanjang, 21 dan 16 kunci camelCase. Bentuknya mengikuti
     * SKEMA, jadi kolom yang ditambahkan besok ikut terkirim tanpa ada yang
     * memutuskannya; itu bukan keputusan, itu ketiadaan keputusan.
     *
     * Keduanya kini lewat perakit yang SAMA dengan rute yang menyajikannya
     * sehari-hari (`companyRow` dari `GET /company`, `cabangDto` dari
     * `GET /cabang`) — jadi satu tabel tak lagi punya dua bentuk di kawat.
     */
    return c.json({
      company: companyRow(company),
      cabang: cabang.map(cabangDto),
      anggota,
    } satisfies TenantDetail);
  })
  .patch("/:id", zValidator("json", PatchTenantBody), async (c) => {
    const body = c.req.valid("json");
    const [row] = await db
      .update(companies)
      .set({
        ...(body.nama !== undefined && { nama: body.nama }),
        ...(body.plan !== undefined && { plan: body.plan }),
        ...(body.plan_expires_at !== undefined && {
          planExpiresAt: body.plan_expires_at ? new Date(body.plan_expires_at) : null,
        }),
        ...(body.is_active !== undefined && { isActive: body.is_active }),
        updatedAt: new Date(),
      })
      .where(eq(companies.id, c.req.param("id")))
      .returning(KOLOM_COMPANY);
    if (!row) throw new HTTPException(404, { message: "Tenant tidak ditemukan" });
    return c.json(row);
  });
