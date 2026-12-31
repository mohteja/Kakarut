import { z } from "zod";

// Muat .env bila ada (Node >= 20.12) — tidak fatal jika tidak ada.
try {
  process.loadEnvFile();
} catch {
  /* .env opsional */
}

/**
 * Password super admin bila `SEED_SUPERADMIN_PASSWORD` tak diisi. Terbaca siapa
 * pun yang memegang kode ini, jadi hanya sah untuk pengembangan. Diekspor supaya
 * pemeriksa setelan membandingkan dengan nilai yang SAMA, bukan salinannya.
 */
export const PASSWORD_SUPERADMIN_BAWAAN = "SuperAdmin123!";

const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .default("postgres://postgres@127.0.0.1:5433/kakarut"),
  PORT: z.coerce.number().default(3000),
  JWT_SECRET: z.string().optional(),
  JWT_EXPIRES_IN: z.string().default("12h"),

  /** Sakelar utama rate limiting endpoint sensitif (login/lupa-password/tamu/sinkron). */
  RATE_LIMIT_ENABLED: z
    .string()
    .default("true")
    .transform((v) => v !== "false" && v !== "0"),

  /**
   * BERAPA PROXY DI DEPAN APLIKASI INI — dan karena itu, berapa entri
   * `X-Forwarded-For` di ujung KANAN yang boleh dipercaya.
   *
   * XFF ditambahi dari kiri ke kanan: tiap proxy MENAMBAHKAN alamat rekan
   * bicaranya di belakang rantai. Jadi entri paling KIRI adalah yang dikirim
   * klien sendiri — bebas diisi apa saja — sementara entri yang ditambahkan
   * proxy tepercaya kita ada di KANAN. Membaca yang kiri berarti mempercayai
   * penyerang untuk menyebutkan identitasnya sendiri.
   *
   * Nilai 1 (bawaan) cocok dengan penyebaran yang dikirim repo ini: satu
   * Traefik/Dokploy di depan aplikasi. Tambah jadi 2 bila ada CDN di depan
   * Traefik. Setel 0 bila aplikasi diekspos LANGSUNG tanpa proxy — dengan 0,
   * XFF diabaikan sepenuhnya dan yang dipakai alamat koneksi sebenarnya.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(1),

  /** jalankan migrasi database otomatis saat server start (default: aktif) */
  AUTO_MIGRATE: z
    .string()
    .default("true")
    .transform((v) => v !== "false" && v !== "0"),

  /**
   * Base URL publik aplikasi — dipakai membangun tautan email (verifikasi,
   * reset password, undangan) DAN sebagai asal KANONIK: permintaan dokumen
   * yang datang lewat alias (`www.` ↔ tanpa `www.`, `http` → `https`, atau
   * host lain di `APP_HOST_DIPERCAYA`) dialihkan 301 ke sini, supaya sesi
   * yang tersimpan di peramban (per asal) tak terbelah dua — lihat
   * `lib/host-kanonik.ts`. OPSIONAL: bila kosong, base URL diturunkan dari
   * header permintaan (proto + host) sehingga tautan mengikuti domain yang
   * dipakai pengguna, dan TAK ADA pengalihan. Set eksplisit bila perlu domain
   * kustom tetap.
   */
  APP_BASE_URL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined)),
  /**
   * Host yang BOLEH dipakai membangun tautan email, dipisah koma — untuk
   * pemasangan multi-domain yang tak bisa memaku satu `APP_BASE_URL`.
   * Host dari header yang tak ada di daftar ini diabaikan; entri PERTAMA
   * dipakai sebagai domain kanonik. Lihat `lib/base-url.ts`.
   */
  APP_HOST_DIPERCAYA: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined)),
  /** Fallback pengirim email bila SMTP belum diatur (opsional). */
  RESEND_API_KEY: z.string().optional(),

  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  R2_PUBLIC_URL: z.string().optional(),
  UPLOAD_DIR: z.string().optional(),
  /**
   * Bucket R2 khusus cadangan (backup) — TERPISAH & PRIVAT dari bucket upload
   * publik. Bila kosong, cadangan disimpan di bucket upload (R2_BUCKET) dengan
   * prefix `backups/`. Apa pun pilihannya, cadangan HANYA diunduh lewat
   * endpoint super admin (server yang meng-stream), tak pernah lewat URL publik.
   */
  R2_BACKUP_BUCKET: z.string().optional(),

  /** Pencadangan database otomatis (penjadwal saat boot). Default aktif. */
  BACKUP_ENABLED: z
    .string()
    .default("true")
    .transform((v) => v !== "false" && v !== "0"),
  /**
   * Jam LOKAL jadwal cadangan harian (0–23). Default 2 = 02:00 dini hari,
   * saat outlet tutup — ekspor penuh membebani database, jangan sampai jatuh
   * di jam ramai. Zona waktunya mengikuti tenant (lihat BACKUP_TIMEZONE).
   */
  BACKUP_HOUR: z.coerce.number().int().min(0).max(23).default(2),
  /**
   * Jam WIB (0–23) reset harian data DEMO TAMU (`lib/reset-demo.ts`): perusahaan
   * demo bersama dihapus lalu diprovisi ulang supaya pengunjung berikutnya
   * melihat demo yang bersih. Default 3 = 03:00 WIB. -1 mematikannya.
   */
  DEMO_RESET_HOUR: z.coerce.number().int().min(-1).max(23).default(3),
  /**
   * Paksa zona waktu jadwal cadangan. Kosongkan (disarankan) agar server
   * memakai zona waktu tenant TERBANYAK — cadangan jatuh saat outlet benar-
   * benar tutup, bukan saat tengah malam di zona server.
   */
  BACKUP_TIMEZONE: z.string().optional(),
  /** Retensi: jumlah cadangan sukses terakhir yang disimpan. Default 14. */
  BACKUP_KEEP: z.coerce.number().min(1).default(14),
  /**
   * Berapa HARI tanpa cadangan sukses sebelum super admin diemail. Default 2.
   *
   * Kenapa 2 dan bukan 1: penjadwal sudah punya jaring pengaman 26 jam, jadi
   * satu jadwal yang terlewat akan mengejar sendiri. Lewat dua hari artinya
   * jaring pengaman ITU SENDIRI yang tak jalan — dan itu tak akan pernah
   * memperbaiki diri sendiri.
   *
   * `0` mematikan peringatan (panel tetap menampilkan status).
   */
  BACKUP_ALERT_DAYS: z.coerce.number().int().min(0).default(2),
  /**
   * Folder cadangan saat mode penyimpanan LOKAL (R2 belum diatur). Default
   * `<uploads>/../backups`. Di kontainer, arahkan ke volume ter-mount agar
   * tidak hilang saat re-deploy.
   */
  BACKUP_DIR: z.string().optional(),

  /**
   * Alamat API TeraKuntansi untuk integrasi buku besar. KOSONG = integrasi
   * mati dan tak satu pun kejadian dikirim.
   *
   * Sengaja setelan SERVER, bukan isian pemilik usaha: kalau tujuannya bisa
   * diketik di layar, siapa pun yang memegang akun pemilik bisa mengarahkan
   * server ini mengirim kunci dan angka penjualan ke alamat pilihannya.
   * Wajib https; http hanya diterima untuk localhost (pengembangan/uji).
   */
  TERA_AKUNTANSI_URL: z
    .string()
    .optional()
    .transform((v) => v?.trim() || undefined)
    .refine(
      (v) => {
        if (!v) return true;
        try {
          const u = new URL(v);
          if (u.username || u.password || u.search || u.hash) return false;
          return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname));
        } catch {
          return false;
        }
      },
      { message: "TERA_AKUNTANSI_URL harus https://… tanpa kredensial/kueri (http hanya untuk localhost)" },
    ),
  /** Kunci induk penyegel kunci sambungan TeraKuntansi: 32 byte, base64. */
  TERA_ENCRYPTION_KEY: z.string().optional(),

  /**
   * Alamat API Fatoora (ZATCA) TERMASUK jalur lingkungannya, mis.
   * `https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal` (sandbox),
   * `…/simulation`, atau `…/core` (produksi). KOSONG = faktur ZATCA mati.
   *
   * Setelan SERVER, bukan isian pemilik usaha — alasan yang sama dengan
   * `TERA_AKUNTANSI_URL`: tujuan pengiriman faktur dan rahasia unit tak boleh
   * bisa diarahkan dari layar.
   */
  ZATCA_URL: z
    .string()
    .optional()
    .transform((v) => v?.trim().replace(/\/+$/, "") || undefined)
    .refine(
      (v) => {
        if (!v) return true;
        try {
          const u = new URL(v);
          if (u.username || u.password || u.search || u.hash) return false;
          return u.protocol === "https:" || (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname));
        } catch {
          return false;
        }
      },
      { message: "ZATCA_URL harus https://… tanpa kredensial/kueri (http hanya untuk localhost)" },
    ),
  /** Menentukan templat sertifikat di CSR; harus cocok dengan `ZATCA_URL`. */
  ZATCA_LINGKUNGAN: z.enum(["sandbox", "simulation", "production"]).default("sandbox"),
  /** Kunci induk penyegel kunci penanda & rahasia unit ZATCA: 32 byte, base64. */
  ZATCA_ENCRYPTION_KEY: z.string().optional(),

  SEED_SUPERADMIN_EMAIL: z.string().default("superadmin@kakarut.id"),
  SEED_SUPERADMIN_PASSWORD: z.string().default(PASSWORD_SUPERADMIN_BAWAAN),
  SEED_OWNER_EMAIL: z.string().default("terahokiindonesia@gmail.com"),
  SEED_OWNER_PASSWORD: z.string().default("Basooopa123!"),
  SEED_KASIR_EMAIL: z.string().default("kasir@basooopa.id"),
  SEED_KASIR_PASSWORD: z.string().default("Kasir123!"),
  SEED_DEMO_STOCK: z
    .string()
    .default("true")
    .transform((v) => v !== "false" && v !== "0"),

  /*
   * PINTU MASUK UJI (UAT): "1" mengaktifkan tautan login tanpa password/OTP
   * (lihat `lib/uat-login.ts`) MESKI NODE_ENV=production — untuk box UAT yang
   * kebetulan berjalan sebagai production. Default mati. JANGAN set di server
   * produksi sungguhan: siapa pun yang pegang tautannya masuk tanpa OTP.
   */
  UAT_LOGIN: z
    .string()
    .default("false")
    .transform((v) => v === "1" || v === "true"),
  /**
   * PENANDA LINGKUNGAN DEPLOY — satu kode, banyak tujuan (`production`,
   * `production-saudi`, `staging`). Kosong = lingkungan sungguhan (production
   * Indonesia maupun Saudi): tak ada banner, mesin pencari boleh mengindeks.
   * Diisi (mis. `STAGING`) = server uji: web menampilkan pita peringatan di
   * setiap layar, dan semua balasan membawa `noindex` supaya salinan uji tak
   * muncul di Google. Huruf/angka/spasi/tanda hubung saja, maks 24 — nilainya
   * disuntik ke `<meta>` HTML.
   */
  LABEL_LINGKUNGAN: z
    .string()
    .optional()
    .transform((v) => v?.trim() || undefined)
    .refine((v) => v === undefined || /^[A-Za-z0-9 -]{1,24}$/.test(v), {
      message: "LABEL_LINGKUNGAN hanya huruf/angka/spasi/tanda hubung, maks 24 karakter",
    }),
});

const parsed = EnvSchema.parse(process.env);

// JWT_SECRET wajib di produksi — tanpa ini siapa pun bisa memalsukan token.
if (!parsed.JWT_SECRET) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET wajib di-set di produksi (lihat .env.example)");
  }
  console.warn(
    "PERINGATAN: JWT_SECRET belum di-set — memakai secret development. JANGAN dipakai di produksi.",
  );
}

export const env = {
  ...parsed,
  JWT_SECRET: parsed.JWT_SECRET ?? "dev-secret-kakarut-hanya-development",
};

export const r2Configured = Boolean(
  env.R2_ACCOUNT_ID &&
    env.R2_ACCESS_KEY_ID &&
    env.R2_SECRET_ACCESS_KEY &&
    env.R2_BUCKET,
);
