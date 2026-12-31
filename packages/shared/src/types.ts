import type { JenisKasKeluar, KategoriBiaya } from "./biaya-operasional";
import type {
  BahanKategori,
  DivisiProduksi,
  JenisPengadaan,
  KebersihanSesi,
  MenuTipe,
  PengajuanJenis,
  PengajuanKategori,
  PengajuanStatus,
  ProduksiDi,
  SebabDaftar,
  StokStatus,
  UserRole,
} from "./constants";

/** Payload JWT / hasil login */
export interface AuthUser {
  sub: string;
  email: string;
  nama: string;
  is_super_admin: boolean;
  company_id: string | null;
  role: UserRole | null;
  branch_id: string | null;
  /**
   * Akun demo bersama (tombol "Tamu Owner/Kasir"). Klien menyembunyikan aksi
   * yang ditolak server untuk tamu (`sebab: "akun_tamu"`) dan menampilkan pita
   * "data demo direset tiap malam". Dihitung dari email di server, bukan klaim
   * yang bisa dipalsukan.
   */
  is_tamu: boolean;
}

/** Mode aplikasi yang diturunkan dari `plan` — Lite menyembunyikan fitur Pro. */
export type ModeCompany = "lite" | "pro";

/**
 * BARIS PERUSAHAAN sebagaimana dipulangkan `GET /api/company` — [any], jadi
 * KASIR pun menerimanya utuh (terukur 2026-09-06: kuncinya identik dengan
 * owner).
 *
 * BERBEDA dari `CompanyDto`, dan bedanya bukan kebetulan: `CompanyDto` adalah
 * bagian `company` dari SESI (9 medan, snake_case, dirakit `companyDto`),
 * sedangkan yang ini baris tabel apa adanya — camelCase, 21 kolom
 * (`KOLOM_COMPANY`) + `mode` yang diturunkan dari `plan`. Keduanya hidup
 * berdampingan hari ini; menyatukannya perubahan kawat tersendiri.
 *
 * Sampai 2026-09-06 bentuk ini tak pernah dideklarasikan di kontrak, dan web
 * mengetiknya ulang TIGA kali — `Company` (15 medan, PerusahaanPage),
 * `CompanyStruk` (6, ReceiptModal), `CompanyMode` (1, useCompanyMode) —
 * masing-masing memilih medan yang ia butuhkan sendiri. Ponsel mencatat lima
 * kuncinya sebagai hantu dan sengaja membaca DUA ejaan
 * (`json['logoUrl'] ?? json['logo_url']`) "agar setelan struk tak diam-diam
 * kosong bila server berubah bentuk" — pertahanan yang lahir justru karena
 * bentuknya tak pernah bernama.
 */
export interface CompanyRow {
  id: string;
  nama: string;
  /**
   * `null` untuk peran non-manajemen (`bolehLihatBiaya`) — lihat
   * `MEDAN_MANAJEMEN_COMPANY`. Nol bukan "tidak tahu"; `null` memaksa layarnya
   * memilih, dan ponsel membaca metode HPP-nya dari `/stok/fifo/:id`
   * (`metode_hpp`), bukan dari sini.
   */
  metodeHpp: MetodeHpp | null;
  slug: string;
  alamat: string | null;
  telepon: string | null;
  logoUrl: string | null;
  timezone: string;
  /**
   * Negara perusahaan (`NEGARA`): menurunkan mata uang, pecahan uang, dan
   * jenis pajak lewat `profilNegara`. Dipilih sekali saat perusahaan dibuat.
   */
  negara: import("./negara").Negara;
  /**
   * Kode `JENIS_USAHA` (`profil-usaha.ts`); `null` untuk perusahaan yang lahir
   * sebelum kolomnya ada, atau dibuat super admin / seed.
   */
  jenisUsaha: string | null;
  pb1Enabled: boolean;
  pb1Rate: number;
  receiptFooter: string | null;
  receiptShowAlamat: boolean;
  diskonMaksPersen: number;
  bayarDuluQrMeja?: boolean;
  /** ulasan pelanggan lewat tautan struk WA + QR struk cetak (bawaan mati) */
  ulasanAktif?: boolean;
  /** email harian bahan menipis/habis ke owner & admin (bawaan mati) */
  emailStokAktif?: boolean;
  blokirJualMinus: boolean;
  /**
   * target omzet bulanan; `null` = belum diatur ATAU peminta bukan manajemen
   * (`MEDAN_MANAJEMEN_COMPANY`). Terukur 2026-09-11: NOL klien membacanya —
   * servernya membaca kolomnya langsung di `rekomendasi/routes.ts`, dan web
   * cuma MENULISnya lewat PATCH.
   */
  targetPenjualan: number | null;
  /** ambang food cost sehat; `null` untuk peran non-manajemen */
  foodCostMaks: number | null;
  plan: string;
  /** `null` bila tak berbatas ATAU peminta bukan manajemen */
  planExpiresAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** DITURUNKAN dari `plan` (`modeDariPlan`), bukan kolom tabel. */
  mode: ModeCompany;
}

/**
 * PERUSAHAAN SEBAGAIMANA DILIHAT KLIEN — bagian `company` dari sesi
 * (`POST /auth/login`, `/register` bila akunnya sudah aktif, `/onboarding/*`,
 * `GET /auth/me`). Sampai 2026-09-05 bentuk ini dirakit di DUA tempat
 * (`companyDto` di `auth/session.ts` dan objek inline di `GET /auth/me`),
 * dideklarasikan lokal di web (`AuthState`), dan diurai ponsel tanpa satu
 * fikstur pun bisa menagihnya — terukur: 9 medan dikirim, nol di Lampiran A.
 */
export interface CompanyDto {
  id: string;
  nama: string;
  slug: string;
  logo_url: string | null;
  pb1_enabled: boolean;
  pb1_rate: number;
  diskon_maks_persen: number;
  /**
   * Setelan "tolak jual saat stok minus". Dikirim supaya kasir bisa
   * MEMPERINGATKAN sebelum tombol Bayar; penegakannya tetap di server
   * (`penjualan/service.ts`).
   *
   * Terukur 2026-09-05: tak satu klien pun membacanya. Itu MASIH benar
   * 2026-09-11, tapi sebabnya sudah berganti dan catatan lamanya
   * ("peringatan yang dijanjikan belum pernah dibuat") kini menyesatkan:
   * peringatannya ADA, lewat `POST /penjualan/cek-stok` yang menjawab
   * pertanyaan yang lebih tajam — bahan MANA dan kurang berapa — dengan
   * predikat gerbang yang sama (`gerbangBerlaku`). Bendera ini tinggal
   * pintasan yang tak diperlukan pemanggil `cek-stok`.
   *
   * Sampai 2026-09-11 ia juga MUSTAHIL dibaca di layar yang paling
   * membutuhkannya: `KasirPage` mengetik ulang tiga medan `company` di situs
   * `api<…>("/auth/me")`-nya, jadi enam medan sisanya tak ada bagi typecheck.
   */
  blokir_jual_minus: boolean;
  timezone: string;
  /** Negara perusahaan — kasir menurunkan mata uang & pecahannya (`profilNegara`). */
  negara: import("./negara").Negara;
}

/** Cabang tempat sesi ini terikat — identitasnya saja. */
export interface BranchRingkas {
  id: string;
  nama: string;
}

/** Bentuk `GET /auth/me`: sesi tanpa token. */
export interface SesiDto {
  user: AuthUser;
  /** null bila user belum punya perusahaan → klien mengarahkan ke onboarding. */
  company: CompanyDto | null;
  branch: BranchRingkas | null;
}

/** Bentuk `POST /auth/login` dan tiap pintu lain yang memulangkan sesi baru. */
export interface SesiLogin extends SesiDto {
  token: string;
}

/**
 * `POST /auth/perangkat` — kunci perangkat untuk masuk lagi tanpa password
 * (dibuka Face ID / sidik jari / sandi HP di aplikasi). Nilai mentahnya hanya
 * dikirim sekali; server menyimpan hash-nya.
 */
export interface KunciPerangkatDto {
  kunci_perangkat: string;
  /** ISO — 60 hari sejak terakhir dipakai */
  kedaluwarsa_pada: string;
}

/** `POST /auth/perangkat/masuk` — sesi baru + kunci perangkat yang DIPUTAR. */
export interface SesiPerangkat extends SesiLogin, KunciPerangkatDto {}

/**
 * Satu baris `GET /cabang` — cabang milik perusahaan, semua peran.
 * Sampai 2026-09-05 dideklarasikan lokal di web (`Cabang` di BranchContext)
 * dan diurai ponsel (`BranchDto`) tanpa tipe bersama: 14 medan dikirim, nol
 * di Lampiran A.
 */
export interface CabangDto {
  id: string;
  nama: string;
  alamat: string | null;
  telepon: string | null;
  /**
   * store = outlet penjualan; central_kitchen = dapur produksi pengirim;
   * kantor = lokasi kerja admin/finance (bukan tujuan kirim barang)
   */
  tipe: "store" | "central_kitchen" | "kantor";
  /** CK pemasok cabang store — store hanya menerima kiriman dari CK ini */
  central_kitchen_id: string | null;
  /** struk per cabang: footer + tampil/tidaknya alamat & telepon cabang */
  receipt_footer: string | null;
  receipt_show_alamat: boolean;
  /** titik maps + radius absen — absen hanya diterima dalam radius ini */
  latitude: number | null;
  longitude: number | null;
  radius_absen_m: number;
  /** jam operasional cabang "HH:MM" (null bila belum diatur) */
  jam_buka: string | null;
  jam_tutup: string | null;
  is_active: boolean;
}

/** Profil akun sendiri (semua peran): identitas + kode/QR absen. */
export interface ProfilDto {
  nama: string;
  email: string;
  role: UserRole | null;
  cabang: string | null;
  employee_code: string | null;
  /**
   * Akun ini sudah mengatur PIN refund? Hanya bermakna untuk owner/admin —
   * kasir yang mengembalikan uang wajib menyertakan PIN salah satunya.
   */
  pin_refund_diatur: boolean;
}

export type InvitationStatus = "pending" | "accepted" | "revoked";

/** Undangan yang DITUJUKAN ke saya (dilihat calon karyawan di onboarding). */
export interface UndanganDto {
  id: string;
  company_nama: string;
  role: UserRole;
  cabang_nama: string | null;
  diundang_pada: string;
}

/** Status onboarding user tanpa perusahaan: sudah punya perusahaan? + undangan. */
export interface OnboardingStatus {
  has_company: boolean;
  email: string;
  undangan: UndanganDto[];
}

/** Undangan yang DIBUAT perusahaan (dilihat owner/admin di Kelola Karyawan). */
export interface UndanganKaryawanRow {
  id: string;
  email: string;
  role: UserRole;
  cabang_nama: string | null;
  status: InvitationStatus;
  diundang_pada: string;
}

/**
 * SATU BARIS KARYAWAN sebagaimana `GET /api/karyawan` mengirimnya (9 kunci,
 * snake_case). `?arsip=true` memulangkan bentuk yang SAMA — yang berbeda cuma
 * penyaringnya.
 *
 * Bentuk ini rute INTI modulnya, dan sampai 2026-09-10 ia satu-satunya di
 * modul itu yang TIDAK ada di kontrak: tetangganya `UndanganKaryawanRow`,
 * `AktivitasRow`, dan `KaryawanTempatDto` sudah lama di sini (17 kunci di
 * fikstur ponsel), sementara barisnya sendiri nol. Akibatnya web mengetiknya
 * ulang TIGA kali dengan lebar berbeda-beda — 9, 7, dan 4 medan — dan ponsel
 * merawat cerminnya dengan tangan (`karyawan_models.dart`, yang komentarnya
 * sendiri berbunyi "cermin GET /karyawan").
 *
 * `archived_at` sengaja `string`, bukan `Date`: kolomnya `timestamp` dan
 * Drizzle menyimpulkannya `Date | null`, tapi yang sampai ke kawat ISO-8601
 * (terukur 2026-09-10: `"2026-09-10T06:29:33.540Z"`). Perakitnya
 * (`karyawanRow`) yang menerjemahkan, supaya tipe yang tertulis di sini adalah
 * tipe yang benar-benar dikirim — pelajaran `planExpiresAt` pada `CompanyRow`.
 */
export interface KaryawanRow {
  user_id: string;
  nama: string;
  email: string;
  is_active: boolean;
  role: UserRole;
  branch_id: string | null;
  /** nama cabang; `null` = belum ditempatkan (owner/admin lintas cabang) */
  cabang: string | null;
  /** kode absensi 8 digit; `null` hanya untuk membership yang belum di-backfill */
  employee_code: string | null;
  /** terisi = karyawan sudah diarsipkan (keluar; riwayat tetap tersimpan) */
  archived_at: string | null;
}

/**
 * Balasan 201 `POST /api/karyawan` — bukan `KaryawanRow`, dan bedanya
 * disengaja: yang baru dibuat belum punya cabang terpetakan namanya, dan
 * `employee_code` justru SATU-SATUNYA alasan balasan ini dibaca (ponsel
 * memulangkannya langsung ke layar sebagai kode absen).
 */
export interface KaryawanBaruResult {
  user_id: string;
  email: string;
  nama: string;
  role: UserRole;
  employee_code: string;
}

/**
 * Balasan 200 `POST /api/karyawan` bila emailnya SUDAH punya akun (mis.
 * mendaftar sendiri lalu memilih "tunggu diundang"): bukan akun baru, melainkan
 * undangan pending — orangnya menekan Terima di halaman welcome.
 */
export interface KaryawanDiundangResult {
  diundang: true;
  /** id undangan */
  id: string;
  email: string;
  role: UserRole;
}

/**
 * SATU PENYEWA sebagaimana `GET /api/admin/tenants` mengirimnya (9 kunci).
 *
 * `plan_expires_at` sampai 2026-09-11 DIKIRIM tanpa disebut tipe mana pun:
 * salinan lokal `TenantsPage.tsx` menyatakan delapan medan, kawat mengirim
 * sembilan. Kelas yang sama dengan `dev_verify_url` (#105) dan `qty_teks`
 * (#106) — medan yang ada di kawat dan tak ada di tipe mana pun.
 *
 * `created_at` & `plan_expires_at` `string`, bukan `Date`: kolomnya
 * `timestamp`, dan yang sampai ke kawat ISO-8601. Kelas KELIMA berturut-turut.
 */
export interface TenantRow {
  id: string;
  nama: string;
  slug: string;
  plan: string;
  /** `null` = tanpa kedaluwarsa */
  plan_expires_at: string | null;
  is_active: boolean;
  created_at: string;
  jumlah_cabang: number;
  jumlah_user: number;
}

/**
 * AMPLOP `GET /api/admin/tenants/:id` — satu penyewa beserta cabang & anggotanya.
 *
 * Sampai 2026-09-11 amplop ini memulangkan DUA BARIS TABEL APA ADANYA:
 * `company` 21 kunci camelCase dan `cabang` 16 — keduanya dari `db.select()`
 * telanjang. Bentuknya mengikuti SKEMA, jadi kolom yang ditambahkan besok ikut
 * terkirim tanpa ada yang memutuskannya.
 *
 * Itu persis yang ATURAN A `bentuk-balasan` larang dengan `MAKS_UTANG = 0` —
 * dan penjaganya melaporkan NOL, sebab ia mengklasifikasi ARGUMEN LANGSUNG
 * `c.json`. `c.json(baris)` tertangkap; `c.json({ x: baris })` tidak. Aturannya
 * benar; jangkauannya yang kurang satu lapis.
 */
export interface TenantDetail {
  company: CompanyRow;
  cabang: CabangDto[];
  anggota: TenantAnggota[];
}

/** Satu anggota (membership) penyewa, untuk panel super-admin. */
export interface TenantAnggota {
  user_id: string;
  nama: string;
  email: string;
  role: UserRole;
}

/** Satu saldo pembuka bahan yang tersimpan — baris `GET /api/stok/awal`. */
export interface StokAwalItem {
  ingredient_id: string;
  qty: number;
  /** tanggal terkunci saldo pembuka bahan INI (bisa beda antar bahan) */
  tanggal: string;
}

/**
 * SALDO PEMBUKA yang tersimpan — `GET /api/stok/awal`, untuk mengisi ulang
 * formulir Stok Awal (bukan saldo live).
 *
 * `tanggal` di tingkat amplop adalah tanggal saldo pembuka TERKINI (yang
 * terbesar di antara `items`), atau HARI INI bila belum ada satu pun. Dan
 * "hari ini" itu dihitung server di ZONA PERUSAHAAN (`tanggalDi(timezone)`),
 * bukan di zona peramban. Sejak 2026-10-26 zona itu bisa dipilih (WIB/WITA/
 * WIT) saat perusahaan dibuat, dan web mengikutinya lewat
 * `aturZonaPerusahaan` — yang menahan pasangan itu tetap konsisten adalah
 * `zona-waktu-satu-suara.test.ts`.
 */
export interface StokAwalTersimpan {
  tanggal: string;
  items: StokAwalItem[];
}

export type SmtpEncryption = "none" | "ssl" | "starttls";

/** Pengaturan email (SMTP) platform — GET tak pernah mengembalikan password mentah. */
export interface SmtpSettingsDto {
  host: string | null;
  port: number;
  username: string | null;
  /** true = password sudah tersimpan (nilai asli tak dikirim ke klien) */
  has_password: boolean;
  encryption: SmtpEncryption;
  sender_name: string | null;
  sender_email: string | null;
  /** true = email siap dikirim (SMTP lengkap ATAU fallback Resend aktif) */
  configured: boolean;
  /** penyedia efektif saat ini */
  provider: "smtp" | "resend" | "none";
}

/** Satu baris riwayat pencadangan database (panel super admin). */
export interface BackupRunDto {
  id: string;
  waktu: string;
  pemicu: "otomatis" | "manual";
  status: "berjalan" | "sukses" | "gagal";
  storage_mode: "r2" | "local";
  /** kunci objek / nama berkas cadangan; null bila gagal sebelum tersimpan */
  object_key: string | null;
  ukuran_bytes: number | null;
  jumlah_tabel: number | null;
  jumlah_baris: number | null;
  durasi_ms: number | null;
  error: string | null;
  /** true = berkas tersedia untuk diunduh */
  bisa_unduh: boolean;
}

/** Status + konfigurasi pencadangan (GET /admin/sistem/backup). */
export interface BackupStatusDto {
  /** pencadangan otomatis (penjadwal) aktif */
  aktif: boolean;
  /** jam LOKAL jadwal harian (0–23) — bawaan 2 (02:00 dini hari) */
  jam_lokal: number;
  /** zona waktu jadwal — mengikuti zona waktu tenant terbanyak */
  zona_waktu: string;
  /** perkiraan jadwal berikutnya (ISO); null bila pencadangan nonaktif */
  berikutnya: string | null;
  /** retensi: jumlah cadangan sukses terakhir yang disimpan */
  simpan: number;
  /** target penyimpanan cadangan */
  storage_mode: "r2" | "local";
  /** waktu cadangan sukses terakhir (ISO) atau null */
  terakhir_sukses: string | null;
  /** peringatan "sudah terlalu lama tanpa cadangan" + kesiapan salurannya */
  peringatan: PeringatanCadanganDto;
  /** riwayat 50 cadangan terakhir (terbaru dulu) */
  riwayat: BackupRunDto[];
}

/**
 * Satu temuan pemeriksaan setelan (GET /admin/sistem).
 *
 * Semua yang dilaporkan lewat sini punya bentuk yang sama: setelannya SAH,
 * servernya menyala tanpa keluhan, dan yang salah baru ketahuan berbulan-bulan
 * kemudian. `tindakan` selalu diisi — temuan yang tak menyebutkan apa yang
 * harus dilakukan hanya memindahkan pekerjaan menebak ke pembacanya.
 */
/**
 * Satu baris riwayat percobaan kirim email (panel super admin).
 *
 * `hasil: "tak_dicoba"` adalah alasan tipe ini ada. Tanpa baris seperti itu,
 * riwayat yang kosong dari kegagalan punya dua tafsir yang berlawanan —
 * "semua berhasil" dan "tak ada yang pernah dicoba" — dan itu terbukti memakan
 * satu putaran diagnosis penuh pada 2026-09-01.
 */
export interface PercobaanEmailDto {
  waktu: string;
  /** nama pintunya: "verifikasi-email", "reset-password", "uji-smtp", … */
  konteks: string;
  tujuan: string;
  hasil: "terkirim" | "gagal" | "tak_dicoba";
  /** hanya terisi saat `tak_dicoba` — kenapa keputusannya tidak mengirim */
  sebab: string | null;
  penyedia: string | null;
  pesan: string | null;
  /** id pesan dari penyedia — jembatan ke catatan mereka sendiri */
  pesan_id: string | null;
}

export interface TemuanSetelanDto {
  /** pengenal stabil, mis. "superadmin_password_bawaan" */
  kode: string;
  /** kritis = kehilangan data atau lubang keamanan; peringatan = merosot diam-diam */
  tingkat: "kritis" | "peringatan";
  judul: string;
  rincian: string;
  /** langkah konkret yang menutup temuan ini */
  tindakan: string;
}

/** Satu entri migrasi basis data, sebagaimana panel sistem melihatnya. */
/**
 * BALASAN NETRAL `/api/auth/register` dan `/api/auth/resend-verification`.
 *
 * Kedua pintu memulangkan bentuk yang SAMA PERSIS — itu bukan kebetulan
 * melainkan syaratnya: respons yang berbeda antar-pintu (atau antara email
 * terdaftar dan tidak) membuka kembali enumerasi akun yang seluruh rute di
 * sekitarnya susah payah tutup. Karena itu satu tipe, satu perakit.
 *
 * SATU PENGECUALIAN yang disengaja: `/register` untuk akun yang sudah
 * terverifikasi DAN passwordnya cocok memulangkan SESI (`SesiLogin`) plus
 * `sudah_aktif: true`, bukan bentuk ini. Pemanggil membedakannya dengan
 * memeriksa `"token" in hasil`.
 *
 * `dev_verify_url` sampai 2026-09-11 DIKIRIM TAPI TAK DIDEKLARASIKAN di mana
 * pun: tipe lokal web tak menyebutnya, dan ponsel mencatatnya sebagai hantu
 * beralasan. Ia bukan tak terpakai — §106f dan §281 sudah membaca NILAInya,
 * jadi mencabutnya memang memerahkan gerbang. Yang tak pernah ada: asersi
 * bahwa NAMANYA milik sebuah bentuk yang dideklarasikan, dan itulah bedanya
 * antara menangkap medan yang HILANG dan medan yang DITAMBAH. Ia lolos penghitung amplop pula — dua kunci dev menumpang sebaran
 * bersyarat (`...(dev ? {…} : {})`), jadi pemindainya membaca empat kunci dan
 * mengecualikannya sebagai pengakuan `{ok, …}`. Bukan ratchet-nya yang lunak;
 * pembacanya yang rabun.
 */
export interface DaftarResult {
  ok: boolean;
  /**
   * KODE keadaan — sejak 2026-09-05 kedua pintu menyebutkannya (keputusan
   * pemilik; sebelumnya tiga belas keadaan dijawab satu kalimat netral).
   * Yang bercabang WAJIB memakai ini, bukan mencocokkan `message`.
   */
  sebab: SebabDaftar;
  message: string;
  /**
   * Jarak minimum sebelum kode berikutnya boleh diminta, dalam detik.
   *
   * Datang dari SERVER, bukan disalin ke klien: server yang menahannya, jadi
   * angka kedua di sisi klien hanya akan menyimpang diam-diam. Nilainya TETAP
   * untuk email mana pun — terdaftar atau tidak — jadi ia tak membocorkan apa
   * pun.
   */
  retry_after_detik: number;
  /** Hanya di dev (email belum diatur) — kode verifikasi 6 digit langsung. */
  dev_verify_kode?: string;
  /** Hanya di dev — tautan verifikasi siap klik, pasangan `dev_verify_kode`. */
  dev_verify_url?: string;
}

export interface MigrasiEntriDto {
  tag: string;
  /** timestamp pembuatan berkas migrasi (dari journal drizzle) */
  dibuat: string | null;
  status: "terpasang" | "menunggu";
}

/** Ringkasan migrasi: berapa terpasang, berapa menunggu, dan daftarnya. */
export interface MigrasiStatusDto {
  total: number;
  terpasang: number;
  menunggu: number;
  terakhir_diterapkan: string | null;
  daftar: MigrasiEntriDto[];
}

/**
 * AMPLOP `GET /api/admin/sistem` — panel sistem super-admin.
 *
 * Enam kunci, dan sampai 2026-09-10 bentuknya tak dideklarasikan di mana pun.
 * Daun-daunnya sudah lama di kontrak (`TemuanSetelanDto`, `PercobaanEmailDto`)
 * — amplop yang membungkusnya tidak. Kelas yang sama dengan #99/#101/#102,
 * dan kali ini pada rute yang MEMANG diketuk verify-api: kunci ke-7 yang
 * disuntikkan ke sini lolos typecheck, lolos 3.106 uji, dan lolos 3.647 lengan
 * verify-api tanpa satu penjaga pun berubah warna.
 *
 * Akibatnya bukan hipotesis. DUA halaman web mendeklarasikan `SistemStatus`
 * dengan nama yang SAMA untuk himpunan kunci yang SALING LEPAS — `SistemPage`
 * lima kunci, `RiwayatEmailPage` satu (`email_percobaan`) — dan tak satu pun
 * dari keduanya menggambarkan balasan yang sebenarnya. Nama yang sama untuk
 * dua bentuk berbeda lebih buruk daripada dua nama: pembacanya mengira sudah
 * melihat bentuknya.
 */
export interface SistemStatusDto {
  database_ok: boolean;
  storage_mode: "r2" | "local";
  node_version: string;
  migrations: MigrasiStatusDto;
  /** temuan setelan yang sama dengan yang dicetak ke log boot */
  pemeriksaan: TemuanSetelanDto[];
  /** riwayat percobaan kirim email — menumpang rute ini, dibaca halaman lain */
  email_percobaan: PercobaanEmailDto[];
}

/**
 * Peringatan cadangan basi — DAN kesiapan saluran yang mengabarkannya.
 *
 * Dua-duanya dilaporkan karena kegagalan yang paling mahal bukan "cadangan
 * tak jalan", melainkan "cadangan tak jalan DAN tak ada yang memberi tahu".
 * Panel yang hanya menampilkan kartu merah mengandaikan ada yang membukanya;
 * `email_siap`/`penerima` menjawab pertanyaan yang tak pernah sempat ditanya:
 * kalau nanti gawat, ini sampai ke siapa?
 */
export interface PeringatanCadanganDto {
  /** kondisi gawat sedang berlangsung */
  gawat: boolean;
  /** ambang hari tanpa cadangan sukses sebelum dianggap gawat; 0 = mati */
  ambang_hari: number;
  /** umur cadangan sukses terakhir dalam jam; null bila belum pernah sukses */
  umur_jam: number | null;
  /** sejak kapan sistem punya data (tenant pertama, ISO); acuan bila belum pernah sukses */
  sejak: string | null;
  /** waktu email peringatan terakhir dikirim (ISO); null bila tak ada peringatan aktif */
  terakhir_dikirim: string | null;
  /** penyedia email (SMTP/Resend) sudah terkonfigurasi */
  email_siap: boolean;
  /** jumlah super admin yang akan menerima email peringatan */
  penerima: number;
}

/**
 * Satu KELOMPOK galat pada log error platform (panel super admin). Baris di
 * database tetap satu-per-kejadian; kelompok ini hasil agregasi berdasarkan
 * `sidik` (status + metode + pola jalur + pesan) supaya satu masalah yang
 * terjadi ribuan kali tampil sebagai satu baris, bukan ribuan.
 */
export interface ErrorLogKelompokRow {
  /** sidik jari kelompok — dipakai sebagai id untuk membuka detailnya */
  sidik: string;
  status: number;
  metode: string;
  /** pola jalur ter-normalisasi, mis. `/api/bahan/:id` */
  jalur_pola: string;
  pesan: string;
  jumlah: number;
  pertama_pada: string;
  terakhir_pada: string;
  /** berapa akun berbeda yang mengalaminya (0 bila semua anonim) */
  jumlah_user: number;
  /** berapa perusahaan berbeda yang terdampak (0 bila tanpa perusahaan) */
  jumlah_perusahaan: number;
}

/** Satu KEJADIAN galat (baris mentah) — dipakai pada detail kelompok. */
export interface ErrorLogKejadianRow {
  id: string;
  waktu: string;
  status: number;
  metode: string;
  /** jalur apa adanya TANPA query string */
  jalur: string;
  pesan: string;
  /** jejak tumpukan — hanya untuk 5xx */
  stack: string | null;
  user_nama: string | null;
  user_email: string | null;
  peran: string | null;
  perusahaan_nama: string | null;
  ip: string | null;
  user_agent: string | null;
}

/** Ringkasan + daftar kelompok galat (GET /admin/error-log). */
export interface ErrorLogDto {
  /** rentang hari yang dicakup ringkasan & daftar */
  hari: number;
  /** total kejadian dalam rentang (sebelum penyaringan status) */
  total: number;
  /** kejadian 5xx — bug server */
  total_5xx: number;
  /** kejadian 4xx — penolakan (validasi/izin/tak ditemukan/rate limit) */
  total_4xx: number;
  /**
   * Jumlah kelompok BERBEDA dalam rentang `hari` — dihitung SQL atas populasi
   * penuh, sengaja TANPA saringan status/pencarian, sejajar dengan ketiga
   * medan `total*` di atasnya.
   *
   * Sampai 2026-09-03 ia diturunkan dari `rows.length`, jadi ia ikut menyusut
   * saat tab disaring DAN tercekik di langit-langit daftar (200) tanpa satu
   * penanda pun. `rows` sendiri tetap berlangit-langit; pemotongannya diumumkan
   * lewat header `X-Kakarut-Terpotong`, bukan lewat medan ini.
   */
  jumlah_kelompok: number;
  rows: ErrorLogKelompokRow[];
}

/** Detail satu kelompok galat (GET /admin/error-log/:sidik). */
export interface ErrorLogDetailDto {
  kelompok: ErrorLogKelompokRow;
  /** kejadian terbaru pada kelompok ini (terbaru dulu) */
  kejadian: ErrorLogKejadianRow[];
}

/** Satu entri riwayat kegiatan pada faktur (jejak ubah tahap). */
export interface FakturLogRow {
  id: string;
  aksi: string;
  detail: string | null;
  oleh: string | null;
  waktu: string;
}

/** Kegiatan seorang karyawan pada faktur — pelacakan per orang. */
export interface AktivitasRow {
  id: string;
  jalur: JenisPengadaan;
  aksi: string;
  detail: string | null;
  cabang: string | null;
  faktur_id: string;
  waktu: string;
}

export interface BahanDto {
  id: string;
  slug: string;
  /** kode produk ringkas (otomatis/manual); null utk bahan lama sebelum backfill */
  kode: string | null;
  nama: string;
  harga_beli: number | null;
  isi: number;
  /** satuan kerja/resep (stok, resep, konsumsi, HPP): pcs, gr, ml, butir, dst */
  satuan: string;
  /** satuan beli/pembelian (mis. "dus"); null = beli langsung dalam satuan */
  satuan_beli: string | null;
  /** lacak stok: dipotong saat menjual, ditambah saat membeli/produksi */
  track_stok: boolean;
  /** ambang batas stok minimum di CK/kantor (0 = pakai rasio default) */
  stok_minimum: number;
  /** ambang stok minimum khusus cabang toko (0 = ikut stok_minimum) */
  stok_minimum_toko: number;
  /** pengali biaya resep → harga per batch bahan produksi (1 = mengikuti biaya resep) */
  overhead_x: number;
  harga_per_unit: number | null;
  kategori: BahanKategori;
  pengadaan: JenisPengadaan;
  /**
   * Lokasi produksi bahan jalur "produksi": "ck" (Central Kitchen, default) atau
   * "cabang" (diproduksi kitchen/bar di cabang store sesuai `divisi_produksi` —
   * hasil masuk stok cabang itu). Diabaikan untuk pengadaan "beli".
   */
  produksi_di: ProduksiDi;
  /**
   * PENUGASAN DIVISI resep saat produksi_di = "cabang": "kitchen" (default)
   * atau "bar". Role kitchen hanya boleh memproduksi resep divisi kitchen;
   * role bar hanya resep divisi bar. Diabaikan saat produksi_di = "ck".
   */
  divisi_produksi: DivisiProduksi;
  /**
   * Cabang PRODUSEN saat produksi_di = "cabang": id cabang store yang
   * kitchen/bar-nya (sesuai divisi_produksi) memproduksi bahan ini. KOSONG =
   * semua cabang store. Cabang di luar daftar dipenuhi lewat jalur CK. Selalu
   * [] untuk produksi_di = "ck".
   */
  produksi_branch_ids: string[];
  catatan: string | null;
  is_packaging: boolean;
  is_complement: boolean;
  /** boleh dibeli eceran per pcs; false = pembulatan per kemasan `isi` (jalur beli) */
  boleh_eceran: boolean;
  /** MINIMAL BELANJA (MOQ): jumlah beli minimum saat belanja otomatis (0 = tanpa minimum) */
  min_beli: number;
  /** MASA SIMPAN (hari) setelah masuk stok — dasar exp otomatis lot; 0 = tak diatur */
  masa_simpan_hari: number;
  /** LEAD TIME (hari): beli = lama pesanan datang; produksi = lama proses; 0 = tanpa info */
  lead_time_hari: number;
  /** FOTO BAHAN JADI hasil produksi (halaman Resep) — null = belum diunggah */
  foto_hasil_url: string | null;
  /** FOTO CARA PACKING hasil produksi (halaman Resep) — null = belum diunggah */
  foto_packing_url: string | null;
  is_active: boolean;
  /** nama supplier UTAMA bahan ini (null = belum diatur) */
  supplier_utama: string | null;
  /** jumlah supplier yang terdaftar untuk bahan ini */
  jumlah_supplier: number;
  /**
   * DI SIMPAN DI MANA: rak per cabang (CK & cabang store) tempat bahan ini
   * disimpan. READ-ONLY di daftar — diatur di Stok → Tempat Penyimpanan
   * (bukan di form Bahan Baku). Kosong = belum diatur di rak mana pun.
   */
  rak_lokasi: RakLokasi[];
}

/** Satu penempatan bahan di rak sebuah cabang (untuk kolom "Rak simpan" daftar Bahan Baku). */
export interface RakLokasi {
  branch_id: string;
  branch_nama: string;
  branch_tipe: "store" | "central_kitchen" | "kantor";
  rak_id: string;
  rak_nama: string;
}

/** Mode impor CSV bahan baku. */
export type BahanImportMode = "perbarui" | "tambah";

/**
 * Satu baris impor CSV bahan baku (hasil parse di web → dikirim ke server).
 * Cocok dengan bahan lewat `kode` (bila ada) lalu slug (nama). `jenis`
 * (pengadaan) hanya diterapkan pada bahan BARU.
 *
 * SEMUA field selain `nama` OPSIONAL, dan absennya BERARTI SESUATU:
 *
 *   - field ADA  → nilainya dipakai (termasuk `false`, `0`, dan `null` — itu
 *     perintah yang sah: mengosongkan catatan, mematikan `kemasan`, dst);
 *   - field TIDAK ADA → pada bahan LAMA nilainya DIBIARKAN apa adanya; pada
 *     bahan BARU barulah default dipakai.
 *
 * Bedanya bukan kosmetik. Berkas CSV yang cuma berisi `nama,harga_beli` —
 * bentuk yang paling lazim dipakai memperbarui harga dari daftar supplier —
 * dulu menulis default ke SELURUH kolom lain pada tiap bahan yang cocok:
 * `isi` balik ke 1 (satu dus isi 24 jadi isi 1 → HPP per botol 24× lipat),
 * `satuan` jadi "pcs", `kategori` jadi "lain", `kemasan`/`complement` mati,
 * `stok_minimum` nol. Semuanya tanpa satu pun pesan, dengan spanduk hijau
 * "✅ Impor selesai — 12 diperbarui" di layar.
 */
export interface BahanImportRow {
  kode?: string | null;
  nama: string;
  kategori?: string;
  jenis?: JenisPengadaan;
  harga_beli?: number;
  isi?: number;
  satuan?: string;
  satuan_beli?: string | null;
  stok_minimum?: number;
  /** minimal belanja (MOQ); 0 = tanpa minimum */
  min_beli?: number;
  boleh_eceran?: boolean;
  lacak_stok?: boolean;
  /** kemasan take-away (is_packaging) */
  kemasan?: boolean;
  /** complement (×0.5 dine-in) */
  complement?: boolean;
  /** masa simpan (hari); 0 = tak diatur */
  masa_simpan_hari?: number;
  /** lead time (hari); 0 = tanpa info */
  lead_time_hari?: number;
  catatan?: string | null;
}

/** Ringkasan hasil impor CSV bahan baku. */
export interface BahanImportResult {
  ditambah: number;
  diperbarui: number;
  /** bahan yang tadinya di Tempat Sampah (nonaktif) lalu dipulihkan oleh impor */
  dipulihkan: number;
  dilewati: number;
  gagal: { nama: string; alasan: string }[];
}

/**
 * Satu supplier yang terdaftar untuk sebuah bahan (info "beli di mana").
 * is_utama = supplier utama/langganan (maksimal satu per bahan).
 */
export interface BahanSupplierDto {
  id: string;
  supplier_id: string;
  nama: string;
  telepon: string | null;
  alamat: string | null;
  is_utama: boolean;
}

/**
 * Satu LANGKAH CARA MASAK bahan produksi (urut sesuai sort_order). Dikelola
 * owner/admin di halaman Resep; dibaca semua pelaksana produksi (kitchen,
 * bar, tim CK). foto_url = foto proses langkah itu (opsional).
 */
export interface BahanLangkahRow {
  id: string;
  teks: string;
  foto_url: string | null;
}

/**
 * Satu baris resep produksi (BOM) bahan jadi: kebutuhan bahan mentah per
 * SATU BATCH (isi) bahan jadi.
 */
export interface BahanResepRow {
  ingredient_id: string;
  nama: string;
  satuan: string;
  /** kebutuhan per 1 batch (isi) bahan jadi */
  qty: number;
  harga_per_unit: number;
  track_stok: boolean;
}

export interface KomponenDto {
  ingredient_id: string;
  slug: string;
  nama: string;
  qty: number;
  satuan: string;
  track_stok: boolean;
  harga_per_unit: number | null;
  is_packaging: boolean;
  is_complement: boolean;
}

/**
 * BARIS DAFTAR INDUK sederhana — `{id, nama, sort_order}`.
 *
 * Dipakai DUA rute, dan penyebutan itu bukan kerapian: sampai 2026-09-10
 * komentar di sini berbunyi "Kategori menu (master data)" sementara **lima**
 * pemanggil web memakainya untuk `GET /kategori-bahan`, dan `GET /kategori` —
 * rute yang tipe ini dinamai untuknya — dibaca lewat TIGA salinan lokal.
 * Keduanya lolos hanya karena bentuknya identik hari ini.
 *
 *   · `/api/kategori`        — kategori MENU (GET, POST 201, PATCH)
 *   · `/api/kategori-bahan`  — kategori BAHAN & perlengkapan (idem)
 *
 * Balasan tulis `/api/satuan` memakai `SatuanDto`, bukan ini — lihat di bawah.
 * Perakit tunggalnya `barisMaster()` di `apps/server/src/lib/baris-master.ts`.
 */
export interface KategoriDto {
  id: string;
  nama: string;
  sort_order: number;
}

/**
 * Jenis sajian sebuah kategori MENU — dasar hitungan "🍜 Makanan / 🥤 Minuman"
 * di papan pesanan (permintaan pemilik, 2026-11-08). Diatur per kategori;
 * kategori baru ditebak dari namanya (`tebakJenisKategori`).
 */
export type JenisMenu = "makanan" | "minuman";

/** `GET /kategori` (kategori MENU) — kategori bahan tetap `KategoriDto`. */
export interface KategoriMenuDto extends KategoriDto {
  jenis: JenisMenu;
}

/**
 * Satuan bahan (master data) — sumber pilihan dropdown satuan.
 *
 * `dipakai` kini dikirim oleh KETIGA metode (`GET`, `POST` 201, `PATCH`).
 * Sampai 2026-09-10 hanya `GET` yang mengirimnya, sementara `SatuanSelect.tsx`
 * sudah mengetik balasan `POST` sebagai `SatuanDto` — jadi tipenya menjanjikan
 * medan yang tak pernah ada (terukur dari kawat: `has("dipakai")` = false).
 * Yang menahannya dari jadi bug cuma kebetulan bahwa satu-satunya pembacanya
 * `.nama`. Diperbaiki dari sisi server supaya klien yang menyisipkan hasil
 * `POST` ke dalam daftar hasil `GET` tak menaruh baris cacat di sana.
 */
export interface SatuanDto {
  id: string;
  nama: string;
  sort_order: number;
  /** Jumlah bahan yang memakai satuan ini (sebagai satuan resep atau satuan beli). */
  dipakai: number;
}

/** Satu baris "Tambah Bahan Baku" (bulk) — selalu jalur beli. */
export interface BahanBulkRow {
  kode?: string | null;
  nama: string;
  harga_beli: number;
  isi: number;
  satuan: string;
  satuan_beli?: string | null;
  kategori: BahanKategori;
  track_stok: boolean;
  stok_minimum: number;
  boleh_eceran: boolean;
  /** minimal belanja (MOQ); 0 = tanpa minimum */
  min_beli?: number;
  /** masa simpan (hari); 0 = tak diatur */
  masa_simpan_hari?: number;
  /** lead time (hari); 0 = tanpa info */
  lead_time_hari?: number;
  /** kemasan take-away */
  is_packaging?: boolean;
  /** complement (×0.5 dine-in) */
  is_complement?: boolean;
  catatan?: string | null;
}

/**
 * ADD-ON PER MENU — satu pilihan di dalam grup (mis. "Extra mie", "Tanpa sayur").
 *
 * `harga` per SATU kali pilih (0 = gratis). `ingredient_id` + `qty_bahan`
 * (opsional, berpasangan) menautkannya ke bahan: positif = memakai lebih,
 * negatif = memakai kurang (dilantai 0 per baris). Takarannya per satu kali
 * pilih; dipilih ×2 = dua kalinya.
 */
export interface MenuAddonDto {
  id: string;
  nama: string;
  harga: number;
  /** batas berapa kali boleh dipilih per porsi; null = s/d BATAS_JUMLAH_ADDON */
  maks_jumlah: number | null;
  ingredient_id: string | null;
  ingredient_nama: string | null;
  satuan: string | null;
  qty_bahan: number | null;
  /** false = sementara tak tersedia (mis. telur habis) — tak ditawarkan kasir */
  is_active: boolean;
  /**
   * Perubahan HPP per SATU kali pilih (bisa negatif). null untuk peran tanpa
   * hak melihat biaya — ditahan `tanpaBiayaMenu`, sama seperti `hpp`.
   */
  hpp_delta: number | null;
}

/**
 * Grup add-on. WAJIB = `min_pilih >= 1`; `maks_pilih` null = bebas. Yang
 * dihitung min/maks adalah add-on BERBEDA yang dipilih — "Extra mie ×2" tetap
 * satu pilihan.
 */
export interface MenuAddonGroupDto {
  id: string;
  nama: string;
  min_pilih: number;
  maks_pilih: number | null;
  addons: MenuAddonDto[];
}

/** Pilihan add-on pada satu baris — bentuk PERMINTAAN (keranjang → server). */
export interface PilihanAddon {
  id: string;
  /** berapa kali dipilih untuk SETIAP porsi baris ini (≥ 1) */
  jumlah: number;
}

/**
 * SNAPSHOT add-on pada baris bill / pesanan — nama & harga SAAT dipilih.
 * Harga add-on sudah termasuk di `harga_satuan` barisnya; ini untuk
 * ditampilkan (tiket dapur, papan, bon, struk). `addon_id` null bila add-on
 * aslinya sudah tak ada di katalog.
 */
export interface AddonBarisDto {
  addon_id: string | null;
  grup_nama: string;
  nama: string;
  harga: number;
  jumlah: number;
}

export interface MenuDto {
  id: string;
  nama: string;
  /** kode menu opsional (mis. "A1"), untuk kasir & daftar menu */
  kode: string | null;
  /**
   * ISI menu untuk PEMBELI — mis. "1 baso urat besar, 2 baso kecil, 1 mie".
   * Tampil di Daftar Menu (layar & cetak) dan di kartu menu kasir.
   *
   * SENGAJA bukan turunan `komponen`: resep itu dokumen BIAYA — takarannya
   * boleh pecahan hasil konversi gram (mis. 0,7576 butir) dan memuat kemasan
   * serta pelengkap yang tak pantas dicetak. Form menyediakan tombol
   * isi-otomatis dari resep sebagai titik awal, teksnya lalu dirapikan
   * pemilik. null = tak ditampilkan.
   */
  deskripsi: string | null;
  tipe: MenuTipe;
  category_id: string;
  kategori: string;
  mult: number | null;
  base_menu_id: string | null;
  base_menu_nama: string | null;
  base_mult: number | null;
  harga_jual: number;
  image_url: string | null;
  /**
   * Target waktu penyajian (DETIK) — berapa lama menu ini seharusnya selesai
   * sejak pesanan masuk. null = belum ditetapkan, dan laporan durasi tidak
   * menilai menu tanpa target: menuduh terlambat terhadap angka yang tak
   * pernah dipilih siapa-siapa cuma melatih orang mengabaikan laporannya.
   */
  target_durasi_detik: number | null;
  is_active: boolean;
  sort_order: number;
  /** pembatasan lokasi (mode Pro) — [] = tampil di semua cabang */
  branch_ids: string[];
  komponen: KomponenDto[];
  /** dihitung live */
  hpp: number | null;
  hpp_dine_in: number | null;
  harga_saran: number | null;
  harga_jual_bulat: number | null;
  food_cost_persen: number | null;
  /**
   * Grup add-on yang ditawarkan kasir saat menu ini masuk keranjang.
   * [] = tanpa add-on (menu langsung masuk keranjang seperti biasa).
   */
  addon_groups: MenuAddonGroupDto[];
}

/**
 * Varian `MenuDto` yang angka biayanya PASTI ada — keluaran `toMenuDto`,
 * sebelum penyaring peran.
 *
 * Dua tipe untuk satu bentuk, dan itu disengaja: DI DALAM server angka biaya
 * selalu ada (analisis harga & "terapkan saran" menghitung dengannya, dan
 * `hitungHargaMenu` menjumlahkannya), sementara DI KABEL ia boleh ditahan
 * untuk peran yang tak berhak. Tanpa pembedaan ini pilihannya cuma menaburkan
 * `!` di situs-situs perhitungan — yang berarti membuang justru pemeriksaan
 * yang menjaga penyaringnya benar.
 */
export type KomponenDtoPenuh = KomponenDto & { harga_per_unit: number };
export type MenuDtoPenuh = MenuDto & {
  hpp: number;
  hpp_dine_in: number;
  harga_saran: number;
  harga_jual_bulat: number;
  /**
   * TETAP nullable meski varian ini "pasti punya angka biaya".
   *
   * Bedanya bukan izin melainkan KETERHITUNGAN: `hpp` selalu ada karena ia
   * jumlah komponen, sementara food cost adalah PEMBAGIAN dan penyebutnya
   * (`harga_jual`) boleh nol — menu komplimen itu sah. Menuliskannya `number`
   * di sini adalah janji yang tak bisa ditepati, dan janji itulah yang dulu
   * membuat menu gratis dinilai 0% hijau.
   */
  food_cost_persen: number | null;
  komponen: KomponenDtoPenuh[];
};

/** Varian `BahanDto` yang harganya PASTI ada — keluaran `toDto` bahan. */
export type BahanDtoPenuh = BahanDto & { harga_beli: number; harga_per_unit: number };

/**
 * Satu bahan penyumbang HPP sebuah menu — dipakai halaman Analisis Harga untuk
 * menjawab "kenapa food cost menu ini naik padahal harga jualnya tak diubah".
 */
export interface PenyumbangHpp {
  ingredient_id: string;
  nama: string;
  qty: number;
  satuan: string;
  harga_per_unit: number;
  /** qty × harga_per_unit — rupiah yang bahan ini sumbangkan ke HPP */
  kontribusi: number;
  /**
   * Porsi bahan ini terhadap HPP menu. `null` bila HPP-nya NOL: tak ada biaya
   * untuk dibagi, dan "0%" di sana menjawab pertanyaan yang tak pernah bisa
   * dijawab.
   */
  persen_hpp: number | null;
  /** ingredients.updated_at — kapan harga bahan ini terakhir bergerak */
  bahan_diperbarui: string;
  /** MAX(productions.laporan_harga_at) — kapan harganya terakhir DILAPORKAN */
  harga_dilaporkan_pada: string | null;
}

/**
 * Satu baris Analisis Harga: MenuDto + jejak waktu. Bila `menu_diperbarui`
 * jauh lebih tua dari `bahan_diperbarui` penyumbang terbesarnya, artinya yang
 * bergerak adalah harga BAHAN, bukan harga jual menu.
 */
/**
 * Baris analisis harga — `MenuDtoPenuh`, bukan `MenuDto`.
 *
 * `GET /menu/analisis-harga` ber-`requireRole("owner","admin")`, jadi barisnya
 * TAK PERNAH melewati penyaring biaya; angkanya selalu ada, dan layar analisis
 * memang menghitung dengannya (ambang food cost, selisih harga saran).
 */
export interface AnalisisHargaRow extends MenuDtoPenuh {
  /** menus.updated_at — kapan menu (termasuk harga jualnya) terakhir disimpan */
  menu_diperbarui: string;
  /** ambang food cost perusahaan (%) — disalin agar klien tak perlu query lain */
  food_cost_maks: number;
  /** penyumbang HPP terbesar (maks 5), urut kontribusi menurun */
  penyumbang: PenyumbangHpp[];
}

/** Dari mana perubahan harga jual menu berasal. */
export type SebabHargaMenu = "buat" | "manual" | "terapkan_saran";

/** Satu baris riwayat perubahan harga jual sebuah menu. */
export interface MenuPriceLogRow {
  id: string;
  menu_id: string;
  /** null = baris pertama (menu baru dibuat) */
  harga_lama: number | null;
  harga_baru: number;
  mult_lama: number | null;
  mult_baru: number | null;
  sebab: SebabHargaMenu;
  /** nama pengubah; null bila akunnya sudah dihapus */
  oleh: string | null;
  created_at: string;
}

/**
 * Jenis kejadian di garis waktu sebuah bahan (`GET /bahan/:id/riwayat-resep`).
 *
 * `harga_bahan` adalah yang membedakan garis waktu ini dari sekadar log tulis:
 * ia mencatat kejadian yang ASALNYA bahan LAIN — salah satu bahan penyusun
 * resep ini bergerak harganya, jadi biaya per batch resep ini ikut bergeser
 * tanpa seorang pun menyentuh resepnya. Itu pertanyaan yang paling sering
 * ditanyakan tentang layar Resep, dan sebelum tabel ini tak ada satu pun
 * tempat yang bisa menjawabnya.
 */
export type JenisJejakBahan = "buat" | "resep" | "harga_sendiri" | "harga_bahan";

/** Lewat pintu mana perubahannya masuk. */
export type SebabJejakBahan = "buat" | "manual" | "impor" | "resep" | "laporan_harga";

/** Satu baris riwayat resep & harga sebuah bahan. */
export interface JejakBahanRow {
  id: string;
  jenis: JenisJejakBahan;
  sebab: SebabJejakBahan;
  /** kalimat siap tampil, mis. "Tepung: Rp 12.000 → Rp 12.500 (200 gr/batch)" */
  detail: string;
  /** harga_beli TERSIMPAN bahan ini; null bila kejadiannya tak menggesernya */
  harga_lama: number | null;
  harga_baru: number | null;
  /** biaya bahan per batch HASIL HITUNG resep; null bila tak relevan */
  biaya_lama: number | null;
  biaya_baru: number | null;
  /** nama pelaku; null bila akunnya sudah dihapus atau perubahannya dari sistem */
  oleh: string | null;
  created_at: string;
}

/**
 * Balasan `GET /bahan/:id/riwayat-resep`.
 *
 * OBJEK, bukan larik telanjang — berbeda dari `riwayat-harga` di sebelahnya,
 * dan bedanya bukan selera. Larik telanjang di sana dipertahankan karena build
 * ponsel lama membacanya `as List`, dan penanda pemotongannya karena itu harus
 * menumpang header. Pintu ini baru: belum ada klien yang perlu dijaga, jadi
 * "daftarnya dipotong" ditulis sebagai medan yang tak bisa hilang di proxy
 * mana pun.
 */
export interface JejakBahanDto {
  rows: JejakBahanRow[];
  /** true = masih ada yang lebih lama dari yang dikirim */
  terpotong: boolean;
}

/** Ringkasan hasil POST /menu/terapkan-saran. */
export interface TerapkanSaranHasil {
  diperbarui: number;
  dilewati: number;
  rincian: Array<{
    menu_id: string;
    nama: string;
    harga_lama: number;
    harga_baru: number;
    /** false = harga sudah sama dengan saran, tak ada yang diubah */
    diperbarui: boolean;
  }>;
}

/** Satu bahan yang harga acuannya akan bergeser oleh sebuah laporan harga. */
export interface DampakBahan {
  ingredient_id: string;
  nama: string;
  satuan: string;
  acuan_lama: number;
  acuan_baru: number;
  /** berapa menu yang memakai bahan ini (langsung maupun lewat menu dasar) */
  jumlah_menu_terdampak: number;
}

/** Satu menu yang food cost-nya melewati ambang GARA-GARA laporan harga ini. */
export interface DampakMenu {
  menu_id: string;
  nama: string;
  food_cost_lama: number;
  food_cost_baru: number;
}

/**
 * Pratinjau dampak "Laporan Harga" — dihitung server tanpa menulis apa pun,
 * supaya user tahu bahwa mencatat nota juga menggeser harga acuan bahan
 * (dan karenanya HPP semua menu yang memakainya).
 */
export interface DampakLaporanHarga {
  food_cost_maks: number;
  bahan: DampakBahan[];
  /** menu yang SEBELUMNYA di bawah ambang dan setelah ini melewatinya */
  menu_lewat_ambang: DampakMenu[];
}

/** Bahan yang MEMBATASI sisa porsi sebuah menu (saldo ÷ qty paling kecil). */
export interface MenuStokPembatas {
  ingredient_id: string;
  nama: string;
  saldo: number;
  satuan: string;
  qty_per_porsi: number;
}

/**
 * Ketersediaan (sisa porsi) sebuah menu di satu cabang — diturunkan dari saldo
 * stok bahan terlacak. `porsi` = berapa porsi lagi yang bisa dibuat
 * (min saldo/qty per porsi atas semua bahan pembatas); `null` bila menu tak
 * punya bahan terlacak yang membatasi (dianggap tak terbatas).
 */
export interface MenuStokDto {
  menu_id: string;
  porsi: number | null;
  /** bahan pembatas porsi; null bila porsi null (tak terbatas) */
  pembatas: MenuStokPembatas | null;
}

/**
 * Satu bahan yang TAK CUKUP untuk sebuah keranjang — bentuk yang sama dengan
 * yang dipakai gerbang `blokir_jual_minus` saat menolak, jadi apa yang dipracek
 * dan apa yang ditolak menyebut angka yang sama.
 */
export interface BahanKurangDto {
  ingredient_id: string;
  nama: string;
  satuan: string;
  /** saldo cabang saat dipracek */
  saldo: number;
  /** kebutuhan SELURUH keranjang atas bahan ini, bukan satu baris */
  butuh: number;
}

/**
 * Jawaban pracek stok atas SELURUH KERANJANG (`POST /api/penjualan/cek-stok`).
 *
 * KENAPA RUTE INI ADA, dan kenapa `MenuStokDto` tak cukup. Sampai 2026-09-06
 * satu-satunya bahan peringatan kasir adalah `GET /menu/ketersediaan`, yang
 * menjawab PER MENU. Komentar gerbangnya sendiri di `penjualan/service.ts`
 * sudah menyatakan itu tak setara: "dua menu berbeda bisa memperebutkan bahan
 * yang sama dalam satu struk, dan hanya jumlah inilah yang tahu."
 *
 * Terukur lewat HTTP pada DB gerbang, 2026-09-06: dari 57 menu, 38 (dua
 * pertiga) berbagi bahan pembatas dengan menu lain — 12 kelompok. Keranjang
 * 20 "Premium Basooopa B" (sisa porsi 26) + 20 "Favorit Set 1" (sisa porsi 40)
 * membuat KEDUA klien diam — tiap baris di bawah porsinya sendiri — sementara
 * `POST /penjualan` menolak dengan "Stok tidak cukup: Baso aci jando (sisa 80
 * butir, butuh 100)". Kasir berdiri di depan tamu dengan layar yang bersih.
 *
 * Rute ini menjawab dengan ARITMETIKA YANG SAMA dengan gerbangnya
 * (`kebutuhanKeranjang` + `bahanKurang` + `gerbangBerlaku`), bukan dengan
 * salinan yang kebetulan cocok hari ini.
 */
export interface CekStokResult {
  /**
   * Setelan perusahaan saat pracek dijalankan. Klien memerlukannya untuk tahu
   * apakah kekurangan di bawah ini NASIHAT (setelan mati: pesanan tetap
   * diterima, saldo boleh minus) atau RAMALAN PENOLAKAN.
   */
  blokir_jual_minus: boolean;
  /**
   * `true` bila `POST /penjualan` atas keranjang INI akan ditolak. Bukan
   * sekadar `kurang.length > 0`: gerbangnya sengaja DILEWATI untuk open bill
   * (barangnya sudah dimasak) dan sinkron offline, jadi pracek yang mengabaikan
   * itu akan menjanjikan penolakan yang tak akan terjadi.
   */
  akan_ditolak: boolean;
  /** kosong bila cukup; selalu dihitung, bahkan saat setelannya mati */
  kurang: BahanKurangDto[];
  /**
   * Kalimat yang PERSIS SAMA dengan pesan penolakan server (`pesanStokKurang`),
   * atau `null` bila cukup. Dikirim jadi kalimat, bukan dirakit ulang klien:
   * dua perakit akan menyimpang, dan yang dibaca kasir harus sama dengan yang
   * akan ia terima bila tetap menekan Bayar.
   */
  pesan: string | null;
}

/** Satu baris rencana penambahan stok dari menu: target porsi per menu. */
export interface RencanaMenuItem {
  menu_id: string;
  porsi: number;
}

/** Ringkasan menu pada preview rencana (untuk baca ulang & perkiraan omzet). */
export interface RencanaMenuRingkas {
  menu_id: string;
  nama: string;
  kode: string | null;
  porsi: number;
  harga_jual: number;
  /** porsi × harga_jual */
  omzet: number;
}

/** Kebutuhan satu bahan pada preview rencana-dari-menu. */
export interface RencanaBahanRow {
  ingredient_id: string;
  nama: string;
  satuan: string;
  pengadaan: JenisPengadaan;
  /** total kebutuhan = Σ porsi × qty per porsi */
  kebutuhan: number;
  /** saldo stok cabang TUJUAN saja (bukan + CK) — cocok dgn Kartu Stok cabang */
  saldo: number;
  /**
   * stok jadi CK yang benar-benar BISA DIJANJIKAN ke cabang ini: saldo fisik CK
   * dikurangi barang yang sudah dikirim tapi belum diterima cabang mana pun.
   * 0 bila tak ada CK. Potongan itu penting: saldo CK sengaja masih memuat
   * barang yang di jalan, jadi tanpa dipotong dua permintaan berturut-turut
   * akan sama-sama dijanjikan "tinggal kirim" dan saldo CK jadi minus.
   */
  saldo_ck: number;
  /** kekurangan cabang = max(0, kebutuhan − saldo cabang); 0 = stok cabang cukup */
  kurang: number;
  /** bagian kekurangan yang dipenuhi dgn KIRIM DARI STOK CK (transfer, bukan produksi baru) */
  kirim_ck: number;
  isi: number;
  /** baris faktur yang akan dibuat (null bila kurang = 0) */
  mode_faktur: "pcs" | "batch" | null;
  jumlah_faktur: number | null;
  /** kuantitas riil yang masuk stok dari faktur (jumlah × isi utk batch) */
  qty_faktur: number | null;
  harga_per_unit: number;
  estimasi_biaya: number | null;
  /** LEAD TIME bahan (hari): pesan/buat jauh-jauh hari (H-n); 0 = tanpa info */
  lead_time_hari: number;
  /**
   * DIVISI pelaksana saat produksi_di="cabang" ("kitchen"/"bar") — faktur
   * produksi cabang dipisah per divisi. null utk jalur lain.
   */
  divisi_produksi?: DivisiProduksi | null;
  /** khusus baris BAHAN PRODUKSI: nama bahan jadi yang membutuhkannya */
  untuk?: string | null;
  /**
   * Lokasi produksi (baris pengadaan "produksi"): "cabang" = diproduksi kitchen
   * di cabang tujuan (faktur lahir di cabang, tanpa kirim CK). Pada baris
   * BAHAN PRODUKSI: lokasi produksi bahan jadi yang dilayaninya — "cabang"
   * berarti belanjanya dikirim ke cabang. Null/absen = CK (perilaku lama).
   */
  produksi_di?: ProduksiDi | null;
}

/** Preview rencana penambahan stok dari target porsi menu. */
export interface RencanaMenuPreview {
  menus: RencanaMenuRingkas[];
  /** Σ porsi × harga_jual — untuk menyamakan rencana dengan target omzet */
  perkiraan_omzet: number;
  bahan: RencanaBahanRow[];
  /**
   * BELANJA BAHAN PRODUKSI: bahan mentah (resep) yang dibutuhkan bahan jadi
   * yang akan diproduksi — kekurangan dihitung terhadap stok cabang PELAKSANA
   * (Central Kitchen bila ada). Terpisah dari belanja produk langsung jadi.
   */
  bahan_produksi: RencanaBahanRow[];
  total_estimasi_biaya: number;
  /** jumlah bahan kurang per jalur (baris faktur yang akan dibuat) */
  jumlah_produksi: number;
  jumlah_beli: number;
  jumlah_beli_produksi: number;
  /** jumlah bahan yang akan DIKIRIM dari stok CK (transfer, tanpa produksi baru) */
  jumlah_kirim: number;
}

/** Hasil pembuatan faktur otomatis dari rencana menu (null = jalur tak perlu). */
export interface RencanaFakturResult {
  /** id rencana — pengelompok semua faktur satu submit (Data Permintaan Stok) */
  rencana_id: string;
  /** nomor dokumen permintaan (PM-xxxx); null bila tak ada faktur yang lahir */
  nomor_permintaan: string | null;
  produksi: { faktur_id: string; jumlah_baris: number } | null;
  /**
   * Faktur produksi DI CABANG tujuan (bahan ber-produksi_di "cabang"): lahir di
   * cabang store, dikerjakan kitchen cabang, hasil langsung masuk stok cabang.
   */
  produksi_cabang: { faktur_id: string; jumlah_baris: number } | null;
  beli: { faktur_id: string; jumlah_baris: number } | null;
  /** faktur beli BAHAN PRODUKSI (bahan mentah resep) — terpisah dari beli produk jadi */
  beli_produksi: { faktur_id: string; jumlah_baris: number } | null;
  /** faktur KIRIM DARI STOK CK (transfer stok jadi CK → cabang, tanpa produksi baru) */
  kirim: { faktur_id: string; jumlah_baris: number } | null;
}

/** Satu bagian (Produksi / Beli) dari sebuah permintaan tambah stok. */
export interface PermintaanStokBagian {
  faktur_id: string;
  jumlah_baris: number;
  /** status "paling awal" di antara baris faktur (tahap terkini) */
  status: KonfirmasiStatus;
  total: number;
}

/**
 * Bagian FAKTUR BELI PERLENGKAPAN (BP-) sebuah permintaan — status memakai
 * pipeline perlengkapan (menunggu dibeli → tiba di CK / batal); "sebagian" =
 * campuran tiba & batal.
 */
export interface PermintaanStokBagianPerlengkapan {
  faktur_id: string;
  jumlah_baris: number;
  status: BeliPerlengkapanStatus | "sebagian";
  total: number;
}

/**
 * Satu permintaan "Tambah Stok dari Menu": gabungan faktur Produksi + Beli
 * yang lahir dari satu submit (dikelompokkan lewat productions.rencana_id).
 */
export interface PermintaanStokRow {
  rencana_id: string;
  /** nomor dokumen permintaan (PM-xxxx) — identitas tampil */
  nomor: string | null;
  /** ISO timestamp pembuatan permintaan */
  waktu: string;
  /** ringkasan menu/porsi ("50× BASOAC, 30× PYO") dari catatan faktur */
  catatan: string | null;
  /** cabang tujuan (store yang butuh stok); null bila hanya beli */
  tujuan_cabang: string | null;
  /** nama pembuat permintaan */
  pembuat: string | null;
  produksi: PermintaanStokBagian | null;
  /** produksi DI CABANG tujuan (kitchen cabang; hasil langsung masuk stok cabang) */
  produksi_cabang: PermintaanStokBagian | null;
  beli: PermintaanStokBagian | null;
  /** belanja bahan mentah untuk produksi (dari resep) */
  beli_produksi: PermintaanStokBagian | null;
  /** KIRIM DARI STOK CK: stok jadi yang sudah ada di CK, dipindah ke cabang */
  kirim: PermintaanStokBagian | null;
  /** faktur BELI PERLENGKAPAN (BP-) yang lahir bersama permintaan ini */
  beli_perlengkapan: PermintaanStokBagianPerlengkapan | null;
}

/**
 * Tiga keadaan satu permintaan stok — SATU sumber untuk badge di web dan
 * agregat `ringkas` di server. Aturannya di `permintaan-stok.ts`
 * (`statusPermintaan`); label & warnanya milik layar yang merendernya.
 *
 * `selesai_ada_ditolak` dipisahkan dari `selesai` dengan sengaja: permintaan
 * yang seluruh bagiannya ditolak juga tak menyisakan pekerjaan, dan
 * menyatukannya membuat kegagalan terbaca seperti keberhasilan di ubin.
 */
export type StatusPermintaan = "berjalan" | "selesai" | "selesai_ada_ditolak";

/**
 * Ringkasan antrean permintaan stok atas SELURUH populasi perusahaan — bukan
 * halaman yang sedang tampil.
 *
 * Alasannya sama persis dengan `RingkasPengadaan`: daftarnya berhalaman dan
 * server menaruh yang BELUM selesai lebih dulu, jadi ringkasan yang
 * dijumlahkan dari `rows` akan berbunyi "0 selesai" sampai orangnya
 * menelusuri ke halaman terakhir.
 *
 * Sengaja `Record<StatusPermintaan, number>`, bukan interface bermedan
 * tangan: keadaan keempat yang lahir besok TIDAK BISA lupa dihitung —
 * typecheck-nya merah di sini sebelum angkanya salah di layar.
 *
 * Ketiganya PARTISI: jumlahnya selalu tepat `PermintaanStokDaftar.total`.
 */
export type RingkasPermintaan = Record<StatusPermintaan, number>;

/**
 * Balasan `GET /rekomendasi/permintaan` — berhalaman per RENCANA, bukan per
 * baris.
 *
 * Satu entri `rows[]` dirakit dari banyak baris `productions` yang berbagi
 * `rencana_id` plus faktur BP- yang lahir bersamanya, jadi `total` adalah
 * cacah PERMINTAAN — bukan cacah baris, dan bukan cacah faktur.
 */
export interface PermintaanStokDaftar {
  rows: PermintaanStokRow[];
  /** cacah PERMINTAAN pada populasi perusahaan (tak ada saringan di rute ini) */
  total: number;
  page: number;
  /**
   * Disebutkan supaya klien tak perlu menebak — `/transfer-stok` lupa
   * menyebutnya dan itu terukur (lihat `lib/halaman-query.ts`).
   */
  per_page: number;
  ringkas: RingkasPermintaan;
}

/**
 * Status pipeline stok masuk: rencana (RAB) → dikerjakan → menunggu →
 * dikonfirmasi (masuk stok). 'ditolak' khusus jalur beli (kiriman ditolak
 * penerima; bisa dibatalkan → dikonfirmasi). Stok terhitung saat 'dikonfirmasi'.
 */
export type KonfirmasiStatus = "rencana" | "dikerjakan" | "menunggu" | "dikonfirmasi" | "ditolak";

/** Produksi in-house yang sedang berjalan (belum masuk saldo stok). */
export interface ProduksiBerjalan {
  /** total qty semua tahap berjalan (rencana + dikerjakan + menunggu) */
  qty: number;
  rencana: number;
  dikerjakan: number;
  menunggu: number;
}

/**
 * Ringkasan nilai rupiah stok — balasan `GET /stok/nilai` (semua peran).
 * Rumusnya `ringkasNilaiStok` di `nilai-stok.ts`. Sampai 2026-09-05 interface
 * ini hidup DI BERKAS ITU: "sudah di shared", tapi Lampiran A dan fikstur
 * kunci ponsel hanya membaca `types.ts` — lima kuncinya tercatat ponsel
 * sebagai hantu. Bentuk kawat tinggal di sini; rumusnya boleh di mana saja.
 */
export interface NilaiStokRingkas {
  /** Σ(saldo × harga per unit) atas baris bersaldo POSITIF. */
  nilai: number;
  /** banyak bahan yang benar-benar menyumbang rupiah (saldo > 0 & berharga) */
  bahan_bernilai: number;
  /** banyak bahan bersaldo minus — catatan belum lengkap, tak ikut dinilai */
  minus_bahan: number;
  /**
   * Besarnya (POSITIF) rupiah yang akan hilang dari total seandainya saldo
   * minus ikut dijumlahkan. Dibawa supaya layar bisa menyebut ongkos dari
   * catatan yang belum beres, bukan sekadar mencacahnya.
   */
  minus_nilai: number;
  /** bahan bersaldo positif yang `harga_beli`-nya masih 0 → nilainya tak terhitung */
  tanpa_harga_bahan: number;
}

export interface StokRowDto {
  ingredient_id: string;
  slug: string;
  nama: string;
  kategori: BahanKategori;
  isi: number;
  satuan: string;
  /**
   * Satuan KEMASAN saat membeli (mis. "dus", "kg") — null bila bahan ini
   * memang dibeli langsung dalam satuan kerjanya.
   *
   * Dibawa supaya halaman stok bisa menyebut PADANANNYA. Saldo disimpan dalam
   * satuan kerja (gr, ml, pcs) sedangkan belanja terjadi dalam kemasan, dan
   * yang membaca "20.113" tanpa keduanya tak punya cara tahu itu dua puluh
   * ribu apa — apalagi menghubungkannya dengan yang ia beli kemarin.
   */
  satuan_beli: string | null;
  /**
   * Harga beli TERKINI per satuan kerja (`harga_beli / isi`) — dasar penilaian
   * rupiah stok di ringkasan halaman Stok.
   *
   * 0 berarti bahan ini belum punya harga beli, bukan berarti gratis. Bedanya
   * penting: yang meringkas harus bisa MENCACAH bahan tak berharga, sebab
   * mengalikannya diam-diam menghasilkan nol dan membuat total kekurangan
   * tanpa jejak apa pun di layar.
   */
  harga_per_unit: number | null;
  /**
   * Saldo dalam SATUAN KEMASAN, mis. "\u2248 6,67 dus" \u2014 null bila bahan ini tak
   * dibeli per kemasan (`isi \u2264 1` atau `satuan_beli` kosong), atau saat saldonya
   * nol (padanan "0 dus" cuma mengulang nol).
   *
   * Dikirim jadi, bukan bahan mentah, khusus untuk klien yang tak bisa
   * mengimpor `qtyTeks` \u2014 mobile ditulis Flutter. Aturan yang sama dengan
   * baris kiriman (`qty_setara`): satu-satunya cara memastikan web dan mobile
   * tak pernah menulis satuan yang berbeda untuk angka yang sama.
   */
  saldo_setara: string | null;
  /** tempat penyimpanan dari entri masuk terkonfirmasi terakhir */
  tempat: string | null;
  tempat_id: string | null;
  stok_awal: number;
  produksi: number;
  /** SEMUA pengurang saldo: konsumsi (penjualan/produksi) + `kirim_keluar` */
  terpakai: number;
  /**
   * Bagian `terpakai` yang berupa KIRIMAN keluar (transfer ke lokasi lain),
   * bukan pemakaian. Dipisah supaya Central Kitchen tak membaca kiriman sebagai
   * konsumsi (laporan uji 31 Okt 2026). `terpakai − kirim_keluar` = pemakaian.
   */
  kirim_keluar: number;
  saldo: number;
  status: StokStatus;
  /** ambang batas stok minimum yang diatur untuk bahan ini (0 = pakai rasio default) */
  stok_minimum: number;
  /** produksi in-house yang belum masuk stok (rencana→dikerjakan→menunggu); null bila tak ada */
  produksi_berjalan: ProduksiBerjalan | null;
  /** pembelian (beli jadi) yang belum masuk stok (RAB→diproses→dikirim); null bila tak ada */
  pembelian_berjalan: ProduksiBerjalan | null;
}

/**
 * TRANSFER STOK — satu baris bahan pada faktur transfer antar lokasi
 * (CK↔cabang, cabang↔cabang). `pengadaan` dibawa agar tabel jelas menandai
 * bahan BELI (dibeli jadi) vs PRODUKSI (dibuat sendiri).
 */
export interface TransferStokItemRow {
  id: string;
  ingredient_id: string;
  nama: string;
  /** satuan kerja — SATU-SATUNYA label yang sah untuk `qty` */
  satuan: string;
  pengadaan: JenisPengadaan;
  /** jumlah dalam `satuan` (satuan kerja), tak pernah dalam satuan kemasan */
  qty: number;
  /**
   * `qty` + `satuan` yang SUDAH ditulis server, mis. "900 gr" — tampilkan apa
   * adanya. Ada agar web & mobile mustahil berbeda satuan (lihat qtyTeks()).
   */
  qty_teks: string;
  /**
   * setara kemasan beli, mis. "≈ 0,9 kg"; null bila bahan tak berkemasan.
   * PELENGKAP — boleh ditampilkan di samping `qty_teks`, tak boleh menggantikannya.
   */
  qty_setara: string | null;
  /** menunggu = dalam perjalanan; dikonfirmasi = diterima; ditolak = tak diterima */
  status: KonfirmasiStatus;
  alasan_tolak: string | null;
  /**
   * Jumlah yang BERANGKAT, dalam `satuan`. Sama dengan `qty` kecuali kiriman
   * diterima SEBAGIAN (kirim 10, terima 8): `qty` = yang tiba, `qty_dikirim`
   * = 10, selisihnya susut di perjalanan — mengurangi stok asal (sejak
   * 2026-10-31; dulu angka 10 hilang dari catatan, laporan uji 31 Okt 2026).
   */
  qty_dikirim: number;
}

/**
 * SATU BARIS KIRIMAN MASUK yang menunggu diterima — `GET /api/penerimaan`.
 *
 * 25 kunci, terukur lewat HTTP 2026-09-11. Bentuknya tak pernah dideklarasikan:
 * handler-nya menyebar hasil `select` (`{ ...r, qty_teks, qty_setara,
 * qty_dipesan_teks }`), dan `PenerimaanPage.tsx` mengetik ulang **21** medan —
 * empat yang dikirim tak disebutnya sama sekali.
 *
 * Yang paling mahal di antara keempatnya `qty_teks`, dan mahalnya terukur:
 * karena tipe lokal itu tak menyebutnya, layar Penerimaan **merakit ulang**
 * `formatAngka(qty) + satuan` di TIGA tempat — persis yang medan ini ada untuk
 * mencegah. Komentar `qtyTeks()` menuliskan sebabnya lebih dulu: menebak satuan
 * sendiri sudah pernah melahirkan **"900 kg" untuk barang yang sebenarnya 900
 * gr**, dan "batch" untuk barang bersatuan gram.
 *
 * `waktu` sengaja `string`: kolomnya `timestamp` (Drizzle → `Date`), dan yang
 * sampai ke kawat ISO-8601. Pelajaran `archived_at` pada `KaryawanRow` (#101)
 * dan `planExpiresAt` pada `CompanyRow` (#99) — perakitnya yang menerjemahkan,
 * supaya tipe yang tertulis di sini adalah tipe yang benar-benar dikirim.
 */
export interface PenerimaanRow {
  id: string;
  ingredient_id: string;
  bahan: string;
  /** isi per kemasan beli; dasar `qty_setara` */
  isi: number;
  /** SATUAN TAMPILAN: `qty` SELALU dinyatakan dalam ini */
  satuan: string;
  /** satuan kemasan — bahan teks setara, JANGAN dipasang ke `qty` */
  satuan_beli: string | null;
  qty: number;
  total_harga: number | null;
  /** ASAL-USUL input, BUKAN satuan */
  is_batch: boolean;
  catatan: string | null;
  waktu: string;
  prod_date: string;
  faktur_id: string | null;
  no_faktur: string | null;
  /** nomor faktur asal (PB-/PR-) */
  nomor: string | null;
  status: KonfirmasiStatus;
  /** jalur kiriman: beli (pemasok) / produksi (Central Kitchen) */
  jalur: JenisPengadaan;
  /** cabang penerima — terisi untuk tampilan Kantor "semua cabang" */
  cabang: string | null;
  supplier: string | null;
  tempat: string | null;
  qty_dipesan: number | null;
  alasan_tolak: string | null;
  /**
   * `qty` + `satuan` yang SUDAH ditulis server, mis. "900 gr" — tampilkan apa
   * adanya. Ada agar web & mobile mustahil berbeda satuan (lihat `qtyTeks()`).
   */
  qty_teks: string;
  /**
   * setara kemasan beli, mis. "≈ 0,9 kg"; null bila bahan tak berkemasan.
   * PELENGKAP — boleh ditampilkan di samping `qty_teks`, tak boleh
   * menggantikannya.
   */
  qty_setara: string | null;
  /** `qty_dipesan` dalam bentuk teks; null bila tak ada yang dipesan */
  qty_dipesan_teks: string | null;
}

/**
 * Jenis entri buku dana faktur — cermin `dana_tipe` di basis data.
 *
 * `cair` = pencairan RAB · `tambahan` = dana menyusul saat belanja melebihi
 * rencana · `kembali` = sisa yang dikembalikan (dikurangkan dari total).
 *
 * Sampai 2026-09-11 kosakata ini dieja DUA kali tanpa rumah bersama: sekali
 * sebagai `pgEnum` di skema, sekali diketik tangan di `FakturDetailPage.tsx`.
 * Ia salah satu dari LIMA pgEnum (dari 27) yang tak punya padanan di kontrak —
 * dua puluh dua sisanya sudah berpasangan, dan pasangan itu memang dijaga
 * (dibuktikan: menambah nilai karangan ke sebuah union memerahkan
 * `status-satu-kontrak`, bahkan pada union yang typecheck-nya diam).
 */
export type TipeDana = "cair" | "tambahan" | "kembali";

/**
 * SATU ENTRI BUKU DANA sebuah faktur — `GET /api/{produksi|pembelian}/dana/:id`.
 *
 * `waktu` sengaja `string`: kolomnya `timestamp` (Drizzle → `Date`), yang
 * sampai ke kawat ISO-8601. Kelas KEEMPAT kali berturut-turut sesudah
 * `planExpiresAt` (#99), `archived_at` (#101), dan `waktu` penerimaan (#106) —
 * perakitnya yang menerjemahkan, supaya tipe yang tertulis di sini adalah tipe
 * yang benar-benar dikirim.
 */
export interface DanaEntri {
  id: string;
  tipe: TipeDana;
  nominal: number;
  catatan: string | null;
  /** nama orang yang mencatatnya; null bila akunnya sudah dihapus */
  oleh: string | null;
  waktu: string;
}

/**
 * AMPLOP buku dana satu faktur.
 *
 * `total` dihitung SERVER dengan `kembali` DIKURANGKAN — bukan dijumlahkan.
 * Itu sebabnya ia dikirim alih-alih dibiarkan klien menjumlahkan `rows`:
 * penjumlahan yang lupa membalik tanda `kembali` memulangkan angka yang
 * terlalu besar, dan angka itu dibaca sebagai "dana efektif" di layar faktur.
 */
export interface BukuDanaFaktur {
  rows: DanaEntri[];
  /** dana efektif: cair + tambahan − kembali */
  total: number;
}

/** Satu FAKTUR transfer stok (nomor TF-) berisi banyak bahan. */
export interface TransferStokFaktur {
  faktur_id: string;
  /** nomor dokumen TF-xxxx */
  nomor: string | null;
  waktu: string;
  prod_date: string;
  asal_branch_id: string | null;
  asal_cabang: string | null;
  tujuan_branch_id: string | null;
  tujuan_cabang: string | null;
  catatan: string | null;
  dibuat_oleh: string | null;
  /**
   * agregat status baris; "sebagian" = ada yang ditolak di samping yang
   * diterima, ATAU ada baris yang tiba kurang dari yang dikirim
   */
  status: KonfirmasiStatus | "sebagian";
  items: TransferStokItemRow[];
}

/**
 * Stok READY satu bahan di cabang asal — dasar pemilih bahan & validasi qty
 * pada form Transfer Stok (hanya bahan berlacak-stok dengan saldo > 0).
 */
export interface TransferStokSaldoRow {
  ingredient_id: string;
  nama: string;
  /** satuan kerja — SATU-SATUNYA label yang sah untuk `saldo`/`dalam_jalan`/qty kirim */
  satuan: string;
  pengadaan: JenisPengadaan;
  /** saldo FISIK di lokasi asal (barang yang masih dalam perjalanan ikut terhitung) */
  saldo: number;
  /**
   * qty yang SUDAH dijanjikan keluar tapi belum diterima tujuan (kiriman &
   * transfer berstatus 'menunggu'). Barang ini fisik sudah lepas, jadi
   * `tersedia untuk transfer baru` = `saldo − dalam_jalan`.
   */
  dalam_jalan: number;
  /** isi per kemasan dalam `satuan` (1 = tanpa kemasan) */
  isi: number;
  /** satuan kemasan (mis. "kg"); null = tak diatur */
  satuan_beli: string | null;
  /**
   * true = qty kiriman WAJIB kelipatan `isi` — barang yang hanya bisa dibeli
   * per kemasan juga hanya boleh dikirim per kemasan. Pengecualiannya satu:
   * qty = seluruh sisa (`saldo − dalam_jalan`) tetap boleh ("kirim habis"),
   * kalau tidak sisa di bawah satu kemasan terjebak selamanya di cabang asal.
   */
  wajib_kelipatan: boolean;
  /**
   * sisa siap kirim (`saldo − dalam_jalan`) yang SUDAH ditulis server, mis.
   * "900 gr" — tampilkan apa adanya supaya web & mobile tak mungkin berbeda
   * satuan (lihat qtyTeks()).
   */
  tersedia_teks: string;
  /** setara kemasan dari sisa siap kirim, mis. "≈ 0,9 kg"; null bila tak berkemasan */
  tersedia_setara: string | null;
}

/**
 * DAFTAR FAKTUR TRANSFER — `GET /transfer-stok`. Berlangit-langit, BUKAN
 * berhalaman: pintu ini menerima `per_page` (bawaan 50, maks 200) tapi tak
 * pernah memulangkan `page`, jadi yang benar baginya penanda pemotongan.
 *
 * `rows_terpotong` ADA justru supaya klien bisa mengatakannya. Sampai
 * 2026-09-11 amplop ini tak bernama, dan akibatnya terukur di kedua klien:
 * halaman Transfer Stok web mendeklarasikan sendiri `{ rows: … }` di situs
 * pengambilannya, jadi benderanya tak pernah ada bagi typecheck maupun bagi
 * orang yang membaca layarnya; ponsel membuangnya di `transfer_repository`.
 * Server sudah mengirimnya sejak putaran 23 dan §274 verify-api memakunya —
 * yang hilang cuma rumah bagi bentuknya.
 */
export interface TransferStokDaftar {
  /** maksimal `per_page` faktur, TERBARU dulu — selebihnya `rows_terpotong` */
  rows: TransferStokFaktur[];
  /**
   * `rows` dipotong; masih ada faktur transfer yang lebih lama.
   *
   * Sekelas `SupplierKartu.rows_terpotong` dan `CustomerDetail.transaksi_terpotong`,
   * dan alasannya sama: halaman transfer menyaring di peramban, jadi faktur
   * yang tak terkirim tak pernah ada baginya.
   */
  rows_terpotong: boolean;
}

/**
 * STOK READY DI SATU CABANG — `GET /transfer-stok/saldo`, dua situs balasan
 * (daftar kosong lebih awal + daftar penuh). `branch_id` dikirim balik supaya klien
 * tahu cabang MANA yang dijawab: kalau `branch_id` tak dikirim, server
 * memutuskannya sendiri (`resolveBranchId`), dan daftar tanpa keterangan
 * cabang adalah daftar yang tak bisa diperiksa.
 */
export interface TransferStokSaldo {
  branch_id: string;
  rows: TransferStokSaldoRow[];
}

/**
 * Satu LOT (baris faktur masuk stok) yang hampir/lewat tanggal kedaluwarsa —
 * GET /stok/exp. APROKSIMASI: ledger stok agregat (tanpa FIFO), jadi
 * `qty_masuk` = qty saat lot masuk, BUKAN sisa lot; `saldo` (saldo live semua
 * lot bahan) disandingkan agar user menilai sendiri sebelum mencatat waste.
 */
export interface ExpLotRow {
  production_id: string;
  ingredient_id: string;
  nama: string;
  satuan: string;
  /** qty saat lot masuk stok (bukan sisa lot — lihat catatan aproksimasi) */
  qty_masuk: number;
  exp_date: string;
  /** tanggal lot masuk (prod_date faktur) */
  prod_date: string;
  tipe: JenisPengadaan;
  faktur_id: string | null;
  /** nomor dokumen faktur (PB-/PR-) bila ada */
  nomor: string | null;
  tempat: string | null;
  /** saldo live bahan saat ini (semua lot) */
  saldo: number;
  /** exp_date − hari ini (negatif = sudah lewat exp) */
  sisa_hari: number;
}

export interface SupplierDto {
  id: string;
  nama: string;
  telepon: string | null;
  alamat: string | null;
  catatan: string | null;
  /** kategori bebas utk pengelompokan/filter (mis. "sayur", "kemasan") */
  kategori: string | null;
  is_active: boolean;
}

/** Satu baris transaksi pembelian pada kartu supplier. */
export interface SupplierKartuRow {
  id: string;
  waktu: string;
  prod_date: string;
  no_faktur: string | null;
  faktur_id: string | null;
  bahan: string;
  satuan: string;
  qty: number;
  total_harga: number | null;
  status: KonfirmasiStatus;
  cabang: string | null;
}

/**
 * KARTU SUPPLIER: riwayat transaksi pembelian yang tercatat ke supplier ini +
 * ringkasan belanja + bahan yang menautkannya (★ = supplier utama bahan itu).
 */
export interface SupplierKartu {
  supplier: SupplierDto;
  /** total belanja TERKONFIRMASI (barang benar-benar diterima) */
  total_belanja: number;
  /** jumlah faktur pembelian yang menyebut supplier ini */
  jumlah_transaksi: number;
  /** maksimal 500 baris, TERBARU dulu — selebihnya `rows_terpotong` */
  rows: SupplierKartuRow[];
  /**
   * `rows` dipotong; masih ada transaksi yang lebih lama.
   *
   * Kembar `CustomerDetail.transaksi_terpotong`, dan alasannya sama. Kartu ini
   * sudah melakukan separuh aturannya dengan benar — `total_belanja` &
   * `jumlah_transaksi` dihitung di SQL TANPA batas, jadi angkanya tidak ikut
   * mengecil saat daftarnya dipotong. Yang kurang separuh keduanya: yang
   * membaca daftar sepanjang 500 tak punya cara tahu bahwa transaksi ke-501
   * ada, dan halaman kartu supplier menyaring di peramban — jadi baris yang
   * tak terkirim tak pernah ada baginya.
   */
  rows_terpotong: boolean;
  bahan: { ingredient_id: string; nama: string; is_utama: boolean }[];
}

// ===== Rekomendasi pembelian dari target penjualan =====

export type AcuanJenis = "minggu_lalu" | "7hari" | "rentang";

/** Periode acuan yang dipakai memproyeksikan kebutuhan dari target penjualan. */
export interface AcuanPeriode {
  jenis: AcuanJenis;
  dari: string;
  sampai: string;
  /** omzet (Rp) pada periode acuan — penyebut skala */
  omzet: number;
  /** true bila hari-sama-minggu-lalu kosong lalu fallback ke rata-rata 7 hari */
  fallback: boolean;
}

export interface MenuTerlaris {
  menu_nama: string;
  qty: number;
  omzet: number;
}

export interface RekomendasiBahanRow {
  ingredient_id: string;
  nama: string;
  satuan: string;
  kategori: BahanKategori;
  pengadaan: JenisPengadaan;
  /** pemakaian pada periode "terpakai" terpilih (default hari ini) */
  terpakai: number;
  /** stok tersisa saat ini */
  sisa: number;
  /** pemakaian pada periode acuan */
  acuan_qty: number;
  /** kebutuhan untuk mencapai target (null bila omzet acuan 0) */
  kebutuhan: number | null;
  /**
   * Kekurangan MENTAH (belum dibulatkan ke kemasan); null bila tak bisa
   * dihitung. Memakai ambang epsilon `kekuranganBahan`, jadi selisih ekor float
   * (~1e-17, lumrah karena `kebutuhan` dan `sisa` sama-sama jumlahan desimal)
   * dipulangkan sebagai 0 — bukan sebagai kekurangan mungil. Nilai ini SAMA
   * dengan dasar `jumlah_faktur`: `saran_beli > 0` ⟺ `jumlah_faktur != null`.
   */
  saran_beli: number | null;
  /** isi per kemasan (beli) / hasil per batch (produksi) */
  isi: number;
  /** saran terbulatkan mengikuti faktur otomatis: "batch" = kemasan/batch penuh */
  mode_faktur: "pcs" | "batch" | null;
  jumlah_faktur: number | null;
  /** kuantitas riil bila saran dibeli (jumlah × isi utk kemasan/batch) */
  qty_faktur: number | null;
  harga_per_unit: number;
  /** round(qty_faktur × harga_per_unit) — dari kuantitas terbulatkan */
  estimasi_biaya: number | null;
  /** LEAD TIME bahan (hari): pesan/buat jauh-jauh hari (H-n); 0 = tanpa info */
  lead_time_hari: number;
}

export interface RekomendasiBeli {
  /** target penjualan (Rp) yang dipakai */
  target: number;
  /** tanggal hari ini (tz perusahaan) */
  hari_ini: string;
  acuan: AcuanPeriode;
  /** periode kolom "terpakai" (default hari ini; dari===sampai bila satu tanggal) */
  pakai: { dari: string; sampai: string };
  menu_terlaris: MenuTerlaris[];
  bahan: RekomendasiBahanRow[];
}

/** Akun yang ditugaskan opname pada satu tempat penyimpanan. */
export interface PetugasRingkas {
  user_id: string;
  nama: string;
  role: UserRole;
  /**
   * true = masih ANGGOTA AKTIF perusahaan (user aktif, belum dihapus,
   * membership belum diarsip). Petugas non-aktif (akun diarsip/dihapus/
   * dibuat ulang) DIABAIKAN dalam pembatasan opname — rak tidak terkunci
   * diam-diam oleh penugasan basi — dan ditandai ⚠ di pengaturan agar
   * owner menugaskan ulang.
   */
  aktif: boolean;
}

export interface PenyimpananDto {
  id: string;
  branch_id: string;
  nama: string;
  catatan: string | null;
  is_active: boolean;
  /**
   * Petugas opname yang ditugaskan. Kosong = terbuka (siapa saja yang boleh
   * opname di cabang). Terisi = terkunci hanya untuk mereka (owner/admin bebas).
   */
  petugas: PetugasRingkas[];
  /** jumlah bahan baku yang ditugaskan disimpan di rak ini (rak default cabang) */
  jumlah_bahan: number;
  /** jumlah perlengkapan yang ditugaskan disimpan di rak ini */
  jumlah_perlengkapan: number;
}

/**
 * Penugasan tempat SO (stock opname) untuk satu karyawan: `tersedia` = semua
 * tempat penyimpanan di cabang karyawan; `assigned` = id tempat yang jadi
 * tugasnya. Dipakai halaman Karyawan (GET/PUT /karyawan/:id/tempat).
 */
export interface KaryawanTempatDto {
  assigned: string[];
  tersedia: { id: string; nama: string }[];
}

/** jenis meja: meja makan (dine-in) vs "Ruang Tunggu" untuk take away. */
export type MejaTipe = "dine_in" | "takeaway";

/** Master meja per cabang + posisi denah (persen 0..100). */
export interface MejaDto {
  id: string;
  branch_id: string;
  nama: string;
  tipe: MejaTipe;
  pos_x: number;
  pos_y: number;
  is_active: boolean;
  /**
   * Ruangan tempat meja ini berada di denah — DITURUNKAN server dari posisi
   * meja saat tata letak disimpan (`ruanganUntukTitik`). null = di luar
   * semua ruangan.
   */
  ruangan_id: string | null;
}

/**
 * RUANGAN di denah meja (permintaan pemilik 2026-11-11): diatur lebih dulu,
 * lalu meja diletakkan di dalamnya. Kotak dalam persen kanvas denah (0..100):
 * `pos_x`/`pos_y` = sudut kiri atas, `lebar`/`tinggi` = ukurannya — bisa
 * dipanjangkan & dilebarkan sesuai perkiraan pemakai.
 */
export interface RuanganDto {
  id: string;
  branch_id: string;
  nama: string;
  pos_x: number;
  pos_y: number;
  lebar: number;
  tinggi: number;
}

/** Meja sedang dipakai tamu, atau siap ditempati. */
export type MejaStatus = "isi" | "kosong";

/**
 * Status okupansi satu meja — dari `GET /api/meja/status`, BUKAN dari
 * `GET /api/meja` (daftar master itu di-cache lewat ETag; status hidup akan
 * membuat sidik jarinya berubah tiap transaksi).
 *
 * Hanya meja `dine_in` yang punya status. "Ruang Tunggu" (takeaway) dipakai
 * bergantian sepanjang hari oleh orang berbeda — menandainya terisi akan
 * membuatnya merah selamanya sejak pesanan bawa pulang pertama.
 */
export interface MejaStatusDto {
  meja_id: string;
  nama: string;
  status: MejaStatus;
  /** Open bill yang belum dibayar */
  bill_terbuka: number;
  /** Pesanan QR yang masih menunggu pembayaran di kasir */
  qr_menunggu_bayar?: number;
  /** transaksi lunas yang masih dianggap menempati meja ini */
  transaksi_aktif: number;
  /**
   * `true` bila semuanya sudah lunas tapi meja belum dibereskan — tamu yang
   * "sudah bayar, masih duduk". Meja inilah yang paling layak ditawari tombol
   * Kosongkan.
   */
  lunas_masih_duduk: boolean;
  /** ISO — tagihan PALING AWAL di meja ini (dasar hitungan "sudah duduk berapa lama") */
  sejak: string | null;
  /** ISO — kapan meja ini terakhir dibereskan, null bila belum pernah */
  dikosongkan_pada: string | null;
  dikosongkan_oleh: string | null;
  /**
   * Konsumen pada transaksi TERAKHIR yang masih menempati meja ini — bahan
   * pilihan "tamu yang sama, tambah pesanan". Selalu `null` bila mejanya
   * `kosong`, supaya klien tak pernah menawarkan tamu yang sudah dibereskan.
   *
   * Gunanya: tamu member yang memesan dua kali di meja yang sama tak lagi
   * tercatat sebagai satu transaksi ber-member dan satu tanpa member.
   */
  konsumen_nama: string | null;
  konsumen_wa: string | null;
  /**
   * Reservasi terkonfirmasi untuk meja ini yang jatuh tempo dalam 60 menit
   * ke depan (atau sudah lewat ≤ 30 menit tapi tamunya belum datang). Kasir
   * hanya DIPERINGATKAN, tidak dihalangi — keputusan tetap di lapangan.
   */
  reservasi_berikut?: ReservasiMejaRingkas | null;
}

/** Ringkasan reservasi yang menandai satu meja di papan status. */
export interface ReservasiMejaRingkas {
  id: string;
  nama: string;
  waktu: string;
  jumlah_orang: number;
}

/** Satu baris riwayat "meja dibereskan" — dari `GET /api/meja/:id/log`. */
export interface MejaKosongLogRow {
  waktu: string;
  aksi: string;
  oleh: string | null;
  paksa: boolean;
  detail: string | null;
}

export type PenyesuaianKategori =
  | "waste_bahan"
  | "waste_matang"
  | "waste_gagal"
  | "koreksi_pencatatan"
  | "lainnya";

/** Label + apakah dianggap waste, untuk UI klarifikasi penyesuaian stok. */
export const KLARIFIKASI_KATEGORI: {
  key: PenyesuaianKategori;
  label: string;
  keterangan: string;
  is_waste: boolean;
}[] = [
  {
    key: "waste_bahan",
    label: "Waste bahan",
    keterangan: "Bahan rusak/kadaluarsa, salah penyimpanan",
    is_waste: true,
  },
  {
    key: "waste_matang",
    label: "Waste sudah dimasak",
    keterangan: "Sudah dimasak tapi tidak terjual",
    is_waste: true,
  },
  {
    key: "waste_gagal",
    label: "Waste produk gagal",
    keterangan: "Gagal dibuat / kurang matang / diganti",
    is_waste: true,
  },
  {
    key: "koreksi_pencatatan",
    label: "Koreksi pencatatan",
    keterangan: "Bukan waste — salah hitung/input",
    is_waste: false,
  },
  { key: "lainnya", label: "Lainnya", keterangan: "Jelaskan di catatan", is_waste: false },
];

/** status persetujuan penyesuaian: menunggu owner/admin, lalu disetujui. */
export type PenyesuaianStatus = "menunggu" | "disetujui" | "ditolak";

/**
 * Status sesi opname (agregat baris): cocok (tak ada selisih), menunggu ACC
 * owner/admin, disetujui (selisih diterapkan ke stok), atau ditolak (dibuang).
 */
export type OpnameSesiStatus = "cocok" | "menunggu" | "disetujui" | "ditolak";

export interface PenyesuaianRow {
  id: string;
  waktu: string;
  bahan: string;
  satuan: string;
  system_qty: number | null;
  qty_fisik: number;
  selisih: number;
  klarifikasi_status: "belum" | "sudah";
  /** menunggu persetujuan owner/admin, atau sudah disetujui (stok disesuaikan) */
  penyesuaian_status: PenyesuaianStatus;
  kategori: PenyesuaianKategori | null;
  catatan: string | null;
  foto_url: string | null;
  /** alasan penolakan terakhir (bila dikembalikan untuk klarifikasi ulang) */
  tolak_alasan: string | null;
  /** karyawan yang input opname */
  oleh: string | null;
  /** karyawan yang mengklarifikasi */
  diklarifikasi_oleh: string | null;
  /** owner/admin yang menyetujui */
  disetujui_oleh: string | null;
}

/**
 * CEK STOK HARIAN — permintaan pemilik (2026-11-11): saat closing petugas
 * cukup menandai tiap bahan SESUAI / TIDAK SESUAI dengan catatan sistem,
 * tanpa menyebut jumlah, supaya cepat dan bisa langsung pulang. Bahan yang
 * TIDAK SESUAI langsung dihitung lewat opname biasa (`POST /stok/opname`) dan
 * sesinya ditautkan di sini. Opname JUMLAH lengkap dikerjakan mingguan.
 */
export interface CekHarianRiwayatRow {
  sesi_id: string;
  /** ISO — waktu cek dicatat */
  waktu: string;
  oleh: string | null;
  sesuai: number;
  tidak_sesuai: number;
  /** sesi opname yang menghitung bahan tidak sesuai; null = semua sesuai */
  opname_session_id: string | null;
}

/** `GET /stok/cek-harian` — status cabang + riwayat 14 cek terakhir. */
export interface CekHarianStatusDto {
  /** hari ini (YYYY-MM-DD) di zona perusahaan */
  tanggal: string;
  sudah_cek_hari_ini: boolean;
  /** tanggal opname JUMLAH terakhir (bukan cek harian, bukan catat waste) */
  opname_jumlah_terakhir: string | null;
  hari_sejak_opname_jumlah: number | null;
  /** belum pernah, atau ≥ OPNAME_JUMLAH_TIAP_HARI hari sejak yang terakhir */
  opname_jumlah_jatuh_tempo: boolean;
  riwayat: CekHarianRiwayatRow[];
  /**
   * Bahan yang di SO Harian terakhirnya ditandai TIDAK ADA tanpa dihitung,
   * dan belum dihitung di opname sesudahnya — prioritas SO Mingguan.
   */
  perlu_dihitung: CekHarianPerluRow[];
  /**
   * id bahan yang SUDAH ditandai di SO Harian hari ini (cabang ini) — progres
   * per tempat penyimpanan (SO Harian dikerjakan per tempat sesuai izin).
   */
  dicek_hari_ini: string[];
}

/** Satu bahan "perlu dihitung" (ditandai Tidak ada di SO Harian). */
export interface CekHarianPerluRow {
  ingredient_id: string;
  nama: string;
  satuan: string;
  /** tanggal SO Harian yang menandainya (YYYY-MM-DD) */
  tanggal: string;
}

export interface OpnameRingkasan {
  dihitung: number;
  cocok: number;
  lebih: number;
  kurang: number;
  total_selisih: number;
}

/** Balasan `POST /stok/opname` (201). */
export interface OpnameSimpanHasil {
  ok: boolean;
  jumlah: number;
  session_id: string;
  nomor: string | null;
  ringkasan: OpnameRingkasan;
}

/** Ringkasan nilai rupiah perubahan stok satu sesi opname (2026-12-02). */
export interface RingkasNilaiOpname {
  /** total nilai selisih PLUS (stok fisik lebih banyak) — rupiah, ≥ 0 */
  nilai_bertambah: number;
  /** total nilai selisih MINUS (stok fisik kurang) — rupiah, ≥ 0 */
  nilai_berkurang: number;
  /** bertambah − berkurang (bertanda) */
  nilai_bersih: number;
}

export interface OpnameSesiRow {
  session_id: string;
  /** nomor sesi otomatis (SO-0001) */
  nomor: string | null;
  waktu: string;
  oleh: string | null;
  jumlah_item: number;
  jumlah_selisih: number;
  catatan: string | null;
  /** status ACC sesi: cocok / menunggu / disetujui / ditolak */
  status: OpnameSesiStatus;
  /**
   * Nilai rupiah perubahan stok sesi ini (selisih × harga beli per satuan
   * SAAT INI; baris ditolak tak dihitung). null = peran ini tak boleh melihat
   * biaya (hanya owner/admin) — bukan Rp 0. (2026-12-02)
   */
  nilai: RingkasNilaiOpname | null;
}

export interface OpnameSesiDetail {
  session_id: string;
  /** nomor sesi otomatis (SO-0001) */
  nomor: string | null;
  waktu: string;
  oleh: string | null;
  catatan: string | null;
  status: OpnameSesiStatus;
  /** owner/admin yang meng-ACC / menolak (bila ada) */
  ditinjau_oleh: string | null;
  /** ringkasan nilai rupiah — null untuk peran tanpa akses biaya (2026-12-02) */
  nilai: RingkasNilaiOpname | null;
  items: {
    /** id baris opname — dipakai untuk ACC/Tolak per produk */
    id: string;
    nama: string;
    satuan: string;
    system_qty: number | null;
    qty_fisik: number;
    selisih: number | null;
    /** status ACC baris ini (per produk): menunggu / disetujui / ditolak */
    penyesuaian_status: PenyesuaianStatus;
    /** bukti foto selisih (URL) — dilampirkan saat pengecekan, untuk ACC admin */
    foto_url: string | null;
    /** alasan selisih (opsional) — dilampirkan saat pengecekan */
    alasan: string | null;
    /** alasan penolakan baris (bila baris ini ditolak) */
    tolak_alasan: string | null;
    /** rupiah per satuan kerja (harga beli / isi, saat ini); null = tak diketahui / tak boleh lihat biaya */
    harga_satuan: number | null;
    /** selisih × harga_satuan, dibulatkan; baris ditolak = 0; null = tak diketahui / tak boleh lihat biaya */
    nilai_selisih: number | null;
  }[];
}

export type MutasiJenis =
  | "opname"
  | "produksi"
  | "beli"
  | "penjualan"
  | "pemakaian"
  /** kiriman keluar: stok dipindah dari cabang ini ke cabang lain (diterima) */
  | "kirim"
  /**
   * kiriman MASUK dari lokasi lain yang sudah diterima (baris ber-asal) —
   * dulu tertulis "Produksi" di kartu stok penerima (laporan uji 31 Okt 2026)
   */
  | "terima";

/** Satu baris kartu stok (buku besar mutasi per bahan). */
export interface MutasiStok {
  waktu: string;
  jenis: MutasiJenis;
  keterangan: string | null;
  masuk: number | null;
  keluar: number | null;
  /** saldo berjalan setelah mutasi ini */
  saldo: number;
}

export interface KartuStokDto {
  bahan: { id: string; nama: string; slug: string; satuan: string };
  periode: { dari: string; sampai: string };
  saldo_awal: number;
  saldo_akhir: number;
  total_masuk: number;
  total_keluar: number;
  /** true bila mutasi melebihi batas 500 baris (persempit periode) */
  terpotong: boolean;
  /** produksi in-house yang belum masuk saldo (independen dari periode) */
  produksi_berjalan: ProduksiBerjalan | null;
  /** pembelian (beli jadi) yang belum masuk saldo (independen dari periode) */
  pembelian_berjalan: ProduksiBerjalan | null;
  mutasi: MutasiStok[];
}

/** Saldo satu bahan pada satu cabang — chip "Stok per Cabang" di Detail Produk. */
export interface BahanSaldoCabang {
  branch_id: string;
  nama: string;
  tipe: "store" | "central_kitchen" | "kantor";
  saldo: number;
}

/** DETAIL PRODUK satu bahan: DTO lengkap + metode HPP + sebaran stok per cabang. */
export interface BahanDetailDto {
  bahan: BahanDto;
  /** metode perhitungan biaya perusahaan (pengaturan Perusahaan) */
  metode_hpp: "average" | "fifo";
  /** total saldo seluruh cabang */
  total_saldo: number;
  saldo_cabang: BahanSaldoCabang[];
}

/**
 * Satu LOT masuk pada kartu FIFO: pembelian/produksi/transfer masuk, atau
 * penyesuaian opname naik. Urut PALING AWAL masuk — pemakaian mengonsumsi
 * lot dari atas (FIFO).
 */
export interface FifoLot {
  /** waktu barang masuk stok (ISO) */
  waktu: string;
  jenis: "beli" | "produksi" | "transfer" | "opname";
  nomor: string | null;
  supplier: string | null;
  qty_masuk: number;
  /**
   * harga per satuan kerja; null = tak diketahui (produksi/transfer tanpa
   * harga faktur). Lot opname naik memakai harga acuan master.
   */
  harga_satuan: number | null;
  /** true bila harga_satuan berasal dari harga acuan master (bukan faktur) */
  harga_acuan: boolean;
  terpakai: number;
  sisa: number;
  exp_date: string | null;
}

/** Rincian satu pemakaian FIFO: diambil dari lot mana saja. */
export interface FifoAmbil {
  /** indeks pada daftar `lots`; null = stok minus (keluar tanpa lot tersedia) */
  lot: number | null;
  qty: number;
  harga_satuan: number | null;
}

/** Satu peristiwa KELUAR pada kartu persediaan + rincian lot yang dikonsumsinya. */
export interface FifoPemakaian {
  waktu: string;
  jenis: "penjualan" | "pemakaian" | "kirim" | "opname";
  keterangan: string | null;
  qty: number;
  /**
   * total biaya pemakaian ini menurut metode HPP perusahaan; null bila ada
   * bagian tanpa harga yang diketahui.
   *
   * Mode `fifo`: Σ (qty × harga lot) — cocok dengan `rincian`.
   * Mode `average`: qty × `harga_rata` — SENGAJA tidak sama dengan Σ rincian,
   * karena biaya rata-rata tak mengenal identitas lot. `rincian` di mode ini
   * tetap menunjukkan lot mana yang secara FISIK keluar (untuk kedaluwarsa).
   */
  hpp: number | null;
  /**
   * harga rata-rata bergerak seluruh sisa stok sesaat SEBELUM pemakaian ini;
   * hanya terisi di mode `average` (null di mode `fifo`, atau bila ada sisa
   * lot yang harganya tak diketahui sehingga rata-rata tak bisa dihitung).
   */
  harga_rata: number | null;
  rincian: FifoAmbil[];
}

/**
 * Kartu persediaan satu bahan pada satu cabang. Lot selalu dikuras dari yang
 * PALING AWAL masuk (FIFO fisik, supaya kedaluwarsa benar); yang mengikuti
 * setelan `metode_hpp` adalah cara membebankan BIAYA-nya.
 */
export interface BahanFifoDto {
  bahan: { id: string; nama: string; satuan: string };
  branch_id: string;
  branch_nama: string;
  /** metode pembebanan biaya pemakaian: `average` = rata-rata bergerak */
  metode_hpp: "average" | "fifo";
  /** saldo akhir = Σ sisa lot − defisit; sama dengan saldo ledger cabang */
  saldo: number;
  /** stok minus yang belum tertutup lot mana pun (pemakaian saat stok kosong) */
  defisit: number;
  lots: FifoLot[];
  /** pemakaian TERBARU dulu; maksimal 300 baris — selebihnya `terpotong` */
  pemakaian: FifoPemakaian[];
  terpotong: boolean;
}

export interface SaleItemInput {
  menu_id: string;
  qty: number;
  /** override per baris; default mengikuti is_dine_in transaksi */
  is_dine_in?: boolean;
  /** catatan personalisasi per baris (mis. "tanpa gula") */
  catatan?: string | null;
  /**
   * baris open bill asal baris ini. Bila diisi (dan `open_bill_id` transaksi
   * cocok), harga jual diambil dari harga yang DIKUNCI di bill — bukan harga
   * menu terbaru. Qty tetap boleh berubah saat pembayaran.
   */
  open_bill_item_id?: string | null;
  /**
   * Add-on terpilih untuk SETIAP porsi baris ini. Harga add-on dilebur ke
   * `harga_satuan` oleh server. Tak dikirim/[] = tanpa add-on. Untuk baris
   * open bill, add-on diambil dari snapshot bill — kiriman yang berbeda
   * ditolak.
   */
  addons?: PilihanAddon[];
}

/**
 * SEBAB terstruktur penolakan `POST /api/penjualan` — juga muncul sebagai
 * `sebab` pada perintah `penjualan` yang gagal di `POST /api/sync`.
 *
 * Ini ADA supaya klien offline bisa memutuskan nasib perintah di antreannya
 * tanpa menebak dari teks pesan. Yang menentukan hanya satu pertanyaan:
 * **transaksinya sudah tercatat di server atau belum?**
 *
 * - `bill_sudah_dibayar` — bill sudah punya penjualan. Transaksi ini kembar
 *   dari yang sudah berhasil, jadi perintahnya AMAN dibuang dari antrean.
 * - `bill_dibatalkan` — bill ditutup lewat pembatalan, TANPA penjualan.
 *   Transaksi ini **tidak pernah tercatat**; membuangnya berarti kehilangan
 *   satu transaksi. Tampilkan ke kasir.
 * - `kasir_belum_dibuka` — tak ada shift terbuka di cabang (jalur online).
 * - `shift_tidak_cocok` — tak ada shift yang mencakup waktu transaksi (jalur
 *   `/api/sync`); membawa `data.shift_terdekat` sebagai konteks.
 *
 * Ketiga yang terakhir berarti transaksinya TIDAK tercatat.
 */
export type SebabPenjualanGagal =
  | "bill_sudah_dibayar"
  | "bill_dibatalkan"
  /**
   * Salah satu baris yang dibayar sudah DIBATALKAN DAPUR sesudah keranjangnya
   * terbuka. Transaksinya TIDAK tercatat: klien harus memuat ulang keranjang
   * lalu menagih ulang tanpa baris itu.
   */
  | "baris_dibatalkan"
  /**
   * Porsi yang ditagih tak sama dengan porsi baris bill (keputusan pemilik
   * 2026-12-12: semua porsi bill wajib ditagih). Transaksinya TIDAK
   * tercatat: muat ulang bill, atau kurangi porsinya di bill dulu (alasan +
   * PIN owner/admin).
   */
  | "porsi_bill_tak_cocok"
  /**
   * Isi bill sudah lain dari yang dimuat layar pembayarnya: `open_bill_sidik`
   * yang dikirim tak cocok lagi, karena perangkat lain menambah porsi atau
   * sajian, atau mengganti catatan, nama tamu, atau mejanya. Transaksinya
   * TIDAK tercatat: muat ulang bill (`GET /open-bill/:id`), perlihatkan isinya
   * ke kasir, lalu tagih lagi dengan sidik yang baru. Hanya dipulangkan kepada
   * klien yang mengirim `open_bill_sidik`.
   */
  | "bill_berubah"
  /**
   * Pesanan yang sama persis (kasir, meja, tamu, isi) baru saja dibayar dengan
   * `client_ref` lain. Yang ini TIDAK tercatat, tetapi ditahan, bukan ditolak:
   * tampilkan pesannya, biarkan lembar bayarnya terbuka, dan kirim lagi dengan
   * `client_ref` yang SAMA bila kasir menekan tombolnya sekali lagi. Berbeda dari
   * sebab lain di sini, kodenya **400**. Tak pernah muncul di `/api/sync`.
   */
  | "penjualan_kembar"
  | "kasir_belum_dibuka"
  | "shift_tidak_cocok";

/**
 * Sebab 400 bila pilihan add-on sebuah baris tak sah (nonaktif, grup wajib
 * belum dipilih, melebihi batas, …) — pesan manusianya di `message`. Klien
 * memuat ulang menu lalu meminta kasir memilih ulang; transaksinya TIDAK
 * tercatat.
 */
export type SebabAddonTidakValid = "addon_tidak_valid";

/**
 * BENTUK STRUK: satu baris `sales` sebagaimana dilihat klien.
 *
 * camelCase — dan itu WARISAN, bukan gaya. Balasan ini satu-satunya pulau
 * camelCase di kontrak yang serba snake_case, sebab sampai 2026-09-05 ia
 * memang baris Drizzle mentah (`.returning()`) yang tak pernah dipetakan
 * siapa pun. Menyeragamkannya ke snake_case adalah perubahan kawat yang
 * memecah web DAN ponsel sekaligus; putaran ini MENAMAI bentuknya, bukan
 * merapikannya. Penyeragaman itu vena tersendiri.
 *
 * Cakupan kolomnya sama persis dengan `KOLOM_SALE` (`db/kolom-publik.ts`) —
 * yaitu yang `GET /penjualan/:id` sudah kirim hari ini. Menyempitkannya
 * (`companyId`, `deletedAt`, …) perubahan kontrak tersendiri; komentar
 * `KOLOM_SALE` sendiri sudah menyatakan itu butuh pengukurannya sendiri.
 */
export interface SaleRow {
  pos?: PosNota | null;
  id: string;
  companyId: string;
  branchId: string;
  cashierUserId: string;
  nomor: string;
  isDineIn: boolean;
  mejaId: string | null;
  mejaLabel: string | null;
  subtotal: number;
  diskon: number;
  diskonPersen: number | null;
  pb1Amount: number;
  total: number;
  /**
   * Jangkar SEBELUM refund pertama — `null` berarti transaksi ini belum pernah
   * direfund, jadi nilai terkini di atas memang nilai asalnya. Diisi sekali dan
   * tak pernah berubah; kalau ikut bergerak, refund kedua menggerus diskon
   * untuk kedua kalinya.
   */
  subtotalAsal: number | null;
  diskonAsal: number | null;
  pb1Asal: number | null;
  /** uang yang sudah dikembalikan ke pembeli (kumulatif, Rp) */
  refundTotal: number;
  /**
   * BIAYA — `null` berarti DITAHAN, bukan "nol biaya".
   *
   * Sama seperti `harga_per_unit` di `BarisNilaiStok`: server menihilkannya
   * untuk peran non-manajemen (`bolehLihatBiaya`). Terukur 2026-09-05: pintu
   * `GET /penjualan/:id` sudah menahannya sejak 2026-08-26, tapi `POST
   * /penjualan` — yang kasir-saja — memulangkan baris mentah, jadi tiap kasir
   * menerima `totalHpp` dan `hppSatuan` pada TIAP checkout (terukur: 4000 dan
   * 2000 pada transaksi yang GET-nya memulangkan null untuk kasir yang sama).
   * Sejak putaran ini kedua pintu memakai satu penulis, `strukPenjualan`.
   */
  totalHpp: number | null;
  catatan: string | null;
  customerId: string | null;
  customerNama: string | null;
  customerWa: string | null;
  pembayaran?: BagianBayar[];
  metodeBayar: MetodeBayar;
  uangDiterima: number | null;
  /** no. referensi QRIS/transfer yang diketik kasir; null = tak diisi / tunai */
  refBayar: string | null;
  waktu: string;
  saleDate: string;
  shiftId: string | null;
  asalOpenBillId: string | null;
  /** nomor antrean take away (tampil "TA-3", lihat `labelAntrean`); null = dine-in */
  nomorAntrean: number | null;
  deletedAt: string | null;
  deletedBy: string | null;
  /** DIBATALKAN (void, 2026-12-03) — ISO; null = tidak dibatalkan */
  dibatalkanAt: string | null;
  dibatalkanOleh: string | null;
  /** kode `KATEGORI_BATAL` */
  batalKategori: string | null;
  batalCatatan: string | null;
  /** owner/admin yang PIN-nya mengizinkan kasir membatalkan */
  batalDisetujuiOleh: string | null;
  /** alasan diskon (kode `KATEGORI_DISKON`, 2026-12-03); null = tanpa diskon / aplikasi lama */
  diskonKategori: string | null;
  diskonCatatan: string | null;
  /** owner/admin yang PIN-nya mengizinkan diskon di atas batas kasir */
  diskonDisetujuiOleh: string | null;
  /**
   * kunci tautan ulasan publik (`tautanUlasan`); null = nota lahir sebelum
   * fitur ulasan ada. Tautan hanya ditampilkan bila `CompanyRow.ulasanAktif`.
   */
  ulasanKode?: string | null;
}

/** Satu baris `sale_items` pada struk. */
export interface SaleItemRow {
  pos?: PosBaris | null;
  id: string;
  saleId: string;
  menuId: string;
  menuNama: string;
  hargaSatuan: number;
  /** biaya per porsi — `null` = DITAHAN (lihat `SaleRow.totalHpp`) */
  hppSatuan: number | null;
  /**
   * Porsi yang DIPESAN. Sengaja TIDAK dikurangi refund: berapa yang dipesan
   * dan berapa yang dikembalikan adalah dua fakta, dan struk asli harus tetap
   * terbaca. Yang DITAGIH = `qty − qtyRefund` — pakai `qtyDitagih` di
   * `refund.ts`, jangan menghitungnya sendiri.
   */
  qty: number;
  isDineIn: boolean;
  catatan: string | null;
  /** nilai baris pada `qty` ASAL — hitung ulang bila `qtyRefund > 0` */
  lineTotal: number;
  pesananStatus: PesananStatus;
  pesananStatusAt: string | null;
  pesananStatusOleh: string | null;
  pesananMasukAt: string;
  sajianTakeaway: boolean;
  /** porsi yang sudah dikembalikan uangnya (kumulatif) */
  qtyRefund: number;
  /**
   * Add-on baris ini (snapshot saat dijual) — harganya SUDAH termasuk di
   * `hargaSatuan`. [] = tanpa add-on.
   */
  addons: SaleItemAddonRow[];
}

/** Snapshot satu add-on pada baris struk (camelCase, mengikuti `SaleItemRow`). */
export interface SaleItemAddonRow {
  /** null bila add-on aslinya sudah tak ada */
  addonId: string | null;
  grupNama: string;
  nama: string;
  /** per SATU kali pilih */
  harga: number;
  /** berapa kali dipilih per porsi */
  jumlah: number;
}

/**
 * Balasan struk penjualan — bentuk yang SAMA untuk tiga pintu: `POST
 * /penjualan` (201), `GET /penjualan/:id` (cetak ulang), dan perintah
 * `penjualan` di `POST /sync` (yang menambah `shift`, `ada_transaksi_susulan`,
 * `di_luar_jendela_shift` di sekelilingnya).
 *
 * Sampai 2026-09-05 bentuknya hidup sebagai DTO lokal halaman web
 * (`ReceiptModal.tsx`) dan kelas Dart di ponsel — nol medan di Lampiran A,
 * padahal ia yang dicetak jadi kertas di kedua klien.
 */
export interface SaleResult {
  sale: SaleRow;
  items: SaleItemRow[];
  branch_nama: string;
  /** nama kasir yang melayani (untuk dicetak di nota) */
  kasir: string | null;
  /** faktur ZATCA nota ini (Arab Saudi, cabang berunit aktif); selain itu null */
  fiskal: FiskalNotaDto | null;
}

/** Baris riwayat transaksi kasir (untuk cek pesanan / cetak ulang struk). */
export interface RiwayatTransaksiRow {
  id: string;
  nomor: string;
  waktu: string;
  total: number;
  is_dine_in: boolean;
  /**
   * PENYAJIAN dari Papan Pesanan Masuk — dapur bisa mengubahnya jadi bawa
   * pulang setelah transaksi tercatat. Sengaja TERPISAH dari `is_dine_in`:
   * yang terakhir itu fakta pembukuan (di mana pesanan dimakan), sedangkan
   * INI adalah basis biaya — `hpp_satuan`, `total_hpp`, dan pemakaian bahan
   * dihitung darinya. Mengubahnya pada transaksi yang sudah dibayar MEMICU
   * hitung-ulang biaya transaksi tersebut, termasuk stok kemasan take away.
   *
   * DITURUNKAN dari baris: true hanya bila SELURUH baris transaksi ditandai
   * bawa pulang. Penandanya sendiri disimpan per baris (`sale_items`).
   */
  sajian_takeaway: boolean;
  /**
   * Cacah baris per cara penyajian — supaya klien bisa menulis "2 dari 3
   * dibungkus" alih-alih badge mutlak yang menyesatkan.
   *
   * `sajian_takeaway` di atas adalah `bool_and`: ia `false` begitu SATU baris
   * tetap di piring, jadi ia tak bisa membedakan "semuanya di piring" dari
   * "sebagian dibungkus". Dua cacah ini yang membedakannya.
   *
   * `item_takeaway + item_dine_in == jumlah_item` selalu.
   */
  item_takeaway: number;
  item_dine_in: number;
  /** label meja terpilih (null bila transaksi lama tanpa meja) */
  meja: string | null;
  /** jumlah baris menu pada transaksi */
  jumlah_item: number;
  kasir: string | null;
  /** nama konsumen/member (null bila transaksi tanpa member) */
  konsumen: string | null;
  metode: MetodeBayar;
  /** nama cabang transaksi — terisi utk tampilan lintas cabang (?branch_id=all) */
  cabang: string | null;
  /**
   * Lama seluruh pesanan ini rampung, dalam DETIK — `null` bila masih ada baris
   * yang dikerjakan, atau bila seluruh barisnya batal.
   *
   * Diukur dari baris paling awal masuk sampai baris paling akhir selesai:
   * "berapa lama tamu menunggu sampai semuanya keluar". Transaksi lama yang
   * dapurnya tak pernah menandai selesai bernilai `null`, bukan 0 — nol berarti
   * "keluar seketika", dan itu kebohongan yang rapi.
   */
  pesanan_durasi_detik: number | null;
  /** kapan baris terakhir ditandai selesai (ISO); `null` bila belum rampung */
  pesanan_selesai_pada: string | null;
  /** transaksi DIBATALKAN (void, 2026-12-03); `total` sudah 0 */
  dibatalkan: boolean;
  /** "Salah input — catatan"; null bila tidak dibatalkan */
  batal_alasan: string | null;
}

/** Member/pelanggan pada daftar member area (dengan agregat transaksi). */
export interface CustomerDto {
  id: string;
  nama: string;
  wa: string;
  catatan: string | null;
  jumlah_transaksi: number;
  total_belanja: number;
  /** waktu transaksi terakhir (ISO) — null bila belum pernah transaksi */
  terakhir: string | null;
}

/** Satu transaksi milik seorang member (untuk detail member area). */
export interface CustomerTransaksi {
  id: string;
  /** nomor invoice/struk */
  nomor: string;
  waktu: string;
  total: number;
  cabang: string;
}

/** Detail member: profil + riwayat transaksinya. */
export interface CustomerDetail extends CustomerDto {
  /** maksimal 300 baris, TERBARU dulu — selebihnya `transaksi_terpotong` */
  transaksi: CustomerTransaksi[];
  /**
   * true bila daftar di atas DIPOTONG — member ini punya transaksi lain yang
   * tak ikut terkirim.
   *
   * `jumlah_transaksi`, `total_belanja` dan `terakhir` yang diwarisi dari
   * `CustomerDto` TIDAK terpengaruh: ketiganya datang dari agregat SQL yang
   * tak dibatasi, bukan dari menjumlahkan `transaksi` di atas. Itu bagian
   * pentingnya — memotong daftar tanpa memindahkan agregatnya lebih dulu akan
   * membuat "Total belanja" seorang member turun diam-diam begitu transaksinya
   * melewati baris ke-300.
   */
  transaksi_terpotong: boolean;
  /** "YYYY-MM-DD" atau null bila belum diisi. */
  tanggal_lahir: string | null;
  /** Level yang dikunci owner (id dari `level_member`), null = otomatis. */
  level_kunci: string | null;
  status: StatusMemberDto;
}

/**
 * Balasan `GET /customer` — daftar member BERBATAS, bukan seluruhnya.
 *
 * Dulu berupa `CustomerDto[]` tanpa batas: satu warung dengan 10.000 member
 * mengirim 1,61 MB tiap kali halaman Member dibuka, dan pencariannya
 * dikerjakan di browser atas seluruh larik itu. Sekarang server yang mencari
 * (`?q=`), server pula yang membatasi.
 */
export interface CustomerListDto {
  /** maksimal 300 member; terbaru bertransaksi dulu */
  items: CustomerDto[];
  /**
   * true bila masih ada member lain di luar daftar ini.
   *
   * WAJIB ditampilkan bersama ajakan memakai pencarian: tanpa itu, member
   * ke-301 tak sekadar tak terlihat — ia tak bisa ditemukan sama sekali, dan
   * layarnya berbunyi "Belum ada member" untuk orang yang jelas-jelas ada.
   */
  terpotong: boolean;
  /** jumlah member sebenarnya (agregat tanpa batas), untuk judul halaman */
  total: number;
}

/** Baris di Tempat Sampah: transaksi yang di-soft-delete (hanya catatan, tak bisa dikembalikan). */
export interface SampahRow {
  jenis: "penjualan" | "pembelian" | "produksi";
  /** id penjualan, atau fakturId/id baris untuk pembelian/produksi */
  key: string;
  /** ringkasan: nomor struk / daftar bahan */
  label: string;
  waktu: string;
  total: number;
  dibuat_oleh: string | null;
  dihapus_oleh: string | null;
  dihapus_pada: string;
}

/** Metode pembayaran transaksi. */
/** `piutang` = bagian yang BELUM dibayar (dicatat ke buku piutang member). */
export type MetodeTunggal = "tunai" | "qris" | "transfer" | "piutang" | "dp";
export type MetodeBayar = MetodeTunggal | "campuran";
export interface BagianBayar {
  metode: MetodeTunggal;
  nominal: number;
}

export interface MutasiKasRow {
  id: string;
  jenis: "masuk" | "keluar";
  nominal: number;
  alasan: string;
  kasir: string;
  waktu: string;
  /** Kas keluar: `biaya` / `setoran`; null = kas masuk atau belum dipilah. */
  jenis_keluar: JenisKasKeluar | null;
  /** Kategori biaya bila `jenis_keluar = biaya`. */
  kategori_biaya: KategoriBiaya | null;
}

/** Satu catatan biaya operasional (`/biaya`). */
export interface BiayaRow {
  id: string;
  /** null = biaya bersama (dibagi ke cabang menurut pendapatan) */
  branch_id: string | null;
  cabang_nama: string | null;
  kategori: KategoriBiaya;
  nama: string;
  /** nominal SELURUH catatan (mis. sewa setahun) */
  nominal: number;
  /** bulan pertama yang ditanggung, `YYYY-MM` */
  bulan: string;
  jumlah_bulan: number;
  /** porsi yang ditanggung bulan yang sedang dilihat */
  porsi_bulan: number;
  tanggal: string | null;
  catatan: string | null;
  rutin_id: string | null;
  dicatat_oleh: string;
  dibuat_pada: string;
}

/** Biaya rutin — muncul "belum dicatat" tiap bulan sampai diisi. */
export interface BiayaRutinRow {
  id: string;
  branch_id: string | null;
  cabang_nama: string | null;
  kategori: KategoriBiaya;
  nama: string;
  nominal_perkiraan: number;
  aktif: boolean;
}

/** Kas keluar laci pada sebuah bulan — untuk dipilah owner/admin/finance. */
export interface KasLaciBiayaRow {
  id: string;
  branch_id: string;
  cabang_nama: string;
  nominal: number;
  alasan: string;
  kasir: string;
  waktu: string;
  jenis_keluar: JenisKasKeluar | null;
  kategori_biaya: KategoriBiaya | null;
}

export interface DaftarBiayaDto {
  bulan: string;
  items: BiayaRow[];
  /** biaya rutin aktif yang BELUM dicatat untuk bulan ini */
  rutin_belum: BiayaRutinRow[];
  kas_laci: KasLaciBiayaRow[];
  /** daftar kas laci dipotong di batas server */
  kas_laci_terpotong: boolean;
}

export interface NilaiKategoriBiaya {
  kategori: KategoriBiaya;
  nominal: number;
}

/** Laba rugi satu cabang (atau gabungan) pada satu bulan. */
export interface LabaRugiBaris {
  branch_id: string | null;
  cabang_nama: string;
  /** Σ subtotal nota (sesudah refund) */
  omzet: number;
  diskon: number;
  /** service charge */
  service: number;
  /** omzet − diskon + service (PB1 titipan pajak, tak termasuk) */
  pendapatan: number;
  hpp: number;
  laba_kotor: number;
  /** komisi platform ojol */
  komisi_ojol: number;
  /** gaji (bruto slip final/dibayar) karyawan cabang ini */
  gaji: number;
  /** biaya yang dicatat + kas laci ber-jenis biaya, per kategori */
  biaya: NilaiKategoriBiaya[];
  /** bagian biaya & gaji bersama yang ditanggung cabang ini */
  biaya_bersama: number;
  total_biaya: number;
  laba_bersih: number;
}

export interface LabaRugiDto {
  bulan: string;
  dari: string;
  sampai: string;
  /** cabang yang dilihat (satu bila `branch_id` cabang; semua bila `all`) */
  cabang: LabaRugiBaris[];
  /** gabungan `cabang` — biaya bersama masuk utuh */
  total: LabaRugiBaris;
  /** rincian biaya bersama SEBELUM dibagi ke cabang */
  bersama: { gaji: number; biaya: NilaiKategoriBiaya[]; total: number };
  /** kas keluar laci bulan ini yang belum dipilah — TIDAK dihitung */
  kas_laci_belum_dipilah: { jumlah: number; nominal: number };
  /** biaya rutin aktif yang belum dicatat bulan ini */
  rutin_belum: number;
  /** periode gaji yang menyentuh bulan ini tapi masih draft — TIDAK dihitung */
  gaji_draft: number;
}

/** Dasar perhitungan BEP: riwayat penjualan pada rentang, atau rata-rata katalog bila rentangnya tanpa penjualan. */
export type BasisBep = "penjualan" | "katalog";

/**
 * Balasan `GET /laporan/bep?biaya_tetap=…` (owner/admin). Sampai 2026-09-05
 * diketik ulang di web tanpa `periode` (dikirim, tak dideklarasikan) dan
 * diurai ponsel tanpa `basis` — angka BEP tampil tanpa menyebut ia dihitung
 * dari penjualan sungguhan atau dari katalog.
 */
export interface BepResult {
  biaya_tetap: number;
  basis: BasisBep;
  /** rentang yang dipakai (default 30 hari terakhir dalam zona waktu perusahaan) */
  periode: { dari: string; sampai: string };
  rata_harga_jual: number;
  rata_margin_kontribusi: number;
  porsi_untuk_bep: number;
  omzet_untuk_bep: number;
  porsi_per_hari_30: number;
}

/** Satu baris `LaporanHarian.per_jenis` — pendapatan satu jenis menu. */
export interface LaporanPerJenisRow {
  jenis: JenisMenu;
  /** porsi ditagih (sesudah refund) */
  qty: number;
  /** Σ harga × porsi ditagih, sebelum diskon per transaksi & PB1 */
  omzet: number;
  hpp: number;
  /** omzet − hpp */
  laba_kotor: number;
  /** bagian omzet jenis ini dari Σ omzet kedua jenis, persen bulat 0..100 */
  persen: number;
}

export interface LaporanHarian {
  per_kanal: {
    kanal: KanalJual;
    jumlah: number;
    bruto: number;
    bersih_menu: number;
    service: number;
    komisi: number;
    penerimaan: number;
  }[];
  dari: string;
  sampai: string;
  omzet: number;
  jumlah_transaksi: number;
  /**
   * Uang nota rentang ini per metode: yang DIBAYAR lewat metode itu dikurangi
   * yang DIKEMBALIKAN lewat metode itu, jadi `total` bisa negatif. `jumlah` =
   * nota yang dibayar dengannya; 0 bila ia hanya dipakai mengembalikan uang.
   */
  per_metode: { metode: MetodeBayar; jumlah: number; total: number }[];
  /** total potongan/diskon yang diberikan pada rentang (Rp) */
  total_diskon: number;
  /**
   * Uang yang dikembalikan atas penjualan RENTANG INI (Rp), berapa pun refundnya
   * dilakukan — akrual: refund milik periode transaksi aslinya, bukan periode
   * saat uangnya keluar laci.
   *
   * `omzet` di atas SUDAH bersih dari angka ini (`sales.subtotal` disusutkan tiap
   * refund), jadi baris ini bukan potongan kedua — ia PENJELAS. Tanpanya laporan
   * periode lampau bisa mengecil sendiri tanpa satu pun baris yang menerangkan
   * kenapa: omzet kotornya = `omzet + total_refund`.
   */
  total_refund: number;
  /** banyaknya kejadian refund yang menyusutkan rentang ini */
  jumlah_refund: number;
  /**
   * Σ subtotal seperti SEBELUM refund mana pun (jangkar `subtotal_asal`).
   * Dihitung server sejak 2026-09-02: `omzet + total_refund` di layar salah,
   * sebab `total_refund` nominal bersih (diskon dipotong, PB1 ditambah)
   * sedangkan `omzet` kotor.
   */
  omzet_sebelum_refund: number;
  pb1_terkumpul: number;
  total_hpp: number;
  estimasi_profit: number;
  /**
   * Pendapatan dipisah MAKANAN vs MINUMAN (permintaan pemilik 2026-11-12) —
   * jenis dari kategori menu saat ini; menu/kategori yang tiada = makanan.
   * Selalu dua baris (makanan, minuman), 0 bila tak terjual. `omzet` = Σ harga
   * × porsi DITAGIH (sesudah refund, SEBELUM diskon per transaksi & PB1);
   * `laba_kotor` = omzet − hpp.
   */
  per_jenis: LaporanPerJenisRow[];
  item_terjual: { menu_nama: string; jenis: JenisMenu; qty: number; omzet: number }[];
  konsumsi_bahan: { nama: string; slug: string; qty: number }[];
  /**
   * Sebaran transaksi per JAM pada rentang, di zona waktu perusahaan.
   *
   * Hanya memuat jam dari transaksi PERTAMA sampai TERAKHIR — bukan 00–23.
   * Warung yang buka jam 10 dan tutup jam 21 tak perlu memandangi sepuluh
   * kolom kosong untuk menemukan jam ramainya; yang dicari orang di grafik ini
   * adalah bentuk harinya, dan kolom kosong di kedua ujung justru meratakannya.
   *
   * Jam KOSONG DI TENGAH tetap ada dan bernilai 0 — itu jeda sungguhan
   * (jam sepi selepas makan siang), dan menghapusnya akan memampatkan sumbu
   * waktu sehingga dua jam yang berjauhan terlihat bersebelahan.
   *
   * Untuk rentang lebih dari satu hari, angkanya adalah TOTAL per jam-hari
   * sepanjang rentang itu (mis. "jam 12" = seluruh transaksi jam 12 pada semua
   * hari terpilih), bukan rata-rata.
   */
  per_jam: { jam: number; jumlah: number; omzet: number }[];
}

/**
 * Lama pengerjaan satu menu pada rentang — rata-rata & sebarannya.
 *
 * `median` ikut dibawa karena rata-rata sendirian menyesatkan di dapur: satu
 * pesanan yang lupa ditandai selesai sampai tutup toko menarik rata-rata naik
 * berjam-jam, sementara median tetap menggambarkan hari yang sebenarnya.
 * Menampilkan keduanya membuat pencilan itu terlihat, bukan tersembunyi.
 */
export interface DurasiMenuRow {
  menu_nama: string;
  /** banyaknya porsi/baris selesai yang terhitung */
  jumlah: number;
  rata_detik: number;
  median_detik: number;
  tercepat_detik: number;
  terlama_detik: number;
  /** target penyajian menu ini (detik); null = belum ditetapkan */
  target_detik: number | null;
  /**
   * Berapa porsi yang MELEWATI target. 0 bila tak ada target.
   *
   * Dilaporkan berdampingan dengan `lewat_target` karena keduanya menjawab
   * pertanyaan berbeda: menu yang mediannya di bawah target tapi seperempat
   * porsinya lewat punya masalah yang tak terlihat dari median saja.
   */
  lewat_jumlah: number;
  /**
   * Menu ini BIASANYA lewat target — dasarnya MEDIAN, bukan rata-rata.
   *
   * Satu pesanan yang lupa ditandai sampai tutup toko menarik rata-rata naik
   * berjam-jam; bendera yang memakai rata-rata akan menyala untuk menu yang
   * sebenarnya baik-baik saja, dan bendera yang sering salah akan diabaikan.
   */
  lewat_target: boolean;
}

/** Satu penyelesaian pesanan — siapa menandai apa, kapan, dan berapa lama. */
export interface DurasiRiwayatRow {
  /** nomor struk; null bila baris ini selesai selagi masih open bill */
  nomor: string | null;
  menu_nama: string;
  /** nama orang yang menandai selesai; null bila tak tercatat (data lama) */
  oleh: string | null;
  /** kapan ditandai selesai (ISO) */
  selesai_pada: string;
  durasi_detik: number;
}

/**
 * Laporan lama pengerjaan pesanan pada rentang tanggal.
 *
 * Hanya baris yang BENAR-BENAR selesai yang dihitung — baris `batal` dan baris
 * yang tak pernah ditandai tidak ikut. Menghitungnya sebagai 0 akan membuat
 * dapur yang lalai mencatat terlihat paling cepat.
 */
export interface LaporanDurasiPesanan {
  dari: string;
  sampai: string;
  /** banyaknya baris selesai yang terhitung di seluruh rentang */
  jumlah: number;
  /** rata-rata seluruh baris (detik); 0 bila tak ada yang terhitung */
  rata_detik: number;
  /** banyaknya menu yang PUNYA target pada rentang ini */
  bertarget: number;
  /** banyaknya menu yang biasanya melewati targetnya (median > target) */
  lewat_target: number;
  per_menu: DurasiMenuRow[];
  /** penyelesaian terbaru lebih dulu — dibatasi agar layar tak kebanjiran */
  riwayat: DurasiRiwayatRow[];
  /**
   * `riwayat` DIPOTONG — dan `jumlah` di atas TIDAK.
   *
   * Kedua angka itu berdiri di layar yang sama, jadi tanpa penanda ini
   * "1.284 sajian terhitung" tampil tepat di atas daftar berisi 200 tanpa
   * satu kata pun menjelaskan selisihnya. `per_menu` dan `jumlah` lahir dari
   * agregat `GROUP BY` yang tak dibatasi, jadi statistiknya tetap atas
   * SELURUH rentang; yang pendek cuma daftar riwayatnya.
   */
  riwayat_terpotong: boolean;
}

/** Satu baris ranking menu terlaris. */
export interface MenuLarisRow {
  menu_id: string;
  nama: string;
  kode: string | null;
  kategori: string;
  /** jumlah porsi terjual pada rentang — sebagai menu ITU SENDIRI */
  qty: number;
  /** omzet (Rp) dari menu ini pada rentang (harga add-on ikut di dalamnya) */
  omzet: number;
  /**
   * Porsi menu ini yang keluar sebagai ISI PAKET (permintaan pemilik
   * 2026-12-01): Σ porsi paket × pengali menu dasarnya. Tidak menambah
   * `omzet` (uangnya milik baris paket). Paket mengikuti susunan menu SAAT
   * INI. 0 = tak pernah terjual lewat paket.
   */
  qty_paket: number;
  /** qty + qty_paket — porsi yang benar-benar dibuat dapur; dasar peringkat */
  qty_total: number;
  /** menu ini sendiri sebuah paket */
  tipe: "regular" | "paket";
  /** isi paket untuk dibaca orang, mis. "Bakso Biasa ×1"; null bila bukan paket */
  isi_paket: string | null;
}

/** Add-on yang terjual pada rentang — digabung per (grup, nama). */
export interface AddonLarisRow {
  grup: string;
  nama: string;
  /** Σ jumlah pilihan × porsi ditagih */
  jumlah: number;
  /** Σ harga add-on × jumlah × porsi ditagih (sudah termasuk di omzet menu) */
  omzet: number;
}

/**
 * Status satu bahan di Laporan Selisih Pemakaian:
 * - `wajar`          selisih dalam ambang
 * - `lebih`          dipakai LEBIH banyak dari resep (lewat ambang)
 * - `kurang`         dipakai LEBIH SEDIKIT dari resep (lewat ambang)
 * - `belum_dihitung` tak ada opname pada rentang — pemakaian nyata tak diketahui
 * - `tanpa_resep`    ada selisih tapi tak ada pemakaian resep untuk dibandingkan
 */
export type StatusSelisihPemakaian = "wajar" | "lebih" | "kurang" | "belum_dihitung" | "tanpa_resep";

/** Saran takaran resep satu menu yang memakai bahan ini. */
export interface SaranTakaranRow {
  menu_id: string;
  menu_nama: string;
  /** takaran per porsi di resep sekarang (satuan bahan) */
  qty_resep: number;
  /** takaran per porsi menurut pemakaian nyata = qty_resep × faktor */
  qty_saran: number;
}

/** Satu bahan di Laporan Selisih Pemakaian. Qty dalam satuan kerja bahan. */
export interface SelisihPemakaianRow {
  ingredient_id: string;
  nama: string;
  satuan: string;
  /** Σ pemakaian menurut resep penjualan pada rentang */
  pakai_resep: number;
  /** Σ waste tercatat (kategori waste_*) — kerugian yang DIKETAHUI */
  waste: number;
  /** Σ koreksi pencatatan (bukan pemakaian; ditampilkan sebagai penjelas) */
  koreksi: number;
  /**
   * Selisih opname di luar waste & koreksi = pakai_nyata − pakai_resep.
   * Positif = dipakai lebih banyak dari resep. 0 bila belum dihitung.
   */
  selisih: number;
  /** pakai_resep + selisih; null bila belum dihitung (tak diketahui) */
  pakai_nyata: number | null;
  /** selisih ÷ pakai_resep × 100, 1 desimal; null bila tak bisa dihitung */
  persen: number | null;
  /** selisih × harga acuan bahan (Rp); positif = kerugian */
  nilai_selisih: number;
  nilai_waste: number;
  /** banyaknya baris opname (non-waste) bahan ini pada rentang */
  kali_opname: number;
  status: StatusSelisihPemakaian;
  /** pakai_nyata ÷ pakai_resep; null bila tak bisa dihitung */
  faktor: number | null;
  /** hanya untuk status lebih/kurang: menu yang resepnya memakai bahan ini */
  saran: SaranTakaranRow[];
}

/** `GET /laporan/selisih-pemakaian` — owner/admin. */
export interface LaporanSelisihPemakaian {
  dari: string;
  sampai: string;
  ambang_persen: number;
  /** Σ nilai_selisih bahan yang SUDAH dihitung (Rp; positif = kerugian) */
  total_nilai_selisih: number;
  total_nilai_waste: number;
  /** banyaknya bahan berstatus lebih/kurang */
  jumlah_lewat_ambang: number;
  /** banyaknya bahan berstatus belum_dihitung */
  jumlah_belum_dihitung: number;
  rows: SelisihPemakaianRow[];
}

/** Laporan menu terlaris pada rentang tanggal (urut `qty_total` terbanyak). */
export interface MenuLaris {
  dari: string;
  sampai: string;
  /** Σ porsi terjual (TANPA isi paket — supaya tak terhitung dua kali) */
  total_qty: number;
  total_omzet: number;
  items: MenuLarisRow[];
  /** add-on terlaris (permintaan pemilik 2026-12-01), urut jumlah terbanyak */
  addons: AddonLarisRow[];
}

/** Satu baris item pada open bill (pesanan belum dibayar). */
export interface OpenBillItemDto {
  /** id baris — kirim balik saat PUT agar harga terkuncinya dipertahankan */
  id: string;
  menu_id: string;
  /** nama menu saat dipesan (snapshot) */
  menu_nama: string;
  /**
   * harga jual per porsi yang DIKUNCI saat baris ini dimasukkan ke bill.
   * Inilah yang ditagih saat bill dibayar, bukan harga menu terbaru.
   */
  harga_satuan: number;
  qty: number;
  /** null = ikut mode transaksi; true/false = override dine-in per baris */
  dine_in_override: boolean | null;
  catatan: string | null;
  /**
   * Status pengerjaan dapur baris ini.
   *
   * `batal` berarti sajiannya TIDAK JADI DIBUAT — di lapangan sebabnya bahan
   * ternyata habis. Baris itu tetap ada demi jejak audit (siapa & kapan
   * membatalkannya) dan WAJIB dikirim balik saat `PUT`, karena penjaga di
   * server menolak pembaruan yang menghilangkan baris. Tapi ia tidak boleh
   * ikut ditagih: tanpa penanda ini kasir tak punya cara membedakannya dari
   * baris biasa, dan pembeli membayar makanan yang tak pernah dibuat.
   */
  pesanan_status: PesananStatus;
  /**
   * Add-on baris ini (snapshot saat dipesan) — harganya SUDAH termasuk di
   * `harga_satuan`. TIDAK BISA diubah sesudah baris tersimpan: pilihan lain =
   * baris baru. [] = tanpa add-on.
   */
  addons: AddonBarisDto[];
}

/** Ringkasan open bill untuk daftar/pemilih bill di kasir. */
export interface OpenBillRow {
  id: string;
  /**
   * Meja yang ditagih. Dipakai mencocokkan bill ke meja tanpa mengandalkan
   * `meja_label` — label itu SNAPSHOT saat bill dibuat, jadi ia berbeda dari
   * nama meja sekarang begitu mejanya diganti nama. `null` = meja sudah dihapus
   * dari master (`meja_id` ber-`onDelete: set null`) atau bill tanpa meja.
   */
  meja_id: string | null;
  meja_label: string | null;
  /**
   * Nomor antrean take away per cabang per hari (tampil "TA-3"); null =
   * dine-in. Banyak bill take away berjalan bersamaan dibedakan oleh ini.
   */
  nomor_antrean: number | null;
  customer_nama: string | null;
  jumlah_item: number;
  /** waktu terakhir diperbarui (ISO) */
  waktu: string;
}

/** Detail open bill (dimuat kembali ke keranjang saat dibuka). */
export interface OpenBillDetail {
  kanal?: KanalJual;
  id: string;
  meja_id: string | null;
  meja_label: string | null;
  /** lihat `OpenBillRow.nomor_antrean` */
  nomor_antrean: number | null;
  customer_nama: string | null;
  customer_wa: string | null;
  catatan: string | null;
  /**
   * Sidik isi bill saat dibaca. Kirim balik apa adanya di `PUT /open-bill/:id`:
   * bila perangkat lain sudah mengubah bill-nya, simpanan dari layar ini ditolak
   * 409 `bill_berubah` alih-alih menimpa perubahan itu. Buram: jangan diurai.
   */
  sidik: string;
  /**
   * Hanya pada jawaban `PUT` yang dikirim dengan `kiriman`: penanda percobaan
   * yang benar-benar tersimpan di bawah `client_ref` itu. Lain dari yang baru
   * dikirim = jawaban ini putaran ulang, dan yang tersimpan percobaan itu.
   */
  kiriman_tersimpan?: string;
  items: OpenBillItemDto[];
}

/**
 * PAPAN PESANAN MASUK — pengerjaan dapur, bukan persetujuan. Pesanan lahir
 * `dikerjakan` (masuk antrean) lalu ditandai `selesai` atau `batal`.
 */
export type PesananStatus = "dikerjakan" | "selesai" | "batal";

/**
 * Asal pesanan. `open_bill` = belum dibayar (masih bisa diubah kasir);
 * `penjualan` = sudah dibayar dan dibukukan. Satu pesanan bisa berpindah dari
 * `open_bill` ke `penjualan` saat dilunasi — statusnya ikut terbawa.
 */
export type PesananJenis = "open_bill" | "penjualan";

/**
 * Satu baris menu dalam pesanan — dan SATUAN KERJA dapur yang sebenarnya.
 *
 * Status hidup di sini, bukan di kartunya: satu bill bisa berisi minuman yang
 * sudah keluar dan gorengan yang masih digoreng, jadi dapur menandainya satu
 * per satu dan semua orang bisa melihat mana yang sudah dan mana yang belum.
 */
export interface PesananItemRow {
  /** id baris (`sale_items.id` / `open_bill_items.id`) — tujuan tombol per baris */
  id: string;
  nama: string;
  /**
   * Porsi yang HARUS DIBUAT — sudah dikurangi yang uangnya dikembalikan.
   *
   * Papan ini lembar perintah dapur, jadi angkanya harus angka yang ditagih.
   * Refund lahir justru karena bahannya habis; menampilkan porsi mentahnya akan
   * menyuruh dapur memasak sesuatu yang sudah dibatalkan dan tidak dibayar.
   */
  qty: number;
  /** porsi yang sudah dikembalikan uangnya (0 untuk bill yang belum dibayar) */
  qty_refund: number;
  /** personalisasi pelanggan, mis. "tanpa sambal" */
  catatan: string | null;
  /** add-on yang dipilih (mis. "Extra mie x2") — dapur membuatnya */
  addons: AddonBarisDto[];
  is_dine_in: boolean;
  status: PesananStatus;
  /**
   * Penyajian "bawa pulang" per baris. SENGAJA terpisah dari `is_dine_in`:
   * yang terakhir itu fakta pembukuan (di mana pesanan dimakan) dan TIDAK
   * diubah oleh papan; yang INI adalah basis biaya — pemakaian bahan & HPP
   * baris ini dihitung darinya, jadi menandainya bawa pulang membuat kemasan
   * take away benar-benar terpakai dan stoknya berkurang.
   */
  sajian_takeaway: boolean;
  /**
   * Makanan atau minuman — dari kategori menunya SAAT INI (menu tanpa
   * kategori / sudah terhapus = makanan). Dasar hitungan kartu papan.
   */
  jenis: JenisMenu;
  /** siapa & kapan status baris ini terakhir diubah; null = belum disentuh */
  status_oleh: string | null;
  status_pada: string | null;
  /**
   * Kapan baris INI masuk dapur (ISO) — pangkal hitungan lama pengerjaan.
   *
   * Per baris, bukan per kartu: satu bill hidup berjam-jam dan pesanannya
   * datang bergelombang. Ronde kedua pukul 21.00 pada bill yang dibuka pukul
   * 19.00 dihitung sejak 21.00.
   */
  masuk_pada: string;
  /**
   * Lama pengerjaan dalam DETIK, `null` selama baris belum selesai.
   *
   * Dihitung server, bukan klien: papan pesanan terbuka di beberapa perangkat
   * yang jamnya bisa berbeda, dan angka yang sama harus terbaca sama di semua
   * layar. Baris `batal` juga `null` — tak ada pekerjaan yang diselesaikan.
   */
  durasi_detik: number | null;
}

/** Satu kartu di papan pesanan. */
export interface PesananRow {
  id: string;
  jenis: PesananJenis;
  /** nomor struk; null selama masih open bill (belum ada transaksi) */
  nomor: string | null;
  meja: string | null;
  /**
   * Meja asal pesanan — papan denah menaruh kartunya di meja ini. null =
   * tanpa meja / mejanya sudah dihapus.
   */
  meja_id: string | null;
  /** nomor antrean take away (tampil "TA-3"); null = dine-in */
  nomor_antrean: number | null;
  customer: string | null;
  /** waktu pesanan masuk (ISO) */
  waktu: string;
  total: number;
  dibayar: boolean;
  /**
   * DITURUNKAN dari `items`, tidak disimpan: `batal` bila semua baris batal,
   * `selesai` bila semua baris sudah selesai/batal (dan ada yang selesai),
   * selain itu `dikerjakan`. Kartu tanpa baris dianggap `dikerjakan`.
   */
  status: PesananStatus;
  /** DITURUNKAN: true bila SEMUA baris ditandai bawa pulang */
  sajian_takeaway: boolean;
  is_dine_in: boolean;
  catatan: string | null;
  items: PesananItemRow[];
  /** jumlah baris yang sudah `selesai` — untuk ringkasan "2/3 selesai" */
  item_selesai: number;
  /** jumlah baris yang `batal` */
  item_batal: number;
  /** perubahan status baris terakhir pada kartu ini; null = belum ada */
  status_oleh: string | null;
  status_pada: string | null;
  /**
   * Lama SELURUH pesanan ini rampung, dalam detik — `null` selama masih ada
   * baris yang dikerjakan.
   *
   * Dihitung dari baris paling AWAL masuk sampai baris paling AKHIR selesai,
   * jadi ia menjawab "berapa lama tamu menunggu sampai semuanya keluar",
   * bukan menjumlahkan waktu tiap sajian.
   *
   * Baris `batal` tak ikut menghitung dan tak menahan: pesanan yang sebagian
   * dibatalkan tetap bisa rampung. Kartu yang SELURUH barisnya batal bernilai
   * `null` — tak ada yang pernah dikerjakan.
   */
  durasi_detik: number | null;
}

/** Satu baris riwayat perubahan status sebuah pesanan. */
export interface PesananLogRow {
  waktu: string;
  aksi: string;
  oleh: string | null;
  /** nama baris yang disentuh; null = aksinya mengenai seluruh pesanan */
  item_nama: string | null;
}

/** Balasan tombol status papan, per sajian maupun per kartu. */
export interface PesananStatusHasil {
  ok: true;
  /** status sajian yang ditandai; di tombol kartu: status kartunya */
  status: PesananStatus;
  /** status kartunya sesudah itu — hanya di tombol per sajian */
  kartu_status?: PesananStatus;
  /** porsi yang belum tampil di papan saat ditekan, jadi belum ikut selesai */
  porsi_baru: { id: string; nama: string; qty: number }[];
}

/** Sesi kas (shift) per cabang. ditutup_* null → shift masih terbuka. */
export interface Shift {
  kas_masuk?: number;
  kas_keluar?: number;
  id: string;
  branch_nama: string;
  dibuka_oleh: string;
  dibuka_pada: string;
  ditutup_oleh: string | null;
  ditutup_pada: string | null;
  modal_awal: number;
  /** uang tunai fisik saat tutup (null selagi terbuka) */
  uang_fisik: number | null;
  catatan: string | null;
  /** null saat `hitung_buta` — SENGAJA null, bukan 0 (0 berarti "tak ada penjualan tunai") */
  penjualan_tunai: number | null;
  penjualan_nontunai: number;
  /** bagian nota yang dicatat sebagai PIUTANG member (belum dibayar); tak masuk laci maupun non-tunai */
  penjualan_piutang?: number;
  /** bagian nota yang dibayar dengan DP reservasi (uangnya masuk saat DP diterima) */
  penjualan_dp?: number;
  jumlah_transaksi: number;
  /** kas seharusnya di laci = modal_awal + penjualan_tunai; null bila `hitung_buta` */
  kas_sistem: number | null;
  /** uang_fisik − kas_sistem (null sebelum hitungan dikunci / bila `hitung_buta`) */
  selisih: number | null;
  /** ada transaksi susulan (sinkron offline) setelah shift ditutup → rekap dihitung ulang */
  ada_transaksi_susulan: boolean;
  /**
   * HITUNG BUTA. true = angka kas SENGAJA disembunyikan dari pemanggil:
   * `penjualan_tunai`, `kas_sistem`, dan `selisih` bernilai `null`.
   *
   * Berlaku untuk peran terkunci cabang (kasir/tim) selama shift masih terbuka
   * DAN hitungan belum dikunci. Alasannya: kalau kasir bisa melihat "seharusnya
   * Rp X" sebelum menghitung, penghitungan laci berhenti jadi pemeriksaan —
   * angka itu tinggal disalin dan selisih apa pun tak akan pernah terlihat.
   *
   * Dibuka oleh `POST /shift/kunci-hitungan` (uang fisik dikunci lebih dulu,
   * jadi angkanya tak bisa diubah setelah jawabannya terlihat). Owner/admin
   * tak pernah dibutakan — merekalah yang menyetujui selisih.
   *
   * `modal_awal` TIDAK ikut disembunyikan: itu angka yang kasir sendiri ketik
   * saat buka kasir, dan tanpa `penjualan_tunai` ia tak membocorkan apa pun.
   */
  hitung_buta: boolean;
  /**
   * Kapan hitungan uang fisik dikunci (`POST /shift/kunci-hitungan`). `null`
   * bila shift ditutup satu langkah tanpa penguncian. Jejak audit: hanya shift
   * ber-nilai inilah yang uang fisiknya benar-benar dihitung sebelum kas sistem
   * terlihat.
   */
  hitungan_dikunci_pada: string | null;
  /**
   * `null` selagi shift masih TERBUKA. Setelah ditutup:
   * - `"pas"` — uang fisik sama dengan kas sistem; tak perlu persetujuan;
   * - `"menunggu"` — ada selisih, owner/admin belum memutuskan;
   * - `"disetujui"` / `"ditolak"` — sudah diputuskan.
   *
   * Kasir tak pernah bisa mengubah status ini.
   */
  status_selisih: StatusSelisih | null;
  /** keterangan kasir atas selisih (dari `catatan` bila tak dikirim terpisah) */
  selisih_alasan: string | null;
  /** nama owner/admin yang memutuskan (null selama masih menunggu) */
  selisih_disetujui_oleh: string | null;
  selisih_diputus_pada: string | null;
  /** alasan penolakan — wajib diisi saat menolak */
  alasan_tolak: string | null;
}

/**
 * Status selisih kas satu shift. `"pas"` sengaja dipisah dari `null`: `null`
 * berarti "shift masih terbuka, belum ada apa-apa untuk dinilai", sedangkan
 * `"pas"` berarti "sudah dihitung dan memang tak ada selisih". Tanpa pemisahan
 * itu klien tak bisa membedakan keduanya.
 */
export type StatusSelisih = "pas" | "menunggu" | "disetujui" | "ditolak";

/** Satu baris daftar selisih kas yang menunggu keputusan owner. */
export interface SelisihKasRow {
  id: string;
  branch_nama: string;
  ditutup_oleh: string | null;
  ditutup_pada: string | null;
  kas_sistem: number;
  uang_fisik: number;
  selisih: number;
  catatan: string | null;
  status_selisih: StatusSelisih;
}

/**
 * Ringkasan antrean putusan selisih kas — `GET /shift/selisih/ringkas`.
 *
 * Ada supaya antrean ini bisa DIKETAHUI tanpa membukanya. Sebelum ini
 * satu-satunya sumbernya daftar penuh, jadi lencana nav atau kartu beranda
 * berarti menarik seluruh baris beserta nominal kasnya ke SETIAP halaman —
 * dan angkanya tetap tercekik `BATAS_SELISIH`.
 */
/** Satu pasang angka ringkasan: berapa FAKTUR, dan berapa BAHAN di dalamnya. */
export interface PasanganHitung {
  faktur: number;
  bahan: number;
}

/**
 * Ringkasan antrean pengadaan atas SELURUH populasi tersaring — bukan halaman
 * yang sedang tampil.
 *
 * Kenapa itu ditekankan: daftarnya berhalaman 20 dan servernya mengurutkan
 * faktur yang BELUM selesai lebih dulu. Terukur 2026-09-03 pada DB gerbang,
 * `/produksi` dengan `total` 61: halaman pertama memuat 20 faktur dan
 * KEDUA PULUHNYA belum selesai. Ringkasan yang dihitung dari halaman berjalan
 * karena itu tak sekadar meleset — ia akan selalu berbunyi "0 selesai" sampai
 * orangnya menelusuri ke halaman terakhir.
 */
export interface RingkasPengadaan {
  harus_dikerjakan: PasanganHitung;
  selesai: PasanganHitung;
  ditolak: PasanganHitung;
  /** Bagian dari `selesai` yang barangnya belum sampai — lihat `barisBelumSampai`. */
  belum_sampai: PasanganHitung;
}

/**
 * BARIS PENGADAAN — satu bentuk untuk `GET /api/produksi`, `GET /api/pembelian`,
 * dan `GET /api/{mod}/faktur/:fakturId` (kueri & pengayaannya satu fungsi,
 * `ambilBarisFaktur` di `modules/produksi/routes.ts`).
 *
 * Sampai 2026-09-05 tipe ini hidup sebagai DTO LOKAL halaman
 * (`apps/web/src/pages/produksi/TambahStokPage.tsx`), jadi Lampiran A dan
 * fikstur kunci ponsel tak pernah melihatnya — medan yang server kirim bisa
 * hilang dari tipenya diam-diam. Terukur lewat HTTP terhadap DB gerbang
 * (237 baris, 2 rute): 55 kunci per baris, 52 dideklarasikan; `harga_tebakan`,
 * `pengadaan`, `qty_setara` dikirim tanpa pernah dideklarasikan. Ponsel
 * (`FakturRow.fromJson`) membaca 40 di antaranya — plus SATU yang tak pernah
 * dikirim siapa pun (`asal_cabang`). Dijaga `stok-masuk-row-utuh.test.ts`
 * (select + pengayaan == interface, dua arah) dan verify-api §295 (HTTP).
 */
export interface StokMasukRow {
  id: string;
  ingredient_id?: string;
  bahan: string;
  isi: number;
  satuan: string;
  /** satuan beli/kemasan (mis. "dus"); 1 satuan_beli = isi satuan */
  satuan_beli?: string | null;
  qty: number;
  /**
   * Teks qty siap-pakai dari server (`qtyTeks`), sudah memperhitungkan satuan
   * beli & isi. Server mengirimnya sejak lama (`docs/API-CONTRACT.md`), tapi
   * tipe ini tak pernah mendeklarasikannya dan layarnya merakit ulang
   * `formatAngka(qty) + satuan` sendiri — medan ini ada persis untuk mencegah
   * itu. Opsional karena baris lama di cache bisa belum membawanya.
   */
  qty_teks?: string | null;
  /**
   * `total_harga` masih TEBAKAN — belum pernah dilihat manusia (estimasi RAB,
   * belanja otomatis, hasil skala saat realisasi melebihi rencana). Baris
   * bertanda ini dikecualikan dari median harga acuan. Dikirim sejak lama
   * (kontrak menyebutnya di prosa `GET /api/{mod}`), tak pernah dideklarasikan
   * di tipe mana pun sampai 2026-09-05 — ponsel sudah membacanya.
   */
  harga_tebakan: boolean;
  /** jalur pengadaan bahan — dasar `batch`/`batch_teks` (hanya `produksi`). */
  pengadaan: "produksi" | "beli";
  /**
   * Padanan `qty` dalam satuan beli, ditulis SERVER (`qtyTeks().setara`);
   * null bila bahan tak berkemasan. Saudara `qty_teks`, dan sama-sama tak
   * pernah dideklarasikan sampai 2026-09-05.
   */
  qty_setara: string | null;
  /**
   * BERAPA KALI RESEP DIJALANKAN (`qty ÷ isi`) — null untuk bahan beli atau
   * bahan tanpa ukuran batch. `qty` menjawab "jadinya berapa"; ini menjawab
   * "berapa kali masak", yang justru itulah pekerjaannya.
   */
  batch?: number | null;
  /** teks siap tampil dari server, mis. "3 batch × 700 ml"; null = tak relevan */
  batch_teks?: string | null;
  total_harga: number | null;
  is_batch: boolean;
  catatan: string | null;
  waktu: string;
  prod_date: string;
  /** tanggal kedaluwarsa lot — terisi saat baris masuk stok (Tiba/Selesai) */
  exp_date?: string | null;
  /** masa simpan (hari) dari master bahan — default form exp saat Tiba */
  masa_simpan_hari?: number;
  /** lokasi produksi resep ("cabang" = dikerjakan kitchen/bar cabang) */
  produksi_di?: "ck" | "cabang" | null;
  /** divisi pelaksana resep produksi cabang — dasar badge Kitchen/Bar */
  divisi_produksi?: "kitchen" | "bar" | null;
  faktur_id: string | null;
  no_faktur: string | null;
  /** nomor dokumen otomatis (PB-/PR-), sama untuk semua baris satu faktur */
  nomor?: string | null;
  status: KonfirmasiStatus;
  supplier: string | null;
  tempat: string | null;
  supplier_id: string | null;
  storage_location_id: string | null;
  /** RAK SIMPAN default (home) bahan di CK — untuk auto-file & pratinjau per rak */
  default_storage_location_id?: string | null;
  default_tempat?: string | null;
  dibuat_oleh: string | null;
  diubah_oleh: string | null;
  /**
   * Siapa yang MENERIMA baris ini. Untuk kiriman beralamat cabang satu-satunya
   * pintu yang mengisinya adalah tombol Terima di Penerimaan Barang — jadi ini
   * sekaligus bukti bahwa penerimaannya sah, bukan hasil ubah tahap manual.
   */
  diterima_oleh?: string | null;
  diterima_pada?: string | null;
  updated_at: string | null;
  worker_id: string | null;
  dikerjakan_oleh: string | null;
  qty_dipesan: number | null;
  alasan_tolak: string | null;
  /** waktu Laporan Harga riil dibuat utk baris ini (jalur beli); null = belum */
  laporan_harga_at?: string | null;
  /** cabang baris (utk tampilan Kantor "semua cabang") */
  branch_id?: string | null;
  cabang?: string | null;
  /** work-order CK: cabang tujuan pengiriman (null = bukan work-order) */
  tujuan_branch_id?: string | null;
  tujuan_cabang?: string | null;
  /** transfer stok antar-cabang (kirim dari stok CK / kirim hasil) — bukan produksi baru */
  asal_branch_id?: string | null;
  /** dari Permintaan Tambah Stok (rencana menu); null = input langsung */
  rencana_id?: string | null;
  /** nomor dokumen permintaan (PM-xxxx) — identitas asal faktur */
  permintaan_nomor?: string | null;
  /** produksi dari permintaan: hasil masuk stok CK lalu PERLU DIKIRIM ke cabang ini */
  untuk_branch_id?: string | null;
  untuk_cabang?: string | null;
  /** total dana cair faktur ini (nilai sama di tiap baris; 0 bila belum ada) */
  dana_cair: number;
  /** supplier UTAMA bahan baris ini (info "beli di mana" saat diproses) */
  supplier_bahan?: string | null;
  supplier_bahan_alamat?: string | null;
  supplier_bahan_telepon?: string | null;
}

export interface StokMasukPage {
  rows: StokMasukRow[];
  /** Jumlah FAKTUR atas seluruh populasi tersaring — bukan panjang `rows`. */
  total: number;
  page: number;
  per_page: number;
  total_pengeluaran: number;
  /**
   * Ringkasan antrean, dihitung SERVER atas populasi yang sama dengan `total`.
   *
   * Wajib dari server, dan itu terukur: daftarnya berhalaman 20 dan server
   * mengurutkan faktur yang belum selesai lebih dulu, jadi halaman pertama
   * `/produksi` (total 61 faktur) memuat 20 faktur yang KEDUA PULUHNYA belum
   * selesai. Ringkasan yang dijumlahkan dari `rows` karena itu akan selalu
   * berbunyi "0 selesai" sampai orangnya menelusuri ke halaman terakhir.
   */
  ringkas: RingkasPengadaan;
}

export interface RingkasSelisihDto {
  /**
   * Jumlah yang menunggu keputusan, HASIL SARINGAN PENUH — tidak dipotong
   * `BATAS_SELISIH` seperti daftarnya. Angka inilah yang benar untuk lencana.
   */
  menunggu: number;
  /**
   * Bagian dari `menunggu` yang ditutup lebih lama dari
   * `SELISIH_TERLAMBAT_HARI`. Bukan sekadar hiasan: antrean yang menumpuk
   * selama dua minggu terbaca sama saja dengan antrean kemarin bila cuma
   * jumlahnya yang disebut.
   */
  terlambat: number;
  /** Kapan yang PALING LAMA menunggu itu ditutup. `null` bila antreannya kosong. */
  tertua_ditutup_pada: string | null;
  /**
   * `true` bila kuerinya sendiri menyentuh langit-langit `AMBIL_SELISIH`,
   * jadi `menunggu` pun bisa KURANG dari yang sebenarnya. Sebab pemotongan
   * yang tak terlihat dari angka mana pun — karena itu dikatakan, bukan
   * dibiarkan disimpulkan.
   */
  terpotong: boolean;
}

/**
 * Jenis perintah yang bisa diantre offline & disinkron via POST /api/sync.
 * Fase 1: penjualan + absen. Fase 2: opname, perlengkapan, faktur tahap/kirim,
 * penerimaan. Payload = body endpoint asli (+ path param bila ditandai).
 */
export type SyncTipe =
  /** buka kasir; `waktu` jadi `opened_at` shift (payload `{branch_id?, modal_awal?}`) */
  | "shift_buka"
  | "penjualan"
  | "absen_saya"
  | "absen_stasiun"
  // Fase 2
  | "stok_opname"
  | "perlengkapan_opname"
  | "perlengkapan_pakai" // payload + supply_id
  | "faktur_tahap" // payload + jalur ("produksi"|"pembelian") + faktur_id
  | "faktur_kirim" // payload + jalur + faktur_id
  | "produksi_kirim_hasil" // payload + faktur_id
  | "penerimaan_terima" // payload + faktur_id
  | "penerimaan_terima_sebagian" // payload + faktur_id
  | "penerimaan_tolak"; // payload + faktur_id

/** Satu perintah offline dalam batch sinkron (payload = body endpoint aslinya). */
export interface SyncCommand {
  /** idempotency key (uuid v4), unik per perusahaan */
  client_ref: string;
  tipe: SyncTipe;
  /** waktu kejadian di perangkat (ISO UTC) */
  waktu: string;
  payload: unknown;
}

/** Body POST /api/sync — batch perintah urut kronologis (maks 100). */
export interface SyncRequest {
  device_id?: string | null;
  commands: SyncCommand[];
}

/** Hasil satu perintah (urutan sama dengan permintaan). */
export interface SyncItemResult {
  client_ref: string;
  /** ok = baru dieksekusi; sudah_ada = idempoten (retry); gagal = ditolak */
  status: "ok" | "sudah_ada" | "gagal";
  /** kode HTTP hasil eksekusi endpoint asli */
  kode: number;
  /**
   * Saat ok/sudah_ada: data respons endpoint asli. Saat gagal: data lanjutan
   * yang menyertai `sebab` — mis. `{ shift_terdekat: {...} }` pada
   * `shift_tidak_cocok`, supaya mobile bisa menawarkan aksi perbaikan.
   */
  data?: unknown;
  /** pesan error endpoint asli (saat gagal) */
  error?: string;
  /**
   * Penyebab penolakan dalam bentuk yang bisa dicabang oleh kode (saat gagal).
   * Tanpa ini mobile hanya melihat teks generik dan tak bisa membedakan
   * "shift tidak cocok" dari kegagalan lain. Kode `sebab` yang ada saat ini:
   * - `shift_tidak_cocok` — 409 pada `penjualan`; `data.shift_terdekat` berisi
   *   shift tertutup terdekat sebelum `waktu` (atau null bila memang tak ada).
   */
  sebab?: string;
}

/** Respons POST /api/sync — selalu 200; detail per item. */
export interface SyncResponse {
  hasil: SyncItemResult[];
}

/** Satu transaksi milik sebuah shift (untuk detail shift). */
export interface ShiftTransaksiRow {
  id: string;
  nomor: string;
  waktu: string;
  total: number;
  metode: MetodeBayar;
  kasir: string | null;
  /**
   * true bila transaksi masuk SETELAH shift ditutup (sinkron offline) —
   * `waktu`-nya di luar jendela shift, jadi baris inilah yang membuat rekap
   * terkini berbeda dari angka saat penutupan.
   */
  susulan: boolean;
}

/** Detail satu shift = ringkasan shift + daftar transaksi di jendela waktunya. */
export interface ShiftDetail extends Shift {
  /** maksimal 300 baris, TERBARU dulu — selebihnya `transaksi_terpotong` */
  transaksi: ShiftTransaksiRow[];
  /**
   * true bila daftar di atas DIPOTONG — masih ada transaksi lain yang tak ikut
   * terkirim.
   *
   * Wajib ditampilkan: layar detail shift memuat `jumlah_transaksi` (hitungan
   * sebenarnya, dari agregat tanpa batas) tepat di atas daftar ini. Pada shift
   * ramai keduanya berbeda — "Transaksi 420x" lalu "Transaksi (300)"
   * berdampingan — dan tanpa penanda, selisih itu terbaca sebagai transaksi
   * yang HILANG, di layar tempat kasir sedang mempertanggungjawabkan uang.
   *
   * Rekap kasnya sendiri TIDAK terpengaruh: penjualan_tunai/nontunai dan
   * jumlah_transaksi datang dari agregat terpisah yang tak dibatasi.
   */
  transaksi_terpotong: boolean;
}

/**
 * Status operasional satu cabang store untuk pantauan owner/admin
 * (GET /shift/pantau). `penjualan_*` & `jumlah_transaksi` = total HARI INI
 * (zona waktu perusahaan); meta shift (`dibuka_*`, `modal_awal`,
 * `penjualan_tunai_shift`, `kas_sistem`) hanya terisi bila ada shift kasir yang
 * sedang terbuka.
 *
 * DUA JENDELA, jangan dicampur: yang berjudul "hari ini" boleh memuat beberapa
 * shift sekaligus, sedangkan kas laci hanya milik shift yang sedang berjalan.
 */
export interface ShiftPantauRow {
  branch_id: string;
  branch_nama: string;
  /** jam operasional cabang "HH:MM" (null bila belum diatur) */
  jam_buka: string | null;
  jam_tutup: string | null;
  /** shift kasir yang sedang terbuka (null = kasir tutup) */
  shift_id: string | null;
  dibuka_oleh: string | null;
  dibuka_pada: string | null;
  modal_awal: number | null;
  /**
   * Uang nota HARI INI, tunai dan QRIS/transfer. Refund/void mengurangi metode
   * yang MENGEMBALIKAN uangnya: QRIS yang dibayar balik tunai mengurangi
   * `penjualan_tunai`. Piutang dan DP tak ikut keduanya.
   */
  penjualan_tunai: number;
  penjualan_nontunai: number;
  jumlah_transaksi: number;
  /**
   * Penjualan tunai SHIFT yang sedang terbuka saja (null bila kasir tutup) —
   * refund yang uangnya keluar pada shift ini sudah dikurangkan.
   *
   * Berbeda dari `penjualan_tunai` di atas, yang berjendela SEHARIAN dan bisa
   * memuat shift-shift yang sudah ditutup. Pada cabang bershift dua angka ini
   * lebih kecil — dan angka inilah yang benar-benar ada di laci.
   */
  penjualan_tunai_shift: number | null;
  /**
   * Kas seharusnya di laci = `modal_awal + penjualan_tunai_shift + kas masuk − kas keluar` (0 bila kasir
   * tutup). SENGAJA bukan tunai harian: uang shift yang sudah ditutup sudah
   * dihitung dan diangkat. Angka yang sama dengan `/shift/aktif` dan dengan
   * yang dibandingkan `POST /shift/tutup`.
   */
  kas_sistem: number;
  /** sudah ada shift dibuka hari ini? */
  buka_hari_ini: boolean;
  /** sudah lewat jam buka tapi kasir belum dibuka hari ini */
  telat_buka: boolean;
  /** kasir masih terbuka padahal sudah lewat jam tutup */
  lupa_tutup: boolean;
  /**
   * shift terbuka LEBIH DARI 24 JAM — hampir pasti lupa ditutup di hari lain
   * (laporan uji 31 Okt 2026: shift dibuka 27 Jul masih terbuka 3 bulan, tapi
   * layar hanya menulis "21.48" tanpa tanggal dan tak menandai apa pun)
   */
  terbuka_lama: boolean;
}

/** Baris ringan hasil pencarian member (autocomplete keranjang kasir). */
export interface MemberCariRow {
  id: string;
  nama: string;
  wa: string;
}

/** Jenis cap absensi karyawan: masuk (datang) vs keluar (pulang). */
export type AbsensiTipe = "masuk" | "keluar";

/** Hasil satu cap absensi (dikembalikan POST /absensi). */
export interface AbsenResult {
  user_id: string;
  nama: string;
  employee_code: string;
  tipe: AbsensiTipe;
  /** waktu cap (ISO) */
  waktu: string;
  branch_nama: string;
  /** jarak perangkat ke titik cabang (m) — null bila lokasi cabang belum diatur */
  jarak_m?: number | null;
  /** foto swafoto bukti absen (URL) */
  foto_url: string | null;
}

/**
 * Jawaban `GET /absensi/status` — apakah PEMANGGIL sedang hadir di cabangnya
 * (sudah cap masuk, belum cap pulang). Sengaja terpisah dari `AbsensiRow`:
 * daftar itu dikurung satu tanggal kalender, sedangkan sesi hadir bisa
 * melewati tengah malam. Ini sumber yang sama dengan gerbang buka-kasir.
 */
export interface StatusHadirDto {
  hadir: boolean;
}

/** Ringkasan absensi seorang karyawan pada satu hari (daftar di halaman Absen). */
export interface AbsensiRow {
  user_id: string;
  nama: string;
  employee_code: string | null;
  /** jam masuk pertama hari itu (ISO); null bila belum absen masuk */
  masuk: string | null;
  /** jam keluar terakhir hari itu (ISO); null bila belum absen keluar */
  keluar: string | null;
  /** foto bukti saat cap masuk pertama (URL) */
  foto_masuk: string | null;
  /** foto bukti saat cap keluar terakhir (URL) */
  foto_keluar: string | null;
}

/* ===== Pengajuan cuti & libur + rekap absen bulanan ===== */

/**
 * Satu pengajuan cuti/libur. `jenis` SELALU turunan `kategori` (server yang
 * menurunkannya lewat `jenisKategori()`) — klien tak pernah mengirimnya.
 */
export interface PengajuanRow {
  id: string;
  user_id: string;
  nama: string;
  employee_code: string | null;
  /** cabang pemohon saat mengajukan; null untuk owner/admin tanpa cabang */
  cabang: string | null;
  jenis: PengajuanJenis;
  kategori: PengajuanKategori;
  /** YYYY-MM-DD; satu hari → mulai == selesai */
  tanggal_mulai: string;
  tanggal_selesai: string;
  /** jumlah hari kalender yang dicakup (inklusif) */
  jumlah_hari: number;
  alasan: string | null;
  /** bukti pendukung (mis. surat dokter) — hasil POST /upload?tujuan=bukti */
  lampiran_url: string | null;
  status: PengajuanStatus;
  /** wajib terisi bila status "ditolak" */
  alasan_tolak: string | null;
  /** nama owner/admin yang memutuskan; null selama masih "menunggu" */
  diputus_oleh: string | null;
  diputus_pada: string | null;
  created_at: string;
}

/**
 * Status satu tanggal pada rekap. `kosong` = di LUAR jendela hitung (tanggal
 * belum lewat, sebelum karyawan bergabung, atau setelah ia diarsipkan) — tidak
 * pernah dihitung sebagai apa pun.
 */
export type RekapHariStatus = "hadir" | "cuti" | "libur" | "alpa" | "kosong";

/** Isi satu kolom tanggal pada rekap absen. */
export interface RekapAbsenHari {
  tanggal: string;
  status: RekapHariStatus;
  /** terisi hanya bila status cuti/libur */
  kategori: PengajuanKategori | null;
  /** jam masuk pertama (ISO); null bila tak ada cap masuk */
  masuk: string | null;
  /** jam keluar terakhir (ISO); null bila belum/tak ada cap keluar */
  keluar: string | null;
  /**
   * Jadwal kerja tanggal itu; null = belum dijadwalkan (aturan lama: dianggap
   * hari kerja). Jadwal libur tanpa cap → status `libur` dengan kategori null.
   */
  jadwal: JadwalHari | null;
  /** menit terlambat dari jam mulai shift, bila melewati toleransinya */
  terlambat_menit: number | null;
  /** ada cap absen padahal jadwalnya libur */
  di_luar_jadwal: boolean;
}

/** Isi jadwal satu tanggal — salinan jam saat dijadwalkan. */
export interface JadwalHari {
  libur: boolean;
  /** template asalnya; null bila libur atau templatenya sudah dihapus */
  shift_id: string | null;
  nama_shift: string | null;
  /** "HH:MM"; selesai < mulai = melewati tengah malam */
  jam_mulai: string | null;
  jam_selesai: string | null;
  toleransi_telat_menit: number | null;
}

/** Template shift kerja (`/jadwal-kerja/shift`). */
export interface ShiftKerjaRow {
  id: string;
  nama: string;
  jam_mulai: string;
  jam_selesai: string;
  toleransi_telat_menit: number;
  aktif: boolean;
}

/** Satu sel grid jadwal. */
export interface JadwalSel extends JadwalHari {
  user_id: string;
  tanggal: string;
}

/** Karyawan pada grid jadwal. */
export interface JadwalKaryawan {
  user_id: string;
  nama: string;
  employee_code: string | null;
  role: UserRole | null;
  cabang: string | null;
}

/** `GET /jadwal-kerja` — grid karyawan × tanggal. */
export interface JadwalGridDto {
  dari: string;
  sampai: string;
  karyawan: JadwalKaryawan[];
  /** hanya sel yang terisi; tanggal tanpa sel = belum dijadwalkan */
  sel: JadwalSel[];
}

/** `GET /jadwal-kerja/saya` — jadwal pemanggil sendiri. */
export interface JadwalSayaDto {
  dari: string;
  sampai: string;
  hari: { tanggal: string; jadwal: JadwalHari | null }[];
}

/** `PUT /jadwal-kerja` — jumlah sel yang diisi & dikosongkan. */
export interface SimpanJadwalDto {
  disimpan: number;
  dihapus: number;
}

/** `POST /jadwal-kerja/salin`. */
export interface SalinJadwalDto {
  disalin: number;
  dilewati: number;
}

/** Satu baris (satu karyawan) pada rekap absen bulanan. */
export interface RekapAbsenRow {
  user_id: string;
  nama: string;
  employee_code: string | null;
  role: UserRole | null;
  cabang: string | null;
  /**
   * Kapan keanggotaannya diarsipkan (karyawan keluar) — null = masih aktif.
   * Dipakai UI untuk menandai baris; hitungannya sendiri sudah berhenti di
   * tanggal ini.
   */
  arsip_pada: string | null;
  hadir: number;
  tidak_hadir: number;
  cuti: number;
  libur: number;
  /** hari hadir yang masuknya melewati toleransi jadwal */
  terlambat: number;
  /** hari hadir yang jadwalnya libur */
  di_luar_jadwal: number;
  /** satu entri per tanggal dalam bulan itu, urut tanggal 1..akhir */
  harian: RekapAbsenHari[];
}

/**
 * Rekap absen sebulan (GET /absensi/rekap) — khusus owner/admin.
 * Baris yang masuk mengikuti `?status=aktif|arsip|semua` (bawaan `aktif`).
 */
export interface RekapAbsenDto {
  /** YYYY-MM */
  bulan: string;
  dari: string;
  sampai: string;
  /** jumlah hari dalam bulan itu */
  hari: number;
  /**
   * Jumlah hari yang SUDAH lewat (≤ hari ini) — pembagi yang benar untuk
   * persentase kehadiran; hari yang belum datang tak pernah dihitung.
   */
  hari_terhitung: number;
  rows: RekapAbsenRow[];
}

/* ===== Penggajian (HRD, 2026-11-08) — rumus di `gaji.ts` ===== */

export type GajiDasar = "bulanan" | "harian";
export type GajiPeriodeStatus = "draft" | "final" | "dibayar";
/**
 * Status hari: dari rekap absen (`nilaiHariRekap`), plus `belum` = hari dalam
 * masa kerja yang belum terjadi (periode dihitung di tengah jalan) — bukan
 * alpa, tak dibayar harian, tapi tetap masa kerja untuk prorata bulanan.
 */
export type GajiHariStatus = "hadir" | "alpa" | "cuti" | "libur" | "kosong" | "belum";

export interface GajiHariMasukan {
  tanggal: string;
  status: GajiHariStatus;
  kategori: PengajuanKategori | null;
  /** Menit sejak 00:00 tanggal itu (zona perusahaan) — absen masuk pertama. */
  masuk_menit: number | null;
  /** Menit sejak 00:00 tanggal itu; lewat tengah malam bisa > 1440. */
  keluar_menit: number | null;
}

export interface GajiHariHasil extends GajiHariMasukan {
  /** Hadir, atau cuti/libur berkategori dibayar. */
  dibayar: boolean;
  telat_menit: number;
  lembur_menit: number;
  /** Hadir tanpa absen pulang — lembur tak bisa dihitung. */
  lupa_pulang: boolean;
}

export interface GajiTunjanganDto {
  nama: string;
  nominal: number;
}

/** Rincian satu slip — potret saat dihitung (`hitungSlip`). Uang dalam rupiah bulat. */
export interface GajiRincian {
  dasar: GajiDasar;
  nominal: number;
  hari_periode: number;
  /** Hari dalam masa kerja (di luar sebelum bergabung / sesudah keluar). */
  hari_aktif: number;
  hadir: number;
  alpa: number;
  cuti_dibayar: number;
  cuti_tak_dibayar: number;
  telat_kali: number;
  telat_menit: number;
  lembur_menit: number;
  lupa_pulang: number;
  gaji_pokok: number;
  tunjangan: GajiTunjanganDto[];
  tunjangan_total: number;
  upah_lembur: number;
  potongan_alpa_per_hari: number;
  potongan_alpa: number;
  potongan_cuti_tak_dibayar: number;
  potongan_telat: number;
  bonus: number;
  penyesuaian: number;
  /** Sebelum kasbon. */
  bruto: number;
  kasbon: { id: string; nominal: number }[];
  potongan_kasbon: number;
  total: number;
  /** Kekurangan yang tak bisa dipotong karena gaji sudah 0. */
  kurang: number;
  harian: GajiHariHasil[];
}

/** `GET/PUT /gaji/setelan` — pengaturan penggajian perusahaan. */
export interface GajiSetelanPerusahaanDto {
  /** 1–28: periode dimulai tanggal ini tiap bulan */
  tanggal_mulai: number;
  /** Kategori cuti/libur disetujui yang dibayar */
  cuti_dibayar: PengajuanKategori[];
}

/** Setelan gaji satu karyawan (`PUT /gaji/karyawan/:userId`). */
export interface GajiSetelanKaryawanDto {
  dasar: GajiDasar;
  nominal: number;
  /** "HH:MM" atau null (tanpa jadwal: telat & lembur tak dihitung) */
  jam_masuk: string | null;
  jam_pulang: string | null;
  toleransi_telat_menit: number;
  /** null = bawaan (bulanan: nominal ÷ 26; harian: 0) */
  potongan_alpa_per_hari: number | null;
  potongan_telat_per_kali: number;
  upah_lembur_per_jam: number;
  aktif: boolean;
}

/** `GET /gaji/karyawan` — satu baris per karyawan (tanpa owner). */
export interface GajiKaryawanRow {
  user_id: string;
  nama: string;
  employee_code: string | null;
  role: UserRole;
  cabang: string | null;
  arsip_pada: string | null;
  /** null = belum diatur (tak ikut dihitung) */
  setelan: GajiSetelanKaryawanDto | null;
  tunjangan: GajiTunjanganDto[];
  /** Σ sisa kasbon yang belum lunas */
  kasbon_sisa: number;
}

/** `GET /gaji/kasbon` */
export interface KasbonRow {
  id: string;
  user_id: string;
  nama: string;
  tanggal: string;
  nominal: number;
  cicilan_per_periode: number;
  catatan: string | null;
  /** Σ potongan dari slip yang sudah final/dibayar */
  terpotong: number;
  sisa: number;
  lunas: boolean;
  created_at: string;
}

/** Ringkas satu periode (`GET /gaji/periode`). */
export interface GajiPeriodeRow {
  id: string;
  mulai: string;
  selesai: string;
  status: GajiPeriodeStatus;
  jumlah_slip: number;
  total: number;
  difinalkan_pada: string | null;
  dibayar_pada: string | null;
}

/** Satu baris slip di tabel periode — angka ringkas dari `GajiRincian`. */
export interface GajiSlipRow {
  id: string;
  periode_id: string;
  user_id: string;
  nama: string;
  employee_code: string | null;
  role: UserRole | null;
  cabang: string | null;
  dasar: GajiDasar;
  hadir: number;
  alpa: number;
  cuti_dibayar: number;
  cuti_tak_dibayar: number;
  telat_kali: number;
  lembur_menit: number;
  lupa_pulang: number;
  gaji_pokok: number;
  tunjangan_total: number;
  upah_lembur: number;
  bonus: number;
  penyesuaian: number;
  /** alpa + cuti tak dibayar + telat (tanpa kasbon) */
  potongan: number;
  potongan_kasbon: number;
  total: number;
  catatan: string | null;
}

/** `GET /gaji/periode/:id` */
export interface GajiPeriodeDetailDto {
  periode: GajiPeriodeRow;
  slip: GajiSlipRow[];
  /** Karyawan aktif yang belum punya setelan gaji — tak ikut dihitung */
  tanpa_setelan: { user_id: string; nama: string }[];
}

/** `GET /gaji/slip/:id` & `GET /profil/slip-gaji/:id` */
export interface GajiSlipDetailDto {
  slip: GajiSlipRow;
  periode: GajiPeriodeRow;
  perusahaan: string;
  rincian: GajiRincian;
}

/** `GET /profil/slip-gaji` — slip milik sendiri (periode final/dibayar saja). */
export interface SlipGajiSayaRow {
  id: string;
  mulai: string;
  selesai: string;
  status: GajiPeriodeStatus;
  total: number;
}

/* ===== Laporan kebersihan harian ===== */

/**
 * Satu area pada master checklist kebersihan (diatur owner).
 * `branch_id` null = area berlaku di SEMUA lokasi.
 */
export interface AreaKebersihanDto {
  id: string;
  nama: string;
  branch_id: string | null;
  /** nama cabang bila area khusus satu lokasi; null = semua lokasi */
  cabang: string | null;
  urutan: number;
  is_active: boolean;
}

/** Satu baris checklist di dalam sebuah laporan kebersihan. */
export interface LaporanKebersihanItem {
  id: string;
  /** null bila area masternya sudah dihapus — `area_nama` tetap terbaca */
  area_id: string | null;
  /** salinan nama area saat laporan dibuat (tahan rename/hapus master) */
  area_nama: string;
  bersih: boolean;
  catatan: string | null;
  /** hasil POST /upload?tujuan=bukti; minimal satu item per laporan wajib terisi */
  foto_url: string | null;
  urutan: number;
}

/** Laporan kebersihan lengkap beserta checklist-nya (GET /kebersihan/:id). */
export interface LaporanKebersihanDto {
  id: string;
  user_id: string;
  nama: string;
  branch_id: string;
  cabang: string | null;
  /** YYYY-MM-DD, selalu diturunkan server dari zona waktu perusahaan */
  tanggal: string;
  sesi: KebersihanSesi;
  catatan: string | null;
  /** balasan owner/admin; null bila belum dikomentari */
  catatan_owner: string | null;
  catatan_owner_oleh: string | null;
  catatan_owner_pada: string | null;
  total_area: number;
  area_bersih: number;
  area_kotor: number;
  jumlah_foto: number;
  created_at: string;
  updated_at: string;
  items: LaporanKebersihanItem[];
}

/** Baris ringkas sebuah laporan pada rekap harian (tanpa detail checklist). */
export interface LaporanKebersihanRingkas {
  id: string;
  user_id: string;
  nama: string;
  branch_id: string;
  cabang: string | null;
  sesi: KebersihanSesi;
  total_area: number;
  area_bersih: number;
  area_kotor: number;
  jumlah_foto: number;
  /** foto pertama sebagai pratinjau; null bila entah bagaimana tak ada */
  foto_utama: string | null;
  ada_catatan_owner: boolean;
  created_at: string;
}

/** Satu kotak = satu hari pada rekap kebersihan. */
export interface RekapKebersihanHari {
  /** YYYY-MM-DD */
  tanggal: string;
  /** jumlah laporan hari itu (semua tim, semua cabang) */
  total: number;
  /** jumlah baris checklist yang ditandai TIDAK bersih hari itu */
  area_kotor: number;
  /** berapa laporan per sesi */
  sesi: { pagi: number; siang: number; malam: number };
  /** sudah terurut cabang → sesi → waktu kirim */
  laporan: LaporanKebersihanRingkas[];
}

/**
 * Rekap kebersihan sebulan (GET /kebersihan/rekap) — khusus owner/admin.
 * Hari tanpa laporan tetap muncul (kotak kosong) supaya bolongnya kelihatan.
 */
export interface RekapKebersihanDto {
  /** YYYY-MM */
  bulan: string;
  dari: string;
  sampai: string;
  /** terbaru di depan */
  hari: RekapKebersihanHari[];
}

/** Laporan pengeluaran pembelian bahan baku (faktur beli terkonfirmasi) per rentang tanggal. */
export interface LaporanPembelian {
  dari: string;
  sampai: string;
  total_pengeluaran: number;
  jumlah_faktur: number;
  jumlah_item: number;
  /** supplier = null → "Tanpa supplier" */
  per_supplier: { supplier: string | null; jumlah_faktur: number; total: number }[];
  per_bahan: { nama: string; slug: string; qty: number; satuan: string; total: number }[];
}

/* ===== Perlengkapan (non bahan baku): sendok, spons, sabun, dll. ===== */

/**
 * Jenis mutasi ledger perlengkapan: masuk (+), pakai/auto (−), koreksi (±),
 * kirim (− transfer keluar) / terima (+ transfer masuk) antar cabang.
 */
export type PerlengkapanMutasiTipe = "masuk" | "pakai" | "auto" | "koreksi" | "kirim" | "terima";

/** Metode konsumsi perlengkapan: otomatis (jadwal harian) vs manual (stock opname). */
export type PerlengkapanAturanMetode = "otomatis" | "manual";

/**
 * Aturan konsumsi per cabang. metode "otomatis": terpakai `qty` setiap
 * `per_hari` hari; metode "manual": pemakaian dicatat lewat STOCK OPNAME
 * saja (qty/per_hari/mulai diabaikan).
 */
export interface PerlengkapanAturanDto {
  metode: PerlengkapanAturanMetode;
  qty: number;
  per_hari: number;
  aktif: boolean;
  /** tanggal mulai berlaku (YYYY-MM-DD) */
  mulai: string;
}

/** Satu item perlengkapan + saldo cabang aktif + aturan konsumsinya (bila ada). */
export interface PerlengkapanRowDto {
  id: string;
  nama: string;
  satuan: string;
  /**
   * Harga beli acuan; `null` untuk peran non-manajemen (`bolehLihatBiaya`).
   *
   * Rute ini SATU-SATUNYA pintu perlengkapan tanpa `requireRole` — ia melayani
   * tab Stok → Perlengkapan yang dipakai semua peran untuk pakai/opname. Yang
   * ditutup ANGKANYA, seperti `harga_beli` bahan sejak 2026-08-26. Layar
   * manajemen membacanya dari `/perlengkapan/master` & `/perlengkapan/beli`,
   * keduanya sudah `requireRole("owner","admin")`.
   */
  harga_beli: number | null;
  stok_minimum: number;
  catatan: string | null;
  saldo: number;
  status: StokStatus;
  aturan: PerlengkapanAturanDto | null;
  /** rak simpan default (tempat penyimpanan) — utk memilih lokasi saat opname */
  rak: { id: string; nama: string } | null;
  /**
   * saldo item ini di Central Kitchen pemasok cabang (utk tombol "Minta ke
   * CK" saat stok ≤ minimum); null bila cabang tak terhubung CK / cabang
   * INI Central Kitchen-nya
   */
  saldo_ck: number | null;
  /**
   * Sudah BERANGKAT dari cabang ini tapi belum ditekan Terima di tujuannya.
   *
   * Ledger perlengkapan baru bergerak saat diterima, jadi `saldo` di atas masih
   * memuat barang yang raknya sudah kosong. Yang benar-benar ada di rak adalah
   * `saldo - dalam_jalan`, dan ITU yang harus dibandingkan stock opname —
   * lihat catatan di `buatOpnamePerlengkapan`. Selalu 0 untuk cabang toko:
   * hanya CK yang mengirim.
   */
  dalam_jalan: number;
}

/** Satu lokasi (cabang) tempat perlengkapan berada + aturan konsumsinya. */
export interface PerlengkapanLokasiDto {
  branch_id: string;
  branch_nama: string;
  saldo: number;
  status: StokStatus;
  aturan: PerlengkapanAturanDto | null;
}

/**
 * Baris MASTER perlengkapan (halaman Manajemen, tanpa pilih cabang):
 * data item se-perusahaan + sebaran "ada di cabang mana saja".
 */
export interface PerlengkapanMasterRow {
  id: string;
  nama: string;
  satuan: string;
  harga_beli: number;
  stok_minimum: number;
  catatan: string | null;
  /** kategori — memakai master kategori yang sama dengan bahan baku */
  kategori: string | null;
  /** boleh dibeli eceran (per pcs) vs harus utuh per kemasan */
  boleh_eceran: boolean;
  /** dilacak: konsumsinya dipantau — WAJIB punya aturan konsumsi */
  dilacak: boolean;
  /**
   * DI SIMPAN DI MANA: rak per cabang (CK & cabang store), sumbernya Tempat
   * Penyimpanan (tabel yang sama dengan bahan baku). READ-ONLY — diatur di
   * Tempat Penyimpanan, bukan di form Perlengkapan.
   */
  rak_lokasi: RakLokasi[];
  /** nama supplier utama/langganan (null = belum diatur) */
  supplier_utama: string | null;
  jumlah_supplier: number;
  /** cabang dengan saldo ≠ 0 ATAU aturan konsumsi terpasang */
  lokasi: PerlengkapanLokasiDto[];
}

/**
 * Hasil "permintaan perlengkapan otomatis" untuk satu cabang: untuk item yang
 * saldo ≤ stok minimum, kiriman KP- dibuat sebanyak stok yang ADA di CK;
 * kekurangan yang belum tertutup CK dilaporkan sebagai "perlu beli di CK".
 */
export interface PermintaanPerlengkapanOtomatisHasil {
  /** kiriman KP- yang berhasil diterbitkan (dari stok CK) */
  dibuat: {
    supply_id: string;
    nama: string;
    satuan: string;
    qty: number;
    nomor: string | null;
  }[];
  /**
   * kekurangan yang stok CK tak cukup → faktur BELI (BP-) ke CK diterbitkan;
   * dibeli → tiba di CK → otomatis dikirim ke cabang tujuan (seperti bahan baku)
   */
  beli_dibuat: {
    supply_id: string;
    nama: string;
    satuan: string;
    qty: number;
    nomor: string | null;
    tujuan_nama: string | null;
  }[];
  /**
   * FAKTUR BP- yang menaungi seluruh `beli_dibuat` (satu faktur multi-item,
   * seperti faktur beli bahan baku). Null bila tak ada yang perlu dibeli.
   */
  beli_faktur: { faktur_id: string; nomor: string; jumlah_baris: number } | null;
  /** item ≤ minimum tapi cabang ini bukan store / tak terhubung CK */
  tak_bisa_kirim: { supply_id: string; nama: string; satuan: string; qty: number }[];
}

/** Status faktur beli perlengkapan ke CK. */
export type BeliPerlengkapanStatus = "menunggu" | "diproses" | "tiba" | "batal";

/** Satu BARIS faktur beli perlengkapan ke Central Kitchen (BP-). */
/**
 * Keadaan satu FAKTUR beli perlengkapan.
 *
 * Aturannya dan alasan kelima keadaannya ada di `beli-perlengkapan.ts`
 * (`statusFakturBP`) — tipenya tinggal di sini supaya `types.ts` tetap bisa
 * dibaca tanpa mengimpor apa pun, seperti `StatusPermintaan` di atasnya.
 */
export type StatusFakturBP = BeliPerlengkapanStatus | "sebagian";

/** Tiga ember yang saling lepas — dasar invarian partisi `ringkas`. */
export type EmberFakturBP = "butuh_aksi" | "tiba" | "batal";

/**
 * Ringkasan seluruh populasi faktur beli perlengkapan, bukan halaman berjalan.
 *
 * `Record`, bukan interface bermedan tangan — ember keempat yang lahir besok
 * tak bisa lupa dihitung.
 */
export type RingkasBeliPerlengkapan = Record<EmberFakturBP, number>;

/**
 * Balasan `GET /perlengkapan/beli` — BERHALAMAN PER FAKTUR.
 *
 * `rows` tetap larik BARIS (bentuk tiap entri tak berubah sedikit pun), tapi
 * halamannya diiris per FAKTUR: `per_page=20` berarti 20 faktur, dan seluruh
 * baris kedua puluh faktur itu ikut. Mengiris per baris akan mengirim faktur
 * yang terpotong di tengah — kartu berisi separuh itemnya, tanpa penanda.
 *
 * `ringkas` dihitung server atas SELURUH populasi, bukan halaman berjalan.
 */
export interface BeliPerlengkapanDaftar {
  rows: BeliPerlengkapanRow[];
  /** jumlah FAKTUR (bukan baris) di seluruh populasi */
  total: number;
  page: number;
  /** dalam satuan FAKTUR */
  per_page: number;
  ringkas: RingkasBeliPerlengkapan;
}

export interface BeliPerlengkapanRow {
  id: string;
  /**
   * FAKTUR pengelompokan: baris satu submit berbagi faktur_id & satu nomor
   * BP-. Null hanya untuk baris warisan (pra-faktur, nomor per baris).
   */
  faktur_id: string | null;
  supply_id: string;
  nama: string;
  satuan: string;
  qty: number;
  total_harga: number | null;
  status: BeliPerlengkapanStatus;
  /** CK tujuan beli (tempat barang masuk stok) */
  ck_nama: string;
  /** cabang store yang butuh — dikirim otomatis setelah tiba (null = stok CK saja) */
  tujuan_nama: string | null;
  catatan: string | null;
  waktu: string;
  oleh: string | null;
  nomor: string | null;
  /** pemroses belanja — tercatat saat faktur ditandai 'diproses' */
  diproses_oleh: string | null;
  /** supplier LANGGANAN item (is_utama) — "tempat beli" di kartu & Dokumen RAB */
  supplier_utama: string | null;
  /** harga beli per satuan dari master — estimasi RAB (qty × harga_beli) */
  harga_beli: number;
  /**
   * Faktur ini terkait PERMINTAAN yang MASIH AKTIF (rencana_id punya produksi
   * yang belum dihapus). true → tak boleh Hapus permanen dari sini (kelola dari
   * Permintaan Stok); false (manual / permintaan sudah tak ada) → boleh Hapus.
   */
  permintaan_aktif: boolean;
}

/**
 * KIRIMAN MENGGANTUNG — barang yang sudah berpindah cabang tapi tak bisa
 * diterima siapa pun: tak ada tombol Terima, stok tak pernah bertambah, dan
 * tak ada satu pun layar yang menampilkannya. Fakturnya berbunyi "Dikirim"
 * padahal barangnya hilang dari pembukuan.
 *
 * Jumlah yang BENAR adalah NOL. Apa pun di atas nol berarti ada barang yang
 * perlu ditangani manusia — bukan sekadar angka untuk dipajang.
 */
export interface KirimanMenggantung {
  id: string;
  faktur_id: string;
  /** nomor faktur (PB-/PR-) supaya bisa dicocokkan dgn kartu Beli/Produksi */
  nomor: string | null;
  tipe: JenisPengadaan;
  status: KonfirmasiStatus;
  qty: number;
  waktu: string;
  bahan: string;
  satuan: string;
  /** cabang tempat barangnya tercatat sekarang */
  posisi_sekarang: string | null;
  /** cabang yang mengirimnya */
  dikirim_dari: string | null;
  /** sudah berapa hari menggantung — makin tua makin gawat */
  umur_hari: number;
  /**
   * Jumlah + satuan yang SUDAH ditulis server, mis. "900 gr" — tampilkan apa
   * adanya. Ditambahkan 2026-09-11: sampai hari itu rute ini tak mengirimnya
   * sama sekali, jadi KEDUA klien merakit `formatAngka(qty) + satuan` sendiri
   * (`PenerimaanPage.tsx:795`, `anomali_page.dart:216`) — satu-satunya pilihan
   * yang ada. Menebak satuan sendiri sudah pernah melahirkan "900 kg" untuk
   * barang yang sebenarnya 900 gr.
   */
  qty_teks: string;
  /** setara kemasan, mis. "≈ 0,9 kg"; null bila bahan tak berkemasan */
  qty_setara: string | null;
}

/** Satu barang di dalam satu kiriman yang sudah diterima/ditolak. */
export interface RiwayatPenerimaanItem {
  id: string;
  bahan: string;
  satuan: string;
  /** qty yang BENAR-BENAR diterima */
  qty: number;
  qty_teks: string;
  /** qty yang dikirim — hanya terisi bila dipakai Terima Sebagian */
  qty_dipesan: number | null;
  qty_dipesan_teks: string | null;
  status: KonfirmasiStatus;
  tempat: string | null;
  total_harga: number | null;
}

/**
 * RIWAYAT PENERIMAAN, satu entri = SATU FAKTUR (satu surat jalan) — satuan
 * yang sama dengan daftar "Menunggu penerimaan", supaya orang gudang tak perlu
 * berpindah cara pandang saat mencocokkan.
 */
export interface RiwayatPenerimaanFaktur {
  faktur_id: string;
  /** nomor dokumen (PB-/PR-/TF-) */
  nomor: string | null;
  no_faktur: string | null;
  jalur: JenisPengadaan;
  cabang: string | null;
  supplier: string | null;
  /** waktu keputusan TERAKHIR — satu faktur bisa diterima bertahap */
  waktu: string | null;
  /** siapa yang menerima/menolak */
  oleh: string | null;
  alasan_tolak: string | null;
  /** diterima = utuh, sebagian = ada yang kurang/ditolak, ditolak = tak ada yang masuk */
  hasil: "diterima" | "sebagian" | "ditolak";
  jumlah_item: number;
  items: RiwayatPenerimaanItem[];
}

/** Ringkasan pendeteksi kiriman menggantung; `jumlah: 0` = sehat. */
export interface AnomaliKiriman {
  /** JUMLAH SELURUH baris menggantung — dihitung SQL, bukan `rows.length`. */
  jumlah: number;
  /** total qty SELURUH baris menggantung — juga dari SQL, bukan dari `rows`. */
  qty_total: number;
  /** baris yang ditampilkan: yang PALING TUA, berlangit-langit. */
  rows: KirimanMenggantung[];
  /**
   * Faktur mana saja yang punya baris menggantung — dasar tanda "barang tidak
   * sampai" di kartu Beli & Produksi.
   *
   * Medan tersendiri, dan itu bukan kemewahan: sejak `rows` berlangit-langit,
   * menurunkan tandanya dari `rows` membuat faktur ke-101 kehilangan tandanya
   * diam-diam — kerusakan yang lahir dari perbaikan, tepat saat masalahnya
   * paling besar.
   */
  faktur_ids: string[];
  /** `rows` dipotong (`jumlah` > yang dikirim). `jumlah` tetap utuh. */
  terpotong: boolean;
}

/** Hasil penghapusan kiriman menggantung (id yang tak menggantung dilewati). */
export interface TutupAnomaliHasil {
  ditutup: number;
  dilewati: number;
}

/** Kiriman perlengkapan CK → cabang (stok pindah saat cabang menerima). */
export interface KirimanPerlengkapanDto {
  id: string;
  nomor: string | null;
  dari_cabang: string;
  ke_cabang: string;
  /** cabang tujuan — tombol Terima hanya tampil saat melihat cabang ini */
  ke_branch_id: string;
  item: { id: string; nama: string; satuan: string };
  qty: number;
  status: "dikirim" | "diterima";
  waktu: string;
  oleh: string | null;
  catatan: string | null;
}

/** Ringkasan satu sesi opname perlengkapan (riwayat). */
export interface OpnamePerlengkapanSesiRow {
  session_id: string;
  nomor: string | null;
  waktu: string;
  oleh: string | null;
  jumlah_item: number;
  status: PenyesuaianStatus;
}

/** Detail sesi opname perlengkapan: baris selisih per item. */
export interface OpnamePerlengkapanDetail {
  session_id: string;
  nomor: string | null;
  status: PenyesuaianStatus;
  /**
   * Stempel SESI (ISO) — `MIN(waktu)` seluruh barisnya, ATURAN YANG SAMA dengan
   * `OpnamePerlengkapanSesiRow.waktu`: daftar dan detail tak boleh menyebut jam
   * berbeda untuk satu sesi.
   */
  waktu: string;
  /** Pencatat sesi — `MIN(nama)` seperti daftarnya; null bila tak ada pengguna. */
  oleh: string | null;
  rows: {
    supply_id: string;
    nama: string;
    satuan: string;
    system_qty: number | null;
    qty_fisik: number | null;
    selisih: number;
  }[];
}

/** Satu baris kartu (ledger) perlengkapan dengan saldo berjalan. */
export interface PerlengkapanMutasiDto {
  id: string;
  waktu: string;
  tanggal: string;
  tipe: PerlengkapanMutasiTipe;
  masuk: number | null;
  keluar: number | null;
  saldo: number;
  total_harga: number | null;
  catatan: string | null;
  user_nama: string | null;
  /** nomor dokumen PL- (hanya mutasi 'masuk' yang bernomor) */
  nomor: string | null;
}

/** Kartu perlengkapan per item per cabang per rentang tanggal. */
export interface KartuPerlengkapanDto {
  item: { id: string; nama: string; satuan: string };
  periode: { dari: string; sampai: string };
  saldo_awal: number;
  saldo_akhir: number;
  total_masuk: number;
  total_keluar: number;
  /** nilai belanja (SUM total_harga mutasi masuk) dalam rentang */
  total_belanja: number | null;
  /** true bila mutasi melebihi batas tampilan dan dipotong */
  terpotong: boolean;
  mutasi: PerlengkapanMutasiDto[];
}

/** Ringkasan belanja perlengkapan per rentang tanggal. */
export interface BelanjaPerlengkapanDto {
  dari: string;
  sampai: string;
  total: number;
  per_item: { supply_id: string; nama: string; total: number }[];
}

/** Metode perhitungan HPP (laba-rugi) yang dipilih perusahaan. */
export type MetodeHpp = "average" | "fifo";

/**
 * Satu "lot" pembelian barang (bahan baku / perlengkapan): satu baris beli
 * dengan qty + total harga → dasar perhitungan HPP FIFO/rata-rata. `harga_satuan`
 * = total_harga / qty (null bila harga belum dilaporkan).
 */
export interface RiwayatHargaLot {
  id: string;
  tanggal: string;
  qty: number;
  total_harga: number | null;
  harga_satuan: number | null;
  supplier: string | null;
  /** nomor nota supplier (bila diisi manual) */
  no_faktur: string | null;
  /** nomor dokumen otomatis (PB-/PL-) */
  nomor: string | null;
  /**
   * true = harganya TEBAKAN, bukan angka yang pernah dilihat manusia: faktur
   * dibuat tanpa harga, jadi diisi qty × harga acuan SAAT ITU.
   *
   * Wajib ada di DTO, bukan cuma di server: lot begini TIDAK boleh ikut
   * menentukan terendah/tertinggi/median/rata-rata (lihat `statistikHargaLots`),
   * dan barisnya tetap ditampilkan — sehingga layar butuh cara membedakannya.
   * Tanpa penanda ini, daftar lot memuat harga yang tak pernah terjadi tanpa
   * satu pun keterangan.
   *
   * Perlengkapan selalu `false`: `supply_mutations` tak punya jalur tebakan,
   * semua harganya diketik manusia (atau kosong, dan yang kosong dilewati).
   */
  harga_tebakan: boolean;
}

/** Titik harga ekstrem riwayat pembelian: nilainya berapa & kapan terjadi. */
export interface HargaEkstrem {
  /** harga per satuan */
  harga: number;
  /** tanggal lot pembelian (YYYY-MM-DD) */
  tanggal: string;
}

/**
 * Riwayat harga beli satu barang: daftar lot pembelian + harga terkini &
 * rata-rata tertimbang. Dipakai kartu "Riwayat Harga" (bahan baku & perlengkapan)
 * sebagai fondasi hitung laba-rugi (FIFO/average).
 */
export interface RiwayatHargaDto {
  item: {
    id: string;
    nama: string;
    satuan: string;
    /** isi per kemasan dalam satuan (1 = tanpa kemasan; perlengkapan selalu 1) */
    isi: number;
    /** satuan beli/kemasan (mis. "kg", "dus") — null bila tak diatur */
    satuan_beli: string | null;
  };
  /** harga per satuan terkini (harga_beli / isi utk bahan; harga_beli utk perlengkapan) */
  harga_terkini: number;
  /** rata-rata tertimbang per satuan dari lot berharga (null bila belum ada) */
  harga_rata: number | null;
  /** harga per satuan terendah dari lot berharga + kapan (null bila belum ada) */
  harga_terendah: HargaEkstrem | null;
  /** harga per satuan tertinggi dari lot berharga + kapan (null bila belum ada) */
  harga_tertinggi: HargaEkstrem | null;
  /**
   * median harga per satuan dari lot berharga (null bila belum ada) — dasar
   * HARGA ACUAN utk RAB beli bahan baku (disinkron saat Laporan Harga); harga
   * riil tiap pembelian tetap tercatat per lot utk HPP FIFO/resep.
   */
  harga_median: number | null;
  /** jumlah lot pembelian tercatat */
  jumlah_pembelian: number;
  /**
   * Berapa lot yang benar-benar MENENTUKAN keempat angka statistik di atas —
   * yaitu lot berharga yang bukan tebakan.
   *
   * Selalu ≤ `jumlah_pembelian`, dan selisihnya bukan kesalahan: layar
   * memakainya untuk menjelaskan kenapa "7 lot tercatat" bisa punya median
   * dari 1 harga. Tanpa angka ini, statistik yang benar justru terbaca seperti
   * angka yang rusak.
   */
  jumlah_harga_nyata: number;
  /** maksimal 300 lot, TERBARU dulu — selebihnya `lots_terpotong` */
  lots: RiwayatHargaLot[];
  /**
   * true bila daftar lot di atas DIPOTONG — masih ada pembelian lain yang tak
   * ikut terkirim.
   *
   * Kelima angka di atas (`harga_terendah`, `harga_tertinggi`, `harga_median`,
   * `harga_rata`, `jumlah_pembelian`) TIDAK terpengaruh: semuanya dihitung dari
   * SELURUH lot lewat kueri terpisah yang tak dibatasi, bukan dari daftar ini.
   *
   * Itu bagian pentingnya. Median di kartu ini jadi HARGA ACUAN RAB belanja,
   * dan harga acuan itu dasar HPP setiap menu yang memakai bahannya —
   * menghitungnya dari 300 lot terbaru saja akan menggeser HPP seluruh menu
   * tanpa satu pun galat muncul.
   */
  lots_terpotong: boolean;
}

/** Jenis baris Laporan Void & Refund. */
export type JenisVoidRefund = "void" | "refund" | "batal_pesanan";

/** Satu kejadian pengembalian uang di Laporan Void & Refund (2026-12-03). */
export interface VoidRefundRow {
  sale_id: string;
  /** nomor struk; untuk `batal_pesanan` = label bill (meja / TA-n / tamu) */
  nomor: string;
  cabang: string | null;
  /**
   * `void` = pembatalan transaksi; `refund` = pengembalian sajian;
   * `batal_pesanan` = open bill / sajian dibatalkan SEBELUM dibayar
   * (tak ada uang berpindah — `nominal` = nilai pesanan yang batal ditagih).
   */
  jenis: JenisVoidRefund;
  /** ISO */
  waktu: string;
  /** kasir yang membuat transaksinya */
  kasir: string | null;
  /** yang melakukan void/refund */
  oleh: string | null;
  /** owner/admin yang PIN-nya menyetujui (kasir); null = dilakukan owner/admin sendiri */
  disetujui_oleh: string | null;
  alasan: string | null;
  /** lewat apa uangnya dikembalikan; null untuk `batal_pesanan` (belum dibayar) */
  metode_kembali: MetodeBayar | null;
  alokasi_kembali?: BagianBayar[];
  /** Rp yang dikembalikan pada kejadian ini */
  nominal: number;
  /** "Bakso ×2, Es Teh ×1" */
  item: string;
}

/** `GET /laporan/void-refund` (maks 2000 kejadian, terbaru dulu). */
export interface LaporanVoidRefund {
  dari: string;
  sampai: string;
  rows: VoidRefundRow[];
  /** true = lebih dari 2000 kejadian; yang tampil hanya 2000 terbaru */
  rows_terpotong: boolean;
  jumlah_void: number;
  total_void: number;
  jumlah_refund: number;
  total_refund: number;
  /** pembatalan sebelum bayar (2026-12-03) */
  jumlah_batal_pesanan: number;
  total_batal_pesanan: number;
}

/** Satu transaksi berdiskon di Laporan Diskon (2026-12-03). */
export interface DiskonRow {
  sale_id: string;
  nomor: string;
  cabang: string | null;
  /** ISO */
  waktu: string;
  kasir: string | null;
  /** subtotal sebelum diskon (asal, sebelum refund) */
  subtotal: number;
  /** diskon yang diberikan (asal, sebelum refund) */
  diskon: number;
  /** diskon ÷ subtotal × 100, 1 desimal — dihitung server */
  persen: number;
  /** "Member — catatan"; null = tanpa alasan (transaksi offline aplikasi lama) */
  alasan: string | null;
  /** owner/admin pemberi PIN (diskon di atas batas); null = dalam batas */
  disetujui_oleh: string | null;
  /** transaksinya kemudian dibatalkan (void) */
  dibatalkan: boolean;
}

/** `GET /laporan/diskon` — ringkasan atas SELURUH periode, baris maks 2000. */
export interface LaporanDiskon {
  dari: string;
  sampai: string;
  /** batas diskon kasir tanpa PIN (persen) */
  batas_persen: number;
  rows: DiskonRow[];
  rows_terpotong: boolean;
  jumlah: number;
  total_diskon: number;
  jumlah_dengan_pin: number;
  jumlah_tanpa_alasan: number;
  /** promo otomatis per promo, atas seluruh periode, tanpa nota dibatalkan */
  per_promo: DiskonPerPromo[];
  /** penukaran poin member (Rp), atas seluruh periode, tanpa nota dibatalkan */
  poin_ditukar: { jumlah: number; total: number };
}

export interface DiskonPerPromo {
  promo_id: string;
  nama: string;
  /** jumlah nota yang memakai promo ini */
  jumlah: number;
  /** total potongan promo ini (Rp) */
  total: number;
}

export interface TutupTokoMetode {
  /** pembayaran NOTA: `diterima - dikembalikan`; jumlah semua metode = `penerimaan_bersih` */
  bersih: number;
  metode: MetodeTunggal;
  diterima: number;
  dikembalikan: number;
  /**
   * Uang lewat metode ini yang BUKAN pembayaran nota dan TIDAK lewat laci:
   * DP reservasi (diterima - dikembalikan) dan pelunasan piutang. Yang tunai
   * lewat laci sudah ada di `kas_masuk`/`kas_keluar`, jadi tak diulang di sini.
   */
  dp_reservasi: number;
  pelunasan_piutang: number;
  /** `bersih + dp_reservasi + pelunasan_piutang`: QRIS/transfer yang dicocokkan dengan rekening */
  total: number;
}

export interface TutupTokoSumber {
  id: string;
  waktu: string;
  cabang: string;
  /** `dp_masuk`/`dp_keluar`/`pelunasan` = yang tidak lewat laci; metodenya ditulis di `keterangan` */
  jenis: "penjualan" | "refund" | "void" | "kas_masuk" | "kas_keluar" | "dp_masuk" | "dp_keluar" | "pelunasan";
  keterangan: string;
  nominal: number;
}

export interface TutupTokoShift {
  id: string;
  cabang: string;
  dibuka_pada: string;
  ditutup_pada: string | null;
  uang_fisik: number | null;
  kas_terkini: number;
  kas_saat_tutup: number | null;
  selisih_saat_tutup: number | null;
  penyesuaian: number | null;
  ada_susulan: boolean;
}

export interface LaporanTutupToko {
  penerimaan_bersih: number;
  tanggal: string;
  diperbarui_pada: string;
  jumlah_nota: number;
  penjualan: number;
  diskon: number;
  refund: number;
  void: number;
  kas_masuk: number;
  kas_keluar: number;
  per_metode: TutupTokoMetode[];
  shift: TutupTokoShift[];
  sumber: TutupTokoSumber[];
  sumber_terpotong: boolean;
}

export type KanalJual = "toko" | "gofood" | "grabfood" | "shopeefood";
export type KanalOjol = Exclude<KanalJual, "toko">;

/**
 * Siapa yang boleh menikmati promo. "level" = member pada level `level_id`
 * ATAU yang lebih tinggi (diurutkan dari `min_belanja`).
 */
export type SasaranPromo = "semua" | "member" | "level";

/** Level member; ambangnya total belanja bersih 12 bulan terakhir. */
export interface LevelMember {
  id: string;
  nama: string;
  min_belanja: number;
}

export interface PromoKasir {
  id: string;
  nama: string;
  aktif: boolean;
  jenis: "happy_hour" | "beli_gratis" | "voucher";
  /** Tidak ada = "semua" (promo lama sebelum level member). */
  sasaran?: SasaranPromo;
  level_id?: string | null;
  /** Hanya untuk member di bulan lahirnya, satu nota per tahun. */
  ulang_tahun?: boolean;
  menu_id: string | null;
  branch_id: string | null;
  persen: number;
  mulai: string;
  selesai: string;
  beli: number;
  gratis: number;
  kode: string;
  kuota: number;
  /**
   * Hari berlaku, ISO: 1 = Senin … 7 = Minggu. Null/kosong = setiap hari.
   * Happy hour lintas tengah malam (22:00–02:00) memakai hari MULAINYA:
   * "Jumat" mencakup Sabtu 01:00.
   */
  hari?: number[] | null;
  /** Rentang tanggal berlaku (YYYY-MM-DD, inklusif, zona perusahaan). Null = tanpa batas. */
  tanggal_mulai?: string | null;
  tanggal_selesai?: string | null;
  /** Kanal penjualan tempat promo berlaku. Null/kosong = semua kanal. */
  kanal?: KanalJual[] | null;
}

export interface AturanKasir {
  /** Null atau tidak dikirim berarti semua cabang. Daftar kosong menonaktifkan aturan. */
  cabang_aktif?: string[] | null;
  harga: Partial<Record<KanalOjol, Record<string, number>>>;
  komisi: Partial<Record<KanalOjol, number>>;
  service_persen: number;
  service_kena_pb1: boolean;
  rupiah_per_poin: number;
  nilai_poin: number;
  promo: PromoKasir[];
  /** Tidak ada = belum memakai level member. */
  level_member?: LevelMember[];
}

/** Status member untuk promo, dihitung server pada saat ini. */
export interface StatusMemberDto {
  terdaftar: boolean;
  member_id: string | null;
  level_id: string | null;
  level_nama: string | null;
  level_dikunci: boolean;
  belanja_12_bulan: number;
  ulang_tahun: boolean;
}

export interface VersiAturanKasir {
  versi: string | null;
  aturan: AturanKasir;
}

export interface PosBaris {
  dasar_service: number;
  diskon: number;
  promo: number;
  tebus: number;
  service: number;
  pb1: number;
}

export interface PosNota {
  kanal: KanalJual;
  versi: string | null;
  komisi_persen: number;
  dasar_komisi: number;
  dasar_service: number;
  komisi: number;
  service_persen: number;
  service_kena_pb1: boolean;
  service: number;
  promo_id: string | null;
  promo_nama: string | null;
  tebus: number;
  promo: number;
  poin_diperoleh: number;
  poin_ditukar: number;
  rupiah_per_poin: number;
  nilai_poin: number;
}

export interface RiwayatPoin {
  keterangan?: string;
  nomor: string;
  waktu: string;
  perubahan: number;
  jenis: "penjualan" | "refund";
}
export interface SaldoPoinMember {
  saldo: number;
  riwayat: RiwayatPoin[];
  riwayat_terpotong: boolean;
}

/** Piutang member (bayar nanti). Saldo positif = member masih berutang. */
export interface PiutangMemberRow {
  id: string;
  nama: string;
  wa: string;
  saldo: number;
  batas: number;
  /** Waktu mutasi piutang terakhir; null bila belum pernah berutang. */
  terakhir: string | null;
}
export interface DaftarPiutangDto {
  items: PiutangMemberRow[];
  /** Jumlah seluruh utang member (saldo plus saja; tak ikut terpotong). */
  total_piutang: number;
  /** Jumlah deposit member (saldo minus) — dipakai nota piutang berikutnya. */
  total_deposit: number;
  /** true bila daftar dipotong di 300 member teratas. */
  rows_terpotong: boolean;
}
/** Jenis baris buku piutang: utang lahir (penjualan), dikoreksi (refund/batal), dibayar (pelunasan). */
export type JenisMutasiPiutang = "penjualan" | "refund" | "pelunasan";
export interface RiwayatPiutang {
  id: string;
  waktu: string;
  nomor: string;
  jenis: JenisMutasiPiutang;
  perubahan: number;
  metode: MetodeBayar | null;
  catatan: string | null;
  oleh: string | null;
  /** owner/admin yang PIN-nya mengizinkan pelunasan non-tunai oleh kasir */
  disetujui_oleh: string | null;
  cabang: string | null;
}
export interface PiutangMemberDetail {
  member: { id: string; nama: string; wa: string };
  saldo: number;
  batas: number;
  /** batas − saldo (deposit ikut menambah), tak kurang dari 0 (dihitung server). */
  sisa_batas: number;
  /** saldo minus = deposit member; 0 bila berutang/nol. */
  deposit: number;
  riwayat: RiwayatPiutang[];
  riwayat_terpotong: boolean;
}
export interface PelunasanPiutangHasil {
  id: string;
  nomor: string;
  nominal: number;
  metode: "tunai" | "qris" | "transfer";
  saldo_sebelum: number;
  saldo_sesudah: number;
  /** true bila pelunasan tunai dicatat sebagai kas masuk shift yang buka. */
  masuk_kas_shift: boolean;
}

/** Menu publik QR hanya memuat pilihan yang boleh dilihat pelanggan. */
export interface KatalogMejaQrDto {
  meja: string;
  cabang: string;
  usaha: string;
  buka: boolean;
  bayar_dulu?: boolean;
  qris_sandbox?: boolean;
  qris_statis?: boolean;
  menu: import("./pesan-meja").MenuMejaQr[];
}
export interface StatusMejaQrDto {
  bayar_dulu?: boolean;
  id: string;
  status: "menunggu" | "diterima" | "ditolak" | "berakhir";
  pembayaran?: {
    status: "baru" | "pending" | "verifikasi" | "lunas" | "gagal" | "kedaluwarsa";
    statis?: boolean;
    nominal: number;
    qr_url: string | null;
    berakhir: string;
  };
}
export interface TagihanKasirMejaDto {
  total: number;
}
export interface TokenMejaQrDto {
  token: string;
}

export interface PengaturanQrisDto {
  aktif: boolean;
  merchant_id: string | null;
}

export interface RiwayatPerubahanQrStatisDto {
  id: string;
  merchant: string;
  owner: string;
  status: string;
  aksi: string;
  sidik: string;
  waktu: string;
}
export interface SetelanQrStatisDto {
  merchant: string | null;
  riwayat: RiwayatPerubahanQrStatisDto[];
}
export interface UsulanQrStatisDto {
  id: string;
  merchant: string;
  sidik: string;
}
export interface GambarQrStatisDto {
  merchant: string;
  payload: string | null;
  catatan: string | null;
}
export interface PemeriksaanQrStatisDto {
  merchant: string;
  nominal: number;
  png: string;
  tiket: string;
}

// ── ULASAN PELANGGAN (2026-12) ─────────────────────────────────────────────

/** `GET/PUT /ulasan` (publik, header `X-Ulasan`) — nota yang diulas. */
export interface UlasanPublikDto {
  usaha: string;
  cabang: string;
  nomor: string;
  /** ISO — waktu nota */
  waktu: string;
  items: { nama: string; qty: number }[];
  ulasan: { rating: number; komentar: string | null } | null;
  /** false = masa ubah sudah lewat; ulasan terkunci */
  bisa_ubah: boolean;
  /** ISO — batas terakhir menulis/mengubah ulasan */
  batas: string;
}

/** Satu ulasan di laporan staf. */
export interface UlasanItemDto {
  id: string;
  sale_id: string;
  nomor: string;
  tanggal: string;
  cabang: string;
  kasir: string | null;
  rating: number;
  komentar: string | null;
  /** ISO — kapan ulasan terakhir ditulis */
  diubah_at: string;
  /** ISO; null = belum ditindaklanjuti */
  ditindaklanjuti_at: string | null;
  ditindaklanjuti_oleh: string | null;
  catatan_tindak_lanjut: string | null;
}

export interface UlasanKelompok {
  /** tanggal (per_hari), branch_id (per_cabang), atau user_id (per_kasir) */
  kunci: string;
  nama: string;
  jumlah: number;
  rata: number;
}

/** `GET /laporan/ulasan` */
export interface LaporanUlasanDto {
  dari: string;
  sampai: string;
  ringkas: {
    jumlah: number;
    /** null = belum ada ulasan di periode ini */
    rata: number | null;
    /** jumlah ulasan per bintang; indeks 0 = bintang 1 */
    per_bintang: number[];
  };
  per_hari: UlasanKelompok[];
  per_cabang: UlasanKelompok[];
  per_kasir: UlasanKelompok[];
  /** buruk yang belum ditindaklanjuti dulu, lalu terbaru */
  items: UlasanItemDto[];
  /** true = daftar `items` dipotong di `BATAS_DAFTAR_ULASAN` */
  terpotong: boolean;
  /** ulasan 1–2 bintang yang belum ditindaklanjuti — SELURUH waktu, semua cabang */
  buruk_terbuka: number;
}

/** `GET /laporan/ulasan/ringkas` — lencana menu Laporan. */
export interface UlasanRingkasDto {
  buruk_terbuka: number;
}

// ── Reservasi meja (poin 8) ─────────────────────────────────────────────────

export type StatusReservasi = "menunggu" | "dikonfirmasi" | "datang" | "batal" | "tidak_datang";
export type SumberReservasi = "staf" | "online";
export type JenisMutasiDp = "terima" | "pakai" | "refund" | "kembali" | "hangus";
export type KeputusanDp = "kembalikan" | "hangus";

export interface ReservasiRow {
  id: string;
  nomor: string;
  branch_id: string;
  meja_id: string | null;
  meja_nama: string | null;
  nama: string;
  wa: string;
  jumlah_orang: number;
  /** ISO */
  waktu: string;
  catatan: string | null;
  status: StatusReservasi;
  sumber: SumberReservasi;
  /** sisa DP yang belum dipakai/dikembalikan/hangus */
  saldo_dp: number;
}

export interface DaftarReservasiDto {
  items: ReservasiRow[];
  rows_terpotong: boolean;
  /** reservasi online yang belum dikonfirmasi (semua tanggal) */
  menunggu: number;
  /**
   * Reservasi batal / tidak datang / sudah datang yang masih menyisakan DP —
   * menunggu owner/admin memutuskan dikembalikan atau hangus.
   */
  perlu_keputusan: number;
}

export interface RiwayatDpReservasi {
  jenis: JenisMutasiDp;
  nomor: string;
  perubahan: number;
  metode: MetodeTunggal | null;
  waktu: string;
  oleh: string | null;
}

export interface ReservasiDetail extends ReservasiRow {
  riwayat_dp: RiwayatDpReservasi[];
}

export interface HasilDpReservasi {
  id: string;
  saldo_dp: number;
  masuk_kas_shift: boolean;
}

/** Halaman publik /pesan-tempat — identitas cabang yang dipesan. */
export interface InfoReservasiPublik {
  usaha: string;
  cabang: string;
  alamat: string | null;
  jam_buka: string | null;
  jam_tutup: string | null;
  /** Zona waktu usaha (IANA) — jam yang dipilih pelanggan dibaca di zona ini. */
  zona: string;
}

/** Balasan `POST /reservasi-publik` — permintaan tercatat, menunggu staf. */
export interface HasilReservasiPublik {
  nomor: string;
  status: "menunggu";
}

export interface TautanReservasiCabang {
  branch_id: string;
  nama: string;
  token: string | null;
}

// ── EMAIL STOK HARIAN & UNDUH LAPORAN (2026-12) ─────────────────────────────

/** Satu bahan di email stok harian. */
export interface BahanStokEmail {
  nama: string;
  saldo: number;
  satuan: string;
  /** ambang yang dipakai layar Stok; 0 = rasio bawaan */
  stok_minimum: number;
  status: "habis" | "menipis";
}

export interface CabangStokEmail {
  branch_id: string;
  nama: string;
  habis: number;
  menipis: number;
  /** habis dulu, lalu menipis; dipotong di `BATAS_BAHAN_EMAIL_STOK` */
  bahan: BahanStokEmail[];
  terpotong: boolean;
}

/** `GET /company/email-stok` — setelan + pratinjau isi email pagi ini. */
export interface EmailStokDto {
  aktif: boolean;
  /** jam kirim (zona waktu usaha) */
  jam: number;
  /** alamat owner & admin aktif yang akan menerima */
  penerima: string[];
  /** cabang yang punya bahan menipis/habis SEKARANG; kosong = email tak dikirim */
  cabang: CabangStokEmail[];
  /** ISO — kapan email stok terakhir diproses; null = belum pernah */
  terakhir_kirim: string | null;
}

/** Satu nota di `GET /laporan/nota` (unduh CSV per nota). */
export interface NotaLaporanRow {
  id: string;
  tanggal: string;
  /** ISO */
  waktu: string;
  nomor: string;
  cabang: string;
  kasir: string | null;
  pelanggan: string | null;
  kanal: KanalJual;
  metode: MetodeBayar;
  subtotal: number;
  diskon: number;
  service: number;
  pb1: number;
  total: number;
  /** uang yang sudah dikembalikan (kumulatif) */
  refund: number;
  dibatalkan: boolean;
}

/** `GET /laporan/nota` */
export interface LaporanNotaDto {
  dari: string;
  sampai: string;
  rows: NotaLaporanRow[];
  /** true = dipotong di `BATAS_NOTA_LAPORAN`; persempit periode */
  terpotong: boolean;
}

/** Sambungan Terakasir → TeraKuntansi (layar setelan pemilik). */
export interface SambunganTeraDto {
  /** pengelola server sudah menyetel alamat TeraKuntansi dan kunci induk */
  tersedia: boolean;
  tersambung: boolean;
  /** awalan kunci (bukan rahasia) untuk mengenali kunci mana yang terpasang */
  petunjuk: string | null;
  nama_tera: string | null;
  disambung_pada: string | null;
  terakhir_sukses: string | null;
  galat: string | null;
  antrean: { menunggu: number; dibukukan: number; ditahan: number; ditolak: number };
  /** hanya pada balasan sambung: pemetaan akun di TeraKuntansi sudah lengkap */
  siap?: boolean;
  belum_dipetakan?: string[];
}
/** Balasan memutus sambungan: berapa kejadian belum terkirim yang ikut dibuang. */
export interface PutusTeraDto {
  ok: true;
  kejadian_dibuang: number;
}
export interface KejadianTeraDto {
  id: string;
  jenis: "jual" | "refund" | "batal" | "hapus" | "pulih";
  status: "menunggu" | "terkirim" | "ditahan" | "ditolak";
  nomor: string;
  total: number;
  keterangan: string | null;
  jurnal: string | null;
  percobaan: number;
  dibuat: string;
  terkirim: string | null;
}

/** Data hukum penjual yang tercetak di tiap faktur ZATCA sebuah cabang. */
/** Status unit penerbit ZATCA satu cabang (CHECK `zatca_unit_status`). */
export type StatusUnitZatca = "draf" | "aktif";
/** Lingkungan Fatoora server ini (CHECK `zatca_unit_lingkungan`). */
export type LingkunganZatca = "sandbox" | "simulation" | "production";
/** Status pelaporan dokumen ke ZATCA. */
export type StatusDokumenZatca = "menunggu" | "dilaporkan" | "ditolak";
/** Jenis dokumen yang diterbitkan kasir. */
export type JenisDokumenZatca = "faktur" | "nota_kredit";

export interface PenjualZatcaDto {
  nama: string;
  nomorVat: string;
  crn: string;
  bidangUsaha: string;
  jalan: string;
  noBangunan: string;
  distrik: string;
  kota: string;
  kodePos: string;
  noTambahan?: string;
}
/** Unit penerbit faktur ZATCA satu cabang (layar setelan pemilik). */
export interface UnitZatcaDto {
  branch_id: string;
  cabang: string;
  /** null = cabang ini belum punya unit */
  status: StatusUnitZatca | null;
  penjual: PenjualZatcaDto | null;
  /** jumlah dokumen yang sudah diterbitkan unit ini */
  icv: number;
  sertifikat_sampai: string | null;
  galat: string | null;
  dokumen: { menunggu: number; dilaporkan: number; ditolak: number };
}
export interface StatusZatcaDto {
  /** pengelola server sudah menyetel alamat Fatoora dan kunci induk */
  tersedia: boolean;
  lingkungan: LingkunganZatca;
  /** hanya perusahaan Arab Saudi yang bisa menerbitkan faktur ZATCA */
  berlaku: boolean;
  unit: UnitZatcaDto[];
}
export interface DokumenZatcaDto {
  id: string;
  branch_id: string;
  jenis: JenisDokumenZatca;
  nomor: string;
  icv: number;
  total: number;
  vat: number;
  status: StatusDokumenZatca;
  keterangan: string | null;
  catatan: { kode: string; pesan: string }[];
  percobaan: number;
  terbit: string;
  dilaporkan: string | null;
}
/** Dokumen fiskal sebuah nota, untuk struk: isi QR + nomor. */
export interface FiskalNotaDto {
  qr: string;
  nomor: string;
  jenis: "faktur" | "nota_kredit";
  /** nomor VAT penjual — tercetak di kepala faktur */
  nomor_vat: string;
}

/**
 * Satu baris yang diminta dilukis — gaya mengikuti keadaan builder saat itu.
 * Dipakai pelukis di klien (escpos.ts) dan, untuk perusahaan Arab Saudi,
 * dikirim di kawat sebagai `BonTagihanResult.arab.lukis`.
 */
export interface PermintaanLukis {
  /** Teks utama. Dibungkus pelukis bila melebihi lebar kertas. */
  kiri: string;
  /** Kolom kanan (nominal) — rata kanan pada baris terakhir; "" bila tak ada. */
  kanan: string;
  /** Perataan `kiri` saat `kanan` kosong. */
  rata: "left" | "center" | "right";
  tebal: boolean;
  ukuran: "normal" | "tall" | "double";
  /** Lebar gambar yang HARUS dipulangkan, dalam titik. */
  lebarTitik: number;
}

/** Bon dua bahasa yang dipotong di tiap baris berhuruf Arab (perusahaan SA). */
export interface BonArab {
  /** byte ESC/POS base64; panjangnya selalu `lukis.length + 1` */
  potongan: string[];
  /** baris yang dilukis klien, disisipkan di antara `potongan[i]` dan `potongan[i+1]` */
  lukis: PermintaanLukis[];
}

/** Balasan `GET /open-bill/:id/bon`. */
export interface BonTagihanResult {
  /** byte ESC/POS base64 — selalu ada; untuk SA berbahasa Inggris saja */
  data: string;
  /** pratinjau: byte yang sama, perintah kontrolnya dibuang */
  teks: string;
  chars_per_line: number;
  /** `null` selain Arab Saudi */
  arab: BonArab | null;
}
