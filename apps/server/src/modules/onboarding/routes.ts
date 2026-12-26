import { tolakTamu } from "../../lib/tamu";
import { zValidator } from "../../lib/validator";
import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import {
  KODE_JENIS_USAHA,
  KODE_ZONA_WAKTU,
  NEGARA,
  PROFIL_USAHA,
  ZONA_BAWAAN,
  type OnboardingStatus,
  type UndanganDto,
} from "@kakarut/shared";
import { db } from "../../db/client";
import { kunciAntrean } from "../../lib/kunci";
import { bentrokUnikPada } from "../../lib/pg-galat";
import { branches, companies, invitations, memberships, users } from "../../db/schema";
import { requireAuth, verifikasiPassword, type AppEnv } from "../../middleware/auth";
import { buatSesi } from "../auth/session";
import { buatPerusahaanUntuk, terimaUndangan, usahaMilik } from "./service";

/**
 * PROFIL USAHA yang wajib diisi saat membuat perusahaan dari halaman welcome.
 *
 * Dulu cukup `{nama}`; kini alamat, telepon, dan jenis usaha ikut wajib —
 * alamat & telepon langsung tercetak di kepala struk, jadi perusahaan baru tak
 * lagi mencetak struk tanpa identitas. Klien lama yang masih mengirim `{nama}`
 * saja mendapat 400 yang MENYEBUT isian yang kurang (`pesanZod`).
 *
 * `timezone` hanya bisa dipilih DI SINI, sekali: sesudahnya data sudah
 * bertanggal di zona itu, dan `PATCH /company` sengaja tak menerimanya
 * (`zona-waktu-satu-suara.test.ts`).
 */
const BuatPerusahaanSchema = z
  .object({
    nama: z.string().trim().min(1, "Nama usaha wajib diisi").max(PROFIL_USAHA.namaMaks),
    jenis_usaha: z.enum(KODE_JENIS_USAHA),
    alamat: z.string().trim().min(PROFIL_USAHA.alamatMin).max(PROFIL_USAHA.alamatMaks),
    telepon: z.string().trim().regex(PROFIL_USAHA.polaTelepon),
    timezone: z.enum(KODE_ZONA_WAKTU).default(ZONA_BAWAAN),
    /**
     * Negara usaha — sama seperti zona, hanya bisa dipilih DI SINI. Nominal
     * yang tersimpan tak membawa mata uangnya, jadi mengganti negara sesudah
     * ada transaksi mengubah arti setiap angka lama.
     */
    negara: z.enum(NEGARA).default("ID"),
  })
  .strict();

/** Apakah user punya minimal satu keanggotaan AKTIF (perusahaan aktif + belum diarsip). */
async function punyaPerusahaan(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .innerJoin(companies, eq(memberships.companyId, companies.id))
    .where(
      and(
        eq(memberships.userId, userId),
        eq(companies.isActive, true),
        isNull(memberships.archivedAt),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Sudahkah pemilik inbox sendiri membuktikan alamat akun ini? Akun buatan
 * perusahaan lain (password-nya dipilih pembuatnya) belum — dan tak boleh
 * melihat atau menerima undangan atas alamat itu. Lihat `users.emailDibuktikanAt`.
 */
async function emailTerbukti(userId: string): Promise<boolean> {
  const [u] = await db
    .select({ t: users.emailDibuktikanAt })
    .from(users)
    .where(eq(users.id, userId));
  return Boolean(u?.t);
}

const PESAN_BUKTIKAN_EMAIL =
  "Buktikan dulu bahwa email ini milik Anda: keluar, lalu pakai \"Lupa password\" untuk alamat ini.";

/** Undangan pending yang ditujukan ke email user. */
async function undanganUntuk(email: string): Promise<UndanganDto[]> {
  const rows = await db
    .select({
      id: invitations.id,
      company_nama: companies.nama,
      role: invitations.role,
      cabang_nama: branches.nama,
      diundang_pada: invitations.createdAt,
    })
    .from(invitations)
    .innerJoin(companies, eq(invitations.companyId, companies.id))
    .leftJoin(branches, eq(invitations.branchId, branches.id))
    .where(
      and(
        eq(invitations.email, email),
        eq(invitations.status, "pending"),
        eq(companies.isActive, true),
      ),
    )
    .orderBy(desc(invitations.createdAt));
  return rows.map((r) => ({
    id: r.id,
    company_nama: r.company_nama,
    role: r.role,
    cabang_nama: r.cabang_nama,
    diundang_pada: r.diundang_pada.toISOString(),
  }));
}

/**
 * Onboarding user tanpa perusahaan (butuh login, TIDAK butuh perusahaan) +
 * lifecycle akun sendiri (hapus akun). Dipakai setelah daftar/login: buat
 * perusahaan sendiri ATAU terima undangan yang menunggu.
 */
export const onboardingRoutes = new Hono<AppEnv>()
  .use("*", requireAuth)
  .get("/status", async (c) => {
    const auth = c.get("auth");
    const [has, terbukti] = await Promise.all([
      punyaPerusahaan(auth.sub),
      emailTerbukti(auth.sub),
    ]);
    // Nama perusahaan & peran undangan tak diperlihatkan ke akun yang belum
    // membuktikan alamatnya.
    const undangan = terbukti ? await undanganUntuk(auth.email) : [];
    const status: OnboardingStatus = { has_company: has, email: auth.email, undangan };
    return c.json(status);
  })
  // Buat perusahaan sendiri → jadi OWNER → sesi baru diarahkan ke perusahaan itu.
  .post(
    "/perusahaan",
    tolakTamu,
    zValidator("json", BuatPerusahaanSchema),
    async (c) => {
      const auth = c.get("auth");
      if (auth.is_super_admin) {
        throw new HTTPException(403, { message: "Super admin tidak membuat perusahaan sendiri" });
      }
      /*
       * COBA ULANG bila slugnya keburu dipakai orang lain.
       *
       * `slugUnik` memilih slug dengan memeriksa dulu ("warung-kopi" bebas?"),
       * dan pemeriksaan itu punya jeda sebelum tulisannya. Dua orang yang
       * mendaftarkan usaha BERNAMA SAMA pada saat bersamaan sama-sama memilih
       * slug dasar yang sama, lalu yang kalah menabrak `companies_slug_unique`.
       * Terukur: tiga pendaftaran serentak bernama sama → 201, 500, 500.
       *
       * Yang benar di sini COBA ULANG, bukan 409 seperti `/admin/tenants`.
       * Bedanya bukan gaya: di sana slug DIKETIK super admin, jadi bentrok
       * adalah keputusan yang harus dia perbaiki. Di sini slugnya DIPILIHKAN
       * sistem dan namanya sendiri memang boleh kembar — `slugUnik` sudah
       * menjanjikan akhiran acak untuk itu. Menolak dengan 409 justru
       * mengingkari janji itu, dan yang menerimanya orang yang BARU MENDAFTAR,
       * pada tindakan pertamanya di aplikasi ini. "Warung Makan" bukan nama
       * yang jarang.
       *
       * Percobaan kedua memanggil `slugUnik` lagi dari awal: slug dasarnya kini
       * sudah terpakai oleh pemenang, jadi ia langsung turun ke akhiran acak.
       *
       * DITEMUKAN SAPUAN, BUKAN MATA: tiga pintu sekelas sudah dibereskan
       * dengan tangan lebih dulu, dan yang ini terlewat sampai
       * `penjaga-semua-pintu` menunjukkannya.
       */
      let hasil: { companyId: string; baru: boolean } | undefined;
      for (let percobaan = 0; percobaan < 3; percobaan += 1) {
        try {
          hasil = await db.transaction(async (tx) => {
            /*
             * KIRIMAN ULANG: usahanya sudah jadi, sesinya yang belum tahu.
             *
             * Koneksi yang putus sesudah transaksi selesai tetapi sebelum
             * balasannya sampai meninggalkan orangnya di halaman welcome dengan
             * token TANPA perusahaan. Tekanan kedua dulu membuat usaha KEDUA.
             * Pemiliknya mengisi data di sana, lalu login berikutnya membuka
             * yang pertama, yang kosong (4 dari 4 percobaan, 2026-12-24).
             *
             * Yang dikenali KEADAAN SESINYA, bukan kunci kiriman dan bukan
             * kesamaan isiannya: aplikasi yang dibuka ulang meminta formulirnya
             * diketik lagi dari awal, dan ponsel versi lama tak mengirim kunci.
             *
             * Sesi yang SUDAH berperusahaan tidak disentuh. Boleh tidaknya satu
             * orang punya beberapa usaha bukan diputuskan di sini.
             *
             * Kuncinya per akun: tanpa itu dua ketukan serentak sama-sama
             * melihat "belum punya", lalu sama-sama membuat.
             */
            if (!auth.company_id) {
              await kunciAntrean(tx, "buat-perusahaan", auth.sub);
              const milik = await usahaMilik(tx, auth.sub);
              if (milik) return { companyId: milik, baru: false };
            }
            const companyId = await buatPerusahaanUntuk(tx, {
              ...c.req.valid("json"),
              userId: auth.sub,
            });
            return { companyId, baru: true };
          });
          break;
        } catch (e) {
          if (percobaan < 2 && bentrokUnikPada(e, "companies_slug_unique")) continue;
          throw e;
        }
      }
      const [user] = await db.select().from(users).where(eq(users.id, auth.sub));
      return c.json(await buatSesi(user, hasil!.companyId), hasil!.baru ? 201 : 200);
    },
  )
  // Terima undangan → jadi anggota perusahaan itu → sesi baru diarahkan ke sana.
  .post("/undangan/:id/terima", async (c) => {
    const auth = c.get("auth");
    const invId = c.req.param("id");
    // undangan harus ditujukan ke email pemanggil
    const [inv] = await db
      .select({ email: invitations.email, status: invitations.status })
      .from(invitations)
      .where(eq(invitations.id, invId));
    if (!inv || inv.email !== auth.email) {
      throw new HTTPException(404, { message: "Undangan tidak ditemukan" });
    }
    if (inv.status !== "pending") {
      throw new HTTPException(400, { message: "Undangan sudah tidak berlaku" });
    }
    if (!(await emailTerbukti(auth.sub))) {
      throw new HTTPException(403, { message: PESAN_BUKTIKAN_EMAIL });
    }
    const companyId = await db.transaction((tx) => terimaUndangan(tx, invId, auth.sub));
    /*
     * null = undangannya sudah tidak `pending` saat barisnya berhasil dikunci,
     * yaitu penerimaan berbarengan yang kalah. Dibalas SAMA PERSIS dengan
     * pemeriksaan awal di atas, supaya klien tak melihat perilaku baru — dan
     * bukan dibiarkan lewat, sebab sesi tanpa `companyId` akan memulangkan
     * orang yang sebenarnya SUDAH jadi anggota ke layar "belum punya
     * perusahaan".
     */
    if (companyId === null) {
      throw new HTTPException(400, { message: "Undangan sudah tidak berlaku" });
    }
    const [user] = await db.select().from(users).where(eq(users.id, auth.sub));
    return c.json(await buatSesi(user, companyId));
  })
  // Tolak undangan (milik email pemanggil).
  .post("/undangan/:id/tolak", async (c) => {
    const auth = c.get("auth");
    const invId = c.req.param("id");
    const [inv] = await db
      .select({ email: invitations.email, status: invitations.status })
      .from(invitations)
      .where(eq(invitations.id, invId));
    if (!inv || inv.email !== auth.email) {
      throw new HTTPException(404, { message: "Undangan tidak ditemukan" });
    }
    /*
     * Syarat `pending` ikut di WHERE, bukan cuma diperiksa di atas.
     *
     * Sejak penerimaan undangan mengunci barisnya (`FOR UPDATE`), penolakan
     * yang datang bersamaan akan MENUNGGU kunci itu — lalu, tanpa syarat di
     * sini, menimpa status yang baru saja jadi `accepted`. Hasilnya jejak yang
     * saling bertentangan: membership-nya sah terbentuk, tapi undangannya
     * tercatat `revoked`.
     *
     * Dengan syaratnya, penolakan yang kalah mencocokkan NOL baris dan menjadi
     * no-op — yang memang perilaku benar: undangan yang sudah diterima tak bisa
     * ditolak lagi, dan pemanggil tetap dibalas ok seperti sebelumnya.
     */
    if (inv.status === "pending") {
      await db
        .update(invitations)
        .set({ status: "revoked" })
        .where(and(eq(invitations.id, invId), eq(invitations.status, "pending")));
    }
    return c.json({ ok: true });
  })
  // Hapus akun sendiri (SOFT delete): butuh password DAN email akun diketik
  // ulang. Diblokir bila pemanggil adalah OWNER terakhir sebuah perusahaan
  // (harus serahkan/hapus dulu).
  //
  // KETIK EMAIL (2026-10-26, permintaan pemilik): tindakan ini tak bisa
  // dibatalkan dari dalam aplikasi, jadi orangnya harus menuliskan email
  // akunnya sendiri — bukan sekadar menekan tombol merah di dialog yang
  // kebetulan terbuka. Ditegakkan di SERVER, bukan cuma di tombol: klien
  // mana pun yang melewatkannya ditolak dengan kalimat yang sama.
  .delete(
    "/akun",
    tolakTamu,
    zValidator(
      "json",
      z.object({ password: z.string(), email: z.string().trim().toLowerCase() }).strict(),
    ),
    async (c) => {
    const auth = c.get("auth");
    if (auth.is_super_admin) {
      throw new HTTPException(400, { message: "Akun super admin tidak bisa dihapus dari sini" });
    }
    const body = c.req.valid("json");
    if (body.email !== auth.email.trim().toLowerCase()) {
      throw new HTTPException(400, {
        message: "Email yang diketik tidak sama dengan email akun ini — akun tidak dihapus",
      });
    }
    await verifikasiPassword(auth.sub, body.password);

    await db.transaction(async (tx) => {
      /*
       * OWNER TERAKHIR? Diperiksa DI DALAM transaksi ini, di belakang kunci.
       *
       * Bentuk lamanya memeriksa di luar, tanpa kunci. Dua owner perusahaan yang
       * sama menghapus akunnya masing-masing pada saat bersamaan sama-sama
       * melihat "masih ada owner lain", lalu keduanya menulis — perusahaan
       * berakhir tanpa owner sama sekali, dan tak ada jalan keluar dari dalam
       * aplikasi (mengangkat owner baru sendiri ber-`requireRole("owner")`).
       * Kelas yang sama, dan kunci yang sama, dengan penjaga arsip di
       * `karyawan/:userId` — lihat catatan panjang di sana untuk angkanya.
       *
       * DIURUTKAN BERDASARKAN companyId sebelum dikunci. Seorang bisa jadi owner
       * di beberapa perusahaan; dua penghapusan yang mengunci perusahaan yang
       * sama dengan URUTAN berbeda akan saling menunggu — deadlock yang
       * dipulangkan Postgres sebagai 500. Urutan yang tetap menghapus
       * kemungkinan itu seluruhnya.
       */
      const ownerDi = await tx
        .select({ companyId: memberships.companyId, nama: companies.nama })
        .from(memberships)
        .innerJoin(companies, eq(memberships.companyId, companies.id))
        .where(
          and(
            eq(memberships.userId, auth.sub),
            eq(memberships.role, "owner"),
            isNull(memberships.archivedAt),
            eq(companies.isActive, true),
          ),
        )
        .orderBy(asc(memberships.companyId));
      for (const co of ownerDi) {
        await kunciAntrean(tx, "owner", co.companyId);
        const [{ lain }] = await tx
          .select({ lain: sql<number>`count(*)::int` })
          .from(memberships)
          .where(
            and(
              eq(memberships.companyId, co.companyId),
              eq(memberships.role, "owner"),
              isNull(memberships.archivedAt),
              ne(memberships.userId, auth.sub),
            ),
          );
        if (lain === 0) {
          throw new HTTPException(400, {
            message: `Anda owner terakhir "${co.nama}". Serahkan kepemilikan ke owner lain atau hapus perusahaan dulu sebelum menghapus akun.`,
          });
        }
      }

      // arsipkan semua keanggotaan (keluar dari perusahaan, riwayat tetap)
      await tx
        .update(memberships)
        .set({ archivedAt: new Date() })
        .where(and(eq(memberships.userId, auth.sub), isNull(memberships.archivedAt)));
      // batalkan undangan yang masih menunggu untuk email ini
      await tx
        .update(invitations)
        .set({ status: "revoked" })
        .where(and(eq(invitations.email, auth.email), eq(invitations.status, "pending")));
      // tombstone user: nonaktif + deletedAt + email di-rename agar bebas dipakai ulang
      await tx
        .update(users)
        .set({
          isActive: false,
          deletedAt: new Date(),
          email: sql`'deleted:' || ${auth.sub} || ':' || ${users.email}`,
        })
        .where(eq(users.id, auth.sub));
    });
    return c.json({ ok: true });
    },
  );
