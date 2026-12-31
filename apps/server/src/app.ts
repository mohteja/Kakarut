import { env } from "./config/env";
import { pesanMejaPublik, pesanMejaStaf } from "./modules/pesan-meja/routes";
import { ulasanLaporan, ulasanPublik } from "./modules/ulasan/routes";
import { appendFile } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { etag } from "hono/etag";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { db } from "./db/client";
import { branches } from "./db/schema";
import { getBuildId } from "./lib/build";
import { galatDataKlien, nilaiTakSah } from "./lib/pg-galat";
import { amatiProxy } from "./lib/pengamatan-proxy";
import { kunciRekam } from "./lib/rekam-balasan";
import {
  requireAuth,
  requireCompany,
  requireRole,
  requireSuperAdmin,
  type AppEnv,
} from "./middleware/auth";
import { absensiRoutes } from "./modules/absensi/routes";
import { jadwalKerjaRoutes } from "./modules/jadwal-kerja/routes";
import { catatGalat } from "./lib/error-log";
import { adminAkunRoutes } from "./modules/admin-akun/routes";
import { adminErrorLogRoutes } from "./modules/admin-error-log/routes";
import { adminSystemRoutes } from "./modules/admin-system/routes";
import { uatLoginAdminRoutes } from "./modules/uat-login/routes";
import { adminTenantsRoutes } from "./modules/admin-tenants/routes";
import { authRoutes } from "./modules/auth/routes";
import { bahanRoutes } from "./modules/bahan/routes";
import { cabangRoutes } from "./modules/branches/routes";
import { aturanKasirRoutes } from "./modules/aturan-kasir/routes";
import { companyRoutes } from "./modules/company/routes";
import { customerRoutes, memberCariRoutes } from "./modules/customer/routes";
import { piutangRoutes } from "./modules/piutang/routes";
import { reservasiRoutes } from "./modules/reservasi/routes";
import { reservasiPublik } from "./modules/reservasi/publik";
import { kategoriRoutes } from "./modules/kategori/routes";
import { kategoriBahanRoutes } from "./modules/kategori-bahan/routes";
import { perlengkapanRoutes } from "./modules/perlengkapan/routes";
import { satuanRoutes } from "./modules/satuan/routes";
import { laporanRoutes } from "./modules/laporan/routes";
import { biayaRoutes } from "./modules/biaya/routes";
import { mejaRoutes } from "./modules/meja/routes";
import { menuRoutes } from "./modules/menu/routes";
import { onboardingRoutes } from "./modules/onboarding/routes";
import { openBillRoutes } from "./modules/open-bill/routes";
import { pesananRoutes } from "./modules/pesanan/routes";
import { penjagaHrd } from "./lib/penjaga-hrd";
import { penjagaFinance } from "./lib/penjaga-finance";
import { gajiRoutes } from "./modules/gaji/routes";
import { penjualanRoutes } from "./modules/penjualan/routes";
import { setSyncApp, syncRoutes } from "./modules/sync/routes";
import { penyimpananRoutes } from "./modules/penyimpanan/routes";
import { printRoutes } from "./modules/print/routes";
import { profilRoutes } from "./modules/profil/routes";
import { pembelianRoutes, produksiRoutes } from "./modules/produksi/routes";
import { penerimaanRoutes } from "./modules/penerimaan/routes";
import { pengajuanRoutes } from "./modules/pengajuan/routes";
import { kebersihanRoutes } from "./modules/kebersihan/routes";
import { rekomendasiRoutes } from "./modules/rekomendasi/routes";
import { sampahRoutes } from "./modules/sampah/routes";
import { teraRoutes } from "./modules/tera/routes";
import { zatcaRoutes } from "./modules/zatca/routes";
import { shiftRoutes } from "./modules/shift/routes";
import { supplierRoutes } from "./modules/supplier/routes";
import { transferRoutes } from "./modules/transfer/routes";
import { stokRoutes } from "./modules/stok/routes";
import { uploadRoutes } from "./modules/upload/routes";
import { karyawanRoutes } from "./modules/users/routes";
import { getStorage } from "./modules/upload/storage";

/**
 * Batas ukuran badan permintaan.
 *
 * Tanpa ini TAK ADA batas sama sekali: satu akun yang sah — kasir pun cukup —
 * bisa mengirim `catatan` berukuran ratusan MB ke mana saja yang menerimanya
 * (penjualan, kebersihan, opname), dan seluruhnya masuk kolom `text`. Diulang,
 * ia menggelembungkan basis data penyewa lain di mesin yang sama, dan biaya
 * penyimpanan/cadangan ikut naik. Yang mengirimnya pun tak harus jahat: satu
 * klien mobile yang salah mengulang unggahan sudah cukup.
 *
 * Dua angka, bukan satu, karena dua jalurnya memang beda ukuran wajar:
 * - JSON: 2 MB. Cukup longgar untuk impor CSV bahan & `POST /bahan/bulk`
 *   yang memang mengirim ribuan baris sekaligus.
 * - Unggahan berkas: 8 MB. Rute `/upload` sudah punya pagarnya sendiri di
 *   `MAX_SIZE = 5 MB`; angka ini sengaja LEBIH BESAR supaya yang menolak tetap
 *   pesan 413 yang bisa dibaca dari rute itu, bukan pemutusan mentah di sini.
 */
const BATAS_JSON = 2 * 1024 * 1024;
const BATAS_UNGGAH = 8 * 1024 * 1024;

const tolakKebesaran = (batas: number) =>
  bodyLimit({
    maxSize: batas,
    onError: () => {
      throw new HTTPException(413, {
        message: `Data yang dikirim terlalu besar (batas ${Math.round(batas / 1024 / 1024)} MB).`,
      });
    },
  });

/**
 * SATU middleware, bukan dua `.use()` berpola jalur: di Hono semua middleware
 * yang cocok ikut berjalan, jadi memasang `/upload` lalu `*` akan membuat
 * unggahan tetap terkena batas JSON yang lebih kecil — persis kebalikan dari
 * yang dimaksud. Jalurnya `/upload` PERSIS (klien memanggil `/upload?tujuan=`),
 * jadi pola `/upload/*` pun tak akan pernah cocok.
 */
const batasBadan: MiddlewareHandler<AppEnv> = (c, next) => {
  const unggah =
    c.req.path === "/api/upload" || c.req.path.startsWith("/api/upload/");
  return tolakKebesaran(unggah ? BATAS_UNGGAH : BATAS_JSON)(c, next);
};

export function createApp() {
  const api = new Hono<AppEnv>()
    // Pagar ukuran badan — dipasang PALING AWAL supaya berlaku sebelum
    // autentikasi, parsing zod, maupun rute mana pun sempat menyentuhnya.
    .use("*", batasBadan)
    // Cacah bentuk lalu lintas yang benar-benar datang, untuk diadu dengan
    // TRUST_PROXY_HOPS di pemeriksaan setelan. `/health` DIKECUALIKAN: health
    // check kontainer memukul server langsung tanpa lewat proxy, dan saat
    // outlet tutup ia bisa jadi satu-satunya lalu lintas yang ada — cukup untuk
    // membuat pengamatan menyimpulkan "tak ada proxy" pada penyebaran yang
    // proxy-nya baik-baik saja.
    //
    // Jalurnya dicocokkan sebagai `/api/health`, BUKAN `/health`: middleware
    // ini terpasang pada sub-app yang di-mount di `/api`, dan `c.req.path`
    // memulangkan jalur PENUH permintaan. Versi pertama membandingkannya
    // dengan `/health` dan diam-diam tak mengecualikan apa pun — terbukti saat
    // 60 permintaan health check tetap terhitung dan melahirkan temuan palsu.
    .use("*", async (c, next) => {
      if (!/^\/(api\/)?health$/.test(c.req.path)) amatiProxy(c.req.header("x-forwarded-for"));
      await next();
    })
    // Tandai tiap respons API dengan build id frontend saat ini → klien tahu
    // ada versi baru (build server ≠ build tab yang dimuat) tanpa polling khusus.
    .use("*", async (c, next) => {
      await next();
      const build = getBuildId();
      if (build) c.header("X-Kakarut-Build", build);
    })
    .get("/health", async (c) => {
      await db.execute(sql`SELECT 1`);
      // Publik: hanya yang dibutuhkan klien. `build` dipakai web untuk
      // menawarkan muat ulang setelah deploy (UpdatePrompt). Mode penyimpanan
      // TIDAK lagi dibuka ke publik (laporan uji 31 Okt 2026) — panel super
      // admin membacanya dari /admin/sistem.
      return c.json({
        ok: true,
        build: getBuildId(),
      });
    })
    .route("/pesan-meja", pesanMejaPublik)
    .route("/ulasan", ulasanPublik)
    .route("/reservasi-publik", reservasiPublik)
    .route("/auth", authRoutes)
    // Onboarding + lifecycle akun (butuh login, TIDAK butuh perusahaan):
    // status, buat perusahaan sendiri, terima/tolak undangan, hapus akun.
    .route("/onboarding", onboardingRoutes)
    // Platform super-admin
    .use("/admin/*", requireAuth, requireSuperAdmin)
    .route("/admin/akun", adminAkunRoutes)
    .route("/admin/tenants", adminTenantsRoutes)
    .route("/admin/sistem", adminSystemRoutes)
    .route("/admin/error-log", adminErrorLogRoutes)
    .route("/admin/uat-login", uatLoginAdminRoutes);

  // Rute internal perusahaan (butuh membership)
  // `penjagaHrd`: peran HRD hanya ke modul personalia (lib/penjaga-hrd.ts).
  // `penjagaFinance`: peran Finance hanya ke modul keuangan (lib/penjaga-finance.ts).
  const tenant = new Hono<AppEnv>().use("*", requireAuth, requireCompany, penjagaHrd, penjagaFinance);
  // Gerbang peran owner/admin — HARUS didaftarkan sebelum route agar middleware
  // dijalankan lebih dulu. Kasir hanya butuh kasir/stok/opname/penyesuaian.
  // Produksi & pembelian: manajemen ATAU karyawan (tim) yang lokasi kerjanya
  // Central Kitchen — CK memang tempatnya memproduksi & membeli bahan.
  const izinkanManajemenAtauKaryawanCk: MiddlewareHandler<AppEnv> = async (
    c,
    next,
  ) => {
    const auth = c.get("auth");
    if (auth.role === "owner" || auth.role === "admin") return next();
    // Finance: hanya BELANJA (/pembelian), bukan produksi.
    if (auth.role === "finance" && c.req.path.startsWith("/api/pembelian")) return next();
    if (auth.role === "tim" && auth.branch_id) {
      const [b] = await db
        .select({ tipe: branches.tipe })
        .from(branches)
        .where(eq(branches.id, auth.branch_id));
      if (b?.tipe === "central_kitchen") return next();
    }
    throw new HTTPException(403, {
      message: "Khusus manajemen atau karyawan Central Kitchen",
    });
  };
  // Produksi juga terbuka untuk role KITCHEN & BAR (dua divisi produksi cabang
  // store): memproduksi bahan ber-produksi_di="cabang" DIVISINYA sendiri di
  // cabangnya — hasil masuk stok cabang itu (kitchen hanya resep divisi
  // kitchen; bar hanya divisi bar — ditegakkan di modul produksi). Keduanya
  // TIDAK mendapat /pembelian (belanja tetap urusan manajemen/CK); penempatan
  // di cabang store dijaga saat buat/ubah karyawan, dan kunci per-request
  // tetap lewat terikatCabang.
  const izinkanProduksi: MiddlewareHandler<AppEnv> = async (c, next) => {
    const auth = c.get("auth");
    if ((auth.role === "kitchen" || auth.role === "bar") && auth.branch_id)
      return next();
    return izinkanManajemenAtauKaryawanCk(c, next);
  };
  tenant.use("/produksi/*", izinkanProduksi);
  tenant.use("/pembelian/*", izinkanManajemenAtauKaryawanCk);
  tenant.use("/laporan/*", requireRole("owner", "admin", "finance"));
  tenant.use("/rekomendasi/*", requireRole("owner", "admin"));
  tenant.use("/sampah/*", requireRole("owner", "admin"));
  // Kunci sambungan = hak menulis ke buku besar: pemilik saja.
  tenant.use("/integrasi/*", requireRole("owner"));
  // Faktur ZATCA: kunci penanda tangan & arsip fiskal — pemilik saja.
  tenant.use("/zatca/*", requireRole("owner"));
  // HRD ikut mengelola karyawan; batas "tak menyentuh owner" di modulnya.
  tenant.use("/karyawan/*", requireRole("owner", "admin", "hrd"));
  tenant.use("/customer/*", requireRole("owner", "admin"));
  // Piutang member: kasir ikut (lihat & terima pelunasan); batas hanya owner/admin (per rute).
  tenant.use("/piutang/*", requireRole("owner", "admin", "cashier"));
  tenant.use("/reservasi/*", requireRole("owner", "admin", "cashier"));
  // Penggajian: owner & HRD saja — admin tidak.
  tenant.use("/gaji/*", requireRole("owner", "hrd"));
  // Transaksi POS (jual, open bill) HANYA peran kasir.
  // Owner/admin memantau lewat Riwayat/Laporan, tak meng-input transaksi.
  tenant.use("/open-bill/*", requireRole("cashier"));
  // Papan pesanan masuk: seluruh peran cabang boleh melihat; MENANDAI hanya
  // kasir/tim/kitchen/bar — owner & admin lihat saja (dijaga di modulnya,
  // `PesananLihatSaja`). Dapur (kitchen/bar) justru pengguna utamanya.
  tenant.use(
    "/pesanan/*",
    requireRole("owner", "admin", "cashier", "tim", "kitchen", "bar"),
  );
  // Shift kasir: BUKA/TUTUP hanya kasir (digerbang per-rute di modulnya), tetapi
  // owner/admin boleh MEMANTAU (aktif, riwayat, detail, /pantau semua cabang).
  // Finance hanya membaca `/shift/selisih/ringkas` (Beranda) — sisanya ditutup
  // `penjagaFinance`.
  tenant.use("/shift/*", requireRole("owner", "admin", "cashier", "finance"));
  // Absensi: semua peran boleh ABSEN SENDIRI (POST /absensi/saya) + lihat
  // ringkasan; hanya admin/kasir yang boleh STASIUN pindai (POST /absensi,
  // digerbang per-rute di modulnya). Tim, kitchen & bar ikut agar bisa absen
  // sendiri.
  tenant.use(
    "/absensi/*",
    requireRole("owner", "admin", "cashier", "tim", "kitchen", "bar", "hrd"),
  );
  // Jadwal kerja: semua peran yang absen membaca jadwalnya sendiri
  // (`GET /jadwal-kerja/saya`); menyusun hanya owner/admin/hrd — digerbang
  // per-rute di modulnya.
  tenant.use(
    "/jadwal-kerja/*",
    requireRole("owner", "admin", "cashier", "tim", "kitchen", "bar", "hrd"),
  );
  // Pengajuan cuti/libur: SEMUA peran boleh mengajukan (gerbang sama dengan
  // absensi). Yang boleh MEMUTUSKAN (ACC/tolak) hanya owner/admin/hrd — digerbang
  // inline pada PATCH di modulnya, bukan di sini.
  tenant.use(
    "/pengajuan/*",
    requireRole("owner", "admin", "cashier", "tim", "kitchen", "bar", "hrd"),
  );
  // Laporan kebersihan harian: SEMUA peran membuat laporannya masing-masing.
  // Yang boleh membaca REKAP dan mengatur master area hanya owner/admin/hrd —
  // digerbang inline pada rute terkait di modulnya, bukan di sini.
  tenant.use(
    "/kebersihan/*",
    requireRole("owner", "admin", "cashier", "tim", "kitchen", "bar", "hrd"),
  );
  // TRANSFER STOK: yang MENGIRIM hanya Central Kitchen — ditegakkan di modulnya
  // pada cabang ASAL (403 bila bukan CK), jadi bukan urusan gerbang peran ini.
  // Gerbang di sini sengaja longgar sampai kasir: semua peran cabang perlu
  // MELIHAT barang yang sedang menuju cabangnya. Mereka tetap tak bisa membuat
  // transfer — cabang mereka bukan CK, dan peran terkunci hanya boleh memakai
  // cabangnya sendiri sebagai asal.
  tenant.use(
    "/transfer-stok/*",
    requireRole("owner", "admin", "cashier", "tim", "kitchen", "bar"),
  );
  tenant
    .route("/company", companyRoutes)
    .route("/aturan-kasir", aturanKasirRoutes)
    .route("/customer", customerRoutes)
    .route("/piutang", piutangRoutes)
    .route("/reservasi", reservasiRoutes)
    .route("/cabang", cabangRoutes)
    .route("/bahan", bahanRoutes)
    .route("/kategori", kategoriRoutes)
    .route("/kategori-bahan", kategoriBahanRoutes)
    .route("/satuan", satuanRoutes)
    .route("/menu", menuRoutes)
    .route("/penjualan", penjualanRoutes)
    .route("/produksi", produksiRoutes)
    .route("/pembelian", pembelianRoutes)
    // penerimaan kiriman di toko — boleh kasir (terkunci cabangnya)
    .route("/penerimaan", penerimaanRoutes)
    .route("/supplier", supplierRoutes)
    // transfer stok antar lokasi (faktur TF-, multi bahan)
    .route("/transfer-stok", transferRoutes)
    .route("/penyimpanan", penyimpananRoutes)
    .route("/pesan-meja-staf", pesanMejaStaf)
    .route("/meja", mejaRoutes)
    .route("/open-bill", openBillRoutes)
    .route("/pesanan", pesananRoutes)
    .route("/shift", shiftRoutes)
    // Sinkron antrean offline mobile (per-perintah divalidasi seperti endpoint aslinya)
    .route("/sync", syncRoutes)
    // absensi karyawan (stasiun pindai) — hanya admin/kasir (digerbang di atas)
    .route("/absensi", absensiRoutes)
    .route("/jadwal-kerja", jadwalKerjaRoutes)
    .route("/pengajuan", pengajuanRoutes)
    // laporan kebersihan harian (buat sendiri) + rekap owner
    .route("/kebersihan", kebersihanRoutes)
    // profil akun sendiri (identitas + QR absen + ganti password) — semua peran
    .route("/profil", profilRoutes)
    // pencarian member ringan untuk autocomplete kasir — semua peran
    .route("/member-cari", memberCariRoutes)
    .route("/stok", stokRoutes)
    // perlengkapan non bahan baku (sendok, spons, sabun) — modul mandiri
    .route("/perlengkapan", perlengkapanRoutes)
    .route("/laporan/ulasan", ulasanLaporan)
    .route("/laporan", laporanRoutes)
    // biaya operasional & pemilahan kas laci — bahan laba rugi
    .route("/biaya", biayaRoutes)
    .route("/print", printRoutes)
    .route("/rekomendasi", rekomendasiRoutes)
    .route("/sampah", sampahRoutes)
    .route("/integrasi/tera", teraRoutes)
    .route("/zatca", zatcaRoutes)
    .route("/upload", uploadRoutes)
    .route("/karyawan", karyawanRoutes)
    .route("/gaji", gajiRoutes);

  api.route("/", tenant);

  const app = new Hono<AppEnv>();
  // Header keamanan HTTP (defense-in-depth) untuk SELURUH respons: API JSON,
  // aset statis, dan shell SPA. Dipasang PALING AWAL agar juga menutupi rute
  // statis yang didaftarkan belakangan (index.ts).
  //
  // CSP disetel agar KOMPATIBEL dengan SPA hasil build:
  // - script-src 'self'  → hanya bundel ber-hash milik sendiri (tanpa inline).
  // - style-src 'unsafe-inline' → Tailwind + gaya inline React/Leaflet + <style>
  //   sementara pada jalur unduh PDF (html2pdf).
  // - img-src https:/data:/blob: → ubin peta OpenStreetMap, logo dari R2, QR
  //   data-URI, dan kanvas PDF (blob).
  // - connect-src 'self' → SPA hanya memanggil API di origin yang sama.
  // Tidak memakai upgrade-insecure-requests agar dev http://localhost tak rusak.
  app.use(
    "*",
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        formAction: ["'self'"],
        // Cloudflare Web Analytics (beacon) diizinkan: tanpanya tiap halaman
        // menulis galat CSP di konsol (laporan uji 31 Okt 2026).
        scriptSrc: ["'self'", "https://static.cloudflareinsights.com"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        fontSrc: ["'self'", "data:"],
        connectSrc: ["'self'", "https://cloudflareinsights.com"],
        workerSrc: ["'self'", "blob:"],
      },
    }),
  );
  // Kompresi respons (gzip/deflate, ambang 1 KB) untuk SEMUA rute — JSON daftar
  // besar (/bahan, /stok, /produksi) maupun aset JS/CSS statis yang didaftarkan
  // belakangan (index.ts). Filter bawaan hanya menyentuh tipe kompresibel —
  // gambar/berkas yang sudah terkompresi dilewati otomatis.
  app.use("*", compress());
  app.use("*", logger());
  // SALINAN UJI TAK BOLEH TERINDEKS: server ber-`LABEL_LINGKUNGAN` (mis.
  // staging) menandai SELURUH balasan — shell, aset, API — `noindex`.
  // Production (label kosong) tak tersentuh.
  if (env.LABEL_LINGKUNGAN) {
    app.use("*", async (c, next) => {
      await next();
      c.header("X-Robots-Tag", "noindex, nofollow");
    });
  }

  /*
   * JEJAK RUTE — MATI secara bawaan, menyala hanya lewat env `JEJAK_RUTE`.
   *
   * Kenapa ia ada. Alat ukur latensi repo ini (`scripts/ukur-latensi.sh`)
   * mengukur SEBELAS jalur yang ditulis tangan, semuanya `GET`. Dari 263
   * deklarasi rute, **158 di antaranya jalur TULIS** — transaksi, kunci baris,
   * N round-trip — dan tak satu pun pernah punya angka. Dua kerusakan terparah
   * yang pernah ditemukan audit ini justru di sana: `GET /menu` 0,009 → 20,07
   * dtk saat `PUT /menu/urutan` berjalan, dan 1,47 → 0,012 dtk pada N
   * round-trip per baris.
   *
   * KENAPA DI SERVER DAN BUKAN DI SKRIPNYA. Yang dibutuhkan bukan jalur yang
   * dikirim klien (`/customer/6f3a…`) melainkan POLA rutenya (`/customer/:id`)
   * — hanya itu yang bisa dijoin dengan daftar deklarasi. Klien tak
   * mengetahuinya. Terukur: mencocokkan jalur yang disebut `verify-api.sh`
   * dengan 263 deklarasi secara statis menghasilkan **2 dari 163**, karena
   * hampir setiap jalur di skrip itu dirakit dari variabel shell. Angka
   * cakupan itu memang hanya bisa lahir saat berjalan.
   *
   * Yang ditulis cuma metode, POLA rute, status, dan milidetik — tak ada jalur
   * literal ber-UUID, tak ada badan, tak ada token. Ditulis dengan `appendFile`
   * yang tak ditunggu: alat ukur tak boleh ikut mengubah yang diukurnya.
   */
  const jejakBerkas = process.env.JEJAK_RUTE;
  if (jejakBerkas) {
    app.use("*", async (c, next) => {
      const mulai = performance.now();
      await next();
      // `routePath` adalah pola yang COCOK, sudah lengkap dengan prefiks mount
      // (`.route("/customer", …)` → `/customer/:id`). Untuk permintaan yang tak
      // cocok rute mana pun ia `/*`, dan itu memang jawaban yang benar.
      const pola = c.req.routePath;
      void appendFile(
        jejakBerkas,
        `${c.req.method}\t${pola}\t${c.res.status}\t${(performance.now() - mulai).toFixed(1)}\n`,
      ).catch(() => {});
    });
  }

  /*
   * REKAM BALASAN — MATI secara bawaan, menyala hanya lewat env `ADU_TIPE`.
   *
   * Kenapa ia ada. Pembanding "tipe nilai di kawat vs tipe di kontrak"
   * (verify-api §309/§310) mengetuk rutenya SENDIRI, jadi jangkauannya
   * terbatas pada yang bisa diketuk tanpa menulis apa pun: 108 dari 110 GET,
   * dan NOL dari 170 rute tulis (POST/PATCH/PUT/DELETE). Alat ukur yang
   * MENULIS ke basis data berhenti jadi alat ukur.
   *
   * Yang sudah mengetuk semuanya justru verify-api itu sendiri — 3.700 lengan,
   * ~8.000 permintaan, seluruh alur tulis lengkap dengan prasyaratnya. Maka
   * jalan yang benar bukan memperbesar daftar rute pembanding, melainkan
   * MENUMPANG jalan yang sudah ada: server merekam balasannya, pembanding
   * membacanya sesudahnya.
   *
   * Yang direkam POLA rutenya (bukan jalur ber-UUID), metode, status, dan
   * badan JSON-nya. Dibatasi dua arah supaya tak pernah jadi beban:
   *   · paling banyak `MAKS_REKAM_PER_RUTE` rekaman per `metode+pola+kelas` —
   *     balasan ke-101 sebuah rute tak menyatakan apa pun yang baru;
   *   · badan di atas `MAKS_BADAN_BYTE` dilewati (dicatat sebagai dilewati,
   *     bukan dibuang diam-diam).
   *
   * Hanya JSON. Aliran berkas (unduh cadangan), HTML, dan aset statis tak
   * punya bentuk untuk diadu.
   *
   * `clone()` sebelum membaca: badan balasan aliran sekali-pakai, dan alat
   * ukur yang MENGONSUMSI yang diukurnya bukan alat ukur. Ditulis dengan
   * `appendFile` yang tak ditunggu, sama seperti jejak rute di atas.
   */
  const aduBerkas = process.env.ADU_TIPE;
  if (aduBerkas) {
    const MAKS_REKAM_PER_RUTE = 2;
    const MAKS_BADAN_BYTE = 128 * 1024;
    const cacah = new Map<string, number>();
    app.use("*", async (c, next) => {
      await next();
      try {
        const tipe = c.res.headers.get("content-type") ?? "";
        if (!tipe.includes("application/json")) return;
        // Kuncinya memuat KELAS balasan — lihat `lib/rekam-balasan.ts` untuk
        // cacat terukur yang membuatnya begitu (delapan pola, di antaranya
        // `POST /api/penjualan`, bentuk suksesnya tak pernah diadu).
        const kunci = kunciRekam(c.req.method, c.req.routePath, c.res.status);
        const n = cacah.get(kunci) ?? 0;
        if (n >= MAKS_REKAM_PER_RUTE) return;
        cacah.set(kunci, n + 1);
        const salinan = c.res.clone();
        void salinan
          .text()
          .then((teks) => {
            if (teks.length > MAKS_BADAN_BYTE) {
              return appendFile(
                aduBerkas,
                JSON.stringify({ metode: c.req.method, pola: c.req.routePath, status: c.res.status, lewat: "terlalu besar" }) + "\n",
              );
            }
            return appendFile(
              aduBerkas,
              JSON.stringify({ metode: c.req.method, pola: c.req.routePath, status: c.res.status, badan: teks }) + "\n",
            );
          })
          // DITELAN DENGAN SADAR, dan alasannya sama dengan jejak rute di atas:
          // ini alat ukur yang menumpang jalur permintaan. Kegagalan menulis
          // rekaman (disk penuh, berkas terkunci) TIDAK boleh menggagalkan
          // permintaan yang sedang diukurnya. Yang kehilangan kabar bukan
          // pemakai melainkan §311, dan ia punya penjaganya sendiri: lantai
          // "pola rute terekam ≥ 250" memerah begitu rekamannya menyusut,
          // jadi telanan ini tak bisa menyembunyikan dirinya.
          .catch(() => {});
      } catch {
        // Sama, untuk jalur sinkronnya (mis. `clone()` pada badan yang sudah
        // dikonsumsi middleware lain): alat ukur tak boleh menggagalkan yang
        // diukurnya, dan lantai §311 yang menagih kalau ia diam terlalu sering.
      }
    });
  }

  // ETag + 304 untuk endpoint DAFTAR master data. Aplikasi mobile merevalidasi
  // cache-nya di latar belakang; tanpa ini tiap revalidasi menarik badan penuh
  // walau tak ada yang berubah — mahal di sinyal buruk, dan itu justru saat
  // revalidasi paling sering jalan.
  //
  // Yang dihemat HANYA byte di kabel: digest dihitung dari badan respons yang
  // sudah jadi, jadi query DB + serialisasi tetap berjalan penuh.
  //
  // Didaftarkan SETELAH compress() supaya berjalan DI DALAMNYA — digest dihitung
  // dari byte belum-terkompresi. Kalau terbalik, ETag ikut berubah mengikuti
  // level kompresi dan tak pernah cocok. (Saat respons jadi terkompresi, compress
  // melemahkan ETag jadi `W/"…"`; pencocokan If-None-Match mengabaikan awalan
  // `W/`, jadi klien ber-gzip dan tanpa-gzip sama-sama kena 304.)
  //
  // Syarat yang tidak boleh lepas: urutan JSON harus deterministik. Semua query
  // daftar di bawah ini — termasuk larik bersarang `komponen` & `branch_ids`
  // pada /menu — memakai ORDER BY dengan pemutus seri. Tanpa itu digest berubah
  // walau datanya sama, dan gejalanya menyamar jadi "data memang sering
  // berubah" sehingga sangat sulit dilacak.
  const etagDaftar = etag();
  for (const jalur of [
    "/api/menu",
    "/api/kategori",
    "/api/cabang",
    "/api/meja",
  ]) {
    app.use(jalur, async (c, next) => {
      if (c.req.method !== "GET") return next();
      await etagDaftar(c, next);
      // `private` menjaga cache bersama tak pernah menyimpan badan milik satu
      // tenant; `no-cache` mewajibkan revalidasi (bukan "jangan simpan"), yang
      // memang alur yang kita mau. Keduanya ikut terbawa pada respons 304.
      c.res.headers.set("Cache-Control", "private, no-cache");
      c.res.headers.set("Vary", "Authorization");
      // WAJIB: pasang ulang build id di SINI, di luar middleware etag.
      // Middleware itu membangun respons 304 dari nol dan hanya menyisakan
      // header tertentu — `X-Kakarut-Build` yang dipasang middleware di dalam
      // ikut terbuang. Browser lalu memakai ulang nilai LAMA dari entri
      // cache-nya, klien mengira ada versi baru padahal barusan diperbarui,
      // dan dialog "Ada pembaruan aplikasi" muncul lagi tepat setelah dimuat
      // ulang — berputar tanpa henti.
      const build = getBuildId();
      if (build) c.res.headers.set("X-Kakarut-Build", build);
    });
  }

  app.route("/api", api);
  // Suntik referensi app ke modul sync agar bisa sub-request internal ke
  // endpoint asli (Fase 2) tanpa import melingkar.
  setSyncApp(app);

  // SATU-SATUNYA pintu keluar galat API → sekaligus tempat mencatatnya ke
  // `error_logs` (panel super admin). Pencatatan TIDAK ditunggu: menulis log
  // tak boleh menambah latensi pada request yang sudah gagal, dan kegagalan
  // menulisnya tak boleh menjelma jadi kegagalan kedua (catatGalat menelan
  // galatnya sendiri). 4xx ikut dicatat — penolakan berulang sering justru
  // petunjuk pertama ada yang rusak di klien.
  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      void catatGalat(c, err.status, err);
      // Galat yang membawa `sebab` terstruktur meneruskannya ke badan respons.
      // Tanpa ini `sebab` mati di sini dan klien terpaksa mencocokkan teks
      // pesan — yang berubah kapan saja dan tak bisa diuji.
      const sebab = (err as { sebab?: string }).sebab;
      return c.json(
        { error: err.message, ...(sebab ? { sebab } : {}) },
        err.status,
      );
    }
    // Id cacat di path/query (mis. `/customer/abc`) sampai ke pembanding kolom
    // uuid dan ditolak Postgres sebagai 22P02. Itu salah input klien, jadi
    // 400 — bukan 500 yang mengaku aplikasinya rusak dan menambah baris merah
    // palsu di panel galat super admin. Tetap DICATAT (sebagai 400): 22P02
    // juga bisa lahir dari literal cacat buatan kode sendiri.
    if (nilaiTakSah(err)) {
      void catatGalat(c, 400, err);
      return c.json({ error: "Id atau nilai pada alamat tidak valid" }, 400);
    }
    // Angka yang tak muat di kolomnya (22003) juga salah data klien — dan
    // sampai ini ada, ia keluar sebagai 500 di SETIAP pintu kecuali impor
    // bahan. Terukur: `POST /penjualan` dengan tiga baris yang masing-masing
    // MUAT di kolomnya tetap 500, karena yang meluap jumlahnya. Alasannya
    // sama persis dengan 22P02 di atas, dan penanganannya juga: 400 yang bisa
    // dibaca, tetap dicatat.
    const alasanKlien = galatDataKlien(err);
    if (alasanKlien) {
      void catatGalat(c, 400, err);
      return c.json({ error: alasanKlien }, 400);
    }
    console.error(err);
    void catatGalat(c, 500, err);
    return c.json({ error: "Terjadi kesalahan pada server" }, 500);
  });

  return app;
}
