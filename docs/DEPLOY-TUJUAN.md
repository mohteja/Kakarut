# Tujuan deploy TeraKasir — satu kode, tiga server

TeraKasir memakai **satu kode** untuk Indonesia dan Saudi (negara disetel per
perusahaan: `ID` / `SA`). Yang dipisah adalah **tujuan deploy**: tiap cabang
rilis di GitHub men-deploy kode yang sama ke server, database, dan env-nya
sendiri — pola yang sama dengan fotohokkie / fotohappie.

| Cabang GitHub      | Image GHCR                    | Server              | Untuk                     |
|--------------------|-------------------------------|---------------------|---------------------------|
| `production`       | `ghcr.io/mohteja/kakarut:latest`  | `terakasir.com`     | pelanggan Indonesia       |
| `production-saudi` | `ghcr.io/mohteja/kakarut:saudi`   | server Saudi        | pelanggan Saudi           |
| `staging`          | `ghcr.io/mohteja/kakarut:staging` | `staging.terakasir.com` | UAT / uji sebelum rilis |

Ketiganya lewat gerbang CI yang sama (`quality` + `verify-api` di `ci.yml`);
commit merah tak pernah ter-deploy ke mana pun. Tiap image juga diberi tag
`sha-<commit>` untuk rollback.

## Alur rilis

```
claude ──merge──▶ staging ──(UAT oke)──merge──▶ production ──merge──▶ production-saudi
```

- Semua pekerjaan baru dikerjakan di **satu** cabang kerja `claude`. Push ke
  sana hanya menjalankan uji CI, tidak men-deploy apa pun. Pemilik yang
  me-merge `claude` → `staging`, lalu `staging` → `production`.

- `production-saudi` **tidak pernah** menerima commit langsung — hanya merge
  dari `production`. Dengan begitu kodenya tak pernah bercabang; yang beda
  hanya env-nya.
- Merge ke `production` / `production-saudi` tetap butuh persetujuan pemilik
  tiap kali.

## Env per tujuan (diisi di panel Environment Dokploy)

Compose yang dipakai **sama** (`docker-compose.yml`). Yang berbeda:

| Variabel | production | production-saudi | staging |
|---|---|---|---|
| `IMAGE_TAG` | `latest` (atau kosong) | `saudi` | `staging` |
| `APP_BASE_URL` | `https://terakasir.com` | domain Saudi | `https://staging.terakasir.com` |
| `DATABASE_URL` | DB Indonesia | **DB Saudi tersendiri** | **DB staging tersendiri** |
| `R2_BUCKET`, `R2_BACKUP_BUCKET` | bucket Indonesia | bucket Saudi | bucket staging |
| `JWT_SECRET`, semua `*_ENCRYPTION_KEY` | milik sendiri | **milik sendiri** | **milik sendiri** |
| `ZATCA_LINGKUNGAN` / `ZATCA_URL` | — | `production` / URL produksi ZATCA | `sandbox` / URL sandbox |
| `TERA_AKUNTANSI_URL` | TeraKuntansi production | TeraKuntansi Saudi | **TeraKuntansi staging** |
| `UAT_LOGIN` | **kosong** | **kosong** | `1` |
| `LABEL_LINGKUNGAN` | **kosong** | **kosong** | `STAGING` |
| `SEED_SUPERADMIN_PASSWORD` dkk. | sudah diganti | wajib diganti | wajib diganti |

`SEED_SUPERADMIN_PASSWORD` hanya dibaca sekali, saat akun super admin pertama
dibuat. Mengubahnya sesudah itu **tidak** mengganti password akun yang sudah
ada: masuk sebagai super admin, lalu ganti di menu **Ganti Password**. Selama
passwordnya masih bawaan, halaman Sistem & Migrasi menampilkan peringatan merah.

Aturan yang tak boleh dilanggar:

1. **Rahasia tak pernah disalin antar-tujuan.** Kunci enkripsi yang sama di dua
   server berarti data satu server bisa dibuka di server lain.
2. **`UAT_LOGIN` dan `LABEL_LINGKUNGAN` hanya di staging.** `UAT_LOGIN=1`
   membuka login tanpa password/OTP (lihat `apps/server/src/lib/uat-login.ts`);
   `LABEL_LINGKUNGAN` memasang pita "STAGING · bukan data asli" di web dan
   menandai semua balasan `noindex`.
3. **Staging tak pernah memakai data pelanggan sungguhan** — isi dengan seed
   demo (`RUN_SEED`, `SEED_DEMO_STOCK`) dan perusahaan uji `ID` + `SA`.
4. **Staging tak pernah menunjuk ke integrasi production** (TeraKuntansi,
   ZATCA). Midtrans di kode saat ini selalu sandbox.
5. Nilai bawaan `SEED_*_PASSWORD` tertulis terbuka di `config/env.ts` — wajib
   diganti di setiap tujuan.

## Memasang tujuan baru (staging / production-saudi)

1. **Dokploy**: buat aplikasi compose baru dari repo yang sama, isi env sesuai
   tabel di atas (termasuk `IMAGE_TAG`), pasang domain + TLS.
2. **DNS**: arahkan domainnya ke server Dokploy.
3. **Database**: buat PostgreSQL baru; migrasi berjalan otomatis saat boot
   (`AUTO_MIGRATE`).
4. **R2**: buat bucket upload + bucket cadangan baru.
5. **GitHub secret**: salin URL webhook Dokploy aplikasi itu ke
   `DOKPLOY_STAGING_WEBHOOK_URL` atau `DOKPLOY_SAUDI_WEBHOOK_URL`. Kosong =
   CI tetap build image, hanya tak memicu redeploy.
6. **Cabang**: buat `staging` / `production-saudi` dari `production`.

## Belum tercakup dokumen ini

- **Aplikasi ponsel**: build store tetap menuju `https://terakasir.com`.
  Staging punya APK sendiri (`com.terakasir.pos.staging`, menuju
  `staging.terakasir.com`) yang dibangun CI tiap push ke cabang `staging`
  repo kakarut-mobile — lihat `kakarut-mobile/docs/RILIS.md` §3b. Saudi
  punya **aplikasi ponsel terpisah** (`com.terakasir.pos.sa`, cabang
  `production-saudi` repo kakarut-mobile) yang menuju server Saudi — lihat
  §3c di dokumen yang sama. Domain Saudi dan id aplikasinya belum final.
- **Pemindahan perusahaan `SA` yang sudah ada** dari database production ke
  database Saudi — dikerjakan terpisah, setelah server Saudi hidup.
- `deploy.yml` (deploy darurat manual tanpa gerbang) masih hanya untuk
  `production` (`:latest`).
