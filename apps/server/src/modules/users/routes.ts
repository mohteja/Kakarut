import { tolakTamu } from "../../lib/tamu";
import { randomBytes } from "node:crypto";
import { zValidator } from "../../lib/validator";
import bcrypt from "bcryptjs";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type {
  KaryawanBaruResult,
  KaryawanDiundangResult,
  UserRole,
  KaryawanRow,
  KaryawanTempatDto,
  UndanganKaryawanRow,
} from "@kakarut/shared";
import { appBaseUrl } from "../../lib/base-url";
import { kunciAntrean } from "../../lib/kunci";
import { bentrokUnikPada, tanpaBentrok } from "../../lib/pg-galat";
import { db } from "../../db/client";
import {
  branches,
  companies,
  fakturLogs,
  invitations,
  memberships,
  storageLocationPetugas,
  storageLocations,
  users,
} from "../../db/schema";
import { type AppEnv } from "../../middleware/auth";
import { emailDariBody, lewatiRateLimit, rateLimit } from "../../middleware/rateLimit";
import { env } from "../../config/env";
import { kirimEmailDiam } from "../mail/service";
import { suratUndangan } from "../mail/surat";
import { isKodeKaryawanConflict, resolveKodeKaryawan } from "./service";

/**
 * BOM EMAIL LEWAT UNDANGAN — pintu ketiga yang mengirim surat ke alamat
 * SEMBARANG, dan satu-satunya yang dulu tak berpenjaga.
 *
 * `auth/routes.ts` sudah menuliskan aturannya, dua kali, dengan alasan yang
 * sama persis:
 *
 *     batasLupa          — "cegah bom email ke korban"   6 / 15 mnt
 *     batasVerifikasiKirim — "cegah bom email"           6 / 15 mnt
 *
 * `POST /karyawan/undang` mengirim surat ke alamat yang ditentukan pemanggil,
 * sama seperti keduanya, dan tak punya batas apa pun. Pra-cek "sudah ada
 * undangan pending" tak menutupnya: `DELETE /karyawan/undangan/:id` mencabut
 * undangannya, dan alamat yang sama boleh diundang lagi seketika.
 *
 * TERUKUR, bukan diperkirakan: putaran undang → batalkan → undang terhadap
 * korban yang SAMA menghasilkan 20 dari 20 surat terkirim tanpa satu pun 429,
 * sementara `/auth/forgot-password` pada server yang sama berhenti di 6.
 *
 * Ongkosnya bukan cuma mengganggu korban. Suratnya keluar lewat SMTP
 * perusahaan sendiri, jadi penyalahgunaan dari satu akun bisa membuat domain
 * pengirimnya masuk daftar hitam — dan yang ikut mati sesudah itu adalah
 * email reset password serta verifikasi SELURUH tenant.
 *
 * DUA EMBER, sebab ada dua bentuk penyalahgunaannya:
 *
 *   · per (perusahaan + alamat tujuan) — membanjiri SATU korban. Angkanya
 *     disamakan dengan `batasLupa` (6 / 15 mnt): itu bahaya yang sama persis,
 *     jadi tak ada alasan menaruh angka yang berbeda.
 *   · per perusahaan — menyapu BANYAK alamat sekaligus (korban+1@, korban+2@…),
 *     yang lolos dari ember pertama karena tiap alamatnya baru. 30 / 15 mnt:
 *     longgar untuk warung yang sedang mendaftarkan karyawannya sekaligus,
 *     tapi memupus pemakaian sebagai relai massal.
 *
 * Dikunci ke PERUSAHAAN, bukan ke IP seperti di `auth`: di sini pemanggilnya
 * sudah terautentikasi, dan identitas yang benar-benar bertanggung jawab atas
 * surat yang keluar adalah perusahaannya — bukan jaringan tempat ia kebetulan
 * duduk. IP berganti; tanggung jawabnya tidak.
 */
const rlUndang = (mw: ReturnType<typeof rateLimit>) =>
  env.RATE_LIMIT_ENABLED ? mw : lewatiRateLimit;

/** Satu korban tak boleh dibanjiri — angka & jendela sama dengan `batasLupa`. */
const batasUndangKorban = rlUndang(
  rateLimit({
    windowMs: 15 * 60_000,
    max: 6,
    key: async (c) =>
      `undang:${c.get("auth").company_id ?? "-"}:${await emailDariBody(c)}`,
    message: "Terlalu banyak undangan ke alamat ini — coba lagi beberapa menit lagi.",
  }),
);

/** …dan satu perusahaan tak boleh dipakai jadi relai ke banyak alamat. */
const batasUndangPerusahaan = rlUndang(
  rateLimit({
    windowMs: 15 * 60_000,
    max: 30,
    key: (c) => `undang-co:${c.get("auth").company_id ?? "-"}`,
    message: "Terlalu banyak undangan dikirim — coba lagi beberapa menit lagi.",
  }),
);

/**
 * Tulis undangan PENDING — dipakai `POST /karyawan/undang` dan `POST /karyawan`
 * (email yang sudah punya akun). Satu rumah untuk dua penolakannya (sudah
 * karyawan aktif / sudah diundang) supaya kedua pintu menjawab dengan kalimat
 * yang sama. Peran & cabang sudah diperiksa pemanggil.
 */
async function simpanUndangan(
  companyId: string,
  invitedBy: string,
  body: { email: string; role: UserRole; branch_id?: string | null },
): Promise<{ id: string }> {
  // sudah jadi karyawan aktif perusahaan ini?
  const [aktif] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(
      and(
        eq(memberships.companyId, companyId),
        eq(users.email, body.email),
        isNull(memberships.archivedAt),
      ),
    );
  if (aktif) {
    throw new HTTPException(409, { message: `${body.email} sudah jadi karyawan aktif` });
  }
  // sudah ada undangan pending?
  const [pending] = await db
    .select({ id: invitations.id })
    .from(invitations)
    .where(
      and(
        eq(invitations.companyId, companyId),
        eq(invitations.email, body.email),
        eq(invitations.status, "pending"),
      ),
    );
  if (pending) {
    throw new HTTPException(409, { message: `${body.email} sudah diundang (menunggu diterima)` });
  }
  // Pra-cek di atas punya jeda sebelum tulisannya; yang benar-benar menjaga
  // "satu undangan pending per email per perusahaan" adalah indeks parsial
  // `invitations_company_email_pending_uq`. Yang KALAH balapan dulu menerima
  // 23505 mentah alias 500 — pesannya kini sama persis dengan pra-ceknya.
  const [inv] = await tanpaBentrok(
    `${body.email} sudah diundang (menunggu diterima)`,
    () =>
      db
        .insert(invitations)
        .values({
          companyId: companyId,
          email: body.email,
          role: body.role,
          branchId: WAJIB_CABANG.has(body.role) ? body.branch_id : (body.branch_id ?? null),
          token: randomBytes(24).toString("hex"),
          invitedBy,
        })
        .returning({ id: invitations.id }),
    "invitations_company_email_pending_uq",
  );
  return inv;
}

const KaryawanBody = z.object({
  nama: z.string().trim().min(1),
  email: z.string().trim().toLowerCase(),
  password: z.string().min(8, "password minimal 8 karakter"),
  role: z.enum(["owner", "admin", "cashier", "tim", "kitchen", "bar", "hrd", "finance"]),
  branch_id: z.string().uuid().nullish(),
}).strict();

/** kasir, tim, kitchen & bar terikat ke satu cabang — wajib punya lokasi kerja */
const WAJIB_CABANG = new Set(["cashier", "tim", "kitchen", "bar"]);

/**
 * SIAPA BOLEH MEMBERI PERAN APA — penjaga eskalasi antarperan.
 *
 * Pintu `/karyawan/*` terbuka untuk owner, admin, dan HRD, dan dulu satu-satunya
 * batasnya "bukan owner". Dua jalan pintas lahir dari celah itu:
 *
 * - SIAPA PUN bisa mengubah PERANNYA SENDIRI: HRD mem-PATCH dirinya jadi
 *   `admin` (omzet, stok, laporan — yang sengaja ditutup `penjaga-hrd`), admin
 *   mem-PATCH dirinya jadi `hrd` (seluruh gaji & kasbon). Peran dibaca ulang
 *   dari `memberships` tiap permintaan, jadi berlaku seketika.
 * - Admin bisa MEMBUAT akun `hrd` dengan password pilihannya, atau mengganti
 *   password HRD yang ada, lalu masuk sebagai HRD — padahal penggajian
 *   ditutup untuk admin (`app.ts`: "admin tidak").
 *
 * Karena itu, selain owner: peran sendiri tak bisa diubah, dan admin tak
 * menyentuh akun HRD maupun memberi peran HRD.
 */
function pastikanBolehAturPeran(
  auth: { role: string | null; sub: string },
  target: { userId?: string; peranLama?: string | null },
  peranBaru: string | undefined,
) {
  if (auth.role === "owner") return;
  if (
    target.userId === auth.sub &&
    peranBaru !== undefined &&
    peranBaru !== target.peranLama
  ) {
    throw new HTTPException(403, { message: "Peran sendiri hanya bisa diubah owner" });
  }
  if (auth.role === "admin" && (peranBaru === "hrd" || target.peranLama === "hrd")) {
    throw new HTTPException(403, { message: "Akun & peran HRD hanya diatur owner" });
  }
  /*
   * HRD = PERSONALIA STAF LANTAI (keputusan pemilik 2026-12-12). HRD yang
   * boleh membuat akun admin/finance dengan password pilihannya bisa masuk
   * sebagai akun itu dan membuka omzet — persis yang ditutup `penjaga-hrd`.
   * Akun admin/finance/HRD lain diatur owner; profilnya sendiri tetap boleh.
   */
  if (auth.role === "hrd") {
    const bukanStaf = (r: string | null | undefined) => r != null && !WAJIB_CABANG.has(r);
    const diriSendiri = target.userId === auth.sub;
    if (bukanStaf(peranBaru) && !(diriSendiri && peranBaru === target.peranLama)) {
      throw new HTTPException(403, { message: "HRD hanya mengatur akun kasir, tim, kitchen & bar" });
    }
    if (!diriSendiri && bukanStaf(target.peranLama)) {
      throw new HTTPException(403, { message: "HRD hanya mengatur akun kasir, tim, kitchen & bar" });
    }
  }
}

/** Undang karyawan via email (alur "menunggu diundang" — tanpa buat password). */
const UndangBody = z.object({
  email: z.string().trim().toLowerCase().email("Email tidak valid"),
  role: z.enum(["owner", "admin", "cashier", "tim", "kitchen", "bar", "hrd", "finance"]),
  branch_id: z.string().uuid().nullish(),
}).strict();

const PatchKaryawanBody = z.object({
  nama: z.string().trim().min(1).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  role: z.enum(["owner", "admin", "cashier", "tim", "kitchen", "bar", "hrd", "finance"]).optional(),
  branch_id: z.string().uuid().nullish().optional(),
  is_active: z.boolean().optional(),
  password: z.string().min(8).optional(),
  /** true = arsipkan (keluar dari daftar, riwayat tetap); false = pulihkan */
  arsip: z.boolean().optional(),
}).strict();

async function pastikanCabangMilikPerusahaan(branchId: string, companyId: string) {
  const [b] = await db
    .select({ id: branches.id, tipe: branches.tipe })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.companyId, companyId)));
  if (!b) throw new HTTPException(400, { message: "Cabang tidak valid" });
  return b;
}

/**
 * Central Kitchen hanya punya SATU peran lapangan: karyawan (tim) — kasir
 * tidak berjualan di dapur produksi. Kitchen & Bar (divisi produksi cabang)
 * sebaliknya: HANYA untuk cabang store — di CK sudah ada tim, di kantor tak
 * ada dapur/bar.
 */
function pastikanPeranCocokCabang(role: string, tipe: string) {
  if (role === "cashier" && tipe === "central_kitchen") {
    throw new HTTPException(400, {
      message: "Central Kitchen hanya menerima peran Karyawan — bukan kasir",
    });
  }
  if ((role === "kitchen" || role === "bar") && tipe !== "store") {
    throw new HTTPException(400, {
      message: `Peran ${role === "bar" ? "Bar" : "Kitchen"} hanya untuk cabang toko (store)`,
    });
  }
}

/**
 * SATU-SATUNYA PERAKIT baris karyawan untuk kawat.
 *
 * Sampai 2026-09-10 tak ada: `GET /karyawan` memulangkan hasil `select` apa
 * adanya lewat `c.json(rows)`, jadi bentuknya ditentukan daftar kolom dan
 * tak dinyatakan di mana pun. Terukur hari itu, dan angkanya yang membuat
 * perakit ini ada: kunci ke-10 yang disuntikkan ke `select` di bawah lolos
 * `npm run typecheck`, LOLOS 3.087 uji, dan LOLOS 3.620 lengan verify-api —
 * nol penjaga berubah warna. Sementara itu web mengetik bentuk yang sama tiga
 * kali dengan lebar 9/7/4, dan ponsel merawat cerminnya dengan tangan.
 *
 * `archived_at` DITERJEMAHKAN di sini, tidak dibiarkan lewat: kolomnya
 * `timestamp` (Drizzle → `Date | null`) sementara yang sampai ke kawat ISO
 * string. Membiarkannya lewat membuat tipe yang tertulis di kontrak berbohong
 * tentang apa yang dikirim — persis cacat yang anotasi `CompanyRow` temukan
 * pada `planExpiresAt` (vena #99).
 */
export function karyawanRow(row: {
  user_id: string;
  nama: string;
  email: string;
  is_active: boolean;
  role: KaryawanRow["role"];
  branch_id: string | null;
  cabang: string | null;
  employee_code: string | null;
  archived_at: Date | null;
}): KaryawanRow {
  return {
    user_id: row.user_id,
    nama: row.nama,
    email: row.email,
    is_active: row.is_active,
    role: row.role,
    branch_id: row.branch_id,
    cabang: row.cabang,
    employee_code: row.employee_code,
    archived_at: row.archived_at === null ? null : row.archived_at.toISOString(),
  };
}

export const karyawanRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const auth = c.get("auth");
    // default = karyawan berjalan; ?arsip=true = yang sudah diarsipkan (keluar)
    const lihatArsip = c.req.query("arsip") === "true";
    const rows = await db
      .select({
        user_id: users.id,
        nama: users.nama,
        email: users.email,
        is_active: users.isActive,
        role: memberships.role,
        branch_id: memberships.branchId,
        cabang: branches.nama,
        employee_code: memberships.employeeCode,
        archived_at: memberships.archivedAt,
      })
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .leftJoin(branches, eq(memberships.branchId, branches.id))
      .where(
        and(
          eq(memberships.companyId, auth.company_id!),
          lihatArsip ? isNotNull(memberships.archivedAt) : isNull(memberships.archivedAt),
        ),
      );
    return c.json(rows.map(karyawanRow));
  })
  .post("/", tolakTamu, zValidator("json", KaryawanBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    if (body.role === "owner" && auth.role !== "owner") {
      throw new HTTPException(403, { message: "Hanya owner yang boleh menambah owner" });
    }
    pastikanBolehAturPeran(auth, {}, body.role);
    if (WAJIB_CABANG.has(body.role)) {
      if (!body.branch_id) {
        throw new HTTPException(400, { message: "Kasir/Tim/Kitchen/Bar wajib punya cabang" });
      }
      const cb = await pastikanCabangMilikPerusahaan(body.branch_id, auth.company_id!);
      pastikanPeranCocokCabang(body.role, cb.tipe);
    }
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, body.email));
    if (existing) {
      /*
       * EMAIL SUDAH PUNYA AKUN → UNDANG, bukan 409.
       *
       * Orang yang mendaftar sendiri lalu memilih "tunggu diundang" di halaman
       * welcome sudah punya akun dan password-nya sendiri. Dulu owner yang
       * mengetik emailnya di "Tambah karyawan" menerima 409 "sudah terdaftar"
       * — buntu, padahal maksudnya jelas. Kini jadi undangan pending dengan
       * peran & cabang yang sama; orangnya tinggal menekan Terima (halaman
       * welcome menyegarkan dirinya sendiri). Password yang diketik owner
       * DIABAIKAN: akun itu milik orangnya, bukan milik perusahaan.
       *
       * Tanpa surel: yang menunggu sudah memandangi halaman welcome-nya, dan
       * pintu ini tak berpagar laju seperti `/undang` — jadi ia tak boleh
       * menjadi relai surat.
       */
      const inv = await simpanUndangan(auth.company_id!, auth.sub, body);
      const diundang: KaryawanDiundangResult = { diundang: true, id: inv.id, email: body.email, role: body.role };
      return c.json(diundang, 200);
    }
    // Retry bila kode karyawan bentrok: generate kode membaca snapshot, jadi dua
    // pembuatan bersamaan dgn inisial sama bisa memilih kode yang sama → coba
    // ulang (resolveKodeKaryawan membaca ulang & menomori BS2, dst.).
    const passwordHash = bcrypt.hashSync(body.password, 10);
    let result: KaryawanBaruResult | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        result = await db.transaction(async (tx) => {
          const [user] = await tx
            .insert(users)
            // Dibuat oleh owner/admin → langsung terverifikasi (boleh login).
            .values({ email: body.email, passwordHash, nama: body.nama, emailVerifiedAt: new Date() })
            .returning();
          // kode karyawan otomatis (ID cepat absensi via ketik/scan QR): 8 digit acak, unik per perusahaan
          const employeeCode = await resolveKodeKaryawan(tx, auth.company_id!);
          await tx.insert(memberships).values({
            userId: user.id,
            companyId: auth.company_id!,
            role: body.role,
            branchId: WAJIB_CABANG.has(body.role) ? body.branch_id : (body.branch_id ?? null),
            employeeCode,
          });
          return { user_id: user.id, email: user.email, nama: user.nama, role: body.role, employee_code: employeeCode };
        });
        break;
      } catch (e) {
        if (attempt < 2 && isKodeKaryawanConflict(e)) continue;
        /*
         * Email kembar yang LOLOS pra-cek karena balapan.
         *
         * Pra-cek di atas selalu punya jeda sebelum tulisannya; yang benar-benar
         * menjaga keunikan email adalah `users_email_unique`. Tanpa terjemahan
         * ini, yang KALAH balapan menerima 23505 mentah alias 500 — satu
         * situasi, tiga jawaban berbeda tergantung timing. Terukur dengan tiga
         * permintaan serentak beremail sama: 201, 409, dan 500.
         *
         * 500 bukan cuma pesan yang salah. Ia tercatat sebagai galat SERVER di
         * panel, dan di web memicu overlay "server sedang diperbarui" — aplikasi
         * terlihat tumbang gara-gara dua admin menambahkan karyawan yang sama.
         *
         * Pesannya SAMA PERSIS dengan pra-ceknya, supaya klien tak perlu tahu
         * jalur mana yang menolaknya.
         */
        if (bentrokUnikPada(e, "users_email_unique")) {
          throw new HTTPException(409, { message: `Email ${body.email} sudah terdaftar` });
        }
        throw e;
      }
    }
    return c.json(result!, 201);
  })
  /**
   * UNDANG karyawan via email (alur "menunggu diundang"): buat undangan
   * PENDING. Saat email itu daftar / login lalu menerima, membership otomatis
   * dibuat. Tak perlu set password (mereka set sendiri saat daftar).
   */
  .post(
    "/undang",
    tolakTamu,
    batasUndangKorban,
    batasUndangPerusahaan,
    zValidator("json", UndangBody),
    async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    if (body.role === "owner" && auth.role !== "owner") {
      throw new HTTPException(403, { message: "Hanya owner yang boleh mengundang owner" });
    }
    pastikanBolehAturPeran(auth, {}, body.role);
    if (WAJIB_CABANG.has(body.role)) {
      if (!body.branch_id) {
        throw new HTTPException(400, { message: "Kasir/Tim/Kitchen/Bar wajib punya cabang" });
      }
      const cb = await pastikanCabangMilikPerusahaan(body.branch_id, auth.company_id!);
      pastikanPeranCocokCabang(body.role, cb.tipe);
    }
    const inv = await simpanUndangan(auth.company_id!, auth.sub, body);
    // Email undangan (best-effort — jangan gagalkan bila email belum diatur).
    try {
      const [co] = await db
        .select({ nama: companies.nama })
        .from(companies)
        .where(eq(companies.id, auth.company_id!));
      const url = `${appBaseUrl(c)}/daftar`;
      await kirimEmailDiam(
        {
          to: body.email,
          // `subject` sengaja TIDAK dilolos: ia teks biasa, bukan HTML — dan
          // transport (nodemailer/Resend) sudah menyandikan headernya.
          subject: `Undangan bergabung ${co?.nama ?? "perusahaan"} di Terakasir`,
          html: suratUndangan(co?.nama ?? "sebuah perusahaan", url),
        },
        "undangan-karyawan",
      );
    } catch (e) {
      /*
       * Yang masih bisa mendarat di sini BUKAN kegagalan kirim — itu sudah
       * diurus `kirimEmailDiam`, yang tak melempar. Yang tersisa cuma
       * kegagalan MENYIAPKAN suratnya (mis. membaca nama perusahaan). Sama
       * seperti sebelumnya, ia tak boleh menggagalkan undangan yang barisnya
       * sudah tersimpan; berbeda dari sebelumnya, ia juga tak boleh diam.
       */
      console.error(
        "EMAIL GAGAL [undangan-karyawan] — suratnya tak sempat disusun:",
        e instanceof Error ? e.message : String(e),
      );
    }
      return c.json({ id: inv.id, email: body.email, role: body.role }, 201);
    },
  )
  /** Daftar undangan PENDING perusahaan (yang belum diterima). */
  .get("/undangan", async (c) => {
    const auth = c.get("auth");
    const rows = await db
      .select({
        id: invitations.id,
        email: invitations.email,
        role: invitations.role,
        cabang_nama: branches.nama,
        status: invitations.status,
        diundang_pada: invitations.createdAt,
      })
      .from(invitations)
      .leftJoin(branches, eq(invitations.branchId, branches.id))
      .where(
        and(eq(invitations.companyId, auth.company_id!), eq(invitations.status, "pending")),
      )
      .orderBy(desc(invitations.createdAt));
    const dto: UndanganKaryawanRow[] = rows.map((r) => ({
      id: r.id,
      email: r.email,
      role: r.role,
      cabang_nama: r.cabang_nama,
      status: r.status,
      diundang_pada: r.diundang_pada.toISOString(),
    }));
    return c.json(dto);
  })
  /** Batalkan undangan pending. */
  .delete("/undangan/:id", tolakTamu, async (c) => {
    const auth = c.get("auth");
    const [row] = await db
      .update(invitations)
      .set({ status: "revoked" })
      .where(
        and(
          eq(invitations.id, c.req.param("id")),
          eq(invitations.companyId, auth.company_id!),
          eq(invitations.status, "pending"),
        ),
      )
      .returning({ id: invitations.id });
    if (!row) throw new HTTPException(404, { message: "Undangan tidak ditemukan" });
    return c.json({ ok: true });
  })
  /**
   * Riwayat KEGIATAN satu karyawan: semua log faktur yang ia lakukan (buat
   * faktur, ubah tahap, konfirmasi, penerimaan) — pelacakan per orang.
   */
  .get("/:userId/aktivitas", async (c) => {
    const auth = c.get("auth");
    const userId = c.req.param("userId");
    const rows = await db
      .select({
        id: fakturLogs.id,
        jalur: fakturLogs.jalur,
        aksi: fakturLogs.aksi,
        detail: fakturLogs.detail,
        cabang: branches.nama,
        faktur_id: fakturLogs.fakturId,
        waktu: fakturLogs.waktu,
      })
      .from(fakturLogs)
      .leftJoin(branches, eq(fakturLogs.branchId, branches.id))
      .where(and(eq(fakturLogs.companyId, auth.company_id!), eq(fakturLogs.userId, userId)))
      .orderBy(desc(fakturLogs.waktu), desc(fakturLogs.id))
      .limit(100);
    return c.json({ rows });
  })
  /**
   * Tempat penyimpanan yang jadi tugas SO karyawan ini (petugas opname).
   * Dipakai halaman Karyawan untuk menugaskan tempat SO per karyawan.
   * `tersedia` = semua tempat aktif di CABANG karyawan; `assigned` = yang
   * sedang ditugaskan. Karyawan tanpa cabang (owner/admin) tak punya tempat.
   */
  .get("/:userId/tempat", async (c) => {
    const auth = c.get("auth");
    const userId = c.req.param("userId");
    const [member] = await db
      .select({ branchId: memberships.branchId })
      .from(memberships)
      .where(and(eq(memberships.userId, userId), eq(memberships.companyId, auth.company_id!)));
    if (!member) throw new HTTPException(404, { message: "Karyawan tidak ditemukan" });
    if (!member.branchId) return c.json({ assigned: [], tersedia: [] } satisfies KaryawanTempatDto);
    const tersedia = await db
      .select({ id: storageLocations.id, nama: storageLocations.nama })
      .from(storageLocations)
      .where(
        and(
          eq(storageLocations.companyId, auth.company_id!),
          eq(storageLocations.branchId, member.branchId),
          eq(storageLocations.isActive, true),
        ),
      )
      .orderBy(asc(storageLocations.nama));
    const tersediaIds = new Set(tersedia.map((t) => t.id));
    const rows = await db
      .select({ locId: storageLocationPetugas.storageLocationId })
      .from(storageLocationPetugas)
      .where(
        and(
          eq(storageLocationPetugas.companyId, auth.company_id!),
          eq(storageLocationPetugas.userId, userId),
        ),
      );
    const assigned = rows.map((r) => r.locId).filter((id) => tersediaIds.has(id));
    return c.json({ assigned, tersedia } satisfies KaryawanTempatDto);
  })
  /**
   * Ganti seluruh penugasan tempat SO karyawan (dalam cabangnya). Menulis ke
   * tabel yang sama dengan PUT /penyimpanan/:id/petugas → konsisten dua arah.
   * Hanya menyentuh tempat di cabang karyawan (tak mengganggu cabang lain).
   */
  .put(
    "/:userId/tempat",
    tolakTamu,
    zValidator("json", z.object({ tempat_ids: z.array(z.string().uuid()).max(2000) }).strict()),
    async (c) => {
      const auth = c.get("auth");
      const userId = c.req.param("userId");
      const body = c.req.valid("json");
      const [member] = await db
        .select({ branchId: memberships.branchId, archivedAt: memberships.archivedAt })
        .from(memberships)
        .where(and(eq(memberships.userId, userId), eq(memberships.companyId, auth.company_id!)));
      if (!member) throw new HTTPException(404, { message: "Karyawan tidak ditemukan" });
      /*
       * MEMBERI tugas kepada karyawan yang sudah keluar ditolak; MENGOSONGKAN
       * daftarnya tidak.
       *
       * Mengarsipkan karyawan TIDAK menghapus penugasan tempat SO-nya, dan
       * pintu inilah satu-satunya cara membersihkannya dari sisi karyawan.
       * Menolak seluruh permintaan akan mengunci penugasan orang yang sudah
       * berhenti di sana selamanya — pengetatan yang menciptakan keadaan buntu
       * bukan pengetatan, ia bug kedua.
       */
      if (member.archivedAt && body.tempat_ids.length > 0) {
        throw new HTTPException(400, {
          message: "Karyawan sudah diarsipkan (keluar) — tak bisa ditugaskan tempat SO",
        });
      }
      if (!member.branchId) {
        throw new HTTPException(400, {
          message: "Karyawan tanpa cabang tak bisa ditugaskan tempat SO",
        });
      }
      // Lingkup penugasan yang boleh diganti = tempat AKTIF di cabang karyawan.
      // Sama persis dengan yang ditampilkan GET (tersedia aktif) agar simetris:
      // penugasan pada tempat nonaktif (tak tampak di modal) tak ikut terhapus.
      const lokasiCabang = await db
        .select({ id: storageLocations.id })
        .from(storageLocations)
        .where(
          and(
            eq(storageLocations.companyId, auth.company_id!),
            eq(storageLocations.branchId, member.branchId),
            eq(storageLocations.isActive, true),
          ),
        );
      const idCabang = new Set(lokasiCabang.map((l) => l.id));
      const uniqueIds = [...new Set(body.tempat_ids)];
      for (const id of uniqueIds) {
        if (!idCabang.has(id)) {
          throw new HTTPException(400, { message: "Ada tempat di luar cabang karyawan" });
        }
      }
      await db.transaction(async (tx) => {
        // Sisi KARYAWAN dari tabel yang sama; sisi TEMPAT ada di
        // `PUT /penyimpanan/:id/petugas`. Kuncinya HARUS sama persis di kedua
        // sisi — alasan lengkapnya ditulis di sana.
        await kunciAntrean(tx, "petugas-tempat", auth.company_id!);
        if (idCabang.size > 0) {
          await tx
            .delete(storageLocationPetugas)
            .where(
              and(
                eq(storageLocationPetugas.companyId, auth.company_id!),
                eq(storageLocationPetugas.userId, userId),
                inArray(storageLocationPetugas.storageLocationId, [...idCabang]),
              ),
            );
        }
        if (uniqueIds.length > 0) {
          await tx.insert(storageLocationPetugas).values(
            uniqueIds.map((tid) => ({
              companyId: auth.company_id!,
              storageLocationId: tid,
              userId,
            })),
          );
        }
      });
      return c.json({ ok: true, assigned: uniqueIds });
    },
  )
  .patch("/:userId", tolakTamu, zValidator("json", PatchKaryawanBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    const userId = c.req.param("userId");

    const [member] = await db
      .select()
      .from(memberships)
      .where(
        and(eq(memberships.userId, userId), eq(memberships.companyId, auth.company_id!)),
      );
    if (!member) throw new HTTPException(404, { message: "Karyawan tidak ditemukan" });

    // Guard hierarki: admin tidak boleh menyentuh akun owner ataupun
    // memberikan peran owner (mencegah eskalasi privilese).
    if (auth.role !== "owner") {
      if (member.role === "owner") {
        throw new HTTPException(403, { message: "Hanya owner yang boleh mengubah akun owner" });
      }
      if (body.role === "owner") {
        throw new HTTPException(403, { message: "Hanya owner yang boleh memberi peran owner" });
      }
    }
    pastikanBolehAturPeran(auth, { userId, peranLama: member.role }, body.role);

    // Guard lintas-perusahaan: identitas login (email/password) & status aktif
    // ada di baris `users` GLOBAL yang dibagi ke SEMUA keanggotaan orang ini.
    // Bila target masih AKTIF di perusahaan LAIN, mengubah kredensial/menonaktifkan
    // dari sini akan merembet ke sana (ambil-alih akun / kunci lintas-tenant).
    // Perubahan yang scoped ke keanggotaan ini (peran/cabang/keluarkan dari
    // perusahaan ini) tetap boleh — hanya tulisan ke baris global yang dijaga.
    const aktifDiPerusahaanLain = await db
      .select({ id: memberships.id })
      .from(memberships)
      .innerJoin(companies, eq(memberships.companyId, companies.id))
      .where(
        and(
          eq(memberships.userId, userId),
          ne(memberships.companyId, auth.company_id!),
          isNull(memberships.archivedAt),
          eq(companies.isActive, true),
        ),
      )
      .limit(1);
    const lintasPerusahaan = aktifDiPerusahaanLain.length > 0;
    if (lintasPerusahaan) {
      if (body.password) {
        throw new HTTPException(403, {
          message:
            "Akun ini juga aktif di perusahaan lain — password hanya bisa diubah oleh pemilik akunnya sendiri.",
        });
      }
      if (body.email !== undefined) {
        const [u] = await db
          .select({ email: users.email })
          .from(users)
          .where(eq(users.id, userId));
        if (u && u.email !== body.email) {
          throw new HTTPException(403, {
            message:
              "Akun ini juga aktif di perusahaan lain — email login tidak bisa diubah dari sini.",
          });
        }
      }
    }

    // NONAKTIF = ARSIP (satu status): menonaktifkan berarti masuk arsip,
    // memulihkan dari arsip berarti aktif kembali.
    const arsipEfektif =
      body.arsip ?? (body.is_active !== undefined ? !body.is_active : undefined);
    const aktifEfektif =
      body.is_active ?? (body.arsip !== undefined ? !body.arsip : undefined);
    // Status aktif GLOBAL hanya ditulis bila akun tak aktif di perusahaan lain —
    // arsip di perusahaan ini tetap berlaku (via memberships.archivedAt), tetapi
    // tak boleh menonaktifkan login orang tsb di perusahaan lain.
    const aktifGlobal = lintasPerusahaan ? undefined : aktifEfektif;

    // Jangan mengunci diri sendiri: nonaktif/arsip akun sendiri ditolak.
    if (userId === auth.sub && arsipEfektif === true) {
      throw new HTTPException(400, {
        message: "Tidak bisa menonaktifkan/mengarsipkan akun sendiri",
      });
    }
    const targetRole = body.role ?? member.role;
    const targetBranch =
      body.branch_id !== undefined ? body.branch_id : member.branchId;
    if (WAJIB_CABANG.has(targetRole) && !targetBranch) {
      throw new HTTPException(400, { message: "Kasir/Tim/Kitchen/Bar wajib punya cabang" });
    }
    if (targetBranch) {
      const cb = await pastikanCabangMilikPerusahaan(targetBranch, auth.company_id!);
      pastikanPeranCocokCabang(targetRole, cb.tipe);
    }

    // Email = identitas login lintas perusahaan → wajib unik global.
    if (body.email !== undefined) {
      const [bentrok] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, body.email));
      if (bentrok && bentrok.id !== userId) {
        throw new HTTPException(409, { message: `Email ${body.email} sudah terdaftar` });
      }
    }

    await db.transaction(async (tx) => {
      /*
       * PERUSAHAAN TIDAK BOLEH KEHILANGAN OWNER TERAKHIR — dan pemeriksaannya
       * harus DI DALAM transaksi ini, di belakang kunci.
       *
       * Bentuk lamanya memeriksa di luar transaksi, tanpa kunci apa pun. Dua
       * owner yang saling mengarsipkan pada saat yang sama sama-sama melihat
       * "masih ada owner lain" — sebab masing-masing melihat LAWANNYA masih
       * aktif — lalu keduanya menulis. TERUKUR: enam ronde, enam-enamnya
       * berakhir dengan NOL owner aktif; kedua permintaan dibalas 200.
       *
       * Akibatnya perusahaan terkunci dari fungsi ber-`requireRole("owner")` —
       * termasuk MENGANGKAT OWNER BARU. Tak ada jalan keluar dari dalam
       * aplikasi; hanya super admin yang bisa memulihkannya.
       *
       * Jalur berurutan memang sudah aman (yang kedua dibalas 401 karena
       * sesinya dicabut), jadi cacat ini TIDAK terlihat dari uji yang menunggu
       * balasan sebelum mengirim berikutnya — persis alasan §214 menembakkan
       * keduanya bersamaan.
       *
       * Kuncinya per PERUSAHAAN, bukan per baris: yang dijaga jumlah owner
       * seluruh perusahaan, dan `FOR UPDATE` atas baris lawan justru mengundang
       * deadlock (A memegang baris B sambil menunggu baris A, dan sebaliknya).
       */
      /*
       * DUA PINTU KE INVARIAN YANG SAMA, dan yang lama cuma menjaga satu.
       *
       * Mengarsipkan owner memang menghilangkan satu owner — tapi MENURUNKAN
       * PERANNYA juga. Penjaga lama hanya melihat `arsip`, jadi owner terakhir
       * bisa mengubah perannya sendiri jadi `admin` dan lolos: 200, dan
       * perusahaan berakhir tanpa owner. Tak butuh balapan sama sekali, cukup
       * satu klik — terukur berurutan: owner 2 → turunkan satu → 1 → turunkan
       * diri sendiri → 0.
       *
       * Yang dijaga karena itu bukan "apakah ini pengarsipan", melainkan
       * "apakah perubahan ini MENGHAPUS owner terakhir".
       */
      const kehilanganOwner =
        member.role === "owner" && (arsipEfektif === true || targetRole !== "owner");
      if (kehilanganOwner) {
        await kunciAntrean(tx, "owner", auth.company_id!);
        const ownerLain = await tx
          .select({ id: memberships.id })
          .from(memberships)
          .where(
            and(
              eq(memberships.companyId, auth.company_id!),
              eq(memberships.role, "owner"),
              isNull(memberships.archivedAt),
              ne(memberships.userId, userId),
            ),
          );
        if (ownerLain.length === 0) {
          throw new HTTPException(400, {
            message:
              arsipEfektif === true
                ? "Tidak bisa mengarsipkan owner terakhir perusahaan"
                : "Tidak bisa menurunkan peran owner terakhir perusahaan",
          });
        }
      }
      if (body.role !== undefined || body.branch_id !== undefined || arsipEfektif !== undefined) {
        await tx
          .update(memberships)
          .set({
            role: targetRole,
            branchId: targetBranch ?? null,
            ...(arsipEfektif !== undefined && {
              archivedAt: arsipEfektif ? new Date() : null,
            }),
          })
          .where(eq(memberships.id, member.id));
      }
      if (
        body.nama !== undefined ||
        body.email !== undefined ||
        aktifGlobal !== undefined ||
        body.password
      ) {
        await tx
          .update(users)
          .set({
            ...(body.nama !== undefined && { nama: body.nama }),
            ...(body.email !== undefined && {
              email: body.email,
              // Alamat yang DIGANTI perusahaan belum dibuktikan pemilik inbox-nya.
              emailDibuktikanAt: sql`case when ${users.email} = ${body.email} then ${users.emailDibuktikanAt} else null end`,
            }),
            ...(aktifGlobal !== undefined && { isActive: aktifGlobal }),
            ...(body.password && {
              passwordHash: bcrypt.hashSync(body.password, 10),
              // Reset password oleh admin → cabut semua sesi karyawan (token lama batal).
              tokenVersion: sql`${users.tokenVersion} + 1`,
              // Perusahaan kini tahu passwordnya → akun ini tak lagi bukti
              // kepemilikan email (lihat `users.emailDibuktikanAt`).
              emailDibuktikanAt: null,
            }),
          })
          .where(eq(users.id, userId));
      }
    });
    return c.json({ ok: true });
  });
