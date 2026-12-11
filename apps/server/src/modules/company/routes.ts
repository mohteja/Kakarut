import { tolakTamu } from "../../lib/tamu";
import type { CompanyRow, ModeCompany, UserRole } from "@kakarut/shared";
import { KODE_JENIS_USAHA, bolehLihatBiaya, tanpaAngkaManajemenCompany } from "@kakarut/shared";
import { zValidator } from "../../lib/validator";
import { BATAS_UANG } from "../../lib/batas-angka";
import { iso } from "../../lib/time";
import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../../db/client";
import { KOLOM_COMPANY } from "../../db/kolom-publik";
import { branches, companies, kanalOjol } from "../../db/schema";
import { kanalDto, muatSetelanKanal } from "../kanal/setelan";
import { requireRole, type AppEnv } from "../../middleware/auth";
import { seedMejaDefault } from "../meja/defaults";

/** Baris `companies` sebagaimana dipilih `KOLOM_COMPANY` (superset aman). */
// Pengaturan penggajian SENGAJA tak ikut: rute ini dibaca kasir untuk struk;
// angka & aturan gaji hanya lewat `/gaji/setelan` (owner/HRD).
type BarisCompany = Omit<typeof companies.$inferSelect, "gajiTanggalMulai" | "gajiCutiDibayar">;

/**
 * SATU-SATUNYA PENULIS bentuk `GET /company`.
 *
 * Stempel waktunya DIPETAKAN, bukan disebar: Drizzle memulangkan `Date` dan
 * `c.json` kebetulan menyerialisasinya jadi ISO — kontraknya menyebut
 * `string`, jadi konversinya ditulis alih-alih diserahkan ke kebetulan itu.
 * Anotasi `CompanyRow`-lah yang menemukan ketidakcocokannya saat fungsi ini
 * ditulis; sebar polos lolos begitu saja.
 *
 * Kenapa perlu penulis sendiri padahal `KOLOM_COMPANY` sudah eksplisit: §273
 * memaku 18 kunci dengan `has($k)` — SEARAH. Ia menangkap kunci yang dicabut,
 * tak pernah yang ditambah, dan empat kunci (`alamat`, `telepon`, `logoUrl`,
 * `planExpiresAt`) sudah masuk tanpa satu asersi pun berubah warna. Bentuk
 * yang ditulis di satu tempat membuat penambahan berikutnya tertagih
 * penyusun, bukan menunggu ada yang memperhatikan.
 */
/** `CompanyRow` untuk peran ini — angka perencanaan usaha dinihilkan bila bukan manajemen. */
function saringCompany(role: UserRole | null, c: CompanyRow): CompanyRow {
  return bolehLihatBiaya(role) ? c : tanpaAngkaManajemenCompany(c);
}

export function companyRow(row: BarisCompany): CompanyRow {
  return {
    id: row.id,
    nama: row.nama,
    metodeHpp: row.metodeHpp,
    slug: row.slug,
    alamat: row.alamat,
    telepon: row.telepon,
    logoUrl: row.logoUrl,
    timezone: row.timezone,
    jenisUsaha: row.jenisUsaha,
    pb1Enabled: row.pb1Enabled,
    pb1Rate: row.pb1Rate,
    serviceEnabled: row.serviceEnabled,
    serviceRate: row.serviceRate,
    receiptFooter: row.receiptFooter,
    receiptShowAlamat: row.receiptShowAlamat,
    diskonMaksPersen: row.diskonMaksPersen,
    blokirJualMinus: row.blokirJualMinus,
    targetPenjualan: row.targetPenjualan,
    foodCostMaks: row.foodCostMaks,
    plan: row.plan,
    planExpiresAt: row.planExpiresAt === null ? null : iso(row.planExpiresAt),
    isActive: row.isActive,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    mode: modeDariPlan(row.plan),
  };
}

/** Mode aplikasi diturunkan dari plan: 'pro' = multi-lokasi, selainnya Lite. */
export function modeDariPlan(plan: string): ModeCompany {
  return plan === "pro" ? "pro" : "lite";
}

/** setelan satu kanal ojol — komisi persen atas bersih (subtotal − diskon) */
const KanalBody = z
  .object({
    aktif: z.boolean(),
    komisi_persen: z.number().min(0).max(100).optional(),
  })
  .strict();

const PatchBody = z.object({
  nama: z.string().trim().min(1).optional(),
  alamat: z.string().nullish(),
  telepon: z.string().nullish(),
  /** kode `JENIS_USAHA`; null = kosongkan */
  jenis_usaha: z.enum(KODE_JENIS_USAHA).nullish(),
  logo_url: z.string().nullish(),
  pb1_enabled: z.boolean().optional(),
  pb1_rate: z.number().min(0).max(100).optional(),
  /** service charge (2026-12-11) — persen atas subtotal net */
  service_enabled: z.boolean().optional(),
  service_rate: z.number().min(0).max(100).optional(),
  receipt_footer: z.string().trim().max(200).nullish(),
  receipt_show_alamat: z.boolean().optional(),
  target_penjualan: z.number().min(0).max(BATAS_UANG).nullish(),
  /** batas maks diskon kasir (%) — 0..100 */
  diskon_maks_persen: z.number().min(0).max(100).optional(),
  /** tolak pesanan yang melebihi stok (bawaan mati) */
  blokir_jual_minus: z.boolean().optional(),
  /** metode HPP untuk laba-rugi */
  metode_hpp: z.enum(["average", "fifo"]).optional(),
  /** ambang food cost sehat (%) — menu di atasnya ditandai di daftar menu */
  food_cost_maks: z.number().min(0).max(100).optional(),
}).strict();

const ModeBody = z.object({ mode: z.enum(["lite", "pro"]) }).strict();

export const companyRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const auth = c.get("auth");
    const [row] = await db
      .select(KOLOM_COMPANY)
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    if (!row) throw new HTTPException(404, { message: "Perusahaan tidak ditemukan" });
    /*
     * ANGKA PERENCANAAN USAHA hanya untuk manajemen — disaring DI SINI, di
     * batas rute, sama seperti `saringMenu`/`saringBahan`.
     *
     * PINTUNYA SENGAJA TETAP TERBUKA: kasir memanggil rute ini untuk kepala &
     * kaki struk (`kasir_models.dart` mengurai delapan medan cetak), jadi
     * menutupnya akan menghentikan pekerjaan harian. Yang ditutup ANGKANYA.
     *
     * `companyRow` sendiri TIDAK menyaring: `GET /admin/tenants/:id`
     * memanggilnya untuk panel super-admin, dan `bolehLihatBiaya(null)` —
     * peran super-admin — akan menihilkan justru bagi satu-satunya orang yang
     * memang berhak melihat seluruhnya.
     */
    return c.json(saringCompany(auth.role, companyRow(row)));
  })
  /*
   * KANAL OJOL (2026-12-11). Dibaca SEMUA peran — kasir butuh tahu kanal mana
   * yang boleh dipilih, dan membacanya di sini (bukan dari sesi login) berarti
   * GoFood yang baru dinyalakan owner langsung tampil tanpa kasir login ulang.
   * Komisinya disaring untuk peran yang tak boleh melihat angka biaya.
   */
  .get("/kanal", async (c) => {
    const auth = c.get("auth");
    const setelan = await muatSetelanKanal(db, auth.company_id!);
    return c.json(setelan.map((s) => kanalDto(auth.role, s)));
  })
  .put(
    "/kanal/:kanal",
    requireRole("owner", "admin"),
    tolakTamu,
    zValidator("param", z.object({ kanal: z.enum(["gofood", "grabfood", "shopeefood"]) })),
    zValidator("json", KanalBody),
    async (c) => {
      const auth = c.get("auth");
      const { kanal } = c.req.valid("param");
      const body = c.req.valid("json");
      await db
        .insert(kanalOjol)
        .values({
          companyId: auth.company_id!,
          kanal,
          aktif: body.aktif,
          ...(body.komisi_persen !== undefined && { komisiPersen: body.komisi_persen }),
        })
        .onConflictDoUpdate({
          target: [kanalOjol.companyId, kanalOjol.kanal],
          set: {
            aktif: body.aktif,
            ...(body.komisi_persen !== undefined && { komisiPersen: body.komisi_persen }),
            updatedAt: new Date(),
          },
        });
      const setelan = await muatSetelanKanal(db, auth.company_id!);
      return c.json(setelan.map((s) => kanalDto(auth.role, s)));
    },
  )
  // Ganti mode Lite ↔ Pro. Upgrade ke Pro memprovisikan tata lokasi baku
  // (Central Kitchen + Cabang 2 + Kantor) SEKALI — idempoten via cek CK.
  .post("/mode", requireRole("owner"), tolakTamu, zValidator("json", ModeBody), async (c) => {
    const auth = c.get("auth");
    const { mode } = c.req.valid("json");

    if (mode === "lite") {
      const aktif = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.companyId, auth.company_id!), eq(branches.isActive, true)));
      if (aktif.length > 1) {
        throw new HTTPException(400, {
          message: "Mode Lite hanya untuk 1 cabang aktif — nonaktifkan cabang lain dulu",
        });
      }
      await db
        .update(companies)
        .set({ plan: "lite", updatedAt: new Date() })
        .where(eq(companies.id, auth.company_id!));
      return c.json({ ok: true, mode: "lite", lokasi_baru: [] as string[] });
    }

    const lokasiBaru = await db.transaction(async (tx) => {
      await tx
        .update(companies)
        .set({ plan: "pro", updatedAt: new Date() })
        .where(eq(companies.id, auth.company_id!));
      const adaCk = await tx
        .select({ id: branches.id })
        .from(branches)
        .where(
          and(
            eq(branches.companyId, auth.company_id!),
            eq(branches.tipe, "central_kitchen"),
          ),
        );
      if (adaCk.length > 0) return [] as string[];
      // Tata lokasi baku Pro: cabang lama tetap jadi store pertama. CK dibuat
      // lebih dulu supaya setiap store terhubung ke SATU CK pemasoknya.
      const dibuat: string[] = [];
      const [ck] = await tx
        .insert(branches)
        .values({ companyId: auth.company_id!, nama: "Central Kitchen", tipe: "central_kitchen" })
        .onConflictDoNothing()
        .returning();
      if (ck) dibuat.push(ck.nama);
      const lokasi = [
        { nama: "Cabang 2", tipe: "store" as const, meja: true },
        { nama: "Kantor", tipe: "kantor" as const, meja: false },
      ];
      for (const l of lokasi) {
        const [b] = await tx
          .insert(branches)
          .values({
            companyId: auth.company_id!,
            nama: l.nama,
            tipe: l.tipe,
            centralKitchenId: l.tipe === "store" ? ck?.id ?? null : null,
          })
          .onConflictDoNothing()
          .returning();
        if (!b) continue; // nama sudah dipakai cabang lama — jangan duplikasi
        if (l.meja) await seedMejaDefault(tx, auth.company_id!, b.id);
        dibuat.push(b.nama);
      }
      // Store lama yang belum punya pemasok ikut terhubung ke CK baru.
      if (ck) {
        await tx
          .update(branches)
          .set({ centralKitchenId: ck.id })
          .where(
            and(
              eq(branches.companyId, auth.company_id!),
              eq(branches.tipe, "store"),
              isNull(branches.centralKitchenId),
            ),
          );
      }
      return dibuat;
    });
    return c.json({ ok: true, mode: "pro", lokasi_baru: lokasiBaru });
  })
  .patch("/", requireRole("owner", "admin"), tolakTamu, zValidator("json", PatchBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    const [row] = await db
      .update(companies)
      .set({
        ...(body.nama !== undefined && { nama: body.nama }),
        ...(body.alamat !== undefined && { alamat: body.alamat }),
        ...(body.telepon !== undefined && { telepon: body.telepon }),
        ...(body.logo_url !== undefined && { logoUrl: body.logo_url }),
        ...(body.jenis_usaha !== undefined && { jenisUsaha: body.jenis_usaha }),
        ...(body.pb1_enabled !== undefined && { pb1Enabled: body.pb1_enabled }),
        ...(body.pb1_rate !== undefined && { pb1Rate: body.pb1_rate }),
        ...(body.service_enabled !== undefined && { serviceEnabled: body.service_enabled }),
        ...(body.service_rate !== undefined && { serviceRate: body.service_rate }),
        ...(body.receipt_footer !== undefined && { receiptFooter: body.receipt_footer || null }),
        ...(body.receipt_show_alamat !== undefined && {
          receiptShowAlamat: body.receipt_show_alamat,
        }),
        ...(body.food_cost_maks !== undefined && { foodCostMaks: body.food_cost_maks }),
        ...(body.target_penjualan !== undefined && {
          targetPenjualan: body.target_penjualan,
        }),
        ...(body.blokir_jual_minus !== undefined && {
          blokirJualMinus: body.blokir_jual_minus,
        }),
        ...(body.diskon_maks_persen !== undefined && {
          diskonMaksPersen: body.diskon_maks_persen,
        }),
        ...(body.metode_hpp !== undefined && { metodeHpp: body.metode_hpp }),
        updatedAt: new Date(),
      })
      .where(eq(companies.id, auth.company_id!))
      .returning(KOLOM_COMPANY);
    return c.json(row);
  });
