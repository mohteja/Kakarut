# 📱 Terakasir — Kontrak API (untuk Tim Mobile Flutter)

Halo tim mobile. Dokumen ini adalah **acuan lengkap API server Terakasir** untuk
membangun aplikasi Flutter (native) yang bicara **langsung ke API**.

> **Sumber kebenaran:** semua endpoint di bawah dibaca langsung dari kode
> `apps/server/src` (Hono + TypeScript + Drizzle). Entry server:
> `apps/server/src/index.ts`; perakitan router: `apps/server/src/app.ts`; auth:
> `apps/server/src/middleware/auth.ts`. Definisi tipe DTO ada di
> `packages/shared/src/types.ts` (disalin utuh di **Lampiran** dokumen ini).

Aplikasi Flutter dikembangkan di repo terpisah **`kakarut-mobile`**. Dokumen ini
tidak menuntut akses ke repo server — cukup jadikan rujukan kontrak.

> **Sudah pernah menerima dokumen ini sebelumnya?** Jangan bandingkan ulang
> seluruh isinya. Baca **[`docs/mobile/CHANGELOG-API.md`](mobile/CHANGELOG-API.md)**
> — di sana perubahan per rilis diringkas dan ditandai mana yang **wajib**
> disesuaikan di aplikasi mobile, mana yang sekadar informasi.

---

## 1. Konvensi

### Base URL
Semua endpoint dipasang di bawah prefix **`/api`** (`app.route("/api", api)`).
Semua path di bawah ditulis lengkap dengan prefix `/api/...`. Untuk klien mobile,
set base URL ke `https://<host-produksi>` lalu tambahkan path (mis.
`POST https://<host>/api/auth/login`).

### Autentikasi
- Header: **`Authorization: Bearer <JWT>`**.
- Token diterbitkan oleh `POST /api/auth/login`, ditandatangani dengan
  `JWT_SECRET`, masa berlaku `JWT_EXPIRES_IN`.
- Middleware `requireAuth` menolak token yang **tidak ada / tidak valid /
  kedaluwarsa** dengan **401**.
- Payload JWT (tipe `AuthUser`) berisi: `sub` (id user), `email`, `nama`,
  `is_super_admin`, `company_id`, `role`, `branch_id`. Selain itu ada klaim
  internal **`tv`** (token_version) yang **tidak** perlu dibaca klien.
- **Invalidasi token saat password berubah (`tv` / token_version):** setiap
  ganti/reset password (via profil sendiri, reset oleh admin, atau alur
  `POST /api/auth/reset-password`) menaikkan versi token user, sehingga **SEMUA
  token yang diterbitkan sebelumnya langsung menjadi `401`** di endpoint mana
  pun. Klien mobile WAJIB menangani `401` di request apa pun sebagai "sesi tak
  berlaku" → hapus token tersimpan → arahkan ke login. Endpoint yang mengganti
  password sendiri **menerbitkan token baru** di responsnya — simpan token baru
  itu menggantikan yang lama agar sesi tetap hidup tanpa login ulang.
- **Umur & pencabutan sesi (diukur §287 `verify-api.sh`, 2026-09-02):** token
  berumur `JWT_EXPIRES_IN` (bawaan **12 jam**, tanpa refresh token); yang
  kedaluwarsa dijawab **401** `"Sesi kedaluwarsa — silakan masuk kembali"`,
  sedangkan token yang **bukan terbitan server ini** (tanda tangan asing,
  `jwt malformed`, algoritma di luar HS256) dijawab **401** `"Token tidak
  valid"` — dua kalimat, sebab dua peristiwa yang berbeda: yang pertama rutin
  dan dialami setiap orang tiap 12 jam, yang kedua tak pernah wajar. Sampai
  2026-09-03 keduanya berbunyi sama (`"Token tidak valid atau kedaluwarsa"`)
  sehingga percobaan pemalsuan tak dapat dibedakan dari sesi yang habis di
  panel galat. Klien tak perlu menyesuaikan diri: keduanya tetap 401 dan
  ditangani jalur "sesi berakhir" yang sama. Karyawan
  yang **dinonaktifkan/diarsipkan** admin kehilangan sesinya **seketika** pada
  permintaan berikutnya (401 `"Sesi tidak berlaku lagi — silakan masuk kembali"`
  atau `"Akses ke perusahaan ini sudah tidak berlaku"`), tanpa menunggu token
  kedaluwarsa; diaktifkan kembali → token yang sama **hidup lagi** tanpa login
  ulang. Klien: perlakukan SEMUA 401 di luar `/auth/login` sama — hapus sesi,
  ke layar login, dan **katakan sebabnya** kepada pengguna (web memakai
  `/login?sesi=berakhir`); jangan diam-diam.
- **Password yang diminta ulang di dalam sesi** (ganti password, PIN refund,
  hapus akun, ubah faktur, QRIS statis) **dan ternyata salah dijawab 403**,
  bukan 401: sesinya masih hidup, jadi tampilkan `error`-nya di layar itu juga.
- **Tidak ada cookie / CSRF** — auth murni via Bearer token. Simpan token di
  secure storage aplikasi.

### Peran (`UserRole`)
Delapan peran: **`owner`**, **`admin`**, **`cashier`**, **`tim`**, **`kitchen`**,
**`bar`**, **`hrd`**, **`finance`**. Plus flag platform **`is_super_admin`** (terpisah dari peran).
- **`hrd`** (sejak 2026-11-08) = personalia, **lintas cabang** (tanpa
  `branch_id`, seperti admin). HANYA modul personalia: `/karyawan`, `/absensi`,
  `/pengajuan`, `/kebersihan`, `/profil`, `/upload` (dan `/gaji`, menyusul),
  plus **baca** `GET /company` & `GET /cabang`. Jalur lain apa pun → **403**
  `{ error, sebab: "hrd_tidak_berwenang" }` (daftar izin `penjagaHrd`,
  `lib/penjaga-hrd.ts`). Di dalam modulnya HRD setara owner/admin untuk: kelola
  karyawan (kecuali menyentuh owner atau memberi peran owner → 403), `GET
  /absensi/rekap`, ACC/tolak & hapus pengajuan, rekap/ringkas/catatan/area
  kebersihan.
- **`finance`** (sejak 2026-12-02, mode Pro) = keuangan, **lintas cabang**
  (tanpa `branch_id`). Daftar izin `penjagaFinance` (`lib/penjaga-finance.ts`):
  penuh ke `/pembelian` (belanja saja, bukan `/produksi`), `/bahan`,
  `/laporan`, `/profil`, `/upload`; `/perlengkapan/beli…` boleh ditulis;
  `POST /supplier` (tambah cepat); **baca** `/stok`, `/penjualan`,
  `/penerimaan`, `/company`, `/cabang`, `/menu`, `/penyimpanan`,
  `/kategori-bahan`, `/satuan`, `/supplier`, `/perlengkapan`, dan
  `GET /shift/selisih/ringkas`. Jalur lain → **403** `{ error, sebab:
  "finance_tidak_berwenang" }`. Finance **melihat angka biaya**
  (`bolehLihatBiaya`) dan ikut di gerbang tulis bahan baku (tambah/ubah/harga/
  supplier/arsip) serta beli perlengkapan.
Semantik dari middleware:
- `requireRole(...peran)` → **403** jika `auth.role` di luar himpunan yang
  diizinkan.
- `requireCompany` → **403** jika akun tak punya `company_id` (tak terhubung ke
  perusahaan).
- `requireSuperAdmin` → **403** kecuali `is_super_admin`.
- `terikatCabang(role)` → true untuk **`cashier`**, **`tim`**, **`kitchen`**,
  dan **`bar`** (peran terkunci cabang). `owner`/`admin`/`hrd` bebas lintas cabang.
- **`kitchen`** (BARU) = dapur cabang: semua akses `tim` di cabang store
  **plus** modul `/produksi` untuk produksi LOKAL cabangnya — hanya bahan yang
  di Resep ditandai `produksi_di: "cabang"`; hasil selesai langsung masuk stok
  cabangnya (auto-konfirmasi lokal). Bila bahan punya daftar
  `produksi_branch_ids` (cabang produsen), kitchen di luar daftar juga ditolak
  400 — daftar kosong = semua cabang store. Kitchen TIDAK mendapat
  `/pembelian`, tidak bisa mengirim hasil ke cabang lain, dan penempatannya
  WAJIB cabang bertipe `store` (400 bila di CK/kantor).
- **`bar`** (BARU) = kembaran `kitchen` untuk divisi minuman: hak akses dan
  batasan PERSIS sama (produksi lokal cabang store, tanpa `/pembelian`,
  penempatan wajib store). Pembedanya **divisi resep**: bahan produksi
  ber-`produksi_di:"cabang"` kini punya `divisi_produksi: "kitchen"|"bar"`
  (default `"kitchen"`) — role `kitchen` hanya boleh memproduksi resep divisi
  kitchen dan role `bar` hanya divisi bar (**400** bila silang divisi;
  owner/admin bebas keduanya). Planner rencana-dari-menu menerbitkan faktur
  produksi cabang TERPISAH per divisi bila kebutuhan mencakup keduanya.

### Aturan `branch_id` (`resolveBranchId`)
- Untuk peran terkunci (`cashier`/`tim`), cabang **selalu dipaksa ke
  `branch_id`-nya sendiri** — parameter query `?branch_id=` **diabaikan**.
- Untuk `owner`/`admin`, cabang aktif dipilih via **`?branch_id=<uuid>`**
  (divalidasi milik perusahaan; **404** bila bukan), default ke cabang aktif
  pertama perusahaan.
- Beberapa endpoint daftar (`/penjualan`, `/pembelian`, `/produksi`,
  `/penerimaan`, `/laporan/*`) juga menerima **`?branch_id=all`** untuk
  owner/admin agar mencakup semua cabang.

### Bentuk error JSON
Handler global (`app.onError`):
- `HTTPException` → `{ "error": "<pesan>" }` pada status exception.
- Error lain → `{ "error": "Terjadi kesalahan pada server" }` pada **500**.
- `/api/*` yang tak cocok → **404** `{ "error": "Tidak ditemukan" }`.
- **Catatan:** kegagalan validasi body oleh `zValidator` mengembalikan bentuk
  error default Hono/zod (400), **bukan** wrapper di atas.

### Header respons
Setiap respons API membawa **`X-Kakarut-Build: <buildId>`** (sinyal versi
frontend). Aman diabaikan oleh klien mobile.

**`X-Kakarut-Terpotong: <batas>` — daftar yang DIPOTONG mengatakannya.**
Sejumlah rute membatasi panjang daftarnya supaya satu layar tak menarik ribuan
baris. Bila pemotongan itu benar-benar terjadi, responsnya membawa header ini
berisi **jumlah baris yang dikirim**; bila daftarnya memang lebih pendek dari
batasnya, headernya **tidak ada sama sekali** (bukan `0`). Klien yang membacanya
bisa berkata "menampilkan N terbaru, masih ada yang lebih lama"; klien yang
tidak, tak berubah sama sekali — **bentuk badan responsnya tetap larik
telanjang**, dan itu disengaja supaya build lama yang membacanya `as List` tak
rusak.

Rute yang memakai header ini: `GET /api/shift`, `/api/shift/selisih`,
`/api/stok/exp`, `/api/stok/opname`, `/api/stok/opname/riwayat`,
`/api/stok/penyesuaian`, `/api/perlengkapan/opname/riwayat`,
`/api/perlengkapan/beli`, `/api/perlengkapan/kiriman`, `/api/sampah`,
`/api/menu/:id/riwayat-harga`.

Balasan berbentuk **objek** memakai kunci badan, bukan header — mis.
`transaksi_terpotong` (detail shift), `lots_terpotong` (riwayat harga lot),
`rows_terpotong` (kartu supplier), `riwayat_terpotong` (laporan lama pesanan).

### Pembatasan laju (rate limiting) — **429**
Endpoint sensitif dibatasi per (IP + email/identitas) untuk mencegah brute-force /
abuse: **login, register, forgot/reset password, verifikasi email, kirim-ulang
verifikasi, masuk tamu, dan sinkron antrean (`/sync`)**. Saat kuota jendela habis
server membalas **`429`** `{ "error": "Terlalu banyak permintaan — coba lagi
nanti." }` disertai header **`Retry-After: <detik>`**. Klien mobile sebaiknya:
menampilkan pesan ramah ("coba lagi dalam N detik"), menonaktifkan tombol submit
selama `Retry-After`, dan **tidak** melakukan retry otomatis agresif. Batas
dihitung terpusat (di DB) sehingga konsisten di semua instance server dan
bertahan lintas restart — nilai `Retry-After` akurat & bisa dipercaya.

### Urutan middleware (dari `app.ts`)
1. `logger()` (global)
2. Penyuntik header `X-Kakarut-Build` (global, di `/api/*`)
3. `GET /api/health` — tanpa auth
4. `/api/auth/*` — tanpa group auth (rute tertentu menambah `requireAuth`)
5. `/api/admin/*` — `requireAuth` + `requireSuperAdmin`
6. **Grup tenant** (selain di atas) — `requireAuth` + `requireCompany`, lalu
   gerbang peran per-prefix (di bawah), lalu rute modul.

Gerbang per-prefix di grup tenant (terverifikasi: gerbang `/prefix/*` Hono juga
jalan untuk root koleksi `/prefix`, jadi mencakup **semua** endpoint di modul):
- `/produksi/*` → **owner/admin, `tim` ber-cabang CK, ATAU `kitchen`/`bar`**
  (kitchen/bar: produksi lokal di cabang store-nya, resep divisinya saja)
- `/pembelian/*` → **owner/admin, ATAU `tim` yang cabangnya
  `central_kitchen`** (`izinkanManajemenAtauKaryawanCk`; selain itu 403)
- `/laporan/*`, `/rekomendasi/*`, `/sampah/*`, `/customer/*` →
  `requireRole("owner","admin")`
- `/karyawan/*` → `requireRole("owner","admin","hrd")`
- `/open-bill/*` → `requireRole("cashier")`
- `/shift/*` → `requireRole("owner","admin","cashier")` (BACA dibuka untuk
  owner/admin; **buka/tutup** digerbang `requireRole("cashier")` per-rute)
- `/absensi/*` → `requireRole("owner","admin","cashier","tim","kitchen","bar","hrd")`
- `/pengajuan/*` → `requireRole("owner","admin","cashier","tim","kitchen","bar","hrd")` (semua boleh mengajukan; ACC/tolak digerbang inline ke owner/admin/hrd)
- `/kebersihan/*` → `requireRole("owner","admin","cashier","tim","kitchen","bar","hrd")` (rekap/area digerbang inline ke owner/admin/hrd)
- Modul tenant lain → semua anggota perusahaan yang login (owner/admin/cashier/
  tim), dengan `requireRole(...)` per-rute & pemeriksaan kunci-cabang seperti
  dicatat.

**Legenda kolom peran:** **[any]** = semua anggota perusahaan yang login;
**[super-admin]** = super admin platform; **[public]** = tanpa auth.

---

## 2. Rute dasar / non-modul (`index.ts`, `app.ts`)

- `GET /api/health` — [public] — res: `{ ok: true, build: <id> }` (jalankan `SELECT 1`). Aplikasi HP juga memakainya untuk mengetuk server **tanpa token** begitu sesinya lewat umur: sesi baru diakhiri bila rute ini membalas JSON berstatus di bawah 500. Jangan diblokir di proxy: balasan yang bukan JSON dibaca HP sebagai "server sedang diganti", dan kasirnya tidak pernah diminta masuk lagi.
- `GET /uploads/*` — [public] — penyajian file statis, **hanya saat mode storage `local`** (mode R2/remote menyajikan dari URL object store langsung)
- `GET /`, `GET /index.html`, `GET /*` — [public] — shell SPA + aset statis dari `apps/web/dist` (non-API; history-fallback untuk deep link)

---

## 3. `/api/auth` — Autentikasi (`modules/auth/routes.ts`)

> Bentuk sesi (dipakai login/verify-email/onboarding): `{ token, user: AuthUser, company: {…} | null, branch: {id,nama} | null }`. **`company` bisa `null`** untuk user yang belum punya perusahaan (dan super-admin) — klien harus menangani: `company == null && !is_super_admin` → arahkan ke **onboarding** (buat perusahaan / terima undangan).
>
> **PENTING — `register` TIDAK lagi mengembalikan sesi.** Alur daftar sekarang: `register` (email verifikasi dikirim) → user **memasukkan kode 6 angka** ATAU membuka tautan di email → `verify-email` (baru di sini sesi diterbitkan). Kode dan tautan berasal dari **satu penerbitan**; memakai salah satunya mematikan yang lain. Lihat detail di bawah.
>
> **PRASYARAT PRODUKSI — SMTP wajib aktif.** `register`, `verify-email`, `resend-verification`, `forgot-password`, dan undangan karyawan semuanya bergantung pada email **benar-benar terkirim**. Field bantuan `dev_verify_kode` / `dev_verify_url` / `dev_reset_url` **hanya** muncul saat email server BELUM dikonfigurasi **dan** `NODE_ENV !== "production"` — di produksi tidak pernah dibocorkan. Tanpa SMTP aktif di produksi, alur daftar/verifikasi/reset **mati total** (server tetap balas `200` netral demi anti-enumerasi, tapi tak ada email masuk). Super-admin WAJIB mengatur SMTP di panel sistem + memastikan tes kirim berhasil sebelum go-live.

- `POST /api/auth/login` — [public] — req: `{ email (trim, lowercase), password (min 1) }` — res: **`SesiLogin`** = `{ token, user: AuthUser, company: CompanyDto | null, branch: BranchRingkas | null }` (`company` bisa null bila user belum punya perusahaan; sejak 2026-09-05 bentuknya bernama di Lampiran A) — error: **401** dengan **empat kalimat yang berbeda** (2026-09-03; sebelumnya keempatnya dijawab satu kalimat gabungan "Email atau password salah"): `"Email tidak terdaftar — periksa ejaannya, atau daftar dulu"` · `"Akun ini sudah dihapus"` · `"Akun ini dinonaktifkan — hubungi pemilik atau admin usaha Anda"` · `"Password salah"`. **Statusnya tetap 401 pada keempatnya** — yang berubah kalimatnya, bukan kontraknya; klien yang bercabang atas status TIDAK perlu berubah, klien yang menampilkan `error` apa adanya otomatis ikut membaik. Badan 401-nya juga membawa **`sebab`** — kode untuk mesin, berpasangan satu-satu dengan kalimatnya: `email_tak_dikenal` · `akun_terhapus` · `akun_nonaktif` · `password_salah`. **Klien yang harus BERCABANG wajib memakai `sebab`, bukan mencocokkan teks** — kalimatnya bisa diperbaiki kapan saja dan pencocokan teks akan berhenti cocok tanpa gejala. Rumah keduanya `PESAN_LOGIN` & `SEBAB_LOGIN` di `packages/shared/src/constants.ts` — **bukan** di Lampiran A, yang hanya menyalin `types.ts`; karena itu keempatnya dikutip lengkap di sini. **KEPUTUSAN SADAR PEMILIK REPO, bukan kelalaian:** ini membuka **enumerasi akun** — dari luar orang bisa memanen alamat mana yang punya akun. Biayanya disampaikan lebih dulu dan pilihannya tetap; penahannya kini hanya batas laju login (10 per 5 menit per IP+email). `POST /auth/forgot-password` **tidak ikut berubah** dan tetap netral. Jangan "merapikan" keempatnya kembali jadi satu tanpa menanyakan pemilik. Saran klien: pada `"Email tidak terdaftar…"` tawarkan tautan **Daftar** yang membawa emailnya (web melakukannya lewat `/daftar?email=`), pada `"…dinonaktifkan…"` jangan tawarkan reset password; **403** `{ error: "Email belum diverifikasi. …" }` bila email **belum diverifikasi** (dicek SETELAH password benar; super-admin dikecualikan). Klien: tangani `403` → tampilkan layar "verifikasi email" dengan tombol **kirim ulang** (panggil `/resend-verification`). **(CATATAN: tak lagi 403 untuk user tanpa perusahaan — user tanpa perusahaan login sukses dgn `company: null`; 403 di login kini KHUSUS email belum terverifikasi.)**
- `POST /api/auth/register` — [public] — req: `{ nama, email (email valid, lowercase), password (min 8) }` — res: **200** `{ ok: true, message, retry_after_detik, dev_verify_kode?, dev_verify_url? }` — **TANPA sesi** (tidak auto-login) untuk email baru. **SATU pengecualian (2026-09-02):** bila email itu milik akun yang **sudah terverifikasi** DAN `password`-nya **cocok**, balasannya adalah **sesi login** (bentuk sama dengan `POST /auth/login`) ditambah `sudah_aktif: true` — klien wajib memeriksa `token` dan langsung memasukkan pengguna, jangan diarahkan ke layar kode. Yang dibocorkan pengecualian ini TEPAT SAMA dengan yang dibocorkan `/login` (keberadaan akun hanya terungkap kepada pemegang password yang benar); password yang salah tetap menerima balasan netral yang identik dengan email baru. Akun yang **belum** terverifikasi tidak pernah diberi sesi dari sini walau passwordnya cocok — kodenya dikirim (ulang), verifikasi tetap wajib. **SEJAK 2026-09-05 RESPONSNYA MENYEBUT SEBABNYA** (`sebab`, kosakata `SEBAB_DAFTAR` di `packages/shared/src/constants.ts` — kembaran `SEBAB_LOGIN`; kalimatnya `PESAN_DAFTAR`). Tujuh nilai: `kode_dikirim` · `kode_dikirim_ulang` · `jarak_kirim_ulang` · `email_tak_dikenal` · `akun_terhapus` · `akun_nonaktif` · `akun_terverifikasi` — tiga yang terakhir bernilai SAMA dengan `SEBAB_LOGIN` (keadaan yang sama tak punya dua nama). **Statusnya tetap 200 dan `ok` tetap `true`**; yang berubah kalimat + `sebab`, persis pola `/login` yang tetap 401 pada keempat sebabnya — klien lama yang tak membaca `sebab` tak berubah perilakunya. **KEPUTUSAN SADAR PEMILIK REPO**, kelanjutan keputusan `/login` 2026-09-03: sampai tanggal itu tiga belas keadaan dijawab satu balasan netral, padahal server SUDAH menamai tiap keadaan untuk log internalnya (`catatTakDicoba`) — hanya kliennya yang dibutakan. **Biayanya, dan ia lebih besar daripada di `/login`:** pintu ini **tak butuh password**, jadi siapa pun yang tahu sebuah alamat kini bisa tahu apakah alamat itu punya akun. Penahannya kini HANYA batas laju (`batasRegister` 20/IP/jam; `batasVerifikasiKirim` di pintu kirim ulang), bukan lagi kerahasiaan jawaban. Jangan "merapikannya" kembali jadi netral tanpa menanyakan pemilik. **`/forgot-password` TIDAK ikut** dan tetap netral (dipaku `lupa-password.spec.ts` + verify-api §299). Klien yang bercabang WAJIB memakai `sebab`, bukan mencocokkan `message`. Tak ada `409`: yang membedakan keadaan adalah `sebab`, bukan status. Untuk email baru, email berisi **KODE 6 ANGKA** (jalan utama) **dan** tautan verifikasi (untuk deep link mobile) — keduanya dari **satu penerbitan**: memakai salah satunya mematikan yang lain. `retry_after_detik` (tetap `120`) = jarak minimum sebelum kode berikutnya boleh diminta; nilainya SAMA untuk email terdaftar maupun tidak, jadi ia tak membocorkan apa pun — pakai untuk hitung mundur tombol "kirim ulang". `dev_verify_kode`/`dev_verify_url` HANYA muncul saat email server belum dikonfigurasi & bukan produksi (bantuan setup) — abaikan di produksi. — error: **400** validasi. Setelah ini, arahkan user ke layar "masukkan kode".
- `POST /api/auth/verify-email` — [public] — req: **`{ email, kode }` ATAU `{ token }`** — res: **sesi** `{ token, user, company, branch }` (auto-login begitu email terverifikasi) — error: **400** kode/token salah, kedaluwarsa, atau terpakai **atau** akun nonaktif.
  - **`{ email, kode }`** — `kode` = **6 angka** dari email. Dipakai web, dan bisa dipakai mobile bila lebih suka layar isian daripada deep link.
  - **`{ token }`** — 64 hex dari tautan `APP_BASE_URL/verifikasi-email?token=…`. **Jalur deep link mobile, tidak berubah.**
  - ⚠️ **BERUBAH:** kalimat lama *"kode yang mudah disalin nilainya identik dengan parameter `token`"* **sudah tidak berlaku**. Kode dan token kini dua rahasia BERBEDA dari satu penerbitan — menempel kode 6 angka ke medan `{ token }` akan **ditolak 400**. Kirim kode sebagai `{ email, kode }`.
  - **Balasan gagalnya NETRAL dan sengaja tak bisa didiagnosis:** "kode salah" dan "email tak terdaftar" dijawab kalimat yang sama, supaya rute ini tak jadi alat menebak akun mana yang ada. Klien **tidak boleh** menyimpulkan apa pun dari teksnya — sediakan tombol **kirim ulang** sebagai jalan keluarnya.
  - **Jatah tebakan: 5.** Kode mati **permanen** sesudah lima tebakan salah (bukan tertahan batas laju yang pulih sendiri); sesudah itu satu-satunya jalan adalah kirim ulang, dan kirim ulang **langsung boleh** (kode yang sudah mati tak menahan jaraknya).
  - **Umur kode: 60 menit.** Simpan sesi yang dikembalikan seperti hasil login.
- `POST /api/auth/resend-verification` — [public] — req: `{ email }` — res: **200** `{ ok: true, sebab, message, retry_after_detik, dev_verify_kode?, dev_verify_url? }` — SELALU 200, tapi **sejak 2026-09-05 `sebab` menyebut keadaannya** (`SEBAB_DAFTAR`, lihat `/register` untuk kosakata, keputusan, dan biayanya). Enam keadaan kini terbedakan, termasuk satu yang sebelumnya mustahil dilihat dari luar: `jarak_kirim_ulang` — kode terakhir masih berlaku dan **tak ada surat baru yang berangkat**; `retry_after_detik` menyebut sisanya. Sampai tanggal itu keadaan ini tak bisa dibedakan dari "terkirim", dan orang menunggu surat yang memang tak akan datang. Benar-benar mengirim hanya bila akun ADA, aktif, & BELUM terverifikasi **dan** kode hidup terakhirnya sudah lebih tua dari `retry_after_detik` (**120 dtk**). **JARAK 2 MENIT itu dijaga server, bukan cuma tampilan** — tekanan yang terlalu cepat dibalas `200` yang sama tetapi **tidak** mengirim apa pun, dan **tidak** merusak kode yang sedang dipegang user (kode lamanya tetap berlaku). Klien: pakai `retry_after_detik` untuk hitung mundur, dan **simpan tenggatnya** supaya muat-ulang layar tak membuat tombolnya tampak siap padahal server akan menolak. Dibatasi rate limit juga (429 + `Retry-After`).
- `POST /api/auth/forgot-password` — [public] — req: `{ email }` — res: **200** `{ ok: true, dev_reset_url? }` — SELALU 200 (tak bocorkan apakah email ada). Bila akun aktif: token reset dibuat + tautan dikirim via email. `dev_reset_url` HANYA muncul saat email server belum dikonfigurasi & bukan produksi (bantuan setup) — abaikan di produksi.
- `POST /api/auth/reset-password/cek` — [public] — req: `{ token }` — res: `{ ok }` — error: **400** `"Tautan reset tidak valid atau sudah kedaluwarsa"` (kalimat sama dengan `/reset-password`). Untuk memeriksa tautan sebelum formulir diisi; tak mengubah apa pun.
- `POST /api/auth/reset-password` — [public] — req: `{ token, password (min 8) }` — res: **200** `{ ok }` (tanpa sesi — pengguna login ulang dengan password baru) — error: **400** token tidak valid/kedaluwarsa/terpakai. **Sejak 2026-09-02: sekaligus menandai email TERVERIFIKASI** bila belum (tautan reset hanya pernah dikirim ke alamat yang tercatat, jadi memegangnya = bukti kepemilikan inbox, standar yang sama dengan kode verifikasi); akun yang sudah terverifikasi tak berubah. Klien: sesudah reset sukses, login langsung bisa — jangan lagi mengarahkan ke layar verifikasi. Token berasal dari tautan email `APP_BASE_URL/reset-password?token=…` (halaman WEB); email reset juga menampilkan **kode yang mudah disalin** (identik dengan parameter `token`) untuk klien tempel-manual. **Efek samping:** menaikkan token_version user → semua token lama user itu jadi **401** (lihat bagian Autentikasi).
- `POST /api/auth/logout` — [any authenticated] — mencabut token YANG DIPAKAI (klaim `jti`) sampai kedaluwarsanya; perangkat lain akun yang sama tetap masuk — res: `{ ok }`. Token lama tanpa `jti` dijawab ok tapi tak bisa dicabut (mati sendiri ≤ 12 jam). Klien memanggilnya saat Keluar sukarela, best-effort.
- `POST /api/auth/perangkat` — [any authenticated, bukan akun demo] — req `{ nama?: string ≤ 60 }` — res **201** `KunciPerangkatDto` `{kunci_perangkat, kedaluwarsa_pada}`. Kunci acak berumur 60 hari (sejak terakhir dipakai) untuk aplikasi HP masuk lagi tanpa password (dibuka Face ID / sidik jari / sandi HP di perangkat); server menyimpan hash-nya saja. Akun demo → **403**. **Baru 2026-11-11.**
- `POST /api/auth/perangkat/masuk` — [publik, batas laju 30/5 mnt per IP] — req `{ kunci_perangkat }` — res `SesiPerangkat` (= `SesiLogin` + `kunci_perangkat` BARU + `kedaluwarsa_pada`). Kunci lama langsung mati (diputar). **401** `sebab: "kunci_perangkat_tidak_berlaku"` bila kunci tak dikenal/dicabut/kedaluwarsa, password sudah diganti (`token_version` naik), atau akun nonaktif/dihapus → klien kembali ke login password.
- `POST /api/auth/perangkat/cabut` — [publik; memegang kunci = berhak mencabut] — req `{ kunci_perangkat }` — res `{ ok }` (kunci tak dikenal tetap ok).
- `GET /api/auth/me` — [any authenticated, incl. super-admin] (`requireAuth` inline) — res: **`SesiDto`** = `{ user: AuthUser, company: CompanyDto | null, branch: BranchRingkas | null }` (sesi tanpa `token`; `company` dirakit SATU penulis, `companyDto`, sama dengan login) — error: **401**
  > **Ini sumber kebenaran peran & cabang, bukan isi token.** `requireAuth`
  > membaca ulang keanggotaan dari database pada **setiap** request, jadi
  > `user.role` / `user.branch_id` di sini sudah mengikuti perubahan admin
  > walaupun token yang dipakai adalah token lama (token TIDAK dicabut saat
  > peran diubah — hanya reset password yang mencabut).
  >
  > Bentuknya sengaja dibuat **sama persis dengan sesi login minus `token`**
  > (`branch` ditambahkan 27 Jul 2026 justru untuk itu) supaya klien bisa
  > menimpakannya langsung ke sesi tersimpan. **Klien wajib menyegarkan sesi
  > dari sini** — minimal saat aplikasi dibuka dan saat kembali ke foreground —
  > karena menu/izin yang dibangun dari sesi tersimpan akan memakai peran LAMA
  > selamanya bila tidak. `401` di sini = keanggotaan dicabut/diarsip → hapus
  > sesi, arahkan ke login.

## `/api/onboarding` — Onboarding + lifecycle akun (`modules/onboarding/routes.ts`) — **[butuh login, TIDAK butuh perusahaan]**

> Dipakai user tanpa perusahaan setelah daftar/login. Aksi buat-perusahaan &
> terima-undangan mengembalikan **sesi BARU** (token+user+company) → klien harus
> MENGGANTI sesi tersimpan (seperti login), bukan menggabung.

- `GET /api/onboarding/status` — res: `{ has_company: bool, email: string, undangan: [{ id, company_nama, role, cabang_nama|null, diundang_pada }] }`
- `POST /api/onboarding/perusahaan` — req: **`BuatPerusahaanBody`** = `{ nama (1..80), jenis_usaha (kode `JENIS_USAHA`), alamat (5..300), telepon (8–15 angka, boleh `+`/spasi/-), timezone? (`Asia/Jakarta` | `Asia/Makassar` | `Asia/Jayapura`, bawaan `Asia/Jakarta`) }` — `.strict()` — res: **201** sesi baru (jadi owner perusahaan baru; `company.timezone` = zona yang dipilih), atau **200** sesi untuk usaha yang SUDAH ada bila akunnya sudah punya usaha aktif sendiri sedangkan token pengirimnya masih tanpa perusahaan (kiriman ulang sesudah balasan pertama hilang; isian kedua diabaikan) — error: **400** isian kurang/tak sah (kalimat menyebut isiannya, mis. `alamat: wajib diisi`), **403** super-admin. **BERUBAH 2026-10-26:** dulu cukup `{ nama }`; klien lama kini menerima 400. Alamat & telepon ikut ditulis ke cabang "Pusat". **Zona waktu hanya bisa dipilih di sini** — `PATCH /company` tak menerimanya; klien wajib menampilkan tanggal/jam di zona `company.timezone` dari sesi, bukan zona perangkat. Pilihan & aturan: `packages/shared/src/profil-usaha.ts`.
- `POST /api/onboarding/undangan/:id/terima` — res: sesi baru (bergabung ke perusahaan) — error: **404** bukan untuk email ini, **400** undangan tak berlaku
- `POST /api/onboarding/undangan/:id/tolak` — res: `{ ok }` — error: **404**
- `DELETE /api/onboarding/akun` — req: `{ password, email }` — SOFT delete akun sendiri — **`email` = email akun ini diketik ulang** (trim, tak peka huruf besar; wajib sejak 2026-10-26 — klien lama yang hanya mengirim `password` menerima 400) — res: `{ ok }` — error: **400** `"Email yang diketik tidak sama dengan email akun ini — akun tidak dihapus"` (diperiksa SEBELUM password), **403** password salah, **400** owner terakhir sebuah perusahaan (harus serahkan/hapus perusahaan dulu)

---

## 4. `/api/admin/tenants` — Admin tenant platform (`modules/admin-tenants/routes.ts`) — [super-admin]

- `GET /api/admin/tenants` — res: array `{ id, nama, slug, plan, plan_expires_at, is_active, created_at, jumlah_cabang, jumlah_user }`
- `POST /api/admin/tenants` — req: `{ nama: string, slug?: string (regex ^[a-z0-9-]+$), cabang_nama: string = "Pusat", owner_nama: string, owner_email: string (lowercase), owner_password: string (min 8), plan: string = "lite" }` — res: **201** `{ company, branch, owner: {id,email} }` — error: **409** slug/email dipakai
- `GET /api/admin/tenants/:id` — res: `{ company, cabang: [...], anggota: [{user_id,nama,email,role}] }` — error: **404**
- `PATCH /api/admin/tenants/:id` — req: `{ nama?, plan?, plan_expires_at?: string(datetime)|null, is_active?: boolean }` — res: row company terupdate — error: **404**

## `/api/admin/akun` — Akun super admin sendiri (`modules/admin-akun/routes.ts`) — [super-admin]

- `POST /api/admin/akun/password` — req & res sama persis dengan `POST /api/profil/password`, termasuk **token baru yang wajib disimpan klien**. Pintu Profil menuntut perusahaan, jadi super admin ditolak **403** di sana — error: **403** password lama salah, **400** password baru kurang dari 8 huruf, **429** lebih dari 10 percobaan per 5 menit

## `/api/admin/sistem` — Panel sistem platform (`modules/admin-system/routes.ts`) — [super-admin]

- `GET /api/admin/sistem` — res: `{ database_ok, storage_mode, node_version, migrations }`
- `POST /api/admin/sistem/migrate` — res: `{ ok: true, migrations }` — error: **500** migrasi gagal
- `GET /api/admin/sistem/backup` — res: `BackupStatusDto` (`{ aktif, jam_lokal, zona_waktu, berikutnya|null, simpan, storage_mode, terakhir_sukses|null, riwayat: BackupRunDto[] }` — pencadangan database platform: konfigurasi + 50 riwayat terakhir). Jadwalnya **harian pada `jam_lokal` waktu `zona_waktu`** (bawaan 02:00, zona mengikuti tenant terbanyak) — bukan lagi "tiap N jam sejak boot"; `selang_jam` DIHAPUS.
- `POST /api/admin/sistem/backup` — picu cadangan manual sekarang — res: **201** `BackupRunDto` — error: **409** (cadangan lain sedang berjalan), **500** gagal
- `GET /api/admin/sistem/backup/:id/unduh` — unduh berkas cadangan (di-stream server; `application/gzip`, `Content-Disposition: attachment`) — error: **404** (tak ada/berkas tak terambil), **400** (cadangan tanpa berkas)
- `DELETE /api/admin/sistem/backup/:id` — hapus cadangan (berkas + riwayat) — res: `{ ok: true }` — error: **404**
- `POST /api/admin/sistem/backup/retensi` — terapkan retensi sekarang (buang cadangan lama di luar `BACKUP_KEEP`) — res: `{ ok: true, dibuang }`
- `GET /api/admin/sistem/smtp` — res: `SmtpSettingsDto` (`{ host|null, port, username|null, has_password, encryption, sender_name|null, sender_email|null, configured, provider }` — password mentah TAK pernah dikembalikan)
- `PUT /api/admin/sistem/smtp` — req: `{ host?, port?, username?, password?, encryption?: "none"|"ssl"|"starttls", sender_name?, sender_email? }` (password hanya berubah bila diisi non-kosong) — res: `SmtpSettingsDto`
- `POST /api/admin/sistem/smtp/test` — uji koneksi SMTP tersimpan — res: `{ ok }` — error: **400** koneksi gagal
- `POST /api/admin/sistem/smtp/test-email` — req: `{ to?: email }` (default email super-admin) — res: `{ ok, to, provider }` — error: **400** gagal kirim

> **Untuk mobile:** SMTP diatur super-admin (email sistem: reset password &
> undangan). Aplikasi kasir/karyawan **tak perlu** membangun halaman ini.

---

## `/api/admin/error-log` — Log galat platform (`modules/admin-error-log/routes.ts`) — [super-admin]

> Setiap respons error yang keluar lewat `app.onError` dicatat — **5xx** (bug
> server) MAUPUN **4xx** (penolakan), termasuk jalur API yang tak cocok rute mana
> pun. Daftarnya berisi **kelompok**, bukan baris mentah: kejadian dengan status,
> pola jalur, dan pesan yang sama digabung lewat `sidik`, sehingga satu masalah
> yang terjadi ribuan kali tampil sebagai satu baris. Pola jalur ternormalisasi
> (`/api/bahan/:id`). Badan request, query string, dan header `Authorization`
> **tidak** disimpan. Retensi 30 hari / 50.000 baris terbaru.

- `GET /api/admin/error-log` — query: `hari` (1–90, default 7), `status` (`4xx`|`5xx`; selain itu = semua), `q` (cari pada pesan/pola jalur) — res: `ErrorLogDto` (`{ hari, total, total_5xx, total_4xx, jumlah_kelompok, rows: ErrorLogKelompokRow[] }`; **keempat** angka ringkasan — `total`, `total_5xx`, `total_4xx`, `jumlah_kelompok` — dihitung atas seluruh rentang dan TIDAK ikut tersaring; `rows` berlangit-langit **200 kelompok** dan pemotongannya diumumkan lewat header `X-Kakarut-Terpotong`)
- `GET /api/admin/error-log/:sidik` — query: `hari` — res: `ErrorLogDetailDto` (`{ kelompok, kejadian: ErrorLogKejadianRow[] }`, maks 50 kejadian terbaru; `stack` hanya terisi untuk 5xx) — error: **404** sidik tak ada pada rentang itu
- `DELETE /api/admin/error-log` — res: `{ ok, dihapus }` — buang SEMUA baris
- `POST /api/admin/error-log/pangkas` — res: `{ ok, dihapus }` — jalankan retensi sekarang (biasanya lewat penjadwal tiap 6 jam)

## 5. `/api/company` — Pengaturan perusahaan (`modules/company/routes.ts`)

- `GET /api/company` — [any] — res: **`CompanyRow`** (22 kunci, **camelCase** — baris tabel apa adanya: 21 kolom `KOLOM_COMPANY` + `mode` yang DITURUNKAN dari `plan`). Bernama di Lampiran A sejak 2026-09-06; sebelumnya "row company" tanpa tipe, dan web mengetiknya ulang **tiga kali** dengan pilihan medan yang berbeda-beda. **BEDA dari `CompanyDto`**, dan bedanya disengaja: `CompanyDto` adalah bagian `company` dari SESI (9 medan, snake_case); yang ini baris tabelnya. `[any]` berarti **kasir menerima seluruh 22 kunci**, termasuk `targetPenjualan`, `foodCostMaks`, `plan`, `planExpiresAt` (terukur 2026-09-06: kuncinya identik dengan owner) — dicatat apa adanya, bukan diubah diam-diam. Stempel waktunya ISO 8601 `string` (`createdAt`, `updatedAt`, `planExpiresAt|null`). Dijaga verify-api §273 **dua arah** terhadap kontraknya — sampai 2026-09-06 §273 hanya memeriksa 18 nama dengan `has()`, jadi empat kunci (`alamat`, `telepon`, `logoUrl`, `planExpiresAt`) sempat masuk tanpa terlihat — error: **404**
- `POST /api/company/mode` — [owner] — req: `{ mode: "lite"|"pro" }` — res: `{ ok, mode, lokasi_baru: string[] }` — error: **400** (tak bisa ke Lite bila >1 cabang aktif)
- `PATCH /api/company` — [owner/admin] — req: `{ nama?, alamat?|null, telepon?|null, logo_url?|null, pb1_enabled?: bool, pb1_rate?: number(0..100), receipt_footer?|null (max 200), receipt_show_alamat?: bool, target_penjualan?|null (≥0), diskon_maks_persen?: number(0..100), metode_hpp?: "average"|"fifo", food_cost_maks?: number(0..100) }` — res: row company terupdate. `food_cost_maks` = ambang food cost sehat (%) — menu di atasnya ditandai di daftar Menu & muncul di Analisis Harga (default **40**).

## `/api/cabang` — Cabang (`modules/branches/routes.ts`)

- `GET /api/cabang` — [any] — res: **`CabangDto[]`** = array `{ id, nama, alamat, telepon, tipe, central_kitchen_id, receipt_footer, receipt_show_alamat, latitude, longitude, radius_absen_m, jam_buka: string|null, jam_tutup: string|null, is_active }` — `jam_*` = jam operasional "HH:MM"
- `PUT /api/cabang/struk` — [owner/admin/cashier] — query: `branch_id` (owner/admin; cashier terkunci) — req: `{ receipt_footer?|null (max 200), receipt_show_alamat?: bool }` — res: `{ ok: true }` — error: **404**
- `POST /api/cabang` — [owner/admin] — req `CabangBody`: `{ nama: string, alamat?|null, telepon?|null, tipe?: "store"|"central_kitchen"|"kantor", central_kitchen_id?: uuid|null, receipt_footer?|null (max200), receipt_show_alamat?: bool, latitude?: number(-90..90)|null, longitude?: number(-180..180)|null, radius_absen_m?: int(10..10000), jam_buka?: string(HH:MM atau "")|null, jam_tutup?: string(HH:MM atau "")|null, is_active?: bool }` — res: **201** `{ id, nama }` — error: **400** (Lite maks 1 cabang / CK invalid / format jam bukan HH:MM), **409** nama ada
- `PATCH /api/cabang/:id` — [owner/admin] — req: `CabangBody` (semua field parsial; termasuk `jam_buka`/`jam_tutup` untuk mengatur jam operasional) — res: `{ ok: true }` — error: **400** CK invalid / format jam salah, **404**

## `/api/customer` — Member/pelanggan (`modules/customer/routes.ts`) — group guard **[owner/admin]**

- `GET /api/customer` — res: `CustomerDto[]` (`{id,nama,wa,catatan,jumlah_transaksi,total_belanja,terakhir}`)
- `GET /api/customer/:id` — res: `CustomerDetail` (customer + daftar transaksi) — error: **404**
- `POST /api/customer` — req: `{ nama: string, wa: string, catatan?|null }` — res: **201** row customer — error: **400** WA invalid, **409** WA sudah terdaftar
- `PUT /api/customer/:id` — req: parsial `{ nama?, wa?, catatan? }` — res: row customer — error: **400** WA invalid, **404**, **409** WA dipakai member lain
- `DELETE /api/customer/:id` — res: `{ ok: true }` — error: **404**

## `/api/member-cari` — Pencarian member ringan (`modules/customer/routes.ts`)

- `GET /api/member-cari` — [any] — query: `q` (substring nama atau WA) — res: `MemberCariRow[]` (`{id,nama,wa}`, maks 8, terbaru dulu) — (sengaja terbuka untuk semua peran demi autocomplete kasir)

---

## 6. `/api/bahan` — Bahan baku (`modules/bahan/routes.ts`)

- `GET /api/bahan` — [any] — query: `ringkas?=1` (varian ringan untuk halaman picker/editor: lewati agregasi supplier & rak — `supplier_utama` selalu `null`, `jumlah_supplier` selalu `0`, `rak_lokasi` selalu `[]`; kolom lain termasuk `produksi_branch_ids` tetap terisi) · `arsip?=1` ([owner/admin] daftar bahan TERARSIP/nonaktif — `is_active=false`; bentuk ringkas; dipakai tab 🗄 Arsip halaman Resep — **403** peran lain) — res: `BahanDto[]`
- `POST /api/bahan` — [owner/admin] — req `BahanBody`: `{ slug?, kode?|null (max20), nama: string, harga_beli: number(≥0), isi: number(>0), satuan: string="pcs" (max20), satuan_beli?|null, track_stok: bool=true, stok_minimum: number(≥0)=0, stok_minimum_toko: number(≥0)=0, overhead_x: number(>0,≤1000)=1, kategori: string="lain" (max30), pengadaan: "produksi"|"beli"="beli", produksi_di?: "ck"|"cabang"="ck" (lokasi produksi bahan jalur produksi: Central Kitchen atau cabang/kitchen toko), produksi_branch_ids?: uuid[]=[] (cabang PRODUSEN saat produksi_di="cabang"; kosong = semua cabang store; wajib cabang store aktif → **400** bila bukan; diabaikan/dikosongkan saat produksi_di="ck"), divisi_produksi?: "kitchen"|"bar"="kitchen" (divisi yang MEMPRODUKSI saat produksi_di="cabang": role kitchen hanya boleh memproduksi resep divisi kitchen, role bar hanya divisi bar — silang divisi ditolak **400**; tak bermakna utk produksi_di="ck"), foto_hasil_url?|null (max500, FOTO BAHAN JADI — URL hasil `POST /upload?tujuan=resep`), foto_packing_url?|null (max500, FOTO CARA PACKING), catatan?|null, is_packaging: bool=false, is_complement: bool=false, boleh_eceran: bool=false, min_beli: number(≥0)=0, masa_simpan_hari: int(0..3650)=0 (umur layak pakai setelah masuk stok — dasar `exp_date` otomatis lot; 0 = tak diatur), lead_time_hari: int(0..365)=0 (beli = lama pesanan datang; produksi = lama proses — dasar "pesan/buat jauh-jauh hari") }` — res: **201** `BahanDto` (atau **200** bila mereaktivasi slug yang di-soft-delete) — error: **409** bahan aktif sudah ada
- `POST /api/bahan/bulk` — [owner/admin] — req: `{ items: BahanBulkRow[] (1..200) }` (tiap row bahan jalur beli) — res: **201** `{ jumlah, bahan: BahanDto[] }`
- `POST /api/bahan/import` — [owner/admin] — req: `{ mode: "perbarui"|"tambah", items: BahanImportRow[] (1..1000) }` — res: `{ ditambah, diperbarui, dipulihkan, dilewati, gagal: [{nama,alasan}] }` — **field selain `nama` OPSIONAL dan absennya bermakna**: field yang DIKIRIM ditulis (termasuk `false`/`0`/`null` — itu perintah yang sah), field yang TIDAK dikirim dibiarkan apa adanya pada bahan lama dan baru memakai default pada bahan BARU (`harga_beli=0, isi=1, satuan="pcs", kategori="lain", jenis="beli", satuan_beli=null, stok_minimum=0, min_beli=0, masa_simpan_hari=0, lead_time_hari=0, boleh_eceran=false, lacak_stok=true, kemasan=false, complement=false, catatan=null`). Jadi kiriman `{nama, harga_beli}` memperbarui HARGA saja — bukan menimpa `isi`/`satuan`/`kategori`/`kemasan` bahan itu. Batas nilainya tetap: `harga_beli≥0`, `isi>0` (**400** bila 0), `masa_simpan_hari` 0..3650, `lead_time_hari` 0..365
- `PUT /api/bahan/:id` — [owner/admin] — req `BahanPatchBody` (semua field opsional, tanpa default; termasuk `foto_hasil_url`/`foto_packing_url`) — res: `BahanDto` — error: **404**, **409** (ubah ke "produksi" saat dipakai resep aktif / ubah `isi` saat produksi berjalan)
- `GET /api/bahan/:id/supplier` — [any] — res: `BahanSupplierDto[]` — error: **404**
- `PUT /api/bahan/:id/supplier` — [owner/admin] — req: `{ items: [{supplier_id: uuid, is_utama: bool=false}] (max50) }` — res: `BahanSupplierDto[]` — error: **400** (>1 utama / supplier invalid / bahan tipe produksi), **404**
- `GET /api/bahan/:id/detail` — [any] — **DETAIL PRODUK** satu bahan: `BahanDetailDto` = `{ bahan: BahanDto, metode_hpp: "average"|"fifo" (pengaturan Perusahaan), total_saldo, saldo_cabang: BahanSaldoCabang[] }` — error: **404** (termasuk bahan nonaktif)
- `GET /api/bahan/:id/pembelian` — [any] — res: `RiwayatHargaDto` (riwayat/lot harga beli) — error: **404**
- `POST /api/bahan/:id/harga` — [owner/admin] — req: `{ harga_per_unit: number(≥0) }` — res: `RiwayatHargaDto` — error: **404**
- `GET /api/bahan/resep-ringkas` — [any] — res: `Record<ingredient_id, number>` (jumlah bahan mentah per bahan produksi ber-resep, satu query batch; bahan tanpa komponen tidak muncul — perlakukan absen = 0)
- `GET /api/bahan/:id/resep` — [any] — res: `BahanResepRow[]` (BOM) — error: **404**
- `PUT /api/bahan/:id/resep` — [owner/admin] — req: `{ komponen: [{ingredient_id: uuid, qty: number(>0)}] = [], atur?: { isi?: number(>0), overhead_x?: number(>0,≤1000), harga_beli?: number(≥0) } }` — res: `{ ok, jumlah }` — error: **400** (bahan non-produksi / self-ref / input invalid / resep sirkular), **404**, **409** (tipe pengadaan berubah di tengah)
  - **`atur` ditulis dalam TRANSAKSI YANG SAMA dengan komponennya.** Biaya per satuan bahan produksi lahir dari pasangan `(biaya resep ÷ isi) × overhead_x`, dan pembilang/penyebutnya tersimpan di tabel berbeda. Mengirim komponen lewat endpoint ini lalu takarannya lewat `PUT /api/bahan/:id` adalah DUA permintaan: bila yang kedua gagal, resep baru sudah mendarat dengan `isi` lama, dan HPP setiap menu yang memakai bahan itu ikut keliru sampai ada yang menyimpan ulang. Kirim keduanya di sini supaya keduanya berbagi satu nasib.
  - Hanya tiga nilai itu yang pindah, karena hanya ketiganya yang bisa membuat model biaya bertentangan dengan dirinya sendiri. Field master lain (satuan, stok minimum, lead time, foto) dan cara masak (`PUT /api/bahan/:id/langkah`) tetap lewat endpointnya masing-masing — kegagalannya menyisakan tampilan yang basi, bukan angka yang salah.
  - `atur` opsional; tanpa field itu perilakunya persis seperti sebelumnya.
- `GET /api/bahan/:id/riwayat-resep` — **[owner/admin]** — res: `JejakBahanDto` = `{ rows: JejakBahanRow[] (terbaru dulu, maks 50), terpotong: bool }` — error: **404** — GARIS WAKTU satu bahan: perubahan resepnya DAN perubahan harga yang menggerakkan biayanya.
  - `jenis` = `"buat"` (baris pembuka; `harga_lama` null) | `"resep"` (komponen/takaran/`isi`/`overhead_x` diubah — membawa `biaya_lama`/`biaya_baru`, yaitu biaya bahan per batch hasil hitung) | `"harga_sendiri"` (`harga_beli` TERSIMPAN bahan ini bergeser — membawa `harga_lama`/`harga_baru`) | `"harga_bahan"` (salah satu bahan PENYUSUN resep ini berubah harga di tempat lain — membawa `biaya_lama`/`biaya_baru` yang sudah dihitung ulang).
  - `sebab` = dari pintu mana: `"buat"` | `"manual"` (`PUT /api/bahan/:id`, `POST /api/bahan/:id/harga`) | `"impor"` (`POST /api/bahan/import`) | `"resep"` (`PUT /api/bahan/:id/resep`) | `"laporan_harga"` (`POST /api/{pembelian,produksi}/laporan-harga/:fakturId`).
  - **Baris `harga_bahan` disebar saat MENULIS, bukan dirakit saat membaca.** Susunan resep hari ini bukan jawaban dari "resep apa saja yang memakai bahan X tiga bulan lalu", jadi merakitnya saat membaca akan menulis ulang masa lalu tiap kali resepnya diubah. Satu tingkat saja: bahan penyusun langsung.
  - **Simpan yang tak menggeser apa pun tidak menambah baris.** `PUT /api/bahan/:id/resep` mengirim seluruh formulir tiap kali tombol Simpan ditekan (ganti foto pun ikut mengirim komponennya); tanpa penyaring itu riwayatnya penuh baris yang tak menerangkan apa-apa.
  - **`terpotong` medan, bukan header** — berbeda dari `GET /api/bahan/:id/pembelian` dan `GET /api/menu/:id/riwayat-harga` di sebelahnya, yang memakai `X-Kakarut-Terpotong` karena build ponsel lama membaca balasannya `as List`. Pintu ini baru dan belum punya klien yang harus dijaga.
  - **Riwayat mulai dikumpulkan sejak fitur ini tayang.** Tak ada isian surut: `ingredient_components` ditulis hapus-lalu-sisip, jadi resep sebelum tanggal itu memang tak tersimpan di mana pun.
- `GET /api/bahan/:id/langkah` — [any] — res: `BahanLangkahRow[]` (LANGKAH CARA MASAK urut, tiap langkah `{id, teks, foto_url|null}`; `[]` bila belum diatur/bahan non-produksi) — error: **404** — semua pelaksana produksi (kitchen/bar/tim) boleh baca, lintas divisi
- `PUT /api/bahan/:id/langkah` — [owner/admin] — req: `{ langkah: [{teks: string(1..1000), foto_url?|null (max500)}] (max 30) = [] }` — **urutan array = urutan langkah** (replace-whole-list; kirim `[]` utk mengosongkan) — res: `BahanLangkahRow[]` terbaru — error: **400** bahan non-produksi/teks invalid, **404**, **409** (pengadaan berubah konkuren)
- `DELETE /api/bahan/:id` — [owner/admin] — soft delete (= **arsipkan**; hilang dari semua daftar aktif, muncul di `GET /bahan?arsip=1`) — res: `{ ok: true }` — error: **404**, **409** masih dipakai menu aktif atau resep aktif lain
- `POST /api/bahan/:id/pulihkan` — [owner/admin] — pulihkan bahan terarsip (aktif kembali; resep/BOM lama tetap utuh) — res: `{ ok: true }` — error: **404** bukan bahan terarsip

## `/api/kategori` — Kategori menu (`modules/kategori/routes.ts`)

- `GET /api/kategori` — [any] — res: `[{id,nama,sort_order,jenis}]` (`KategoriMenuDto`; `jenis`: `"makanan"|"minuman"`)
- `POST /api/kategori` — [owner/admin] — req: `{ nama: string, sort_order: int=0, jenis?: "makanan"|"minuman" }` (tanpa `jenis` → ditebak dari nama, `tebakJenisKategori`) — res: **201** `{id,nama,sort_order,jenis}` — error: **409** ada
- `PATCH /api/kategori/:id` — [owner/admin] — req: `{ nama?, sort_order?, jenis? }` — res: `{id,nama,sort_order,jenis}` — error: **404**
- `DELETE /api/kategori/:id` — [owner/admin] — res: `{ ok: true }` — error: **404**, **409** masih dipakai N menu

## `/api/kategori-bahan` — Kategori bahan (`modules/kategori-bahan/routes.ts`)

- `GET /api/kategori-bahan` — [any] — res: `[{id,nama,sort_order}]`
- `POST /api/kategori-bahan` — [owner/admin] — req: `{ nama: string (max30), sort_order: int=0 }` — res: **201** `{id,nama,sort_order}` (kembalikan match case-insensitive dengan **200** bila sudah ada) — error: **409**
- `PATCH /api/kategori-bahan/:id` — [owner/admin] — req: `{ nama? (max30), sort_order? }` — res: `{id,nama,sort_order}` — error: **404**
- `DELETE /api/kategori-bahan/:id` — [owner/admin] — res: `{ ok: true }` — error: **404**, **409** masih dipakai N bahan

## `/api/satuan` — Satuan (`modules/satuan/routes.ts`)

- `GET /api/satuan` — [any] — res: `[{id,nama,sort_order,dipakai}]`
- `POST /api/satuan` — [owner/admin] — req: `{ nama: string (max20), sort_order: int=0 }` — res: **201** `{id,nama,sort_order}` — error: **409**
- `PATCH /api/satuan/:id` — [owner/admin] — req: `{ nama? (max20), sort_order? }` — res: `{id,nama,sort_order}` — error: **404**
- `DELETE /api/satuan/:id` — [owner/admin] — res: `{ ok: true }` — error: **404**, **409** masih dipakai N bahan

## `/api/menu` — Menu (`modules/menu/routes.ts`)

- `GET /api/menu/panduan-markup` — [any] — res: konstanta `PANDUAN_MARKUP`
- `GET /api/menu` — [any] — query: `kategori_id?`, `semua=true` (termasuk nonaktif), `branch_id?` (owner/admin; cashier terkunci cabangnya) — res: `MenuDto[]`
- `GET /api/menu/ketersediaan` — [any] — query: `branch_id?` — res: row sisa-porsi per menu. **Sejak 2026-11-08 dihitung dari saldo yang masih BEBAS** = saldo fisik − bahan yang dipesan open bill berjalan di cabang itu (`cadanganOpenBill`; baris `batal` dan bill tertutup tak memesan). `pembatas.saldo` ikut bernilai sisa bebas itu. Saldo fisik di `GET /api/stok` tidak berubah sampai bill dibayar.
- `GET /api/menu/analisis-harga` — **[owner/admin]** — query: `semua=true` (termasuk menu nonaktif) — res: `AnalisisHargaRow[]` (urut food cost menurun). Tiap baris = `MenuDto` + `menu_diperbarui` (`menus.updated_at`), `food_cost_maks` (ambang perusahaan) dan `penyumbang` (maks 5 bahan penyumbang HPP terbesar, masing-masing membawa `bahan_diperbarui` = `ingredients.updated_at` dan `harga_dilaporkan_pada` = `MAX(productions.laporan_harga_at)`). Dipakai menjawab "kenapa food cost naik padahal harga jual tak diubah": HPP tidak pernah disimpan, selalu dihitung ulang dari harga bahan terkini.
- `POST /api/menu/terapkan-saran` — **[owner/admin]** — req: `{ ids: uuid[] (1..500) }` — res: `TerapkanSaranHasil` `{ diperbarui, dilewati, rincian: [{menu_id, nama, harga_lama, harga_baru, diperbarui}] }` — error: **404** bila tak satu pun id milik perusahaan. Menyetel `harga_jual = harga_jual_bulat` yang **dihitung ulang di server** (angka klien diabaikan); menu yang harganya sudah sama, atau yang saran-nya 0 (resep kosong), dilewati. Tiap perubahan menulis satu baris riwayat harga.
- `GET /api/menu/:id` — [any] — res: `MenuDto` — error: **404**
- `GET /api/menu/:id/riwayat-harga` — **[owner/admin]** — res: `MenuPriceLogRow[]` (terbaru dulu, maks 50) — jejak tiap perubahan `harga_jual`/markup: `sebab` = `"buat"` (baris pembuka saat menu dibuat) | `"manual"` (lewat `PUT /api/menu/:id`) | `"terapkan_saran"`. `PUT` yang tidak mengubah harga jual maupun markup (mis. hanya ganti foto/resep) **tidak** menambah baris.
- `PUT /api/menu/urutan` — [any] — req: `{ items: [{id: uuid, sort_order: int}] }` — res: `{ ok: true }`
- `POST /api/menu` — [owner/admin] — req `MenuCreateBody`: `{ nama, kode?|null (max20), deskripsi?|null (max500 — ISI menu untuk pembeli, mis. "1 baso urat besar, 2 baso kecil, 1 mie"; `""`/spasi disimpan sebagai `null`), category_id: uuid, tipe: "regular"|"paket"="regular", mult?|null, base_menu_id?|null, base_mult?|null, harga_jual: number(≥0), image_url?|null, komponen: [{ingredient_id:uuid, qty:number(>0)}] = [], is_active: bool=true, branch_ids?: uuid[]|null }` — res: **201** `MenuDto` — error: **400** (paket butuh base_menu_id+base_mult / regular butuh mult / ref invalid / cabang non-store), **409** nama ada
- `PUT /api/menu/:id` — [owner/admin] — req `MenuUpdateBody`: **perbarui SEBAGIAN — semua field opsional**. Field yang **tidak dikirim (`undefined`) dipertahankan apa adanya**; `null`/`[]` eksplisit tetap berarti "kosongkan". Berlaku untuk seluruh field, termasuk yang paling mudah hilang: `komponen` (tak dikirim → resep utuh; `[]` → resep dikosongkan), `image_url` (tak dikirim → foto tetap; `null` → foto dihapus), `is_active` (tak dikirim → menu terarsip TETAP terarsip), `kode` (tak dikirim → kode lama; `""`/`null` → digenerate ulang dari nama), `deskripsi` (tak dikirim → isi menu lama tetap; `""`/spasi/`null` → dikosongkan jadi `null`), `branch_ids` (tak dikirim → pembatasan lama; `null`/`[]` → tampil di semua cabang). Validasi paket/reguler dijalankan atas nilai **hasil gabungan** dengan baris lama, jadi `PUT {"harga_jual":X}` saja sah. — res: `MenuDto` — error: **400**, **404**
- `DELETE /api/menu/:id` — [owner/admin] — soft delete — res: `{ ok: true }` — error: **404**
- **Add-on per menu** — `POST`/`PUT /api/menu` menerima `addon_groups?: [{ id?: uuid, nama (1–60), min_pilih: int 0–50 = 0 (≥1 = WAJIB), maks_pilih?: int 1–50|null (null = bebas), addons: [{ id?: uuid, nama (1–60), harga: number ≥0 (per SATU pilih; 0 = gratis), maks_jumlah?: int 1–20|null, ingredient_id?: uuid|null, qty_bahan?: number ±BATAS_QTY_RESEP ≠0|null (berpasangan dengan `ingredient_id`; + memakai lebih, − memakai kurang), is_active: bool = true }] (1..50) }] (max 20)` (semua `.strict()`). `POST`: default `[]`. `PUT`: **tak dikirim = add-on lama tetap**, `[]` = hapus semua grup. Grup/add-on ber-`id` diperbarui (id harus milik menu INI — selain itu 400), tanpa `id` disisipkan (dipakai "Salin add-on dari menu…", salinan mandiri), yang tak dikirim lagi **dihapus lunak** (snapshot bill/penjualan lama tetap utuh). Validasi: `min_pilih ≤ maks_pilih`, `min_pilih ≤ jumlah add-on`, nama grup/add-on unik, bahan milik perusahaan. Keluaran: `MenuDto.addon_groups: MenuAddonGroupDto[]` (yang terhapus disaring; urut seperti form). `MenuAddonDto.hpp_delta` = selisih HPP per satu pilih (basis bawa pulang; pengurangan dibatasi takaran resep) — **`null` untuk kasir**, sama seperti `hpp`.

---

## 7. `/api/penjualan` — Penjualan POS (`modules/penjualan/routes.ts`)

- Untuk `metode_bayar: "campuran"`, kirim `pembayaran` berisi 2–3 metode berbeda (tunai, QRIS, transfer), masing-masing bernominal positif. Jumlahnya harus sama dengan total akhir. `uang_diterima` adalah uang fisik untuk bagian tunai. GET struk dan hasil sinkronisasi mengembalikan rincian asli di `sale.pembayaran`.
- Untuk refund atau void nota campuran, kasir memilih `alokasi_kembali` berisi metode dan nominal yang benar-benar dikembalikan. Jumlah alokasi harus tepat sebesar pengembalian. Pemeriksaan izin dan PIN refund/void tetap berlaku. Rekap shift membebankan bagian tunai ke laci yang mengembalikan uang.
- `POST /api/shift/mutasi-kas` menerima `{shift_id, client_ref, jenis: "masuk"|"keluar", nominal, alasan}` dari kasir online. Server mengambil identitas kasir dari sesi. Untuk retry gunakan UUID yang sama. Perubahan isi dengan UUID yang sama atau mutasi baru sesudah hitungan terkunci menghasilkan 409.
- `GET /api/shift/:id/mutasi-kas` mengembalikan riwayat `MutasiKasRow[]` dari terbaru. `kas_masuk` dan `kas_keluar` masuk dalam kas seharusnya untuk shift tersebut. Koreksi dicatat sebagai mutasi pembalik.

- `POST /api/penjualan` — **[cashier only]** (`requireRole("cashier")` inline) — req `SaleBody`: `{ branch_id?: uuid, is_dine_in: bool=false, meja_id?: uuid, catatan?|null, diskon_tipe?: "persen"|"nominal", diskon_nilai?: number(≥0), customer_nama?|null, customer_wa?|null, metode_bayar?: "tunai"|"qris"|"transfer"|"campuran", pembayaran?: BagianBayar[], uang_diterima?: number(≥0), open_bill_id?: uuid, open_bill_sidik?: string (1..64), items: [{menu_id:uuid, qty:number(>0), is_dine_in?:bool, catatan?, open_bill_item_id?:uuid|null, addons?: [{id:uuid, jumlah:int 1–20}] (max 50)}] (min 1) }` — res: **201** **`SaleResult`** = `{ sale: SaleRow, items: SaleItemRow[], branch_nama, kasir }` (sejak 2026-09-05 bentuknya bernama di Lampiran A; sebelumnya baris tabel mentah tanpa satu tipe pun). **`sale.totalHpp` dan `items[].hppSatuan` DITAHAN (`null`) untuk peran non-manajemen** — dan rute ini kasir-saja, jadi keduanya selalu `null` di sini. Sampai 2026-09-05 pintu ini mengirim ANGKA-nya (terukur: 4000 & 2000 pada transaksi yang `GET /:id`-nya memulangkan `null` untuk kasir yang sama); gerbang di `GET /:id` sudah ada sejak 2026-08-26, pintu POST tak pernah ikut ditutup sebab bentuknya tak pernah ditulis siapa pun. `null` berarti DITAHAN, bukan "nol biaya" — error: **400** (validasi/diskon lewat batas / baris open bill tak cocok / `open_bill_item_id` tanpa `open_bill_id`), **403** kasir di luar cabang, **404** open bill tak ada di cabang ini, **409** (lihat tabel `sebab` di bawah)
  > ### Add-on pada penjualan
  > Harga add-on **dilebur ke `hargaSatuan`** (`harga_jual + Σ harga × jumlah`), jadi `lineTotal = hargaSatuan × qty` tetap berlaku untuk refund, omzet, bon, dan struk. HPP & konsumsi bahan memakai takaran resep + delta add-on (`qty_bahan × jumlah`), **dilantai 0 per bahan per baris** ("Tanpa mie" tak pernah menambah stok). Snapshot ditulis ke `sale_item_addons` dan dipulangkan sebagai `items[].addons: SaleItemAddonRow[]`; hitung ulang (refund, toggle bawa pulang) memakai snapshot itu, bukan konfigurasi add-on hari ini. Pilihan tak sah (grup wajib kosong, melebihi `maks_pilih`/`maks_jumlah`, add-on nonaktif/terhapus, id bukan milik menu) → **400 `sebab: "addon_tidak_valid"`**. Baris ber-`open_bill_item_id` memakai snapshot bill; `addons` yang dikirim dan berbeda → 400 yang sama. Perintah `penjualan` di `/api/sync` **lenien**: add-on nonaktif/terhapus dan grup wajib yang tak terpenuhi diterima; id asing & jumlah tak sah tetap 400.
  > ### 409 pada penjualan SELALU membawa `sebab` — jangan baca teksnya
  >
  > Badan galat: `{ error, sebab }`. Yang menentukan tindakan klien hanya satu pertanyaan: **transaksinya tercatat atau tidak?**
  >
  > | `sebab` | Artinya | Tercatat? | Tindakan klien |
  > | --- | --- | --- | --- |
  > | `bill_sudah_dibayar` | bill sudah punya penjualan | **YA** | kiriman kembar — aman dibuang dari antrean offline |
  > | `bill_dibatalkan` | bill ditutup lewat pembatalan, tanpa penjualan | **TIDAK** | jangan dibuang — tampilkan ke kasir |
  > | `bill_berubah` | isi bill sudah lain dari `open_bill_sidik` (hanya bila kuncinya dikirim) | **TIDAK** | muat ulang bill, perlihatkan ke kasir, bayar lagi dengan sidik yang baru |
  > | `penjualan_kembar` (kode **400**) | pesanan yang sama persis baru saja dibayar dengan `client_ref` lain | **TIDAK** | tampilkan pesannya, biarkan lembar bayarnya terbuka; bila kasir menekan sekali lagi, kirim ulang dengan `client_ref` yang **sama** |
  > | `kasir_belum_dibuka` | tak ada shift terbuka di cabang | **TIDAK** | tampilkan gerbang "Buka Kasir" |
  > | `shift_tidak_cocok` | tak ada shift yang mencakup `waktu` (hanya jalur `/api/sync`) | **TIDAK** | tampilkan; `data.shift_terdekat` jadi konteksnya |
  >
  > Dua yang pertama sama-sama berasal dari `open_bill_id` yang bill-nya sudah tertutup — **kode HTTP-nya identik dan artinya berlawanan**, jadi klien offline mustahil memutuskan dengan benar tanpa membaca `sebab`. Memperlakukan semua 409 sebagai "sudah berhasil" akan membuang transaksi `bill_dibatalkan` diam-diam.

> ### Pembayaran kembar ditahan dulu (`penjualan_kembar`)
>
> Pesanan yang sama persis dibayar lagi dalam **3 menit** dengan `client_ref` yang
> berbeda → **400** `sebab: "penjualan_kembar"`, tanpa transaksi. `error`-nya
> menyebut jam dan nomor penjualan yang sudah tercatat. Sama persis berarti
> kasir, cabang, meja, dine-in atau bawa pulang, kanal, dan semua barisnya (menu,
> porsi, catatan, add-on). Nama, WA, dan catatan pesanan hanya membedakan bila
> keduanya terisi dan berlainan. Total, diskon, dan cara bayarnya tidak ikut
> dibandingkan. Nota yang sudah direfund atau dibatalkan tidak menahan apa pun.
>
> Ini pertanyaan ke kasir, bukan penolakan. Tampilkan `error` apa adanya di lembar
> bayar dan biarkan lembarnya terbuka. Kiriman berikutnya dengan `client_ref` yang
> **sama** diterima (**201**), asal sudah 2 detik sejak pertama kali ditahan. Yang
> lebih cepat dari itu dianggap ketukan ganda atau ulangan otomatis dan dijawab
> 400 lagi.
>
> Yang tidak ditahan: pembayaran open bill (`open_bill_id`), QRIS dinamis,
> `/api/sync`, kiriman tanpa `client_ref`, dan pesanan sampai 2 porsi, kecuali meja
> makan, nama, atau WA-nya terisi dan sama di kedua nota. Sesudah tiga `client_ref`
> ditahan untuk satu penjualan, yang berikutnya diterima. `client_ref` yang sempat
> ditahan lalu dikirim lewat `/api/sync` dieksekusi seperti biasa.
>
> Kodenya 400 karena aplikasi HP yang beredar sebelum 4 Desember 2026 menutup
> lembar bayarnya pada setiap 409 yang tidak dikenalnya, dan kuncinya ikut hilang.

> **Membayar open bill:** kirim `open_bill_id` transaksi **dan**
> `items[].open_bill_item_id` untuk tiap baris yang berasal dari bill. Baris itu
> ditagih memakai `harga_satuan` yang dikunci di bill saat dipesan; baris tanpa
> `open_bill_item_id` (tambahan saat bayar) memakai harga menu hari ini. Server
> memverifikasi baris tersebut milik bill, perusahaan, dan cabang yang sama —
> `open_bill_item_id` milik bill lain ditolak **400**. `qty` bebas berubah saat
> pembayaran. Yang dikunci hanya harga jual: `hpp_satuan` tetap dihitung saat
> pembayaran dari resep × harga acuan bahan saat itu.
>
> ### 🧬 `open_bill_sidik` — layar yang basi ditolak sebelum menagih
>
> Isi `sidik` dari `GET /api/open-bill/:id` saat layar pembayarnya memuat bill
> itu (lihat bagian Open bill). Bill-nya sudah lain → **409** `sebab:
> "bill_berubah"`, tanpa transaksi. Muat ulang, satukan dengan yang belum
> tersimpan di layar, perlihatkan ke kasir (totalnya bisa berubah), lalu kirim
> lagi dengan sidik yang baru. `client_ref`-nya boleh tetap: penolakan tidak
> menguncinya.
>
> Tanpa kunci ini pembayaran menagih isi layar pengirimnya dan menutup bill-nya
> seluruhnya. Dua perangkat yang sama-sama menaikkan satu sajian dari 1 ke 2 lalu
> salah satunya membayar: jawabannya **201**, tertagih dan termasak 2 porsi,
> padahal dipesan 3. `porsi_bill_tak_cocok` tidak menangkapnya, sebab yang
> ditagih tidak kurang dari isi bill.
>
> `POST /api/sync` menerima kuncinya tapi tidak memeriksanya: transaksi susulan
> sudah terjadi, dan menolaknya tidak mencegah apa pun.
>
> ### 🍱 PISAH PORSI — satu `open_bill_item_id` boleh dipakai BEBERAPA baris
>
> Memecah 3 porsi jadi 2 di piring + 1 dibungkus adalah keputusan
> **pengemasan** saat bayar, **bukan pesanan baru**. Jadi kirim baris pecahannya
> dengan `open_bill_item_id` **yang sama** — id itu memang boleh berulang.
>
> ```jsonc
> { "open_bill_id": "…", "items": [
>     { "menu_id": "M", "qty": 2, "open_bill_item_id": "B1", "is_dine_in": true  },
>     { "menu_id": "M", "qty": 1, "open_bill_item_id": "B1", "is_dine_in": false }
> ]}
> ```
>
> Keduanya lalu ditagih **harga terkunci** bill dan mewarisi **status dapur yang
> sama**.
>
> **`sajian_takeaway` JUGA diwarisi, dan itu menyentuh uang.** Nilainya
> `penanda_baris_bill || !is_dine_in`. Jadi bila papan sudah menandai baris bill
> itu 🥡, **kedua** baris pecahan lahir `sajian_takeaway: true` — termasuk yang
> kalian kirim `is_dine_in: true`. Mengirim `is_dine_in: true` **tidak**
> menghapus penanda papan.
>
> Itu bukan kosmetik: `sajian_takeaway` adalah **basis biaya** (lihat blok
> `POST /api/pesanan/…/sajian`), jadi kedua porsi ikut dibebani kemasan dan stok
> kemasannya berkurang untuk keduanya. Kalau porsi yang di piring memang tidak
> dibungkus, matikan penandanya dari **papan pesanan** — pada barisnya di bill
> sebelum dibayar, atau pada baris penjualannya sesudah dibayar (yang otomatis
> menghitung ulang).
>
> ⚠️ **Jangan menyamakannya dengan `pisah_dari`** di `PUT /api/open-bill/:id`: di
> sana `sajian_takeaway` justru **tidak** diwarisi. Dua jalur pisah porsi, dua
> aturan berlawanan — pembedanya adalah baris pecahan memakai `open_bill_item_id`
> yang **sama** (di sini, saat membayar) atau menjadi baris bill **baru** (di
> sana, saat memperbarui bill).
>
> Akibat lanjutan yang perlu diketahui klien: sebuah baris penjualan bisa
> **lahir** dengan `sajian_takeaway == is_dine_in`. Kesamaan itu karena itu
> **bukan** bukti ada yang mengubah penyajiannya sesudah transaksi ditutup —
> jangan memberi label "diubah setelah transaksi" padanya. Yang bisa kalian
> katakan dengan jujur hanya: penyajiannya berbeda dari notanya.
>
> **Jangan menghilangkan `open_bill_item_id` pada baris pecahan.** Dua hal rusak
> sekaligus, dan keduanya sunyi:
>
> 1. **Harganya lepas dari kunci** → pembeli ditagih harga hari pembayaran,
>    padahal ia memesan di harga yang lain.
> 2. **Pewarisan statusnya lepas** → `pesananStatus` jatuh ke nilai bawaan
>    `dikerjakan`, jadi sajian yang **sudah selesai kembali ke antrean dapur**
>    tepat saat pelanggan membayar.
>
> ### Kenapa field ini TIDAK diwajibkan (bukan 400)
>
> Baris **tanpa** `open_bill_item_id` itu sah dan harus tetap bisa: pesanan
> tambahan yang baru diketik di kasir saat membayar memang tak punya baris bill,
> dan memang harus memakai harga hari ini. Server tak punya cara membedakan
> "baris baru yang sah" dari "klien lupa mengirim id" — keduanya terlihat sama
> persis di kabel. Mewajibkannya akan mematikan pesanan tambahan saat bayar,
> bukan menutup lubangnya.
>
> Konsekuensinya harus disadari klien: **"tidak ada galat" bukan bukti
> `open_bill_item_id` terkirim.** Pastikan lewat pengujian di sisi klien, bukan
> lewat respons server.
- `GET /api/penjualan` — [any] — query: `branch_id?` (atau `all` untuk owner/admin), `tanggal?` (YYYY-MM-DD, default hari ini di TZ perusahaan) — res: array ringkasan sale — error: **400** format tanggal salah
- `POST /api/penjualan/cek-stok` — **[cashier only]** — req `{ branch_id?: uuid, is_dine_in: bool=false, open_bill_id?: uuid, items: [{menu_id:uuid, qty:number(>0), is_dine_in?:bool, addons?: [{id, jumlah}]}] (min 1, max 500) }` (`.strict()`; `addons` dipetakan tanpa diadili — id asing dilewati) — res: **`CekStokResult`** = `{ blokir_jual_minus, akan_ditolak, kurang: BahanKurangDto[], pesan: string|null }`. **PRACEK kecukupan stok SELURUH KERANJANG sebelum Bayar; tidak menulis apa pun.** Ada sejak 2026-09-06 karena `GET /api/menu/ketersediaan` menjawab pertanyaan yang BERBEDA — "menu ini bisa dibuat berapa porsi lagi", bukan "keranjang ini muat atau tidak" — dan keduanya menyimpang persis saat dua baris memperebutkan satu bahan. Terukur pada DB gerbang: **38 dari 57 menu** berbagi bahan pembatas dengan menu lain (12 kelompok); keranjang 20 "Premium Basooopa B" (sisa porsi 26) + 20 "Favorit Set 1" (sisa porsi 40) membuat kedua klien DIAM sebelum `POST /api/penjualan` menolaknya. Dihitung `kebutuhanKeranjang` + `bahanKurang` + `gerbangBerlaku` — fungsi yang SAMA dengan gerbangnya — dan `pesan` dirakit perakit yang sama dengan pesan penolakan, jadi ramalan dan vonis berbunyi identik (dijaga verify-api §300, dibandingkan byte per byte dari kawat). `akan_ditolak` MENCERMINKAN gerbangnya, bukan sekadar `kurang.length > 0`: ia `false` saat setelan `blokir_jual_minus` mati, dan `false` untuk `open_bill_id` (gerbangnya sengaja lewat di sana — barangnya sudah dimasak). `kurang` tetap dihitung dalam kedua keadaan itu. **Sejak 2026-11-08** `kurang[].saldo` = sisa BEBAS (saldo − bahan yang dipesan open bill berjalan); bill `open_bill_id` sendiri dikecualikan dari cadangan. Gerbang `POST /api/penjualan` (tanpa `open_bill_id`) dan `POST/PUT /api/open-bill` (baris baru) memakai aturan yang sama. **RAMALAN, bukan janji** — dijalankan di luar transaksi, jadi stok bisa bergerak sebelum Bayar; gerbang sesungguhnya tetap di dalam transaksi `createSale` — error: **400** badan tak sah, **403** peran selain kasir / kasir di luar cabang, **404** perusahaan tak ada
- `GET /api/penjualan/:id` — [any] — res: **`SaleResult`** — bentuk yang SAMA PERSIS dengan `POST /api/penjualan` (satu penulis, `strukPenjualan`; dijaga verify-api §298 dari kawat, dua arah). Biaya ditahan untuk non-manajemen, sama seperti di POST — error: **403** kasir luar cabang, **404**
- `DELETE /api/penjualan/:id` — [owner/admin] — soft delete → Tempat Sampah — res: `{ ok, nomor }` — error: **404**; **409** (sejak 2026-12-03) bila shift transaksinya sudah ditutup — menghapusnya akan mengubah angka tutup kasir; pakai `POST /api/penjualan/:id/batal`.
- **Diskon kasir (sejak 2026-12-03):** `POST /api/penjualan` (dan perintah `penjualan` di `/sync`) menerima `diskon_kategori` (`KATEGORI_DISKON`: `member|promo|kompensasi|karyawan|tamu_khusus|lainnya`), `diskon_catatan?` (wajib untuk `lainnya`), `diskon_pin_owner?`. Ada diskon tanpa kategori → **400** `sebab: "alasan_diskon_wajib"` (KECUALI transaksi susulan `/sync` — diterima, tercatat tanpa alasan). Diskon di atas `diskon_maks_persen` kini **boleh dengan PIN owner/admin** (dulu selalu 400); tanpa PIN → **400** `sebab: "diskon_butuh_pin"`, PIN salah → **403** `pin_refund_salah`. `SaleRow` + `diskonKategori`, `diskonCatatan`, `diskonDisetujuiOleh`.
  Batas nominal memakai subtotal × tarif yang dibulatkan ke rupiah terdekat. Diskon persen yang diminta di atas tarif juga memerlukan PIN jika menghasilkan potongan. Alasan dan persetujuan mengikuti diskon manual yang terpakai. Promo otomatis yang lebih besar tercatat atas nama promo. Saat nilainya seri, diskon manual terpakai. Penukaran poin dihitung terpisah dari batas kasir.
- `POST /api/penjualan/:id/batal` — **[owner/admin/cashier]** (sejak 2026-12-03) — **BATALKAN TRANSAKSI (VOID)**: req `{ kategori: "salah_input"|"dobel_input"|"pelanggan_batal"|"pembayaran_gagal"|"lainnya", catatan?: string|null (≤300; WAJIB untuk "lainnya"), client_ref?: uuid, device_id?: string|null, pin_owner?: string (6 angka, WAJIB untuk kasir — aturan & `sebab` sama dengan refund), metode_kembali?: "tunai"|"qris"|"transfer" }` (`.strict()`) — res: `{ ok, nominal, metode_kembali: string|null, alasan }`. Transaksi TIDAK dihapus: sisa porsinya dikembalikan lewat refund penuh (`sale_refunds.jenis = "void"`) yang ditanggung shift yang SEDANG buka (closing lama tak berubah), stok bahan kembali, lalu `sales.dibatalkan_at/oleh`, `batal_kategori/catatan`, `batal_disetujui_oleh` diisi. `SaleRow` + `dibatalkanAt`, `dibatalkanOleh`, `batalKategori`, `batalCatatan`, `batalDisetujuiOleh`; `GET /api/penjualan` tiap baris + `dibatalkan: boolean`, `batal_alasan: string|null`. Error: **400** kategori/catatan; **403** PIN (kasir); **404**; **409** sudah dibatalkan.
- `POST /api/penjualan/:id/refund` — **[owner/admin/cashier]** — req: `{ alasan?: string|null, client_ref?: uuid, device_id?: string|null, pin_owner?: string (6 angka), items: [{ sale_item_id: uuid, qty: number(>0) }] (min 1) }` — res: `{ ok, nominal, total_lama, total_baru }` — error: **400** (sajian bukan milik transaksi ini / qty ≤ 0 / melebihi sisa porsi), **403** (KASIR saja, sejak 2026-10-31) `sebab`: `pin_refund_wajib` (tak mengirim `pin_owner`) · `pin_refund_belum_diatur` (belum ada owner/admin ber-PIN — minta owner mengatur di `PUT /api/profil/pin`) · `pin_refund_salah`; **429** sesudah 5 PIN salah dalam 15 menit; **404** (transaksi tak ada, sudah di Tempat Sampah, atau bukan cabang kasir ini). Owner/admin tak perlu PIN. Penyetujunya tercatat di `sale_refunds.disetujui_oleh`.
  - **Sejak 2026-12-02:** req menerima `metode_kembali?: "tunai"|"qris"|"transfer"` — lewat apa uang refund dikembalikan (absen = metode bayar penjualannya); disimpan di `sale_refunds.metode_kembali` dan dipakai rekap shift: refund `tunai` mengurangi kas laci walau penjualannya QRIS/transfer. Balasan + `metode_kembali`.

> **`client_ref` SANGAT DIANJURKAN di sini** — lebih penting daripada pada
> `POST /api/penjualan`, karena refund yang terkirim dua kali **mengembalikan
> uang dua kali**. Pagar "melebihi sisa porsi" tidak menolong: selama masih ada
> porsi tersisa, permintaan kedua sah menurut aturan dan langsung dijalankan.
>
> Kejadiannya sama seperti pada penjualan — jaringan putus SESUDAH server
> menyimpan tapi SEBELUM balasannya sampai. **Dan itu tidak selalu butuh
> manusia:** terukur di Chromium, saat server menutup koneksi keep-alive yang
> sedang dipakai ulang, browser MENGULANG SENDIRI POST itu tanpa aksi siapa
> pun. Jadi klien yang tidak mengirim `client_ref` bisa merefund dua kali
> walau kasirnya hanya menekan tombol sekali. Buat kuncinya SEKALI
> saat tombol pertama ditekan dan pakai ulang kunci yang sama di tiap percobaan;
> membuat kunci baru tiap percobaan sama saja dengan tidak mengirimnya. Bila
> `client_ref` sudah pernah sukses, server membalas **200** dengan hasil yang
> tersimpan dan TIDAK merefund ulang.

> **REFUND SEBAGIAN PER SAJIAN.** Kasusnya satu: pembeli sudah membayar, lalu
> ketahuan bahan salah satu sajian habis sehingga sajian itu tak jadi dibuat.
> Pesanan yang masuk selalu dibuat — pembatalan hanya terjadi karena bahan
> kosong, dan saat itu uangnya harus kembali.
>
> **Kasir boleh melakukannya sendiri.** Pembelinya sedang berdiri di depan
> kasir; memanggil owner berarti menahan antrean. Wewenang itu ditukar dengan
> jejak: tiap refund menyimpan siapa, kapan, berapa, dan alasannya. Kasir tetap
> terkunci ke transaksi cabangnya sendiri (di luar itu **404**, bukan 403 —
> keberadaan transaksi cabang lain bukan urusannya).
>
> **Aritmetikanya proporsional.** Diskon dan PB1 melekat pada transaksi, bukan
> pada baris. Kalau keduanya dibiarkan utuh, pembeli menerima kembali LEBIH
> SEDIKIT daripada yang benar-benar ia bayarkan untuk sajian itu. Jadi `nominal`
> **tidak** sama dengan `harga_satuan × qty` — ia selisih total sebelum &
> sesudah. Jangan menghitungnya sendiri di klien; pakai `total_lama −
> total_baru` dari respons, atau `hitungUangSetelahRefund` di
> `packages/shared/src/refund.ts` bila ingin pratinjau sebelum mengirim.
>
> **Yang berubah pada baris `sales` & `sale_items`** (terlihat di `GET
> /api/penjualan/:id`):
> - `sale_items.qty_refund` bertambah — **kumulatif**, dan `qty` **tidak**
>   dikurangi. Berapa yang dipesan dan berapa yang dikembalikan adalah dua fakta
>   berbeda, dan struk asli harus tetap terbaca. **Klien wajib menampilkan &
>   menagih `qty − qty_refund`, bukan `qty`.** `line_total` pada baris juga
>   masih nilai asal — hitung ulang dari `harga_satuan × (qty − qty_refund)`.
> - `sales.subtotal/diskon/pb1_amount/total` **sudah** disusutkan; seluruh
>   laporan, rekap kas, dan laba-rugi membacanya apa adanya.
> - `sales.refund_total` = uang yang sudah dikembalikan (kumulatif).
> - `sales.subtotal_asal/diskon_asal/pb1_asal` = jangkar sebelum refund pertama;
>   `null` berarti transaksi ini belum pernah direfund (tidak ada backfill untuk
>   data lama). Diisi sekali dan tak pernah berubah — kalau ikut berubah, refund
>   kedua akan menggerus diskon untuk kedua kalinya.
> - `uang_diterima` ikut turun sebanyak yang dikembalikan pada pembayaran
>   **tunai**, supaya "kembalian" di struk (`uang_diterima − total`) tetap angka
>   yang benar-benar terjadi.
> - HPP & konsumsi bahan dihitung ulang (`hitungUlangBiayaPenjualan`): sajian
>   yang tak jadi dibuat tak memakai bahan, jadi **stoknya kembali sendiri**.
>
> Bisa bertahap: merefund 1 porsi hari ini dan 1 porsi lagi kemudian menghasilkan
> total pengembalian yang sama persis dengan merefund 2 porsi sekaligus.
> Melebihi sisa porsi ditolak **400** dengan pesan berisi nama menunya.

### Slip pesanan (menu & jumlah, TANPA harga)

- `GET /api/penjualan/:id/slip` — [owner/admin/cashier; kasir terkunci cabangnya] — query: `paper?: 58|80` (default 58), `chars_per_line?: int(16..96)` (override), `cut?: "1"` (default tidak memotong), `feed?: int(0..10)` (default 3) — res: `{ data: string (base64 ESC/POS, kirim apa adanya ke printer), teks: string (pratinjau, byte yang sama tanpa perintah kontrol), chars_per_line: int }` — error: **404** (tak ditemukan/terhapus), **403** (kasir cabang lain)
- `GET /api/open-bill/:id/slip` — [cashier] — query & res sama — error: **404** (tak ditemukan atau sudah ditutup)

> **Isinya sengaja tak memuat angka uang sama sekali** — tak ada harga satuan,
> subtotal, diskon, PB1, maupun total. Yang dicetak: judul `PESANAN`, nama
> perusahaan & cabang, nomor nota + antrian (penjualan) atau meja (open bill),
> penanda dine-in/bawa pulang, lalu `2x Nama Menu` per baris beserta catatan
> barisnya, ditutup `Total porsi` (CACAH, bukan rupiah).
>
> **Laci tidak dibuka.** Slip ini bukan pembayaran; `drawerKick` tak bisa
> diminta lewat query dan perintah `ESC p` tak pernah ada di byte-nya.
>
> Baris open bill yang **dibatalkan dapur** (`pesanan_status = "batal"`) tidak
> ikut: slip ini perintah memasak, dan mencetak ulang baris yang dibatalkan
> menyuruh dapur membuatnya lagi.
>
> Penjualan memakai **porsi yang ditagih** (`qty − qty_refund`) — sajian yang
> sudah dikembalikan tak perlu dimasak lagi.

### Bon tagihan (berharga, BUKAN bukti pembayaran)

- `GET /api/open-bill/:id/bon` — [cashier] — query sama dengan `/slip` (`paper?`, `chars_per_line?`, `cut?`, `feed?`) — res: **`BonTagihanResult`** = `{ data: string (base64 ESC/POS), teks: string (pratinjau), chars_per_line: int, arab: { potongan: string[] (base64), lukis: PermintaanLukis[] } | null }` — error: **404** (tak ditemukan atau sudah ditutup)

> **`arab` — bon dwibahasa untuk perusahaan Arab Saudi** (selain Saudi selalu
> `null`). Printer thermal tak punya huruf Arab, dan server tak bisa
> menggambarnya; ponsel bisa. Maka server menyusun bon yang SAMA dalam Inggris
> + Arab dan memotongnya tepat di tiap baris berhuruf Arab:
> `potongan.length === lukis.length + 1`. Klien melukis `lukis[i]` (bentuknya
> `PermintaanLukis` di `packages/shared/src/escpos.ts`: `kiri`, `kanan`,
> `rata`, `tebal`, `ukuran`, `lebarTitik`) menjadi gambar 1 bit selebar
> `lebarTitik`, memangkas kolom byte kosong di kanannya, lalu menyusun
> `potongan[0]`, raster `GS v 0` gambar 0, `potongan[1]`, … — byte yang sama
> dengan bila server memanggil pelukis klien secara langsung. **Satu baris
> saja gagal dilukis → cetak `data`** (Inggris saja), yang selalu ada. Klien
> lama yang tak membaca `arab` tetap mencetak `data` seperti sebelumnya.

> **HANYA ADA DI OPEN BILL.** Penjualan yang sudah tercatat berarti uangnya
> sudah diterima; "bon tagihan" untuknya adalah kertas yang menagih sesuatu
> yang sudah lunas. `GET /api/penjualan/:id/bon` **tidak ada** (404) — yang
> dibutuhkan di sana cetak ulang struk.
>
> Kertas yang diminta tamu saat selesai makan, untuk memeriksa pesanannya dan
> tahu berapa yang harus disiapkan. Sesudah membayar ia menerima **struk**.
>
> **Isinya memuat rupiah, tapi TIDAK PERNAH menyatakan sudah dibayar.** Yang
> dicetak: judul `BON TAGIHAN`, `BELUM DIBAYAR`, perusahaan & cabang, waktu,
> dine-in/bawa pulang, meja & nama tamu, baris item berikut harga satuan dan
> total baris, lalu `Subtotal` / `PB1` / `TOTAL` / `Total porsi`. Ditutup
> `*** BELUM DIBAYAR ***` + `Bukan bukti pembayaran` — peringatannya muncul
> **dua kali**, sebab yang dibawa pulang orang dari selembar kertas adalah
> baris terakhir yang dibacanya.
>
> **Tak ada baris pembayaran sama sekali** — tak ada metode bayar, tunai
> diterima, kembalian, maupun "Terima kasih!". Ditegakkan struktural: tipe
> `BonData` di `packages/shared` memang tak punya kolom-kolom itu.
>
> **Tak ada nomor nota dan tak ada nomor antrian** — keduanya lahir saat
> penjualan tercatat, dan bon ini justru ada sebelum itu.
>
> **Laci tidak dibuka**, dengan alasan yang lebih tajam daripada di slip:
> membuka laci saat bon diminta membuat tamu mengira pembayarannya sudah
> tercatat.
>
> Baris yang **dibatalkan dapur** tidak ikut ditagih — di sini artinya menagih
> tamu untuk makanan yang tak pernah datang.
>
> **Angkanya PRA-DISKON.** Bill tak menyimpan potongan; diskon diputuskan di
> layar pembayaran. Karena itu kertasnya sendiri menutup dengan "Diskon (bila
> ada) dihitung saat pembayaran" — kalimat itu **hilang** bila klien mengirim
> diskon yang sudah diputuskan (hanya web bisa; endpoint ini selalu 0). PB1
> dihitung `hitungPb1` yang sama dengan `createSale`, jadi bon dan struk tak
> bisa berselisih karena pembulatan.

## `/api/produksi` dan `/api/pembelian` — Tambah stok (pabrik) (`modules/produksi/routes.ts`)

> Kedua mount dibuat oleh factory yang sama `buatRuteTambahStok(tipe)` (`produksi`
> → `"produksi"`, `pembelian` → `"beli"`), jadi set rutenya identik. **Group
> guard keduanya: [owner/admin, ATAU `tim` di Central Kitchen]; khusus
> `/produksi/*` juga role `kitchen`/`bar` (produksi lokal cabangnya).** Beda:
> `/kirim-hasil` khusus produksi, `/laporan-harga` khusus beli. Ganti `{mod}`
> dengan `produksi` atau `pembelian`.

> ### ⚠️ SATUAN BARIS FAKTUR — `qty` SELALU dalam `satuan`, bukan `satuan_beli`
>
> **Cara termudah & paling aman: JANGAN merangkai sendiri — pakai `qty_teks`.**
> Tiap baris faktur & kiriman membawa dua field yang sudah ditulis server dari
> satu fungsi bersama (`qtyTeks()` di `packages/shared`):
>
> | Field | Isi | Cara pakai |
> | --- | --- | --- |
> | `qty_teks` | `"900 gr"` | **tampilkan apa adanya** |
> | `qty_setara` | `"≈ 0,9 kg"`, atau `null` bila bahan tak berkemasan | pelengkap — boleh di samping, **tak boleh menggantikan** |
>
> Angkanya sudah diformat gaya Indonesia (`2.000`, `0,9`); `qty` mentah tetap
> dikirim untuk perhitungan. Web memakai field yang sama, jadi web & mobile
> mustahil berbeda satuan. Sisanya di bawah ini adalah aturan yang mendasarinya
> — tetap berlaku, tapi tak perlu diketik ulang di klien.
>
> Aturannya satu kalimat: **tampilkan `qty` bersama `satuan`.** Titik.
>
> | Field | Artinya | Boleh dipasangkan dengan `qty`? |
> | --- | --- | --- |
> | `satuan` | satuan kerja/resep (`gr`, `ml`, `botol`, `pcs`) | ✅ **ya — ini pasangannya** |
> | `satuan_beli` | satuan kemasan saat BELANJA (`kg`, `dus`); `null` = beli langsung dalam `satuan` | ❌ tidak — harus dibagi `isi` dulu |
> | `is_batch` | **asal-usul input**, bukan satuan: `true` = user mengetiknya dalam kemasan | ❌ tidak — jangan tampilkan kata "batch" sebagai satuan |
>
> Saat faktur dibuat, server SUDAH mengonversi input ke satuan kerja:
> `qty = mode === "batch" ? jumlah × isi : jumlah`. Jadi begitu baris tersimpan,
> `qty` tidak pernah lagi berada dalam satuan kemasan — sekalipun `is_batch` true.
>
> Konversi ke kemasan (hanya untuk dokumen belanja) = `qty ÷ isi`, dan **lewati
> bila `satuan_beli` null atau `isi` ≤ 1** — persis yang dilakukan
> `DokumenBelanjaModal.tsx`:
>
> ```
> Sayur   → satuan "gr", satuan_beli "kg", isi 1000, qty 900
>   ✅ "900 gr"            (qty + satuan)
>   ❌ "900 kg"            (qty + satuan_beli → salah 1000×)
>   ℹ️ "≈ 0,9 kg"          (qty ÷ isi, untuk dokumen belanja saja)
>
> Mie basah → satuan "gr", is_batch true, qty 2000
>   ✅ "2.000 gr"
>   ❌ "2000 batch"        (is_batch itu cara input, bukan satuan)
> ```
>
> **Endpoint yang membawa `qty_teks`/`qty_setara`:** `GET /api/produksi`,
> `GET /api/pembelian`, `GET /api/penerimaan` (+ `qty_dipesan_teks`),
> `GET /api/transfer-stok` (pada `items[]`). `GET /api/transfer-stok/saldo`
> memakai nama yang menyesuaikan artinya: `tersedia_teks`/`tersedia_setara`
> (sisa siap kirim, yaitu `saldo − dalam_jalan`).

- `POST /api/{mod}/faktur` — req `FakturBody`: `{ branch_id?: uuid, tujuan_branch_id?: uuid|null (KHUSUS BELI, manajemen: cabang STORE tujuan kirim — barang tiba di cabang faktur lalu dikirim & diterima di Penerimaan cabang; baris bertujuan TIDAK auto-confirm), supplier_id?: uuid|null, no_faktur?|null (max60), catatan?|null, worker_id?: uuid|null (produksi: OPSIONAL — bila kosong pelaksana terisi otomatis dari aktor yang memajukan tahap ke "dikerjakan"), items: [{ingredient_id:uuid, mode:"pcs"|"batch", jumlah:number(>0), storage_location_id?:uuid|null, total_harga?:number(≥0)|null}] (min 1) }`. `branch_id` boleh cabang STORE (beli langsung di cabang — barang Tiba langsung masuk stok cabang itu; produksi di cabang store = produksi lokal, hasil masuk stok cabang itu). — res: **201** `{ faktur_id, nomor, status:"rencana", jumlah_baris, beli_otomatis: { faktur_id, nomor, jumlah_baris } | null }` — `beli_otomatis` (jalur PRODUKSI): faktur BELI yang lahir otomatis di cabang sama untuk bahan mentah resep yang KURANG atau yang sisa stoknya bakal jatuh **di bawah stok minimum** setelah produksi (`kurang = kebutuhan resep + stok_minimum − saldo`, dibulatkan per kemasan + MOQ `min_beli`; hanya bahan jalur beli ber-lacak-stok; null bila tak ada). — error: **400** (supplier/ingredient/storage/tujuan invalid, jalur pengadaan salah, tujuan pada produksi), **403** kasir luar cabang / non-manajemen pakai tujuan, **404** ingredient tak ada
- `POST /api/{mod}/tahap/:fakturId` — req `TahapBody`: `{ ke: "dikerjakan"|"menunggu"|"dikonfirmasi", items?: [{id:uuid, qty:number(>0), harga?:number(≥0)|null, exp?: "YYYY-MM-DD"|null (override tanggal kedaluwarsa lot saat baris MASUK STOK, target ≥ "menunggu"; kosong = otomatis `tanggal masuk + masa_simpan_hari` bahan; diabaikan utk target lain)}], dana_cair?:number|null, realisasi?:number|null, selisih_catatan?|null (max300), tujuan_branch_id?:uuid|null, tujuan_storage_id?:uuid|null, paksa?:bool }` — res: `{ ok, status, jumlah_baris }` — error: **400** (tahap tak urut, tujuan lintas cabang, dll), **403**, **404**, **409** (bahan mentah kurang → pesan kekurangan kecuali `paksa`; **kiriman beralamat cabang di-`ke:"dikonfirmasi"`** — wajib lewat tombol Terima di `/api/penerimaan`, lihat "Satu barang, satu pintu"; atau status berubah konkuren). `ke:"dikonfirmasi"` **wajib menyertakan `items`** — bentuk seluruh-faktur menolaknya dengan **400** (`Sertakan "items" … atau pakai endpoint /konfirmasi`). Saat baris MASUK STOK (`menunggu`), rak simpan yang kosong otomatis diisi **rak default bahan** di cabang baris (Tempat Penyimpanan) — berlaku jalur items maupun non-items; baris bertujuan cabang lain tetap tanpa rak (transit) sampai diterima di cabang.
  - **ALAMAT IKUT BARANG.** Bila `tujuan_branch_id` diisi dan targetnya ≥ `menunggu`, baris berpindah cabang: `branch_id` **dan** `tujuan_branch_id` sama-sama menjadi cabang tujuan, `dari_branch_id` menyimpan cabang pengirim pertama. Keduanya WAJIB berubah bersama — layar Penerimaan cabang hanya menampilkan baris yang `branch_id == tujuan_branch_id`. Sesudah ini barisnya tetap `menunggu` sampai **diterima** di `POST /api/penerimaan/:fakturId/terima`; stok cabang tujuan baru bertambah pada saat itu, dan `POST /{mod}/konfirmasi` menolaknya dengan **409**.

> ### `items[].qty` = REALISASI, boleh lebih/kurang dari rencana
>
> RAB adalah **rencana**, bukan pagu. Sayur direncanakan 900 gr tapi hanya
> dijual per kilo → yang benar-benar dibeli 1.000 gr, dan angka itulah yang
> harus tercatat. Hal yang sama berlaku pada produksi (hasil sering meleset
> dari target). Satu-satunya batas qty adalah **> 0**.
>
> | `items[].qty` vs qty baris | Yang terjadi |
> | --- | --- |
> | **kurang** | **split** — bagian yang maju jadi baris BARU, sisanya tetap di tahap sekarang sebagai tugas; harga RAB dibagi prorata |
> | **sama** | seluruh baris maju apa adanya |
> | **lebih** | seluruh baris maju, `qty` baris **diperbarui ke angka realisasi**; tak ada sisa tugas |
>
> **Harga saat qty lebih:** bila `items[].harga` dikirim, itu harga riil dan
> menang (`harga_tebakan` → `false`). Bila tidak, harga RAB **diskalakan**
> `total_harga × qty_baru ÷ qty_lama` dan hasilnya ditandai
> **`harga_tebakan = true`** — angka hasil skala tak pernah dilihat manusia,
> jadi ia dikecualikan dari kolam median harga acuan (invarian yang sama dengan
> perbaikan lingkaran umpan balik harga).
- `POST /api/{mod}/kirim/:fakturId` — req: `{ tujuan_storage_id?: uuid|null }` — res: `{ ok, tujuan, jumlah_baris }` — error: **400** (belum ada yang siap / cabang/storage tujuan invalid), **403** bukan staf CK
- `POST /api/produksi/kirim-hasil/:fakturId` — **produksi saja** (pembelian → **404**) — req: `{ tujuan_storage_id?: uuid|null, items?: [{ingredient_id:uuid, qty:number(>0)}] }` — res: `{ ok, faktur_id, nomor, tujuan, jumlah_baris }` — error: **400** (tak ada yang dikirim / stok CK kurang / tujuan invalid / **qty bukan kelipatan kemasan** untuk bahan `pengadaan:"beli"` yang tak boleh eceran — lihat "Kelipatan kemasan pada kiriman" di `/api/transfer-stok`), **403**
- `GET /api/{mod}/dana/:fakturId` — res: `{ rows: [{id,tipe,nominal,catatan,oleh,waktu}], total }` — error: **404**
- `POST /api/{mod}/konfirmasi/:fakturId` — **hanya untuk barang yang TIDAK ke mana-mana** (tanpa `tujuan_branch_id`) — res: `{ ok, jumlah_baris }` — error: **404** tak ada / sudah dikonfirmasi, **409** kiriman beralamat ke cabang → selesaikan lewat `POST /api/penerimaan/:fakturId/terima`
- `GET /api/{mod}/log/:fakturId` — res: `{ rows: [{id,aksi,detail,oleh,waktu}] }` — error: **404**
- `POST /api/pembelian/laporan-harga/:fakturId` — **[gate grup: owner/admin ATAU `tim` di Central Kitchen — TANPA penyempitan tambahan]**, **beli saja** (produksi → **400**) — req: `{ items: [{id:uuid, total_harga:number(≥0)}] (min1), perbarui_acuan?: bool }` — res: `{ ok, jumlah }` — error: **400**, **404**. Selain memperbarui `total_harga` baris (harga riil utk HPP FIFO/resep), harga acuan tiap bahan yang dilaporkan (`harga_beli`) disegarkan ke **median** harga/satuan lot beli dikonfirmasi yang berharga (acuan RAB; fallback harga baris dilaporkan bila belum ada lot berharga).
  - **`perbarui_acuan` default `true`** — klien lama tak berubah perilaku. Kirim `false` untuk mencatat nota **tanpa** menyentuh harga acuan bahan (mis. nota beli eceran darurat yang tak mewakili harga pasar).
  - **Karyawan CK boleh melapor.** Yang belanja dan memegang notanya adalah tim Central Kitchen; bila hanya manajemen yang boleh menyimpan, harga riil baru masuk saat manajemen sempat menyalinnya — dan selama belum, RAB belanja berikutnya memakai harga basi. Pengamannya bukan peran melainkan (a) pratinjau `/dampak` yang menampilkan pergeseran food cost tiap menu **sebelum** apa pun ditulis, dan (b) `updated_by` + `laporan_harga_at` yang tersimpan di tiap baris yang dilaporkan (tampil sebagai `diubah_oleh` di `GET /api/pembelian`). Peran `cashier`/`kitchen`/`bar` dan `tim` di cabang **store** tetap **403** lewat gate grup.
  - **Kolam median hanya memuat lot yang harganya pernah dilihat manusia** (`productions.harga_tebakan = false`): harga diisi di faktur, dilaporkan lewat endpoint ini, atau direalisasi di `POST /{mod}/tahap`. Faktur yang dibuat **tanpa** `total_harga` memakai tebakan `qty × harga acuan saat itu`; bila tebakan ikut dihitung, harga acuan menyeret dirinya sendiri (acuan → tebakan → median → acuan) dan HPP seluruh menu hanyut naik tanpa ada yang mengubah harga jual.
- `POST /api/pembelian/laporan-harga/:fakturId/dampak` — **[gate grup: owner/admin ATAU `tim` di Central Kitchen — TANPA penyempitan tambahan]**, **beli saja** (produksi → **400**) — req: `{ items: [{id:uuid, total_harga:number(≥0)}] (min1) }` — res: `DampakLaporanHarga` `{ food_cost_maks, bahan: [{ingredient_id, nama, satuan, acuan_lama, acuan_baru, jumlah_menu_terdampak}], menu_lewat_ambang: [{menu_id, nama, food_cost_lama, food_cost_baru}] }` — error: **400**, **404**. Pratinjau **tanpa menulis apa pun**: memakai fungsi hitung yang sama dengan endpoint di atas, jadi angkanya identik dengan hasil bila disimpan. POST (bukan GET) karena dampak bergantung pada angka yang sedang diketik user. `menu_lewat_ambang` hanya memuat menu aktif yang **menyeberang** ambang food cost (bukan yang sudah di atas ambang sejak awal).
- `POST /api/{mod}` — req `TambahStokBody`: `{ branch_id?:uuid, ingredient_id:uuid, qty?:number(>0), batch:bool=false, total_harga?:number(≥0)|null, catatan? }` (refine: `batch` ATAU `qty` wajib) — res: **201** row production + `{ bahan }` — error: **400**, **404**
- `GET /api/{mod}` — query: `branch_id?` (atau `all`), `dari?`, `sampai?`, `tanggal?`, `page?` (default 1), `per_page?` (default 20, maks 200) — res: `{ rows, total, page, per_page, total_pengeluaran, ringkas }` (tiap row memuat `harga_tebakan` (bool — `total_harga` masih tebakan, belum pernah dilihat manusia: estimasi RAB / belanja otomatis / hasil skala saat realisasi melebihi rencana; baris bertanda ini dikecualikan dari median harga acuan), `rencana_id` + `permintaan_nomor` (PM-xxxx) bila faktur lahir dari permintaan Tambah Stok dari Menu; juga `exp_date` (tanggal kedaluwarsa lot — terisi saat baris masuk stok; NULL utk transfer stok/kirim-hasil karena lot asal tak diketahui) dan `masa_simpan_hari` master bahan; juga `produksi_di` + `divisi_produksi` bahan — dasar badge divisi Kitchen/Bar pada faktur produksi cabang; juga `diterima_oleh` (nama penerima, dari `confirmed_by`) + `diterima_pada` (`confirmed_at`) — untuk barang beralamat cabang keduanya HANYA bisa terisi lewat tombol Terima di `/api/penerimaan`, jadi kosongnya berarti barang itu memang belum diterima siapa pun). **Role `kitchen`/`bar`: daftar otomatis DISARING per divisi** — baris resep produksi-cabang milik divisi lain tidak dikembalikan (bar tak melihat pekerjaan kitchen dan sebaliknya; baris lain seperti kiriman/bahan CK tetap tampil). Owner/admin melihat semuanya.
  - **`ringkas: RingkasPengadaan`** — `{ harus_dikerjakan, selesai, ditolak, belum_sampai }`, tiap satu `{ faktur: int, bahan: int }`. Dihitung SERVER atas populasi yang sama dengan `total` (perusahaan, cabang, tipe, rentang tanggal, saringan divisi), **bukan** atas `rows`. Sumber ubin ringkasan di atas tabel riwayat.
    - Klasifikasinya per FAKTUR (dikelompokkan lebih dulu), sejajar dengan lencana nav yang juga menghitung faktur: **harus dikerjakan** = punya baris ber-status `rencana`/`dikerjakan`/`menunggu`; **selesai** = tak punya baris begitu dan bukan faktur yang seluruhnya `ditolak`; **ditolak** = seluruh barisnya `ditolak`. Ketiganya saling lepas, jadi `harus + selesai + ditolak == total`.
    - **`belum_sampai`** = bagian dari `selesai` yang barangnya belum sampai: baris `menunggu` beralamat cabang (belum berangkat atau sedang di jalan), atau baris `dikonfirmasi` ber-`untuk_branch_id` (hasil produksi yang sudah masuk stok CK tapi belum di-`kirim-hasil`). Keduanya berbunyi "beres" di papan sementara barangnya tak bisa dipakai siapa pun.
    - Kenapa server, bukan klien: daftarnya berhalaman 20 dan diurutkan "belum selesai dulu". Terukur 2026-09-03 — `/produksi` bertotal **61** faktur, halaman pertamanya memuat **20** faktur yang **kedua puluhnya** belum selesai. Ringkasan yang dijumlahkan dari `rows` karena itu akan selalu berbunyi "0 selesai" sampai halaman terakhir.
- `GET /api/{mod}/faktur/:fakturId` — res: `{ rows: StokMasukRow[] }` — error: **404**. SATU faktur, bentuk baris **identik** dengan `GET /api/{mod}` (kueri & pengayaannya satu fungsi, `ambilBarisFaktur`) — klien merakit `FakturGroup`-nya dengan aturan yang sama seperti dari daftar. Sumber halaman dokumen faktur (`/produksi/:fakturId`, `/pembelian/:fakturId`) di web, yang URL-nya bisa dikirim ke rekan kerja, dicetak, dan disimpan sebagai PDF.
  - **Gerbangnya SAMA PERSIS dengan daftarnya**, dan itu inti keamanannya: `company_id`, `deleted_at IS NULL`, tipe (`produksi`/`beli`), saringan **divisi** untuk role `kitchen`/`bar`, dan penyaring faktur transfer (`TF-`) — semuanya lewat `gerbangPengadaan(auth)` yang dipakai kedua rute (satu definisi, dua pemanggil; dipaku `faktur-halaman-dokumen.test.ts`). Rute detail yang lebih longgar daripada daftarnya adalah pintu samping: `bar` bisa membaca faktur `kitchen` hanya dengan menebak URL.
  - **Cabang diambil dari TOKEN, bukan `?branch_id=`.** Untuk role terikat cabang (`cashier`/`tim`) barisnya harus menyentuh cabangnya (`branch_id` ATAU `dari_branch_id` ATAU `asal_branch_id` — tanpa dua yang terakhir, faktur yang sudah dikirim hilang dari mata CK). Role terikat **tanpa** cabang di token tak melihat apa pun, bukan "semua cabang". Untuk owner/admin cabangnya tidak menyempit sama sekali: tautan tak boleh mati hanya karena pemilih cabang penerimanya sedang di tempat lain.
  - **Satu 404 untuk tiga sebab** — tak ada, bukan milik perusahaan ini, atau di luar jangkauan peran/cabang ini. Membedakannya berarti memberi tahu penebak URL bahwa fakturnya ADA, cuma bukan miliknya. `fakturId` yang bukan uuid juga **404** (bukan 400), supaya jawabannya tak membocorkan bentuk yang benar.
  - Kolom biaya tetap tunduk `bolehLihatBiaya` seperti di daftarnya.
- `PATCH /api/{mod}/faktur/:key` — req `FakturEditBody`: `{ password: string (wajib), supplier_id?:uuid|null, no_faktur?|null (max60), catatan?|null, storage_location_id?:uuid|null, worker_id?:uuid|null, prod_date?: "YYYY-MM-DD" }` — res: `{ ok, jumlah_baris }` — error: **403** password salah, **400** supplier/storage invalid, **404**
- `DELETE /api/{mod}/faktur/:key` — soft delete → Tempat Sampah (tanpa password) — res: `{ ok, jumlah_baris }` — error: **404**

## `/api/penerimaan` — Penerimaan barang di cabang (`modules/penerimaan/routes.ts`)

> Tanpa group role guard → **[any]** anggota perusahaan yang login; cashier/tim
> terkunci ke cabangnya.

> **Satu barang, satu pintu.** Kiriman yang PUNYA alamat cabang
> (`tujuan_branch_id` terisi) **hanya** bisa diselesaikan di sini. Kedua jalan
> pintas lain menolaknya dengan **409**:
> `POST /api/{mod}/konfirmasi/:fakturId` dan
> `POST /api/{mod}/tahap/:fakturId` dengan `ke:"dikonfirmasi"`. Pengirim tidak
> boleh menuntaskan kirimannya sendiri; harus ada orang di cabang tujuan yang
> menekan Terima, dan stok baru bertambah setelah itu.
>
> Karena itu pula `diterima_oleh`/`diterima_pada` pada baris faktur
> (`GET /api/{mod}`) adalah jejak yang bisa dipercaya: satu-satunya penulis
> `confirmed_by` untuk barang beralamat adalah tombol Terima di sini.

- `GET /api/penerimaan` — query: `branch_id?` (atau `all`) — res: `{ rows: [...] }` (kiriman masuk menunggu diterima + ditolak). Hanya yang BELUM selesai; yang sudah diputuskan ada di `/riwayat`
- `GET /api/penerimaan/riwayat` — **jejak penerimaan, satu entri = SATU FAKTUR** — query: `branch_id?` (atau `all`), `dari?`/`sampai?` (`YYYY-MM-DD`, disaring pada **saat diputuskan**, bukan tanggal faktur; keduanya **inklusif** dan dibaca sebagai tanggal di **zona perusahaan** (`companies.timezone`, bawaan `Asia/Jakarta`) — `sampai` memuat hari itu sampai detik terakhirnya, bukan berhenti di tengah malam UTC), `page?` (default 1), `per_page?` (default 20, maks 100) — res: `{ rows: RiwayatPenerimaanFaktur[], total, page, per_page }`. Memuat kiriman yang sudah **diterima/ditolak** lengkap dengan `waktu` (keputusan terakhir), `oleh` (penerima), `hasil` (`diterima`/`sebagian`/`ditolak`), dan `items[]` berisi qty yang benar-benar diterima vs `qty_dipesan` (yang dikirim). Halaman dipotong per **faktur**, bukan per baris — memotong di tengah faktur akan menampilkan kiriman berisi separuh
- `GET /api/penerimaan/anomali` — **pendeteksi kiriman menggantung; nilai sehatnya `jumlah: 0`** — res: `{ jumlah, qty_total, rows: [{id, faktur_id, tipe, status, qty, waktu, bahan, satuan, posisi_sekarang, dikirim_dari, umur_hari}] }`. Memuat baris yang SUDAH berpindah cabang tapi tak lolos gerbang kiriman — barang yang "sudah dikirim" tapi tak bisa diterima siapa pun. Barang yang **belum** dikirim (masih di cabang asalnya) sengaja TIDAK muncul; memunculkannya membuat cabang bisa "menerima" barang yang masih di rak pengirim. Peran terkunci cabang hanya melihat yang mendarat di cabangnya
- `POST /api/penerimaan/anomali/tutup` — **[owner/admin]** hapuskan kiriman menggantung (soft-delete → Tempat Sampah, bisa dipulihkan) — req: `{ ids: uuid[] (1..500), alasan?|null (max300) }` — res: `{ ditutup, dilewati }` — error: **400** daftar kosong, **403** bukan owner/admin. Untuk barang yang cabangnya **sudah dikompensasi manual** (Stok Awal/opname/faktur manual): menerimanya justru menghitung dua kali, karena penerimaan menyetel `waktu = now()` yang jatuh **sesudah** garis Stok Awal. **Daftar `ids` tidak dipercaya** — predikat menggantung dihitung ulang di server dengan definisi yang sama persis dengan `GET /anomali`, lalu `ids` hanya dipakai sebagai irisan; baris sehat mustahil terhapus lewat sini dan dilaporkan di `dilewati`
- `POST /api/penerimaan/:fakturId/terima` — terima semua → stok masuk — res: `{ ok, jumlah_baris }` — error: **404**
- `POST /api/penerimaan/:fakturId/terima-sebagian` — req: `{ items: [{id:uuid, qty_diterima:number(≥0)}] (min1), alasan?|null (max300) }` — res: `{ ok, jumlah_baris }` — error: **400** (baris hilang / qty > dikirim), **404**, **409** status berubah
- `POST /api/penerimaan/:fakturId/tolak` — req: `{ alasan?|null (max300) }` — res: `{ ok, jumlah_baris }` — error: **404**
- `POST /api/penerimaan/:fakturId/batal-tolak` — res: `{ ok, jumlah_baris }` — error: **400** (sudah diterima sebagian), **404**

## `/api/transfer-stok` — Transfer stok antar lokasi (`modules/transfer/routes.ts`)

> **Group guard: [owner/admin, `cashier`, `tim`, `kitchen`, `bar`]** — SEMUA
> peran boleh **MEMBACA**; kasir termasuk, karena cabang perlu tahu barang apa
> yang sedang menuju ke sana.
>
> **Yang boleh MENGIRIM hanya Central Kitchen.** Ditegakkan pada cabang **ASAL**
> (bukan pada peran): `POST` dengan `asal_branch_id` yang bukan cabang bertipe
> `central_kitchen` → **403**, termasuk bila pemanggilnya owner. Cabang — juga
> divisi `kitchen`/`bar` — hanya memantau kiriman masuk lalu menerimanya di
> `/penerimaan`.
>
> Memindahkan stok yang **sudah ada (ready)** dari CK ke cabang, satu faktur
> (nomor **TF-**) berisi BANYAK bahan. Dipakai mis. saat barang kiriman rusak di
> jalan lalu dikirim ulang.
>
> **Representasi & saldo:** satu baris `productions` per bahan dengan pola
> KIRIMAN yang sudah ada — `branch_id` = TUJUAN (menambah saldo tujuan saat
> dikonfirmasi), `asal_branch_id` = ASAL (mengurangi saldo asal saat
> dikonfirmasi), `tujuan_branch_id` = TUJUAN, `dari_branch_id` = ASAL, `tipe` =
> "produksi", `status` = "menunggu", `total_harga` = 0. Konsekuensinya:
> kiriman **otomatis muncul di `GET /penerimaan`** cabang tujuan dan **stok asal
> baru berkurang saat kiriman DITERIMA** (selagi di jalan, stok masih tercatat
> di asal) — sama seperti jalur kiriman lain. Rak simpan diisi otomatis (rak
> default bahan) saat diterima.
>
> **Batas kirim = `saldo − dalam_jalan`.** Karena saldo asal baru berkurang saat
> tujuan mengonfirmasi, saldo mentah masih memuat barang yang fisiknya sudah
> lepas. Barang berstatus `menunggu` yang keluar dari cabang itu (transfer MAUPUN
> kiriman jalur lain) karena itu dipotong lebih dulu — tanpa ini stok yang sama
> bisa dijanjikan berkali-kali dan saldo asal jadi minus saat semua kiriman tiba.
> Transfer dari satu cabang asal juga diserialkan (advisory lock per cabang)
> sehingga dua permintaan bersamaan tidak bisa sama-sama lolos.
>
> **Bukan pekerjaan produksi:** meski menumpang tabel `productions`, faktur
> transfer TIDAK muncul di `GET /produksi` (daftar & badge) — jalurnya hanya
> `/transfer-stok` dan `/penerimaan`.
>
> **Aturan yang sama berlaku di jalur Permintaan Stok:** perencana rencana-menu
> memakai `saldo CK − barang di jalan` saat memutuskan "tinggal kirim dari CK",
> sehingga dua permintaan berturut-turut tidak bisa dijanjikan stok yang sama
> (permintaan kedua otomatis jadi work-order produksi).
>
> **Berdampingan** dengan "Kirim dari stok CK" pada Permintaan Stok: yang itu
> lahir dari rencana menu (`rencana_id` terisi, nomor PR-), yang ini manual/
> ad-hoc (`rencana_id` null, nomor TF-). Pembeda tegas di API: faktur transfer
> adalah faktur yang punya nomor dokumen berjenis `transfer`.
>
> ### ⚠️ Kelipatan kemasan pada kiriman
>
> Barang yang hanya bisa **DIBELI** per kemasan utuh juga hanya boleh **DIKIRIM**
> per kemasan utuh: sayur yang dibeli per kg tak bisa dikirim 900 gr. Aturannya
> memakai predikat yang sama dengan mode belanja (`jumlahFaktur`) supaya keduanya
> tak pernah berbeda pendapat.
>
> **Wajib kelipatan bila SEMUA benar:**
> `pengadaan === "beli"` **dan** `isi > 1` **dan** `boleh_eceran === false`.
> `qty` (selalu dalam `satuan` kerja) harus kelipatan `isi`.
>
> **Bahan `pengadaan: "produksi"` SENGAJA dikecualikan** — di situ `isi` adalah
> UKURAN BATCH, bukan kemasan fisik. CK memproduksi 100 butir baso lalu mengirim
> 40 butir ke cabang adalah alur normal; memaksanya kelipatan 100 akan mengunci
> operasional cabang.
>
> **Pengecualian "kirim habis":** bila `qty` sama persis dengan seluruh sisa yang
> boleh dikirim (`saldo − dalam_jalan`), kiriman tetap diterima walau bukan
> kelipatan. Tanpa ini sisa 900 gr terjebak selamanya di gudang asal karena tak
> akan pernah mencapai satu kemasan penuh.
>
> **Urutan pemeriksaan:** kecukupan stok dinilai LEBIH DULU, kelipatan kemasan
> belakangan — jadi qty melebihi stok tetap memberi pesan "stok kurang", bukan
> pesan kemasan yang menyesatkan.
>
> Berlaku sama untuk `POST /api/produksi/kirim-hasil/:fakturId`.

- `GET /api/transfer-stok/saldo` — query: `branch_id?` (peran terkunci cabang selalu dipaksa ke cabangnya) — res: `{ branch_id, rows: TransferStokSaldoRow[] }` — stok READY di cabang itu: hanya bahan **aktif + berlacak-stok + masih tersisa (`saldo − dalam_jalan > 0`)**. Tiap baris membawa `pengadaan` ("beli"/"produksi") agar UI bisa menandai jenis bahan, `saldo` (fisik) dan `dalam_jalan` (sudah dikirim, belum diterima tujuan) — **yang boleh ditransfer adalah `saldo − dalam_jalan`**. Untuk aturan kemasan tiap baris juga membawa `isi` (isi per kemasan, dalam `satuan` kerja), `satuan_beli` (label kemasan, mis. "kg"; `null` bila tak diisi) dan `wajib_kelipatan` (boolean) — **klien wajib memvalidasi qty di sisi UI memakai `wajib_kelipatan` + `isi`** supaya user tak menunggu 400 dari server. Untuk TAMPILAN sisa siap kirim tersedia `tersedia_teks` (mis. `"900 gr"`, sudah ditulis server) + `tersedia_setara` (mis. `"≈ 0,9 kg"`, `null` bila tak berkemasan) — pakai itu, jangan merangkai `saldo`/`dalam_jalan` dengan satuan sendiri
- `GET /api/transfer-stok` — query: `per_page?` (default 50, maks 200) — res: `{ rows: TransferStokFaktur[] }` (terbaru dulu; tiap faktur memuat `items[]` dengan `pengadaan` & `status` per bahan, plus `status` agregat: `menunggu`/`dikonfirmasi`/`ditolak`/`sebagian`). Peran terkunci cabang — **kasir, `tim`, `kitchen`, `bar`** — hanya melihat transfer yang menyangkut cabangnya (pengirim atau penerima); owner/admin melihat semua
- `POST /api/transfer-stok` — req: `{ asal_branch_id: uuid, tujuan_branch_id: uuid, catatan?|null (max300), client_ref?: uuid, device_id?|null, items: [{ingredient_id: uuid, qty: number(>0)}] (1..100; bahan sama digabung qty-nya) }` — res: **201** `{ ok, faktur_id, nomor (TF-xxxx), asal, tujuan, jumlah_baris }` — error: **400** (asal = tujuan; asal/tujuan Kantor; bahan invalid/nonaktif/tak lacak stok; **qty melebihi `saldo − dalam_jalan` di asal** — dicek di dalam transaksi setelah advisory lock per cabang asal, pesannya menyebut berapa yang masih dalam perjalanan; **qty bukan kelipatan `isi`** untuk bahan `wajib_kelipatan` — pesannya menyebut dua qty terdekat yang sah, mis. `Kirim 1000 atau 2000 gr, bukan 1500 gr`), **403** `asal_branch_id` BUKAN Central Kitchen (berlaku untuk semua peran, owner sekalipun — pesan: `Transfer stok hanya bisa dikirim DARI Central Kitchen — "<nama>" bukan Central Kitchen`) **atau** peran terkunci mengirim dari cabang lain, **404** cabang tidak ditemukan
  > **Idempotensi (`client_ref`).** Opsional, tapi klien yang memindahkan stok sebaiknya mengirimnya: UUID v4 per pengiriman, memakai ledger BERSAMA `(company_id, client_ref)` yang sama dengan `POST /penjualan` dan `POST /stok/opname`. Kiriman ulang dengan `client_ref` yang sama memulangkan **hasil yang identik** (faktur_id & nomor TF- yang sama, **201**) tanpa membuat faktur kedua dan tanpa memindahkan stok dua kali. Tanpa `client_ref`, perilakunya tetap seperti dulu — tiap POST membuat faktur baru. Kuncinya harus mengikat SATU pengiriman: cabut sesudah sukses, agar pengiriman berikutnya dengan bahan & qty yang kebetulan sama tidak dianggap ulangan.
- `POST /api/transfer-stok/:fakturId/batal` — batalkan transfer yang belum diproses tujuan (baris masuk Tempat Sampah) — res: `{ ok, jumlah_baris }` — error: **403** bukan pengirim, **404** bukan faktur transfer, **409** sudah diterima/ditolak di tujuan

## `/api/supplier` — Supplier (`modules/supplier/routes.ts`)

- `GET /api/supplier` — [any] — res: `SupplierDto[]`
- `POST /api/supplier` — [any] (quick-add saat input faktur) — req: `{ nama: string, telepon?|null, alamat?|null, catatan?|null, kategori?|null (max30 — kategori bebas utk pengelompokan/filter, mis. "sayur"/"kemasan"), is_active?: bool }` — res: **201** `SupplierDto` (ber-`kategori`) — error: **409** ada
- `GET /api/supplier/:id/kartu` — [any] — res: `SupplierKartu` (riwayat beli + ringkasan + bahan terkait) — error: **404**
- `PATCH /api/supplier/:id` — [owner/admin] — req: body supplier parsial — res: `SupplierDto` — error: **404**

## `/api/penyimpanan` — Tempat penyimpanan / rak (`modules/penyimpanan/routes.ts`)

- `GET /api/penyimpanan` — [any] — query: `branch_id?` — res: `PenyimpananDto[]` (dengan `petugas` — tiap petugas ber-`aktif`: false = bukan anggota aktif lagi (diarsip/dihapus/dibuat ulang) sehingga DIABAIKAN dalam pembatasan opname — dan `jumlah_bahan`)
- `POST /api/penyimpanan` — [any] (quick-add; cashier cabang sendiri) — req: `{ branch_id?: uuid, nama: string, catatan?|null, is_active?: bool }` — res: **201** `PenyimpananDto` — error: **403** kasir luar cabang, **409** nama ada
- `PATCH /api/penyimpanan/:id` — [owner/admin] — req: parsial `{ nama?, catatan?, is_active? }` — res: `PenyimpananDto` — error: **404**
- `PUT /api/penyimpanan/:id/petugas` — [owner/admin] — req: `{ user_ids: uuid[] }` (replace-set petugas opname) — res: `{ ok, petugas }` — error: **400** bukan anggota, **404**
- `GET /api/penyimpanan/:id/bahan` — [any] — res: `{ ingredient_ids: uuid[], terpakai_lain: uuid[] }` — error: **404**
- `PUT /api/penyimpanan/:id/bahan` — [owner/admin] — req: `{ ingredient_ids: uuid[] (max 2000) }` (replace-set; satu bahan = satu rak per cabang) — res: `{ ok, jumlah }` — error: **400** bahan invalid, **404**

## `/api/meja` — Meja + papan status isi/kosong (`modules/meja/routes.ts`)

Aksesnya sengaja **asimetris**: membaca terbuka untuk seluruh peran cabang
(waiter perlu tahu meja mana yang kosong), mengubah master meja tidak.

- `GET /api/meja` — [any] — query: `branch_id?` — res: `MejaDto[]`
- `GET /api/meja/status` — [any] — query: `branch_id?` — res: `MejaStatusDto[]` — **hanya meja `dine_in`**
- `POST /api/meja/:id/kosongkan` — **[owner/admin/cashier/tim]** — req: `{ paksa?: bool }` — res: `{ ok: true, status: "kosong", sudah_kosong: bool }` — error: **400** (meja takeaway), **404**, **409** `{ kode: "bill_berjalan", bill_terbuka: N }`
- Bila meja memiliki pesanan QR yang menunggu bayar di kasir, pengosongan mengembalikan **409** dengan `kode` bernilai `qr_menunggu_bayar` dan jumlah `qr_menunggu_bayar` serta `bill_terbuka`. Konfirmasi `paksa: true` menolak pesanan QR yang tertunda dan membiarkan open bill tetap dapat ditagih.
- `GET /api/meja/:id/log` — [any] — res: `MejaKosongLogRow[]` (maks 50, terbaru dulu)
- `POST /api/meja` — **[owner/admin/cashier]** — req: `{ branch_id?: uuid, nama: string, tipe?: "dine_in"|"takeaway", is_active?: bool }` — res: **201** `MejaDto` — error: **403**, **409** nama ada di cabang
- `PUT /api/meja/tata-letak` — **[owner/admin/cashier]** — query: `branch_id?` — req: `{ items: [{id:uuid, pos_x:int(0..100), pos_y:int(0..100)}] (max 500) }` — res: `MejaDto[]`
- `GET /api/meja/ruangan` — [any tenant] — query `branch_id?` — res: **`RuanganDto[]`** `{id, branch_id, nama, pos_x, pos_y, lebar, tinggi}` (persen kanvas denah; `pos_*` = sudut kiri atas). **Baru 2026-11-11.**
- `POST /api/meja/ruangan` — [owner/admin/cashier] — req `{ branch_id?, nama (1..40), pos_x?, pos_y?, lebar?, tinggi? }` (`.strict()`; kotak dirapikan `rapikanRuangan`: ukuran ≥ 8, tetap di dalam kanvas) — res **201** `RuanganDto` — error **409** nama kembar di cabang.
- `PATCH /api/meja/ruangan/:id` — [owner/admin/cashier] — req `{ nama }` — res `RuanganDto` — error **404**, **409**.
- `DELETE /api/meja/ruangan/:id` — [owner/admin/cashier] — res `{ ok: true }`; mejanya tidak terhapus (`ruangan_id` → null) — error **404**.
- `PUT /api/meja/tata-letak` kini juga menerima `ruangan?: [{id, pos_x, pos_y, lebar, tinggi}]`; sesudah menyimpan, `ruangan_id` TIAP meja cabang dihitung ulang dari posisinya (`ruanganUntukTitik`: ruangan terkecil yang memuat titik meja). `MejaDto` membawa `ruangan_id: string|null`.
- **Kasir & Take Away (2026-11-11):** meja bertipe `takeaway` TEPAT satu per cabang (dibuat otomatis, nama "Kasir & Take Away"). `POST /api/meja` dengan `tipe:"takeaway"` saat sudah ada → **409**; `PATCH /api/meja/:id` `is_active:false` pada meja take away → **400**; `DELETE` → **400** (seperti sebelumnya).
- **Nomor antrean take away:** `OpenBillRow` / `OpenBillDetail` / `PesananRow` membawa `nomor_antrean: number|null` dan `SaleRow.nomorAntrean` — urut per cabang per hari bisnis (TA-1, TA-2, …). Diberikan saat bill disimpan (POST) di meja take away atau dipindah ke sana (PUT); dilepas (null) saat dipindah ke dine-in; penjualan dari bill mewarisinya; penjualan langsung di meja take away mengambil nomor baru. `PesananRow.meja_id: string|null` menunjuk meja asal (papan denah).
- `PATCH /api/meja/:id` — **[owner/admin/cashier]** — req: parsial `{ nama?, tipe?, is_active?, branch_id? }` — res: `MejaDto` — error: **403**, **404**, **409** meja masih terisi (khusus `is_active:false`)
- `DELETE /api/meja/:id` — **[owner/admin/cashier]** — res: `{ ok: true }` — error: **400** (takeaway "Ruang Tunggu" tak bisa dihapus), **403**, **404**, **409** meja masih terisi

> ### 🍽 Arti "meja terisi"
>
> Status **tidak disimpan** di mana pun — ia dihitung dari tagihan & transaksi
> yang memang sudah tercatat. Sebuah meja `dine_in` disebut **isi** bila salah
> satu ini benar:
>
> - ada **pesanan QR menunggu pembayaran di kasir** pada shift aktif, atau
> - masih ada **bill belum dibayar** yang menunjuk meja itu, atau
> - ada **transaksi lunas** di meja itu yang belum dibereskan.
>
> **PEMBAYARAN TIDAK MENGOSONGKAN MEJA.** Orang lazim bayar dulu lalu duduk;
> kalau meja langsung hijau begitu dibayar, waiter akan mendudukkan tamu baru di
> meja yang masih ada orangnya. Meja baru bebas ketika seseorang menekan
> **Kosongkan** — satu-satunya hal dari fitur ini yang benar-benar disimpan,
> lengkap dengan siapa dan kapan (`GET /api/meja/:id/log`).
>
> Dua batas memotong perhitungan:
> - **Batas pengosongan** — semua yang lebih tua dari penekanan tombol terakhir
>   sudah dibereskan. Pengosongan biasa hanya memotong transaksi lunas; hanya
>   `paksa: true` yang juga memotong bill yang belum dibayar.
> - **Jendela bergulir 12 jam** — jaring pengaman bila tak ada yang menekan
>   tombol semalaman, sekaligus menjaga dari antrean sinkron offline yang boleh
>   berumur sampai 30 hari.
>
> **Meja `takeaway` ("Ruang Tunggu") tidak punya status** dan tidak muncul di
> `GET /api/meja/status` sama sekali: seluruh penjualan bawa pulang cabang
> menunjuk ke satu baris itu, jadi sekali ia bisa "terisi", ia terisi selamanya.
> Mengosongkannya → **400**.
>
> **Status MEMBERI TAHU, TIDAK MELARANG.** Meja terisi tetap boleh dipilih untuk
> transaksi baru, dan melanjutkan open bill di meja itu justru wajib. Jangan
> menyaring meja terisi dari pemilih meja.
>
> Yang MELARANG bukan status ini, melainkan `POST /api/open-bill`: **satu meja
> dine-in = satu bill berjalan** (**409** `meja_sudah_ada_bill`) — lihat blok
> `/api/open-bill`. Penjualan langsung di meja terisi tetap boleh; yang ditolak
> hanya bill KEDUA.
>
> **DIBAYAR ≠ KOSONG, dan itu memunculkan dua kejadian yang server tak bisa
> membedakan.** Meja `lunas_masih_duduk` yang dipilih lagi bisa berarti *tamu
> yang sama memesan lagi* ATAU *tamu baru duduk di meja yang belum dibereskan* —
> keduanya sah. **Klien WAJIB menanyakannya**, karena kalau ternyata tamu baru
> dan mejanya tak dibereskan, `sejak` tetap menunjuk transaksi tamu SEBELUMNYA:
> papan bilang "sudah duduk 2 jam" untuk orang yang baru lima menit duduk, dan
> salahnya bertahan sampai jendela okupansi 12 jam meluruhkannya.
>
> - *Tamu yang sama* → pakai mejanya apa adanya, dan isikan `konsumen_nama` /
>   `konsumen_wa` ke transaksi baru supaya member/poinnya tak terputus.
> - *Tamu baru* → `POST /api/meja/:id/kosongkan` DULU (meja lunas tak punya
>   tagihan berjalan, jadi langsung **200** tanpa `paksa`), baru pakai mejanya.
>
> `konsumen_nama`/`konsumen_wa` diambil dari transaksi **terbaru** yang masih
> menempati meja itu, dan selalu `null` saat mejanya `kosong` — jadi klien tak
> pernah menawarkan tamu yang sudah dibereskan.
>
> Alur tombol Kosongkan ada **dua tahap**: permintaan pertama pada meja yang
> masih punya bill belum dibayar ditolak **409** `bill_berjalan`; kirim ulang
> dengan `paksa: true` setelah pemakai menegaskan. Bill-nya **tidak dibatalkan
> dan tidak hilang** — tetap ada di `GET /api/open-bill` dan tetap bisa ditagih.
>
> Status sengaja **TIDAK ada di `GET /api/meja`**: daftar master itu di-cache
> lewat ETag (lihat bagian ETag di dokumen ini), dan status hidup akan membuat
> sidik jarinya berubah tiap transaksi. Pakai `GET /api/meja/status` yang tidak
> ber-ETag dan tarik berkala (web memakai 30 detik).

## `/api/open-bill` — Open bill (`modules/open-bill/routes.ts`) — group guard **[cashier only]**

- `GET /api/open-bill` — query: `branch_id?` — res: `OpenBillRow[]`
- `GET /api/open-bill/:id` — res: `OpenBillDetail` (membawa `sidik`, lihat di bawah) — error: **404**
- `POST /api/open-bill` — req `BillBody` + `client_ref?: uuid`, `kiriman?: string (1..40)` (lihat catatan di bawah): `{ client_ref?: uuid, kiriman?: string, branch_id?: uuid, meja_id?: uuid|null, customer_nama?|null, customer_wa?|null, catatan?|null, items: [{id?:uuid, pisah_dari?:uuid|null, menu_id:uuid, qty:number(>0), dine_in_override?:bool|null, catatan?, addons?: [{id, jumlah}]}] (min 1) }` — res: **201** `OpenBillDetail` (+ `kiriman_tersimpan` bila `kiriman` dikirim; tiap baris membawa `addons: AddonBarisDto[]`; `harga_satuan` terkunci TERMASUK add-on) — error: **400** menu invalid/tak tersedia, **403** kasir luar cabang, **404** meja tak ada, **409** `{ kode: "meja_sudah_ada_bill", bill_id }` meja dine-in itu masih punya bill belum dibayar
  > **Idempotensi (`client_ref`).** Opsional: satu UUID v4 per PESANAN, dipakai lagi saat mengulang kiriman yang jawabannya hilang. Ledger-nya sama dengan `POST /penjualan`, kunci `(company_id, client_ref)`. Kiriman ulang membalas **200** berisi bill yang sudah ada dengan isinya yang sekarang (bukan salinan jawaban pertama), dan tidak terkena `meja_sudah_ada_bill`. Bill-nya sudah ditutup → **409** `{ kode: "bill_sudah_ditutup", sudah_dibayar: bool }`; kiriman pertamanya masih dikerjakan → **409** `sebab: "sedang_diproses"`, ulangi sebentar lagi. Server tidak membandingkan isinya: pesanan yang berubah sebelum sempat diulang tetap memakai kunci yang SAMA, lalu klien membandingkan bill yang dipulangkan dengan layarnya dan menyusulkan bedanya lewat `PUT` ke bill itu. Kunci baru untuk pesanan yang sama melahirkan bill Take Away kedua. Penolakan tidak mengunci kuncinya. `PUT` menerimanya juga, dengan aturannya sendiri (lihat di bawah); kunci yang sudah dipakai perintah lain → **400**.
- `PUT /api/open-bill/:id` — req: `BillBody` + `client_ref?: uuid`, `sidik?: string`, `kiriman?: string (1..40)` — res: `OpenBillDetail` (+ `kiriman_tersimpan` bila `kiriman` dikirim) — **add-on baris yang sudah tersimpan TERKUNCI**: kirim `addons` yang sama atau jangan kirim kuncinya (klien lama); berbeda → **400 `sebab: "addon_tidak_valid"`** (pilihan lain = baris baru). `pisah_dari` mewarisi add-on baris asal. Pasangan cadangan tanpa `id` memakai menu + tanda add-on bila `addons` dikirim (tanpa kunci `addons`: per menu, seperti dulu). Slip & bon (`/:id/slip`, `/:id/bon`) mencetak `+ Extra mie x2` (bon: `(+Rp6.000)`) — error: **400** (baris tak ditemukan / tak cocok menunya / dikirim dua kali / `pisah_dari` tak valid / **`baris_bill_tak_bisa_dihapus`** / `addon_tidak_valid`), **404**, **409** `meja_sudah_ada_bill` bila `meja_id` dipindah ke meja yang sudah punya bill lain, **409** `bill_sudah_ditutup` bila bill-nya sudah dibayar atau dibatalkan, **409** `bill_berubah` bila `sidik` yang dikirim sudah tak cocok, atau pesanan QR masuk tepat saat kiriman itu dikerjakan

> ### ✏️ `PUT` itu **perbarui-sebagian** untuk metadata bill
>
> `meja_id`, `customer_nama`, `customer_wa`, dan `catatan`: **kunci yang tidak
> dikirim tidak disentuh**; `null` eksplisit tetap berarti "kosongkan". (Pola
> yang sama dengan `PUT /api/menu/:id`.)
>
> Sebelumnya keempatnya ditimpa tanpa syarat, jadi `PUT` menghapus apa pun yang
> tak ikut dikirim — termasuk `catatan` bill yang tayang di kartu papan dapur,
> dan `meja_id` yang melepas bill dari mejanya (mejanya lalu terlihat kosong dan
> aturan "satu meja dine-in = satu bill" bocor).
>
> **Konsekuensi untuk klien:** kalau layar kalian MENGELOLA sebuah kolom, kirim
> selalu — pakai `null` untuk mengosongkan, jangan menghilangkan kuncinya.
> Kalau tidak mengelolanya, jangan kirim sama sekali. `items[]` tidak ikut
> aturan ini: ia tetap daftar penuh (lihat larangan hapus baris di bawah).

> ### ♻️ `client_ref` pada `PUT` — perubahan yang diulang tak dikerjakan dua kali
>
> Opsional: satu UUID v4 per PERUBAHAN, dipakai lagi hanya untuk mengulang
> perubahan yang jawabannya hilang. Kiriman ulang membalas **200** berisi bill
> yang sekarang tanpa menulis apa pun, juga bila isinya sudah lain: bandingkan
> dengan layar, lalu susulkan bedanya dengan kunci BARU. Bill-nya sudah ditutup →
> **409** `bill_sudah_ditutup`. Penolakan tidak mengunci kuncinya, dan kunci yang
> sudah dipakai untuk bill atau perintah lain → **400**.
>
> Tanpa kunci, mengulang aman selama isinya tidak dipisah server. Yang dipisah
> (porsi tambahan pada sajian yang sudah ditutup dapur, lihat di bawah) ditolak
> **400** `baris_bill_tak_bisa_dihapus`, sebab baris barunya tak ada di kiriman itu.
>
> **Dengan kunci atau `sidik`, `items[]` tanpa `id` selalu baris BARU.** Pencocokan
> per menu hanya berlaku untuk kiriman tanpa keduanya; tebakannya bisa jatuh ke
> baris yang baru ditambahkan perangkat lain dan menimpanya.

> ### 🧬 `sidik` pada `PUT` — layar yang basi ditolak sebelum menimpa
>
> `GET`, `POST`, dan `PUT` memulangkan `sidik`: sidik dari semua yang bisa
> ditimpa sebuah `PUT`, yaitu meja, nama dan WA tamu, catatan bill, dan tiap
> sajian beserta porsi, catatan, dan `dine_in_override`-nya. Kirim balik apa
> adanya di `PUT` berikutnya. Jangan diurai dan jangan dihitung sendiri: cara
> menyusunnya boleh berubah.
>
> Bill-nya sudah lain dari yang dimuat layar itu → **409**, dan tak satu pun
> ditulis:
>
> ```json
> {
>   "error": "Bill ini baru saja berubah di perangkat lain. Buka ulang bill-nya, lalu simpan lagi.",
>   "kode": "bill_berubah"
> }
> ```
>
> Muat ulang (`GET`), satukan dengan yang belum terkirim di layar, lalu kirim
> lagi dengan `sidik` yang baru dan `client_ref` yang baru. Mengulang kiriman
> yang sama tak akan pernah lolos. Jawaban ini juga dipakai bila pesanan QR
> masuk tepat saat `PUT` itu dikerjakan, dengan atau tanpa `sidik`.
>
> Yang TIDAK mengubah `sidik`: status dapur (`pesanan_status`), dan baris yang
> dipisah dapur lewat `porsi_terlihat`. Sajian yang sama dengan catatan dan
> `dine_in_override` yang sama dijumlahkan dulu, jadi layar yang masih
> menampilkannya sebagai satu baris tetap boleh menyimpan.
>
> Tanpa `sidik` perilakunya seperti dulu: perubahan dari layar yang basi bisa
> menimpa catatan sajian, nama tamu, atau porsi yang baru ditambah perangkat
> lain, dan jawabannya tetap **200**. `POST` mengabaikan `sidik`.
>
> #### `kiriman` — satu kunci untuk semua percobaan menyimpan
>
> Jawaban yang hilang di jalan tidak memberi tahu apakah perubahannya tersimpan,
> dan kasir bisa menambah pesanan sebelum menekan lagi. Kunci baru untuk isi yang
> baru akan mengirim pesanan yang sudah masuk dapur sekali lagi. Jadi, di `POST`
> maupun `PUT`:
>
> - Pakai SATU `client_ref` untuk semua percobaan menyimpan sebuah bill, sampai
>   salah satunya diketahui tersimpan. Baru sesudah itu ganti kuncinya.
> - Beri tiap percobaan yang ISINYA berbeda penanda `kiriman` yang berbeda (mis.
>   `"1"`, `"2"`). Isi yang sama memakai penanda yang sama. `kiriman` tanpa
>   `client_ref` → **400**.
> - Kunci yang sama menjamin hanya satu dari percobaan itu yang dikerjakan: yang
>   pertama sampai. Jawabannya, juga jawaban tiap ulangannya, membawa
>   `kiriman_tersimpan`: penanda percobaan yang benar-benar tersimpan.
> - `kiriman_tersimpan` sama dengan yang baru dikirim → isi layar sudah tersimpan.
>   Berbeda → yang tersimpan adalah percobaan yang lama: bandingkan bill yang
>   dipulangkan dengan layar, lalu susulkan bedanya dengan kunci BARU dan `sidik`
>   dari jawaban itu.
> - Simpan isi layar tiap percobaan. Isi percobaan yang tersimpan adalah
>   pembandingnya: bill yang lain darinya diubah perangkat lain, layar yang lain
>   darinya diubah di sini. Membandingkan layar dengan bill saja menghilangkan
>   satu porsi bila keduanya bertambah satu.
>
> Ulangan berkunci dijawab **200** dari bill yang sekarang sebelum `sidik`-nya
> dibaca, jadi `sidik` lama pada kiriman ulang tidak membuatnya ditolak.

> ### 🔒 `PUT` pada bill yang sudah ditutup → **409 `bill_sudah_ditutup`**
>
> Sebuah bill berakhir dengan dua cara: **dibayar** (`closed_at` + `sale_id`
> terisi) atau **dibatalkan** (`DELETE`, `sale_id` tetap null). Sesudah itu ia
> tak bisa disunting lagi:
>
> ```json
> {
>   "error": "Bill ini sudah dibayar — pesanan tambahan harus dibuat sebagai transaksi baru.",
>   "kode": "bill_sudah_ditutup",
>   "sudah_dibayar": true
> }
> ```
>
> `sudah_dibayar` membedakan dua langkah lanjutan yang berbeda: **true** →
> buat transaksi baru; **false** → buat bill baru. Jangan menyimpulkannya dari
> teks `error`.
>
> Layar kasir memegang bill di memori, jadi perangkat kedua yang membayar atau
> membatalkannya tidak terlihat. Sebelum penjaga ini, `PUT` tetap menulis ke
> bill mati lalu menjawab **200 berisi `null`** (karena `loadDetail` menyaring
> bill tertutup) — klien membacanya sebagai sukses dan mengosongkan keranjang,
> sementara pesanan tambahannya tak pernah ditagih. **Perlakukan 409 ini
> sebagai kegagalan yang mempertahankan keranjang**, bukan sebagai bill hilang.

> ### 🚫 `PUT` TIDAK bisa menghapus baris bill
>
> Setiap baris bill yang tak berpasangan dengan `items[]` yang dikirim membuat
> **seluruh** `PUT` ditolak:
>
> ```json
> {
>   "error": "Pesanan yang sudah masuk dapur tidak bisa dihapus dari sini — batalkan per sajian di Papan Pesanan.",
>   "kode": "baris_bill_tak_bisa_dihapus",
>   "item_ids": ["<id baris yang akan terhapus>"]
> }
> ```
>
> Alasannya: bill tayang di **Papan Pesanan** begitu disimpan, jadi setiap
> barisnya sudah dilihat dapur dan bisa saja sudah dimasak. Hard-delete lama
> membuat pekerjaan itu lenyap tanpa jejak siapa pun.
>
> **Penolakan dihitung sebelum satu baris pun ditulis** — bill tidak berubah
> sedikit pun saat 400 (tidak qty, tidak `customer_nama`). Yang **tetap boleh**:
> menambah baris baru, mengubah qty/catatan/`dine_in_override`, `pisah_dari`,
> dan memindahkan meja.
>
> | Perlu | Pakai |
> | --- | --- |
> | Batal **satu sajian** | `POST /api/pesanan/open_bill/:billId/item/:itemId/status` `{"status":"batal"}` — barisnya tetap ada, berjejak |
> | Batal **seluruh bill** | `DELETE /api/open-bill/:id` |
>
> ⚠️ **Jangan syaratkan baris bill ada di katalog.** `GET /api/menu` menyaring
> menu nonaktif, jadi klien yang menyusun keranjang dari katalog akan membuang
> baris bill yang menunya baru diarsipkan — lalu `PUT`-nya kena 400 ini dan
> kasir terkunci dari bill yang tamunya masih duduk. Untuk menampilkan baris
> bill, `items[].menu_nama` + `items[].harga_satuan` adalah sumber yang benar;
> katalog hanya pelengkap (foto, kategori, ketersediaan).

> ### ✂️ `pisah_dari` — memecah porsi SEBELUM bayar
>
> `items[].id` dan `items[].pisah_dari` punya arti berbeda dan tidak boleh
> ditukar:
>
> | Field | Arti | Boleh berulang? |
> | --- | --- | --- |
> | `id` | **pasangan** — baris lama mana yang diperbarui baris ini | **tidak**, 1:1. Dikirim dua kali → **400** |
> | `pisah_dari` | **warisan** — baris ini BARU, tapi mewarisi harga terkunci & status dapur dari baris itu | **ya**, many:1 |
>
> Kirim begini untuk memecah 3 porsi jadi 2 di piring + 1 dibungkus:
>
> ```jsonc
> { "items": [
>     { "id": "B1",          "menu_id": "M", "qty": 2 },
>     { "pisah_dari": "B1",  "menu_id": "M", "qty": 1, "dine_in_override": false }
> ]}
> ```
>
> Baris pecahan mewarisi `harga_satuan`, `menu_nama`, dan trio status dapur
> (`pesanan_status` + siapa + kapan; pecahan baris `batal` atau `selesai` hanya
> sebanyak porsi yang tersimpan). Yang **tidak** diwarisi adalah
> `sajian_takeaway` — memecah porsi justru dilakukan supaya penyajiannya
> BERBEDA, jadi penandanya lahir dari `dine_in_override` baris itu sendiri saat
> bill dibayar.
>
> Ditolak **400**: `pisah_dari` bersamaan dengan `id` (dua maksud bertabrakan),
> menunjuk baris bill lain / tak ada, beda `menu_id`, atau dipakai di
> `POST /api/open-bill` (bill baru belum punya baris untuk diwarisi).
>
> **Tanpa jalur ini** porsi pecahan harus jadi baris baru berharga hari ini —
> pembeli ditagih lebih mahal hanya karena kasir menekan "bungkus satu", dan
> porsi yang sudah matang kembali ke antrean dapur. Sama seperti di pembayaran,
> memecah porsi adalah keputusan **pengemasan**, bukan pesanan baru.

> ### 🪑 SATU MEJA DINE-IN = SATU BILL BERJALAN
>
> Selama masih ada bill belum dibayar di sebuah meja `dine_in`, pesanan tambahan
> **wajib** masuk ke bill itu lewat `PUT /api/open-bill/:id`. `POST` untuk bill
> kedua ditolak **409** dengan badan berkode:
>
> ```json
> { "error": "…", "kode": "meja_sudah_ada_bill", "bill_id": "<uuid>" }
> ```
>
> `bill_id` ikut dikirim supaya klien langsung bisa memuat bill itu tanpa
> mencari. **Baca `kode`, jangan mencocokkan teks pesannya.**
>
> Alasannya dari lapangan: dua bill di satu meja bikin salah satunya tertinggal
> tak tertagih saat tamu pulang, dan tak ada yang tahu sampai selisih muncul di
> tutup kasir.
>
> **DUA PENGECUALIAN.** (1) Meja `takeaway` ("Ruang Tunggu") **dikecualikan** —
> seluruh pesanan bawa pulang cabang menunjuk ke satu baris itu, jadi kalau ia
> ikut dijaga, satu bill bawa pulang yang terparkir memblokir SEMUA pesanan bawa
> pulang berikutnya. (2) Bill **tanpa** `meja_id` tak punya apa pun untuk
> bertabrakan.
>
> Yang TIDAK dijaga: `POST /api/penjualan` di meja yang punya bill berjalan.
> Yang dilarang hanya bill kedua, bukan transaksi kedua.
>
> `PUT` ikut dijaga (pindah meja), dengan pengecualian bill itu sendiri —
> menyimpan ulang bill di mejanya sendiri justru jalur "tambahkan pesanan".
> Tanpa penjagaan di `PUT`, larangannya cuma menutup pintu depan: buat bill di
> meja lain lalu pindahkan.
>
> Barisnya di-`SELECT … FOR UPDATE` per meja di dalam transaksi yang sama dengan
> penyisipannya. Tanpa itu dua perangkat yang menyimpan bersamaan sama-sama
> melihat "belum ada bill" lalu keduanya menyisipkan — aturannya bocor persis di
> jam ramai.
>
> Setelah bill lama dibayar **atau** dibatalkan, mejanya bebas dan boleh punya
> bill baru — kalau tidak, satu bill batal mengunci mejanya selamanya.
- `DELETE /api/open-bill/:id` — req (opsional): `{ kategori?, catatan?, pin_owner? }` — res: `{ ok: true }` — error: **404**; **Sejak 2026-12-03 (pembatalan SEBELUM BAYAR):** membatalkan pesanan open bill yang bernilai (baris belum batal) wajib menyertakan `kategori` (`KATEGORI_BATAL`: `salah_input|dobel_input|pelanggan_batal|pembayaran_gagal|bahan_habis|lainnya`), `catatan?` (wajib untuk `lainnya`), dan `pin_owner` (kasir & peran cabang; owner/admin tak perlu) — tanpa alasan **400** `sebab: "alasan_batal_wajib"`, PIN **403** `sebab` sama dengan refund. Nilai nol (bill kosong / baris sudah batal) tak perlu apa pun. Kejadiannya dicatat di `pembatalan_pesanan` dan tampil di `GET /api/laporan/void-refund` (`jenis: "batal_pesanan"`).

> ### ♻️ Bill yang dibatalkan bisa hidup lagi — dan bisa kehilangan mejanya
>
> Membatalkan bill menandai semua barisnya `batal` + mengisi `closed_at`.
> Mengembalikan satu baris ke antrean dari papan (`POST
> /api/pesanan/open_bill/:id/item/:itemId/status`) **membuka bill itu kembali**
> — disengaja, supaya "dibatalkan lalu ternyata jadi" tidak mustahil ditagih.
>
> Tapi sementara bill itu tertutup, mejanya bebas dan bill LAIN boleh dibuka di
> sana. Kalau saat dibuka kembali mejanya sudah dipegang bill lain, bill yang
> dibuka **dilepas dari mejanya** (`meja_id`/`meja_label` → `null`) dan
> pelepasannya dicatat di `GET /api/pesanan/open_bill/:id/log`. Bill-nya tetap
> hidup dan tetap bisa ditagih; memasang ulang mejanya adalah pekerjaan kasir
> lewat `PUT /api/open-bill/:id` — yang tetap menolak `meja_sudah_ada_bill`
> selama meja itu masih terisi.
>
> Hanya berlaku untuk meja `dine_in`, hanya pada transisi tertutup → terbuka,
> dan hanya bila memang ada bentrok. Pembukaan biasa mempertahankan mejanya.

**`DELETE` = MEMBATALKAN, BUKAN MENGHAPUS.** Barisnya tetap ada: `closed_at`
terisi, **setiap baris item** ditandai `pesanan_status = "batal"`, dan satu baris
riwayat dicatat atas nama pemanggilnya. Yang terlihat kasir sama seperti dulu
(bill hilang dari `GET /api/open-bill` dan `GET /api/open-bill/:id` → **404**),
tapi Papan Pesanan masih menampilkannya di kolom **Batal** hari itu — pembatalan
tanpa jejak persis kebalikan dari "riwayat perubahan status oleh siapa".

**BILL DITUTUP SERVER SAAT DIBAYAR.** `POST /api/penjualan` dengan
`open_bill_id` mengisi `closed_at` + `sale_id` **di dalam transaksi yang sama**.
Klien **tidak perlu** (dan tidak boleh) mengirim `DELETE` sesudah membayar.
Membayar bill yang sudah ditutup → **409**, jadi tombol bayar yang tertekan dua
kali atau antrean offline yang mengirim ulang tak lagi menghasilkan dua
transaksi.

**HARGA BILL DIKUNCI SAAT ITEM DIMASUKKAN.** Tiap baris membawa `harga_satuan`
dan `menu_nama` yang di-snapshot **server** dari katalog saat baris itu dibuat
(nilai kiriman klien untuk harga tidak dipercaya). Inilah yang ditagih saat
bill dibayar — bukan `menus.harga_jual` terbaru.

Pada `PUT`, tiap baris kiriman dipasangkan ke baris lama supaya kuncinya tidak
hilang: pertama lewat `items[].id` (dari `GET`), lalu sisanya dicocokkan per
`menu_id` secara berurutan (tidak untuk kiriman ber-`client_ref` atau ber-`sidik`). **Kirim `id`
untuk baris yang sudah ada** — itu
pasangan yang pasti, dan satu-satunya cara benar bila satu menu muncul di lebih
dari satu baris. Baris tanpa pasangan = tambahan baru → memakai harga hari ini;
baris lama tanpa pasangan dihapus. `qty`/`catatan`/`dine_in_override` boleh
berubah bebas tanpa melepas kunci harga.

**Baris yang sudah ditutup dapur (`pesanan_status` `"batal"` atau `"selesai"`)
tidak ikut membesar.** Porsi yang dikirim melebihi yang tersimpan (baris itu +
pecahan `pisah_dari`-nya) disimpan sebagai baris BARU berstatus `dikerjakan`,
dengan harga terkunci, nama, dan add-on baris asalnya; tanpa itu dapurnya tak
pernah tahu harus membuatnya. Jadi jawabannya bisa memuat satu baris lebih banyak
daripada yang dikirim, dan gerbang stok (`blokir_jual_minus`) ikut menimbangnya.
Kiriman yang sama diulang tanpa `client_ref` → **400**
`baris_bill_tak_bisa_dihapus` (baris barunya belum ada di kiriman itu), jadi
porsinya tak tercatat dua kali: muat ulang bill-nya. Layar yang sudah tahu
barisnya ditutup cukup mengirim menunya lagi sebagai baris baru tanpa `id`.
Baris yang masih `dikerjakan` tetap membesar di tempat.

Berlaku juga saat bill-nya DIBAYAR: `POST /api/penjualan` dengan
`open_bill_item_id` baris `selesai` dan `qty` di atas yang tersimpan melahirkan
dua baris nota, `selesai` sebanyak yang tersimpan dan `dikerjakan` untuk lebihnya.
Harga terkuncinya sama, jadi totalnya tidak berubah. Beberapa item yang menunjuk
baris yang sama dijumlahkan dulu. (Baris `batal` tetap ditolak 409.)

**Baris yang dipisah dapur dikenali walau layarnya belum tahu.** Selesai di papan
hanya menutup porsi yang terlihat di sana (`porsi_terlihat`), jadi satu baris bisa
menjadi dua sesudah bill-nya terbuka di layar kasir. `PUT` dan `POST
/api/penjualan` yang masih menyebut baris asalnya untuk semuanya tetap diterima:
porsi baris barunya diambilkan dari sana. Yang porsinya kurang ditolak seperti
pengurangan biasa (**400** `baris_bill_tak_bisa_dihapus`, **409**
`porsi_bill_tak_cocok`). `sidik` bill-nya juga tidak berubah karena pemisahan itu.

> ### 🍳 `batch` & `batch_teks` pada baris produksi/pembelian
>
> `qty` menjawab **"jadinya berapa"** (selalu satuan kerja, mis. `2100` + `"ml"`).
> Yang dikerjakan orang di dapur adalah **mengulang resep sekian kali** — itu
> `batch = qty ÷ isi`, karena satu batch resep menghasilkan `isi` satuan kerja.
>
> | Field | Isi |
> | --- | --- |
> | `batch` | `number \| null` — mis. `3`; `null` untuk bahan **beli** atau `isi ≤ 1` |
> | `batch_teks` | `string \| null` — mis. `"3 batch × 700 ml"`, `"≈ 2,36 batch × 700 ml"` bila tak pas |
>
> Tampilkan **di samping/bawah `qty_teks`, bukan menggantikannya** — keduanya
> menjawab pertanyaan berbeda. `null` → jangan tampilkan baris apa pun.
> Teksnya ditulis server (`batchTeks()` di `packages/shared/src/satuan.ts`)
> supaya web & mobile mustahil berbeda, sama seperti `qty_teks`.

## `/api/pesanan` — Papan Pesanan Masuk (`modules/pesanan/routes.ts`) — group guard **[owner/admin/cashier/tim/kitchen/bar]**

Layar kerja dapur/bar/kasir di lantai toko. **Ini satu-satunya cara dapur bisa
melihat pesanan yang belum dibayar** — `/api/open-bill` tetap `cashier only` dan
tidak dilonggarkan.

**Owner & admin: LIHAT SAJA** (sejak 2026-11-03). Semua `GET` terbuka untuk
mereka; semua `POST` (status, sajian, per baris maupun pintasan kartu) dibalas
**403** `{ error, sebab: "pesanan_lihat_saja" }` — penjaganya jalan sebelum
kartu dicari. Yang menandai pesanan: cashier/tim/kitchen/bar.

- `GET /api/pesanan` — query: `branch_id?`, `tanggal?` (YYYY-MM-DD, default hari ini TZ perusahaan), `status?` (`dikerjakan|selesai|batal`) — res: `PesananRow[]` — tiap `items[]` membawa `addons: AddonBarisDto[]` (snapshot add-on baris itu, untuk dapur) dan `jenis: "makanan"|"minuman"` (dari kategori menunya saat ini; menu/kategori yang sudah tiada = `makanan`) — dasar hitungan kotak papan grid (`hitungKirimPerJenis`)
- `POST /api/pesanan/:jenis/:id/item/:itemId/status` — **tombol utama papan** — `:jenis` = `open_bill|penjualan`, `:itemId` = `PesananItemRow.id` — req: `{ status: "dikerjakan"|"selesai"|"batal", porsi_terlihat? }` — res: `PesananStatusHasil` = `{ ok: true, status, kartu_status, porsi_baru: [{ id, nama, qty }] }` (`kartu_status` = status kartu setelah diturunkan ulang; `porsi_baru` = yang belum ikut selesai, lihat di bawah) — error: **404** bukan cabangnya / kartu atau barisnya tak ada, **409** status baris baru saja diubah orang lain, **409** bill sudah dibayar (ubah lewat kartu penjualannya)
- `POST /api/pesanan/:jenis/:id/item/:itemId/sajian` — req: `{ takeaway: boolean }` — res: `{ ok: true, sajian_takeaway, total_hpp }` (`total_hpp` = HPP transaksi SESUDAH hitung-ulang; `null` untuk open bill) — error: **404**, **409** bill sudah dibayar. ⚠️ **Menggeser biaya & stok** pada penjualan yang sudah dibayar — lihat blok `sajian_takeaway` di bawah.
  - **Sejak 2026-12-03 (pembatalan SEBELUM BAYAR):** `status: "batal"` pada `:jenis = open_bill` yang bernilai (baris belum batal) wajib menyertakan `kategori` (`KATEGORI_BATAL`: `salah_input|dobel_input|pelanggan_batal|pembayaran_gagal|bahan_habis|lainnya`), `catatan?` (wajib untuk `lainnya`), dan `pin_owner` (kasir & peran cabang; owner/admin tak perlu) — tanpa alasan **400** `sebab: "alasan_batal_wajib"`, PIN **403** `sebab` sama dengan refund. Nilai nol (bill kosong / baris sudah batal) tak perlu apa pun. Kejadiannya dicatat di `pembatalan_pesanan` dan tampil di `GET /api/laporan/void-refund` (`jenis: "batal_pesanan"`).
- `POST /api/pesanan/:jenis/:id/status` — **pintasan "semua baris"** — req: `{ status: …, kategori?, catatan?, pin_owner?, baris_terlihat? }` (aturan pembatalan sama dengan versi per baris) — res: `PesananStatusHasil` tanpa `kartu_status`: `{ ok: true, status, porsi_baru: [{ id, nama, qty }] }` (status **kartu** hasil turunan) — error: sama seperti versi per baris, **tanpa** 409 balapan: perintahnya "jadikan semuanya X", jadi dua orang yang menekannya bersamaan sampai di hasil yang sama
  - ⚠️ **`status:"selesai"` TIDAK menyentuh baris yang sudah `batal`.** Menandai sebuah pesanan kelar bukan alasan menghidupkan lagi sajian yang dibatalkan — porsinya tak pernah keluar dari dapur. Kartunya tetap pindah ke kolom Selesai, karena status kartu hanya menuntut tak ada lagi baris `dikerjakan`. `dikerjakan`/`batal` tetap mengenai semua baris.
  - Di web tombol ini bernama **"Pindahkan ke Selesai"**. Pintasan "batal semua" dan "kembalikan semua" **dihapus dari antarmuka** (endpoint-nya masih menerimanya): membatalkan/mengembalikan sepiring makanan adalah keputusan per sajian, dan satu tombol yang melakukannya serentak menghapus keterangan siapa membatalkan apa.

> ### 👀 `porsi_terlihat` & `baris_terlihat`: yang belum tampil tak ikut selesai
>
> Papan tertinggal sampai satu putaran polling (15 detik di web), dan porsi yang
> ditambah kasir membesarkan baris yang masih `dikerjakan`. Dulu satu ketukan
> Selesai di sela itu ikut menutup tambahannya: ditagih, tak pernah dimasak.
> Karena itu papan menyebut apa yang sedang ia tampilkan:
>
> - per baris: `porsi_terlihat: number` = porsi baris itu di layar;
> - per kartu: `baris_terlihat: [{ id, qty }]` = semua baris `dikerjakan` di layar.
>
> Barisnya selesai sebanyak yang terlihat. Selebihnya menjadi baris BARU berstatus
> `dikerjakan` dengan harga, catatan, penyajian, dan add-on yang sama; baris yang
> tak disebut dalam `baris_terlihat` tidak disentuh. Keduanya disebut dalam
> `porsi_baru` (`[]` bila tak ada): **tampilkan**, supaya dapurnya tahu masih ada
> yang harus dibuat. Baris yang dikirim dengan porsi lebih banyak daripada yang
> tersimpan selesai utuh.
>
> Keduanya opsional, dan tanpa itu semuanya ditutup seperti dulu. Hanya boleh
> bersama `status: "selesai"`, `qty` di atas 0 dan kelipatan 0,01; selain itu
> **400**. Kirim hanya untuk `open_bill`: pada `penjualan` nilainya diabaikan
> karena porsinya tak bisa bertambah lagi, dan yang direfund seluruhnya tampil 0.
> Server yang lebih lama menolak kuncinya (**400** `isian tak dikenal: …`): klien
> yang bisa lebih baru dari servernya mengulang sekali tanpa kunci itu.

> ### 🔝 Urutan papan: yang TERAKHIR DIUBAH di atas
>
> `GET /api/pesanan` mengurutkan kartu dengan kunci
> **`status_pada ?? waktu`, menurun** — bukan `waktu` saja. Dapur menandai sajian
> sepanjang shift, dan kartu yang baru disentuh adalah kartu yang sedang
> dikerjakan orang; itu yang harus ada di depan mata. Kartu yang belum pernah
> disentuh jatuh ke waktu masuknya, jadi pesanan baru tetap muncul di atas dan
> tak ada yang tenggelam.
>
> Klien yang memperbarui kartu secara optimistis **harus mengurut ulang dengan
> kunci yang sama**, kalau tidak kartu yang baru ditandai tetap di tempatnya
> sampai polling berikutnya.
- `POST /api/pesanan/:jenis/:id/sajian` — pintasan "semua baris" — req: `{ takeaway: boolean }` — res: `{ ok: true, sajian_takeaway, total_hpp }` — error: **404**, **409** bill sudah dibayar. Aturan biaya identik dengan versi per baris.
- `GET /api/pesanan/:jenis/:id/log` — res: `PesananLogRow[]` (maks 200, terbaru dulu; `item_nama` = baris yang disentuh, `null` = aksinya mengenai seluruh pesanan)

**Isi papan** — tiga aturan yang sengaja tidak seragam:

1. **Open bill yang masih berjalan — apa pun tanggalnya.** Pekerjaan yang belum
   selesai tak boleh lenyap dari layar dapur hanya karena hari berganti.
2. **Open bill yang dibatalkan pada `tanggal`** (kolom Batal).
3. **Penjualan pada `tanggal`** yang belum dihapus.

Bill yang sudah menjadi penjualan tak pernah ikut — kartu penjualannya yang
mewakili, kalau tidak satu pesanan tampil dua kali sepanjang hari.

> ### 🍽 SATUAN KERJANYA ADALAH BARIS, BUKAN KARTU
>
> Satu bill berisi minuman yang keluar duluan dan gorengan yang menyusul. Status
> setingkat kartu memaksa "semua atau tak satu pun", jadi tak ada cara memberi
> tahu siapa pun sajian mana yang sudah keluar. Karena itu `status` +
> `sajian_takeaway` disimpan **per baris** (`PesananItemRow`), dan yang ada di
> kartu adalah **turunan yang dihitung saat dibaca — bukan kolom tersimpan**:
>
> | Field kartu | Aturan turunannya |
> | --- | --- |
> | `status` | `batal` bila **semua** baris batal; `selesai` bila **tak ada lagi** baris `dikerjakan`; selain itu `dikerjakan`. Kartu tanpa baris = `dikerjakan` |
> | `sajian_takeaway` | `true` hanya bila **semua** baris bertanda bawa pulang |
> | `item_selesai` / `item_batal` | cacah baris per status — untuk ringkasan "2/3 selesai" |
> | `status_oleh` / `status_pada` | perubahan **baris** terbaru pada kartu itu |
>
> Klien **tidak boleh** menyimpan sendiri agregat ini: agregat tersimpan harus
> ikut diperbarui di setiap perubahan baris, dan satu yang terlewat membuat
> papan berbohong. Baca ulang `GET /api/pesanan` setelah tiap aksi.
>
> **Bill ikut tutup/buka mengikuti barisnya.** Bill yang seluruh barisnya batal
> otomatis `closed_at` terisi (lenyap dari pemilih kasir — tak bisa ditagihkan);
> satu baris yang dikembalikan ke antrean **membukanya lagi**. Bill yang sudah
> dibayar tak pernah dibuka ulang oleh papan.

**Status ikut terbawa PER BARIS saat bill dibayar.** `POST /api/penjualan`
dengan `open_bill_id` menyalin `pesanan_status` + penanda penyajian **tiap baris
bill** (dicocokkan lewat `items[].open_bill_item_id`) ke baris penjualannya,
termasuk siapa & kapan yang menandainya, lalu mengisi `sales.asal_open_bill_id`.
Baris yang sudah selesai **tidak kembali ke antrean** saat pelanggan membayar.
`GET .../penjualan/:id/log` menggabungkan riwayat sebelum & sesudah pembayaran,
jadi jejaknya tak terputus.

**Kirimkan `open_bill_item_id`** pada tiap baris saat membayar open bill. Itu
juga yang mengunci harga (lihat `/api/open-bill`); tanpanya baris penjualan
lahir sebagai pekerjaan baru yang belum tersentuh.

> ### 🥡 `sajian_takeaway` — BASIS BIAYA; `is_dine_in` tetap fakta pembukuan
>
> Dua kolom, dua pertanyaan berbeda — jangan disatukan:
>
> | | menjawab | dipakai untuk |
> | --- | --- | --- |
> | `is_dine_in` | di mana pesanan **dimakan** | pemisahan omzet dine-in/bawa-pulang, label meja pada nota |
> | `sajian_takeaway` | apakah **kemasannya terpakai** | `hpp_satuan`, `sales.total_hpp`, `sale_consumptions` (`qtyEfektif()`: bawa pulang memakai kemasan penuh; dine-in melewati kemasan & menghitung pelengkap 50%) |
>
> Tombol "jadikan bawa pulang" **tidak** menyentuh `is_dine_in` — nota & laporan
> omzet tetap membacanya. Tapi ia **memindahkan biaya**, karena sebuah porsi bisa
> dibukukan di meja dine-in lalu akhirnya dibungkus; dusnya benar-benar keluar
> dari rak.
>
> ⚠️ **Menandai baris pada penjualan yang SUDAH DIBAYAR memicu hitung-ulang
> biaya SELURUH transaksi itu** (`penjualan/rekalkulasi.ts`): `hpp_satuan` per
> baris, `sales.total_hpp`, dan `sale_consumptions` ditulis ulang dari
> `sale_items`. Konsekuensinya nyata di layar owner: laba-rugi berubah dan stok
> kemasan berkurang. Operasinya **idempoten** (dihitung dari nol tiap kali, jadi
> TA → dine-in → TA mendarat di angka yang sama) dan `sale_consumptions.waktu`
> **tetap** waktu transaksinya, bukan saat dihitung ulang — kalau tidak,
> konsumsi lama melompat ke seberang garis opname. Respons `sajian` membawa
> `total_hpp` barunya (`null` untuk open bill). Penjualan di Tempat Sampah tidak
> dihitung ulang.
>
> Pada **open bill** tak ada yang dihitung ulang: belum ada biaya terbuku.
> Penandanya ikut ke baris penjualan saat dibayar, dan **di situlah** ia jadi
> basis biaya — jadi TA yang ditandai dapur sebelum pelanggan membayar tetap
> sampai ke angkanya.
>
> Penandanya **lahir sesuai pembukuannya, per baris**
> (`sale_items.sajian_takeaway = !sale_items.is_dine_in`), jadi satu nota bisa
> berisi sajian yang dibungkus dan sajian yang di piring sekaligus — persis yang
> mustahil diwakili satu penanda setingkat transaksi.
>
> **Prasyarat data:** aturan ini hanya bergigi bila ada bahan bertanda
> `is_packaging` di resep menunya. Tanpa itu, HPP bawa pulang = HPP dine-in dan
> menandai TA tak mengubah apa pun. Tandai bahan kemasan lewat centang
> **🥡 Kemasan TA** di Bahan Baku (`is_packaging` pada `POST/PATCH /api/bahan`).
>
> Pada `RiwayatTransaksiRow`, `sajian_takeaway` adalah **turunan**: `true` hanya
> bila SELURUH baris bertanda bawa pulang. Karena itu `sajian_takeaway ==
> is_dine_in` masih berguna sebagai badge "diubah", tapi bacalah arahnya
> hati-hati: `true` pada nota dine-in = semuanya dipindah jadi bawa pulang;
> `false` pada nota bawa pulang = **ada** yang dikembalikan ke piring, belum
> tentu semuanya.

## `/api/shift` — Shift kasir (`modules/shift/routes.ts`) — group guard **[owner/admin/cashier]** (buka/tutup **cashier only**)

- `GET /api/shift/aktif` — [owner/admin/cashier] — query: `branch_id?` — res: `Shift | null` (shift terbuka + rekap live). **HITUNG BUTA:** untuk peran terkunci cabang (kasir/tim) selagi shift masih TERBUKA **dan hitungan belum dikunci**, `hitung_buta: true` dan angka tunai disembunyikan — `kas_sistem`, `penjualan_tunai`, dan `selisih` semuanya `null` (**bukan 0** — nol adalah angka yang sah). `jumlah_transaksi`, non-tunai, dan `modal_awal` tetap tampil. Owner/admin tak pernah dibutakan.
- `GET /api/shift/pantau` — **[owner/admin]** — res: `ShiftPantauRow[]` — pantau operasional SEMUA cabang store: status kasir + rekap **hari ini** (zona waktu perusahaan) + jam operasional + tanda telat buka/lupa tutup. **DUA JENDELA, jangan dicampur:** `penjualan_tunai`/`penjualan_nontunai`/`jumlah_transaksi` berjendela **hari ini** (boleh memuat beberapa shift; nota `campuran` dipecah per metode; refund/void mengurangi metode yang MENGEMBALIKAN uangnya, jadi nota QRIS yang dibayar balik tunai mengurangi `penjualan_tunai`), sedangkan `penjualan_tunai_shift` & `kas_sistem` hanya milik **shift yang sedang terbuka** — `kas_sistem = modal_awal + penjualan_tunai_shift`, angka yang sama dengan `/shift/aktif` dan dengan yang dibandingkan `POST /shift/tutup`. Pada cabang bershift dua, uang shift yang sudah ditutup sudah dihitung dan diangkat dari laci, jadi ia TIDAK boleh ikut di `kas_sistem`.
- `GET /api/shift` — [owner/admin/cashier] — query: `branch_id?` — res: `Shift[]` (shift tertutup, maks 50; **`X-Kakarut-Terpotong: 50`** bila ada yang lebih lama)
- `GET /api/shift/:id` — [owner/admin/cashier; cashier terkunci cabangnya] — res: `ShiftDetail` (= `Shift` + `transaksi: ShiftTransaksiRow[]`, maks 300, urut waktu desc, + `transaksi_terpotong: boolean` — true bila masih ada transaksi lain di luar 300 itu; `jumlah_transaksi` tetap hitungan SEBENARNYA dari agregat tanpa batas, jadi rekap kas tak terpengaruh pemotongan) — error: **403** shift bukan cabang kasir, **404**
- `POST /api/shift/buka` — **[cashier]** — req: `{ modal_awal: number(≥0)=0 }` — res: **201** `Shift` — error: **400** shift sudah terbuka **atau kasir belum absen masuk hari ini** (pesan: "Absen masuk dulu sebelum buka kasir"), **403** luar cabang
- `POST /api/shift/kunci-hitungan` — **[cashier]** — query: `branch_id?` — req: `{ uang_fisik: number(≥0) }` — res: `{ uang_fisik, kas_sistem, selisih }` — error: **400** tak ada shift terbuka, **409** hitungan sudah dikunci dengan nominal LAIN. **Ini "reveal"-nya**: `kas_sistem` & `selisih` dibuka di sini, setelah nominal fisik terkunci. Nominal yang **sama** dikirim ulang tetap **200** (retry jaringan bukan kecurangan). Respons 409 tetap membawa `uang_fisik`/`kas_sistem`/`selisih` milik penguncian pertama, di samping `error`.
- `POST /api/shift/tutup` — **[cashier]** — req: `{ uang_fisik?: number(≥0)|null, catatan?|null, selisih_alasan?|null (max300) }` — `selisih_alasan` diisi `selisih_alasan?.trim() || catatan?.trim() || null`, hanya saat `selisih ≠ 0` — res: `Shift` — error: **400** tak ada shift terbuka / tak ada nominal (belum dikunci & `uang_fisik` tak dikirim), **409** `uang_fisik` berbeda dari yang sudah dikunci. Sudah `kunci-hitungan` → `uang_fisik` boleh dihilangkan. Belum mengunci → wajib diisi (jalur satu langkah untuk klien yang membutakan di UI saja). Selisih (|selisih| > 0,005) → `status_selisih: "menunggu"`; uang PAS → `status_selisih: "pas"` (tak butuh persetujuan). `selisih_alasan` diisi dari field itu, atau dari `catatan` bila tak dikirim (klien lama hanya punya satu kolom catatan).
- `GET /api/shift/selisih` — **[owner/admin]** — query: `status?: "pas"|"menunggu"|"disetujui"|"ditolak"` (default `menunggu`), `branch_id?` — res: `SelisihKasRow[]` (maks 50, urut tutup terbaru). Sumber badge "perlu ACC". Sengaja terpisah dari `/pantau`: selisih yang menunggu bisa berasal dari shift kemarin di cabang yang hari ini belum buka.
- `GET /api/shift/selisih/ringkas` — **[owner/admin]** — tanpa query — res: `RingkasSelisihDto` `{ menunggu: int, terlambat: int, tertua_ditutup_pada: string|null, terpotong: bool }`. **Sumber lencana nav "Operasional Cabang" + kartu Beranda** — ada supaya antrean putusan bisa DIKETAHUI tanpa membuka halamannya; sebelumnya satu-satunya sumbernya daftar penuh di atas, yang hanya ditarik oleh halaman Operasional sendiri.
  - `menunggu` = hasil saringan PENUH, **tidak** dipotong 50 seperti daftarnya — lencana yang berhenti di 50 mengatakan "tinggal 50" pada antrean yang lebih panjang.
  - `terlambat` = bagian dari `menunggu` yang ditutup lebih lama dari `SELISIH_TERLAMBAT_HARI` (**3**, di `@kakarut/shared`); aturannya `selisihTerlambat()` yang sama dipakai server & web.
  - `terpotong` = kueri menyentuh langit-langit `AMBIL_SELISIH` (200 shift tertutup terbaru), jadi `menunggu` pun bisa KURANG dari sebenarnya. Memakai perhitungan (`antreanSelisih`) yang SAMA dengan daftarnya — aturan "menunggu" diturunkan dari selisih yang hidup, tak bisa jadi `count(*)` di SQL.
- `POST /api/shift/:id/selisih/putuskan` — **[owner/admin]** — req: `{ status: "disetujui"|"ditolak", alasan_tolak?|null (max300) }` — res: `Shift` — error: **400** (shift tak punya selisih; menolak tanpa `alasan_tolak`), **404**, **409** sudah pernah diputuskan (pola sama dengan `POST /pengajuan/:id/putuskan`). `selisih_disetujui_oleh`/`selisih_diputus_pada` terisi pada **kedua** putusan — namanya warisan kolom DB, maknanya **pemutus**, bukan "yang menyetujui". Mencatat KEPUTUSAN saja — `uang_fisik` & `kas_sistem` adalah fakta yang sudah terjadi dan tak pernah diubah; **menolak tidak membuka kembali shift**, ia penanda untuk ditindaklanjuti di luar aplikasi. Kasir **tak bisa** memutuskan selisihnya sendiri (**403** dari guard peran).

> ### ⚠️ Kenapa hitung buta
>
> Kalau kasir bisa melihat "kas seharusnya Rp X" sebelum menghitung laci,
> penghitungan berhenti menjadi pemeriksaan — angka itu tinggal disalin ke
> `uang_fisik` dan selisih apa pun takkan pernah terlihat. Karena itu server
> menyembunyikannya, bukan sekadar menyembunyikannya di UI: di web angka yang
> "disembunyikan di layar" masih terbaca lewat devtools → Network.
>
> **Kenapa perlu `kunci-hitungan`, bukan sekadar buta lalu tutup:** tanpa
> penguncian, kasir bisa MEMANCING angkanya — kirim `uang_fisik: 0`, baca
> selisih yang muncul, lalu kirim ulang dengan nominal yang pas. Sekali
> terkunci nominal tak bisa diubah (409), sehingga melihat kas sistem tak lagi
> bisa memengaruhi apa yang dilaporkan.
>
> **Klien tak boleh menghitung sendiri `modal_awal + penjualan_tunai` sebagai
> pengganti** — itu membatalkan gunanya.

> **Field putusan selisih** (`status_selisih`, `selisih_alasan`,
> `selisih_disetujui_oleh`, `selisih_diputus_pada`, `alasan_tolak`,
> `hitungan_dikunci_pada`) ikut di **setiap** endpoint yang mengembalikan
> `Shift` — termasuk `GET /api/shift` (riwayat cabang), supaya kasir bisa
> melihat nasib selisihnya sendiri tanpa akses layar owner.

> **Tipe baru (shared):**
> - `ShiftTransaksiRow`: `{ id, nomor, waktu (ISO), total, metode: "tunai"|"qris"|"transfer", kasir: string|null }`
> - `StatusSelisih`: `"pas" | "menunggu" | "disetujui" | "ditolak"` — `null` (shift masih terbuka) sengaja dipisah dari `"pas"` (sudah ditutup, tak ada selisih)
> - `SelisihKasRow`: `{ id, branch_nama, ditutup_oleh, ditutup_pada, kas_sistem, uang_fisik, selisih, catatan, status_selisih }` — `catatan` = `selisih_alasan` bila ada, jika tidak `catatan` penutupan
> - `ShiftDetail extends Shift`: `{ ...Shift, transaksi: ShiftTransaksiRow[] }`
> - `ShiftPantauRow`: `{ branch_id, branch_nama, jam_buka: string|null, jam_tutup: string|null, shift_id: string|null, dibuka_oleh: string|null, dibuka_pada: string|null (ISO), modal_awal: number|null, penjualan_tunai, penjualan_nontunai, jumlah_transaksi, kas_sistem, buka_hari_ini: bool, telat_buka: bool, lupa_tutup: bool }` — `penjualan_*` = total HARI INI; meta `dibuka_*`/`modal_awal` hanya terisi bila kasir sedang terbuka.

> **Gerbang Buka Kasir (penting untuk mobile):** transaksi POS (`POST /api/penjualan`)
> HANYA jalan bila ada shift **terbuka** di cabang. Sebelum layar kasir bisa
> dipakai, panggil `GET /api/shift/aktif`; bila `null`, tampilkan gerbang blokir
> "Buka Kasir" dan **jangan** biarkan transaksi. Syarat buka kasir: akun kasir
> **harus absen masuk dulu** hari ini — bila belum, `POST /api/shift/buka` balas
> **400**. Urutan wajib: **absen masuk → buka kasir → transaksi**. Lihat
> `docs/mobile/PROMPT-BUKA-KASIR.md` untuk spesifikasi UI lengkap.

## `/api/sync` — Sinkron antrean offline mobile (`modules/sync/routes.ts`) — group guard **[any]** (per-perintah divalidasi seperti endpoint aslinya)

Satu endpoint generik untuk mengirim BATCH perintah offline yang tersimpan di
perangkat. Server mengeksekusi tiap perintah lewat logika service yang SUDAH
ADA (validasi = aturan endpoint asli), idempoten per `client_ref`.

- `POST /api/sync` — [any] — req `SyncRequest`: `{ device_id?: string|null, commands: SyncCommand[] (1..100) }` di mana `SyncCommand = { client_ref: uuid (idempotency, unik per company), tipe: SyncTipe, waktu: ISO-8601 UTC, payload: <body endpoint asli> }`.
  - res: **selalu 200** `SyncResponse`: `{ hasil: SyncItemResult[] }` (urutan sama dgn `commands`). `SyncItemResult = { client_ref, status: "ok"|"sudah_ada"|"gagal", kode: <HTTP endpoint asli>, data?: <respons endpoint asli — atau data lanjutan saat gagal>, error?: <pesan>, sebab?: <kode penyebab, saat gagal> }`. `sebab` yang ada saat ini: `SebabPenjualanGagal` = `"bill_sudah_dibayar"` | `"bill_dibatalkan"` | `"kasir_belum_dibuka"` | `"shift_tidak_cocok"` — tabel artinya di blok `POST /api/penjualan`. **Hanya `bill_sudah_dibayar` yang berarti transaksinya sudah tercatat**; sisanya berarti TIDAK, jadi perintahnya tak boleh dibuang dari antrean. Penolakan yang tersimpan di ledger dibalas **utuh** saat retry — `sebab` & `data` ikut, jadi konteksnya tidak hilang..
  - **Fase 1 `tipe`** (dieksekusi langsung lewat service; `waktu` = timestamp kejadian yang dibukukan): `shift_buka` (payload `{ branch_id?, modal_awal?=0 }`), `penjualan` (payload = body `POST /penjualan`), `absen_saya` (body `POST /absensi/saya`), `absen_stasiun` (body `POST /absensi`).
  - **Fase 2 `tipe`** (di-dispatch ke endpoint asli lewat sub-request internal → middleware + role guard + handler asli berjalan apa adanya; stok berubah **saat sinkron**, boleh minus, `waktu` cukup tercatat di ledger untuk audit): `stok_opname` (payload = body `POST /stok/opname`), `perlengkapan_opname` (body `POST /perlengkapan/opname`), `perlengkapan_pakai` (payload += `supply_id`, sisanya body `POST /perlengkapan/:id/pakai`), `faktur_tahap` (payload += `jalur` `"produksi"|"pembelian"` + `faktur_id`, sisanya body `POST /:jalur/tahap/:id`), `faktur_kirim` (payload += `jalur` + `faktur_id`, body `POST /:jalur/kirim/:id`), `produksi_kirim_hasil` (payload += `faktur_id`, body `POST /produksi/kirim-hasil/:id`), `penerimaan_terima` / `penerimaan_terima_sebagian` / `penerimaan_tolak` (payload += `faktur_id`, sisanya body `POST /penerimaan/:id/terima|terima-sebagian|tolak`).
    - **Path-param di payload**: perintah Fase 2 yang butuh id di URL mengambilnya dari field payload (`supply_id`/`faktur_id`/`jalur`); field wajib yang hilang → item **gagal 400**, `jalur` selain `produksi`/`pembelian` → item **gagal 400**. Sisa field payload jadi body request.
    - **Kode hasil**: `kode` = status HTTP endpoint asli; `kode ≥ 400` → item `status:"gagal"` (mis. role/guard salah → 403, faktur asing → 404) tanpa menghentikan item lain.
  - **Idempotency**: `client_ref` yang sudah tercatat → `sudah_ada` + hasil tersimpan (TIDAK dieksekusi ulang). Aman untuk retry (exactly-once) — berlaku untuk Fase 1 & Fase 2.
  - **Eksekusi berurutan**; item gagal TIDAK menghentikan item lain (kegagalan dilaporkan per item dgn `status:"gagal"` + `kode` + `error`).
  - **Validasi `waktu`**: tolak masa depan (skew +5 mnt) → item **gagal 400**. Batas usia **per tipe**: `penjualan` **30 hari**, tipe lain **7 hari** → lewat batas item **gagal 400**. (Penjualan dilonggarkan karena uangnya sudah diterima kasir — menolaknya berarti transaksi hilang permanen; tipe lain tetap ketat karena mengubah stok jauh ke belakang berbahaya.) `waktu` = timestamp kejadian (bukan jam sinkron).
  - **penjualan (semantik `waktu`)**: dipakai sebagai waktu struk + tanggal bisnis. Gerbang "Kasir belum dibuka" (409) TIDAK berlaku di sync. Sale dibukukan ke shift lewat kolom **`sales.shift_id`** (penautan eksplisit, bukan lagi sekadar disimpulkan dari waktu), dengan dua tahap pencarian:
    1. **Shift yang jendelanya memuat `waktu`** — batas **inklusif di kedua ujung** (`dibuka_pada ≤ waktu ≤ ditutup_pada`; shift terbuka = ujung kanan tak terbatas). Sisi buka diberi toleransi **5 menit** untuk jam perangkat yang mundur, jadi transaksi tepat sebelum shift dibuka tidak hilang.
    2. **Bila tidak ada** — shift terakhir cabang itu yang **ditutup paling dekat sebelum `waktu`**, selama `waktu ≤ ditutup_pada + 6 jam` **DAN** masih tanggal bisnis yang sama (zona waktu perusahaan). Ini kasus "shift ditutup dari web/perangkat lain sementara perangkat kasir offline masih melayani".
    Shift yang sudah tertutup (jalur 1 maupun 2) → sale tetap masuk, **ikut terhitung di rekap & selisih kas shift itu**, dan shift ditandai `ada_transaksi_susulan:true` (lihat DTO `Shift`). Baris transaksinya di `GET /api/shift/:id` bertanda `susulan:true`.
    - **`data` saat ok** memuat `shift: { id, dibuka_pada, ditutup_pada }`, `ada_transaksi_susulan: boolean`, dan `di_luar_jendela_shift: boolean` (true = dibukukan lewat toleransi jalur 2 → beri tahu kasir agar selisih kas shift itu diperiksa). Catatan: tabel `shifts` **tidak punya kolom nomor**, jadi shift dikenali lewat `id` + jam buka/tutup.
    - **Tetap gagal 409** hanya bila benar-benar tak ada shift yang memenuhi (mis. `waktu` di tanggal yang tak punya shift sama sekali, atau `waktu` sebelum shift pertama hari itu di luar toleransi 5 menit). Respons gagal membawa `sebab:"shift_tidak_cocok"` + `data.shift_terdekat` = `{ id, dibuka_pada, ditutup_pada }` shift tertutup terdekat sebelum `waktu`, atau `null` bila memang tak ada.
  - **absen (semantik `waktu`)**: cap masuk/keluar dicatat pada `waktu`; geofence tetap divalidasi dari `lat`/`lng` payload.
  - **Role guard**: sama dgn endpoint asli — mis. `penjualan` oleh non-kasir → item **gagal 403** (bukan gagal seluruh batch).
  - **shift_buka (semantik `waktu`)**: `waktu` jadi **`opened_at` shift** — bukan jam sinkron. Shift yang dibuka 08.00 lalu disinkron 20.00 membuat seluruh penjualan hari itu jatuh di dalam jendelanya secara wajar, tanpa bersandar pada toleransi transaksi susulan. Peran **kasir** saja (non-kasir → item **gagal 403**).
    - **Gerbang absen tetap berlaku**, tapi dinilai pada **tanggal bisnis `waktu`**, bukan hari sinkron: kasir harus sudah absen masuk di tanggal itu. `absen_saya` juga bisa diantre — kirim kronologis dalam batch yang sama, perintah dieksekusi berurutan. Belum absen → item **gagal 400**.
    - **Sudah ada shift terbuka di cabang itu** (mis. manajer membukanya lewat web) → **tetap `ok`**, mengembalikan shift yang ADA dengan `data.sudah_terbuka:true`, dan TIDAK membuat shift kedua (ada indeks unik satu-shift-terbuka-per-cabang). Sengaja tidak digagalkan: penjualan yang bersandar padanya akan kehilangan tempat berpijak.
    - `data` = DTO `Shift` + `sudah_terbuka: boolean`.
- **Online-only (tidak lewat sync)**: login/auth, CRUD master, ACC/persetujuan, laporan, upload foto (mobile unggah `POST /upload` DULU saat online, lalu kirim perintah dgn `foto_url` hasil unggah). **Shift TUTUP tetap online-only** — `closed_at` memakai jam server, jadi menutup shift lewat sync akan mencatat jam yang salah; shift yang dibuka offline tetap terbuka sampai ditutup online.

## `/api/absensi` — Absensi (`modules/absensi/routes.ts`) — group guard **[owner/admin/cashier/tim/kitchen/bar]**

- `POST /api/absensi` — **[owner/admin/cashier]** (inline, kecuali tim) — pindai stasiun — query: `branch_id?` — req: `{ kode: string, foto_url: string (wajib), lat?: number(-90..90)|null, lng?: number(-180..180)|null }` — res: **201** `AbsenResult` — error: **400** (di luar radius geofence / GPS wajib / karyawan nonaktif), **404** kode tak dikenal
- `POST /api/absensi/saya` — [owner/admin/cashier/tim/kitchen/bar] — absen sendiri — query: `branch_id?` — req: `{ foto_url: string (wajib), lat?|null, lng?|null }` — res: **201** `AbsenResult` — error: **400** (geofence / tak ada kode karyawan / nonaktif), **403** bukan karyawan aktif
- `GET /api/absensi` — [owner/admin/cashier/tim/kitchen/bar] — query: `branch_id?`, `tanggal?` (YYYY-MM-DD) — res: `AbsensiRow[]` (masuk-pertama / keluar-terakhir per karyawan) — error: **400** tanggal salah
- `GET /api/absensi/rekap` — **[owner/admin]** (inline, setara `/laporan/*`) — rekap SEBULAN lintas karyawan — query: `bulan?` (`YYYY-MM`, default bulan berjalan di zona waktu perusahaan; nilai ngawur → default), `branch_id?` (`all` = semua cabang), `status?` (`aktif`|`arsip`|`semua`; **bawaan `aktif`**, nilai ngawur → bawaan) — res: `RekapAbsenDto`
  > **`status`** memilih siapa yang masuk daftar: `aktif` = keanggotaan belum diarsipkan; `arsip` = sudah keluar **dan** keluarnya pada/sesudah bulan itu (yang keluar jauh sebelumnya tak punya satu pun hari kerja di sana); `semua` = gabungan. Baris arsip membawa `arsip_pada` (ISO) — `null` berarti masih aktif. Karyawan yang baru bergabung **setelah** bulan itu berakhir tak pernah muncul pada status mana pun.
  > **Aturan hitung** — tak ada tabel jadwal kerja, outlet dianggap buka tiap hari. Tiap tanggal dinilai berurut: ada cap absen → `hadir`; ada pengajuan cuti/libur **berstatus `disetujui`** yang mencakupnya → `cuti`/`libur`; selain itu → `alpa` (inilah `tidak_hadir`). Tanggal **belum lewat**, **sebelum karyawan bergabung**, dan **setelah ia diarsipkan** berstatus `kosong` dan tak pernah dihitung — karyawan baru tidak terlihat alpa sebulan penuh.
  > `harian` selalu sepanjang jumlah hari bulan itu (urut tanggal 1..akhir), jadi klien bisa merendernya langsung sebagai kolom tanpa mengisi lubang.

> **Catatan absensi (penting untuk mobile):** payload QR absen = **string kode
> mentah** (8 digit angka, teks polos tanpa prefix/JSON). Absen **wajib foto**:
> ambil foto → upload ke `POST /api/upload?tujuan=bukti` → kirim `foto_url` hasil
> di body absensi. Pencocokan kode case-insensitive. Input kode manual: keypad
> numerik, maks 8 karakter.


## `/api/pengajuan` — Pengajuan cuti & libur (`modules/pengajuan/routes.ts`) — group guard **[owner/admin/cashier/tim/kitchen/bar]**

> **Semua peran boleh MENGAJUKAN; yang MEMUTUSKAN hanya owner/admin** (gerbang
> inline pada `PATCH`). Hanya pengajuan berstatus `disetujui` yang mengubah
> sebuah tanggal dari "tidak hadir" menjadi cuti/libur di `GET /absensi/rekap`.
>
> **`jenis` TIDAK dikirim klien** — server menurunkannya dari `kategori`
> (`jenisKategori()` di `@kakarut/shared`), sehingga mustahil ada baris "libur"
> berkategori "melahirkan". Daftar kategori resmi ada di konstanta
> `KATEGORI_PENGAJUAN` (8 entri: `tahunan`/`sakit`/`izin`/`melahirkan`/`penting`
> → jenis `cuti`; `mingguan`/`tukar_jadwal`/`tanggal_merah` → jenis `libur`).

- `GET /api/pengajuan` — query: `saya?` (`1` = hanya milik pemanggil), `status?` (`menunggu|disetujui|ditolak`), `dari?`/`sampai?` (menyaring yang **bertindih** rentang itu, bukan yang termuat seluruhnya), `branch_id?` (`all` = semua) — res: `PengajuanRow[]` (menunggu dulu, lalu terbaru).
  > **Peran terkunci cabang (`cashier`/`tim`/`kitchen`/`bar`) SELALU hanya melihat pengajuan MILIKNYA** — berbeda dari `GET /absensi` yang terbuka se-cabang, karena pengajuan memuat alasan pribadi (mis. sakit). `branch_id` diabaikan untuk mereka.
  > **Layar "Pengajuan saya" WAJIB mengirim `?saya=1`.** Untuk owner/admin endpoint ini mengembalikan pengajuan SEPERUSAHAAN, jadi layar milik-sendiri yang memanggilnya telanjang akan memajang pengajuan seluruh karyawan sebagai milik pemakai — berikut alasan pribadinya, dan berikut tombol Batalkan yang memang dituruti `DELETE /api/pengajuan/:id` untuk manajemen. `?saya=1` mempersempit untuk **semua** peran; nilai selain `1` diabaikan.
- `POST /api/pengajuan` — [semua peran, atas nama diri sendiri] — req: `{ kategori, tanggal_mulai, tanggal_selesai, alasan?, lampiran_url? }` (`lampiran_url` = hasil `POST /upload?tujuan=bukti`, mis. surat dokter) — res: **201** `PengajuanRow` — error: **400** kategori tak dikenal / tanggal tak valid / `selesai < mulai` / rentang > 100 hari; **409** bertindih dengan pengajuan sendiri yang masih `menunggu`/`disetujui`
- `PATCH /api/pengajuan/:id` — **[owner/admin]** (inline) — req: `{ status: "disetujui"|"ditolak", alasan_tolak? }` (`alasan_tolak` **wajib** saat menolak) — res: `PengajuanRow` — error: **400** alasan tolak kosong; **404** bukan milik perusahaan ini; **409** sudah pernah diputuskan (tak bisa diubah lagi)
- `DELETE /api/pengajuan/:id` — pemohon membatalkan MILIKNYA selama masih `menunggu`; owner/admin boleh kapan saja — res: `{ ok }` — error: **403** milik orang lain; **409** pemohon membatalkan yang sudah diputuskan; **404** tak ditemukan

## `/api/kebersihan` — Laporan kebersihan harian (`modules/kebersihan/routes.ts`) — group guard **[owner/admin/cashier/tim/kitchen/bar]**

> **Semua peran MEMBUAT laporannya masing-masing** (tim CK maupun tim cabang);
> yang membaca REKAP dan mengatur master area hanya owner/admin (gerbang inline).
>
> Dua aturan yang tak bisa ditawar klien:
> - **`tanggal` TIDAK dikirim klien** — server menurunkannya dari zona waktu
>   perusahaan (`tanggalDi`), persis seperti `attendances.attend_date`. Field
>   `tanggal` di body diabaikan diam-diam, jadi laporan mustahil dibuat mundur.
> - **`branch_id` juga dari server** — diambil dari keanggotaan pelapor saat itu.
>   Akun tanpa cabang (owner/admin di Kantor) → **400**.
>
> **Satu laporan per karyawan × tanggal × sesi** (unique index). Sesi resmi ada
> di konstanta `SESI_KEBERSIHAN`: `pagi` / `siang` / `malam`.
>
> **Foto wajib:** minimal SATU baris checklist harus membawa `foto_url`
> (hasil `POST /upload?tujuan=bukti`); per-baris sendiri tetap opsional.
>
> `area_nama` pada tiap baris adalah **salinan** nama area saat laporan dibuat —
> menghapus/mengganti nama area master tidak merusak laporan lama (`area_id`
> menjadi `null`, namanya tetap terbaca).

Master area (`/area` dan `/rekap` didaftarkan **sebelum** `/:id` agar tidak tertangkap olehnya):

- `GET /api/kebersihan/area` — query: `branch_id?` (`all` = tanpa saringan; **wajib UUID** bila diisi → **400**), `aktif?` (`1` = hanya aktif) — res: `AreaKebersihanDto[]` (urut `urutan`, lalu nama).
  > **Peran terkunci cabang** hanya menerima area yang berlaku untuk lokasinya (`branch_id` null **atau** sama dengan cabangnya) dan hanya yang **aktif**; `branch_id` di query diabaikan untuk mereka.
  > **Manajemen memakai endpoint ini untuk dua hal berbeda, jadi saringannya harus dipilih:** untuk **layar pengisian** kirim `?aktif=1` **tanpa** `branch_id` — daftarnya menyempit ke cabang penugasan sendiri dan hanya yang aktif, yaitu persis yang diterima jalur tulis. Untuk **layar master area** kirim `?branch_id=all` — seluruh area perusahaan apa adanya, termasuk yang nonaktif. Tanpa keduanya, admin bercabang menerima daftar cabangnya sendiri (bawaan "saya sedang jadi pelapor").
- `POST /api/kebersihan/area` — **[owner/admin]** (inline) — req: `{ nama, branch_id?, urutan?, is_active? }` (`branch_id` null/absen = berlaku semua lokasi) — res: **201** `{ id }` — error: **400** cabang bukan milik perusahaan ini
- `PATCH /api/kebersihan/area/:id` — **[owner/admin]** (inline) — req: sebagian dari body di atas — res: `{ ok }` — error: **404** tak ditemukan
- `DELETE /api/kebersihan/area/:id` — **[owner/admin]** (inline) — res: `{ ok }`. Aman terhadap riwayat (lihat catatan snapshot di atas).

Rekap & ringkasan:

- `GET /api/kebersihan/rekap` — **[owner/admin]** (inline) — query: `bulan?` (`YYYY-MM`, **bulan wajib 01–12**; default bulan berjalan di zona waktu perusahaan; nilai ngawur — termasuk `2026-13`/`2026-00` — jatuh ke default, **bukan 500**), `branch_id?` (`all` = semua cabang; **wajib UUID** bila diisi → **400**), `sesi?` (`pagi|siang|malam`; nilai lain diabaikan) — res: `RekapKebersihanDto`.
  > **Day-major**, kebalikan `GET /absensi/rekap`: satu entri = satu HARI (terbaru dulu) berisi laporan semua tim hari itu. Hari tanpa laporan tetap muncul dengan `total: 0` — justru itu gunanya. Bulan berjalan berhenti di hari ini.
- `GET /api/kebersihan/ringkas` — **[owner/admin]** (inline) — res: `{ tanggal, total, kotor }` — hitungan hari ini untuk badge sidebar; sengaja terpisah dari `/rekap` karena di-poll tiap menit.

Laporan:

- `GET /api/kebersihan` — query: `saya?` (`1` = hanya laporan pemanggil), `dari?`/`sampai?` (`YYYY-MM-DD`), `branch_id?` (`all` = semua; **wajib UUID** bila diisi → **400**), `sesi?` — res: `LaporanKebersihanDto[]` (terbaru dulu, maks 200, sudah membawa `items`).
  > **Peran terkunci cabang SELALU hanya melihat laporan MILIKNYA** (sama seperti `/pengajuan`) — laporan ini penilaian kerja, bukan papan pengumuman. `branch_id` diabaikan untuk mereka.
  > **Layar pengisian WAJIB mengirim `saya=1`.** Untuk owner/admin daftarnya berisi laporan seluruh karyawan; layar yang menyebutnya "laporan saya" akan menandai sesi milik orang lain sebagai sudah terisi, lalu mengarahkan tombol Perbarui ke laporan orang lain — dan `PATCH` menolaknya **403**, sehingga pelapornya tak punya jalan mengirim laporannya sendiri. `saya=1` memaksa penyempitan `user_id` untuk **semua** peran.
- `GET /api/kebersihan/:id` — pemilik laporan atau owner/admin — res: `LaporanKebersihanDto` — error: **404** milik orang lain (bagi peran terkunci cabang) atau tak ditemukan
- `POST /api/kebersihan` — [semua peran, atas nama diri sendiri] — req: `{ sesi, catatan?, items: [{ area_id, bersih, catatan?, foto_url? }] }` (1–100 baris) — res: **201** `LaporanKebersihanDto` — error: **400** checklist kosong / area tak dikenal, **sudah dinonaktifkan**, atau bukan untuk lokasi pelapor / area dikirim dua kali / **tanpa foto sama sekali** / akun tanpa cabang; **409** sesi itu sudah dilaporkan hari ini
  > Baris induk + itemnya ditulis dalam **satu transaksi**, jadi laporan tanpa item mustahil ada.
- `PATCH /api/kebersihan/:id` — **pemilik saja**, dan hanya selama masih tanggal yang sama — req: `{ catatan?, items }` (mengganti SELURUH checklist) — res: `LaporanKebersihanDto` — error: **403** milik orang lain; **409** laporan hari sebelumnya **atau** laporan baru saja diperbarui dari perangkat lain; **400** aturan yang sama seperti `POST`
  > `items` **selalu** mengganti seluruh checklist. `catatan` sebaliknya bersifat **patch**: tak dikirim = dibiarkan apa adanya, dikirim `null` = dikosongkan. Penggantian item berjalan dalam satu transaksi, jadi checklist tak bisa hilang separuh jalan.
  > **Dua PATCH bersamaan pada laporan yang sama: salah satunya kalah dengan 409.** Indeks unik `(report_id, area_id)` yang menegakkannya — transaksi saja tak cukup, karena di READ COMMITTED yang kalah menghapus 0 baris lalu tetap menyisipkan set keduanya, dan checklist jadi ganda. Klien cukup memuat ulang laporannya lalu mengirim ulang.
- `PATCH /api/kebersihan/:id/catatan` — **[owner/admin]** (inline) — req: `{ catatan_owner: string|null }` — res: `LaporanKebersihanDto`. Mengosongkan catatan ikut membersihkan `catatan_owner_oleh`/`catatan_owner_pada`.
- `DELETE /api/kebersihan/:id` — pemilik menghapus MILIKNYA pada hari yang sama; owner/admin kapan saja — res: `{ ok }` — error: **403** milik orang lain; **409** pemilik menghapus laporan hari sebelumnya; **404** tak ditemukan

## `/api/profil` — Akun sendiri (`modules/profil/routes.ts`) — [any]

- `GET /api/profil` — res: `ProfilDto` `{ nama, email, role, cabang, employee_code, pin_refund_diatur }`
- `PUT /api/profil/pin` — **[owner/admin]** — req: `{ pin: string (tepat 6 angka), password: string }` — atur/ganti PIN refund (kasir wajib mengetikkan PIN owner/admin saat refund) — res: `{ ok }` — error: **403** password salah, bukan owner/admin, atau akun tamu (`sebab: "akun_tamu"`)
- `GET /api/profil/aktivitas` — res: `{ rows: [...] }` (log aktivitas faktur sendiri, maks 50)
- `GET /api/profil/slip-gaji` — [any] res: `SlipGajiSayaRow[]` — slip MILIK SENDIRI, **hanya periode `final`/`dibayar`** (draft tak ditunjukkan), terbaru dulu
- `GET /api/profil/slip-gaji/:id` — [any] res: `GajiSlipDetailDto` — **404** bila bukan milik pemegang token atau periodenya masih draft
- `POST /api/profil/password` — req: `{ password_lama: string, password_baru: string (min 8) }` — res: **`{ ok: true, token, user, company, branch }`** (bentuk **sesi** yang sama seperti login) — error: **403** password lama salah. **PENTING:** ganti password menaikkan token_version → token LAMA (perangkat/tab lain) langsung jadi **401**. Endpoint ini **menerbitkan token baru** untuk tab/perangkat yang melakukan perubahan agar TIDAK ikut ter-logout — **klien WAJIB menyimpan `token` baru ini menggantikan yang lama**. Perusahaan aktif dipertahankan (penting untuk akun multi-perusahaan).

## `/api/stok` — Stok & opname (`modules/stok/routes.ts`)

- `GET /api/stok` — [any] — query: `branch_id?` — res: array saldo stok (saldo per ingredient)
- `GET /api/stok/kartu/:ingredientId` — [any] — query: `branch_id?`, `dari?`, `sampai?` — res: kartu ledger stok (`KartuStokDto`; mutasi kini juga memuat jenis `kirim` = kiriman keluar/transfer stok ke cabang lain yang sudah diterima) — error: **400** stok tak dilacak, **404**
- `GET /api/stok/fifo/:ingredientId` — [any] — query: `branch_id?` — **KARTU FIFO** satu bahan pada satu cabang: seluruh riwayat masuk/keluar di-walk kronologis, keluar mengonsumsi lot **paling awal masuk** (First-In First-Out). Res: `BahanFifoDto` = lot masuk (qty/harga/terpakai/sisa/exp) + `pemakaian` (terbaru dulu, maks 300; tiap baris membawa `rincian` diambil dari lot mana + `hpp` biaya FIFO) + `saldo` (== saldo ledger) + `defisit` (stok minus tak tertutup lot). Opname disetujui = reset: selisih turun dikonsumsi FIFO, selisih naik jadi lot penyesuaian berharga acuan. — error: **400** stok tak dilacak, **404**
- `GET /api/stok/exp` — [any] — query: `branch_id?`, `hari?=7` (clamp 0..60) — res: `ExpLotRow[]` (lot masuk stok ber-`exp_date` ≤ hari ini + `hari`, urut exp ASC, maks 300 + **`X-Kakarut-Terpotong`**; lot sebelum baseline opname terakhir bahan itu dikecualikan). **APROKSIMASI**: ledger stok agregat tanpa FIFO — `qty_masuk` = qty saat lot masuk, BUKAN sisa lot; `saldo` live bahan disandingkan agar pemakai menilai sendiri. `sisa_hari` = exp − hari ini (negatif = lewat)
- `POST /api/stok/waste` — [owner/admin/cashier/tim/kitchen/bar] (peran terikat cabang hanya cabangnya) — req: `{ branch_id?: uuid, ingredient_id: uuid, qty: number(>0), foto_url: string (min 1, **bukti foto wajib**), catatan?|null (max300) }` — mencatat WASTE (mis. bahan kedaluwarsa) lewat mekanisme penyesuaian yang ada: menulis SATU sesi `stock_opnames` (fisik = saldo − qty, `penyesuaian_kategori:"waste_bahan"`, status `menunggu`) → tampil di Riwayat SO dan **baru memotong stok setelah di-ACC** owner/admin — res: **201** `{ ok, session_id, nomor }` (SO-xxxx) — error: **400** (bahan invalid/tak dilacak, qty > saldo), **403** luar cabang
- `POST /api/stok/opname` — [owner/admin/cashier/tim/kitchen/bar] (inline) — req `OpnameBody`: `{ branch_id?: uuid, catatan?|null, client_ref?: uuid, device_id?|null, items: [{ingredient_id:uuid, qty:number(≥0), foto_url?|null, alasan?|null}] (min 1) }` — res: **201** `{ ok, jumlah, session_id, nomor, ringkasan }` — error: **400** bahan invalid/tak dilacak, **403** (luar cabang / bukan petugas opname rak itu — hanya petugas ANGGOTA AKTIF yang dihitung; penugasan basi diabaikan)
- `POST /api/stok/cek-harian` — [owner/admin/cashier/tim/kitchen/bar] — **CEK STOK HARIAN** (2026-11-11): req `{ branch_id?: uuid, sesi_id: uuid (dibuat perangkat; kirim ulang aman), opname_session_id?: uuid|null, items: [{ingredient_id:uuid, sesuai:boolean}] (1..1000) }` (`.strict()`) — tanpa jumlah, TIDAK mengubah saldo. Bahan `sesuai:false` WAJIB sudah dihitung lebih dulu lewat `POST /api/stok/opname` (selisih/ACC/baseline seperti biasa) dan sesinya dikirim di `opname_session_id` — res: **201** `{ ok, sesi_id, sesuai, tidak_sesuai }` — error: **400** bahan invalid/tak dilacak, tidak sesuai tanpa sesi opname, atau bahannya tak ada di sesi itu; **403** luar cabang / bukan petugas rak itu (aturan sama dengan opname)
  - **Sejak 2026-12-02 (SO Harian = Daily Spot Check):** `sesuai:false` (TIDAK ADA) **tak lagi wajib** disertai `opname_session_id` — bahan itu dicatat sebagai tanda. Bila `opname_session_id` dikirim, hanya bahan yang benar-benar dihitung di sesi itu yang tertaut (sesi asing di cabang → **400**). `GET /api/stok/cek-harian` membawa `perlu_dihitung: CekHarianPerluRow[]` `{ingredient_id, nama, satuan, tanggal}` — bahan yang SO Harian terakhirnya TIDAK ADA tanpa dihitung dan belum dihitung di opname sesudahnya.
  - **Sejak 2026-12-02 (SO Harian per tempat):** `GET /api/stok/cek-harian` juga membawa `dicek_hari_ini: string[]` — id bahan yang sudah ditandai SO Harian hari ini di cabang itu (progres per tempat penyimpanan di layar pilih tempat).
- `GET /api/stok/cek-harian` — [any tenant] — query: `branch_id?` — res: **`CekHarianStatusDto`** `{ tanggal, sudah_cek_hari_ini, opname_jumlah_terakhir: date|null, hari_sejak_opname_jumlah: int|null, opname_jumlah_jatuh_tempo, riwayat: CekHarianRiwayatRow[] (≤14, terbaru dulu) }`. Opname JUMLAH = sesi opname fisik yang bukan hitungan cek harian dan bukan catat waste; jatuh tempo bila belum pernah atau ≥ `OPNAME_JUMLAH_TIAP_HARI` (7) hari.

> ### ♻️ `client_ref` pada opname — kiriman ulang tak melahirkan sesi kembar
>
> Ledger yang sama dengan `POST /api/penjualan`, `POST /api/penjualan/:id/refund`,
> dan `/api/sync`: kunci `(company_id, client_ref)`. Kiriman ulang dengan
> `client_ref` yang sama memulangkan **hasil pertama apa adanya** (`201`,
> `session_id` yang sama) tanpa membuat sesi baru. Kosong/absen → diabaikan,
> jadi klien lama tak berubah perilakunya.
>
> Kenapa perlu meski nilainya aman: opname adalah baseline **mutlak**, bukan
> selisih, jadi dua sesi kembar mendarat di angka stok yang sama. Yang rusak
> jejaknya — Riwayat Opname memuat dua sesi identik dan owner harus meng-ACC dua
> kali untuk satu penghitungan.
>
> **Satu `client_ref` = satu penghitungan.** Mulai menghitung lokasi/produk lain
> berarti kejadian baru: terbitkan UUID baru, atau server akan memulangkan hasil
> lama dan hitungan barunya hilang.
- `GET /api/stok/awal` — [owner/admin] — query: `branch_id?` — res: `{ tanggal, items: [{ingredient_id,qty,tanggal}] }`
- `POST /api/stok/awal` — [owner/admin] — req: `OpnameBody` **tanpa `client_ref`/`device_id`** + `{ tanggal?: "YYYY-MM-DD" }` (upsert saldo awal) — res: **201** `{ ok, jumlah, tanggal }` — error: **400**

  > Tak perlu `client_ref`: penulisannya hapus-lalu-sisip atas `(company, branch, session_id IS NULL, ingredient_id)`, jadi kiriman ganda mendarat di baris yang sama persis. Berbeda dari `POST /api/stok/opname`, yang MENAMBAH sesi dan karena itu memakai kunci idempotensi.
- `GET /api/stok/penyesuaian` — [any] — query: `branch_id?`, `status?` (`belum` | `menunggu_persetujuan`) — res: row penyesuaian
- `POST /api/stok/penyesuaian/:id/klarifikasi` — [owner/admin] — req: `{ kategori: "waste_bahan"|"waste_matang"|"waste_gagal"|"koreksi_pencatatan"|"lainnya", catatan?|null, foto_url: string (min 1, wajib) }` — res: `{ ok: true }` — error: **400** (tak ada selisih / sudah disetujui), **404**
- `POST /api/stok/penyesuaian/:id/setujui` — [owner/admin] — res: `{ ok: true }` — error: **400**, **404**
- `POST /api/stok/penyesuaian/:id/tolak` — [owner/admin] — req: `{ alasan: string (min 1) }` — res: `{ ok: true }` — error: **404**
- `POST /api/stok/penyesuaian/setujui-massal` — [owner/admin] — query: `branch_id?` — res: `{ ok, jumlah }`
- `GET /api/stok/opname/riwayat` — [any] — query: `branch_id?` — res: row ringkasan sesi (per session_id; maks 200 + **`X-Kakarut-Terpotong`**)
- `GET /api/stok/opname/sesi/:sessionId` — [any] — res: detail sesi (fisik vs sistem per bahan) — error: **404**
  - **Sejak 2026-12-02 (nilai rupiah untuk akuntan):** `GET /api/stok/opname/riwayat` tiap baris + `nilai: RingkasNilaiOpname | null` `{ nilai_bertambah, nilai_berkurang, nilai_bersih }`; detail sesi + `nilai` yang sama dan tiap item + `harga_satuan` (harga beli ÷ isi, SAAT INI) dan `nilai_selisih` (selisih × harga_satuan, dibulatkan; baris ditolak = 0). Semuanya **null untuk peran selain owner/admin** (`bolehLihatBiaya`) dan untuk bahan tanpa harga — null berarti tak diketahui/tak boleh dilihat, bukan Rp 0.
- `POST /api/stok/opname/sesi/:sessionId/acc` — [owner/admin] — res: `{ ok, jumlah }` — error: **404**
- `POST /api/stok/opname/sesi/:sessionId/tolak` — [owner/admin] — req: `{ alasan?|null }` — res: `{ ok, jumlah }` — error: **404**
- `DELETE /api/stok/opname/sesi/:sessionId` — [owner/admin] — res: `{ ok, jumlah }` — error: **404**
- `GET /api/stok/opname` — [any] — query: `branch_id?` — res: row opname mentah (maks 200)

## `/api/perlengkapan` — Perlengkapan (non bahan baku) (`modules/perlengkapan/routes.ts`)

> Tanpa group role guard; peran per-rute inline. cashier/tim terkunci cabang via
> `resolveBranchId`.

- `GET /api/perlengkapan` — [any] — query: `branch_id?` — res: saldo perlengkapan (konsumsi otomatis diterapkan)
- `GET /api/perlengkapan/belanja` — [owner/admin] — query: `branch_id?`, `dari?`, `sampai?` (default bulan berjalan) — res: ringkasan belanja
- `GET /api/perlengkapan/master` — [owner/admin] — res: distribusi perlengkapan seluruh perusahaan
- `POST /api/perlengkapan/stok-awal` — [owner/admin] — query: `branch_id?` — req: `{ items: [{supply_id:uuid, qty:number(≥0)}] (min1) }` — res: `{ ok, jumlah, diubah }` — error: **404**
- `POST /api/perlengkapan/opname` — [any] — query: `branch_id?` — req: `{ items: [{supply_id:uuid, qty_fisik:number(≥0)}] (min1), catatan?|null (max300) }` — res: **201** `{session_id,nomor,...}` atau `{ session_id: null, ... }` bila tak ada selisih
- `GET /api/perlengkapan/opname/riwayat` — [any] — query: `branch_id?` — res: daftar sesi (maks 100 + **`X-Kakarut-Terpotong`**)
- `GET /api/perlengkapan/opname/sesi/:sessionId` — [any] — res: detail sesi (`session_id`, `nomor`, `status`, `waktu`, `oleh`, `rows[]`) — `waktu`/`oleh` mengikuti aturan daftarnya (`MIN`), jadi daftar dan detail selalu menyebut jam & orang yang sama untuk satu sesi — error: **404**
- `POST /api/perlengkapan/opname/sesi/:sessionId/acc` — [owner/admin] — res: `{ ok, jumlah }` — error: **404**
- `POST /api/perlengkapan/opname/sesi/:sessionId/tolak` — [owner/admin] — res: `{ ok, jumlah }` — error: **404**
- `DELETE /api/perlengkapan/opname/sesi/:sessionId` — [owner/admin] — res: `{ ok, jumlah }` — error: **404**
- `POST /api/perlengkapan/permintaan-otomatis` — [owner/admin] — query: `branch_id?`, `rencana_id?` (tautkan faktur BP ke permintaan Tambah Stok dari Menu → tampil di `PermintaanStokRow.beli_perlengkapan`) — res: `PermintaanPerlengkapanOtomatisHasil` (seluruh item kurang jadi **SATU faktur BP multi-item** — lihat `beli_faktur`) — error: **400/404**
- `GET /api/perlengkapan/kiriman` — [any] — query: `branch_id?` — res: daftar kiriman (maks 50 + **`X-Kakarut-Terpotong`**)
- `POST /api/perlengkapan/kiriman/:id/terima` — [any] — query: `branch_id?` — res: hasil — error: **400/404**
- `GET /api/perlengkapan/beli` — **[owner/admin]** — query: `branch_id?`, `page?` (≥1), `per_page?` (bawaan **20**, maks **200**) — res: `BeliPerlengkapanDaftar` = `{ rows, total, page, per_page, ringkas }` (baris; kelompokkan per `faktur_id` — baris warisan `faktur_id=null` = faktur satu-item; `nomor` BP- per FAKTUR; kini juga memuat `diproses_oleh` (pemroses), `supplier_utama` (tempat beli — supplier langganan item), dan `harga_beli` master utk estimasi RAB). **Status pipeline paritas beli bahan baku**: `menunggu` (RAB) → `diproses` (sedang dibelanjakan) → `tiba` / `batal`. **Faktur yang PERMINTAANNYA SUDAH DIHAPUS TIDAK ditampilkan** (baris non-`tiba` yang `rencana_id`-nya hanya punya produksi ter-soft-delete) — konsisten dgn productions yang lenyap; status `batal` hanya tampil bila permintaannya masih ada (pembatalan sah). Baris `tiba` (stok nyata) selalu tampil.
  - **BERHALAMAN PER FAKTUR, bukan per baris** (sejak 2026-09-04). `per_page=20` berarti 20 FAKTUR, dan seluruh baris kedua puluh faktur itu ikut — jadi `rows.length` hampir selalu lebih besar daripada `per_page`, dan `total` mencacah FAKTUR. Mengiris per baris akan mengirim faktur yang terpotong di tengah: kartu berisi separuh itemnya, tanpa penanda. Klien yang menghitung "apakah masih ada sisa" WAJIB membandingkan **faktur unik yang diterima** dengan `total`, bukan `rows.length`.
  - **`ringkas`** = `{ butuh_aksi, tiba, batal }`, dihitung server atas SELURUH populasi (bukan halaman berjalan). Ketiganya SALING LEPAS, jadi jumlahnya tepat `total` — invarian yang dipakai verify-api §294. `butuh_aksi` memuat `menunggu`, `diproses`, DAN `sebagian`.
  - **Keadaan faktur ada LIMA** (`statusFakturBP` di `@kakarut/shared`): `menunggu` | `diproses` | `sebagian` | `tiba` | `batal`. Baris `batal` dibuang lebih dulu; hanya faktur yang SELURUH barisnya batal yang berakhir `batal`. `sebagian` = sebagian barangnya sudah tiba, sisanya belum. Sampai 2026-09-04 aturan ini diketik dua kali dan KEDUANYA BERBEDA — web memakai "tahap paling tertinggal" (empat keadaan), ponsel memakai bentuk lima-keadaan di atas; faktur [tiba, menunggu] karena itu berbunyi "Menunggu" di satu layar dan "Sebagian" di layar lain.
  - **`X-Kakarut-Terpotong` TIDAK lagi dikirim** — pemotongan kini dinyatakan oleh `total` vs faktur yang diterima, medan yang tak bisa hilang di proxy mana pun.
- `POST /api/perlengkapan/beli` — [owner/admin] — req **multi-item**: `{ items: [{supply_id:uuid, qty:number(>0), total_harga?:number(≥0)|null}] (1..100), ck_branch_id?:uuid|null, tujuan_branch_id?:uuid|null, catatan?|null }` (bentuk lama satu-item `{supply_id, qty, …}` tetap diterima) — res: **201** `{ faktur_id, nomor, ids[] }` — error: **400/404**
- `POST /api/perlengkapan/beli/faktur/:fakturId/proses` — [owner/admin] — tandai faktur **diproses** (sedang dibelanjakan; pemroses tercatat) — hanya dari 'menunggu' — res: `{ ok, jumlah }` — error: **404**
- `POST /api/perlengkapan/beli/faktur/:fakturId/tiba` — [owner/admin] — req: `{ items?: [{id:uuid, qty?:number(>0), total_harga?:number(≥0)|null}] }` — proses SEMUA baris 'menunggu'/'diproses' faktur (masuk stok CK PL- per baris + auto-kirim KP- per baris) — res: `{ faktur_id, jumlah_tiba, kiriman[] }` — error: **400/404**
- `POST /api/perlengkapan/beli/faktur/:fakturId/batal` — [owner/admin] — batalkan semua baris 'menunggu'/'diproses' faktur — res: `{ ok, jumlah }` — error: **404**
- `POST /api/perlengkapan/beli/batal-semua` — [owner/admin] — query: `branch_id?` (CK) — batalkan SEMUA faktur yang masih 'menunggu' (bersih-bersih massal; faktur ber-status 'diproses' TIDAK ikut tersapu) — res: `{ ok, jumlah }`. Catatan: `DELETE /api/rekomendasi/permintaan/:rencanaId` men-soft-delete productions permintaan itu & membatalkan baris BP tertaut yang masih 'menunggu' — baris BP tsb (permintaannya lenyap) OTOMATIS HILANG dari `GET /perlengkapan/beli` (tak lagi muncul "batal"); pulihkan permintaannya dari Tempat Sampah → baris BP tampil kembali.
- `POST /api/perlengkapan/beli/:id/tiba` — [owner/admin] — per BARIS (warisan) — req: `{ qty?:number(>0), total_harga?:number(≥0)|null }` — res: hasil — error: **400/404**
- `POST /api/perlengkapan/beli/:id/batal` — [owner/admin] — per BARIS (warisan) — res: hasil — error: **400/404**
- `DELETE /api/perlengkapan/beli/faktur/:fakturId` — [owner/admin] — **HAPUS PERMANEN** satu faktur (bersih-bersih data lama). Boleh HANYA bila `permintaan_aktif=false` (tak terkait permintaan hidup) DAN tak ada baris `tiba` (belum masuk stok). Berbeda dari `…/batal` (soft): ini menghapus baris `supply_purchases` permanen — tak muncul di manapun. — res: `{ ok, jumlah }` — error: **400** (faktur dari permintaan aktif → kelola dari Permintaan Stok / ada baris sudah tiba), **404** (tidak ditemukan)
- `DELETE /api/perlengkapan/beli/:id` — [owner/admin] — sama, per BARIS (warisan `faktur_id=null`) — res: `{ ok, jumlah }` — error: **400/404**
- `POST /api/perlengkapan` — [owner/admin] — req `ItemBody`: `{ nama: string (max60), satuan: string="pcs" (max20), harga_beli: number(≥0)=0, stok_minimum: number(≥0)=0, catatan?|null (max300), kategori?|null (max60), boleh_eceran: bool=true, dilacak: bool=false, storage_location_id?: uuid|null }` — res: **201** `{ id, nama, dipulihkan }` — error: **400** rak invalid, **409** nama ada
- `PATCH /api/perlengkapan/:id` — [owner/admin] — req: `ItemPatchBody` (semua opsional + `is_active?`) — res: `{ ok: true }` — error: **400**, **404**
- `GET /api/perlengkapan/:id/supplier` — [any] — res: daftar supplier — error: **404**
- `PUT /api/perlengkapan/:id/supplier` — [owner/admin] — req: `{ items: [{supplier_id:uuid, is_utama:bool=false}] (max50) }` — res: `{ ok, jumlah }` — error: **400**, **404**
- `GET /api/perlengkapan/:id/pembelian` — [any] — res: `RiwayatHargaDto` — error: **404**
- `POST /api/perlengkapan/:id/harga` — [owner/admin] — req: `{ harga_per_unit: number(≥0) }` — res: `RiwayatHargaDto` — error: **404**
- `DELETE /api/perlengkapan/:id` — [owner/admin] — soft delete — res: `{ ok: true }` — error: **404**
- `POST /api/perlengkapan/:id/masuk` — [owner/admin] — query: `branch_id?` — req: `{ qty:number(>0), total_harga?:number(≥0)|null, catatan?|null (max300), tanggal?: "YYYY-MM-DD" }` — res: `{ ok, nomor, saldo }` — error: **404**
- `POST /api/perlengkapan/:id/pakai` — [any] — query: `branch_id?` — req: `{ qty:number(>0), catatan?|null (max300) }` — res: `{ ok, saldo }` — error: **400** stok kurang, **404**
- `POST /api/perlengkapan/:id/koreksi` — [owner/admin] — query: `branch_id?` — req: `{ qty_fisik:number(≥0), catatan?|null (max300) }` — res: `{ selisih, saldo }` — error: **404**
- `PUT /api/perlengkapan/:id/aturan` — [owner/admin] — query: `branch_id?` — req: `{ metode: "otomatis"|"manual"="otomatis", qty:number(≥0)=0, per_hari:int(1..365)=1, aktif:bool=true, mulai?: "YYYY-MM-DD" }` — res: `{ ok, saldo }` — error: **400** (otomatis butuh qty>0), **404**
- `POST /api/perlengkapan/:id/minta` — [any] — query: `branch_id?` — req: `{ qty:number(>0), catatan?|null (max300) }` — res: **201** `{ ok, kiriman_id, nomor }` — error: **400**, **404**
- `GET /api/perlengkapan/:id/kartu` — [any] — query: `branch_id?`, `dari?`, `sampai?` — res: kartu ledger perlengkapan — error: **404**

---

## Aturan kasir, kanal dan loyalitas

| Metode | Rute | Akses dan hasil |
| --- | --- | --- |
| GET | `/api/aturan-kasir` | Kasir mendapat aturan efektif di cabangnya. Owner/admin membaca konfigurasi usaha atau menambahkan `branch_id` atau `mode=kasir` untuk mendapat aturan efektif. Versi awal bernilai null. |
| PUT | `/api/aturan-kasir` | Owner mengirim versi yang dibaca dan aturan baru. `aturan.cabang_aktif` berisi ID cabang, `[]` menonaktifkan di semua cabang, dan `null` mengaktifkan di semua cabang. Jika medan ini tidak dikirim, cakupan sebelumnya dipertahankan. Konflik versi mengembalikan 409. |
| GET | `/api/aturan-kasir/member/:id` | Owner, admin, kasir membaca saldo dan hingga 100 mutasi terbaru di perusahaan sendiri. |

Checkout menerima `kanal`, `versi_aturan`, `voucher`, `tukar_poin` dan `total_dilihat`. Perubahan tagihan memerlukan konfirmasi ulang. Voucher dan penukaran poin memerlukan koneksi. Transaksi susulan lewat `/sync` boleh membawa versi aturan yang tercatat hingga 5 menit sesudah waktu notanya (jam perangkat yang tertinggal); versi yang lebih muda dari itu ditolak 409. Riwayat member memakai `jenis` penjualan atau refund. Medan `keterangan` membedakan perolehan, penukaran, dan pembalikannya. Dua gerakan pada satu nota tetap tercatat jika perubahan saldo bersihnya nol. Riwayat lama mempertahankan saldo bersih yang tercatat. Kolom `pos` pada nota dan baris menyimpan tarif serta alokasi rupiah yang dipakai saat refund. Riwayat lama dapat memiliki `pos` null. Laporan penjualan mengirim `per_kanal` per tanggal penjualan, termasuk dampak refund berikutnya. Laporan tutup toko memakai tanggal kejadian untuk arus uang.

## 8. `/api/laporan` — Laporan (`modules/laporan/routes.ts`) — group guard **[owner/admin]**

- `GET /api/laporan` — query: `branch_id?` (atau `all`), `dari?`, `sampai?`, `tanggal?` — res: `LaporanHarian` (**sejak 2026-09-02** memuat `omzet_sebelum_refund` = Σ subtotal seperti sebelum refund mana pun; jangan merakitnya dari `omzet + total_refund` — satuannya berbeda: `omzet` kotor, `total_refund` nominal bersih). `per_metode[].total` = yang dibayar − yang dikembalikan lewat metode itu, jadi **bisa negatif**; `per_metode[].jumlah` = nota yang dibayar dengannya, **0** bila metode itu hanya dipakai mengembalikan uang
  - **Sejak 2026-11-12:** `per_jenis: LaporanPerJenisRow[]` — pendapatan dipisah **makanan** & **minuman** (jenis kategori menu; menu/kategori tiada = makanan), selalu dua baris berurutan makanan, minuman: `{jenis, qty, omzet, hpp, laba_kotor, persen}`. `omzet` = Σ harga × porsi ditagih (sesudah refund, sebelum diskon per transaksi & PB1) — Σ kedua `omzet` = `omzet` kartu. `persen` dihitung server. `item_terjual[]` membawa `jenis`.
  - **`per_jam: { jam, jumlah, omzet }[]` — sebaran transaksi per jam.** Deretnya sudah BERSAMBUNG dan sudah DIPANGKAS ujungnya: mulai dari jam transaksi pertama, berhenti di yang terakhir. **Jam kosong DI TENGAH ikut, bernilai nol, dan jangan disaring klien** — itu jeda sungguhan, dan membuangnya membuat jam 12 dan jam 17 tergambar bersebelahan sehingga bentuk harinya berbohong. `[]` berarti tak ada transaksi pada rentangnya.
  - **`jam` dihitung di ZONA PERUSAHAAN** (`companies.timezone`, bawaan `Asia/Jakarta`) — bukan UTC dan bukan zona perangkat, jadi klien tidak boleh menggesernya lagi. Server berjalan UTC: tanpa konversi ini seluruh grafik meleset tujuh jam di WIB, dan "jam ramai" yang dibaca pemilik warung jadi jam yang salah.
  - **`jumlah` memakai saringan yang sama dengan `jumlah_transaksi`**, jadi jumlah seluruh ember dijamin sama dengan kartu "Transaksi". `omzet` per ember adalah `SUM(sales.subtotal)` — sudah bersih dari refund, sama seperti `omzet` di tingkat laporan; jangan menguranginya lagi dengan `total_refund`.
- `GET /api/laporan/pembelian` — query: `branch_id?` (atau `all`), `dari?`, `sampai?` — res: `LaporanPembelian`
- `GET /api/laporan/selisih-pemakaian` — **[owner/admin]** — query: `branch_id?` (atau `all`), `dari?`, `sampai?`, `ambang?` (persen 0–100, bawaan 5; bukan angka → **400**) — res: `LaporanSelisihPemakaian` `{dari, sampai, ambang_persen, total_nilai_selisih, total_nilai_waste, jumlah_lewat_ambang, jumlah_belum_dihitung, rows: SelisihPemakaianRow[]}`. Per bahan ber-`track_stok`: `pakai_resep` = Σ `sale_consumptions` penjualan pada rentang (`sale_date`); dari baris `stock_opnames` **disetujui** ber-`opname_date` pada rentang: `waste` = −Σ selisih kategori `waste_*`, `koreksi` = −Σ selisih `koreksi_pencatatan`, `selisih` = −Σ selisih lainnya (positif = terpakai lebih dari resep); `pakai_nyata` = resep + selisih (**null** bila tak ada opname → `status: belum_dihitung`); `persen` = selisih ÷ resep × 100 (1 desimal); `nilai_selisih` = selisih × harga acuan (`harga_beli/isi`); `status` `wajar|lebih|kurang|belum_dihitung|tanpa_resep` (ambang ±`ambang`%); untuk `lebih|kurang`: `faktor` & `saran[]` `{menu_id, menu_nama, qty_resep, qty_saran}` (menu aktif yang resepnya memakai bahan itu). Urut: lebih, kurang, tanpa_resep, wajar, belum_dihitung; lalu |nilai| terbesar. **Baru 2026-12-01.**
- `GET /api/laporan/void-refund` — **[owner/admin/finance]** — query: `branch_id?` (atau `all`), `dari?`, `sampai?` — res: `LaporanVoidRefund` `{dari, sampai, rows: VoidRefundRow[], rows_terpotong: boolean, jumlah_void, total_void, jumlah_refund, total_refund}`. Satu baris = satu KEJADIAN pengembalian uang (baris `sale_refunds` per sajian digabung per `(sale, waktu, jenis)`): `{sale_id, nomor, cabang, jenis: "void"|"refund", waktu, kasir (pembuat transaksi), oleh (pelaku), disetujui_oleh (pemberi PIN; null = owner/admin sendiri), alasan, metode_kembali, nominal, item}`. Terbaru dulu; maks 2000 (`rows_terpotong: true` bila lebih). **Baru 2026-12-03.**
- `GET /api/laporan/tutup-toko?tanggal=YYYY-MM-DD&branch_id=all|uuid` (owner, admin, finance) mengembalikan `LaporanTutupToko`. Penjualan dan diskon memakai nilai nota asli. Refund, void dan mutasi memakai tanggal kejadiannya di zona perusahaan. Selisih dan uang fisik diatribusikan pada tanggal buka shift. `per_metode[].bersih` = pembayaran nota, dan jumlahnya di semua metode = `penerimaan_bersih`. DP reservasi dan pelunasan piutang yang TIDAK lewat laci (QRIS/transfer, dan pelunasan tunai saat kasir tutup) ada di `dp_reservasi`/`pelunasan_piutang`, dan `total` menjumlahkan ketiganya: untuk QRIS/transfer itulah yang dicocokkan dengan rekening. Yang tunai lewat laci tetap hanya di `kas_masuk`/`kas_keluar`. DP yang dikembalikan bertanda minus; DP hangus tidak mengubah apa pun. Rekap memuat seluruh kejadian, dengan paling banyak 300 rincian terbaru. Shift lama yang menerima susulan sebelum ada snapshot dapat memiliki `kas_saat_tutup: null`.
- `GET /api/laporan/diskon` — **[owner/admin/finance]** — query: `branch_id?` (atau `all`), `dari?`, `sampai?` — res: `LaporanDiskon` `{dari, sampai, batas_persen, rows: DiskonRow[], rows_terpotong, jumlah, total_diskon, jumlah_dengan_pin, jumlah_tanpa_alasan}`; `DiskonRow` `{sale_id, nomor, cabang, waktu, kasir, subtotal, diskon, persen, alasan, disetujui_oleh, dibatalkan}` (subtotal & diskon ASAL, sebelum refund; persen dihitung server). Ringkasan atas seluruh periode; baris maks 2000 terbaru. **Baru 2026-12-03.**
- `GET /api/laporan/menu-laris` — query: `branch_id?` (atau `all`), `dari?`, `sampai?` — res: `MenuLaris`
  - **Sejak 2026-12-01:** baris membawa `qty_paket` (porsi menu ini sebagai isi paket = Σ porsi paket ditagih × `base_mult`, susunan paket SAAT INI, satu tingkat), `qty_total` (= qty + qty_paket; dasar urutan), `tipe`, `isi_paket`. Menu yang hanya terjual lewat paket ikut tampil dengan `qty` 0 & `omzet` 0. `total_qty` tetap Σ `qty`. Balasan membawa `addons: AddonLarisRow[]` `{grup, nama, jumlah, omzet}` (jumlah = pilihan × porsi ditagih; omzet sudah termasuk di omzet menunya).
- `GET /api/laporan/bep` — query: `biaya_tetap` (wajib, >0), `branch_id?` (atau `all`), `dari?`, `sampai?` — res: perhitungan BEP — error: **400** (biaya_tetap hilang/invalid, margin ≤ 0, tak ada menu). **Margin kontribusi dihitung SESUDAH diskon**: `(Σ subtotal − Σ diskon − Σ total_hpp) ÷ Σ porsi ditagih` — definisi laba yang sama dengan `estimasi_profit` di `GET /laporan`, jadi kedua layar tak bisa berselisih. `rata_harga_jual` juga net diskon (harga yang benar-benar diterima). PB1 tidak dikurangkan: ia titipan pajak, dan `subtotal` memang belum memuatnya. Uangnya dari tingkat nota (diskon hanya ada di sana), porsinya dari tingkat baris; keduanya sudah menyusut sendiri saat refund.

## `/api/rekomendasi` — Rekomendasi beli & permintaan stok (`modules/rekomendasi/routes.ts`) — group guard **[owner/admin]**

> **Lokasi produksi (BARU):** bahan produksi ber-`produksi_di: "cabang"` pada rencana-dari-menu TIDAK dikirim dari stok CK dan TIDAK di-work-order-kan ke CK — `POST /menu/faktur` menerbitkan faktur produksi TERPISAH yang lahir di CABANG tujuan (dikerjakan role `kitchen` — dan bila ada resep ber-`divisi_produksi:"bar"`, SATU faktur cabang LAGI khusus divisi bar, dikerjakan role `bar`; hasil selesai langsung masuk stok cabang), dan bahan mentah resepnya dihitung terhadap stok cabang lalu dibelanjakan CK dengan tujuan kirim ke cabang. Respons `RencanaFakturResult` dan `PermintaanStokRow` punya bagian baru `produksi_cabang`; baris preview `RencanaBahanRow` membawa `produksi_di`. `produksi_di` pada baris preview sudah RESOLUSI PER CABANG TUJUAN: bila bahan punya daftar `produksi_branch_ids` dan cabang tujuan TIDAK termasuk, baris tampil `"ck"` (kebutuhan cabang itu dipenuhi lewat jalur CK — kirim stok / work-order CK).

- `GET /api/rekomendasi/beli` — query: `branch_id?`, `target?`, `acuan?` (`7hari`|`rentang`|`minggu_lalu`), `dari?`, `sampai?`, `pakai_dari?`, `pakai_sampai?` — res: hasil rekomendasi
- `POST /api/rekomendasi/menu` — req: `{ items: [{menu_id:uuid, porsi:int(1..100000)}] (min1), ck_branch_id?:uuid|null }` — res: pratinjau rencana
- `POST /api/rekomendasi/menu/faktur` — req: `RencanaBody` + `{ worker_id?, supplier_id?, supplier_beli_id?, tujuan_branch_id?, ck_branch_id?, catatan?, client_ref?: uuid, device_id?: string|null }` (semua uuid/nullable) — res: **201** hasil faktur
  - **`client_ref` (opsional) = kunci idempotensi.** Kiriman ulang dengan `client_ref` yang SAMA memulangkan hasil pertama apa adanya — `rencana_id`, `nomor_permintaan`, dan seluruh id faktur identik — tanpa menerbitkan faktur kedua. Kunci `(company_id, client_ref)` memakai ledger yang sama dengan `/api/sync`, `/api/penjualan`, `/api/stok/opname`, dan `/api/transfer-stok`.
  - **Kenapa endpoint ini butuh.** Layar "Tambah Stok dari Menu" memanggil endpoint ini lalu `POST /api/perlengkapan/permintaan-otomatis?…&rencana_id=…` yang menaut ke hasilnya. Bila panggilan KEDUA gagal, yang pertama sudah menerbitkan faktur produksi/beli — dan percobaan ulang tanpa kunci menerbitkan satu set lagi untuk kebutuhan yang sama. Klien WAJIB memegang `client_ref` yang sama sampai SELURUH rantai sukses, bukan menggantinya tiap panggilan.
  - Tanpa `client_ref` perilakunya persis seperti sebelumnya (selalu membuat rencana baru), jadi klien lama tak perlu berubah.
- `GET /api/rekomendasi/permintaan` — query: `page?` (default 1), `per_page?` (default 20, maks 200) — res: `PermintaanStokDaftar` `{ rows: PermintaanStokRow[], total, page, per_page, ringkas }`. **BERUBAH BENTUK 2026-09-03** — dulu array telanjang `PermintaanStokRow[]`; bentuk tiap entri `rows[]` **tidak berubah sedikit pun**.
  - **Berhalaman per RENCANA, bukan per baris.** Satu entri dirakit dari banyak baris `productions` ber-`rencana_id` sama plus faktur BP- yang lahir bersamanya, jadi `total` adalah cacah **permintaan** — bukan baris, bukan faktur. `LIMIT` atas barisnya akan memotong di tengah permintaan dan menampilkan kartu berisi separuh bagian.
  - **Urutan**: yang **belum selesai** dulu (ada bagian yang belum `dikonfirmasi`/`ditolak`, atau perlengkapan yang masih `menunggu`/`diproses`), lalu terbaru → terlama, pemutus seri `rencana_id`. Kunci waktunya `MAX(waktu)` — konfirmasi menulis ulang `productions.waktu`, jadi `MIN` dan `MAX` berpisah begitu satu baris maju.
  - **`ringkas: RingkasPermintaan`** — `{ berjalan, selesai, selesai_ada_ditolak }`, ketiganya cacah PERMINTAAN. Dihitung SERVER atas populasi yang sama dengan `total`, **bukan** atas `rows`: daftarnya menaruh yang belum selesai lebih dulu, jadi ringkasan dari halaman berjalan akan berbunyi "0 selesai" sampai halaman terakhir. Ketiganya **PARTISI** — jumlahnya selalu tepat `total`, dan verify-api §292 memakukannya.
  - Aturan ketiga keadaan hidup di `packages/shared/src/permintaan-stok.ts` (`statusPermintaan`) — satu rumah untuk agregat server DAN badge klien.
- `DELETE /api/rekomendasi/permintaan/:rencanaId` — soft delete semua faktur ber-rencana_id sama — res: `{ ok, jumlah_baris }` — error: **404**

## `/api/sampah` — Tempat sampah / record soft-deleted (`modules/sampah/routes.ts`) — group guard **[owner/admin]**

- `GET /api/sampah` — res: `SampahRow[]` (penjualan + pembelian + produksi yang di-soft-delete; berlangit-langit + **`X-Kakarut-Terpotong`**)
- `POST /api/sampah/pulihkan` — req: `{ jenis: "penjualan"|"pembelian"|"produksi", key: string(uuid) }` — res: `{ ok, jumlah_baris }` — error: **404**
- `POST /api/sampah/kosongkan` — hapus permanen semua sampah — res: `{ ok, penjualan, faktur }`

## `/api/print` — Relay printer jaringan (`modules/print/routes.ts`) — [any]

- `POST /api/print/lan` — req: `{ host: string (1..255), port: int — HANYA port printer 9100–9109, 515, 631 (sejak 2026-10-31, mitigasi SSRF), data: string (base64 ESC/POS, 1..400000) }` — res: `{ ok: true }` — error: **400** (host terlarang/internal, port bukan printer, data kosong), **403** akun tamu, **422** `sebab: "printer_tak_terjangkau"` printer tak terjangkau (sejak 2026-10-31; dulu 502 — diganti halaman galat Cloudflare)

> Untuk cetak Bluetooth thermal di aplikasi Flutter, byte ESC/POS **struk
> pembayaran** dibangun di sisi klien; endpoint ini hanya relay TCP untuk
> printer LAN. Printer Bluetooth ditangani native di aplikasi (di luar API).
>
> **Pengecualian: SLIP PESANAN.** Byte-nya dirender SERVER dan diambil lewat
> `GET /api/penjualan/:id/slip` atau `GET /api/open-bill/:id/slip` (lihat modul
> masing-masing). Alasannya sama dengan `qty_teks`: satu-satunya janji slip itu
> adalah **tanpa harga**, dan menyusun ulang layoutnya di Dart membuat janji itu
> hidup di dua tempat lalu menyimpang diam-diam. Klien cukup base64-decode
> `data` lalu mengirimnya ke printer.

## `/api/upload` — Unggah file (`modules/upload/routes.ts`) — [any]

- `POST /api/upload` — query: `tujuan=logo|bukti|menu|resep` (default `menu`; `resep` = foto cara masak/bahan jadi/packing) — req: `multipart/form-data` field **`file`** (image/jpeg | image/png | image/webp, maks 5 MB) — res: **201** `{ url }` — error: **400** (file hilang / format salah / terlalu besar)

## `/api/gaji` — Penggajian (`modules/gaji/routes.ts`) — group guard **[owner/hrd]**

Sejak 2026-11-08. Admin & peran lain **403**. Rumus murni di
`packages/shared/src/gaji.ts` (`hitungSlip`); slip menyimpan `GajiRincian`
lengkap (termasuk per hari) sebagai POTRET saat dihitung.

**Aturan hitung:**
- per hari (sama dengan Rekap Absen): ada cap absen → `hadir`; di luar masa kerja (sebelum
  bergabung / sesudah diarsip) → `kosong`; cuti/libur disetujui → `cuti`/`libur`; hari yang
  belum terjadi → `belum`; selain itu `alpa`.
- **telat** = absen masuk pertama > `jam_masuk` + `toleransi_telat_menit` → `potongan_telat_per_kali`.
- **lembur** = absen keluar terakhir − `jam_pulang`, dibulatkan ke bawah per 30 menit → `upah_lembur_per_jam`.
  Jadwal lewat tengah malam didukung. Hadir tanpa absen pulang → `lupa_pulang`, lembur tak dihitung.
- **bulanan**: `nominal × hari_aktif ÷ hari_periode` (prorata masuk/keluar) + tunjangan + lembur + bonus
  + penyesuaian − (alpa + cuti tak dibayar) × `potongan_alpa_per_hari` (null = nominal ÷ 26) − telat.
- **harian**: `nominal × (hadir + cuti dibayar)` + tunjangan + lembur + bonus + penyesuaian − telat.
- cuti/libur **dibayar** menurut kategorinya (`GajiSetelanPerusahaanDto.cuti_dibayar`).
- **kasbon**: tiap pinjaman dipotong min(cicilan, sisa), tak melebihi gaji tersedia — total tak pernah < 0
  (`kurang` mencatat kekurangannya).

**Rute:**
- `GET /api/gaji/setelan` → `GajiSetelanPerusahaanDto`; `PUT` sama — req `{ tanggal_mulai: 1..28, cuti_dibayar: PengajuanKategori[] }`
- `GET /api/gaji/karyawan` → `GajiKaryawanRow[]` (semua karyawan non-owner, termasuk yang diarsip, + setelan, tunjangan, `kasbon_sisa`)
- `PUT /api/gaji/karyawan/:userId` — req `GajiSetelanKaryawanDto & { tunjangan: GajiTunjanganDto[] }` (tunjangan DIGANTI seluruhnya) — **400** owner, **404** bukan anggota
- `GET /api/gaji/kasbon?user_id=` → `KasbonRow[]`; `POST` req `{ user_id, tanggal (≤ hari ini, ≤ 366 hari lalu), nominal, cicilan_per_periode, catatan? }` → 201 `{ id }`;
  `PATCH /:id` req `{ cicilan_per_periode?, catatan? }`; `DELETE /:id` — **409** bila sudah pernah dipotong
- `GET /api/gaji/periode` → `GajiPeriodeRow[]` (terbaru dulu)
- `POST /api/gaji/periode` — req `{ mulai?, selesai? }` → 201 `GajiPeriodeDetailDto`. `mulai` kosong = sesudah periode terakhir
  (atau periode bulanan yang memuat hari ini); `selesai` kosong = mulai + 1 bulan − 1 hari; diisi = **periode khusus** (≤ 62 hari).
  Langsung menghitung slip semua karyawan bersetelan aktif. **400** periode belum dimulai, **409** bertindih.
- `GET /api/gaji/periode/:id` → `GajiPeriodeDetailDto` (`tanpa_setelan` = karyawan aktif tanpa setelan, tak ikut dihitung)
- `POST /api/gaji/periode/:id/hitung-ulang` — draft saja; bonus/penyesuaian/catatan dipertahankan, **id slip tetap**
- `PATCH /api/gaji/slip/:id` — req `{ bonus? (≥0), penyesuaian? (±), catatan? }` → `GajiSlipDetailDto` — draft saja
- `GET /api/gaji/slip/:id` → `GajiSlipDetailDto`
- `POST /api/gaji/periode/:id/final` — draft → final: dihitung segar sekali lagi lalu dikunci; potongan kasbon TERCATAT
  (sisa kasbon berkurang). **400** bila tanggal selesai belum lewat.
- `POST /api/gaji/periode/:id/dibayar` — final → dibayar
- `POST /api/gaji/periode/:id/buka` — final → draft, **owner saja** (403 HRD); potongan kasbon periode itu dibatalkan
- `DELETE /api/gaji/periode/:id` — draft saja
- Periode/slip yang tak lagi draft → **409** `sebab: "periode_terkunci"`.

## `/api/karyawan` — Karyawan (`modules/users/routes.ts`) — group guard **[owner/admin/hrd]**

- `GET /api/karyawan` — query: `arsip=true` (daftar arsip) — res: row karyawan
- `POST /api/karyawan` — req `KaryawanBody`: `{ nama: string, email: string (lowercase), password: string (min 8), role: "owner"|"admin"|"cashier"|"tim"|"kitchen"|"bar", branch_id?: uuid|null }` — res: **201** `{ user_id, email, nama, role, employee_code }` — error: **400** (cashier/tim/kitchen/bar butuh cabang; mismatch peran/tipe cabang — kitchen/bar hanya cabang store), **403** hanya owner boleh buat owner, **409** email sudah karyawan aktif / sudah punya undangan pending — *(buat akun langsung + password. Untuk alur "menunggu diundang", pakai `/undang` di bawah.)* **SEJAK 2026-10-26: email yang SUDAH punya akun tak lagi 409** — balasannya **200** `KaryawanDiundangResult` = `{ diundang: true, id, email, role }`: dibuat undangan pending (peran & cabang sama), `password` diabaikan, tanpa surel; orangnya menekan Terima di halaman welcome. Klien wajib membedakan 200 `diundang` dari 201 akun baru.
- `POST /api/karyawan/undang` — req: `{ email, role: enum, branch_id?: uuid|null }` — buat UNDANGAN pending (tanpa password; email dikirim best-effort). Saat email itu daftar/menerima → membership dibuat otomatis — res: **201** `{ id, email, role }` — error: **400** (cashier/tim butuh cabang), **403** hanya owner boleh undang owner, **409** sudah jadi karyawan aktif / sudah diundang
- `GET /api/karyawan/undangan` — res: `UndanganKaryawanRow[]` (`{id,email,role,cabang_nama|null,status,diundang_pada}`, hanya pending)
- `DELETE /api/karyawan/undangan/:id` — batalkan undangan pending — res: `{ ok }` — error: **404**
- `GET /api/karyawan/:userId/aktivitas` — res: `{ rows: [...] }` (aktivitas faktur, maks 100)
- `GET /api/karyawan/:userId/tempat` — res: `{ assigned: uuid[], tersedia: [{id,nama}] }` — error: **404**
- `PUT /api/karyawan/:userId/tempat` — req: `{ tempat_ids: uuid[] }` — res: `{ ok, assigned }` — error: **400** (tempat luar cabang / tanpa cabang), **404**
- `PATCH /api/karyawan/:userId` — req `PatchKaryawanBody`: `{ nama?, email? (email valid), role?: enum, branch_id?: uuid|null, is_active?: bool, password? (min 8), arsip?: bool }` — res: `{ ok: true }` — error: **400** (cashier/tim butuh cabang; tak bisa arsip diri sendiri; tak bisa arsip owner terakhir), **403** (admin tak boleh sentuh/beri owner), **404**, **409** email ada

---

## 9. Catatan untuk tim mobile

- **Uang & jumlah** = angka biasa (rupiah tanpa desimal sen; qty bisa pecahan).
  Tanggal di query/body request pakai string `YYYY-MM-DD`; timestamp di respons
  string ISO-8601.
- **Siklus faktur** (produksi/pembelian) status: `rencana` → `dikerjakan` →
  `menunggu` → `dikonfirmasi` (plus `ditolak`); endpoint
  `POST /{mod}/tahap/:fakturId` menggerakkan transisi dan merupakan payload
  paling kompleks — mendukung maju sebagian per baris, split baris, pencatatan
  dana cair, dan tujuan kirim lintas cabang.
- Path param `:key` / `:fakturId` untuk produksi/pembelian menerima **UUID 36
  karakter** (bisa `faktur_id`, atau `id` row legacy untuk data pra-faktur);
  nilai non-UUID → **404** tanpa hit DB.
- **Definisi DTO lengkap** ada di **Lampiran A** (isi utuh
  `packages/shared/src/types.ts`) dan konstanta (`UserRole`, `PANDUAN_MARKUP`,
  enum) di `packages/shared/src/constants.ts`.
- **Alur daftar mobile — TIDAK BERUBAH, dan itu disengaja:** `POST /api/auth/register`
  (balas `200` netral, **tanpa sesi**) → tampilkan layar "cek email Anda" → user
  buka tautan email (`APP_BASE_URL/verifikasi-email?token=…`, tangkap via
  **deep link**) → `POST /api/auth/verify-email` `{ token }` → **simpan sesi**
  yang dikembalikan. Sediakan tombol **Kirim ulang** →
  `POST /api/auth/resend-verification` `{ email }`, dan **hormati
  `retry_after_detik`** (120 dtk) pada tombol itu.
- **Alternatif yang kini tersedia (opsional untuk mobile):** layar isian **kode
  6 angka** → `POST /api/auth/verify-email` `{ email, kode }`. Berguna bila deep
  link tak bisa diandalkan (tautan dipotong klien email, atau dibuka lebih dulu
  oleh pemindai tautan penyedia email sehingga mati sebelum user menekannya).
  **Jangan** mengirim kode 6 angka lewat medan `{ token }` — ditolak 400.
- **Alur login mobile disarankan:** `POST /api/auth/login` → **`403`** = email
  belum diverifikasi (tampilkan layar verifikasi + tombol kirim ulang); sukses →
  simpan `token` di secure storage → set header `Authorization: Bearer <token>`
  di semua request → `GET /api/auth/me` saat buka app untuk validasi sesi.
- **`401` dari login kini punya kalimat yang berbeda-beda (2026-09-03) —
  TAMPILKAN `error` apa adanya, jangan menimpanya dengan kalimat sendiri; dan
  bila mau bercabang (mis. menawarkan layar Daftar), bercabanglah atas
  `sebab`, bukan atas teksnya.**
  Sebelumnya keempat sebabnya (email tak terdaftar / akun dihapus / akun
  dinonaktifkan / password salah) dijawab satu kalimat gabungan, jadi klien
  yang menulis kalimatnya sendiri tidak kehilangan apa pun. Sekarang ia
  kehilangan seluruh isinya — termasuk kasus yang paling mahal: karyawan yang
  akunnya **dinonaktifkan** admin dulu membaca "password salah" dan mereset
  passwordnya berulang kali padahal passwordnya tak pernah salah. Statusnya
  tetap `401`, jadi tak ada percabangan yang perlu diubah.
- **Segarkan sesi dari `/api/auth/me`, jangan percaya sesi tersimpan.** Peran &
  cabang karyawan bisa diubah admin **saat sesinya berjalan**; token lama tetap
  sah (server membaca ulang keanggotaan tiap request), jadi satu-satunya yang
  basi adalah salinan sesi di perangkat. Panggil `/auth/me` saat app dibuka
  **dan tiap kali kembali ke foreground**, lalu timpakan `user`/`company`/
  `branch` ke sesi tersimpan (token tetap). Bila `role` atau `branch_id`
  berubah: buang cache data lokal & bangun ulang menu/izin — cakupan datanya
  ikut berubah. Tanpa ini, karyawan yang baru dijadikan `bar` tetap melihat
  menu peran lamanya sampai logout–login (sudah terjadi di web, diperbaiki
  27 Jul 2026).
- **Tangani `401` secara global:** `401` di endpoint mana pun berarti sesi tak
  berlaku (token kedaluwarsa **atau** password diubah/di-reset → token_version
  naik). Reaksi: hapus token tersimpan → arahkan ke login. Bila klien punya alur
  ganti/reset password yang mengembalikan token baru, **ganti** token tersimpan
  dengan yang baru itu.
- **Tangani `429` (rate limit):** pada endpoint auth/sync, `429` disertai header
  `Retry-After` (detik). Tampilkan "coba lagi dalam N detik" & jeda tombol
  submit; hindari retry otomatis beruntun.
- **ETag / `304 Not Modified` pada endpoint daftar master data.** Berlaku untuk
  **`GET /api/menu`, `/api/kategori`, `/api/cabang`, `/api/meja`** — dan hanya
  itu. Setiap `200` membawa header `ETag`; kirim balik nilainya sebagai
  `If-None-Match` dan bila datanya belum berubah server menjawab **`304` tanpa
  badan**.
  - **Kunci penyimpanan ETag harus memuat query string**, karena `/menu` dan
    `/meja` disaring `?branch_id=`. Satu kunci global akan menyilangkan data
    antar-cabang.
  - **`304` bukan galat.** Tangani sebelum jalur error, jangan parse badannya
    (kosong), dan perlakukan sebagai "salinan cache masih sah".
  - **Kirim `If-None-Match` hanya bila salinan badannya benar-benar masih ada**,
    supaya `304` tak pernah meninggalkan klien tanpa data.
  - **Kompatibel penuh ke belakang:** klien yang tidak mengirim `If-None-Match`
    tetap menerima `200` berbadan seperti sebelumnya.
  - Respons juga membawa `Cache-Control: private, no-cache` (wajib revalidasi,
    jangan disimpan cache bersama) dan `Vary: Authorization`.
  - Saat badan terkirim ter-gzip, ETag dilemahkan jadi `W/"…"`. Pencocokan
    mengabaikan awalan `W/`, jadi kirim balik nilai apa adanya.
  - **Yang dihemat hanya byte di kabel.** Digest dihitung dari badan respons
    yang sudah jadi, jadi query DB tetap berjalan penuh — `304` berarti "server
    bekerja lalu tidak mengirim", bukan "server menjawab tanpa bekerja".

---

### QRIS Midtrans sandbox untuk pesanan meja

Pemilik menghubungkan Merchant ID dan Server Key sandbox di **Pengaturan → Meja → Pembayaran meja**. Akun berlaku untuk satu perusahaan. Setiap cabang memiliki sakelar aktivasi sendiri. Server membutuhkan kunci enkripsi acak 32 byte Base64 di `MIDTRANS_ENCRYPTION_KEY` yang disimpan permanen bersama rahasia instalasi.

- `GET/PUT /api/pesan-meja-staf/pengaturan/qris?branch_id=…` khusus owner. PUT menerima `aktif` dan pasangan opsional `merchant_id`, `server_key`. GET hanya menampilkan status dan Merchant ID.
- `POST /api/pesan-meja` menerima `bayar` bernilai `kasir`, `qris`, atau `statis`. Referensi kiriman bersifat idempoten. Untuk QRIS dinamis, status pelanggan memuat nominal final dan URL gambar saat siap.
- Pemilik dapat mengubah `bayar_dulu_qr_meja` melalui `PATCH /api/company`. Nilai awalnya `false`. Katalog publik memuat `bayar_dulu`. Klien dapat mengirim `bayar_dulu_dilihat` agar server menolak perubahan aturan sejak katalog dibaca dengan HTTP 409.
- Untuk pembayaran di kasir, pesanan menyimpan pilihan pemilik pada saat dikirim. Jika `bayar_dulu` aktif, kasir mengambil total dengan `POST /api/pesan-meja-staf/:id` dan `{"aksi":"tagihan"}`. Setelah menerima uang, kasir mengirim `{"aksi":"bayar","metode":"tunai","total_dilihat":25000}`. Metode lainnya adalah `qris` dan `transfer`. Konfirmasi mencatat satu nota per pesanan dan mengirimnya ke dapur dalam satu transaksi. Pengiriman ulang mengembalikan keputusan yang sudah tercatat.
- Daftarkan HTTPS publik `/api/pesan-meja/midtrans` sebagai Payment Notification URL di dashboard sandbox. Saat bekerja di localhost, pengecekan status berkala tetap mengonfirmasi pembayaran dari simulator Midtrans.
- Settlement yang terverifikasi menerbitkan satu nota QRIS pada shift asal. Kasir membuka **Papan Pesanan → Terima ke dapur** untuk memulai pengerjaan. Gunakan perusahaan uji untuk sandbox karena simulasi membukukan nota dan stok pada laporan perusahaan itu.

UAT lokal memerlukan database hasil migrasi dan seed bernama `midtrans_sandbox_uji_…` di loopback. Dari akar repo jalankan `node --import tsx apps/server/test/qris-sandbox-uat.mts` dengan `DATABASE_URL` mengarah ke database uji itu. UAT mengganti transport Midtrans dengan respons simulasi di proses tes saja.

### QRIS statis per cabang

Owner mengatur penerima melalui **Atur Meja → QRIS statis cabang**. Pemasangan, penggantian, dan penonaktifan membutuhkan password owner serta kode sekali pakai yang dikirim ke email terverifikasi. Kode berlaku 10 menit, maksimal lima percobaan, dan terikat pada cabang, tindakan, serta sidik QR yang diajukan. Setiap perubahan tercatat. Server membutuhkan layanan email dan secret `QRIS_STATIC_ENCRYPTION_KEY` berisi 32 byte acak dalam Base64. Simpan secret bersama pengelola rahasia server dan cadangkan secara terpisah dari database.

Pelanggan memilih `bayar: "statis"` dan mengirim gambar bukti dengan token meja serta referensi pesanannya. Tagihan mengikat versi QR saat pesanan dibuat. Payload QR dan bukti terenkripsi, hanya dikirim melalui respons privat, dan gambar QR dibentuk langsung di perangkat pelanggan. Gunakan HTTPS di lingkungan operasional.

Bukti masuk ke antrean **Papan Pesanan** dengan status `verifikasi`. Kasir membuka bukti, mencocokkan transaksi pada aplikasi merchant lalu memasukkan referensi dan mengonfirmasi. Server membukukan satu nota dan melepas pesanan ke dapur dalam transaksi database yang sama. Kasir dapat meminta bukti ulang dengan alasan. Gambar bukti dihapus dari baris aktif setelah keputusan, sedangkan metadata verifikasi disimpan.

## Lampiran A — Referensi DTO (`packages/shared/src/types.ts`)

Seluruh isi file tipe bersama disalin utuh di bawah sebagai acuan bentuk data
respons/DTO. Ini definisi TypeScript; terjemahkan ke model Dart sesuai kebutuhan.

```typescript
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
```
