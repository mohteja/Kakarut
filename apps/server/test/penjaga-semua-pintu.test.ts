/**
 * SAPUAN: penjaga yang dipasang di SEBAGIAN pintu saja.
 *
 * KENAPA UJI INI ADA.
 *
 * Sepanjang satu sesi audit, hampir setiap bug yang ditemukan berbentuk sama —
 * dan bentuknya BUKAN "tak ada yang memikirkan aturan ini". Aturannya selalu
 * sudah dipikirkan, ditulis, bahkan dikomentari panjang. Yang terjadi:
 * penjaganya dipasang di SATU pintu menuju keadaan yang dijaga, lalu pintu
 * lain ke keadaan yang sama dibiarkan terbuka.
 *
 *   · "perusahaan tak boleh kehilangan owner terakhir" dijaga pada jalur
 *     ARSIP — tidak pada jalur TURUN PERAN, yang menghilangkan owner persis
 *     sama. Satu klik, tanpa balapan: owner 2 → 1 → 0, dibalas 200.
 *   · terjemahan bentrok unik (`tanpaBentrok`) dipakai di delapan modul —
 *     semuanya jalur GANTI NAMA. Empat jalur MEMBUAT membalas 500.
 *   · saringan `harga_tebakan` ditegakkan di jalur MENULIS harga acuan —
 *     tidak di jalur MEMBACA, yang menampilkan keempat statistiknya.
 *   · aritmetika waktu yang aman dipasang di §138 — tidak di §198, yang kena
 *     persis sama sepuluh bulan kemudian.
 *   · kunci baris induk dipasang di `PUT /menu/:id` dan `PUT /bahan/:id/resep` —
 *     tidak di TIGA jalur "ganti seluruh daftar" sekerabat, yang semuanya 500.
 *     Salah satunya, `PUT /karyawan/:userId/tempat`, bahkan MENYEBUT pintu
 *     saudaranya dengan nama di komentarnya sendiri: "Menulis ke tabel yang
 *     sama dengan PUT /penyimpanan/:id/petugas → konsisten dua arah." Tahu ada
 *     dua pintu ternyata tidak sama dengan memasang penjaga di keduanya.
 *
 * Membaca modul satu per satu tidak menemukan bentuk ini; yang menemukannya
 * selalu sapuan mekanis. Uji ini memasang sapuan itu jadi gerbang.
 *
 * CARA KERJANYA. Tiap aturan sepasang pola: `tulis` (pernyataan yang MENCAPAI
 * keadaan yang dijaga) dan `penjaga` (penanda bahwa penjaganya ada di badan
 * yang sama). Badan = seukuran handler rute atau fungsi. Yang dilaporkan:
 * pintu yang cocok `tulis` tapi tidak `penjaga`.
 *
 * IA TIDAK MENUNTUT NOL. Sebagian pintu memang sah tanpa penjaga, dan
 * masing-masing tercatat di `dasar` DENGAN ALASAN. Yang dijaga: tak ada pintu
 * BARU yang terbuka diam-diam, dan pintu yang sudah dibereskan tak boleh
 * terbuka lagi.
 *
 * BATASNYA, supaya tak dikira lebih dari yang sebenarnya:
 *  · granularitasnya BADAN, jadi penjaga yang sah tapi tinggal di PEMANGGIL
 *    tetap terbaca "tanpa penjaga" (lihat entri `buatPerusahaanUntuk`);
 *  · dan ke arah sebaliknya — yang LEBIH BERBAHAYA — satu penjaga di mana pun
 *    dalam satu badan membuat SELURUH tulisan di badan itu lolos. `provisionGuest`
 *    (seed/guest.ts) adalah contoh nyatanya, dan contoh itu kemudian DIUKUR:
 *    dua boot dilepas serentak pada DB tanpa perusahaan demo, dan yang kalah
 *    melempar `Failed query: insert into "companies" …` mentah — selamat hanya
 *    karena catch pembungkus di index.ts. Insert `companies`-nya kini memakai
 *    `onConflictDoNothing` + jalur kalah yang idempoten (terukur: menang=true,
 *    kalah=false, keadaan sehat), tapi GRANULARITAS SAPUAN INI TETAP BADAN —
 *    ia tetap tak akan melihat insert tak berpenjaga yang menumpang badan
 *    panjang. Badan yang panjang tetap titik butanya, bukan titik kuatnya.
 *    UTANG INI KEMUDIAN DIADJUDIKASI untuk KEENAM aturan (2026-08-25;
 *    `bentrok-unik` sudah lebih dulu per-pernyataan atas 32 tabel): kelima
 *    aturan sisa dijalankan ulang per-TULISAN dengan syarat penjaga hadir
 *    SEBELUM tiap tulisan di badannya — hasilnya NOL temuan hidup. Kelima
 *    tuduhannya sudah tertimbang di `dasar`; satu-satunya baris "penjaga
 *    sesudah tulisan" (konsumsi.ts) adalah cacat jendela pengukurnya sendiri
 *    (penjaganya DIRANTAI pada pernyataan yang sama:
 *    `.insert(…).values(…).onConflictDoNothing()`). Untuk dua aturan gaya
 *    PINTU (unggah/email-berbatas), granularitas badan memang benar secara
 *    konstruksi — penjaganya middleware pada pendaftaran rute — dan pola
 *    longgar `\bbatas[A-Z]` diperiksa per nama: yang terpungut hari ini
 *    semuanya pembatas laju sungguhan (batasUndang*, batasLupa). Batasnya
 *    yang tersisa: adjudikasi ini SEKALI JALAN — badan baru yang menaruh
 *    tulisan sebelum penjaganya baru tertangkap adjudikasi berikutnya,
 *    bukan oleh sapuan badan ini;
 *  · ia hanya melihat bentuk yang ditulis di TypeScript, bukan SQL mentah;
 *  · daftar tabel tiap aturan adalah pilihan, bukan kelengkapan. Untuk
 *    `bentrok-unik`: ada 32 tabel berindeks unik di skema ini, dan menyapu
 *    semuanya memunculkan 20 pintu terbuka. Yang didaftarkan hanya kelas yang
 *    sudah terbukti menyakiti — indeks unik atas nama YANG DIKETIK ORANG.
 *    Sisanya utang yang diukur, bukan wilayah yang dinyatakan bersih;
 *  · dan ia hanya tahu aturan yang didaftarkan di bawah. Ia tak menemukan
 *    aturan baru — ia menjaga yang sudah dibayar mahal supaya tak bocor lagi.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const AKAR = fileURLToPath(new URL("../src", import.meta.url));

/**
 * Potong berkas jadi "badan" seukuran handler: dari pendaftaran rute atau
 * deklarasi fungsi sampai yang berikutnya.
 *
 * `const` hanya memotong bila ia di KOLOM NOL — deklarasi tingkat berkas.
 * Versi pertama memotong pada `const` mana pun, termasuk pembantu kecil DI
 * DALAM handler (`const slugUnik = (nama) => {`). Akibatnya satu handler
 * terbelah dan penjaganya tertinggal di potongan sebelah: sapuan ini menuduh
 * `POST /bahan/bulk` "tanpa penjaga" padahal `kunciAntrean`-nya ada enam baris
 * di atas, di badan yang sama menurut siapa pun yang membacanya. Tuduhan palsu
 * lebih merusak gerbang daripada diam: ia mengajari orang mengisi `dasar`.
 */
const BATAS =
  /^\s*\.(?:post|get|put|patch|delete)\(\s*"|^\s*(?:export\s+)?(?:async\s+)?function\s+\w+|^(?:export\s+)?const\s+\w+\s*(?::[^=]+)?=\s*(?:async\s*)?\(/gm;

function badan(src: string): { baris: number; teks: string }[] {
  const batas = [...src.matchAll(BATAS)].map((m) => m.index!);
  if (batas.length === 0) return [];
  batas.push(src.length);
  const out: { baris: number; teks: string }[] = [];
  for (let i = 0; i < batas.length - 1; i += 1) {
    out.push({
      baris: src.slice(0, batas[i]).split("\n").length,
      teks: src.slice(batas[i], batas[i + 1]),
    });
  }
  return out;
}

function berkasSumber(dir: string): string[] {
  const keluar: string[] = [];
  const jelajah = (d: string) => {
    for (const nama of readdirSync(d)) {
      const p = join(d, nama);
      if (statSync(p).isDirectory()) {
        if (nama !== "node_modules") jelajah(p);
      } else if (nama.endsWith(".ts") && !nama.includes(".test.")) {
        keluar.push(p);
      }
    }
  };
  jelajah(dir);
  return keluar;
}

interface Aturan {
  nama: string;
  /** apa yang rusak kalau pintunya terbuka — untuk pembaca yang menemukannya merah */
  kenapa: string;
  tulis: RegExp;
  penjaga: RegExp;
  /** pintu tanpa penjaga yang SUDAH ditimbang: path → berapa & kenapa */
  dasar: Record<string, { pintu: number; alasan: string }>;
}

const ATURAN: Aturan[] = [
  {
    nama: "owner-terakhir",
    kenapa:
      "Perusahaan tanpa owner terkunci dari seluruh fungsi requireRole(\"owner\") — " +
      "TERMASUK mengangkat owner baru. Tak ada jalan keluar dari dalam aplikasi.",
    // Menulis `role` atau `archivedAt` pada memberships = bisa menghapus owner.
    tulis: /\.update\(\s*memberships\s*\)[\s\S]{0,400}?\.set\(\s*\{[\s\S]{0,300}?(?:archivedAt|role)\s*:/,
    penjaga: /kunciAntrean\([^)]*"owner"/,
    dasar: {
      "modules/users/service.ts": {
        pintu: 1,
        alasan:
          "`arsipkanMembershipNonaktif` — backfill boot sekali jalan (digerbang " +
          "`sekaliSaja`) yang merapikan data pra-penyatuan status: ia hanya " +
          "menyentuh membership milik user yang MEMANG SUDAH `is_active=false`, " +
          "yaitu orang yang sudah tak bisa masuk sama sekali. Tak ada owner " +
          "berjalan yang bisa hilang karenanya",
      },
      "modules/onboarding/service.ts": {
        pintu: 1,
        alasan:
          "`terimaUndangan` menyetel `archivedAt: null` — ia MEMULIHKAN " +
          "keanggotaan, bukan menghapusnya. Arah sebaliknya dari yang dijaga, " +
          "jadi ia tak pernah bisa mengurangi jumlah owner",
      },
      "seed/guest.ts": {
        pintu: 1,
        alasan:
          "penyemai akun demo — berjalan saat provisioning, bukan atas permintaan " +
          "pengguna, dan hanya menyentuh perusahaan demo miliknya sendiri",
      },
      "modules/uat-login/service.ts": {
        pintu: 1,
        alasan:
          "`tukarTokenUat` menyelaraskan keanggotaan AKUN UJI-nya sendiri — " +
          "user deterministik `uat+<peran>.<cabang>.<perusahaan>@uat.local`, tak " +
          "pernah membership owner sungguhan. Ia menyetel `archivedAt: null` " +
          "(MEMULIHKAN, arah sebaliknya dari yang dijaga) dan peran = peran " +
          "tautan pada baris milik akun uji itu, jadi tak ada owner berjalan " +
          "yang bisa hilang. Lagipula seluruh fungsinya hanya hidup saat " +
          "`uatLoginAktif()` (non-produksi / UAT_LOGIN=1)",
      },
    },
  },
  {
    nama: "bentrok-unik",
    kenapa:
      "Pra-cek 'sudah ada?' selalu punya jeda sebelum tulisannya; yang menjaga " +
      "keunikan adalah INDEKSNYA. Tanpa terjemahan, yang kalah balapan menerima " +
      "23505 mentah alias 500 — dan di web itu memicu overlay 'server sedang " +
      "diperbarui'.",
    /*
     * DAFTAR TABELNYA: yang indeks uniknya berdiri di atas nama YANG DIKETIK
     * ORANG. Versi pertama cuma `users|invitations|companies` — tiga tabel yang
     * kebetulan sudah dibereskan dengan tangan — dan karena itu ia MELEWATKAN
     * `/bahan` dan `/perlengkapan`, dua pintu master-data paling ramai di POS
     * ini, yang keduanya membalas 500. Yang menemukannya bukan sapuan ini
     * melainkan menembak kesepuluh endpoint pembuatan sekaligus; daftarnya lalu
     * dilebarkan supaya pintu berikutnya tak perlu ditemukan dengan cara itu.
     *
     * Daftarnya kini SELURUH 32 tabel berindeks unik. Catatan lama di sini
     * berhenti di 14 tabel karena menyapu semuanya "memunculkan 20 pintu
     * terbuka" yang belum diperiksa satu per satu — utang itu DIBAYAR
     * 2026-08-24: tiap pintu yang tersisa diadjudikasi tangan (dan sebagian
     * diukur lewat HTTP dengan pelepasan serentak — lihat vena "bentrok unik
     * di bawah klik ganda" & "arah ganti-nama" di ledger), lalu masuk `dasar`
     * DENGAN alasannya. Angka "20" sendiri sudah kedaluwarsa: sapuan hari ini
     * atas populasi penuh menyisakan 8, dan kedelapannya terjaga oleh bentuk
     * yang kosakata aturan ini memang tak bisa lihat — indeks PARSIAL
     * (`auto_uq` hanya `WHERE tipe='auto'`), kunci `FOR UPDATE` yang tinggal
     * jauh di atas jendela, dedup `Map` sebelum insert, dan keunikan atas
     * nilai ACAK 256-bit yang mustahil bentrok.
     */
    tulis:
      /\.insert\(\s*(?:users|invitations|companies|branches|suppliers|storageLocations|meja|ingredients|units|menuCategories|ingredientCategories|menus|customers|supplies|cleaningReportItems|cleaningReports|dokumenNomor|ingredientComponents|ingredientSuppliers|memberships|menuComponents|productionConsumptions|sales|shifts|storageLocationIngredients|storageLocationPetugas|supplyMutations|supplyRules|supplySuppliers|syncCommands|emailVerificationTokens|passwordResetTokens)\s*\)/,
    /*
     * `bentrokUnik` (bukan cuma `…Pada`) dan `onConflict` (bukan cuma
     * `…DoNothing`) — versi pertama meleset pada keduanya, dan keduanya
     * menghasilkan tuduhan palsu: `kebersihan` memakai `bentrokUnik(err)` di
     * catch, `seed/guest.ts` memakai `onConflictDoUpdate`. `kunciAntrean` juga
     * penjaga yang sah di sini: ia MENCEGAH bentroknya, bukan menerjemahkannya.
     *
     * KOSAKATA PENJAGA INI SUDAH SALAH TIGA KALI, dan tiap kali akibatnya sama:
     * sapuan menuduh kode yang BENAR, lalu tuduhan palsu itu mengajari orang
     * mengisi `dasar` — persis cara sebuah gerbang berhenti menjaga. Jadi siapa
     * pun yang memakai BENTUK PENJAGA BARU wajib menambahkannya ke sini DAN ke
     * uji-diri di bawah. `.for("update")` masuk pada ronde ketiga, setelah ia
     * menuduh dua perbaikan supplier yang baru saja dipasang.
     */
    penjaga: /bentrokUnik|tanpaBentrok|onConflict|kunciAntrean|\.for\("(?:update|share)"\)/,
    dasar: {
      // ── Adjudikasi 2026-08-24 (daftar tabel dilebarkan 14 → 32) ──────────
      "modules/auth/routes.ts": {
        pintu: 2,
        alasan:
          "kedua insert token (verifikasi email & reset password) unik atas " +
          "`tokenHash` = sha256(randomBytes(32)) — keunikan di atas nilai acak " +
          "256-bit; bentroknya mustahil secara praktis, dan menerjemahkannya " +
          "berarti menyiapkan kalimat untuk kejadian yang tak akan terjadi",
      },
      "modules/menu/routes.ts": {
        pintu: 1,
        alasan:
          "`replaceKomponen`: pasangan (menu, ingredient) di-dedup lewat Map " +
          "SEBELUM insert, dan barisnya baru saja di-DELETE di transaksi yang " +
          "sama — indeks pasangannya tak bisa tertabrak dari satu permintaan; " +
          "lintas permintaan dikunci baris induk menu (lihat vena ganti-nama)",
      },
      "modules/perlengkapan/routes.ts": {
        pintu: 2,
        alasan:
          "`supply_mutations_auto_uq` adalah indeks PARSIAL — `WHERE tipe = " +
          "'auto'`. Kedua insert di sini bertipe koreksi/masuk, jadi indeksnya " +
          "tak berlaku untuk baris yang mereka tulis (diadjudikasi vena " +
          "bentrok-unik 2026-08-24)",
      },
      "modules/perlengkapan/service.ts": {
        pintu: 3,
        alasan:
          "sama dengan routes-nya: ketiga insert bertipe koreksi/masuk/kirim, " +
          "di luar cakupan indeks parsial `auto_uq`",
      },
      // `auth/superadmin.ts` DIHAPUS dari daftar ini 2026-08-31, dan bukan
      // karena sapuannya melunak: `pastikanSuperAdmin` kini memegang
      // `kunciAntrean(tx, "super-admin")`, jadi pintunya benar-benar tertutup.
      //
      // Alasan yang dulu tertulis di sini pantas dibaca penerusnya, sebab ia
      // BENAR pada bagian yang diukurnya dan MELESET pada yang tidak: *"satu
      // di antaranya mencatat galat lalu lanjut — akunnya tetap tepat satu."*
      // Jumlah akunnya memang selalu satu (`users_email_unique` menahannya),
      // tapi "mencatat galat lalu lanjut" ternyata bukan satu-satunya cara
      // gagal. Terukur 8 ronde dua boot serentak: 4/8 galat 23505, dan 1/8
      // mencetak kalimat yang KELIRU — "email sudah dipakai akun lain" tentang
      // email milik super admin yang baru saja lahir. Hanya 3/8 yang bersih.
      // `modules/onboarding/service.ts` DIHAPUS (2026-10-31): `buatPerusahaanUntuk`
      // kini juga menanam kategori menu bawaan dengan `onConflictDoNothing`, dan
      // sapuan bergranularitas badan menganggap badannya berpenjaga. Penjaga
      // sesungguhnya untuk `companies_slug_unique` tetap di PEMANGGIL —
      // `POST /onboarding/perusahaan` mengulang transaksinya saat slug bentrok.
      // `seed/guest.ts` DIHAPUS dari daftar ini, dan bukan karena pintunya
      // ditutup: `provisionGuest` memang memakai `onConflictDoUpdate` pada
      // insert `users`-nya, jadi dulu ia tertuduh hanya karena pola penjaganya
      // cuma mengenal `onConflictDoNothing`. Yang memaksa penghapusannya uji
      // "`dasar` tak menyimpan entri yang sudah tak berlaku" di bawah.
      //
      // Yang perlu diketahui penerusnya: utang yang dulu ditulis di sini —
      // insert `companies` tanpa penjaga yang tertutupi `onConflictDoUpdate`
      // di awal badan — sudah DIUKUR (balapan dua boot: yang kalah melempar
      // kueri mentah) lalu DIBAYAR: insert-nya kini `onConflictDoNothing`
      // dengan jalur kalah idempoten, dijaga `provisi-tamu-balapan.test.ts`. `branches`
      // dan `storageLocations` di bawahnya terkurung transaksi yang gerbangnya
      // insert perusahaan itu, jadi tak bisa balapan sendiri. Granularitas
      // sapuan ini tetap badan — lihat BATASNYA di kepala berkas.
    },
  },
  {
    nama: "ganti-daftar",
    kenapa:
      "\"Ganti seluruh daftar\" = HAPUS lalu SISIP. Saat daftarnya masih KOSONG, " +
      "HAPUS tak memegang baris apa pun — dua permintaan bersamaan sama-sama " +
      "lolos ke SISIP dan menabrak indeks pasangannya. Permintaannya IDEMPOTEN, " +
      "jadi pemicunya bukan dua admin: cukup SATU KLIK GANDA pada tombol Simpan.",
    /*
     * ATURAN KEDUA untuk tabel PASANGAN, dan ia ada karena `bentrok-unik` di
     * atas TIDAK menutupinya. Aturan itu menyasar keunikan NAMA; kelas ini
     * keunikan PASANGAN (induk, anak), dengan cara gagal dan penjaga yang
     * berbeda. Empat bug ditemukan di kelas ini — petugas rak, supplier bahan,
     * supplier perlengkapan, isi rak — dan sapuan ini tak akan melihat satu pun
     * seandainya daftar tabelnya cuma dilebarkan, sebab tabel-tabel ini memang
     * bukan tabel bernama.
     */
    tulis:
      /\.insert\(\s*(?:ingredientSuppliers|supplySuppliers|storageLocationIngredients|storageLocationPetugas|menuComponents|ingredientComponents|productionConsumptions)\s*\)/,
    /*
     * `FOR UPDATE` ikut dihitung penjaga, dan justru di sinilah ia paling
     * penting: mengunci baris INDUK adalah jawaban yang benar bila induknya
     * nyata (`PUT /bahan/:id/supplier`), sedangkan `kunciAntrean` dipakai bila
     * penulisannya menyeberang beberapa induk (`isi-rak`, `petugas-tempat`).
     */
    penjaga: /kunciAntrean|\.for\("(?:update|share)"\)|onConflict|tanpaBentrok|bentrokUnik/,
    dasar: {
      "modules/menu/routes.ts": {
        pintu: 1,
        alasan:
          "`replaceKomponen` MEMANG dijaga, tapi penjaganya di PEMANGGIL: " +
          "`PUT /menu/:id` meng-UPDATE baris `menus` lebih dulu di transaksi " +
          "yang sama, jadi kunci baris induknya menyerialkan penulisan ini. " +
          "Bukan dugaan — diukur: empat PUT serentak berbadan sama, tiga ronde, " +
          "nol 5xx, sementara ketiga jalur sekerabat yang TIDAK menyentuh " +
          "induknya jatuh di ronde yang sama. Sapuan ini bergranularitas badan, " +
          "jadi ia tak bisa melihat ke pemanggil",
      },
    },
  },
  {
    nama: "cuti-bertindih",
    kenapa:
      "Dua pengajuan hidup yang bertindih membuat rekap absen ambigu: " +
      "`petaIzin.set(\"<user>|<tanggal>\")` atas kueri tanpa ORDER BY memilih " +
      "yang kebetulan terbaca belakangan.",
    tulis: /\.insert\(\s*leaveRequests\s*\)/,
    penjaga: /kunciAntrean\([^)]*"pengajuan"/,
    dasar: {},
  },
  {
    nama: "unggah-berbatas",
    kenapa:
      "Endpoint yang MENULIS BERKAS ke penyimpanan menumbuhkan biaya yang tak " +
      "pernah menyusut sendiri: tak ada kuota per perusahaan, tak ada " +
      "pembersihan yatim. Batas per BERKAS tidak menjaga apa pun terhadap " +
      "BANYAK berkas. Di R2 akibatnya tagihan yang tumbuh diam-diam; di " +
      "penyimpanan lokal ia volume yang penuh — dan saat volumenya penuh, yang " +
      "berhenti bukan cuma unggahan melainkan basis datanya.",
    /*
     * TERUKUR sebelum diperbaiki, sebagai KASIR — peran paling rendah yang
     * punya token:
     *
     *     20 unggahan 5 MB berturut-turut → 100 MB dalam 0,81 detik
     *     123 MB/detik ≈ 432 GB/jam dari SATU akun, nol 429
     *
     * Sesudah dua ember dipasang: 80 percobaan → 60 diterima, 20 × 429,
     * berhenti di 300 MB.
     *
     * `MAX_SIZE` yang sudah ada di rutenya menjaga satu permintaan; ia tak
     * pernah menjaga berapa banyak permintaan. Bentuk yang sama dengan
     * `email-berbatas` di bawah: batas per satuan ada, batas lajunya tidak.
     */
    tulis: /getStorage\(\)\.put\(/,
    /*
     * Yang dicari bentuk PEMAKAIAN, bukan bentuk DEFINISI.
     *
     * `rateLimit(|\bbatas[A-Z]\w*` — pola yang dipakai aturan `email-berbatas`
     * di bawah — tak cukup di sini, dan itu terbukti: mencabut kedua ember dari
     * `.post()` membiarkan definisinya utuh di berkas yang sama, dan sapuannya
     * tetap HIJAU. Bukti merah untuk aturan ini gagal pada percobaan pertama.
     *
     * `^\s{2,}batasUnggah\w*,$` hanya cocok pada baris ARGUMEN middleware —
     * yaitu ember yang benar-benar terpasang di rutenya.
     */
    penjaga: /^\s{2,}batasUnggah\w*,$/m,
    dasar: {},
  },
  {
    nama: "email-berbatas",
    kenapa:
      "Endpoint yang mengirim surat ke alamat yang DITENTUKAN PEMANGGIL adalah " +
      "relai email. Tanpa batas laju ia bisa membanjiri korban — dan suratnya " +
      "keluar lewat SMTP perusahaan sendiri, jadi penyalahgunaan dari SATU akun " +
      "bisa membuat domain pengirimnya masuk daftar hitam. Yang ikut mati " +
      "sesudah itu adalah email reset password & verifikasi SELURUH tenant.",
    /*
     * Aturannya sudah tertulis dua kali di `auth/routes.ts` — `batasLupa`
     * ("cegah bom email ke korban") dan `batasVerifikasiKirim` ("cegah bom
     * email") — lalu pintu ketiga, `POST /karyawan/undang`, dibiarkan terbuka.
     *
     * TERUKUR sebelum diperbaiki: putaran undang → batalkan → undang terhadap
     * korban yang sama menghasilkan 20 dari 20 surat terkirim tanpa satu pun
     * 429, sementara `/auth/forgot-password` pada server yang sama berhenti di
     * 6. Pra-cek "sudah ada undangan pending" tak menutupnya, sebab
     * `DELETE /karyawan/undangan/:id` mencabutnya lagi.
     *
     * `await kirimEmail(`, bukan `kirimEmail(` polos: yang terakhir ikut
     * menuduh DEKLARASI fungsinya sendiri di `mail/service.ts`.
     *
     * `(?:Diam)?` DITAMBAHKAN 2026-09-01, dan tanpanya perbaikan hari itu akan
     * melucuti gerbang ini diam-diam. Empat dari lima pintu pengirim surat
     * berpindah ke `kirimEmailDiam` (rumah bersama yang MEMBUNYIKAN kegagalan
     * kirim); dengan pola lama, keempatnya lenyap dari sapuan sekaligus dan
     * berkas ini tetap HIJAU sambil berhenti menjaga apa pun. Kelas itu punya
     * namanya sendiri di repo ini: alat ukur yang menumpang pada bentuk kode
     * lain bisa berubah jadi hiasan tanpa yang memakainya tahu.
     */
    tulis: /await\s+kirimEmail(?:Diam)?\(/,
    penjaga: /rateLimit\(|\bbatas[A-Z]\w*/,
    dasar: {
      "lib/email-stok.ts": {
        pintu: 1,
        alasan:
          "email stok harian — dikirim PENJADWAL sekali per perusahaan per hari " +
          "(klaim atomik di `peringatan_terkirim`), ke owner & admin aktif " +
          "perusahaan itu sendiri. Tak ada pemanggil yang memilih alamat atau " +
          "memicunya, jadi bukan relai",
      },
      "lib/backup-peringatan.ts": {
        pintu: 1,
        alasan:
          "peringatan cadangan basi — dikirim PENJADWAL, bukan atas permintaan " +
          "siapa pun, dan tujuannya datang dari setelan platform bukan dari " +
          "badan permintaan. Bukan relai: tak ada pemanggil yang bisa memilih " +
          "alamatnya, jadi tak ada yang bisa dibanjiri",
      },
      "modules/auth/routes.ts": {
        pintu: 1,
        alasan:
          "`kirimTautanVerifikasi` adalah PEMBANTU, dan penjaganya ada di kedua " +
          "pemanggilnya: `POST /register` (`batasRegister`) dan `POST " +
          "/kirim-ulang-verifikasi` (`batasVerifikasiKirim`). Ini persis titik " +
          "buta yang ditulis di kepala berkas ini — granularitasnya BADAN, jadi " +
          "penjaga yang sah tapi tinggal di pemanggil terbaca 'tanpa penjaga'. " +
          "Diperiksa dengan tangan, bukan diasumsikan",
      },
      "modules/mail/service.ts": {
        pintu: 1,
        alasan:
          "RUMAH BERSAMANYA, bukan pintu. `kirimEmailDiam` tak punya rute, tak " +
          "punya pemanggil dari luar proses, dan alamat tujuannya datang dari " +
          "pemanggilnya — jadi tak ada yang bisa membanjiri siapa pun DI SINI. " +
          "Penjaga laju yang sesungguhnya ada di keempat pemanggilnya, dan " +
          "keempatnya sudah tertimbang di daftar ini atau berpenjaga sendiri. " +
          "Memasang ember di sini justru salah tempat: satu ember bersama akan " +
          "membuat undangan karyawan menghabiskan jatah verifikasi email",
      },
      "modules/admin-system/routes.ts": {
        pintu: 1,
        alasan:
          "kirim email UJI dari panel super admin (`/admin/sistem/email-uji`) — " +
          "digerbang `requireSuperAdmin`, yaitu satu-dua akun operator platform " +
          "ini sendiri, bukan pemilik warung. Ia juga satu-satunya pemakai yang " +
          "TUJUANNYA memang mengirim satu surat untuk memastikan SMTP-nya hidup, " +
          "sehingga batas laju di situ akan menghalangi persis pekerjaan yang " +
          "sedang dilakukan orangnya. Diukur sebagai utang, bukan dinyatakan " +
          "aman: bila kelak panel itu dibuka ke peran lain, ia harus ikut " +
          "dibatasi",
      },
    },
  },
];

/** → path relatif → jumlah pintu tanpa penjaga */
function pintuTerbuka(a: Aturan): Map<string, { jumlah: number; baris: number[] }> {
  const peta = new Map<string, { jumlah: number; baris: number[] }>();
  for (const f of berkasSumber(AKAR)) {
    const src = readFileSync(f, "utf8");
    for (const b of badan(src)) {
      if (!a.tulis.test(b.teks)) continue;
      if (a.penjaga.test(b.teks)) continue;
      const rel = relative(AKAR, f).replaceAll("\\", "/");
      const p = peta.get(rel) ?? { jumlah: 0, baris: [] };
      p.jumlah += 1;
      p.baris.push(b.baris);
      peta.set(rel, p);
    }
  }
  return peta;
}

describe.each(ATURAN)("penjaga di semua pintu — $nama", (a) => {
  const terbuka = pintuTerbuka(a);

  it("tak ada BERKAS baru yang menulis tanpa penjaga", () => {
    const baru = [...terbuka.entries()]
      .filter(([f]) => !(f in a.dasar))
      .map(([f, p]) => `${f} (baris ${p.baris.join(", ")})`);
    expect(
      baru,
      baru.length === 0
        ? ""
        : `Pintu BARU tanpa penjaga «${a.nama}»:\n\n${baru.join("\n")}\n\n` +
          `${a.kenapa}\n\n` +
          "Pasang penjaganya di badan yang sama, ATAU daftarkan di `dasar` " +
          "DENGAN ALASAN yang bisa dibaca orang lain. Entri tanpa alasan " +
          "membuat daftar itu jadi tempat sampah, dan gerbangnya berhenti " +
          "menjaga apa pun.",
    ).toEqual([]);
  });

  it("berkas yang sudah ditimbang tidak menambah pintu", () => {
    const meluas = [...terbuka.entries()]
      .filter(([f, p]) => f in a.dasar && p.jumlah > a.dasar[f].pintu)
      .map(([f, p]) => `${f}: ${a.dasar[f].pintu} → ${p.jumlah} (baris ${p.baris.join(", ")})`);
    expect(
      meluas,
      meluas.length === 0
        ? ""
        : `Berkas ini menambah pintu tanpa penjaga «${a.nama}»:\n\n${meluas.join("\n")}\n\n` +
          "Pintu kedua bukan alasan menaikkan angka di `dasar` — alasan yang " +
          "tercatat berlaku untuk pintu yang ITU, bukan untuk yang baru.",
    ).toEqual([]);
  });

  it("`dasar` tak menyimpan entri yang sudah tak berlaku", () => {
    // Tanpa ini daftarnya membusuk: pintu yang SUDAH dijaga tetap tercatat
    // sebagai "boleh terbuka", dan pintu baru di berkas itu lolos diam-diam
    // dengan izin yang sudah kedaluwarsa.
    const basi = Object.keys(a.dasar).filter((f) => !terbuka.has(f));
    expect(
      basi,
      basi.length === 0 ? "" : `Entri \`dasar\` «${a.nama}» sudah tak ditemukan — hapus: ${basi.join(", ")}`,
    ).toEqual([]);
  });

  it("setiap entri `dasar` punya alasan yang benar-benar ditulis", () => {
    const kosong = Object.entries(a.dasar)
      .filter(([, v]) => v.alasan.trim().length < 40)
      .map(([f]) => f);
    expect(kosong, `Entri \`dasar\` «${a.nama}» tanpa alasan memadai: ${kosong.join(", ")}`).toEqual(
      [],
    );
  });
});

/**
 * ATURAN YANG BENTUKNYA BEDA: bukan "adakah penjaga di badan yang sama",
 * melainkan "penulisannya sendiri sudah salah bentuk".
 *
 * Menulis ke tabel LEDGER lewat `db` global berarti tulisan itu berdiri
 * sendiri — tak ada transaksi, jadi tak ada yang bisa dikunci dan tak ada
 * yang bisa di-rollback. Untuk ledger stok itu tak pernah benar: keputusan
 * yang mendahuluinya (cukup/tidak, selisihnya berapa) dibuat atas bacaan yang
 * sudah bisa basi saat tulisannya mendarat.
 *
 * Kelas ini bukan hipotesis. Dua pintu terakhir yang berbentuk begini —
 * `POST /perlengkapan/:id/pakai` dan `/:id/koreksi` — masing-masing terukur:
 * saldo jatuh ke −20, dan hitungan fisik mendarat di 0/10/10 padahal petugas
 * menghitung 5.
 *
 * Tak ada `dasar` di sini, dan memang tak boleh ada: berbeda dari aturan
 * berpenjaga di atas, tak terpikirkan alasan sah untuk menulis ledger stok di
 * luar transaksi. Kalau kelak ada, ia layak diperdebatkan di review — bukan
 * didiamkan lewat entri daftar.
 */
describe("ledger stok tak pernah ditulis di luar transaksi", () => {
  const LEDGER = "(?:supplyMutations|stockOpnames|saleConsumptions|productionConsumptions)";
  const LANGSUNG = new RegExp(`await db\\.(?:insert|update)\\(\\s*${LEDGER}\\s*\\)`);

  it("tak ada satu pun penulisan ledger lewat `db` global", () => {
    const temuan: string[] = [];
    for (const f of berkasSumber(AKAR)) {
      const src = readFileSync(f, "utf8");
      for (const b of badan(src)) {
        if (LANGSUNG.test(b.teks)) temuan.push(`${relative(AKAR, f).replaceAll("\\", "/")}:${b.baris}`);
      }
    }
    expect(
      temuan,
      temuan.length === 0
        ? ""
        : `Penulisan ledger stok DI LUAR transaksi:\n\n${temuan.join("\n")}\n\n` +
          "Bungkus baca+putus+tulis dalam satu `db.transaction`, dan ambil " +
          "`kunciAntrean` bila keputusannya bergantung pada saldo yang baru dibaca.",
    ).toEqual([]);
  });

  it("PASANGAN: detektornya mengenali bentuk yang SUNGGUHAN pernah ada", () => {
    // Tanpa ini, "nol temuan" cuma membuktikan regexnya tak pernah cocok.
    // Kedua contoh disalin dari kode sebelum diperbaiki.
    expect(LANGSUNG.test("await db.insert(supplyMutations).values({ tipe: 'pakai' });")).toBe(true);
    expect(LANGSUNG.test("await db.insert(stockOpnames).values({ qty });")).toBe(true);
    // …dan tidak menuduh bentuk yang benar:
    expect(LANGSUNG.test("await tx.insert(supplyMutations).values({ tipe: 'pakai' });")).toBe(false);
    expect(LANGSUNG.test("await db.insert(supplies).values({ nama });")).toBe(false);
  });
});

describe("detektornya benar-benar mengenali bentuknya", () => {
  /*
   * Pasangan yang wajib ada: pola yang salah ketik membuat SELURUH gerbang di
   * atas hijau selamanya, dan tak ada yang akan curiga — nol temuan terlihat
   * persis seperti nol masalah. Contoh di bawah disalin dari bentuk yang
   * SUNGGUHAN pernah ada di repo ini, bukan dikarang.
   */
  const contoh: [string, string, boolean][] = [
    [
      "owner-terakhir",
      'await tx.update(memberships).set({ archivedAt: new Date() }).where(eq(memberships.id, x));',
      true,
    ],
    [
      "owner-terakhir",
      'await tx.update(memberships).set({ role: targetRole, branchId: null }).where(eq(memberships.id, m.id));',
      true,
    ],
    [
      "bentrok-unik",
      'const [u] = await tx.insert(users).values({ email, passwordHash, nama }).returning();',
      true,
    ],
    ["cuti-bertindih", 'const [row] = await tx.insert(leaveRequests).values({ companyId }).returning();', true],
    // Dua pintu yang dulu LOLOS karena daftar tabelnya cuma memuat tiga nama —
    // dan keduanya membalas 500 di produksi sampai ditembak balapan.
    [
      "bentrok-unik",
      'const [row] = await db.insert(ingredients).values({ companyId, slug, kode, nama: body.nama }).returning();',
      true,
    ],
    [
      "bentrok-unik",
      'const [row] = await db.insert(supplies).values({ companyId, nama: body.nama, satuan: body.satuan }).returning();',
      true,
    ],
    // …dan yang TIDAK boleh tertuduh:
    ["owner-terakhir", 'await tx.update(memberships).set({ employeeCode: kode }).where(eq(x));', false],
    ["bentrok-unik", 'await tx.insert(memberships).values({ userId, companyId });', true],
    // `saleItems` bukan `sales`; batas kata harus memisahkannya
    // Sejak daftar dilebarkan ke seluruh 32 tabel unik (2026-08-24), kedua
    // bentuk ini DIKENALI — dan pintunya yang nyata dibayar lewat `dasar`
    // beralasan, bukan dengan menyempitkan kosakata sapuannya.
    ["bentrok-unik", 'await tx.insert(menuComponents).values({ menuId, ingredientId });', true],
  ];

  it.each(contoh)("%s mengenali: %s → %s", (nama, kode, harus) => {
    const a = ATURAN.find((x) => x.nama === nama)!;
    expect(a.tulis.test(kode)).toBe(harus);
  });

  it("pola penjaganya mengenali panggilan yang sungguhan dipakai", () => {
    const owner = ATURAN.find((a) => a.nama === "owner-terakhir")!;
    expect(owner.penjaga.test('await kunciAntrean(tx, "owner", auth.company_id!);')).toBe(true);
    expect(owner.penjaga.test('await kunciAntrean(tx, "pengajuan", a, b);')).toBe(false);
    const unik = ATURAN.find((a) => a.nama === "bentrok-unik")!;
    expect(unik.penjaga.test('if (bentrokUnikPada(e, "users_email_unique")) {')).toBe(true);
    expect(unik.penjaga.test("const x = 1;")).toBe(false);
    // Keempat bentuk penjaga yang SUNGGUHAN dipakai di repo ini. Tiga di antara
    // ini dulu tak dikenali, dan ketiganya menghasilkan tuduhan PALSU — yang
    // merusak gerbang persis sama parahnya dengan melewatkan pintu.
    expect(unik.penjaga.test("if (bentrokUnik(err)) {")).toBe(true); // kebersihan
    expect(unik.penjaga.test(".onConflictDoUpdate({ target: users.email })")).toBe(true); // seed/guest
    expect(unik.penjaga.test(".onConflictDoNothing()")).toBe(true);
    expect(unik.penjaga.test('await kunciAntrean(tx, "bahan-slug", companyId);')).toBe(true); // bulk
    expect(unik.penjaga.test('await tanpaBentrok("x", () => db.insert(y))')).toBe(true);
    expect(unik.penjaga.test('.where(eq(ingredients.id, id))\n  .for("update");')).toBe(true);

    const daftar = ATURAN.find((a) => a.nama === "ganti-daftar")!;
    // Empat bug kelas ini, disalin dari bentuk aslinya sebelum diperbaiki.
    expect(daftar.tulis.test("await tx.insert(storageLocationPetugas).values(uniqueIds.map(")).toBe(true);
    expect(daftar.tulis.test("await tx.insert(ingredientSuppliers).values(")).toBe(true);
    expect(daftar.tulis.test("await tx.insert(supplySuppliers).values(")).toBe(true);
    expect(daftar.tulis.test("await tx.insert(storageLocationIngredients).values(")).toBe(true);
    // …dan yang bukan tabel pasangan tak boleh tertuduh oleh aturan INI.
    expect(daftar.tulis.test("await tx.insert(ingredients).values({ slug })")).toBe(false);
    // Kedua bentuk penjaga yang sah untuk kelas ini, keduanya sungguhan dipakai.
    expect(daftar.penjaga.test('await kunciAntrean(tx, "isi-rak", companyId);')).toBe(true);
    expect(daftar.penjaga.test('.where(eq(supplies.id, item.id))\n  .for("update");')).toBe(true);
    expect(daftar.penjaga.test("await tx.delete(x); await tx.insert(y).values(z);")).toBe(false);
  });

  it("BATAS tak memotong pembantu kecil DI DALAM handler", () => {
    // Regresi langsung: potongan pada `const slugUnik = (` memisahkan
    // `kunciAntrean` dari INSERT yang dijaganya, dan sapuan ini lalu menuduh
    // perbaikan yang benar. Badan di bawah harus tetap SATU.
    const contoh = [
      '  .post("/bulk", requireRole("owner"), async (c) => {',
      "    const rows = await db.transaction(async (tx) => {",
      '      await kunciAntrean(tx, "bahan-slug", companyId);',
      "      const slugUnik = (nama: string): string => nama.toLowerCase();",
      "      return tx.insert(ingredients).values(items.map((b) => ({ slug: slugUnik(b.nama) })));",
      "    });",
      "  })",
    ].join("\n");
    const potong = badan(contoh);
    expect(potong).toHaveLength(1);
    const unik = ATURAN.find((a) => a.nama === "bentrok-unik")!;
    expect(unik.tulis.test(potong[0].teks)).toBe(true);
    expect(unik.penjaga.test(potong[0].teks)).toBe(true);
  });
});
