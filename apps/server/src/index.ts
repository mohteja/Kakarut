import { jadwalkanQris } from "./modules/qris/service";
import { jadwalkanKirimTera } from "./modules/tera/kirim";
import { jadwalkanLaporZatca } from "./modules/zatca/lapor";
import { lolosAtribut, ruteWebDikenal } from "@kakarut/shared";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Context, Next } from "hono";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app";
import { env } from "./config/env";
import { db } from "./db/client";
import { sekaliSaja } from "./lib/boot-flags";
import { computeBuildId, setBuildId } from "./lib/build";
import { redirectKanonik } from "./lib/host-kanonik";
import { bersihkanRateLimitKedaluwarsa } from "./middleware/rateLimit";
import { jadwalkanBackupOtomatis } from "./lib/backup";
import { jadwalkanPeringatanCadangan } from "./lib/backup-peringatan";
import { jadwalkanPemeriksaanSetelan } from "./lib/pemeriksaan-setelan";
import { catatGalat, jadwalkanPangkasErrorLog } from "./lib/error-log";
import { jadwalkanSapuUnggahan } from "./lib/sapu-unggahan";
import { jadwalkanPangkasToken } from "./lib/pangkas-token";
import { jadwalkanResetDemo } from "./lib/reset-demo";
import { jadwalkanEmailStok } from "./lib/email-stok";
import { runMigrations } from "./db/migrate";
import { backfillKodeMenu } from "./modules/menu/service";
import { backfillKodeBahan } from "./modules/bahan/kode";
import { backfillUnits } from "./modules/satuan/service";
import { backfillKategoriBahan } from "./modules/kategori-bahan/service";
import { arsipkanMembershipNonaktif, backfillEmployeeCode } from "./modules/users/service";
import { pastikanSuperAdmin } from "./modules/auth/superadmin";
import { backfillSajianTakeawayBill } from "./modules/open-bill/backfill";
import { konfirmasiProduksiCkLokalTertahan } from "./modules/produksi/backfill";
import { backfillNomorDokumen, backfillNomorPermintaan } from "./modules/dokumen/nomor";
import { terapkanSemuaKonsumsiOtomatis } from "./modules/perlengkapan/service";
import { provisionGuest } from "./seed/guest";
import {
  backfillRakPerlengkapanKeSli,
  backfillRakSimpanKeSli,
} from "./modules/penyimpanan/backfill";
import { getStorage, localUploadDir } from "./modules/upload/storage";

// Migrasi otomatis saat boot: deploy versi baru langsung menerapkan skema
// terbaru. Idempotent + advisory lock (aman multi-instance).
// Nonaktifkan dengan AUTO_MIGRATE=false bila migrasi dikelola terpisah.
//
// DB bisa belum siap tepat saat boot (Neon/serverless bangun dari idle, atau
// container DB ikut restart saat deploy). Tanpa retry, proses crash → restart
// loop → container lama-lama sehat, memperpanjang jendela 404 di proxy.
// Coba ulang beberapa kali sebelum menyerah.
if (env.AUTO_MIGRATE) {
  console.log("Menjalankan migrasi database (AUTO_MIGRATE)…");
  const MAKS_COBA = 10;
  for (let coba = 1; ; coba++) {
    try {
      await runMigrations();
      break;
    } catch (e) {
      if (coba >= MAKS_COBA) throw e;
      const pesan = e instanceof Error ? e.message : String(e);
      console.log(`Database belum siap (${pesan}) — coba lagi ${coba}/${MAKS_COBA} dalam 3 dtk…`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  console.log("Migrasi database selesai.");
  // BACKFILL WARISAN — perbaikan data pra-fitur, masing-masing hanya perlu
  // SEKALI seumur hidup database (data baru sudah benar sejak ditulis: kode
  // terisi saat buat, nomor terbit saat buat, dst). Digerbang flag boot_flags
  // agar boot berikutnya melompatinya — start server tetap cepat saat data
  // membesar. Backfill-nya sendiri tetap idempoten (aman dijalankan ulang
  // dengan menghapus baris flag-nya bila suatu saat perlu).
  // Menu lama tanpa kode → isi kode otomatis (idempotent, hanya baris NULL)
  const terisi = await sekaliSaja("kode_menu", () => backfillKodeMenu(db));
  if (terisi > 0) console.log(`Kode menu otomatis diisi untuk ${terisi} menu lama.`);
  // Bahan lama tanpa kode → isi kode; perusahaan tanpa master satuan → seed
  // bawaan (perusahaan BARU di-seed langsung saat onboarding/admin).
  const terisiKodeBahan = await sekaliSaja("kode_bahan", () => backfillKodeBahan(db));
  if (terisiKodeBahan > 0) console.log(`Kode bahan otomatis diisi untuk ${terisiKodeBahan} bahan.`);
  const unitDibuat = await sekaliSaja("units_bawaan", () => backfillUnits(db));
  if (unitDibuat > 0) console.log(`Master satuan bawaan diisi (${unitDibuat} satuan).`);
  const katBahan = await sekaliSaja("kategori_bahan_bawaan", () => backfillKategoriBahan(db));
  if (katBahan > 0) console.log(`Master kategori bahan bawaan diisi (${katBahan} kategori).`);
  // Karyawan tanpa kode → isi kode karyawan otomatis (untuk absensi).
  // SENGAJA dijalankan TIAP boot (bukan sekaliSaja): membership pernah dibuat
  // tanpa kode di alur onboarding/admin-tenant lama — jaring pengaman ini
  // menambal data yang terlanjur bolong. Idempoten + advisory lock, dan hanya
  // menyentuh baris ber-kode NULL/format lama → murah.
  const terisiKar = await backfillEmployeeCode(db);
  if (terisiKar > 0) console.log(`Kode karyawan otomatis diisi untuk ${terisiKar} karyawan.`);
  // Nonaktif = arsip: karyawan nonaktif lama dipindah ke arsip (idempoten)
  const terarsip = await sekaliSaja("arsip_nonaktif", () => arsipkanMembershipNonaktif(db));
  if (terarsip > 0) console.log(`${terarsip} karyawan nonaktif lama dipindah ke arsip.`);
  // Produksi/beli CK-lokal lama yang macet di 'menunggu' → 'dikonfirmasi'
  // (data sebelum fitur auto-confirm: "Selesai" tapi masih "menunggu konfirmasi").
  const terkonfirmasi = await sekaliSaja("konfirmasi_ck_lokal", () =>
    konfirmasiProduksiCkLokalTertahan(db),
  );
  if (terkonfirmasi > 0)
    console.log(`${terkonfirmasi} baris produksi/beli CK-lokal lama dikonfirmasi (masuk stok).`);
  // Baris open bill yang kasirnya sudah tandai take away tapi papan dapurnya
  // masih "di tempat" (data sebelum `sajian_takeaway` diturunkan dari
  // `dine_in_override`). Tanpa ini, bill yang SEKARANG terbuka tetap salah
  // sampai kasir menyimpannya lagi.
  const sajianBill = await sekaliSaja("sajian_takeaway_bill", () =>
    backfillSajianTakeawayBill(db),
  );
  if (sajianBill > 0)
    console.log(`Penanda take away disamakan dengan pilihan kasir: ${sajianBill} baris bill.`);
  // Dokumen lama tanpa nomor (faktur PB/PR & sesi opname SO) → beri nomor urut
  const bernomor = await sekaliSaja("nomor_dokumen", () => backfillNomorDokumen(db));
  if (bernomor > 0) console.log(`Nomor dokumen diisi untuk ${bernomor} dokumen lama.`);
  // Permintaan Tambah Stok lama (grup rencana_id) tanpa nomor → PM- urut
  const bernomorPm = await sekaliSaja("nomor_permintaan", () => backfillNomorPermintaan(db));
  if (bernomorPm > 0) console.log(`Nomor permintaan diisi untuk ${bernomorPm} permintaan lama.`);
  // Konsumsi otomatis perlengkapan: catat hari-hari yang terlewat sejak server
  // terakhir hidup (BUKAN warisan — perlu tiap boot; idempoten via kursor +
  // unique per hari)
  const autoPerlengkapan = await terapkanSemuaKonsumsiOtomatis();
  if (autoPerlengkapan > 0)
    console.log(`Pemakaian otomatis perlengkapan dicatat: ${autoPerlengkapan} baris.`);
  // Pindahkan rak simpan lama per bahan (kolom warisan) ke penugasan per cabang
  // (Tempat Penyimpanan) — sumber tunggal rak simpan sekarang.
  const rakPindah = await sekaliSaja("rak_sli_bahan", () => backfillRakSimpanKeSli(db));
  if (rakPindah > 0)
    console.log(`Rak simpan lama dipindah ke Tempat Penyimpanan: ${rakPindah} bahan.`);
  // Sama untuk perlengkapan: rak lama (kolom warisan supplies) → penugasan per
  // cabang di tabel yang sama (satu tabel bahan + perlengkapan).
  const rakPerlengkapan = await sekaliSaja("rak_sli_perlengkapan", () =>
    backfillRakPerlengkapanKeSli(db),
  );
  if (rakPerlengkapan > 0)
    console.log(`Rak perlengkapan lama dipindah ke Tempat Penyimpanan: ${rakPerlengkapan} item.`);
}

// Pastikan ada super admin platform (aman & idempoten — tidak menghapus data).
// Deployment yang belum pernah di-seed pun otomatis punya akun super admin dari
// SEED_SUPERADMIN_EMAIL/PASSWORD. Kegagalan tak boleh menggagalkan boot.
try {
  if (await pastikanSuperAdmin(db)) {
    console.log(`Super admin dibuat otomatis: ${env.SEED_SUPERADMIN_EMAIL} (segera ganti di menu Ganti Password).`);
  }
} catch (e) {
  console.warn("Gagal memastikan super admin:", e instanceof Error ? e.message : String(e));
}

// Akun & perusahaan TAMU (guest mode) untuk uji coba bersama — idempoten.
try {
  await provisionGuest(db);
} catch (e) {
  console.warn("Gagal memprovisi akun tamu:", e instanceof Error ? e.message : String(e));
}

const app = createApp();
const here = path.dirname(fileURLToPath(import.meta.url));

// File di jalur statis kita bernama unik per versi (aset build ber-hash;
// upload ber-UUID) — konten di satu URL tak pernah berubah, aman di-cache
// browser/CDN setahun penuh. HANYA respons sukses yang belum menyetel
// Cache-Control sendiri: fallback shell (no-cache) dan 404 JSON tidak boleh
// ikut tertanda immutable — CDN bisa meng-cache shell/404 di URL aset lama.
const cacheImmutable = async (c: Context, next: Next) => {
  await next();
  if (c.res.ok && !c.res.headers.get("Cache-Control")) {
    c.header("Cache-Control", "public, max-age=31536000, immutable");
  }
};

// File upload mode lokal → sajikan dari disk
const storage = getStorage();
if (storage.mode === "local") {
  app.use("/uploads/*", cacheImmutable);
  /*
   * Foto BUKTI (swafoto absen, bukti transfer, opname) adalah data pribadi:
   * `private` supaya proxy/CDN bersama tak menyimpan salinannya — browser
   * pengguna tetap boleh meng-cache. Foto menu/logo/resep tetap `public`.
   * Dipasang SESUDAH `cacheImmutable` → bagian pasca-`next()`-nya jalan lebih
   * dulu, jadi header ini yang menang.
   */
  app.use("/uploads/*", async (c, next) => {
    await next();
    if (c.res.ok && !c.res.headers.get("Cache-Control") && /\/bukti\//.test(c.req.path)) {
      c.header("Cache-Control", "private, max-age=31536000, immutable");
    }
  });
  app.use(
    "/uploads/*",
    serveStatic({
      root: path.relative(process.cwd(), localUploadDir),
      rewriteRequestPath: (p) => p.replace(/^\/uploads/, ""),
    }),
  );
}

// SPA hasil build (apps/web/dist) — satu proses untuk API + frontend
const webDist = path.resolve(here, "../../web/dist");
if (existsSync(webDist)) {
  const indexHtmlRaw = readFileSync(path.join(webDist, "index.html"), "utf8");
  // Build id (hash index.html) → dipakai klien mendeteksi versi baru. Disuntik
  // ke <meta> agar tab tahu build yang SEDANG dimuatnya, lalu dibandingkan
  // dgn header/health build server pada request berikutnya.
  const buildId = computeBuildId(indexHtmlRaw);
  setBuildId(buildId);
  console.log(`Build frontend: ${buildId}`);
  // Lingkungan uji (LABEL_LINGKUNGAN terisi, mis. STAGING): web membaca
  // <meta kakarut-lingkungan> untuk pita peringatan, dan halaman ditandai
  // noindex. Production (kosong) tak berubah sedikit pun.
  // Label sudah dibatasi [A-Za-z0-9 -] oleh env.ts; tetap dilolos di sini
  // supaya keamanan sisipan tak bergantung pada validasi di berkas lain.
  const label = env.LABEL_LINGKUNGAN;
  const metaLingkungan = label
    ? `    <meta name="kakarut-lingkungan" content="${lolosAtribut(label)}" />\n    <meta name="robots" content="noindex, nofollow" />\n`
    : "";
  const indexHtml = indexHtmlRaw.replace(
    "</head>",
    `    <meta name="kakarut-build" content="${buildId}" />\n${metaLingkungan}  </head>`,
  );
  // HTML shell TIDAK di-cache agar setelah re-deploy browser selalu ambil versi
  // terbaru (referensi aset ber-hash baru).
  //
  // Catatan: ini hanya menolong tab yang MEMUAT ULANG. Tab yang sudah terbuka
  // sejak sebelum deploy tetap memegang nama chunk lama dan akan memintanya
  // saat pindah rute — lihat `app.notFound` di bawah.
  const kirimShell = (c: Context) => {
    c.header("Cache-Control", "no-cache");
    return c.html(indexHtml);
  };
  // ASAL KANONIK. Sesi web hidup di localStorage, dan localStorage itu PER
  // ASAL: `www.terakasir.com` dan `terakasir.com` adalah dua peramban yang
  // berbeda bagi sesi — orang yang login di satu tab mendarat di halaman
  // depan pada tab lain (2026-09-02, dilaporkan pemilik; Chrome menyembunyikan
  // `www.` di bilah alamat, jadi keduanya TAMPAK sama). Alias yang dikenal
  // dialihkan 301 ke asal dari `APP_BASE_URL` sebelum shell dilayani; tanpa
  // konfigurasi itu tak ada yang dialihkan (lihat `lib/host-kanonik.ts`).
  app.use("*", redirectKanonik());
  // Root & index.html HARUS memakai HTML ber-<meta build> (bukan file mentah
  // dari serveStatic) supaya tab yang dibuka via "/" ikut punya build id.
  app.get("/", kirimShell);
  app.get("/index.html", kirimShell);
  // Aset ber-hash (nama file berganti tiap build) aman di-cache browser
  // setahun penuh — kunjungan berikutnya tak perlu request sama sekali.
  // Shell HTML tetap no-cache (di atas), jadi rilis baru langsung terambil;
  // guard di cacheImmutable menjaga fallback shell utk chunk lama yang hilang
  // TIDAK ikut tertanda immutable.
  app.use("/assets/*", cacheImmutable);
  // Aset ber-hash (js/css/img) dilayani statis dari disk.
  app.use("/*", serveStatic({ root: path.relative(process.cwd(), webDist) }));
  // history fallback react-router untuk deep-link (mis. /dashboard).
  app.notFound((c) => {
    if (c.req.path.startsWith("/api") || c.req.path.startsWith("/uploads")) {
      // Jalur API yang tak cocok rute mana pun TIDAK melewati app.onError, jadi
      // dicatat di sini — klien yang memanggil endpoint usang/salah ketik justru
      // hal yang paling perlu terlihat di log galat.
      void catatGalat(c, 404, new Error(`Endpoint tidak ditemukan: ${c.req.path}`));
      return c.json({ error: "Tidak ditemukan" }, 404);
    }
    // `/assets/*` yang tak ada = CHUNK LAMA, dari tab yang dibuka sebelum
    // deploy terakhir. Ia tak pernah bisa jadi deep-link react-router (tak ada
    // rute yang berawalan /assets), jadi menjawabnya dengan shell SPA hanya
    // menyesatkan: peramban menerima **200 + HTML** untuk sebuah module script,
    // menolak MIME-nya, dan pesan galatnya berbicara soal MIME — bukan soal
    // berkas yang memang sudah tidak ada.
    //
    // 404 adalah jawaban yang jujur, dan ia yang membuat kejadiannya terlihat
    // di log. Pemulihannya sendiri ada di klien (`BatasGalat`): galat impor
    // chunk memicu muat ulang sekali, dan shell yang `no-cache` mengambil hash
    // yang baru.
    if (c.req.path.startsWith("/assets/")) {
      // `no-cache` WAJIB di sini. 404 termasuk status yang boleh di-cache
      // secara heuristik (RFC 9111) — tanpa arahan, CDN boleh menyimpannya.
      // Kalau deploy di-rollback, hash lama hidup lagi dan 404 yang tersimpan
      // akan mematikan aset yang sebenarnya sudah kembali ada.
      // (`cacheImmutable` sendiri hanya menandai respons 2xx, jadi ia tak
      // pernah menandai yang ini — tapi diamnya arahan cache bukan pengganti
      // arahan yang jelas.)
      c.header("Cache-Control", "no-cache");
      return c.text("Aset tidak ditemukan (kemungkinan chunk dari build lama)", 404);
    }
    // Jalur yang bukan rute web mana pun (mis. /abc) → shell dengan status
    // 404, bukan 200. Mesin pencari tak lagi mengindeks halaman hantu, dan SPA
    // tetap menampilkan halaman "tidak ditemukan" yang ramah (laporan uji
    // 31 Okt 2026). Rute yang dikenal tetap 200 — deep-link react-router.
    if (!ruteWebDikenal(c.req.path)) {
      c.header("Cache-Control", "no-cache");
      return c.html(indexHtml, 404);
    }
    return kirimShell(c);
  });
} else {
  app.notFound((c) => {
    if (c.req.path.startsWith("/api")) {
      void catatGalat(c, 404, new Error(`Endpoint tidak ditemukan: ${c.req.path}`));
    }
    return c.json({ error: "Tidak ditemukan" }, 404);
  });
}

// Sapu baris rate-limit kedaluwarsa: sekali saat boot + berkala tiap 15 menit
// (unref → tak menahan proses tetap hidup). Idempoten, aman multi-instance.
void bersihkanRateLimitKedaluwarsa();
setInterval(() => void bersihkanRateLimitKedaluwarsa(), 15 * 60_000).unref();

// Pencadangan database otomatis ke storage (R2/lokal) — penjadwal berkala
// (unref, advisory-lock; aman multi-instance). Nonaktifkan: BACKUP_ENABLED=false.
jadwalkanBackupOtomatis();

// Penjaga cadangan: kartu merah di panel hanya bekerja pada orang yang membuka
// panelnya, dan halaman itu justru dibuka SETELAH cadangan dibutuhkan. Ini arah
// sebaliknya — sistem yang mendatangi super admin lewat email.
jadwalkanPeringatanCadangan();

// Sapuan berkas unggahan yatim — sekali sehari, sejam sesudah jam cadangan
// (jamnya UTC; yang penting "sekali sehari di jam sepi", bukan jam persisnya).
// Advisory lock di dalamnya membuatnya aman multi-instance.
jadwalkanSapuUnggahan((env.BACKUP_HOUR + 1) % 24);

// Pemangkas token mati (reset/verifikasi kedaluwarsa, undangan yang sudah
// selesai) — jam berikutnya lagi supaya tak menumpuk dengan sapuan di atas.
jadwalkanPangkasToken((env.BACKUP_HOUR + 2) % 24);

// Data demo tamu dikembalikan bersih tiap malam (laporan uji 31 Okt 2026).
jadwalkanResetDemo(env.DEMO_RESET_HOUR);

// Pemeriksaan setelan: hal-hal yang SAH menurut skema env, servernya menyala
// tanpa keluhan, dan salahnya baru ketahuan berbulan-bulan kemudian.
jadwalkanPemeriksaanSetelan();
jadwalkanQris();
// Antrean keluar ke TeraKuntansi — diam bila integrasi tak disetel di env.
jadwalkanKirimTera();
jadwalkanLaporZatca();

// Log galat platform (panel super admin): buang yang kedaluwarsa + kelebihan
// kuota. Tanpa ini satu klien yang ngambek bisa menulis ratusan ribu baris.
jadwalkanPangkasErrorLog();

// Email stok harian (owner & admin, bila dinyalakan): bahan menipis/habis per cabang.
jadwalkanEmailStok();

serve({ fetch: app.fetch, port: env.PORT, hostname: process.env.LISTEN_HOST }, (info) => {
  console.log(`Terakasir berjalan di http://localhost:${info.port}`);
  console.log(`Mode penyimpanan upload: ${storage.mode}`);
  console.log(`Frontend: ${existsSync(webDist) ? "tersedia (dist)" : "belum di-build"}`);
});
