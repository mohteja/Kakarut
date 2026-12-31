# 📱 Changelog API Terakasir — untuk Tim Mobile

Ringkasan **apa yang berubah di API server** per rilis, supaya tim mobile tidak
perlu membandingkan ulang seluruh `docs/API-CONTRACT.md` (2.300+ baris) setiap
kali menerima kiriman baru.

**Cara membaca:**

| Penanda | Artinya |
| --- | --- |
| 🔴 **WAJIB** | Aplikasi mobile yang sudah ada **akan salah/berbeda perilaku** bila tidak disesuaikan. Kerjakan sebelum rilis berikutnya. |
| 🟡 **PERLU DICEK** | Tidak merusak, tapi tampilan/asumsi lama bisa jadi keliru. Tinjau layar terkait. |
| 🟢 **BARU** | Kemampuan baru. Kerjakan bila fiturnya memang mau dibawa ke mobile. |
| ⚪️ **INFO** | Tidak menuntut perubahan kode. |

**Status rilis:** setiap entri diawali baris **"Sudah di-merge ke production"**
begitu tayang. Entri **tanpa** baris itu berarti belum tayang — mobile boleh
menundanya. Baris ini wajib ada di setiap entri; kalau hilang, mobile akan
mengira fitur yang sudah aktif belum bisa dipakai.

**Acuan lengkap tetap `docs/API-CONTRACT.md`** — dokumen ini hanya penunjuk
arah. Lampiran A pada dokumen itu adalah salinan utuh
`packages/shared/src/types.ts`, jadi definisi tipe selalu bisa dicek di sana
tanpa akses repo server.

---

## ⚪️ Password salah di dalam sesi: 403, bukan 401

⚪️ **INFO** — tidak menuntut perubahan kode; versi HP lama ikut tertolong.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#286 (`40c1af23`).

- Password yang diminta ulang di dalam sesi dan ternyata salah kini dijawab
  **403**, dengan `error` yang bisa ditampilkan apa adanya: `POST /profil/password`,
  `PUT /profil/pin`, `DELETE /onboarding/akun`, dan `PATCH /{mod}/faktur/:key`.
- Dulu **401**, yang dibaca aplikasi sebagai sesi berakhir: orang yang salah
  ketik password di Ganti Password atau Hapus Akun terlempar ke halaman login.
- 401 di luar login kini hanya berarti sesinya memang tidak berlaku lagi.

---

## 🟡 Pembayaran kembar ditahan: 400 `penjualan_kembar`

🟡 **PERLU DICEK** — tak ada yang perlu diubah selama galat 400 dari
`POST /penjualan` tampil di lembar bayar, lembarnya tetap terbuka, dan tekanan
berikutnya membawa `client_ref` yang sama.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#284 (`092ae3b1`).

- Pesanan yang sama persis (kasir, meja, tamu, isi) dibayar lagi dalam 3 menit
  dengan `client_ref` lain → **400** `sebab: "penjualan_kembar"`, tanpa transaksi.
  Dulu 201: satu pembelian tercatat tiga kali dalam satu menit, karena lembar
  bayar yang tertutup selagi menunggu membawa kunci baru saat dibuka lagi. Total
  dan diskonnya tidak ikut dibandingkan.
- `error`-nya menyebut jam dan nomor penjualan yang sudah tercatat. Tampilkan apa
  adanya.
- Kasir menekan sekali lagi → kirim ulang dengan `client_ref` yang **sama** →
  **201**. Dalam 2 detik pertama jawabannya masih 400, supaya ketukan ganda dan
  ulangan otomatis tidak dihitung sebagai jawaban kasir.
- Tidak berlaku untuk pembayaran open bill, QRIS dinamis, `/sync`, kiriman tanpa
  `client_ref`, dan pesanan sampai 2 porsi, kecuali meja makan, nama, atau WA-nya
  terisi dan sama di kedua nota.
- Rinciannya di `docs/API-CONTRACT.md`, bagian Penjualan POS.

---

## 🟡 Open bill: `sidik` menolak simpanan dari layar yang basi

🟡 **PERLU DICEK** — aplikasi lama tetap jalan, tapi di sana tambahan dari dua
perangkat ke satu bill masih bisa saling menimpa tanpa pesan.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#281 (`ca187fee`); ponsel lewat mohteja/kakarut-mobile#55.

- `GET /open-bill/:id`, `POST /open-bill`, dan `PUT /open-bill/:id` membalas
  `sidik: string`. Kirim balik apa adanya di `PUT` berikutnya; jangan diurai.
- Bill-nya sudah berubah sejak dimuat (perangkat lain menambah pesanan, mengubah
  porsi, catatan sajian, nama tamu, atau meja) → **409** `kode: "bill_berubah"`,
  tanpa menulis apa pun. Muat ulang, satukan dengan yang belum terkirim di layar,
  lalu kirim lagi dengan `sidik` dan `client_ref` yang baru.
- Dulu jawabannya 200: 1 Bakso dari HP menimpa 1 Bakso "pedas" yang baru ditambah
  perangkat lain, dan catatan sajian atau nama tamu yang diganti di sana kembali
  ke isi lamanya.
- Status dapur dan baris yang dipisah dapur (`porsi_terlihat`) tidak mengubah
  `sidik`.
- `PUT` ber-`sidik` tidak menebak pasangan per menu, sama seperti yang
  ber-`client_ref`: `items[]` tanpa `id` selalu baris baru.
- `POST /penjualan` menerima `open_bill_sidik?: string`: `sidik` bill yang dimuat
  layar pembayarnya. Bill-nya sudah lain → **409** `sebab: "bill_berubah"`, tanpa
  transaksi. Dulu 201: dua perangkat menaikkan satu sajian dari 1 ke 2, salah
  satunya langsung membayar, dan yang ditagih serta dimasak hanya 2 dari 3 porsi.
  Muat ulang, perlihatkan ke kasir (totalnya bisa berubah), lalu bayar lagi.
  `/sync` menerima kuncinya tanpa memeriksanya.
- `POST` dan `PUT /open-bill` + `kiriman?: string` (butuh `client_ref`), penanda
  percobaan. Pakai satu `client_ref` untuk semua percobaan menyimpan sampai salah
  satunya diketahui tersimpan, dan penanda berbeda untuk isi yang berbeda.
  Jawabannya membawa `kiriman_tersimpan`: percobaan yang benar-benar tersimpan.
  Berbeda dari yang baru dikirim → susulkan bedanya dengan kunci baru. Pesanan
  yang jawabannya hilang lalu ditambah kasir tidak masuk dapur dua kali.
- Server yang belum diperbarui tidak membalas `sidik`. Kirim `sidik`,
  `client_ref`, `kiriman`, dan `open_bill_sidik` hanya bila bill yang dimuat
  membawa `sidik`; server lama menolak kunci yang tak dikenalnya (**400**). Di
  `POST /open-bill` belum ada bill yang dimuat: `kiriman` di sana hanya sesudah
  server itu pernah membalas `sidik`.
- Rinciannya di `docs/API-CONTRACT.md`, bagian Open bill.

---

## 🟡 Papan Pesanan: Selesai hanya mengenai porsi yang terlihat di papan

🟡 **PERLU DICEK** — aplikasi lama tetap jalan, tapi di sana porsi yang baru
ditambah kasir masih ikut tercatat selesai.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#281 (`ca187fee`); ponsel lewat mohteja/kakarut-mobile#55.

- `POST /pesanan/:jenis/:id/item/:itemId/status` dengan `status: "selesai"`
  menerima `porsi_terlihat?: number`: porsi baris itu yang sedang tampil. Kasir
  yang menambah porsi sebelum papannya menyegarkan diri membesarkan baris yang
  sama; dulu satu ketukan menutup semuanya, jadi tambahannya ditagih tanpa pernah
  dimasak. Kini selebihnya menjadi baris baru berstatus `dikerjakan`.
- `POST /pesanan/:jenis/:id/status` dengan `status: "selesai"` menerima
  `baris_terlihat?: [{ id, qty }]`: semua baris `dikerjakan` yang sedang tampil.
  Yang tak disebut tetap `dikerjakan`.
- Keduanya membalas `porsi_baru: [{ id, nama, qty }]`: yang belum ikut selesai.
  Sebutkan di layar, supaya dapurnya tahu masih ada yang harus dibuat. Barisnya
  bisa muncul persis di bawah jari yang baru menekan, jadi web dan HP baru
  menerima Selesai lagi di kartu itu sesudah sedetik.
- Kirim hanya untuk `open_bill`. Penjualan yang direfund seluruhnya tampil 0
  porsi, dan 0 ditolak **400**.
- Server yang belum diperbarui menolak kuncinya, **400** `isian tak dikenal: …`:
  ulangi sekali tanpa kunci itu.
- `PUT /open-bill/:id` dan `POST /penjualan` dari layar yang belum mengenal baris
  barunya tetap diterima.

---

## ⚪️ Papan Pesanan: urutan sajian di kartu tetap

⚪️ **INFO** — tidak menuntut perubahan kode.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#281 (`ca187fee`); ponsel lewat mohteja/kakarut-mobile#55.

- `items[]` pada `GET /pesanan`, `GET /open-bill/:id`, dan `GET /penjualan/:id`,
  juga slip pesanan, kini selalu dalam urutan kasir memesannya; yang menyusul ada
  di bawah. Dulu baris yang baru ditandai pindah ke bawah dan sajian berikutnya
  naik ke tempatnya, jadi ketukan kedua pada Selesai menutup sajian yang belum
  dimasak. Jangan mengurutkannya lagi di layar.
- Tombol yang muncul di titik yang sama kini milik sajian yang sama
  (Kembalikan, atau Batalkan di kasir). Web dan HP baru mengabaikan tekanan kedua
  di titik itu selama sedetik.

---

## ⚪️ Open bill: porsi tambahan pada sajian yang sudah ditutup dapur jadi baris baru

⚪️ **INFO** — tidak menuntut perubahan kode.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#281 (`ca187fee`); ponsel lewat mohteja/kakarut-mobile#55.

- `PUT /open-bill/:id`: `qty` yang dinaikkan pada baris ber-`pesanan_status`
  `"batal"` atau `"selesai"` tidak lagi ikut batal atau ikut selesai. Yang sudah
  ditutup dapur tetap sebanyak itu; lebihnya menjadi baris baru berstatus
  `dikerjakan`, dengan harga terkunci dan add-on yang sama. Dulu dapurnya tak
  pernah tahu harus membuatnya, padahal jawabannya 200.
- `POST /penjualan` yang membayar bill: porsi di atas baris yang sudah `selesai`
  juga menjadi baris nota sendiri berstatus `dikerjakan`, dengan harga terkunci
  yang sama. Totalnya tidak berubah.
- Jawabannya bisa memuat satu baris lebih banyak daripada yang dikirim.
- `PUT` menimbang porsi itu di gerbang "tolak pesanan melebihi stok": **400** bila
  bahannya kurang.

---

## 🟢 Open Bill menerima `client_ref`: kiriman ulang tak membuat bill kembar

🟢 **BARU** — opsional; aplikasi lama tetap jalan seperti sebelumnya.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#281 (`ca187fee`); ponsel lewat mohteja/kakarut-mobile#55.

- `POST /open-bill` + `client_ref?: uuid`, satu per pesanan. Kalau jawabannya
  hilang di jalan, kirim lagi dengan kunci yang SAMA: server membalas **200**
  berisi bill yang sudah tersimpan. Tanpa kunci, kiriman ulang Take Away tetap
  membuat bill kedua, dan di meja dine-in tetap ditolak `meja_sudah_ada_bill`
  oleh bill-nya sendiri.
- Tamunya menambah pesanan sebelum sempat diulang: kuncinya tetap yang itu.
  Server tidak membandingkan isinya, jadi bandingkan jawabannya dengan layar dan
  susulkan bedanya lewat `PUT /open-bill/:id`. Kunci baru melahirkan bill kedua.
- Bill-nya sudah dibayar atau dibatalkan orang lain: **409**
  `kode: "bill_sudah_ditutup"` + `sudah_dibayar`.
- `PUT /open-bill/:id` + `client_ref?: uuid` yang BARU untuk tiap perubahan, dan
  yang sama hanya untuk mengulangnya: **200** berisi bill yang sekarang, tanpa
  menulis apa pun. Tanpa kunci, ulangan dari perubahan yang dipisah server jadi
  baris baru (entri di atas) ditolak **400** `baris_bill_tak_bisa_dihapus`.
- `PUT` berkunci tidak lagi menebak pasangan per menu: `items[]` tanpa `id` selalu
  baris baru. Sebutkan `id` semua baris yang sudah ada.

---

## 🟡 Tutup Toko memuat DP & pelunasan lewat QRIS/transfer

🟡 **PERLU DICEK** — hanya menambah; aplikasi lama tetap jalan, tapi belum
menampilkan totalnya.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#281 (`ca187fee`); ponsel lewat mohteja/kakarut-mobile#55.

- `GET /laporan/tutup-toko` → `per_metode[]` + `dp_reservasi`,
  `pelunasan_piutang`, `total`: uang DP reservasi dan pelunasan piutang yang
  TIDAK lewat laci. Dulu tak tampil di mana pun, jadi QRIS di laporan lebih
  kecil daripada yang masuk rekening. `total` = `bersih` + keduanya.
- `bersih` tidak berubah: tetap pembayaran nota, tetap berjumlah
  `penerimaan_bersih`. Yang tunai lewat laci tetap di `kas_masuk`/`kas_keluar`
  dan tidak diulang.
- Pelunasan TUNAI yang diterima saat kasir tutup ikut di sini, di bawah `tunai`.
- `dp_reservasi` dan `total` bisa **negatif** (DP dikembalikan). Sebuah metode
  bisa tampil dengan `diterima` 0 bila hari itu hanya menerima DP/pelunasan.
- `sumber[].jenis` + `dp_masuk`, `dp_keluar`, `pelunasan`.

---

## ⚪️ Operasional Cabang & Laporan: refund mengurangi metode yang mengembalikan uangnya

⚪️ **INFO** — tidak menuntut perubahan kode; angkanya yang berubah.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#281 (`ca187fee`); ponsel lewat mohteja/kakarut-mobile#55.

- `GET /shift/pantau` (`penjualan_tunai`, `penjualan_nontunai`) dan
  `GET /laporan` (`per_metode`): refund dan void kini mengurangi metode yang
  dipakai MENGEMBALIKAN uangnya, sama dengan Tutup Toko dan rekap shift. Nota
  QRIS yang dibayar balik tunai dulu mengurangi QRIS.
- `GET /shift/pantau`: refund dan void nota `campuran` ikut dikurangkan. Dulu
  tunainya kelebihan sebesar tunai yang sudah dikembalikan.
- `per_metode[].total` kini **bisa negatif** dan `jumlah` **bisa 0**: metode yang
  pada rentang itu hanya dipakai mengembalikan uang.
- Refund tetap dihitung di tanggal NOTANYA. Tutup Toko memakai hari uangnya
  keluar, jadi keduanya sama untuk refund di hari yang sama.
- `penjualan_tunai_shift` dan `kas_sistem` tidak berubah; keduanya sudah benar.

---

## ⚪️ Kirim ulang "Buat Perusahaan" membuka usaha yang sama

⚪️ **INFO** — tidak menuntut perubahan kode; versi HP lama ikut terlindungi.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#281 (`ca187fee`); ponsel lewat mohteja/kakarut-mobile#55.

- `POST /onboarding/perusahaan` dari token tanpa perusahaan, untuk akun yang
  sudah punya usaha aktif sendiri, kini membalas **200** berisi sesi usaha itu.
  Dulu lahir usaha kedua setiap kali balasan pertama hilang di jalan.
- Bentuk balasannya sama dengan 201. Isian kiriman kedua diabaikan.

---

## 🔴 Diskon kasir wajib alasan; di atas batas dengan PIN + Laporan Diskon

🔴 **WAJIB** — `POST /penjualan` dengan diskon tanpa `diskon_kategori` kini
**400** (`sebab: "alasan_diskon_wajib"`). Antrean `/sync` dari aplikasi lama
tetap diterima.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#256 (`9cf54e86`); ponsel lewat mohteja/kakarut-mobile#29.

- Badan penjualan + `diskon_kategori`, `diskon_catatan?`,
  `diskon_pin_owner?`. Di atas `diskon_maks_persen` boleh dengan PIN
  owner/admin (`diskon_butuh_pin` bila tanpa PIN). Jangan menyimpan PIN di
  antrean offline — tahan diskon di atas batas saat offline.
- `SaleRow` + `diskonKategori`, `diskonCatatan`, `diskonDisetujuiOleh`.
- `GET /laporan/diskon` (owner/admin/finance), `rows_terpotong`.

---

## 🔴 Pembatalan sebelum bayar wajib alasan + PIN (`DELETE /open-bill/:id`, status `batal`)

🔴 **WAJIB** — tanpa badan baru, menghapus bill berisi pesanan kini **400**.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#256 (`9cf54e86`); ponsel lewat mohteja/kakarut-mobile#29.

- `DELETE /open-bill/:id` dan `POST /pesanan/open_bill/:id/item/:itemId/status`
  / `POST /pesanan/open_bill/:id/status` dengan `status: "batal"` butuh
  `{kategori, catatan?, pin_owner}` bila ada pesanan bernilai yang batal
  ditagih. Kategori bertambah `bahan_habis`. Galat `sebab:
  "alasan_batal_wajib"` (400) atau `pin_refund_*` (403).
- Laporan Void & Refund + `jenis: "batal_pesanan"` (`metode_kembali: null`),
  `jumlah_batal_pesanan`, `total_batal_pesanan`.

---

## 🟢 Batalkan transaksi (void) + Laporan Void & Refund

🟡 **PERLU DICEK** — `DELETE /penjualan/:id` kini **409** untuk transaksi
di shift yang sudah ditutup; `SaleRow` bertambah 5 medan.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#256 (`9cf54e86`); ponsel lewat mohteja/kakarut-mobile#29.

- `POST /penjualan/:id/batal` `{kategori, catatan?, pin_owner?, metode_kembali?, client_ref?}` —
  owner/admin/kasir (kasir wajib PIN owner/admin). Transaksi tetap ada;
  uangnya kembali lewat refund penuh di shift yang sedang buka; stok kembali.
- `SaleRow` + `dibatalkanAt`, `dibatalkanOleh`, `batalKategori`,
  `batalCatatan`, `batalDisetujuiOleh`; `GET /penjualan` tiap baris +
  `dibatalkan`, `batal_alasan`. Tampilkan lencana **Dibatalkan**.
- `GET /laporan/void-refund` (owner/admin/finance) — dipotong 2000 kejadian
  (`rows_terpotong`).

---

## 🟢 Peran `finance` (keuangan, mode Pro)

🟡 **PERLU DICEK** — `UserRole` bertambah satu nilai: `finance`.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#255 (`ece887a`); ponsel lewat mohteja/kakarut-mobile#28.

- Lintas cabang (tanpa `branch_id`), menu: Beranda, Laporan, Profil Saya,
  Riwayat Transaksi, Stok (baca), Beli Bahan Baku, Beli Perlengkapan, Bahan
  Baku. Di luar daftar izinnya server membalas **403** dengan
  `sebab: "finance_tidak_berwenang"`.
- Finance melihat angka biaya (harga beli, HPP) seperti owner/admin.
- Klien yang memetakan peran ke layar harus mengenali `finance`; jangan
  jatuhkan ke layar kasir (POS akan 403).

---

## 🟢 Nilai rupiah riwayat stock opname (`nilai`, `harga_satuan`, `nilai_selisih`)

🟢 **BARU** — tambahan field, klien lama tetap jalan.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#255 (`ece887a`); ponsel lewat mohteja/kakarut-mobile#28.

- `GET /stok/opname/riwayat` tiap sesi + `nilai: RingkasNilaiOpname | null`
  (`nilai_bertambah`, `nilai_berkurang`, `nilai_bersih`, rupiah).
- `GET /stok/opname/sesi/:id` + `nilai` yang sama, dan tiap item +
  `harga_satuan` & `nilai_selisih` (selisih × harga beli per satuan saat ini;
  baris ditolak = 0).
- Semuanya `null` untuk peran selain owner/admin — tampilkan "tak terlihat",
  jangan Rp 0. Tujuannya: angka untuk diinput ke aplikasi akuntan.

---

## 🟢 SO Harian per tempat: `dicek_hari_ini` (progres per tempat)

🟢 **BARU** — tambahan field, klien lama tetap jalan.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#255 (`ece887a`); ponsel lewat mohteja/kakarut-mobile#28.

- `GET /stok/cek-harian` + `dicek_hari_ini: string[]` — id bahan yang sudah
  ditandai SO Harian hari ini (cabang ini). Dipakai layar pilih tempat untuk
  menampilkan progres "x/y dicek hari ini" / "✅ sudah dicek hari ini".
- SO Harian kini dikerjakan **per tempat penyimpanan, sesuai izin**: petugas
  terikat (cashier, tim, kitchen, bar) hanya melihat tempat yang petugasnya
  kosong atau memuat dirinya; "Semua tempat" hanya untuk owner/admin. Aturan
  izin sama dengan SO Mingguan (`pastikanPetugasBahan`).

---

## 🟡 SO Harian (Daily Spot Check): Tidak ada tanpa jumlah + `perlu_dihitung`

🟡 **PERILAKU BERUBAH** — server lebih longgar; klien lama tetap jalan.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#254 (`f30c91e`); ponsel lewat mohteja/kakarut-mobile#27.

- `POST /stok/cek-harian`: `sesuai:false` tak lagi wajib dihitung (dulu 400
  tanpa `opname_session_id`). Yang dihitung tetap boleh dikirim lewat sesi.
- `GET /stok/cek-harian` + `perlu_dihitung` (`CekHarianPerluRow[]`) — tampilkan
  sebagai prioritas di SO Mingguan (Weekly Full Count).

---

## 🟢 Refund: uang dikembalikan lewat apa (`metode_kembali`)

🟢 **BARU** — medan opsional; klien lama tetap jalan (refund ikut metode bayar).

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#254 (`f30c91e`); ponsel lewat mohteja/kakarut-mobile#27.

- `POST /penjualan/:id/refund` menerima `metode_kembali` (`tunai|qris|transfer`).
  Penjualan QRIS/transfer yang refundnya diambil tunai dari laci WAJIB
  dikirim `tunai` — rekap shift mengurangkannya dari kas laci (dulu dari
  saldo QRIS → tutup kasir minus). Balasan + `metode_kembali`.

---

## 🟢 Laporan Selisih Pemakaian (`GET /laporan/selisih-pemakaian`)

🟢 **BARU** — rute tambahan (owner/admin).

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#253 (`495e599`); ponsel lewat mohteja/kakarut-mobile#26.

- Query: `dari`, `sampai`, `branch_id` (atau `all`), `ambang` (persen 0–100,
  bawaan 5; selain angka → 400).
- `LaporanSelisihPemakaian` → per bahan ber-"Lacak stok"
  (`SelisihPemakaianRow`): `pakai_resep` (Σ resep penjualan), `waste`,
  `koreksi`, `selisih` (−Σ selisih opname DISETUJUI di luar waste & koreksi;
  positif = terpakai lebih), `pakai_nyata` (null bila belum ada opname),
  `persen`, `nilai_selisih`, `nilai_waste`, `kali_opname`, `status`
  (`wajar|lebih|kurang|belum_dihitung|tanpa_resep`), `faktor`, `saran`
  (`SaranTakaranRow[]`: takaran resep per menu → takaran saran).

---

## 🟢 Menu terlaris menghitung isi paket & add-on (`GET /laporan/menu-laris`)

🟢 **BARU** — medan tambahan; klien lama tetap jalan (peringkatnya saja yang berbeda).

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#253 (`495e599`); ponsel lewat mohteja/kakarut-mobile#26.

- `MenuLarisRow` + `qty_paket` (porsi sebagai isi paket = porsi paket ×
  pengali), `qty_total` (qty + qty_paket, dasar peringkat), `tipe`,
  `isi_paket` (mis. "Bakso Biasa ×1"). Menu yang hanya terjual lewat paket
  ikut muncul (qty 0). `total_qty` tetap Σ `qty` (tak dihitung dua kali).
- `MenuLaris.addons: AddonLarisRow[]` — `{grup, nama, jumlah, omzet}`,
  jumlah = pilihan × porsi ditagih; omzet sudah termasuk di omzet menu.
- Urutan bawaan: `urutMenuLaris` (qty_total, lalu omzet).

---

## 🟢 Laporan pendapatan dipisah makanan & minuman (`GET /laporan` → `per_jenis`)

🟢 **BARU** — medan tambahan; klien lama tak terpengaruh.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#253 (`495e599`); ponsel lewat mohteja/kakarut-mobile#26.

- `LaporanHarian.per_jenis: LaporanPerJenisRow[]` — selalu dua baris
  (makanan, minuman): `qty`, `omzet` (harga × porsi ditagih, sebelum diskon
  per transaksi & PB1), `hpp`, `laba_kotor`, `persen` (dihitung server).
- `item_terjual[].jenis` — jenis kategori menunya (menu/kategori tiada → makanan).

---

## 🟢 Kunci perangkat — masuk lagi tanpa password (`/api/auth/perangkat`)

🟢 **BARU** — rute tambahan; token akses tetap 12 jam, klien lama tak terpengaruh.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#253 (`495e599`); ponsel lewat mohteja/kakarut-mobile#26.

- `POST /auth/perangkat` (bertoken) → `{kunci_perangkat, kedaluwarsa_pada}`.
- `POST /auth/perangkat/masuk` `{kunci_perangkat}` → sesi baru + kunci baru
  (yang lama mati). 401 `kunci_perangkat_tidak_berlaku` → login password.
- `POST /auth/perangkat/cabut` `{kunci_perangkat}` — saat keluar.
- Simpan kunci di Keychain/Keystore dan buka dengan biometrik / sandi HP.

---

## 🟢 Kasir & Take Away wajib + nomor antrean take away + papan denah

🟢 **BARU** — medan tambahan; klien lama tak terpengaruh (nomor tak tampil saja).

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#253 (`495e599`); ponsel lewat mohteja/kakarut-mobile#26.

- Meja take away kini **tepat satu per cabang**, bernama "Kasir & Take Away"
  (migrasi 0117 mengganti nama "Ruang Tunggu" & melengkapi cabang yang belum
  punya). `POST /meja` take away kedua → **409**; `PATCH /meja/:id`
  `is_active:false` pada take away → **400**.
- `nomor_antrean: number|null` (TA-n per cabang per hari) di `OpenBillRow`,
  `OpenBillDetail`, `PesananRow`; `SaleRow.nomorAntrean`. Diambil saat bill
  disimpan di meja take away; penjualan dari bill mewarisinya; jual langsung
  di take away mengambil nomor baru; pindah ke dine-in melepasnya.
- `PesananRow.meja_id` — papan denah menaruh pesanan di mejanya.
- Slip dapur & bon bill take away mencetak "Take Away TA-n"
  (`labelMejaPesanan`).

---

## 🟢 Ruangan di denah meja (`/api/meja/ruangan`) + `MejaDto.ruangan_id`

🟢 **BARU** — medan & rute tambahan; klien lama tak terpengaruh.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#253 (`495e599`); ponsel lewat mohteja/kakarut-mobile#26.

- `GET/POST/PATCH/DELETE /meja/ruangan` — kotak ruangan per cabang
  (`RuanganDto`: `pos_x`, `pos_y`, `lebar`, `tinggi` dalam persen kanvas).
- `PUT /meja/tata-letak` menerima `ruangan` (opsional) dan menghitung ulang
  `ruangan_id` tiap meja dari posisinya. `MejaDto.ruangan_id` (string|null).

---

## 🟢 Cek stok harian (`/api/stok/cek-harian`) — sesuai/tidak sesuai tanpa jumlah

🟢 **BARU** — tak mengubah perilaku klien lama.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#249 (`c3f0794`, CI production #530 hijau); ponsel lewat mohteja/kakarut-mobile#25.

- `POST /stok/cek-harian` — tiap bahan `sesuai: true|false`, tanpa jumlah.
  Bahan tidak sesuai dihitung dulu lewat `POST /stok/opname` (jalur lama), lalu
  `opname_session_id`-nya dikirim di sini.
- `GET /stok/cek-harian` — `CekHarianStatusDto`: sudah cek hari ini, opname
  jumlah terakhir & jatuh tempo mingguan (`OPNAME_JUMLAH_TIAP_HARI` = 7),
  riwayat 14 cek terakhir.

---

## 🟡 Open bill memesan bahan: sisa porsi & gerbang stok dihitung dari stok bebas

🟡 **PERLU DICEK** — bentuk kawat tak berubah, ARTI angkanya berubah.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#248 (`0222e56`, CI production #527 hijau); ponsel lewat mohteja/kakarut-mobile#24.

- Permintaan pemilik: open bill langsung mengurangi stok saat disimpan.
  Bahan untuk baris open bill yang masih berjalan (bukan `batal`, bill belum
  ditutup) kini **dipesan**: dikurangkan dari saldo saat menghitung
  `GET /menu/ketersediaan` (sisa porsi), `POST /penjualan/cek-stok`
  (`kurang[].saldo` = sisa bebas), gerbang `POST /penjualan` tanpa
  `open_bill_id`, dan gerbang `POST/PUT /open-bill`.
- Saldo fisik `GET /stok` **tidak** berubah: barang baru tercatat keluar saat
  bill dibayar. Bill dibayar/dibatalkan → pesanannya lepas otomatis.
- Klien perlu menyegarkan sisa porsi sesudah bill disimpan/dihapus (dulu cukup
  sesudah penjualan).

---

## 🟢 `jenis` makanan/minuman: kategori menu & sajian papan pesanan

🟢 **BARU** — medan tambahan; klien lama yang tak membacanya tak terpengaruh.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#248 (`0222e56`, CI production #527 hijau); ponsel lewat mohteja/kakarut-mobile#24.

- `GET/POST/PATCH /api/kategori` kini membawa `jenis: "makanan" | "minuman"`
  (`KategoriMenuDto`). `POST` tanpa `jenis` → ditebak server dari nama
  (`tebakJenisKategori`: minum/es/jus/kopi/teh/… = minuman). `PATCH` menerima
  `jenis` saja. Kategori **bahan** (`/api/kategori-bahan`) tidak berubah.
- `GET /api/pesanan` — tiap `items[]` membawa `jenis` (dari kategori menunya;
  menu/kategori yang sudah tiada = `makanan`). Dipakai kotak papan grid untuk
  hitungan "🍜 Makanan 2/3 dikirim · 🥤 Minuman 1/2" (`hitungKirimPerJenis`).
- Migrasi 0114 menebak jenis kategori yang sudah ada dari namanya.

---

## 🟢 Penggajian (`/api/gaji/*`, owner & HRD) + slip gaji sendiri (`/api/profil/slip-gaji`)

🟢 **BARU** — tak mengubah perilaku klien lama.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#248 (`0222e56`, CI production #527 hijau); ponsel lewat mohteja/kakarut-mobile#24.

- Modul penggajian untuk owner & HRD: setelan perusahaan (tanggal mulai periode,
  cuti dibayar), setelan per karyawan (bulanan/harian, jam kerja, toleransi telat,
  potongan, lembur, tunjangan), kasbon, periode draft → final → dibayar, slip
  per karyawan. Rincian rumus & rute: API-CONTRACT bagian `/api/gaji`.
- Semua peran: `GET /api/profil/slip-gaji` (+ `/:id`) — slip milik sendiri,
  periode final/dibayar saja.
- Tipe baru di `types.ts`: `GajiRincian`, `GajiSlipRow`, `GajiSlipDetailDto`,
  `GajiPeriodeRow`, `GajiPeriodeDetailDto`, `GajiKaryawanRow`,
  `GajiSetelanKaryawanDto`, `GajiSetelanPerusahaanDto`, `KasbonRow`,
  `SlipGajiSayaRow`. Layar ponsel menyusul (tahap 4); kuncinya dicatat di
  `kunci-belum-dibaca.txt`.

---

## 🟡 Peran baru `hrd` (personalia) — `UserRole` bertambah, CHECK cabang dibalik

🟡 **PERLU DICEK** — klien yang memetakan peran dengan `switch` tertutup.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#248 (`0222e56`, CI production #527 hijau); ponsel lewat mohteja/kakarut-mobile#24.

- `UserRole` kini juga `"hrd"`. HRD **tanpa cabang** (`branch_id: null`), seperti admin.
- HRD hanya boleh ke `/karyawan`, `/absensi`, `/pengajuan`, `/kebersihan`,
  `/profil`, `/upload` + baca `/company` & `/cabang`. Selain itu **403**
  `sebab: "hrd_tidak_berwenang"`.
- Di modul itu HRD setara owner/admin: kelola karyawan (kecuali owner), rekap
  absen, ACC/tolak cuti, rekap & area kebersihan.
- `POST/PATCH /karyawan` & `POST /karyawan/undang` menerima `role: "hrd"`.
- Ponsel: beranda & menu HRD (mohteja/kakarut-mobile, branch yang sama).

---

## 🟡 Papan Pesanan Masuk: owner & admin LIHAT SAJA — `POST /api/pesanan/*` → 403

🟡 **PERLU DICEK** — layar papan pesanan untuk owner/admin.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#245 (`d9a5ba7`, CI cabang #518 hijau); ponsel lewat mohteja/kakarut-mobile#23.

- Owner & admin tetap boleh membaca semua `GET /api/pesanan…` (papan & riwayat).
- Semua `POST /api/pesanan/…` (status & sajian, per baris maupun pintasan
  kartu) dari owner/admin kini **403** `{ error, sebab: "pesanan_lihat_saja" }`.
  Kasir, tim, kitchen, dan bar tak berubah.
- Ponsel: `papan_pesanan_page.dart` menyembunyikan tombol ✅ Selesai,
  ↩ Kembalikan, 🍽/🥡, dan "Pindahkan ke Selesai" bila `user.isManajemen`, dan
  menampilkan keterangan "Mode pantau" (mohteja/kakarut-mobile, branch yang sama).
- Web: menu Pesanan Masuk kini tampil juga di lokasi Kantor (Pro) untuk dipantau.

---

## ⚪️ `POST /api/print/lan`: printer tak terjangkau kini 422 ber-`sebab`, bukan 502

⚪️ **INFO** — rute ini hanya dipakai web (ponsel mencetak langsung ke printer).

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#243 (`46d3a20`, CI cabang #513 hijau).

- Printer yang tak terjangkau dari server kini dibalas **422** `{ message, sebab: "printer_tak_terjangkau" }`, dulu **502**. Cloudflare mengganti balasan 502 dari origin dengan halaman galat HTML miliknya, jadi kalimat "printer tidak merespons" tak pernah sampai ke layar (uji web 31 Okt 2026).

---

## ⚪️ Laporan uji 31 Okt 2026 (gelombang 3) — cek tautan reset, /health ramping, rekomendasi beli bawaan 7 hari

⚪️ **INFO** — tak menuntut perubahan kode; satu bawaan berubah.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#241 (`bf257d4`, CI cabang #511 hijau: unit, verify-api, E2E); ponsel lewat mohteja/kakarut-mobile#22.

- `POST /api/auth/reset-password/cek` `{token}` → `{ok}` atau 400 (kalimat sama dengan `/reset-password`). Opsional: layar reset bisa memeriksa tautan sebelum formulir diisi.
- `GET /api/health` publik kini `{ ok, build }` — `storage` dicabut.
- `GET /api/rekomendasi/beli` tanpa `acuan` kini memakai **rata-rata 7 hari** (dulu `minggu_lalu`). Klien yang ingin perilaku lama mengirim `acuan=minggu_lalu`.
- Kode otomatis bahan baru paling sedikit 3 huruf (`UJT`, `TEP`), bukan 2.
- CSP mengizinkan Cloudflare Web Analytics.

---

## 🟡 Laporan uji 31 Okt 2026 (gelombang 2) — no. referensi QRIS/transfer, shift > 24 jam, WA member 9–15 angka, kartu stok "terima"

🟡 **PERLU DICEK** — tak ada yang memutus klien lama; dua aturan berubah.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#241 (`bf257d4`, CI cabang #511 hijau: unit, verify-api, E2E); ponsel lewat mohteja/kakarut-mobile#22.

| perubahan | klien |
| --- | --- |
| `POST /api/penjualan` (dan perintah `penjualan` di `/sync`) menerima `ref_bayar` (≤ 64, diabaikan untuk tunai); `SaleRow.refBayar`. | Opsional: kolom "No. referensi" di lembar bayar non-tunai & tampil di struk. |
| `ShiftPantauRow.terbuka_lama` — shift terbuka > 24 jam. | Tampilkan peringatan. Jam buka shift sebaiknya ditulis dengan tanggal. |
| `StokRow.kirim_keluar` — bagian `terpakai` yang berupa kiriman keluar (`terpakai` tetap gabungan). | Opsional. |
| `MutasiJenis` bertambah **`terima`** — kiriman masuk dari lokasi lain (dulu `produksi`). Arahnya MASUK. | Beri label "Terima transfer"; jenis tak dikenal jangan dianggap keluar. |
| Member: WA sah = **9–15 angka** (dulu ≥ 6). `POST/PATCH /customer` dengan WA di luar itu → 400; penjualan dengan WA pendek tak membuat member. | Cerminkan ambangnya (`member_wa.dart`). |
| Owner tak lagi ada di `GET /absensi/rekap`. Rekap absen hanya karyawan wajib absen. | — |
| Struk/bon/slip: awalan "Cabang" tak lagi digandakan (`labelCabangKertas`). | Cerminkan di pembangun struk. |

---

## 🔴 Laporan uji 31 Okt 2026 (gelombang 1) — PIN owner untuk refund kasir, akun tamu, logout per perangkat, harga saran & susut transfer

🔴 **WAJIB** — refund oleh kasir tanpa PIN owner kini **403**.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#241 (`bf257d4`, CI cabang #511 hijau: unit, verify-api, E2E); ponsel lewat mohteja/kakarut-mobile#22.

| perubahan | yang harus dilakukan klien |
| --- | --- |
| `POST /api/penjualan/:id/refund` menerima `pin_owner` (6 angka); **kasir wajib** mengirimnya. Penolakan 403 ber-`sebab`: `pin_refund_wajib` · `pin_refund_belum_diatur` · `pin_refund_salah`; 429 sesudah 5 PIN salah/15 menit. | Layar refund kasir menampilkan kolom PIN owner/admin. Owner/admin tidak. |
| `PUT /api/profil/pin` `{pin, password}` (owner/admin); `ProfilDto.pin_refund_diatur`. | Opsional — PIN diatur di web. |
| `AuthUser.is_tamu` (akun demo bersama). Aksi berikut **403 `sebab: "akun_tamu"`** untuk tamu: tambah/undang/ubah karyawan, ganti password, PIN, hapus akun, buat perusahaan, ganti mode, `PATCH /company`, `POST /print/lan`. | Sembunyikan aksi itu bila `is_tamu`. Data demo direset tiap malam (03.00 WIB) — token tamu lama jadi 401, masuk lagi lewat tombol Tamu. |
| `POST /api/auth/logout` — cabut token perangkat ini. | Panggil saat Keluar sukarela (best-effort). |
| `TransferStokItemRow.qty_dikirim` — yang berangkat; status faktur `sebagian` juga bila ada baris tiba kurang. Stok asal kini berkurang sebanyak yang DIKIRIM (susut di jalan tak kembali ke asal). | Tampilkan "dikirim X · susut Y" bila `qty_dikirim > qty`. |
| Harga saran menu = **HPP ÷ ambang food cost** perusahaan, dibulatkan ke atas Rp1.000 (`harga_saran`, `harga_jual_bulat`). `mult` tak lagi menentukan saran. | Tak ada perubahan bentuk. |
| `POST /api/print/lan` hanya port 9100–9109, 515, 631. | Tak berdampak (printer ponsel langsung). |

---

## 🔴 Halaman welcome — profil usaha wajib saat membuat perusahaan, zona waktu WIB/WITA/WIT, "Tambah karyawan" ke akun terdaftar jadi undangan

🔴 **WAJIB** — `POST /api/onboarding/perusahaan` **menolak** badan lama `{nama}`.

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#241 (`bf257d4`, CI cabang #511 hijau: unit, verify-api, E2E); ponsel lewat mohteja/kakarut-mobile#22.

**Apa.** Daftar tetap tak membuatkan perusahaan. Layar welcome (akun tanpa
perusahaan) kini meminta orangnya memilih: **"Saya karyawan"** (tunggu
diundang — layar menanyakan `GET /onboarding/status` sendiri tiap 10 detik)
atau **"Saya pemilik usaha"** (isi profil usaha lalu jadi owner).

**Yang berubah di permintaan:**

| rute | dulu | kini |
| --- | --- | --- |
| `POST /api/onboarding/perusahaan` | `{ nama }` | `BuatPerusahaanBody` = `{ nama, jenis_usaha, alamat, telepon, timezone? }` — `.strict()`; `{nama}` saja → **400** `"jenis_usaha: wajib diisi; alamat: wajib diisi; telepon: wajib diisi"` |
| `PATCH /api/company` | — | menerima `jenis_usaha` (kode atau `null`); **tetap** menolak `timezone` (400) |
| `DELETE /api/onboarding/akun` | `{ password }` | `{ password, email }` — **email akun diketik ulang** (trim, tak peka huruf besar); salah/kosong → **400** dan akun tidak dihapus. Tampilkan kotak "ketik email Anda" dan nyalakan tombolnya hanya bila sama. |

Pilihan & aturannya satu rumah: `packages/shared/src/profil-usaha.ts`
(`JENIS_USAHA`, `ZONA_WAKTU` + `offsetJam`, `PROFIL_USAHA`,
`validasiProfilUsaha`). Alamat & telepon ikut ditulis ke cabang "Pusat".

**Yang berubah di balasan:**

| tempat | medan | isi |
| --- | --- | --- |
| `CompanyRow` (`GET /company`) | `jenisUsaha` | kode `JENIS_USAHA`; `null` untuk perusahaan lama |
| `POST /api/karyawan` | **200** `KaryawanDiundangResult` | `{ diundang: true, id, email, role }` bila email itu **sudah punya akun** — dibuat undangan pending (bukan 409 lagi), `password` diabaikan, tanpa surel. Akun baru tetap **201** `KaryawanBaruResult`. Klien wajib membedakan keduanya. |

**Zona waktu — yang harus dicerminkan klien.** Pemilik memilih WIB
(`Asia/Jakarta`), WITA (`Asia/Makassar`), atau WIT (`Asia/Jayapura`) **sekali**,
saat perusahaan dibuat; sesudahnya tak bisa diubah. Server sudah lama
menghitung "hari ini" di `company.timezone`; kini nilainya bisa selain WIB, jadi
klien **wajib** menghitung tanggal query (`tanggal=`) dan menampilkan jam di
zona `company.timezone` dari sesi, bukan WIB yang dipaku dan bukan zona
perangkat. Web: `aturZonaPerusahaan` (`lib/format.ts`). Ponsel: `aturZonaPerusahaan`
+ `kOffsetZona` (`core/format.dart`) — Indonesia tanpa jam musim panas, jadi
offset tetap aman.

**Urutan rilis.** Server dulu. APK lama tetap bisa login dan bekerja di
perusahaan yang sudah ada, tapi tombol "Buat & Jadi Owner"-nya akan menerima
400 (kalimatnya terbaca di layar) sampai APK baru terpasang.

---

## 🟢 Add-on per menu — "Extra mie" berbayar, "Tanpa sayur" gratis, grup wajib "Level pedas"

🟢 **BARU** — additif untuk klien lama, dengan **satu syarat rilis** (lihat
"Urutan rilis" di bawah).

**Sudah di-merge ke production.** Tayang lewat merge PR mohteja/Kakarut#238 (CI cabang #501 hijau: unit, verify-api, E2E); ponsel menyusul lewat mohteja/kakarut-mobile#21 SESUDAH server tayang.

**Apa.** Admin mengatur grup add-on per menu di form menu. Kasir memilihnya
saat menu masuk keranjang; pilihannya tercetak di tiket dapur, papan pesanan,
bon, dan struk. Add-on bisa gratis atau berharga, bisa ditautkan ke bahan
(+/− takaran per pilih, jadi stok & HPP ikut), dan boleh dipilih berjumlah
("Extra mie ×2"). Grup bisa WAJIB (`min_pilih ≥ 1`) dengan batas `maks_pilih`.

**Yang bertambah di balasan:**

| tempat | medan | isi |
| --- | --- | --- |
| `MenuDto` | `addon_groups[]` | `{id, nama, min_pilih, maks_pilih, addons[]}`; `[]` = menu tanpa add-on |
| `MenuAddonDto` | `id, nama, harga, maks_jumlah, ingredient_id, ingredient_nama, satuan, qty_bahan, is_active, hpp_delta` | `hpp_delta` **null** untuk kasir (sama seperti `hpp`) |
| `OpenBillItemDto` | `addons[]` | `AddonBarisDto {addon_id, grup_nama, nama, harga, jumlah}` — snapshot saat dipesan |
| `PesananItemRow` | `addons[]` | `AddonBarisDto` — untuk papan dapur |
| `SaleItemRow` | `addons[]` | `SaleItemAddonRow {addonId, grupNama, nama, harga, jumlah}` (camelCase, mengikuti barisnya) |

**Yang bertambah di permintaan** (semuanya OPSIONAL):

- `POST /api/penjualan`, `POST /api/penjualan/cek-stok`, perintah `penjualan`
  di `POST /api/sync`, `POST`/`PUT /api/open-bill`: `items[].addons:
  [{id, jumlah}]` — pilihan untuk SETIAP porsi baris itu.
- `POST`/`PUT /api/menu`: `addon_groups[]` (form menu; `PUT` tanpa kunci ini
  = add-on lama tetap).

**Aturan yang harus dicerminkan klien** (`packages/shared/src/addon.ts`):

- **Harga add-on DILEBUR ke `harga_satuan`** oleh server — `line_total` tetap
  `harga_satuan × qty`. Jangan menjumlah `addons[].harga` lagi saat menghitung
  total; tampilkan saja.
- Dua baris menu yang sama hanya boleh digabung bila add-on-nya sama persis
  (`tandaAddon`: `id x jumlah`, terurut).
- Validasi pilihan (`validasiPilihanAddon`): id ganda/asing, jumlah 1–20 dan
  ≤ `maks_jumlah`, add-on nonaktif (`is_active: false` — jangan ditawarkan),
  jumlah add-on BERBEDA per grup di dalam `[min_pilih, maks_pilih]`.
- Pilihan tak sah → **400 `sebab: "addon_tidak_valid"`**; `error` menyebut
  add-on/grupnya. Transaksinya TIDAK tercatat.
- **Sinkron offline lenien**: add-on yang sejak itu dinonaktifkan/dihapus atau
  grup wajib yang belum terpenuhi DITERIMA (penjualannya sudah terjadi). Id
  asing dan jumlah tak sah tetap 400.
- **Baris open bill yang sudah tersimpan: add-on-nya TERKUNCI.** Kirim
  `addons` yang sama (atau jangan kirim kuncinya sama sekali); pilihan lain =
  baris baru. `pisah_dari` mewarisi add-on baris asalnya. Pasangan cadangan
  tanpa `id` kini memakai menu + tanda add-on bila `addons` dikirim.
- Membayar bill: baris ber-`open_bill_item_id` memakai snapshot bill; `addons`
  yang dikirim dan berbeda → 400.

**Urutan rilis.** Badan permintaan `.strict()`, jadi aplikasi yang mengirim
`addons` ke server LAMA akan ditolak — **server dulu, baru ponsel**. Ponsel
lama tetap jalan di server baru (tak mengirim `addons`, membayar bill lewat
snapshot, `PUT` tak mengubah add-on). Tapi ponsel lama bisa menjual menu
ber-grup WAJIB tanpa pilihan — server akan menolaknya (400). **Jangan membuat
grup wajib sebelum ponsel baru terpasang di semua perangkat.**

---

## 🟢 `GET /api/penerimaan/anomali` akhirnya mengirim `qty_teks` + `qty_setara` — layar kiriman menggantung berhenti menebak satuan

🟢 **BARU** — additif, tak ada yang berubah bentuk. Dan ini pekerjaan yang
memang PANTAS dibawa ke ponsel, sebab layarnya hari ini menebak sendiri.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Yang bertambah** (`GET /api/penerimaan/anomali`, tiap `rows[]`):

| medan | isi |
| --- | --- |
| `qty_teks` | jumlah + satuan yang sudah ditulis server, mis. `"900 gr"` |
| `qty_setara` | setara kemasan, mis. `"≈ 0,9 kg"`; `null` bila tak berkemasan |

**Kenapa.** `qty_teks` ada di repo ini justru supaya web & ponsel MUSTAHIL
berbeda satuan — aturannya tertulis di tiga tempat. Rute ini satu-satunya
pengirim baris ber-`qty` yang tak pernah mengirimnya, jadi kedua klien merakit
`formatAngka(qty) + satuan` sendiri: `PenerimaanPage.tsx:795` dan
`anomali_page.dart:216`. Bukan kelalaian — tak ada pilihan lain.

Menebak satuan sendiri **sudah pernah melahirkan "900 kg" untuk barang yang
sebenarnya 900 gr**, tercatat di komentar `qtyTeks()` sebagai kejadian, bukan
kekhawatiran. Kasus itu kini diuji harfiah (`kiriman-menggantung-utuh.test.ts`).

**Yang perlu dikerjakan tim mobile** (tidak wajib, tidak memutus): ganti
`'${r.bahan} · ${formatQty(r.qty)} ${r.satuan}'` di `anomali_page.dart:216`
dengan `r.qtyTeks`, dengan pagar `?? …` untuk balasan server versi lama —
bentuk yang sama dengan yang sudah dipakai layar Penerimaan. `qty_setara`
boleh ditampilkan di sebelahnya seperti di layar Stok Masuk.

**Fikstur kunci ponsel +2 baris**, dan **nol nama kunci baru**: `qty_teks` dan
`qty_setara` sudah ada dari `StokMasukRow`, `PenerimaanRow`, dan
`TransferStokItemRow`.

## 🟡 `GET /api/perlengkapan` berhenti mengirim `harga_beli` ke peran non-manajemen

🟡 **PERLU DICEK** — dan hampir pasti tidak perlu apa-apa: disapu, tak ada layar
ponsel yang merender `harga_beli` dari rute INI.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Yang berubah** (`GET /api/perlengkapan`, peran SELAIN owner/admin):

| medan | sebelum | sesudah |
| --- | --- | --- |
| `harga_beli` | angka penuh (terukur: 100) | **`null`** |

Tipe kontraknya ikut dilonggarkan: `PerlengkapanRowDto.harga_beli: number | null`.
Bentuknya tidak berubah — kuncinya tetap ada, isinya yang `null`, persis
seperti `harga_beli` bahan sejak 2026-08-26.

**Kenapa.** Rute ini SATU-SATUNYA pintu perlengkapan tanpa `requireRole` — ia
melayani tab Stok → Perlengkapan yang dipakai semua peran untuk pakai/opname,
jadi pintunya memang harus terbuka. Yang ditutup angkanya. Modul ini sudah
punya penyaringnya (`tanpaBiayaKartuPerlengkapan`, terpasang di
`/perlengkapan/:id/kartu`); yang terlewat rute daftarnya sendiri, tetangga
sebelahnya.

**Layar manajemen tak kehilangan apa pun.** `/api/perlengkapan/master` dan
`/api/perlengkapan/beli` sudah `requireRole("owner","admin")`, dan keduanya
yang dibaca halaman Beli Perlengkapan & Master Perlengkapan di kedua klien.

**Untuk tim mobile.** `PerlengkapanRow.hargaBeli` diurai
(`perlengkapan_models.dart:120`) tapi tak dirender satu layar pun — `?? 0`
sudah ada di parsernya, jadi tak ada yang patah. `PerlengkapanMaster.hargaBeli`
(dari `/master`) dan `BeliPerlengkapanRow.hargaBeli` (dari `/beli`) tak
tersentuh.

**Nol kunci kontrak baru**; fikstur kunci ponsel tak berubah satu baris pun.

## 🟡 `GET /api/company` berhenti mengirim angka perencanaan usaha ke peran non-manajemen

🟡 **PERLU DICEK** — dan hampir pasti tidak perlu apa-apa di ponsel; disebut
karena isinya memang berubah untuk sebagian peran.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Yang berubah** (`GET /api/company`, peran SELAIN owner/admin):

| medan | sebelum | sesudah |
| --- | --- | --- |
| `targetPenjualan` | angka penuh | **`null`** |
| `foodCostMaks` | angka penuh | **`null`** |
| `metodeHpp` | `"average"`/`"fifo"` | **`null`** |
| `planExpiresAt` | stempel/`null` | **`null`** |

**Bentuknya TIDAK berubah.** Keempatnya tetap ada sebagai kunci, isinya yang
`null` — persis seperti `hpp`/`harga_beli` sejak 2026-08-26. Tipe kontraknya
ikut dilonggarkan: `foodCostMaks: number | null`, `metodeHpp: MetodeHpp | null`.

**Kenapa.** Aturan "angka biaya hanya untuk manajemen" sudah punya rumah
(`bolehLihatBiaya`) dan penjaga sejak Agustus — tapi POPULASINYA digambar
sekali mengelilingi harga pokok, dan rute ini tak pernah masuk. Terukur dengan
token kasir sungguhan: ia memulangkan **kedua puluh dua kuncinya utuh** ke tiap
peran, termasuk target omzet bulanan, di layar yang paling sering terbuka di
tablet bersama.

**Pintunya SENGAJA tetap terbuka.** Kasir memanggil rute ini untuk kepala &
kaki struk, dan `kasir_models.dart` mengurai delapan medan cetak dari sana —
`nama`, `alamat`, `telepon`, `logoUrl`, `receiptFooter`, `receiptShowAlamat`,
`pb1Rate`, `pb1Enabled`. **Kedelapannya tak tersentuh**, dan verify-api §312
memakunya dengan lengan PASANGAN: kalau penyaring ini kelak melebar ke sana,
struk di lapangan kehilangan nama dan tarif PB1 tanpa satu galat pun muncul.
`plan`/`mode`/`isActive` juga utuh — ketiganya menggerbangi fitur di semua
peran.

**Untuk tim mobile — tidak ada yang perlu dikerjakan.** Disapu: ponsel tak
membaca satu pun dari keempat medan itu dari rute ini. `metode_hpp` yang
dipakai layar Kartu FIFO datang dari `/stok/fifo/:id`, dan `food_cost_maks` di
layar pengadaan dari rute pengadaan — keduanya snake_case, rute lain.

**Nol kunci kontrak baru**; fikstur kunci ponsel tak berubah satu baris pun.

## 🟡 `GET /api/penerimaan/riwayat` mengirim `waktu` ISO-8601 — sebelumnya keluaran `Date.toString()` yang Dart tak bisa urai

🟡 **PERLU DICEK** — dan layar Riwayat Penerimaan di ponsel **membaik tanpa
perubahan kode**, tapi baca alasannya sebelum menganggapnya kosmetik.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Yang berubah** (`GET /api/penerimaan/riwayat`, `rows[].waktu`):

| | nilai |
| --- | --- |
| sebelum | `"Thu Sep 10 2026 14:37:32 GMT+0000 (Coordinated Universal Time)"` |
| sesudah | `"2026-09-10T14:37:32.997Z"` |

**Kenapa ini bukan sekadar format.** Rutenya menulis `String(i.waktu)` atas
kolom `timestamp` — dan `String(new Date())` memulangkan keluaran
`Date.prototype.toString`, bukan ISO. Kontraknya bilang `string`, kawatnya
memang string, kuncinya benar: tak satu penjaga pun bisa melihatnya.

Biayanya asimetris, dan itu yang membuatnya bertahan lama. `new Date(teks)` di
peramban MENGURAINYA — itu format buatan V8 sendiri — jadi layar web tampak
benar. `DateTime.tryParse` di Dart memulangkan **null**, dan `formatWaktu`
memulangkan masukannya apa adanya bila gagal urai, jadi kartu riwayat di
ponsel memajang kalimat lengkap itu sebagai "jam". Cacat yang TIDAK TERLIHAT
di permukaan yang dipakai penulisnya.

**Cacat kedua di baris yang sama, dan ini soal ISI.** Teks itu juga
DIBANDINGKAN untuk memilih "waktu keputusan TERAKHIR" (`String(i.waktu) > t`)
— perbandingan leksikografis atas keluaran `toString`, jadi urutannya
ditentukan **nama hari**: `"Fri Sep 11 2026"` < `"Thu Sep 10 2026"`. Faktur
yang diterima bertahap dan tahap terakhirnya jatuh hari Jumat memajang stempel
hari Kamis. Kini dibandingkan sebagai `Date` dan diubah ke ISO sekali di ujung.

**Untuk tim mobile — tidak wajib.** `formatWaktu(row.waktu)` mulai bekerja
dengan sendirinya. Yang perlu ditinjau: kode yang MEMBANDINGKAN atau
MENGURUTKAN `waktu` riwayat penerimaan sebagai teks — dulu perbandingan itu
selalu salah, sekarang benar, jadi urutan yang tampil bisa berubah.

**Nol kunci kontrak baru.** `RiwayatPenerimaanFaktur` tak berubah bentuk; yang
berubah nilainya. Dijaga dari kawat oleh verify-api **§310** (nol stempel
non-ISO di seluruh 72 rute) dan oleh penjaga statis `stempel-iso.test.ts`.

## 🟡 Amplop `/api/transfer-stok` akhirnya bernama — dan `rows_terpotong` yang selama ini dibuang ponsel jadi terlihat

🟡 **PERLU DICEK** — **nol perubahan di kawat**, tapi asumsi lama pada layar
Transfer Stok memang keliru, jadi ini bukan sekadar penamaan.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Yang bertambah di Lampiran A** (bentuk kawatnya SAMA PERSIS seperti sebelumnya):

| tipe | rute | isi |
| --- | --- | --- |
| **`TransferStokDaftar`** | `GET /api/transfer-stok` | `rows: TransferStokFaktur[]`, `rows_terpotong: boolean` |
| **`TransferStokSaldo`** | `GET /api/transfer-stok/saldo` | `branch_id: string`, `rows: TransferStokSaldoRow[]` |
| **`StokAwalTersimpan`** / **`StokAwalItem`** | `GET /api/stok/awal` | `tanggal`, `items[]` (`ingredient_id`, `qty`, `tanggal`) |

**Kenapa ini 🟡 dan bukan ⚪️.** `rows_terpotong` dikirim server sejak putaran
23 dan dipaku §274 verify-api — tapi ia tak pernah punya nama, jadi kedua
kliennya mengetik ulang `{ rows }` sendiri di situs pengambilannya dan
benderanya lenyap di kedua ujung. Di ponsel ia dibuang di
`transfer_repository.dart:51`; di web ia bahkan tak ada bagi typecheck.

Akibatnya sama di kedua aplikasi: daftar transfer **berlangit-langit**, bukan
berhalaman (bawaan `per_page=50`, maksimum 200). Faktur ke-51 tidak ada di
layar dan tidak ada satu kalimat pun yang mengatakannya. Ponsel bahkan meminta
`per_page=50` secara eksplisit padahal servernya sanggup 200.

**Yang perlu dikerjakan tim mobile** (tidak wajib, tidak memutus): urai
`rows_terpotong` di `transfer_repository`, lalu tampilkan spanduk "menampilkan
N transfer terbaru" seperti yang sudah dilakukan `sampah_page.dart`. Halaman
Transfer Stok web sudah merendernya pada rilis ini.

**`GET /api/stok/awal`** ikut bernama pada putaran yang sama — bentuknya sampai
kemarin hanya hidup sebagai `interface` lokal di halaman web. `tanggal` pada
amplop adalah tanggal saldo pembuka TERKINI (terbesar di antara `items`), atau
hari ini bila belum ada satu pun — dan "hari ini" itu dihitung server di zona
perusahaan, bukan zona peramban.

**Fikstur kunci ponsel:** tak ada kunci baru (`rows`, `rows_terpotong`,
`branch_id`, `tanggal`, `items`, `ingredient_id`, `qty` semuanya sudah ada dari
kontrak lain).

## 🟡 `GET /api/admin/tenants/:id` berhenti mengirim BARIS TABEL apa adanya — `company` & `cabang` kini bentuk yang sama dengan rute yang menyajikannya

🟡 **PERLU DICEK** — dan hampir pasti tidak, sebab **tak ada satu klien pun
yang memanggil rute ini**: web hanya memakai `PATCH`-nya, ponsel tak
menyentuhnya sama sekali. Disebut sebagai 🟡 karena bentuknya memang berubah,
bukan karena ada yang perlu dikerjakan.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Yang berubah** (`GET /api/admin/tenants/:id`, super-admin saja):

| medan | sebelum | sesudah |
| --- | --- | --- |
| `company` | 21 kunci camelCase — baris tabel `companies` apa adanya | **`CompanyRow`** (22, sama persis dengan `GET /api/company`) |
| `cabang[]` | 16 kunci camelCase — baris tabel `branches` apa adanya | **`CabangDto`** (14 snake_case, sama persis dengan `GET /api/cabang`) |
| `anggota[]` | — | kini bernama `TenantAnggota` (tak berubah isinya) |

**Kenapa.** Keduanya lahir dari `db.select()` **telanjang**: bentuknya
mengikuti SKEMA, jadi kolom yang ditambahkan besok ikut terkirim tanpa ada yang
memutuskannya. Satu tabel karena itu punya DUA bentuk di kawat — satu yang
dipilih penulisnya (`GET /company`, `GET /cabang`) dan satu yang mengikuti
tabel. Kini keduanya lewat perakit yang sama.

**Dan `GET /api/admin/tenants` (daftar) mendapat nama tanpa berubah bentuk:**
`TenantRow`, 9 kunci. Salah satunya — `plan_expires_at` — dikirim sejak lama
sementara tipe lokal web menyatakan **delapan** medan. Kelas yang sama dengan
`dev_verify_url` dan `qty_teks`. `created_at` & `plan_expires_at` kini
diterjemahkan perakitnya ke ISO-8601, bukan diserahkan ke serialisasi.

**Untuk ponsel — tidak wajib.** Fikstur kunci **+16**; tiga nama tercatat
beralasan (ponsel tak punya layar super-admin, dan rutenya 403 untuk peran mana
pun selain super-admin). Nol baris `lib/` berubah.

## ⚪️ Buku dana faktur akhirnya bernama: `BukuDanaFaktur` + `DanaEntri` + `TipeDana` — tak ada perubahan di kawat

> Tidak ada bentuk balasan yang berubah. Yang berubah: amplop
> `GET /api/{produksi|pembelian}/dana/:fakturId` dan barisnya akhirnya
> **dideklarasikan** di `types.ts`, berikut kosakata `tipe`-nya.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Vena paling tipis dari deretannya, dan itu ditulis apa adanya:** barisnya
cocok satu-satu dengan kawat sejak awal — tak ada medan yang dikirim tanpa
disebut, tak ada layar yang menghitung ulang. Yang belum ada cuma namanya.

**Bentuknya:**

```
{ rows: DanaEntri[], total }
DanaEntri = { id, tipe, nominal, catatan, oleh, waktu }
TipeDana  = "cair" | "tambahan" | "kembali"
```

`total` dihitung SERVER dengan **`kembali` dikurangkan**, bukan dijumlahkan —
itu sebabnya ia dikirim alih-alih dibiarkan klien menjumlahkan `rows` sendiri.
Penjumlahan yang lupa membalik tandanya memulangkan "dana efektif" yang terlalu
besar di layar faktur, dan tak ada yang menyadarinya sampai kas tak cocok.

`waktu` kini **diterjemahkan** perakitnya (kolom `timestamp` → ISO-8601) — sama
seperti `archived_at`, `planExpiresAt`, dan `waktu` penerimaan.

**Untuk ponsel — tidak wajib.** Fikstur kunci **+8**, fikstur status **+3**
(`union:TipeDana`). Nol baris `lib/` berubah.

**Satu catatan yang WAJIB dibaca sebelum dianggap utang lunas:** entri hantu
`nominal` dicabut dari `hantuDiketahui`, tapi **bukan karena balasan REFUND
mendapat DTO** — ia masih tanpa tipe. Yang terjadi: `nominal` kini ada di
kontrak lewat `DanaEntri`, bentuk yang sama sekali lain. Berkas itu berkunci
NAMA, jadi ratchet-nya menuntut pencabutan. Utang refund tetap di antrean.

## ⚪️ Baris penerimaan akhirnya bernama: `PenerimaanRow` (25 kunci) — tak ada perubahan di kawat

> Tidak ada bentuk balasan yang berubah. Yang berubah: baris yang
> `GET /api/penerimaan` pulangkan akhirnya **dideklarasikan** di `types.ts`,
> jadi ikut Lampiran A dan fikstur kunci ponsel — termasuk **empat medan yang
> dikirim tanpa pernah disebut tipe mana pun**.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Yang layak dibaca meski ⚪️: `qty_teks`.** Handler-nya menyebar hasil `select`
(`{ ...r, qty_teks, qty_setara, qty_dipesan_teks }`), dan halaman web mengetik
ulang **21 dari 25** medan. Keempat yang tak disebutnya: `satuan_beli`,
`qty_teks`, `qty_setara`, `qty_dipesan_teks`.

Akibatnya bukan kosmetik. Karena tipe lokal itu menyembunyikan `qty_teks`,
layar Penerimaan **merakit ulang** `formatAngka(qty) + satuan` di dua panel —
persis yang medan itu ada untuk mencegah. Komentar `qtyTeks()` menuliskan
kejadiannya, bukan kekhawatiran: menebak satuan sendiri sudah melahirkan
**"900 kg" untuk barang yang sebenarnya 900 gr**, dan "batch" untuk barang
bersatuan gram.

**Bentuknya, apa adanya:**

```
id  ingredient_id  bahan  isi  satuan  satuan_beli  qty  total_harga
is_batch  catatan  waktu  prod_date  faktur_id  no_faktur  nomor
status  jalur  cabang  supplier  tempat  qty_dipesan  alasan_tolak
qty_teks  qty_setara  qty_dipesan_teks
```

`waktu` kini **diterjemahkan** perakitnya, bukan diserahkan ke serialisasi:
kolomnya `timestamp` (Drizzle → `Date`), yang sampai ke kawat ISO-8601. Sama
seperti `archived_at` (`KaryawanRow`) dan `planExpiresAt` (`CompanyRow`).

**Untuk ponsel — tidak wajib.** Fikstur kunci bertambah **25**; tak satu pun
nama baru yang perlu keputusan (semuanya sudah disentuh `lib/` lewat DTO lain).
Nol baris `lib/` berubah.

## ⚪️ Balasan `/register` & `/resend-verification` akhirnya bernama: `DaftarResult` (6 kunci, termasuk `dev_verify_url`) — tak ada perubahan di kawat

> Tidak ada bentuk balasan yang berubah. Yang berubah: amplop netral kedua
> pintu daftar akhirnya **dideklarasikan** di `types.ts`, jadi ikut Lampiran A
> dan fikstur kunci ponsel — termasuk satu medan yang selama ini **dikirim
> tanpa pernah disebut tipe mana pun**.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Yang layak dicek meski ⚪️: `dev_verify_url`.** Ia dikirim berdampingan
dengan `dev_verify_kode` yang memang disebut, tapi tak ada tipe yang
menyatakannya — web mendeklarasikan lima medan, kawat mengirim enam, dan
ponsel mencatatnya di `hantuDiketahui` justru karena ia tak punya rumah. Kini
keduanya di kontrak, dan **dicabut dari daftar hantu** (36 → 33 bersama
entri lain).

Bentuknya, apa adanya — **sama persis di kedua pintu**, dan itu syarat bukan
kebetulan (respons yang berbeda antar pintu membuka kembali enumerasi akun):

```
ok  sebab  message  retry_after_detik
dev_verify_kode?  dev_verify_url?     ← hanya di dev (email belum diatur)
```

Satu pengecualian yang tak berubah: `/register` untuk akun yang **sudah
terverifikasi dengan password yang cocok** memulangkan SESI (`SesiLogin`) plus
`sudah_aktif: true`, bukan bentuk ini. Pembeda yang dipakai kedua klien tetap
`"token" in hasil`.

**Untuk ponsel — tidak wajib.** Fikstur kunci bertambah **6**; ponsel sudah
mengurai lima dari enam medannya. Yang keenam (`ok`) tercatat beralasan: ia
selalu `true` di kedua pintu — bentuknya netral justru supaya tak ada yang bisa
dibedakan darinya — jadi membacanya tak menambah satu keputusan pun di layar.
Yang dipakai untuk bercabang tetap `sebab`. Nol baris `lib/` berubah.

## ⚪️ Amplop panel sistem akhirnya bernama: `SistemStatusDto` (6 kunci) + `MigrasiStatusDto` / `MigrasiEntriDto` — tak ada perubahan di kawat

> Tidak ada bentuk balasan yang berubah. Yang berubah: amplop
> `GET /api/admin/sistem` akhirnya **dideklarasikan** di `types.ts`, jadi ikut
> Lampiran A dan fikstur kunci ponsel. Rutenya **super-admin saja** — ponsel
> tak punya layar itu, jadi entri ini murni catatan kontrak.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Kenapa entri ini layak dibaca meski ⚪️.** Daun-daun amplop itu sudah lama di
kontrak (`TemuanSetelanDto`, `PercobaanEmailDto`); amplop yang membungkusnya
tidak. Bentuk migrasinya bahkan hidup di `db/migrate.ts` — lapisan basis data,
bukan kontrak — sementara halaman web mengetik ulang entrinya.

Terukur 2026-09-10 dengan menyuntikkan kunci ke-7 ke amplopnya:

| gerbang | hasil dengan kunci ke-7 |
| --- | --- |
| `npm run typecheck` | **hijau** |
| `npm test` (3.106 uji) | **hijau** |
| `verify-api` (3.647 lengan) | **hijau** |

Nol penjaga berubah warna — dan kali ini pada rute yang **memang diketuk** tiap
jalan verify-api. **"Diketuk" bukan "dijaga".**

**Bentuknya, apa adanya:**

```
database_ok  storage_mode  node_version
migrations { total, terpasang, menunggu, terakhir_diterapkan, daftar[] }
pemeriksaan[]      → TemuanSetelanDto
email_percobaan[]  → PercobaanEmailDto
```

**Untuk ponsel — tidak wajib, dan kemungkinan besar tak akan pernah.** Fikstur
kunci bertambah **14**; kesepuluh nama yang belum punya pembaca tercatat
beralasan di `kunci-belum-dibaca.txt`. Ponsel tak punya layar super-admin sama
sekali, dan panel ini dibuka saat deploy sedang berjalan — dari komputer. Nol
baris `lib/` berubah.

## 🟡 `POST` & `PATCH /api/satuan` kini ikut mengirim `dipakai` — tipe yang sudah menjanjikannya akhirnya benar

🟡 **PERLU DICEK** — bentuknya **BERTAMBAH** satu kunci pada dua pintu; tak ada
yang hilang, berubah tipe, atau berganti nama. Aplikasi yang mengabaikan medan
baru berjalan persis seperti sekarang.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Yang berubah.** `POST /api/satuan` (201) dan `PATCH /api/satuan/:id`
memulangkan `dipakai` — jumlah bahan yang memakai satuan itu — sama seperti
`GET /api/satuan` selama ini. Ketiganya kini `SatuanDto` yang sama:

```
{ id, nama, sort_order, dipakai }
```

**Kenapa ini perbaikan, bukan penambahan fitur.** `SatuanDto` sudah
mendeklarasikan `dipakai: number` sejak lama, dan web sudah mengetik balasan
`POST` sebagai `SatuanDto`. Servernya memulangkan tiga kunci. Terukur dari
kawat 2026-09-10: `POST /satuan` → `["id","nama","sort_order"]`,
`has("dipakai")` = **false**. **Tipenya berbohong**, dan yang menahannya dari
jadi bug hanya kebetulan bahwa satu-satunya pembacanya `.nama`. Klien yang
menyisipkan hasil `POST` ke dalam daftar hasil `GET` menaruh baris cacat di
sana — `dipakai` `undefined`, sementara TypeScript bilang `number`.

Diperbaiki dari sisi **server**, bukan dengan memperlemah tipenya: bentuk yang
dikirim disamakan, bukan janjinya yang dikecilkan.

**`dipakai` pada `PATCH` bukan hiasan.** Ia dihitung dengan mencocokkan NAMA
satuan terhadap kolom `satuan` dan `satuan_beli` di tabel bahan — dan `PATCH`
boleh mengganti nama. Jadi angkanya memang bisa berubah oleh permintaan itu
sendiri. Untuk satuan yang baru dibuat nilainya `0` (bukan `null`, bukan
hilang), kecuali namanya kebetulan sudah dipakai bahan sebagai teks bebas.

**Untuk ponsel — tidak wajib.** Ponsel tak memanggil `/satuan` sama sekali, dan
`dipakai` memang sudah tercatat di `kunci-belum-dibaca.txt`. Nol perubahan
fikstur, nol baris `lib/`.

**Sambil lalu, tanpa perubahan kawat:** bentuk `{id, nama, sort_order}` yang
dipulangkan `/kategori`, `/kategori-bahan`, dan jalur tulis `/satuan` kini
punya **satu perakit** (`barisMaster`). Sebelumnya diketik ulang dengan tangan
di **sembilan** situs di tiga modul. Terukur: satu kunci ke-4 yang disuntikkan
ke `GET /kategori` lolos typecheck, 3.097 uji, DAN 3.633 lengan verify-api
tanpa satu penjaga pun berubah warna. Kini kunci yang sama memerahkan
**sembilan** lengan.

## ⚪️ Baris karyawan akhirnya bernama: `KaryawanRow` (9 kunci) + `KaryawanBaruResult` — tak ada perubahan di kawat

> Tidak ada bentuk balasan yang berubah. Yang berubah: baris yang
> `GET /api/karyawan` pulangkan — **rute inti modulnya** — akhirnya
> **dideklarasikan** di `types.ts`, jadi ikut Lampiran A dan fikstur kunci
> ponsel. Balasan 201 `POST /api/karyawan` ikut bernama.

**Sudah di-merge ke production.** Tayang lewat merge `21467eb` (CI #496, termasuk build image + redeploy Dokploy); fikstur kontrak ponsel lewat merge `9b49b31` di repo ponsel (CI #66).

**Kenapa entri ini layak dibaca meski ⚪️.** Tetangga rute ini sudah lama di
kontrak — `UndanganKaryawanRow`, `AktivitasRow`, `KaryawanTempatDto`, **17
kunci** di fikstur ponsel. Barisnya sendiri **nol**. Terukur 2026-09-10 dengan
menyuntikkan satu kunci ke-10 ke `select`-nya lalu menjalankan ketiga gerbang:

| gerbang | hasil dengan kunci ke-10 |
| --- | --- |
| `npm run typecheck` | **hijau** |
| `npm test` (3.087 uji) | **hijau** |
| `verify-api` (3.620 lengan) | **hijau** |

Nol penjaga berubah warna. Bentuk ini bisa bertambah atau menyusut tanpa satu
pun alat di repo mengatakannya — termasuk ke ponsel, yang merawat cerminnya
dengan tangan (`karyawan_models.dart`, komentarnya sendiri: *"cermin GET
/karyawan"*).

**Bentuknya, apa adanya** (`GET /api/karyawan`, dan `?arsip=true` **sama
persis** — yang berbeda cuma penyaringnya):

```
user_id  nama  email  is_active  role
branch_id  cabang  employee_code  archived_at
```

`POST /api/karyawan` → **201** `{ user_id, email, nama, role, employee_code }`.
Bentuknya sengaja BUKAN `KaryawanRow`: yang baru dibuat belum punya nama cabang
terpetakan, dan `employee_code` justru satu-satunya alasan balasan ini dibaca.

**Satu hal yang benar-benar diperbaiki, dan ponsel sudah benar duluan.**
`archived_at` kolomnya `timestamp`; Drizzle menyimpulkannya `Date | null`,
sementara yang sampai ke kawat ISO-8601 (`"2026-09-10T06:29:33.540Z"`).
Sebelum putaran ini tak ada tipe yang menyatakan itu, jadi tak ada yang bisa
salah — dan tak ada yang bisa benar. Kini perakit tunggal `karyawanRow` yang
menerjemahkannya, dan kontrak menyebut `string | null`. Ponsel sudah membacanya
`String?` sejak awal, jadi **tak ada yang perlu diubah** di sana.

**Untuk ponsel — tidak wajib.** Fikstur kunci bertambah **14**
(`KaryawanRow` 9 + `KaryawanBaruResult` 5), dan `archived_at` **dicabut** dari
`hantuDiketahui` (36 → 35) karena kini ia ada di kontrak. Nol baris `lib/`
berubah.

**Sekalian, satu ejaan yang berhenti bercabang.** Union peran
(`"owner" | "admin" | "cashier" | "tim" | "kitchen" | "bar"`) punya rumah sejak
lama — `UserRole` di `packages/shared/src/constants.ts` — tapi tak pernah punya
gerbang. Terukur **tiga ejaan**; dua di antaranya hidup bertahun-tahun tepat di
sebelah impor `@kakarut/shared` yang sudah ada di berkasnya sendiri. Kini
**satu**, dan dijaga. Nilainya tidak berubah, jadi ponsel tak terpengaruh.

## 🟢 Rute BARU `POST /api/penjualan/cek-stok` — kasir bisa tahu keranjangnya akan ditolak SEBELUM menekan Bayar

> Bentuk lama tidak berubah sama sekali. Yang bertambah: satu rute BACA
> (`POST`, tapi tak menulis apa pun) yang menjawab **kecukupan stok SELURUH
> keranjang** — pertanyaan yang `GET /menu/ketersediaan` tak bisa jawab.

**Sudah di-merge ke production.** Tayang lewat merge `42e048b` (CI #495, termasuk build image + redeploy Dokploy); aplikasi ponsel lewat merge `c751fc3` di repo ponsel (CI #56).

**Kenapa rute baru, padahal ketersediaan sudah ada.** `/menu/ketersediaan`
menjawab PER MENU: "menu ini bisa dibuat berapa porsi lagi". Yang dihadapi
kasir adalah "keranjang INI muat atau tidak", dan keduanya menyimpang persis
saat dua baris memperebutkan satu bahan. Terukur lewat HTTP 2026-09-06:
**38 dari 57 menu** berbagi bahan pembatas dengan menu lain (12 kelompok), dan
keranjang 20 "Premium Basooopa B" (sisa porsi 26) + 20 "Favorit Set 1" (sisa
porsi 40) membuat peringatan `⚠️ Melebihi sisa stok` **diam sepenuhnya**
sebelum `POST /penjualan` menolak: *"Stok tidak cukup: Baso aci jando (sisa 80
butir, butuh 100)"*.

```
POST /api/penjualan/cek-stok        [cashier]
req { branch_id?, is_dine_in, open_bill_id?, items:[{menu_id, qty, is_dine_in?}] }
res { blokir_jual_minus, akan_ditolak, kurang:[{ingredient_id,nama,satuan,saldo,butuh}], pesan|null }
```

Tiga hal yang menentukan cara memakainya:

- **`akan_ditolak` ≠ `kurang.length > 0`.** Ia mencerminkan gerbang server, yang
  sengaja DILEWATI untuk open bill (barangnya sudah dimasak) dan untuk sinkron
  offline. Pakai `akan_ditolak` untuk nada peringatan; `kurang` tetap terisi di
  kedua keadaan dan tetap berguna sebagai nasihat.
- **`pesan` dipakai APA ADANYA.** Ia dirakit perakit yang sama dengan pesan
  penolakan `POST /penjualan` — verify-api §300 membandingkan keduanya byte per
  byte dari kawat. Merakit ulang kalimatnya di klien melahirkan kalimat kedua
  yang akan menyimpang.
- **RAMALAN, bukan janji.** Dijalankan di luar transaksi; stok bisa bergerak
  sebelum Bayar. Server tetap penghakim tunggal, dan **tombol Bayar tidak boleh
  dimatikan** oleh jawaban ini (keputusan pemilik 2026-09-06).

**Kerja di ponsel: SUDAH DIKERJAKAN** pada commit pasangan rilis ini —
`CekStokResult`/`BahanKurangDto` di `kasir_models.dart`, `cekStokProvider`, dan
blok peringatan dua nada di atas tombol Bayar. `CompanyInfo` kini juga mengurai
**`blokir_jual_minus`** dari sesi (medan yang server kirim sejak lama dan nol
klien baca sampai hari ini).

**Batas yang perlu diketahui:** jalur **offline** tak punya pracek sama sekali,
dan gerbang server memang tak berlaku untuk transaksi susulan — makanannya
sudah disajikan, menolaknya hanya akan menghapus penjualan sungguhan dari
pembukuan. Saat offline, peringatan per-baris `⚠️ Melebihi sisa stok` tetap
satu-satunya pertahanan, dan ia hanya sebaik data ketersediaan terakhir yang
sempat terunduh.

---

## ⚪️ `GET /company` akhirnya bernama: `CompanyRow` (22 kunci) — tak ada perubahan di kawat

> Tidak ada bentuk balasan yang berubah. Yang berubah: baris perusahaan yang
> `GET /api/company` pulangkan akhirnya **dideklarasikan** di `types.ts`,
> jadi ikut Lampiran A dan fikstur kunci ponsel. Kuncinya **camelCase** —
> baris tabel apa adanya — dan tetap begitu.

**Sudah di-merge ke production.** Tayang lewat merge `42e048b` (CI #495, termasuk build image + redeploy Dokploy); fikstur kunci ponsel lewat merge `c751fc3` (CI #56).

Terukur lewat HTTP (DB gerbang): **22 kunci**, dan rutenya `[any]` sehingga
**kasir menerimanya utuh** (kuncinya identik dengan owner). Dua hal yang layak
diketahui tim ponsel:

- **`CompanyRow` ≠ `CompanyDto`.** Yang kedua adalah bagian `company` dari SESI
  (9 medan, **snake_case**, dari `/auth/login` & `/auth/me`). Yang ini baris
  tabel dari `/company` (22 medan, **camelCase**). Keduanya hidup berdampingan;
  jangan menukarnya.
- **Pertahanan dua ejaan di `kasir_models.dart` boleh tetap.** Ia membaca
  `json['logoUrl'] ?? json['logo_url']` "agar setelan struk tak diam-diam
  kosong bila server berubah bentuk" — pertahanan yang lahir justru karena
  bentuknya tak pernah bernama. Sekarang bernama, dan penyeragaman ejaan (bila
  kelak dilakukan) jadi perubahan kawat tersendiri yang akan diumumkan.

**Kerja di ponsel: TIDAK ADA.** Lima entri hantu (`logoUrl`, `pb1Enabled`,
`pb1Rate`, `receiptFooter`, `receiptShowAlamat`) berhenti jadi hantu karena
kuncinya kini di fikstur; sebelas kunci yang ponsel tak baca dicatat beralasan.

**Satu catatan yang mungkin berguna:** terukur 2026-09-06, ponsel **tidak punya
gerbang Lite/Pro sama sekali** — `mode`, `plan`, `isActive` nol kali dibaca di
seluruh `lib/`. Web memakainya untuk menyembunyikan fitur multi-lokasi. Bukan
cacat kontrak; dicatat sebagai pembedaan yang belum pernah dibawa ke ponsel.

Penjaga di server: `company-row-utuh.test.ts` (literal `companyRow` == kontrak
dua arah; satu perakit; stempel waktu dipetakan; web memakai tipe kontrak) dan
**verify-api §273 yang kini DUA ARAH** — sampai putaran ini ia memakai
`has($k)` atas 18 nama, jadi empat kunci sempat masuk tanpa terlihat.

---

## 🟡 `/register` & `/resend-verification` kini MENYEBUT sebabnya — tiga belas keadaan berhenti dijawab satu kalimat

🟡 **PERLU DICEK** — bentuknya BERTAMBAH (`sebab`, `message`), tak ada yang
hilang atau berubah tipe. Status tetap **200**, `ok` tetap `true`,
`retry_after_detik` tetap. Aplikasi yang mengabaikan medan baru tetap jalan
persis seperti sekarang — tapi ia akan terus menampilkan layar kode untuk
keadaan yang tak mengirim kode, dan itulah yang perlu dicek.

**Sudah di-merge ke production.** Tayang lewat merge `42e048b` (CI #495, termasuk build image + redeploy Dokploy); aplikasi ponsel lewat merge `c751fc3` di repo ponsel (CI #56).

**Yang berubah.** Kedua pintu memulangkan `sebab` (kode untuk mesin) dan
`message` (kalimat untuk manusia). Tujuh nilai, kosakata `SEBAB_DAFTAR` —
ketiganya yang keadaannya sama dengan `/login` bernilai SAMA:

| `sebab` | artinya | ada kode yang berangkat? |
| --- | --- | --- |
| `kode_dikirim` | akun baru dibuat | ya |
| `kode_dikirim_ulang` | akun sudah ada & belum terverifikasi | ya |
| `jarak_kirim_ulang` | jarak 120 detik belum lewat | **tidak** — kode LAMA masih berlaku |
| `email_tak_dikenal` | tak ada akun (hanya `/resend-verification`) | tidak |
| `akun_terhapus` | akun sudah dihapus | tidak |
| `akun_nonaktif` | dinonaktifkan admin | tidak |
| `akun_terverifikasi` | sudah aktif — jalannya MASUK | tidak |

**Kerja di ponsel — sudah dikerjakan di `kakarut-mobile` putaran yang sama.**
Sampai 2026-09-05 layar daftar mendorong ke layar kode **tanpa syarat**,
termasuk untuk akun yang sudah aktif atau dinonaktifkan — menyuruh orang
menunggu surat yang secara struktural tak akan berangkat. Kini
`kSebabTanpaKode` (empat nilai) menahan layar kode dan kalimat servernya
ditampilkan apa adanya; `akun_terverifikasi` menawarkan **"Masuk dengan email
ini →"**, cermin tombol "Daftar dengan email ini" yang layar masuk sudah punya.
`jarak_kirim_ulang` **tidak** termasuk: kode lamanya masih berlaku, jadi layar
kode memang tempat yang benar.

**KEPUTUSAN SADAR PEMILIK REPO**, kelanjutan keputusan `/login` (2026-09-03),
dan biayanya lebih besar di sini: pintu ini **tak butuh password**, jadi siapa
pun yang tahu sebuah alamat bisa tahu apakah alamat itu punya akun. Penahannya
kini hanya batas laju. `POST /auth/forgot-password` **TIDAK ikut** dan tetap
netral. Yang bercabang wajib memakai `sebab`, bukan mencocokkan `message` —
kalimatnya bisa diperbaiki kapan saja.

Penjaga di server: `sebab-daftar-utuh.test.ts` (kosakata berpasangan satu-satu
dengan kalimatnya; tiga nilai memakai ulang `SEBAB_LOGIN`; **tiap keadaan yang
DICATAT ke log internal juga sampai ke klien**; `/forgot-password` dipastikan
tak ikut) dan verify-api §299 (13 lengan dari kawat).

---

## 🟡 Struk penjualan bernama di Lampiran A — dan BIAYA berhenti terkirim ke kasir lewat `POST /penjualan`

🟡 **PERLU DICEK** — ini perubahan **di kawat**, bukan sekadar penamaan tipe
seperti dua entri di bawah. Dua kunci yang selama ini berisi ANGKA kini
`null` untuk peran non-manajemen.

**Sudah di-merge ke production.** Tayang lewat merge `42e048b` (CI #495, termasuk build image + redeploy Dokploy); fikstur kunci ponsel lewat merge `c751fc3` (CI #56).

**Yang berubah.** `sale.totalHpp` dan `items[].hppSatuan` pada balasan `POST
/api/penjualan` (dan perintah `penjualan` di `POST /api/sync`) kini **ditahan**
untuk peran non-manajemen — `null`, sama seperti yang sudah berlaku di `GET
/api/penjualan/:id` sejak 2026-08-26. Karena `POST /penjualan` **kasir-saja**,
praktisnya keduanya selalu `null` di sana sekarang.

**Kenapa.** Terukur 2026-09-05 pada SATU transaksi yang sama:

| pintu | peran | `totalHpp` | `hppSatuan` |
| --- | --- | --- | --- |
| `POST /penjualan` | kasir | **4000** | **2000** |
| `GET /penjualan/:id` | kasir | `null` | `null` |
| `GET /penjualan/:id` | owner | 4000 | 2000 |

Pintu yang sama, kasir yang sama, jawaban berlawanan — dan yang bocor justru
pintu yang `requireRole("cashier")`, jadi tiap kasir menerima biaya pada tiap
checkout. Sebabnya bentuk balasan POST tak pernah ditulis siapa pun: ia baris
Drizzle mentah (`.returning()`), jadi gerbang biaya yang dipasang di `GET
/:id` tak punya tempat untuk ikut. Kini ketiga pintu memakai satu penulis
(`strukPenjualan`) dan satu gerbang.

**Kerja di ponsel: TIDAK ADA.** Terukur: `SaleRow.fromJson` (19 kunci) dan
`SaleItemRow.fromJson` (8 kunci) tak membaca `totalHpp` maupun `hppSatuan`,
dan struk ESC/POS tak mencetak biaya. Entri ini 🟡 karena kawatnya berubah,
bukan karena ada yang harus dikerjakan. **Yang perlu diketahui bila kelak
dipakai:** `null` di sana berarti **DITAHAN**, bukan "nol biaya" — jangan
menjumlahkannya sebagai 0.

**Yang juga masuk Lampiran A (nol perubahan kawat):** `SaleResult`, `SaleRow`
(30 medan), `SaleItemRow` (16) — bentuk `POST /penjualan`, `GET
/penjualan/:id`, dan perintah `penjualan` di `/sync`, yang selama ini hanya
hidup sebagai DTO lokal halaman web dan kelas Dart di sini. Kuncinya
**camelCase** dan tetap begitu: menyeragamkannya ke snake_case memecah kedua
klien sekaligus, jadi itu vena tersendiri.

**Catatan alat ukur untuk tim ponsel:** sapuan kunci di `kunci_kontrak_server_test`
dan `kunci_hantu_test` sampai 2026-09-05 memakai kelas `[a-z][a-z0-9_]*` —
huruf kecil saja. Balasan ini satu-satunya pulau camelCase di kontrak, jadi
**16 kuncinya tak pernah tersapu ratchet mana pun**. Kelasnya kini
`[a-z][a-zA-Z0-9_]*` (huruf pertama tetap kecil agar literal UI tak ikut);
terukur: disentuh 651 → 687, kunci kontrak tanpa keputusan 35 → 19.

Penjaga di server: `struk-penjualan-dto-utuh.test.ts` (literal `strukPenjualan`
== kontrak dua arah; SATU perakit di seluruh `apps/server/src`; ketiga
pemanggil melewatkan gerbang biaya dan tak satu pun `true` harfiah; kunci yang
diurai ponsel ⊆ kontrak) dan verify-api §298 (12 lengan dari kawat, termasuk
"kasir menerima `null`" DAN "owner tetap menerima angka" — supaya gerbangnya
terbukti gerbang, bukan penghapus).

---

## ⚪️ `BepResult` & `NilaiStokRingkas` kini ada di Lampiran A — dan `basis` BEP layak ditampilkan

> Tidak ada bentuk balasan yang berubah. `GET /api/laporan/bep` dan `GET
> /api/stok/nilai` akhirnya **dideklarasikan di `types.ts`** (Lampiran A +
> fikstur kunci ponsel). Yang kedua sudah "di shared" sejak lama — di
> `nilai-stok.ts`, berkas yang fikstur dan Lampiran tak pernah baca; kelima
> kuncinya karena itu tercatat ponsel sebagai hantu meski dikirim tiap hari.

**Sudah di-merge ke production.** Tayang lewat merge `42e048b` (CI #495, termasuk build image + redeploy Dokploy); aplikasi ponsel lewat merge `c751fc3` di repo ponsel (CI #56).

Terukur lewat HTTP (owner, DB gerbang): `/laporan/bep` **8 kunci** —
`biaya_tetap`, `basis`, `periode {dari, sampai}`, `rata_harga_jual`,
`rata_margin_kontribusi`, `porsi_untuk_bep`, `omzet_untuk_bep`,
`porsi_per_hari_30`. Web mendeklarasikan 7 (`periode` dikirim tanpa
dideklarasikan); ponsel membaca 6.

**Yang perlu dicek di ponsel — dan sudah dikerjakan di `kakarut-mobile`
putaran yang sama:** `basis` (`"penjualan" | "katalog"`, kini `BasisBep`
bernama → ikut fikstur status) menyatakan angka BEP dihitung dari riwayat
penjualan pada rentang, atau — bila rentangnya tanpa penjualan — dari
rata-rata katalog menu. Web menampilkannya ("Basis perhitungan"); ponsel
sampai 2026-09-05 tidak, jadi angka yang sama tampil tanpa menyebut dasarnya.
`periode` adalah gema rentang yang dipakai server (bawaan 30 hari terakhir
dalam zona waktu perusahaan) — berguna bila klien tak mengirim `dari`/`sampai`.

`/stok/nilai` (**5 kunci**, semua peran; agregat dihitung server sebelum
harga per bahan ditahan untuk non-manajemen): ponsel sudah membaca semuanya.

Penjaga di server: `bep-nilai-dto-utuh.test.ts` (literal `/bep` == `BepResult`,
literal `ringkasNilaiStok` == `NilaiStokRingkas`, dua arah; **arah balik kelas
barunya**: tak satu entri hantu ponsel pun bernama medan yang dideklarasikan
berkas shared mana pun) dan verify-api §297 (kunci HTTP == kontrak, dua arah,
owner dan kasir).

---

## ⚪️ Sesi & cabang kini ada di Lampiran A: `SesiLogin`, `SesiDto`, `CompanyDto`, `CabangDto` — tak ada perubahan di kawat

> Tidak ada bentuk balasan yang berubah. Yang berubah: bentuk `POST
> /api/auth/login` (dan tiap pintu lain yang memulangkan sesi baru —
> `/register` saat akun aktif, `/onboarding/*`), `GET /api/auth/me`, dan baris
> `GET /api/cabang` akhirnya **dideklarasikan** di `packages/shared`, jadi
> ikut Lampiran A dan fikstur kunci ponsel. Sampai 2026-09-05 tak satu pun
> medannya ada di kontrak: `SesiLogin` hidup di server saja, web mengetik
> ulang sesinya sendiri, ponsel mengurai `CompanyDto`/`BranchDto` lokal.

**Sudah di-merge ke production.** Tayang lewat merge `42e048b` (CI #495, termasuk build image + redeploy Dokploy); fikstur kunci ponsel lewat merge `c751fc3` (CI #56).

Terukur lewat HTTP terhadap DB gerbang (owner): `/auth/login` **4 kunci
atas** (`token`, `user`, `company`, `branch`), `/auth/me` 3 (tanpa `token`),
`.user` 7 (= `AuthUser`), `.company` **9**, `/cabang` 31 baris × **14 kunci**.
Ponsel sudah membaca semuanya kecuali tiga: `slug`, `blokir_jual_minus`
(company) dan `central_kitchen_id` (cabang).

**Satu hal yang layak dicek di ponsel, bukan wajib:** `company.blokir_jual_minus`
(boolean) dikirim sejak lama "supaya kasir bisa MEMPERINGATKAN sebelum tombol
Bayar" — penegakannya tetap di server (`POST /penjualan` menolak bila stok
minus dan setelan ini hidup). Terukur 2026-09-05: **tak satu klien pun** (web
maupun ponsel) membaca medan ini; peringatan yang dijanjikan belum pernah
dibuat di mana pun. Ponsel mencatatnya sebagai "belum dibaca, beralasan";
kalau kelak peringatan itu dibuat, bacalah dari sini — bukan dari tebakan.

Yang juga dipaku putaran ini di server: bentuk `company` kini punya **satu
penulis** (`companyDto`); sampai 2026-09-05 `GET /auth/me` merakit objek yang
sama sendiri, sembilan medan yang tetap sinkron hanya karena kebetulan.

Penjaga di server: `sesi-cabang-dto-utuh.test.ts` (literal `companyDto` ==
`CompanyDto`, literal `GET /cabang` == `CabangDto`, satu penulis company di
seluruh `apps/server/src`, web memakai tipe kontrak) dan verify-api §296
(kunci `/auth/login`, `/auth/me`, `/cabang` == kontrak, dua arah, seluruh baris).

---

## ⚪️ `StokMasukRow` & `StokMasukPage` kini ada di Lampiran A — tak ada perubahan di kawat

> Tidak ada bentuk balasan yang berubah. Yang berubah: tipe baris `GET
> /api/produksi`, `GET /api/pembelian`, dan `GET /api/{mod}/faktur/:fakturId`
> akhirnya **dideklarasikan** di `packages/shared` (jadi ikut Lampiran A dan
> fikstur kunci ponsel). Sampai 2026-09-05 ia hidup sebagai DTO lokal halaman
> web, dan itu berarti tak satu pun fikstur bisa menagihnya.

**Sudah di-merge ke production.** Tayang lewat merge `42e048b` (CI #495, termasuk build image + redeploy Dokploy); fikstur kunci ponsel lewat merge `c751fc3` (CI #56).

Terukur lewat HTTP terhadap DB gerbang (237 baris, 2 rute): **55 kunci per
baris**, 52 dideklarasikan web. Tiga yang dikirim sejak lama tanpa pernah
dideklarasikan: `harga_tebakan` (bool — `total_harga` masih tebakan),
`pengadaan` (`"produksi" | "beli"`), `qty_setara` (padanan `qty` dalam
satuan beli, ditulis server; saudara `qty_teks`). Ponsel sudah membaca
ketiganya.

**Yang perlu dicek di ponsel — dan sudah dikerjakan di `kakarut-mobile`
putaran yang sama:** `FakturRow.fromJson` dan `KirimanRow.fromJson` membaca
`asal_cabang`, kunci yang **tidak pernah dikirim** `/produksi`, `/pembelian`,
maupun `/penerimaan` (25 kunci, tak satu pun `asal_*`) — bacaan hantu, null
selamanya; label "Transfer dari X" tak pernah tampil. Kini keduanya dicabut,
dan arah baliknya dijaga (`kunci_hantu_test.dart`: tiap kunci yang dibaca
ponsel harus ada di kontrak atau tercatat beralasan).

Penjaga di server: `stok-masuk-row-utuh.test.ts` (kunci `select` + pengayaan
`ambilBarisFaktur` == interface, dua arah) dan verify-api §295 (kunci baris
HTTP == kontrak, dua arah).

---

## 🟢 `GET /perlengkapan/opname/sesi/:sessionId` kini membawa `waktu` + `oleh`

🟢 **BARU** — dua medan DITAMBAH pada balasan yang sudah ada; tak ada yang
berubah bentuk maupun hilang. `fromJson` yang mengabaikan kunci tak dikenal
(`perlengkapan_repository.dart:525`) tetap jalan tanpa disentuh.

**Sudah di-merge ke production.** Tayang lewat merge `fcf6c64` (CI #494); fikstur ponsel lewat merge `d606025` (CI #42).

| medan | tipe | arti |
| --- | --- | --- |
| `waktu` | `string` (ISO) | stempel SESI — `MIN(waktu)` seluruh barisnya |
| `oleh` | `string \| null` | pencatat sesi — `MIN(nama)`; null bila tak ada pengguna |

**Aturannya SAMA PERSIS dengan `GET /perlengkapan/opname/riwayat`** — bukan
kebetulan, melainkan dijaga: verify-api §84 menagih `detail.waktu == daftar.waktu`
dan `detail.oleh == daftar.oleh` untuk sesi yang sama. Kalau layar detail di
ponsel kelak menampilkan jam sesi, baca medan ini — jangan merakitnya dari
`rows[]`, yang tak membawa waktu per baris.

Lahir dari web: lembar detail opname perlengkapan tak menampilkan waktu sama
sekali, sementara lembar bahan baku menampilkannya — dan DTO-nya memang tak
membawanya.


---

## 🔴 `GET /perlengkapan/beli` bukan lagi array telanjang — kini `{ rows, total, page, per_page, ringkas }`

🔴 **WAJIB** — memutus kode yang sudah ada. `perlengkapan_repository.dart`
menulis `as List` pada balasannya; sesudah perubahan ini balasannya `Map`, jadi
layar **Beli Perlengkapan** melempar saat runtime — bukan saat kompilasi.

**Sudah di-merge ke production.** Server tayang lewat merge `fcf6c64` (CI #494, termasuk deploy); aplikasi lewat merge `d606025` di repo ponsel (CI #42). Keduanya didorong dalam selang tiga detik (08:57:25 → 08:57:28), sesuai syarat serentak di atas — tapi jendelanya belum benar-benar tertutup sampai APK di tiap perangkat diperbarui (build store belum ada di CI ponsel; `scripts/build-rilis.sh` manual); sampai itu, layar Beli Perlengkapan pada APK lama menampilkan keadaan galat (`as List` atas `Map` melempar, `FutureProvider` menangkapnya), bukan data yang salah.

**Sudah dikerjakan di repo ponsel pada putaran yang sama** (cabang `claude`):
`getBeli()` memulangkan `BeliPerlengkapanDaftar`, providernya membawa daftar +
faktur terkelompok, dan layarnya menyebut kalau daftarnya dipotong. Entri ini
tetap 🔴 supaya urutan rilisnya tak salah dibaca.

```
GET /api/perlengkapan/beli?page=1&per_page=20
  → 200 { "rows": BeliPerlengkapanRow[], "total": 14, "page": 1,
          "per_page": 20,
          "ringkas": { "butuh_aksi": 4, "tiba": 5, "batal": 5 } }
```

**Bentuk tiap entri `rows[]` TIDAK berubah** — tak ada medan yang hilang, tak
ada yang berganti nama. Yang berubah hanya pembungkusnya.

### BERHALAMAN PER FAKTUR — dan ini jebakannya

`per_page` menghitung **FAKTUR**, `rows` berisi **BARIS**. `per_page=20`
berarti 20 faktur, dan seluruh baris kedua puluh faktur itu ikut — jadi
`rows.length` hampir selalu lebih besar daripada `per_page`. Terukur di basis
uji: **53 baris untuk 14 faktur** (rata-rata 3,79 baris/faktur).

Akibatnya untuk klien: **jangan** menyalin `terpotong => rows.length < total`
dari `PermintaanStokDaftar`. Di sini ia berkata "utuh" untuk daftar yang
dipotong dan "terpotong" untuk daftar yang utuh, tergantung berapa item per
faktur. Yang benar: cacah **faktur unik** (`faktur_id ?? id`) lalu bandingkan
dengan `total`.

Mengiris per baris ditolak dengan sengaja: ia akan mengirim faktur yang
terpotong di tengah — kartu berisi separuh itemnya, tanpa penanda apa pun.

**Kenapa.** Rutenya dulu memotong di **200 BARIS** dengan
`X-Kakarut-Terpotong`. Pada 3,79 baris/faktur, plafon itu ≈53 faktur — dan
karena urutannya menaruh yang butuh aksi di atas, yang lenyap justru **ekor
riwayatnya**. Ia tumbuh seumur usaha buka, dan tak ada galat yang akan muncul.

**`X-Kakarut-Terpotong` tidak lagi dikirim** untuk pintu ini.

### `ringkas` — tiga ember, dijamin menjumlah ke `total`

`{ butuh_aksi, tiba, batal }`, dihitung server atas **seluruh populasi**, bukan
halaman berjalan. Ketiganya saling lepas menurut konstruksi.

### Keadaan faktur kini LIMA, dan ponsel yang menang

Aturannya pindah ke `@kakarut/shared` (`statusFakturBP`). Sampai putaran ini
web dan ponsel memakai aturan yang **berbeda**:

| | aturan | keadaan |
| --- | --- | --- |
| web | "tahap paling tertinggal" | 4 |
| ponsel | buang `batal` dulu; campuran tiba → `sebagian` | **5** |

Faktur berisi `[tiba, menunggu]` karena itu berbunyi **"Menunggu"** di web dan
**"Sebagian"** di ponsel — faktur yang sama, dua layar, dua jawaban. Yang
menang aturan ponsel: `sebagian` membawa informasi yang tak bisa diturunkan
dari keempat keadaan lain. **Tak ada yang berubah di sisi ponsel** — bentuk
lima-keadaannya justru yang diadopsi web.

Terukur sebelum diputuskan: pada basis uji, **14 faktur, 0** di antaranya
menghasilkan jawaban berbeda (tak satu pun faktur bercampur tiba+belum). Jadi
ini perbedaan yang nyata di kode dan **nol kejadiannya hari ini**.


## 🟢 `GET /bahan/:id/riwayat-resep` — garis waktu resep & harga satu bahan

🟢 **BARU** — pintu baru, tak ada yang berubah bentuknya. Aman diabaikan
sampai layar Resep ponsel memang mau menampilkan riwayat.

**Sudah di-merge ke production.** Tayang lewat merge `fcf6c64` (CI #494).

```
GET /api/bahan/<id>/riwayat-resep          [owner/admin]
  → 200 { "rows": JejakBahanRow[], "terpotong": false }
```

`JejakBahanRow` = `{ id, jenis, sebab, detail, harga_lama, harga_baru,
biaya_lama, biaya_baru, oleh, created_at }`. `detail` sudah berupa **kalimat
siap tampil** (mis. `"Tepung: Rp 12.000 → Rp 12.500 (250 gr/batch)"`), jadi
klien tak perlu merangkainya sendiri — itu disengaja: kalimatnya menyebut nama
bahan **pada saat kejadian**, dan merangkainya saat render membuat bahan yang
kelak diubah namanya menulis ulang masa lalunya sendiri.

**Empat `jenis`:**

| `jenis` | artinya | medan yang terisi |
| --- | --- | --- |
| `buat` | baris pembuka bahan ini | `harga_baru` (dan `harga_lama` null) |
| `resep` | komponen / takaran / `isi` / `overhead_x` diubah | `biaya_lama`, `biaya_baru` |
| `harga_sendiri` | `harga_beli` TERSIMPAN bahan ini bergeser | `harga_lama`, `harga_baru` |
| `harga_bahan` | salah satu bahan PENYUSUN resep ini berubah harga **di tempat lain** | `biaya_lama`, `biaya_baru` |

`harga_bahan` adalah alasan pintu ini ada. Biaya per batch sebuah resep
bergerak tanpa siapa pun menyentuh resepnya — laporan harga nota menyegarkan
harga acuan ke median riwayat pembelian, impor CSV daftar harga supplier
menimpanya, atau seseorang menyuntingnya di halaman Bahan. Sebelum ini tak ada
satu pun tempat yang bisa menjawab "kenapa harga resep saya berubah".

**`sebab`** menyebut pintunya: `"buat"` | `"manual"` | `"impor"` | `"resep"` |
`"laporan_harga"`.

**`terpotong` medan, bukan header.** Berbeda dari `GET /bahan/:id/pembelian`
dan `GET /menu/:id/riwayat-harga` di sebelahnya, yang memakai
`X-Kakarut-Terpotong` justru karena build ponsel lama membaca balasannya
`as List`. Pintu ini belum punya klien yang harus dijaga, jadi penandanya
ditulis sebagai medan yang tak bisa hilang di proxy mana pun. Batasnya **50
baris terbaru**, angka yang sama dengan kedua riwayat di sebelahnya.

**Riwayat mulai dikumpulkan sejak fitur ini tayang.** Tak ada isian surut, dan
itu bukan kelalaian: `ingredient_components` ditulis hapus-lalu-sisip, jadi
resep sebelum tanggal tayang memang tak tersimpan di mana pun. Layar yang
menampilkannya wajib mengatakan ini — daftar kosong yang diam terbaca sebagai
"resep ini tak pernah disentuh siapa pun".

**Simpan yang tak menggeser apa pun tidak menambah baris.** `PUT
/bahan/:id/resep` mengirim seluruh formulir tiap kali Simpan ditekan (ganti
foto pun ikut mengirim komponennya), jadi tanpa penyaring itu riwayat setahun
berisi ratusan baris yang tak menerangkan apa-apa.


## 🔴 `GET /rekomendasi/permintaan` bukan lagi array telanjang — kini `{ rows, total, page, per_page, ringkas }`

🔴 **WAJIB** — dan ini satu-satunya entri yang benar-benar MEMATAHKAN kode yang
sudah ada. `operasional_repository.dart` menulis `as List` pada balasannya;
sesudah perubahan ini balasannya `Map`, jadi layar Permintaan Stok melempar
saat runtime — bukan saat kompilasi.

**Sudah dikerjakan di repo ponsel pada putaran yang sama** (cabang `claude`):
`getPermintaan()` membaca `.rows`, model `PermintaanStokDaftar` ditambahkan,
dan kedua lencana Beranda/Kasir beralih ke `ringkas.berjalan`. Entri ini tetap
🔴 supaya urutan rilisnya tak salah dibaca — lihat "Urutan rilis" di bawah.

```
GET /api/rekomendasi/permintaan?page=1&per_page=20
  → 200 { "rows": PermintaanStokRow[], "total": 24, "page": 1,
          "per_page": 20,
          "ringkas": { "berjalan": 17, "selesai": 7, "selesai_ada_ditolak": 0 } }
```

**Bentuk tiap entri `rows[]` TIDAK berubah** — tak ada medan yang hilang, tak
ada yang berganti nama. Yang berubah hanya pembungkusnya.

**Kenapa.** Rutenya menarik SELURUH riwayat permintaan perusahaan ke satu
balasan — tak ada `page`/`per_page` sama sekali — lalu klien mengurut dan
mengiris sendiri. Terukur 2026-09-03 di basis data uji: **24 permintaan =
11.790 byte**, dan tak ada cara memintanya lebih kecil; ia tumbuh seumur usaha
buka. Pengurutan "yang belum selesai dulu" juga hidup di klien, jadi tiap klien
memutuskannya sendiri.

**`per_page` bawaan 20, maksimum 200.** Klien yang tak punya kendali halaman
WAJIB mengirim `per_page` besar dan mengaku bila masih kurang — daftar yang
diam-diam berhenti di 20 membuat orang mengira permintaan lamanya sudah tak
ada. Aplikasi ini memakai `per_page=200` + baris "Menampilkan N dari M".

**`ringkas` dihitung SERVER atas SELURUH populasi**, bukan atas `rows`. Jangan
menjumlahkannya sendiri dari halaman yang tampil: daftarnya menaruh yang belum
selesai lebih dulu, jadi hitungan sendiri akan berbunyi "0 selesai" selamanya.
Ketiganya partisi — `berjalan + selesai + selesai_ada_ditolak == total`.

**Sekalian diperbaiki di ponsel:** lencana "permintaan berjalan" di Beranda dan
Kasir dulu menyaring `rows` sendiri, dan penyaringnya hanya melihat
`kirim`/`produksi`/`beli`/`beli_produksi` — permintaan yang sisa pekerjaannya
ada di `produksi_cabang` atau `beli_perlengkapan` **tidak terhitung**.
Keduanya kini memakai `ringkas.berjalan`.

**Urutan rilis — ini bagian yang penting.** Server dan aplikasi harus tayang
BERSAMAAN. APK lama + server baru = layar Permintaan Stok gagal; APK baru +
server lama = `rows` kosong. Keduanya masih di cabang kerja masing-masing dan
belum dirilis.


**Sudah di-merge ke production.** Server tayang lewat merge `48532a3` (CI #493); aplikasi lewat merge `f429dba` di repo ponsel (CI #37). Keduanya didorong dalam selang dua menit, sesuai syarat serentak di atas — tapi jendelanya belum benar-benar tertutup sampai APK di tiap perangkat diperbarui; sampai itu, layar Permintaan Stok pada APK lama menampilkan keadaan galat (bukan data yang salah).
---

## `GET /{produksi|pembelian}/faktur/:fakturId` — SATU faktur pengadaan, tanpa menyisir daftarnya

🟢 **BARU** — tak ada yang berubah pada rute lama. `GET /produksi` dan
`GET /pembelian` tetap sama persis: query, bentuk baris, `ringkas`, semuanya.
Rute ini tambahan, dan mobile boleh mengabaikannya sampai memang butuh.

```
GET /api/produksi/faktur/<uuid>    → 200 { "rows": StokMasukRow[] }
GET /api/pembelian/faktur/<uuid>   → 200 { "rows": StokMasukRow[] }
                                   → 404 { "error": "Faktur tidak ditemukan" }
```

**Kenapa ada.** Detail satu faktur sampai sekarang hanya bisa dirakit dari
baris-baris yang sudah dimuat halaman riwayat. Itu memaksa siapa pun yang ingin
membuka SATU faktur untuk menyisir daftarnya lebih dulu: `GET /produksi`
berhalaman 20 dan **tak punya saringan `faktur_id` sama sekali** (parameternya
cuma `branch_id`, `dari`, `sampai`, `tanggal`, `page`, `per_page`). Terukur
2026-09-03 di basis data uji: **62 faktur, 4 halaman @ ~43.880 byte** —
sementara rute ini memulangkan **9.729 byte** untuk faktur yang dituju.

**`rows` bentuknya IDENTIK dengan `GET /{mod}`** — bukan "mirip". Kueri,
join, dan pengayaannya (rak simpan, `qty_teks`, batch) satu fungsi yang sama di
server, dan itu dipaku uji. Jadi kode pengelompokan faktur yang sudah ada di
klien bisa dipakai apa adanya atas balasan ini; tak ada DTO baru, tak ada kunci
kontrak baru.

**Gerbangnya juga sama, dan ini yang penting kalau layar ini dibawa ke ponsel:**
perusahaan, `deleted_at`, tipe, saringan divisi untuk role `kitchen`/`bar`, dan
penyaring faktur transfer. Cabangnya diambil dari **token**, bukan query —
tidak ada `?branch_id=` di rute ini. Untuk role terikat cabang (`cashier`,
`tim`) barisnya harus menyentuh cabangnya (`branch_id`, `dari_branch_id`, atau
`asal_branch_id` — dua yang terakhir supaya faktur yang sudah dikirim tak
hilang dari mata CK); untuk owner/admin cabangnya tidak menyempit.

**Satu `404` untuk tiga sebab** — tak ada, bukan milik perusahaan ini, atau di
luar jangkauan peran/cabang ini. `fakturId` yang bukan uuid juga `404`, bukan
`400`. Jangan bercabang pada bedanya: tak ada bedanya, dan itu disengaja
(membedakannya memberi tahu penebak URL bahwa fakturnya ada).

**Yang perlu dikerjakan di aplikasi ponsel:** tidak ada, kecuali memang mau
punya layar "buka satu faktur dari nomornya". Kalau iya, rute ini
menggantikan pola "tarik daftar lalu cari di klien" yang tak bisa benar untuk
faktur di halaman ke-4.


**Sudah di-merge ke production.** Tayang lewat merge `48532a3` (CI #493).
---

## `401` dari `POST /auth/login` kini menyebut ALASAN penolakannya (`error` + `sebab`)

🟡 **PERLU DICEK** — status **tidak berubah** (tetap `401` pada keempat
sebabnya). Yang berubah isi `error`. Klien yang menampilkan `error` apa adanya
otomatis ikut membaik; klien yang **menimpanya** dengan kalimat sendiri kini
membuang seluruh isinya.

**Kenapa berubah.** Sampai 2026-09-03 keempat penolakan dijawab satu kalimat
yang sama, `"Email atau password salah"`. Yang paling mahal dari itu: karyawan
yang akunnya **dinonaktifkan** admin membaca "password salah", lalu mereset
passwordnya berulang kali tanpa hasil — passwordnya memang tak pernah salah.

```
POST /api/auth/login   → 401  { "error": "<kalimatnya>", "sebab": "<kodenya>" }
```

| keadaan | `sebab` (untuk mesin) | `error` (untuk orang) |
| --- | --- | --- |
| tak ada akun untuk alamat itu | `email_tak_dikenal` | `Email tidak terdaftar — periksa ejaannya, atau daftar dulu` |
| akun tombstone (`deleted_at`) | `akun_terhapus` | `Akun ini sudah dihapus` |
| akun dinonaktifkan owner/admin | `akun_nonaktif` | `Akun ini dinonaktifkan — hubungi pemilik atau admin usaha Anda` |
| akun hidup, password tak cocok | `password_salah` | `Password salah` |

**`sebab` ikut di badan yang sama, dan ITU yang dipakai untuk bercabang.**
Bentuknya sama dengan `sebab` yang sudah dikenal aplikasi ini dari
`POST /penjualan` dan `POST /sync`. Kalimatnya boleh — dan akan — diperbaiki;
kodenya tidak berubah tanpa entri changelog tersendiri. Aplikasi ponsel ada di
repo lain dan tak bisa membaca `PESAN_LOGIN`, jadi **mencocokkan teks di sini
adalah cara paling sunyi kehilangan percabangan**: kalimatnya bergeser sedikit,
cabangnya berhenti jalan, dan tak ada yang merah.

Bunyi kalimatnya hidup di satu tempat, `PESAN_LOGIN` (berpasangan dengan
`SEBAB_LOGIN`) di `packages/shared/src/constants.ts` — **tidak** ikut Lampiran A
(lampiran itu hanya menyalin `types.ts`), jadi tabel di atas acuannya.

**Yang perlu dicek di aplikasi ponsel:**

- Layar masuk **menampilkan `error` dari server**, bukan kalimat tetap seperti
  "Email atau password salah" / "Gagal masuk". Ini satu-satunya perubahan yang
  benar-benar dituntut entri ini. Diperiksa 2026-09-03 di `kakarut-mobile`:
  `login_page.dart` sudah menyetel `_error = e.message` dan merendernya apa
  adanya, jadi **tak ada perubahan kode yang wajib** — entri ini menjaga agar
  ia tetap begitu.
- Pada `sebab == "email_tak_dikenal"`, tawarkan **daftar** dengan alamat yang
  sudah terisi (layar Daftar sudah ada di tombol sebelahnya — yang kurang cuma
  membawa alamatnya). Pembacanya yang paling sering adalah karyawan yang sudah **diundang**:
  undangan hanya menulis baris `invitations`, akunnya baru lahir saat ia
  mendaftar sendiri — tanpa jalan keluar di layar itu ia menyimpulkan
  undangannya gagal. (Web melakukannya lewat `/daftar?email=`.)
- Pada `sebab == "akun_nonaktif"`, **jangan** tawarkan reset password: jalan
  keluarnya bukan password, dan menawarkannya persis yang membuat orang
  berputar-putar.

**KEPUTUSAN SADAR PEMILIK REPO, dan harganya ditulis di sini supaya tak ada
yang "memperbaikinya" balik tanpa tahu apa yang ia batalkan:** kalimat gabungan
tadi menutup **enumerasi akun** — orang luar tak bisa menempelkan daftar alamat
lalu memanen mana yang punya akun. Sekarang bisa. Biayanya disampaikan lebih
dulu dan pemilik memilih tetap; penahan yang tersisa hanya batas laju login
(10 percobaan per 5 menit per IP+email).

**`POST /auth/forgot-password` TIDAK ikut berubah** dan tak boleh diubah: ia
tetap membalas `200 { ok: true }` yang identik untuk alamat dikenal maupun
tidak. Pintu itu tak berpassword sama sekali; membocorkan keterdaftaran di sana
berarti memberikannya cuma-cuma, tanpa batas laju per akun yang menahan.

**Sudah di-merge ke production.**

---

## `GET /produksi` & `/pembelian` memulangkan `ringkas` — antrean pengadaan tanpa menghitung sendiri

🟢 **BARU** — medan tambahan pada balasan yang sudah ada; `rows`, `total`,
`page`, `per_page`, `total_pengeluaran` **tidak berubah** sedikit pun.

**Kenapa ada.** Riwayat pengadaan di web berubah dari daftar kartu jadi TABEL,
dengan ubin ringkasan "harus dikerjakan / sudah selesai" di atasnya. Angkanya
tak boleh dihitung klien: daftar ini berhalaman 20 dan server mengurutkan
faktur yang **belum selesai lebih dulu**. Terukur pada DB uji — `/produksi`
bertotal **61 faktur**, halaman pertamanya memuat **20** faktur dan **kedua
puluhnya** belum selesai. Ringkasan yang dijumlahkan dari `rows` karena itu tak
sekadar meleset; ia akan selalu berbunyi "0 selesai" sampai halaman terakhir.

```
GET /api/produksi?branch_id=all&per_page=20&page=1   → 200
{ ..., "total": 61,
  "ringkas": {
    "harus_dikerjakan": { "faktur": 36, "bahan": 73 },
    "selesai":          { "faktur": 25, "bahan": 33 },
    "ditolak":          { "faktur":  0, "bahan":  0 },
    "belum_sampai":     { "faktur":  6, "bahan": 20 } } }
```

- Dihitung atas populasi **yang sama dengan `total`** (perusahaan, cabang,
  tipe, rentang tanggal, saringan divisi) — bukan atas `rows`.
- Klasifikasinya **per FAKTUR**, sejajar dengan lencana yang sudah ada:
  *harus dikerjakan* = punya baris `rencana`/`dikerjakan`/`menunggu`;
  *selesai* = tak punya baris begitu dan bukan faktur yang seluruhnya ditolak;
  *ditolak* = seluruh barisnya ditolak. Ketiganya saling lepas:
  `harus + selesai + ditolak == total`.
- **`belum_sampai`** bagian dari `selesai` yang barangnya belum sampai — baris
  `menunggu` beralamat cabang, atau `dikonfirmasi` ber-`untuk_branch_id` (hasil
  produksi yang masuk stok CK tapi belum di-`kirim-hasil`). Keduanya berbunyi
  "beres" sementara barangnya tak bisa dipakai siapa pun.

**Untuk ponsel — tidak wajib.** Tapi bila layar pengadaan di ponsel kelak
menampilkan angka antrean, medan ini yang benar untuk dipakai; menghitungnya
dari halaman yang sedang dimuat akan salah dengan cara yang sama.

**Catatan aturan bersama.** `TAHAP_BELUM_SELESAI` (`rencana`, `dikerjakan`,
`menunggu`) kini tinggal di `@kakarut/shared` dan dipakai server maupun web.
Perhatikan `menunggu`: label produksi untuk tahap itu berbunyi "✅ Selesai —
masuk stok", tapi itu **aspirasi, bukan keadaan** — baris CK-lokal
di-auto-konfirmasi dalam transaksi yang sama, jadi baris yang benar-benar duduk
di `menunggu` hampir selalu work-order yang belum sampai ke cabang.

**Sudah di-merge ke production.**

---

## `GET /shift/selisih/ringkas` — jumlah antrean putusan tanpa menarik daftarnya

🟢 **BARU** — endpoint tambahan; `GET /shift/selisih` **tidak berubah** sedikit
pun, jadi kode ponsel yang ada tetap benar.

**Kenapa ada.** Pemilik repo membuka Operasional Cabang di web dan menemukan 26
selisih kas menunggu keputusannya, yang tertua ditutup dua belas hari
sebelumnya. Keluhannya: *"selisih tidak ada notif harus di putuskan."*
Jawaban lama kita untuk "apakah owner perlu notifikasi?" ada di changelog ini
sendiri — *"Ya, `GET /shift/selisih?status=menunggu` adalah sumber badge-nya…
di-poll tiap 60 detik saat halaman Operasional terbuka"* — dan justru
kalimat terakhir itu celahnya: lencananya hanya hidup di dalam halaman yang
seharusnya ia ingatkan.

```
GET /api/shift/selisih/ringkas        [owner/admin]  → 200
{ "menunggu": 19, "terlambat": 1,
  "tertua_ditutup_pada": "2026-08-29T05:20:57.937Z", "terpotong": false }
```

- `menunggu` — hasil saringan **penuh**, tidak dipotong 50 seperti daftarnya.
  Ini yang benar untuk sebuah lencana: angka yang berhenti bertambah di 50
  mengatakan "tinggal 50" pada antrean yang lebih panjang.
- `terlambat` — bagian dari `menunggu` yang ditutup lebih lama dari
  **3 hari** (`SELISIH_TERLAMBAT_HARI` di `@kakarut/shared`).
- `tertua_ditutup_pada` — `null` bila antreannya kosong.
- `terpotong` — `true` bila kuerinya menyentuh langit-langit 200 shift tertutup
  terbaru, sehingga `menunggu` pun bisa **kurang** dari sebenarnya.

**Untuk ponsel — tidak wajib, tapi dua hal patut ditimbang.**

1. `selisihMenungguProvider` (`shift_repository.dart`) hari ini menarik
   **seluruh daftar** hanya untuk menghitung panjangnya. Balasan ringkas ini
   96 byte melawan 4.581 byte pada data uji yang sama — beban servernya
   identik, yang dihemat jaringannya, dan nominal kas tiap shift tak perlu
   ikut ke layar yang cuma butuh angka.
2. Provider itu juga menelan semua galat jadi `0`
   (`catch (_) { return 0; }`), sehingga jaringan putus atau 403 terbaca
   sebagai "tak ada yang menunggu keputusan". Itu justru aturan yang sudah
   ditegakkan repo ponsel sendiri lewat `badgeAsync` — *"lencana gagal ≠
   lencana nol"*. Layak diperbaiki saat endpoint ini dipakai.

Sisi web putaran ini: lencana di nav "Operasional Cabang" (sebelumnya
satu-satunya butir nav manajemen tanpa lencana, padahal ponsel sudah punya) +
kartu di Beranda yang menyebut berapa yang sudah lewat 3 hari.

**Sudah di-merge ke production.**

---

## 401 sesi kedaluwarsa dan 401 token palsu kini punya kalimat masing-masing

⚪️ **INFO** — status tetap **401** pada kedua kelas, dan ponsel sudah
mengucapkan kalimatnya sendiri (`'Sesi berakhir. Silakan login ulang.'` di
`api_client.dart`), jadi tak ada yang perlu disesuaikan.

Sebelumnya `requireAuth` menjawab `"Token tidak valid atau kedaluwarsa"` untuk
**dua peristiwa yang berbeda jauh**: sesi 12 jam yang berakhir tepat waktu, dan
token yang bukan terbitan server ini (tanda tangan asing, `jwt malformed`,
algoritma di luar HS256). Keduanya menulis baris log yang identik sampai ke
sidik jari kelompoknya, jadi satu percobaan pemalsuan tak dapat dibedakan dari
1.744 penolakan rutin yang terukur di panel galat production 2026-09-02.

Sekarang:

| sebab | 401 dengan pesan |
| --- | --- |
| token kedaluwarsa | `"Sesi kedaluwarsa — silakan masuk kembali"` |
| tanda tangan asing / cacat / algoritma lain | `"Token tidak valid"` |

Kelas "tak ada header `Authorization`" tak berubah: `"Perlu login (token tidak
ada)"`. Bila suatu saat ponsel ingin membedakan keduanya (mis. mengucapkan
"sesi Anda habis" vs "token tak dikenali"), medannya sudah tersedia — tapi
tidak ada kewajiban. Dipaku §287 `verify-api.sh`.

**Sudah di-merge ke production.**

## `GET /laporan` membawa `omzet_sebelum_refund`

🟢 **BARU** — satu medan tambahan pada `LaporanHarian`; tak ada yang berubah bentuknya.

`omzet_sebelum_refund` = Σ subtotal seperti SEBELUM refund mana pun (jangkar
`subtotal_asal`). Lahir dari temuan di web: layar menulis "sebelum refund,
omzetnya {omzet + total_refund}", padahal `omzet` KOTOR (Σ subtotal) dan
`total_refund` nominal BERSIH (diskon dipotong, PB1 ditambah) — terukur 94.200
untuk omzet sebelum refund 92.000. Kalau ponsel ingin menampilkan angka itu,
baca medan ini; jangan merakitnya dari `omzet + total_refund`.

**Sudah di-merge ke production.**

## `POST /auth/reset-password` sekaligus MENANDAI EMAIL TERVERIFIKASI

⚪️ **INFO** — tak ada bentuk balasan yang berubah (`{ ok: true }` tetap).

Sebelumnya reset password lewat tautan email TIDAK menyentuh status verifikasi:
akun yang belum terverifikasi bisa mengganti passwordnya lewat inbox-nya, diberi
tahu "silakan masuk", lalu ditolak `/login` 403 "Email belum diverifikasi".
Padahal tautan reset hanya pernah dikirim ke alamat yang tercatat — memegangnya
adalah bukti kepemilikan inbox, standar yang sama dengan kode verifikasi.

Sekarang `reset-password` yang sukses juga mengisi `email_verified_at` bila
masih kosong (akun yang sudah terverifikasi tak berubah). **Untuk ponsel:**
sesudah reset sukses (dari tautan web), login langsung bisa; tak perlu lagi
mengarahkan ke layar verifikasi.

**Sudah di-merge ke production.**

## `POST /auth/register` bisa MEMULANGKAN SESI: akun terverifikasi + password cocok

🟡 **PERLU DICEK** — layar daftar ponsel.

Sebelumnya `/register` **selalu** `{ ok, message, retry_after_detik }` tanpa
sesi. Sekarang, bila email itu milik akun yang **sudah terverifikasi** dan
`password` yang diketik **cocok**, balasannya adalah **sesi login** (bentuk sama
persis dengan `POST /auth/login`) ditambah `sudah_aktif: true`.

Sebabnya nyata: pengguna yang mendaftar ulang dengan email+password yang sama
dulu dijawab "cek email Anda" untuk akun yang sudah aktif, lalu menunggu surat
yang memang tak akan pernah dikirim — tanpa satu pun layar menyebut jalan
keluarnya.

**Yang harus dilakukan ponsel:** sesudah `register`, periksa `token` di
balasan. Ada → simpan sesi dan masuk (tampilkan "akun sudah aktif"); tidak ada →
alur lama (layar kode). Tanpa perubahan ini ponsel tetap aman — ia cuma
mengabaikan sesinya dan menyuruh menunggu kode yang tak datang, persis
perangkap yang baru dihapus di web.

**Yang TIDAK berubah:** password salah → balasan netral yang identik dengan
email baru (anti-enumerasi tetap utuh; yang dibocorkan sama persis dengan
`/login`). Akun belum terverifikasi + password cocok → tetap tanpa sesi, kodenya
dikirim, verifikasi wajib.

**Sudah di-merge ke production.**

## Delapan daftar yang dipotong kini MENGATAKANNYA

> Tidak ada migrasi, dan **tidak ada bentuk balasan yang berubah**. Tujuh rute
> berbalasan larik kini mengirim header `X-Kakarut-Terpotong` bila daftarnya
> benar-benar terpotong; satu laporan berbalasan objek mendapat medan baru
> `riwayat_terpotong`.

🟡 **PERLU DICEK** — build mobile yang ada **tetap jalan tanpa perubahan**:
badan responsnya tetap larik telanjang (build lama membacanya `as List`), dan
header lewat begitu saja pada klien yang tak memintanya.

**Sudah di-merge ke production.**

Yang berubah, dan kenapa layar mobile mungkin perlu ikut menampilkannya:
daftar-daftar ini **selalu** dipotong server, juga sebelum perubahan ini —
bedanya dulu potongannya **tidak dikatakan**, jadi daftar pendek terlihat
persis seperti daftar yang memang segitu isinya. Terukur di server:
**51 shift tertutup di satu cabang → `GET /shift` memulangkan 50 baris, tanpa
satu pun tanda.**

| Rute | Batas | Cara ia berkata |
| --- | --- | --- |
| `GET /api/shift` | 50 | header |
| `GET /api/stok/exp` | 300 | header |
| `GET /api/stok/opname/riwayat` | 200 | header |
| `GET /api/stok/opname` | 200 | header |
| `GET /api/perlengkapan/opname/riwayat` | 100 | header |
| `GET /api/perlengkapan/beli` | 200 | header |
| `GET /api/perlengkapan/kiriman` | 50 | header |
| `GET /api/laporan/durasi-pesanan` | 200 | medan `riwayat_terpotong` |

**Cara membacanya** — sama persis dengan yang sudah dipakai `GET /api/sampah`
dan `GET /api/stok/penyesuaian`: header **`X-Kakarut-Terpotong: <n>`** berisi
jumlah baris yang dikirim. **Tidak ada header sama sekali** berarti daftarnya
memang lebih pendek dari batasnya — bukan `0`. `core/api_client.dart` sudah
punya pembacanya.

**Yang masih jadi utang di sisi ponsel** (tercatat di
`docs/audit/vena-audit.md`): `GET /api/stok/penyesuaian` sudah mengirim header
ini sejak lama dan **belum dirender** layar mobilenya. Delapan rute di atas
menambah daftar itu bila tak ikut ditampilkan. **Dibayar 2026-09-05** — sebelas
rute (kesembilan ber-header + `rows_terpotong` transfer + `riwayat_terpotong`
durasi) kini dibaca lewat satu rumah `core/widgets/daftar_dipotong.dart`,
dan daftarnya dicerminkan dua arah oleh
`apps/server/test/rute-terpotong-satu-kontrak.test.ts`.

**`riwayat_terpotong` pada `LaporanDurasiPesanan`**: `bool` (bukan nullable).
`per_menu`, `jumlah`, dan `rata_detik` **tidak** ikut terpotong — ketiganya
lahir dari agregat `GROUP BY` tanpa batas, jadi statistiknya tetap atas seluruh
rentang. Yang pendek hanya `riwayat`.

---

## Angka BIAYA hanya untuk manajemen (owner/admin)

> Tidak ada migrasi. **Medan biaya kini `null`** untuk peran non-manajemen
> (`cashier`, `tim`, `kitchen`, `bar`) — sebelumnya bernilai penuh. Aditif:
> rute baru `GET /stok/nilai`.

🟡 **PERLU DILIHAT** — build lama **tidak pecah**: seluruh parser Dart untuk
medan ini memakai `as num? ?? 0`, jadi `null` terbaca 0. Tapi layar yang
menampilkannya akan menulis **"Rp 0"**, dan itu angka yang salah dibaca.

**Sudah di-merge ke production.**

> Stempel ini TERTINGGAL empat hari, dan itu dicatat di sini bukan dihapus
> diam-diam: entri ini sudah tayang lewat merge `6ceef83` (2026-08-27) tapi
> tetap terdaftar "belum di-merge" sampai 2026-08-31. Dibuktikan dari
> `production` sendiri — rute `GET /stok/nilai` yang entri ini sebut memang
> sudah ada di sana. Kepala berkas ini menuliskan akibatnya lebih dulu:
> *"mobile akan mengira fitur yang sudah aktif belum bisa dipakai."*

**Medan yang kini bisa `null`:**

| rute | medan |
| --- | --- |
| `GET /menu`, `GET /menu/:id` | `hpp` · `hpp_dine_in` · `harga_saran` · `harga_jual_bulat` · `food_cost_persen` · `komponen[].harga_per_unit` |
| `GET /bahan` (+ turunan) | `harga_beli` · `harga_per_unit` |
| `GET /penjualan/:id` | `sale.totalHpp` · `items[].hppSatuan` |
| `GET /perlengkapan/:id/kartu` | `total_belanja` · `mutasi[].total_harga` |

**Yang TIDAK berubah** — dan ini sengaja, bukan kelupaan:

- `harga_jual` (harga yang dibayar tamu) dan `komponen[].qty` (takaran yang
  dimasak dapur) tetap terkirim ke semua peran;
- balasan **POST** `/pesanan/:jenis/:id/item/:itemId/sajian` tetap memulangkan
  `total_hpp` — SnackBar "HPP transaksi dihitung ulang" di papan dapur/bar
  adalah fitur terkirim dan tidak disentuh;
- `GET /stok` **masih** mengirim `harga_per_unit` per baris. Ini utang
  bersyarat yang ditulis di kodenya: kartu "Nilai stok" di build terpasang
  menghitung totalnya sendiri dari baris, jadi menahannya sekarang akan
  memadamkan kartu itu di tablet. Ia dicabut sesudah build yang memakai
  `GET /stok/nilai` tayang.

🟢 **BARU — `GET /stok/nilai`** (semua peran, `?branch_id=` opsional):

```json
{ "nilai": 7395611.15, "bahan_bernilai": 90, "minus_bahan": 0,
  "minus_nilai": 0, "tanpa_harga_bahan": 0 }
```

Agregat nilai rupiah stok cabang, dihitung server dengan rumus yang sama
(`ringkasNilaiStok`) SEBELUM harga per bahan ditahan. Pakai ini untuk kartu
"Nilai stok" alih-alih menjumlah `harga_per_unit` per baris. Catat di layar
bahwa cakupannya **seluruh cabang** — ia tak ikut menyempit saat kotak cari
terisi.

**Kenapa berubah.** Aturannya sudah ditulis tiga kali di layar
(`isManajemen`, `bolehUbah`, `lihatHarga`) tapi tak pernah di pintunya:
terukur dengan token `bar` dan `cashier`, keduanya membaca HPP menu, harga
beli bahan, dan harga per komponen resep yang **sama persis** dengan owner.


## Rilis: Kunci idempotensi dibagi antara percobaan online dan antrean offline

> Tidak ada migrasi. Aditif: `client_ref` (+ `device_id`) kini DITERIMA pada
> `POST /perlengkapan/:id/pakai`, `POST /perlengkapan/opname`,
> `POST /{jalur}/kirim/:fakturId`, dan `POST /produksi/kirim-hasil/:fakturId`
> (pintu `/tahap` sudah menerimanya sejak dulu). Badan lama tanpa kunci tetap
> sah dan berperilaku sama.

🟡 **PERLU DILIHAT** — perilaku build lama tidak berubah, tapi lubangnya nyata
dan terukur: percobaan online yang **commit di server** lalu balasannya hilang
di jaringan diantre ulang dengan ref BARU, dan sinkron mengeksekusinya lagi —
pemakaian perlengkapan terpotong **dua kali** (saldo 100→93→86, balasan "ok"),
satu niat opname melahirkan **dua sesi kembar**, dan ubah-tahap dibalas 400
"Tahap tidak berurutan" yang tampak gagal untuk aksi yang sebenarnya sukses.

**Sudah di-merge ke production.**

Ponsel di cabang `claude` kini mencetak `clientRef` SEBELUM percobaan online
dan mengirim ref yang sama ke badan online (`client_ref`) dan ke antrean
offline (envelope `/sync`) — server mengenalinya lewat ledger bersama dan
membalas `sudah_ada` alih-alih mengeksekusi ulang. Enam situs: pakai/opname
perlengkapan, tahap/kirim/kirim-hasil faktur (pola yang sudah dipakai
penjualan, opname stok, dan absen). `shift_buka` sengaja tidak: terukur
toleran (replay dibalas ok + `sudah_terbuka`, shift tetap satu).

---


## Rilis: Perintah sinkron offline membawa CABANG NIAT (`branch_id` di payload)

> Tidak ada migrasi. Aditif: kunci `branch_id` kini DITERIMA (dan dihormati)
> pada payload `/sync` untuk `perlengkapan_pakai`, `perlengkapan_opname`,
> `absen_saya`, `absen_stasiun`. Payload lama tanpa kunci itu tetap sah.

🟡 **PERLU DILIHAT** — build lama tidak rusak, tapi kehilangan fitur yang
build baru punya. Terukur pada build lama (semua build +3…+10): owner/admin
yang beroperasi di cabang kedua lalu offline — pemakaian perlengkapan
terpotong di **cabang pertama** (100→93, balasan "ok"), sesi opname lahir di
cabang pertama, absen tercatat di cabang pertama. Server tak bisa membaca niat
yang tak pernah dikirim, jadi fallback lama itu tetap berlaku untuk payload
tanpa `branch_id` (dipaku di verify-api §250).

**Sudah di-merge ke production.**

Sisi ponsel di cabang `claude` kini mengirim
`'branch_id': ?ref.read(branchIdQueryProvider)` pada keempat payload — nilai
yang sama dengan query jalur online. Peran terikat cabang (kasir/tim) tetap
mengirim kosong dan tetap benar lewat cabang JWT; mengirim cabang LAIN untuk
peran terikat kini ditolak per-item 403 di jalur fase-1 (bukan diam-diam
pindah cabang).

---


## Rilis: Angka yang meluap dibalas 400 bernama, bukan 500

> Tidak ada migrasi, tidak ada medan baru, tidak ada bentuk balasan yang berubah.

🟡 **PERLU DILIHAT** — bukan karena ponsel harus berubah, melainkan karena
sebuah **kelas galat berpindah dari 5xx ke 4xx**. Klien yang mencoba-ulang
otomatis pada 5xx (antrean offline) sebelumnya akan mengulang permintaan yang
takkan pernah berhasil; sekarang ia menerima 400 dan berhenti — itu perbaikan,
tapi perilakunya berbeda dan pantas diperiksa sekali.

**Sudah di-merge ke production.**

**Belum tayang.**

Angka yang **lahir di server** (hasil perkalian/penjumlahan) tak bisa dijaga
`z.number().max()` mana pun. **32 dari 62** kolom `numeric` berbentuk begitu.
Terukur lewat HTTP:

| permintaan | sebelum | sesudah |
| --- | --- | --- |
| `POST /penjualan` menu Rp 10.000 × qty 99.999.999 | 201 | **tetap** 201 |
| `POST /penjualan` menu Rp 20.000 × qty 99.999.999 | **HTTP 500** | **400** `Total baris "…" terlalu besar untuk disimpan (maksimal 999.999.999.999)` |
| `POST /penjualan` **tiga baris yang masing-masing MUAT** | **HTTP 500** | **400** `Subtotal terlalu besar untuk disimpan (…)` |

Dua lapis, dan keduanya diukur sendiri-sendiri:

- **pintu keluar bersama** — SQLSTATE `22003` (luapan numerik) kini
  diterjemahkan di `app.onError` jadi `400 {"error":"Angkanya terlalu besar
  untuk disimpan"}` **di setiap rute sekaligus**, bukan cuma di jalur yang
  sudah diperbaiki. Tetap dicatat ke `error_logs` sebagai 400;
- **penjaga di tempat angkanya lahir** — menyebut medan (dan nama menunya),
  karena pintu keluar bersama tak pernah tahu angka yang mana.

---

## Rilis: Takaran resep berbatas 99.999.999 (dulu 9.999.999.999 lalu 500)

> Tidak ada migrasi, tidak ada medan baru, tidak ada bentuk balasan yang berubah.

⚪️ **INFO** — ponsel tidak menulis resep sama sekali (tambah/ubah menu & resep
tetap di web), jadi tak ada yang perlu dikerjakan. Dicatat karena ia perubahan
kontrak: rentang nilai yang diterima menyempit.

**Sudah di-merge ke production.**

**Belum tayang.**

`komponen[].qty` pada `POST/PUT /menu` dan `PUT /bahan/:id/resep` dibatasi
`BATAS_QTY_STOK` (9.999.999.999) — batas kolom **stok** `numeric(16,6)`.
Kolomnya sendiri `numeric(12,4)`, seratus kali lebih sempit. Terukur:

| permintaan | sebelum | sesudah |
| --- | --- | --- |
| `komponen[].qty = 99.999.999` | 201 / 200 | **tetap** 201 / 200 |
| `komponen[].qty = 100.000.000` | **HTTP 500** | **400** `komponen[0].qty: maksimal 99999999` |

Sembilan setengah miliar nilai lolos validasi lalu ditolak Postgres sebagai
galat tak tertangani. Yang berubah hanya bentuk penolakannya: 500 tanpa
keterangan menjadi 400 yang menyebut medan dan batasnya.

---

## Rilis: Tempat Sampah & anomali kiriman BERLANGIT-LANGIT

> Tidak ada migrasi. Bentuk balasan `GET /sampah` **tidak berubah** — sengaja.

🟡 **PERLU DICEK** — dua layar: Tempat Sampah dan Kiriman Menggantung.

**Sudah di-merge ke production.**

**Belum tayang.**

Dua pintu memulangkan **seluruh** barisnya tanpa batas. Terukur terhadap
Postgres sungguhan dengan 10.000 baris disuntikkan:

| pintu | sebelum | sesudah |
| --- | --- | --- |
| `GET /sampah` | 10.000 baris · **2.438.895 byte** · 78 ms | 300 baris · 72.793 byte · 23 ms |
| `GET /penerimaan/anomali` | 10.000 baris · **2.760.043 byte** · **4.170 ms** | 100 baris · 27.676 byte · 1.522 ms |

### `GET /sampah` — bentuknya TETAP larik, penandanya di HEADER

Balasannya **tetap** `SampahRow[]`. Ini keputusan sadar: ketujuh build yang
pernah rilis membacanya `as List`, dan `{ items, terpotong }` seperti
`GET /customer` akan **melempar** di aplikasi yang hari ini terpasang.

Batasnya **300 terbaru** (urut `dihapus_pada` menurun) dan berlaku untuk semua
klien. Bila dipotong, respons membawa header:

```
X-Kakarut-Terpotong: 300
```

Build lama mengabaikannya dan tetap jalan — mereka menerima 300 terbaru tanpa
spanduk. Yang perlu dikerjakan mobile:

1. **Baca headernya** dan tampilkan "menampilkan 300 terbaru" bila ada.
2. **Berhenti memakai `rows.length` sebagai JUMLAH ISI tempat sampah.** Dialog
   "N catatan akan dihapus PERMANEN" akan menyebut 300 untuk 10.000 — angka
   salah pada satu-satunya layar yang tak bisa dibatalkan. Sudah dikerjakan di
   `sampah_page.dart` pada rilis ini.

### `GET /penerimaan/anomali` — dua medan BARU, tak ada yang hilang

```jsonc
{
  "jumlah": 10000,        // SELURUH baris menggantung — dari SQL, bukan rows.length
  "qty_total": 30000,     // idem
  "rows": [ /* 100 PALING TUA */ ],
  "faktur_ids": ["…"],    // BARU — faktur mana saja yang punya baris menggantung
  "terpotong": true       // BARU — rows dipotong; `jumlah` tetap utuh
}
```

`jumlah` dan `qty_total` **tidak berubah artinya**: keduanya tetap menghitung
seluruh populasi (`COUNT(*) OVER ()` / `SUM(qty) OVER ()`, yang Postgres hitung
sebelum `LIMIT`). Yang berlangit-langit hanya `rows`.

**`faktur_ids` ada justru karena `rows` dipotong.** Tanda "barang tidak sampai"
di kartu Beli & Produksi diturunkan dari daftar faktur ini, bukan dari `rows` —
terukur: 500 faktur punya baris menggantung sementara `rows` hanya
memperlihatkan **100** di antaranya. Menurunkannya dari `rows` berarti 400
faktur kehilangan tandanya diam-diam, tepat saat masalahnya paling besar.

Medan lama tak ada yang dihapus, jadi build yang tak diperbarui tetap bekerja —
kecuali tandanya yang kini kurang lengkap bila anomalinya melebihi 100 baris.

---

## Rilis: Badan permintaan MENOLAK kunci yang tak dikenal (400, bukan dibuang)

> Tidak ada migrasi. Tidak ada medan baru. Yang berubah: **satu kelas balasan
> galat baru**, dan sebuah kebiasaan lama yang berhenti berlaku.

🔴 **WAJIB** — tinjau setiap `body:` yang dikirim repositori mobile.

**Sudah di-merge ke production.**

**Belum tayang.**

Sebelumnya, kunci yang tak dikenal di badan JSON **dibuang diam-diam**: kiriman
yang salah dan kiriman yang benar menghasilkan balasan yang sama persis. Itu
sudah menggigit sekali — `PUT /meja/tata-letak` menerima `branch_id` di badan,
membuangnya, lalu memakai cabang aktif **pertama**: HTTP 200, balasannya meja
cabang lain, dan denah yang diminta tak pernah tersimpan.

Kini **112 dari 114** badan JSON menolaknya:

```jsonc
{ "error": "Isian: isian tak dikenal: kunci_ngawur" }
```

dengan kode **400**.

**Dua pintu SENGAJA tetap longgar:**

| pintu | kenapa |
| --- | --- |
| `PUT /meja/tata-letak` | Ketujuh build yang pernah rilis (1.0.0+3 … +10) mengirim `branch_id` di badan sini. Pengecualian ini **bertanggal**: ia dicabut sesudah build yang mengirim cabang lewat query tayang dan build lama habis. **Kirim cabang di query** (`?branch_id=`) mulai sekarang. |
| `POST /shift/tutup` | Menutup shift tak boleh gagal karena satu kunci tak dikenal — itu terjadi tepat saat kasir mau pulang. |

**Yang perlu dicek di mobile:** seluruh badan yang dikirim `lib/**` sudah
disapu terhadap kontrak hari ini dan **bersih** — 49 badan literal, nol kunci
asing. Yang harus dijaga adalah kiriman BARU: kunci yang salah nama atau salah
huruf kini gagal berbunyi, bukan lolos diam-diam.


## Rilis: `bill_dibatalkan` tak lagi muncul untuk bill yang sebenarnya DIBAYAR

🔴 **WAJIB DICEK** — antrean offline mobile membaca `sebab` untuk memutuskan
apakah sebuah perintah dibuang atau ditahan. Tak ada medan baru; yang berubah
**nilai `sebab` pada satu keadaan yang selama ini salah**.

**Sudah di-merge ke production.**

*(Belum di-merge ke production.)*

### 🔴 `POST /penjualan` atas bill yang sudah dibayar

`open_bills.sale_id` adalah foreign key ber-`ON DELETE SET NULL`. Server
memakainya sebagai bukti "bill ini sudah jadi penjualan" — dan begitu
penjualannya dihapus permanen (pemilik mengosongkan Tempat Sampah), Postgres
menihilkan penunjuknya, sehingga buktinya ikut hilang.

Terukur ujung ke ujung:

| | sebelum | sesudah |
|---|---|---|
| bayar ulang bill yang sudah dibayar, sesudah penjualannya dihapus | `bill_dibatalkan` | **`bill_sudah_dibayar`** |
| bill itu di `GET /pesanan` | muncul lagi sebagai **pesanan aktif** | tidak muncul |

Bedanya bukan kosmetik, dan kontrak ini sudah menuliskannya sejak awal:

- `bill_sudah_dibayar` → kiriman ulangnya kembar, **aman dibuang** dari antrean;
- `bill_dibatalkan` → bill dibatalkan tanpa pernah jadi penjualan, jadi
  **membuang perintahnya berarti kehilangan satu transaksi sungguhan**.

Artinya klien offline selama ini **menahan** perintah yang tak akan pernah
berhasil, untuk bill yang sebenarnya sudah dibayar.

**Yang perlu dicek di mobile:** tak ada perubahan kode yang diwajibkan — nilai
`sebab` sekarang menjadi benar, dan penanganan yang sudah ada untuk kedua nilai
itu tetap berlaku. Yang berubah: `bill_dibatalkan` kini benar-benar hanya
muncul untuk bill yang memang dibatalkan.


## Rilis: Angka masukan berbatas atas — 500 berubah jadi 400 bernama

🟡 **PERLU DICEK** — mobile mengirim `qty`, `harga_beli`, `total_harga`,
`uang_diterima` dan sejenisnya. Tak ada medan baru dan tak ada yang dihapus;
yang berubah **kode galatnya**.

**Sudah di-merge ke production.**

*(Belum di-merge ke production.)*

### 🟡 Nilai di atas kapasitas kolom kini ditolak **400**, bukan jatuh **500**

`z.number()` menerima apa pun sampai `Number.MAX_VALUE` (1,8e308). Kolom yang
menampungnya tidak: `numeric(p, s)` cuma memuat `p − s` digit di depan koma.
Terukur lewat HTTP, sebelum diperbaiki:

| kirim | dulu | sekarang |
|---|---|---|
| `PUT /menu/:id` `mult = 10000` | **500** | `400 "mult: maksimal 9999"` |
| `POST /penjualan` `qty = 1e8` | **500** | `400 "items[0].qty: maksimal 99999999"` |
| `POST /bahan` `harga_beli = 1e12` | **500** | `400 "harga_beli: maksimal 999999999999"` |

Nilai sah **tepat di batasnya** tetap diterima: `mult = 9999` → 200,
`qty = 99.999.999` → 201, `harga_beli = 999.999.999.999` → 201.

Yang perlu dicek di mobile: layar yang selama ini memperlakukan galat sebagai
"server bermasalah, coba lagi" kini menerima pesan yang **bisa ditampilkan apa
adanya** dan menyebut nama medannya. Antrean offline yang mengulang perintah
gagal juga berubah perilakunya — 400 tak akan pernah berhasil kalau diulang,
berbeda dari 500.

Batas-batasnya diturunkan dari kolomnya, bukan dari tebakan bisnis, dan
tercatat satu per satu di `apps/server/src/lib/batas-angka.ts`.


## Rilis: Kartu Riwayat Harga berbatas — medan baru `lots_terpotong`

⚪️ **INFO untuk mobile** — mobile belum memakai kartu Riwayat Harga
(`GET /bahan/:id/pembelian`, `GET /perlengkapan/:id/pembelian`). Dicatat karena
bentuk kontraknya berubah.

**Sudah di-merge ke production.**

*(Belum di-merge ke production.)*

### 🔴 `lots` dibatasi 300, medan baru `lots_terpotong`

Terukur pada satu bahan dengan 12.018 lot pembelian: balasannya **2,10 MB**.
Sesudah dibatasi: **0,053 MB**.

```diff
  RiwayatHargaDto {
    …
+   lots: RiwayatHargaLot[]      // maksimal 300, TERBARU dulu
+   lots_terpotong: boolean
  }
```

**Kelima angka statistik tidak berubah nilainya.** `harga_terendah`,
`harga_tertinggi`, `harga_median`, `harga_rata` dan `jumlah_pembelian` kini
dihitung dari kueri terpisah yang tak dibatasi — bukan dari `lots`. Diukur
sebelum dan sesudah pada data yang sama: ketujuh angkanya identik.

Itu bukan kerapian melainkan syarat. `harga_median` di kartu ini **jadi harga
acuan RAB belanja** (disinkron tiap Laporan Harga), dan harga acuan itu dasar
HPP setiap menu yang memakai bahannya. Median dari "300 lot terbaru" akan
menggeser HPP seluruh menu tanpa satu pun galat muncul.

Klien yang menampilkan `jumlah_pembelian` di dekat daftar `lots` **wajib**
menampilkan `lots_terpotong` juga — dan klien yang menyimpulkan "ada lot
tebakan" dengan memindai `lots` harus beralih ke
`jumlah_pembelian > jumlah_harga_nyata`, sebab lot tebakan bisa seluruhnya
berada di luar 300 yang terkirim.


## Rilis: Daftar member berbatas — `GET /customer` berganti bentuk balasan

⚪️ **INFO untuk mobile** — mobile tidak memakai `/customer` maupun
`/customer/:id`; keduanya hanya dipakai halaman Member di web. Yang dipakai
mobile adalah `GET /member-cari?q=` dan itu **tidak berubah sama sekali**.
Entri ini ditulis karena bentuk balasannya berubah, dan aturan berkas ini
adalah setiap perubahan kontrak dicatat — bukan hanya yang menyentuh mobile.

**Sudah di-merge ke production.**

*(Belum di-merge ke production.)*

### 🔴 Bentuk balasan `GET /api/customer` berubah

Terukur pada Postgres berisi 10.002 member: balasannya **1,53 MB**. Satu
`GET /api/customer/:id` atas member dengan 20.001 transaksi: **2,83 MB**.
Keduanya tak berbatas dan tumbuh seumur warung buka.

```diff
- CustomerDto[]                       // seluruh member, tanpa batas
+ { items: CustomerDto[],             // maksimal 300, terbaru bertransaksi dulu
+   terpotong: boolean,               // true bila masih ada member lain
+   total: number }                   // hitungan sebenarnya (COUNT tanpa batas)
```

Menerima parameter baru `?q=` — mencocokkan nama **atau** nomor WA, penyaring
yang sama persis dengan `GET /member-cari`. Ini bukan tambahan opsional: tanpa
pencarian di server, member ke-301 tak sekadar tak terlihat, ia **tak bisa
ditemukan sama sekali** oleh klien yang menyaring daftar di sisinya sendiri.

Sesudah dibatasi: **0,046 MB / 0,031 dtk** untuk daftar, **0,042 MB /
0,017 dtk** untuk detail.

### 🔴 `GET /api/customer/:id` — medan baru `transaksi_terpotong`

```diff
  CustomerDetail {
    …
+   transaksi: CustomerTransaksi[]    // maksimal 300, TERBARU dulu
+   transaksi_terpotong: boolean
  }
```

`jumlah_transaksi`, `total_belanja` dan `terakhir` **tidak berubah nilainya**
dan tetap menghitung seluruh transaksi member. Ketiganya dipindah dari
penjumlahan JavaScript atas larik `transaksi` ke agregat SQL tanpa batas —
justru supaya daftarnya boleh dipotong. Kalau tidak, "Total belanja" seorang
member akan turun diam-diam begitu transaksinya melewati baris ke-300.

Klien yang menampilkan `jumlah_transaksi` di dekat daftar `transaksi` **wajib**
menampilkan `transaksi_terpotong` juga: berdampingan tanpa penjelasan,
"20.001x" di atas daftar berisi 300 baris terbaca sebagai transaksi yang
hilang.


## Rilis: Bon tagihan — kertas berharga yang BUKAN bukti pembayaran

🟢 **BARU** — layar kasir, saat Open Bill sedang dibuka.

**Sudah di-merge ke production.**

*(Belum di-merge ke production.)*

**Sudah dikerjakan di mobile:** `mohteja/kakarut-mobile` PR #12
(`KasirRepository.bonTagihan` + `PrinterController.cetakBon`, tombol di lembar
keranjang). Entri ini tetap ditulis sebagai acuan kontraknya.

### 🟢 BARU — `GET /api/open-bill/:id/bon`

Query & bentuk balasan **identik** dengan `/slip`: `paper?: 58|80`,
`chars_per_line?: int(16..96)`, `cut?: "1"`, `feed?: int(0..10)` →
`{ data: base64 ESC/POS, teks: pratinjau, chars_per_line: int }`.

Kertas KETIGA di kasir, menyusul struk dan slip pesanan:

| kertas | rupiah? | bukti bayar? |
| --- | --- | --- |
| struk | ✅ | ✅ |
| slip pesanan | ❌ | ❌ |
| **bon tagihan** | ✅ | ❌ |

Tamu memintanya saat selesai makan untuk memeriksa pesanannya dan tahu berapa
yang harus disiapkan. Sesudah membayar ia menerima **struk**.

**Byte-nya dirender SERVER**, sama seperti slip — cukup `base64Decode(data)`
lalu kirim ke printer. Untuk kertas ini alasannya lebih tajam daripada slip:
satu-satunya janjinya adalah "berharga tapi bukan bukti bayar", dan menyusun
ulang layoutnya di Dart membuat janji itu hidup di dua tempat lalu menyimpang
diam-diam — satu baris "Kembali" yang terselip, dan tamu menerima kertas yang
terbaca seperti nota lunas.

Yang perlu diketahui saat memakainya:

- **HANYA di Open Bill.** `GET /api/penjualan/:id/bon` tidak ada (404):
  penjualan yang sudah tercatat berarti uangnya sudah diterima, dan yang
  dibutuhkan di sana cetak ulang struk.
- **Kirimkan `chars_per_line` printernya.** Tanpa itu server memakai bawaan 32,
  dan kolom kanan bon di kertas 80mm berhenti di tengah — angka rupiah yang tak
  sejajar pada kertas yang justru dipakai orang menghitung uang.
- **Salurkan ke printer STRUK, bukan printer tiket.** Bon diserahkan ke TAMU;
  printer tiket ada di dapur. Konsekuensinya justru menguntungkan: warung
  berprinter TUNGGAL tetap bisa memakainya, tak seperti tiket dapur yang
  menuntut peran tiket.
- **Tolak balasan tanpa `data`.** Kertas kosong yang keluar diam-diam lebih
  buruk daripada pesan galat — kasir menyerahkannya ke tamu tanpa melihat.
- **Angkanya PRA-DISKON** dan kertasnya mengatakan itu sendiri. Bill tak
  menyimpan potongan; diskon diputuskan di layar pembayaran. PB1 dihitung
  rumus yang sama dengan `createSale`, jadi bon dan struk tak bisa berselisih
  karena pembulatan.
- Baris yang **dibatalkan dapur** tidak ikut ditagih.
- **Laci tak pernah terbuka**, dan tak ada baris metode bayar/kembalian/"Terima
  kasih" — ditegakkan struktural oleh tipe `BonData` yang memang tak berkolom
  itu.


## Rilis: Slip pesanan — cetak menu & jumlah, TANPA harga

🟢 **BARU** — layar kasir (bayar langsung) dan open bill, bila fiturnya mau
dibawa ke mobile.

**Sudah di-merge ke production.**

*(Belum di-merge ke production.)*

Kertas KEDUA di kasir, untuk dua hal yang sama-sama bukan bukti pembayaran:
lembar yang dibawa ke dapur/bar, dan lembar yang ditinggalkan di meja tamu.
Aditif — tak ada medan yang hilang atau berganti arti.

> **⚠️ MOBILE SUDAH PUNYA PADANANNYA — periksa dulu sebelum mengerjakan.**
> `lib/features/kasir/tiket_dapur.dart` + `buildTicketBytes` sudah mencetak
> menu & jumlah tanpa satu pun angka uang, DAN merutekannya per stasiun
> (dapur/bar) menurut kategori menu — kemampuan yang justru belum ada di web.
> Dipasang di dua tempat: otomatis saat open bill disimpan
> (`kasir_page.dart:2540`, hanya baris yang belum pernah ke dapur), dan sebagai
> tombol **"Cetak Dapur & Bar"** di layar struk sesudah bayar langsung
> (`receipt_page.dart:202`).
>
> **Yang benar-benar berbeda cuma satu, dan itu bukan soal kontrak API:** kedua
> jalur mobile itu dijaga `adaPrinterTiket` — printer harus bercentang peran
> **tiket**. Warung berprinter TUNGGAL yang perannya hanya struk tidak bisa
> mencetak slip ini sama sekali, dan tak ada pesan yang menjelaskan kenapa.
> Web tak punya syarat itu: ia mencetak ke printer mana pun yang tersambung.
> Kalau ada yang perlu dikerjakan di mobile, itu — bukan menyusun ulang
> layoutnya.

### 🟢 BARU — `GET /api/penjualan/:id/slip` & `GET /api/open-bill/:id/slip`

Query: `paper?: 58|80` (default 58), `chars_per_line?: int(16..96)`,
`cut?: "1"`, `feed?: int(0..10)`.
Balasan: `{ data: base64 ESC/POS, teks: pratinjau, chars_per_line: int }`.

**Byte-nya dirender SERVER — ini pengecualian dari aturan "klien menyusun byte
sendiri".** Alasannya sama dengan `qty_teks`: satu-satunya janji slip ini
adalah **tanpa harga**, dan menyusun ulang layoutnya di Dart membuat janji itu
hidup di dua tempat lalu menyimpang diam-diam. Cukup `base64Decode(data)` lalu
kirim ke printer — tak ada layout yang perlu ditulis di sisi mobile.

`teks` adalah byte yang sama tanpa perintah kontrol; pakai untuk memperlihatkan
pratinjau sebelum kertas keluar, atau memeriksa hasil tanpa printer.

Yang perlu diketahui saat memakainya:

- **Tak ada angka uang sama sekali** — tak ada harga satuan, subtotal, diskon,
  PB1, maupun total. `Total porsi` di bawah adalah CACAH, bukan rupiah.
- **Laci tak pernah terbuka.** Slip ini bukan pembayaran; `ESC p` tak ada di
  byte-nya dan tak bisa diminta lewat query.
- **Open bill belum bernomor** → tak ada baris "Antrian"; identitasnya MEJA.
  Penjualan yang sudah lunas punya nomor nota dan nomor antriannya.
- **Baris yang dibatalkan dapur tidak ikut** pada slip open bill
  (`pesanan_status = "batal"`) — mencetaknya lagi menyuruh dapur membuat
  ulang yang sudah dibatalkan.
- **Penjualan memakai porsi yang DITAGIH** (`qty − qty_refund`): sajian yang
  sudah direfund tak perlu dimasak lagi.
- Cakupan: 404 untuk id yang bukan milik perusahaan/sudah terhapus (atau bill
  yang sudah ditutup); 403 bila kasir meminta slip transaksi cabang lain.


## Rilis: Sebaran transaksi per jam di laporan penjualan

🟢 **BARU** — tab Laporan → Penjualan.

**Sudah di-merge ke production.**

*(Belum di-merge ke production.)*

**Sudah dikerjakan di mobile:** `mohteja/kakarut-mobile` PR #12 (`SebaranJam` +
`GrafikTransaksiPerJam` di `lib/features/operasional/grafik_per_jam.dart`).
Entri ini tetap ditulis sebagai acuan kontraknya.

### 🟢 BARU — `per_jam` pada `GET /api/laporan`

```jsonc
"per_jam": [
  { "jam": 11, "jumlah": 8,  "omzet": 240000 },
  { "jam": 12, "jumlah": 12, "omzet": 360000 },
  { "jam": 13, "jumlah": 0,  "omzet": 0      },  // ← jeda, dan ia SENGAJA ada
  { "jam": 14, "jumlah": 5,  "omzet": 150000 }
]
```

Aditif — tak ada medan yang hilang atau berganti arti. Klien lama tetap jalan.

**Empat hal yang menentukan benar/salahnya saat dipakai:**

- **Jam kosong DI TENGAH ikut, bernilai nol — jangan disaring.** Naluri "buat
  apa menggambar batang kosong" merusak grafiknya: warung yang ramai jam 12
  lalu sepi sampai jam 17 akan tergambar dua batang bersebelahan, dan bentuk
  harinya berbohong. Jam kosong di kedua UJUNG sudah dipangkas server, jadi
  deret ini memang mulai dari jam transaksi pertama dan berhenti di yang
  terakhir.

- **`jam` sudah dihitung di ZONA PERUSAHAAN** (`companies.timezone`, bawaan
  `Asia/Jakarta`) — bukan UTC dan bukan zona perangkat. Jangan menggesernya
  lagi di klien: server berjalan UTC, dan menambahkan tujuh jam di sisi mobile
  akan menggeser seluruh grafik untuk kedua kalinya.

- **`omzet` itu `SUM(sales.subtotal)`, jadi sudah BERSIH dari refund** — sama
  seperti `omzet` di tingkat laporan. Jangan menguranginya lagi dengan
  `total_refund`.

- **`jumlah` memakai saringan yang sama dengan kartu "Transaksi"**, jadi
  jumlah seluruh batang dijamin sama dengan `jumlah_transaksi`. Kalau di layar
  keduanya berbeda, itu bug klien, bukan bug data.

**Nilai kosong punya DUA arti yang sama-sama berarti "jangan gambar":** server
lama yang belum mengirim medannya, dan rentang tanggal tanpa transaksi sama
sekali. Keduanya `[]`.

⚠️ **Bila digambar sebagai grafik:** cacah transaksi yang jadi batangnya,
bukan omzet. Satu nota Rp 2 juta tidak membuat jam 14 jadi "jam sibuk", dan
pemilik yang mengatur jadwal karyawan menghitung orang yang datang. Omzet per
jam tetap berguna, tapi sebagai keterangan — bukan sumbu kedua di grafik yang
sama, sebab dua skala berbeda yang ditumpuk akan dibaca seolah sebanding.


## Rilis: Lama pengerjaan pesanan — per sajian, per transaksi, dan rekapnya

🟢 **BARU** — papan pesanan (`pesanan_page.dart`), riwayat transaksi, dan tab
Laporan bila mobile menampilkannya.

**Sudah di-merge ke production.**

Tiga medan baru, semuanya ADITIF — tak ada medan yang hilang atau berganti arti,
jadi klien lama tetap jalan tanpa perubahan.

### 🟢 BARU — `PesananItemRow.masuk_pada` & `durasi_detik`

`masuk_pada` (ISO) adalah kapan **baris itu** masuk dapur, bukan kapan kartunya
dibuat. Bedanya penting untuk open bill: satu bill hidup berjam-jam dan
pesanannya datang bergelombang, jadi ronde kedua pukul 21.00 pada bill yang
dibuka pukul 19.00 dihitung sejak 21.00.

`durasi_detik` adalah lama pengerjaan baris itu, **`null` selama belum ada
hasilnya** — masih dikerjakan, batal, atau selesai tanpa waktu (data lama).
Jangan menampilkannya sebagai `0`: nol berarti "keluar seketika", dan itu justru
membuat sajian yang lupa ditandai terlihat paling cepat.

Dihitung SERVER, bukan klien. Papan dapur terbuka di beberapa perangkat yang
jamnya bisa berbeda; angka yang sama harus terbaca sama di semua layar.

### 🟢 BARU — `PesananRow.durasi_detik` (per kartu)

Lama SELURUH pesanan rampung. **Bukan jumlah durasi tiap baris** — dapur
mengerjakan beberapa sajian sekaligus, dan menjumlahkannya melaporkan penantian
yang tak pernah terjadi. Yang benar: baris paling awal masuk → baris paling
akhir keluar.

Baris `batal` diabaikan sepenuhnya: ia tak menahan kartu jadi rampung dan tak
ikut menentukan kapan mulai atau selesai. Kartu yang SELURUH barisnya batal
bernilai `null`.

Aturannya ada di `@kakarut/shared` (`durasiPesananDetik`, `ringkasPesanan`) dan
dipakai server maupun web. Kalau mobile menghitungnya sendiri, salinan itulah
yang kelak menyimpang.

### 🟢 BARU — `RiwayatTransaksiRow.pesanan_durasi_detik` & `pesanan_selesai_pada`

Lama seluruh pesanan satu transaksi rampung, dan kapan sajian terakhir ditandai
selesai (ISO). Keduanya `null` bila masih ada baris yang dikerjakan, bila
seluruh barisnya batal, atau bila dapur tak pernah menandai apa pun.

### 🟢 BARU — `GET /api/laporan/durasi-pesanan` (owner/admin)

Parameter `?dari=&sampai=&branch_id=` sama seperti laporan lain. Memulangkan
`LaporanDurasiPesanan`: rata-rata seluruh sajian, rincian per menu (rata-rata,
**median**, tercepat, terlama), dan 200 penyelesaian terakhir lengkap dengan
**siapa yang menandai selesai**.

Median ikut dibawa karena rata-rata sendirian menyesatkan di dapur: satu sajian
yang lupa ditandai sampai tutup toko menarik rata-rata naik berjam-jam,
sementara median tetap menggambarkan hari yang sebenarnya. Tampilkan keduanya
berdampingan — bila berjauhan, yang salah biasanya pencatatannya, bukan dapurnya.

### ⚪️ INFO — migrasi `0097`, aditif

Menambah `pesanan_masuk_at` pada `sale_items` & `open_bill_items`. Baris lama
diisi dari induknya (waktu nota / waktu bill dibuka) supaya durasinya masuk akal
dan tak pernah negatif. Ketelitiannya terbatas untuk ronde kedua pada bill lama
— datanya memang tak pernah direkam.

## Rilis: Endpoint ONLINE ikut mengklaim perintah — 409 `sedang_diproses`

> Tidak ada migrasi. Tidak ada medan baru pada permintaan maupun respons sukses.
> Yang bertambah: SATU kemungkinan balasan galat baru.

🔴 **WAJIB** — layar bayar (`kasir/bayar_sheet.dart`), dan tinjau layar lain
yang mengirim `client_ref`.

**Sudah di-merge ke production.**

Tujuh jalur ONLINE — `POST /penjualan`, refund, absensi (×2), `POST /stok/opname`,
`POST /transfer-stok`, `POST /rekomendasi/menu/faktur` — sebelumnya memakai pola
SELECT-lalu-eksekusi-lalu-INSERT. Yang dijaga cuma baris ledgernya, bukan efek
sampingnya: dua permintaan ber-`client_ref` sama yang datang bersamaan sama-sama
mengeksekusi, dan yang kedua dibuang diam-diam. Ketujuhnya kini memakai klaim
atomik yang sama dengan `/sync`.

**Balasan baru yang mungkin muncul:**

```jsonc
{
  "error": "Perintah ini sedang diproses — coba lagi sebentar lagi",
  "sebab": "sedang_diproses"
}
```

dengan kode **409**.

### 🔴 Kenapa ini WAJIB, bukan sekadar perlu dicek

Kode 409 pada `POST /penjualan` DULU hanya bisa berarti satu hal: **shift ditutup
dari perangkat lain**. Aplikasi yang menganggapnya begitu akan menutup lembar
bayar dan melempar kasir ke gerbang Buka Kasir — padahal `sedang_diproses`
berarti penjualannya justru **sedang sukses**.

Akibatnya kasir mengulang seluruh pesanan, dan **di situlah transaksi dobel
lahir** — persis yang kunci idempotensi ada untuk mencegah.

**Yang harus dilakukan:** bedakan lewat `sebab`, bukan teks pesan (teksnya boleh
berubah; `sebab` kontraknya). Untuk `sedang_diproses`: pertahankan layarnya,
jangan sentuh shift, **jangan buang `client_ref`-nya**, dan minta pemakai mencoba
lagi sebentar kemudian. Kunci yang sama membuat server memutar ulang hasil yang
sudah ada.

> **Prasyarat yang mudah terlewat:** ini hanya bekerja bila `client_ref`
> DITAHAN sampai sukses. Kunci yang dibuat ulang tiap tekan tombol membuat
> seluruh pengaman ini mati tanpa satu pun galat.

---

## Rilis: `GET /api/laporan` — medan baru `total_refund` & `jumlah_refund`

> Tidak ada migrasi. Dua medan aditif; klien lama tetap jalan.

🟡 **PERLU DICEK** — layar Laporan (`operasional/laporan_page.dart`).

**Sudah di-merge ke production.**

```jsonc
{
  "omzet": 955000,
  "total_refund": 45000,   // uang yang dikembalikan atas transaksi PERIODE INI
  "jumlah_refund": 3       // cacah kejadian refund
}
```

**Kenapa ada.** `sales.subtotal` disusutkan setiap refund, jadi refund hari ini
mengurangi omzet **hari transaksinya**, bukan hari uangnya keluar laci. Itu
akrual, dan itu yang dipilih. Konsekuensinya laporan periode LAMPAU bisa terlihat
mengecil sendiri — tak ada yang salah di layar, cuma angkanya beda dari yang
diingat orang. Kedua medan ini keterangannya.

### ⚠️ `omzet` SUDAH bersih — jangan dikurangi lagi

Ini kesalahan yang lebih mahal daripada tidak menampilkannya sama sekali.
Mengurangi `total_refund` dari `omzet` di klien akan memotong **dua kali** untuk
satu pengembalian.

Omzet kotor dirakit dengan **menambah**: `omzet + total_refund`.

**Catatan tipe:** `jumlah_refund` berasal dari `COUNT` dan bisa tiba sebagai
angka pecahan lewat driver. Urai sebagai `num` lalu `.toInt()`; `as int` polos
akan melempar di runtime dan mematikan seluruh halaman laporan.

---

## Rilis: `POST /sync` mengklaim perintah sebelum mengeksekusinya

🟡 **PERLU DICEK** — antrean sinkron offline (`core/sync_queue.dart`).

**Sudah di-merge ke production.**

**Tidak ada perubahan bentuk permintaan maupun respons.** Yang bertambah hanya
SATU kemungkinan balasan baru per item, dan mobile sudah menanganinya dengan
benar tanpa perubahan kode — dijelaskan di bawah supaya tidak dikira galat.

**Apa yang salah sebelumnya.** `/sync` memakai pola SELECT → eksekusi → INSERT
`onConflictDoNothing`. Yang dijaga hanya BARIS LEDGER-nya, bukan efek sampingnya:
dua permintaan ber-`client_ref` sama yang datang bersamaan sama-sama melihat
ledger kosong, sama-sama menjalankan perintahnya, lalu yang kedua kalah di unique
index dan hasilnya dibuang diam-diam. Ledger tampak rapi satu baris;
penjualannya dua.

Jendelanya selebar seluruh eksekusi, dan justru paling lebar pada kasus
pemakaian utamanya: `/sync` menggilas batch secara **berurutan**, aplikasi
mengirim sampai 100 perintah sekali jalan, dan `receiveTimeout`-nya 30 detik.
Antrean panjang sesudah lama offline adalah kasus paling lambat sekaligus paling
sering — klien menyerah, mundur sebentar, lalu mengirim ulang batch yang sama
selagi server masih menggilas yang pertama.

**Sesudahnya.** Barisnya dipesan lebih dulu dalam satu pernyataan atomik. Yang
menang mengeksekusi; yang kalah tak pernah menyentuh eksekutornya.

**Balasan baru yang mungkin muncul per item:**

```jsonc
{
  "client_ref": "…",
  "status": "gagal",
  "kode": 409,
  "error": "Perintah ini sedang diproses — coba lagi sebentar lagi",
  "sebab": "sedang_diproses"
}
```

> 🔴 **KOREKSI (penting).** Entri ini semula menyatakan *"mobile tidak perlu
> diubah"*. **Itu keliru, dan akibatnya berat.**
>
> Benar bahwa `perintahDianggapSelesai` menggolongkannya BELUM selesai, jadi
> itemnya tetap di antrean. Yang terlewat: item itu ditandai **`gagal`**, dan
> hanya item berstatus `pending` yang ikut batch berikutnya. Perintahnya
> **tidak pernah dicoba lagi** — kasir melihat kegagalan permanen yang berbunyi
> "coba lagi sebentar lagi".
>
> Pemicunya justru kasus pemakaian utamanya: antrean panjang sesudah lama
> offline membuat klien menyerah pada `receiveTimeout`, mundur, lalu mengirim
> ulang batch yang sama selagi server masih menggilas yang pertama.
>
> **Yang harus dilakukan:** perlakukan `409` + `sebab: "sedang_diproses"`
> sebagai MASIH BERJALAN — biarkan itemnya `pending`, jangan ditandai gagal,
> jangan distempel waktu gagal. Diperbaiki di kakarut-mobile#9.

Balasan ini **sengaja tidak disimpan** ke ledger, sehingga percobaan berikutnya
tidak membaca "gagal" yang membeku.

Yang perlu ditinjau hanya **teks yang ditampilkan ke pemakai**: jangan tampilkan
`sebab: "sedang_diproses"` sebagai kegagalan yang menakutkan (mis. ikut dihitung
sebagai `kMaksItemGagal`) — ia keadaan sementara yang beres sendiri.

> **Pembaruan:** batas itu sudah tidak berlaku. Jalur ONLINE
> (`POST /penjualan` dkk) kini memakai klaim atomik yang sama — lihat entri
> **"Endpoint ONLINE ikut mengklaim…"** di atas, yang berisi 🔴 WAJIB untuk
> layar bayar.

---

## Rilis: BEP kini menghitung margin SESUDAH diskon

🟡 **PERLU DICEK** — tab **BEP** di layar Laporan (`laporan_page.dart`, `_TabBep`).

**Sudah di-merge ke production.**

**Tidak ada perubahan bentuk respons** — tak ada medan baru, tak ada medan
hilang, jadi mobile **tidak perlu perubahan kode**. Yang berubah **ANGKANYA**,
untuk perusahaan yang memberi diskon.

**Apa yang salah sebelumnya.** `GET /api/laporan/bep` menyusun margin kontribusi
dari omzet **KOTOR** baris nota (`harga_satuan × porsi`). Potongan yang
benar-benar diberikan kasir hidup di tingkat **nota** (`sales.diskon`) dan tak
pernah ikut dihitung.

Arah salahnya yang berbahaya: margin tampak lebih besar → BEP menjawab lebih
**KECIL**. Layar yang tugasnya menjawab "berapa porsi supaya tidak rugi" justru
jadi yang paling optimistis. Rumah makan yang rutin memberi diskon 10% dengan
margin 40% melihat kebutuhan porsinya meleset seperempat.

Ia juga membuat dua layar berselisih atas pertanyaan yang sama: `GET /laporan`
sudah memakai `omzet − diskon − HPP` untuk `estimasi_profit`, sementara BEP
memakai `omzet − HPP`.

**Sesudahnya.** Rumusnya disamakan:

```
rata_margin_kontribusi = (Σ subtotal − Σ diskon − Σ total_hpp) ÷ Σ porsi ditagih
rata_harga_jual        = (Σ subtotal − Σ diskon) ÷ Σ porsi ditagih
```

PB1 sengaja **tidak** dikurangkan — ia titipan pajak yang diteruskan ke negara,
bukan pendapatan, dan `subtotal` memang belum memuatnya.

**Akibat yang terlihat di mobile:** `rata_margin_kontribusi` dan
`rata_harga_jual` turun, sementara `porsi_untuk_bep`, `omzet_untuk_bep`, dan
`porsi_per_hari_30` **naik** — untuk perusahaan tanpa diskon, angkanya tidak
berubah sama sekali. Yang perlu ditinjau hanyalah teks penjelas di layar bila ada
yang menyebut angka itu "sebelum diskon" atau semacamnya.

---

## Rilis: "Kas seharusnya" di `/shift/pantau` kini milik SHIFT, bukan milik hari ini

🔴 **WAJIB** — layar Operasional Cabang (`operasional_cabang_page.dart`) dan
kartu ringkas di beranda (`dashboard_page.dart`), keduanya membaca `kas_sistem`
dari `GET /api/shift/pantau`.

**Sudah di-merge ke production.**

**Nilai `kas_sistem` BERUBAH** untuk cabang yang menjalankan lebih dari satu
shift dalam sehari. Tidak ada perubahan bentuk yang merusak — yang ada hanya
satu medan tambahan — tetapi ANGKANYA berbeda, jadi layar yang menampilkannya
perlu ditinjau.

**Apa yang salah sebelumnya.** `/shift/pantau` menghitung
`kas_sistem = modal_awal + penjualan tunai SEHARIAN`. `modal_awal` milik shift
yang sedang terbuka, sedangkan tunai harian bisa memuat shift-shift yang sudah
ditutup — dua jendela berbeda dijumlahkan jadi satu angka.

Akibatnya di cabang bershift dua (pagi lalu sore, alur biasa): begitu kasir sore
membuka laci, "Kas seharusnya" ikut memuat seluruh tunai shift pagi — uang yang
sudah dihitung, dicocokkan, dan **diangkat dari laci** saat tutup kasir. Owner
membaca kekurangan sebesar omzet tunai satu shift penuh, di layar yang justru
dipakai memantau kejujuran kas. Dua selisih lain dari sumbu yang sama: refund
atas penjualan HARI SEBELUMNYA mengambil uang dari laci hari ini tanpa terlihat,
dan shift yang melewati tengah malam kehilangan penjualan sebelum pukul 00:00.

**Sesudahnya.** `kas_sistem = modal_awal + penjualan_tunai_shift`, dihitung
lewat jendela shift yang sama dengan `GET /shift/aktif`, detail shift,
`GET /shift/selisih`, dan `POST /shift/tutup`. Empat layar yang menyebut "kas
seharusnya" kini tak bisa lagi berselisih.

**Medan baru di `ShiftPantauRow`:**

```jsonc
{
  // penjualan tunai SHIFT yang sedang terbuka saja; null bila kasir tutup.
  // Refund yang uangnya keluar pada shift ini sudah dikurangkan.
  "penjualan_tunai_shift": 21000
}
```

Dart: `penjualanTunaiShift: j['penjualan_tunai_shift'] as num?` — nullable, dan
`null` berarti "tidak ada shift terbuka", **bukan** nol.

**Yang TIDAK berubah:** `penjualan_tunai`, `penjualan_nontunai`, dan
`jumlah_transaksi` tetap berjendela **hari ini** — judul "Rekap hari ini" tetap
benar. Yang perlu dikerjakan mobile adalah **menerangkan selisihnya**: bila
`penjualan_tunai_shift != penjualan_tunai`, tampilkan keterangan kecil di bawah
"Kas seharusnya" (web memakai: "shift ini Rp X tunai — sisanya dari shift yang
sudah ditutup"). Tanpa itu, kartunya memuat dua angka yang tidak menjumlah dan
pemakainya akan mengira ada salah hitung.

## Rilis: persen PB1 di struk cetak diturunkan dari nota, bukan dari setelan hari ini

> Tidak ada perubahan API sama sekali — tidak ada medan baru, tidak ada nilai
> yang berubah. Yang diperbaiki murni **sisi klien**: dari mana angka persen di
> sebelah nominal PB1 pada struk cetak diambil. Dicatat di sini karena
> **aplikasi mobile punya bug yang sama persis**, dan perbaikannya harus
> dikerjakan di repo mobile.

🔴 **WAJIB** — layar struk & cetak ulang (`receipt_page.dart`)

**Sudah di-merge ke production.**

**Sudah dikerjakan di mobile** — `mohteja/kakarut-mobile` PR #6, cabang
`claude/mobile-pb1-tarif-struk` (masih draft, belum di-merge ke `main`).

**Masalahnya.** Penjualan menyimpan **rupiah** PB1-nya, tidak tarifnya. Tidak
seperti diskon — `diskon_persen` memang ikut tersimpan per penjualan — PB1
tidak punya kolom tarif di `sales`. Jadi struk cetak ulang tak punya sumber sah
untuk persen di sebelah nominalnya, dan satu-satunya angka yang tersedia
(`company.pb1_rate`, setelan **hari ini**) justru yang paling mudah salah.

Dua jalan meleset, keduanya lewat tombol yang memang ada:

1. Owner mengubah tarif 10% → 11% di Pengaturan Perusahaan, lalu struk lama
   dicetak ulang dari Riwayat Transaksi. Kertasnya menulis `PB1 11%` di sebelah
   angka yang 10% dari netnya.
2. Refund sebagian: PB1-nya **diprorata** dari PB1 asal (`pb1_asal`), bukan
   dihitung ulang dari tarif — itu memang yang benar, tapi hasilnya tak harus
   sama dengan tarif mana pun.

Layar tidak pernah kena: struk di layar memang tak menampilkan persen PB1.
Yang salah hanya **kertas yang dibawa pulang tamu**, dan tak ada seorang pun di
toko yang melihatnya.

**Di mobile, jalurnya sama:**

```dart
// lib/features/kasir/receipt_page.dart:118
      pb1Rate: company?.pb1Rate,

// lib/features/printer/receipt_builder.dart:193
      'PB1${data.pb1Rate != null && data.pb1Rate! > 0 ? ' ${_angka(data.pb1Rate!)}%' : ''}',
```

Catatan: `bayar_sheet.dart:684` & `:691` memakai `auth.company?.pb1Rate` untuk
label PB1 di layar **sebelum bayar** — itu BENAR dan jangan diubah. Pada saat
itu tarif hari ini memang tarif yang sedang dipakai. Yang salah hanya struk
yang menampilkan transaksi LAMA.

**Yang dilakukan web** (silakan ditiru): tarifnya diturunkan dari angka struk
itu sendiri lalu **dibuktikan** — hanya dipakai bila `round(net × tarif/100)`
menghasilkan nominal yang sama persis; kalau tidak, `null` dan struk mencetak
`PB1` tanpa persen (sama seperti struk di layar). Fungsinya
`tarifPb1Struk(subtotal, diskon, pb1)` di `packages/shared/src/hpp.ts`, dan
kandidat tarifnya dicoba dari yang paling sederhana (bulat → 1 desimal → 2
desimal, batas 100) supaya yang tercetak adalah tarif yang paling mungkin
benar-benar disetel owner, bukan pecahan sisa pembagian balik.

---

## Rilis: `GET /api/rekomendasi` — `saran_beli` tak lagi memulangkan ekor float

> Tidak ada migrasi. Tidak ada medan baru. Yang berubah hanya NILAI `saran_beli`
> pada rentang yang selama ini tak berarti.

🟡 **PERLU DICEK** — layar yang memakai `saran_beli` sebagai penanda
"perlu dibeli"

**Sudah di-merge ke production.**

`saran_beli` dulu dihitung `Math.max(0, kebutuhan − sisa)`. Karena `kebutuhan`
dan `sisa` sama-sama jumlahan desimal (0,1 kg tiga kali = 0,30000000000000004),
bahan yang stoknya PAS bisa memulangkan angka mungil seperti `5.5e-17` — bukan
nol, tapi juga bukan kekurangan.

Sekarang nilainya memakai ambang epsilon yang sama dengan jalur faktur, jadi
kasus itu memulangkan **0**.

**Sudah dicek di `kakarut-mobile` — TIDAK ada pekerjaan mobile.** Aplikasi
memang memakainya sebagai boolean:

```dart
// lib/features/operasional/operasional_models.dart
bool get perluBeli => (saranBeli ?? 0) > 0;
```

dan `perluBeli` menggerakkan **filter default** layar Rekomendasi Beli
(`_hanyaPerluBeli = true`) serta `estimasiTotal`. Jadi di mobile akibatnya
lebih tajam daripada di web: baris hantu bukan sekadar tersorot warna, ia
benar-benar MASUK daftar belanja — dengan jumlah faktur kosong dan estimasi
Rp 0.

Perbaikannya seluruhnya di server, jadi begitu rilis ini tayang, `perluBeli`
otomatis konsisten dengan `jumlah_faktur` tanpa satu baris pun diubah di
mobile. Yang perlu dilakukan hanya memastikan tak ada layar LAIN yang
menghitung ulang kekurangan sendiri dari `kebutuhan − sisa`.

**Jaminan barunya, boleh diandalkan:** `saran_beli > 0` ⟺ `jumlah_faktur != null`.

`null` TETAP berarti "tak bisa dihitung" (omzet acuan 0), bukan "tidak perlu
beli" — bedakan keduanya seperti sebelumnya.

---

## Rilis: `GET /api/shift/:id` — medan baru `transaksi_terpotong`

> Tidak ada migrasi. Medan BARU pada respons; medan lama tak berubah.

🟡 **PERLU DICEK** — kalau aplikasi mobile menampilkan detail shift, tambahkan
pengakuan saat daftarnya dipotong.

**Sudah di-merge ke production.**

**Kenapa.** `transaksi[]` dibatasi **300 baris terbaru**, sedangkan
`jumlah_transaksi` adalah hitungan sebenarnya dari agregat tanpa batas. Pada
shift ramai keduanya berbeda, dan selisih tanpa penjelasan di layar
pertanggungjawaban kas terbaca sebagai transaksi yang **hilang**, bukan sebagai
daftar yang dipotong.

```jsonc
{
  "jumlah_transaksi": 420,        // hitungan SEBENARNYA — dipakai rekap kas
  "transaksi": [ /* 300 baris */ ],
  "transaksi_terpotong": true     // BARU: sisanya tidak dikirim
}
```

**Rekap kas TIDAK terpengaruh.** `penjualan_tunai`, `penjualan_nontunai`, dan
`jumlah_transaksi` datang dari agregat terpisah yang tak dibatasi, jadi
pemotongan daftar tak pernah menggeser angka uang. Yang berubah hanya
kejujuran tampilannya.

**Saran tampilan** (yang dipakai web): judul daftar jadi
`Transaksi (300 dari 420)` saat terpotong, plus satu baris kecil bahwa rekap
kas tetap menghitung semuanya. Menyeragamkan kedua angka jadi sama **salah** —
menurunkan `jumlah_transaksi` ke 300 membuat rekapnya berbohong.

---

## Rilis: `GET /api/penerimaan/riwayat` — saringan tanggal kini per hari WIB

> Tidak ada migrasi, tidak ada field baru, dan bentuk respons tidak berubah.
> Yang berubah adalah **baris mana yang masuk** untuk `dari`/`sampai` yang sama.

🟡 **PERLU DICEK** — kalau aplikasi mobile menampilkan riwayat penerimaan
per tanggal, jumlah barisnya bisa berbeda dari sebelumnya untuk rentang yang
sama. Yang berubah adalah server; tak ada yang perlu dikirim berbeda.

**Sudah di-merge ke production.**

**Kenapa.** `confirmed_at` disimpan sebagai `timestamptz`, sedangkan `dari`/
`sampai` adalah tanggal yang dipilih orang — dan tanggal itu selalu berarti
tanggal di zona perusahaan. Jembatannya dulu tengah malam **UTC**, yang di WIB
jatuh pukul 07:00. Akibatnya jendela sehari bergeser tujuh jam:

| Kiriman diterima | Dulu muncul di | Sekarang muncul di |
| --- | --- | --- |
| 6 Agustus 05:00 WIB | **5 Agustus** | 6 Agustus |
| 6 Agustus 10:00 WIB | 6 Agustus | 6 Agustus |
| 7 Agustus 03:00 WIB | **6 Agustus** | 7 Agustus |

Tujuh jam itu bukan jam sepi: sayur dan daging datang subuh, jadi justru
kiriman yang paling sering ditelusuri orang gudang yang tercatat di hari yang
salah. Tak ada satu pun tanda di layar bahwa itu terjadi.

**Yang perlu dicek di mobile:** kalau ada layar yang mencocokkan riwayat
penerimaan dengan laporan lain per tanggal (mis. kartu stok atau rekap
belanja), angka yang dulu "beda tipis dan dibiarkan" mungkin memang selisih
ini — sekarang keduanya sepakat. Tidak ada perubahan kode yang wajib.

**Batas atas kini eksklusif di belakang layar.** `sampai` tetap **inklusif**
dari sisi pemakai (hari itu ikut, sampai detik terakhirnya); server
menyaringnya sebagai `< awal hari berikutnya`, bukan `<= 23:59:59.999`, supaya
penerimaan yang jatuh di pecahan detik terakhir tak terbuang.

**Zona diambil dari `companies.timezone`** (bawaan `Asia/Jakarta`) — bukan dari
jam perangkat dan bukan dari UTC. Mobile tak perlu mengirim zona apa pun.

---

## Rilis: `PUT /api/bahan/:id/resep` — takaran batch ikut satu transaksi

> Tidak ada migrasi, tidak ada field wajib baru, dan respons tidak berubah.

🟡 **PERLU DICEK** — endpoint ini menerima `atur` opsional:
`{ isi?, overhead_x?, harga_beli? }`. Bila dikirim, ketiganya ditulis dalam
**transaksi yang sama** dengan komponen resepnya.

**Sudah di-merge ke production.**

**Kenapa.** Biaya per satuan bahan produksi lahir dari pasangan
`(biaya resep ÷ isi) × overhead_x`, dan pembilang/penyebutnya tersimpan di tabel
berbeda. Menyimpan komponen lewat endpoint ini lalu takarannya lewat
`PUT /api/bahan/:id` adalah dua permintaan; bila yang kedua gagal, resep BARU
sudah mendarat dengan `isi` LAMA — dan HPP setiap menu yang memakai bahan itu
ikut keliru **bagi semua orang**, tanpa tanda apa pun di layar, sampai ada yang
kebetulan menyimpan ulang.

**Yang perlu dilakukan mobile bila punya layar edit resep:** pindahkan `isi`,
`overhead_x`, dan `harga_beli` dari panggilan `PUT /api/bahan/:id` ke `atur` di
sini. Field master lain (satuan, stok minimum, lead time, foto) dan cara masak
tetap di endpointnya masing-masing — kegagalannya tidak bisa membuat angka
biaya bertentangan.

Tanpa `atur`, perilakunya persis seperti sebelumnya.

---

## Rilis: `POST /api/rekomendasi/menu/faktur` — kunci idempotensi `client_ref`

> Tidak ada migrasi, tidak ada field wajib baru, dan respons tidak berubah.

🟢 **BARU** — endpoint ini menerima `client_ref` (uuid v4) dan `device_id`
opsional. Kiriman ulang dengan `client_ref` yang sama memulangkan hasil pertama
apa adanya — `rencana_id`, `nomor_permintaan`, dan seluruh id faktur identik —
tanpa menerbitkan satu set faktur produksi/beli kedua.

**Sudah di-merge ke production.**

**Kenapa ini penting khusus di sini.** Layar "Tambah Stok dari Menu" memanggil
DUA endpoint berurutan dalam satu tombol:

1. `POST /api/rekomendasi/menu/faktur` → faktur produksi + beli
2. `POST /api/perlengkapan/permintaan-otomatis?branch_id=…&rencana_id=…`

Yang kedua menaut dirinya ke `rencana_id` hasil yang pertama, jadi urutannya tak
bisa dibalik. Begitu (2) gagal, (1) SUDAH menerbitkan fakturnya — tapi tombolnya
memantulkan galat seolah tak terjadi apa-apa. Tekan lagi tanpa kunci = gudang
menerima dua work-order untuk satu kebutuhan.

**Yang harus dilakukan mobile bila membawa layar ini:** buat `client_ref` sekali
per PENGIRIMAN dan **pegang terus melewati kegagalan**; cabut hanya setelah
SELURUH rantai (kedua panggilan) sukses. Kunci baru per percobaan justru
menghidupkan lagi bug yang ditutup.

Tanpa `client_ref` perilakunya persis seperti sebelumnya, jadi klien yang belum
mengirimkannya tidak berubah — tapi juga tidak terlindungi.

---

## Rilis: `POST /api/transfer-stok` — kunci idempotensi `client_ref`

**Sudah di-merge ke production.**

> Tidak ada migrasi, tidak ada field wajib baru, dan respons tidak berubah.
> **Tambahan murni** — klien yang tak mengirim `client_ref` berperilaku persis
> seperti sebelumnya.

### 🟢 AMAN — tapi tim mobile sebaiknya ikut mengirimnya

`POST /api/transfer-stok` kini menerima `client_ref` (UUID v4) dan `device_id`
opsional, memakai ledger idempotensi **yang sama** dengan `POST /penjualan` dan
`POST /stok/opname`. Kiriman ulang dengan `client_ref` yang sama memulangkan
hasil identik (`faktur_id` & `nomor` TF- yang sama, tetap **201**) tanpa
membuat faktur kedua.

Kenapa ini penting justru di endpoint ini: ia **membuat faktur sekaligus
memindahkan stok keluar dari Central Kitchen**. Penggandaan bukan sekadar baris
kembar — stoknya keluar dua kali, dan cabang menerima dua kiriman yang sama.
Masalahnya bukan klik ganda (tombol sudah dimatikan selama pending) melainkan
jaringan yang putus SESUDAH server menulis tapi SEBELUM balasannya sampai; di
Chromium bahkan terukur browser mengulang POST-nya sendiri saat koneksi
keep-alive yang dipakai ulang ditutup server.

**Aturan pemakaian kuncinya** — sama seperti di penjualan/opname: satu UUID per
PENGIRIMAN, dibuat saat kiriman pertama dan **dicabut begitu sukses**. Kunci
yang tak pernah dicabut membuat pengiriman berikutnya dengan bahan & qty yang
kebetulan sama dianggap ulangan, lalu diam-diam tak terjadi.

---

## Rilis: `POST /api/bahan/import` — kolom yang tak dikirim tak lagi ditimpa

> Sudah di-merge ke production. Tidak ada migrasi, tidak ada field baru, dan
> respons tidak berubah. Yang berubah adalah **arti dari field yang absen**.

### 🟡 PERLU DICEK — kirim hanya field yang memang mau diubah

Dulu tiap field yang tak ada di badan permintaan diisi nilai bawaan oleh
validator, lalu mode `"perbarui"` menuliskannya ke bahan yang cocok. Kiriman
`{"nama":"Air Mineral","harga_beli":51000}` karena itu **ikut** menimpa
`isi`→1, `satuan`→`"pcs"`, `kategori`→`"lain"`, `kemasan`→`false`,
`stok_minimum`→0 pada bahan itu — tanpa pesan apa pun. Bahan yang dibeli per
dus (`isi: 24`) berubah jadi `isi: 1`, dan HPP tiap menu yang memakainya
melonjak 24× lipat.

Sekarang:

| Field pada badan permintaan | Bahan LAMA (`perbarui`) | Bahan BARU |
| --- | --- | --- |
| dikirim (termasuk `false`, `0`, `null`) | ditulis | ditulis |
| **tidak** dikirim | **dibiarkan apa adanya** | dipakai nilai bawaan |

Yang perlu dicek bila mobile memakai endpoint ini:

- **Mau MENGOSONGKAN sesuatu?** Kirim nilainya secara eksplisit — `"kemasan":
  false`, `"stok_minimum": 0`, `"catatan": null`. Menghilangkan kuncinya kini
  berarti "jangan sentuh", bukan "kosongkan".
- **Mau memperbarui sebagian?** Sekarang cukup kirim `nama` + field yang
  berubah. Tak perlu lagi mengirim ulang seluruh field hanya untuk menjaga
  nilainya.
- `isi: 0` tetap ditolak **400** (`isi` adalah pembagi harga). Klien yang dulu
  menjepit nilai tak masuk akal ke angka kecil supaya lolos validasi sebaiknya
  berhenti — lebih baik gagal terang-terangan daripada harga per satuan yang
  salah empat digit.

---

## Rilis: `POST /api/stok/opname` menerima `client_ref`

> Sudah di-merge ke production. Tidak ada migrasi dan tidak ada field baru pada
> respons — yang bertambah hanya dua field OPSIONAL pada badan permintaan.

### 🟢 BARU — kirim `client_ref` supaya retry tak melahirkan sesi opname kembar

Ledger idempotensinya SAMA dengan yang sudah kalian pakai di `POST
/api/penjualan` dan `/api/sync`: kunci `(company_id, client_ref)`. Kiriman ulang
dengan `client_ref` yang sama memulangkan **hasil pertama apa adanya** —
`201` dengan `session_id` yang sama — tanpa membuat sesi baru.

```jsonc
{ "branch_id": "…", "client_ref": "<uuid v4>", "device_id": "…",
  "items": [{ "ingredient_id": "…", "qty": 7 }] }
```

Kosong/absen → diabaikan; klien yang belum mengirimnya tak berubah perilakunya.

**Kenapa perlu meski stoknya tak ikut salah:** opname adalah baseline **mutlak**,
bukan selisih, jadi dua sesi kembar mendarat di angka yang sama. Yang rusak
jejaknya — Riwayat Opname memuat dua sesi identik, dan owner harus meng-ACC dua
kali untuk satu penghitungan. Di layar yang justru dipakai memeriksa kejujuran
stok, riwayat kembar itu sendiri jadi pertanyaan.

**Aturan pemakaiannya — satu `client_ref` = satu penghitungan:**

| Kejadian | Kunci |
| --- | --- |
| Simpan pertama | terbitkan UUID v4 baru |
| Percobaan ulang karena gagal/putus | **kunci yang SAMA** |
| Simpan berhasil, lalu menghitung lokasi/produk lain | UUID **baru** |

Baris terakhir yang paling gampang terlewat: memakai ulang kunci lama untuk
penghitungan baru membuat server memulangkan hasil lama, dan hitungan barunya
hilang tanpa galat.

---

## Rilis: `PUT /open-bill/:id` menolak bill yang sudah ditutup

> Sudah di-merge ke production. **Tidak ada migrasi dan tidak ada field baru** —
> yang bertambah hanya satu kode galat pada satu endpoint. Tapi ini menutup
> jalur di mana pesanan tamu bisa hilang tanpa satu pun galat muncul di layar.

### 🔴 WAJIB — 409 `bill_sudah_ditutup` harus ditangani, jangan dianggap sukses

Sebuah open bill berakhir dengan dua cara, dan keduanya mengisi `closed_at`:

| Cara | `closed_at` | `sale_id` |
| --- | --- | --- |
| Dibayar (`POST /api/penjualan` dengan `open_bill_id`) | terisi | terisi |
| Dibatalkan (`DELETE /api/open-bill/:id`) | terisi | tetap `null` |

`GET /api/open-bill/:id`, `GET /api/open-bill`, `DELETE`, dan checkout
semuanya sudah menghormati itu sejak dulu. **`PUT` tidak.** Ia hanya memeriksa
"bill-nya ada" dan "satu perusahaan", lalu menulis.

Akibatnya, pada bill yang sudah ditutup:

- bill **DIBAYAR** → barisnya sudah tersalin ke `sale_items`, jadi tambahan
  yang ditulis lewat `PUT` **tak pernah ditagih** dan tak muncul di kartu
  penjualan mana pun;
- bill **DIBATALKAN** → baris berstatus hidup masuk ke bill yang tak akan
  ditagih siapa pun;
- dan di **kedua** kasus jawabannya **HTTP 200 dengan badan `null`** — karena
  `loadDetail` menyaring bill tertutup. Untuk tipe yang dideklarasikan
  `OpenBillDetail`, itu bukan sekadar aneh: klien membacanya sebagai sukses
  lalu mengosongkan keranjang.

Ini bukan kasus teoretis. Layar kasir memegang bill di memori (`editingBillId`
di web, padanannya di mobile), jadi perangkat kedua yang membayar atau
membatalkan bill itu **tidak terlihat** olehnya — tombol "Perbarui Bill" masih
bisa ditekan.

Sekarang `PUT` menolaknya:

```json
{
  "error": "Bill ini sudah dibayar — pesanan tambahan harus dibuat sebagai transaksi baru.",
  "kode": "bill_sudah_ditutup",
  "sudah_dibayar": true
}
```

**Yang perlu dikerjakan mobile:**

1. Tangani **409** ber-`kode` `bill_sudah_ditutup` pada `PUT /api/open-bill/:id`.
2. Baca `sudah_dibayar` (boolean), **jangan** menyimpulkannya dari teks `error`
   — langkah lanjutannya berlawanan: `true` → tamu sudah bayar, pesanan ini
   harus jadi **transaksi baru**; `false` → bill-nya dibatalkan, pesanan ini
   harus jadi **bill baru**.
3. **Jangan mengosongkan keranjang** saat menerima galat ini. Isinya justru
   satu-satunya salinan pesanan yang tersisa; kosongkan hanya setelah kasir
   menyimpannya ulang.
4. Kalau selama ini kalian memakai 200 sebagai penanda sukses tanpa memeriksa
   badannya, periksa juga di layar lain: `PUT` ini dulu bisa memulangkan
   `null` untuk tipe non-nullable.

⚪️ **INFO** — 409 dipilih, bukan 404, justru karena bill-nya masih tampil di
layar kasir. "Tidak ditemukan" akan terbaca seperti kerusakan sistem, padahal
yang terjadi adalah tamunya sudah selesai.

### 🟡 PERLU DICEK — `PUT /api/open-bill/:id` kini **perbarui-sebagian** untuk metadata

Empat kolom bill — `meja_id`, `customer_nama`, `customer_wa`, `catatan` —
sekarang mengikuti aturan **kunci yang tidak dikirim tidak disentuh**. `null`
eksplisit tetap berarti "kosongkan". `items[]` **tidak** ikut aturan ini: ia
tetap daftar penuh.

Sebelumnya keempatnya ditimpa tanpa syarat, jadi setiap `PUT` menghapus apa pun
yang tak ikut dikirim — walau klien pengirimnya tak tahu-menahu soal kolom itu:

- **`catatan` bill** tayang di kartu papan dapur, tapi layar kasir web tak
  pernah mengirimnya. Catatan "tamu alergi udang" yang **kalian** tulis dari
  mobile lenyap dari layar dapur begitu kasir web menambah satu pesanan lagi.
- **`meja_id`** yang dihilangkan MELEPAS bill dari mejanya. Mejanya lalu
  terlihat kosong, orang membuka bill kedua di sana, dan aturan "satu meja
  dine-in = satu bill" bocor. Bill yang terlepas itu justru yang paling mungkin
  tertinggal tak tertagih saat tamunya pulang.

**Yang perlu dikerjakan mobile — periksa badan `PUT` kalian:**

| Kolomnya dikelola layar ini? | Kirim |
| --- | --- |
| Ya, ada isinya | nilainya |
| Ya, kasir mengosongkannya | **`null`** — jangan hilangkan kuncinya |
| Tidak dikelola layar ini | **jangan kirim** |

Yang paling gampang terlewat adalah baris kedua: kalau kalian memakai pola
"hilangkan saat kosong", menghapus nama tamu tak akan tersimpan lagi. (Web
punya cacat ini dan sudah diperbaiki di sisi web pada rilis yang sama.)

Aturan ini tidak berlaku untuk `POST /api/open-bill` — di sana kunci yang absen
memang berarti "kosong", karena tak ada nilai lama yang bisa dilestarikan.

### 🟡 PERLU DICEK — bill yang dibuka kembali bisa pulang tanpa meja

Membatalkan bill lalu mengembalikan satu barisnya ke antrean dari papan
**menghidupkan bill itu lagi** — itu lama dan tetap. Yang baru: kalau sementara
bill itu tertutup mejanya sudah dipakai bill lain, bill yang dibuka kembali
sekarang **dilepas dari mejanya** (`meja_id` dan `meja_label` jadi `null`).

Kenapa: `POST /api/open-bill` dan `PUT /api/open-bill/:id` sama-sama mengunci
baris meja (`SELECT … FOR UPDATE`) untuk menegakkan "satu meja dine-in = satu
bill", tapi keduanya hanya menghitung bill yang belum tertutup. Pembukaan
kembali tak lewat sana, jadi meja itu bisa berakhir dengan DUA bill hidup —
dan risikonya persis yang aturan itu cegah: satu bill tertinggal tak tertagih
saat tamunya pulang.

**Yang perlu dikerjakan mobile:**

- Layar yang menampilkan bill jangan berasumsi `meja_id` selalu terisi setelah
  sebuah bill dibuka kembali. Tampilkan "tanpa meja" apa adanya, jangan jatuh
  ke label meja lama yang di-cache.
- Alasannya bisa dibaca di `GET /api/pesanan/open_bill/:id/log` — barisnya
  berbunyi "Dibuka kembali & dilepas dari <meja> …".
- Memasang ulang mejanya lewat `PUT /api/open-bill/:id`; kalau meja itu masih
  terisi, jawabannya tetap **409 `meja_sudah_ada_bill`** seperti biasa.

Hanya untuk meja `dine_in`, hanya pada transisi tertutup → terbuka, dan hanya
bila memang ada bentrok. Pembukaan biasa mempertahankan mejanya seperti dulu.

---

## Rilis: koreksi panduan — badge "diubah setelah transaksi" salah kaprah

> Sudah di-merge ke production. **Tidak ada perubahan API**: tak ada migrasi, tak
> ada field baru, tak ada perilaku server yang berubah. Yang keliru adalah
> PANDUAN yang kami tulis di changelog ini sendiri — dan kekeliruan itu sudah
> melahirkan badge yang menuduh orang di sisi web. Kalau kalian membangun
> badge-nya dari panduan itu, layar kalian punya cacat yang sama.

### 🟡 PERLU DICEK — `sajian_takeaway == is_dine_in` BUKAN bukti ada yang mengubahnya

Yang dulu kami tulis di entri "`RiwayatTransaksiRow.sajian_takeaway`":

> Penandanya **lahir sesuai pembukuannya** (`sajian_takeaway = !is_dine_in`),
> sehingga `sajian_takeaway == is_dine_in` berarti memang ada yang mengubahnya —
> itu sinyal untuk badge "diubah setelah transaksi".

**Premis kalimat itu tidak benar,** dan sudah tidak benar sejak penanda per baris
dirilis. `POST /api/penjualan` MEWARISI penanda 🥡 dari baris open bill asalnya:

```
sajian_takeaway = penanda_baris_bill || !is_dine_in
```

Jadi sebuah baris bisa **LAHIR** dengan `sajian_takeaway == is_dine_in`:

| kejadian | `is_dine_in` | `sajian_takeaway` | ada yang mengubah sesudah dibayar? |
| --- | --- | --- | --- |
| dapur menandai 🥡 di bill, kasir menagih tanpa `dine_in_override` | `true` | `true` | **tidak** — begitu lahirnya |
| papan membalik baris pada penjualan yang sudah dibayar | `true` | `true` | ya |

Kedua baris itu **tidak bisa dibedakan** dari `sale_items`. Baris pertama justru
alur yang paling sering dipakai, jadi badge "diubah setelah transaksi" menuduh
transaksi biasa — dan tuduhan yang salah sesering itu ikut menenggelamkan
tuduhan yang benar.

**Yang perlu dilakukan:** kondisinya boleh tetap dipakai — `sajian_takeaway ==
is_dine_in` memang berarti nota dan piring bercerita beda, dan pada penjualan
lunas kemasannya sudah masuk HPP dan keluar dari stok. Yang harus diganti adalah
**kalimatnya**: jangan menyebut *kapan* bedanya muncul. Web kini memakai
**"penyajian beda dari nota"**; layar Riwayat Transaksi di web sudah lebih dulu
memakai bentuk yang jujur (`"disajikan 🥡 bawa pulang"` / `"disajikan 🍽 di
tempat"`, dan `"N dari M 🥡 dibungkus"` untuk nota campur).

Kalimat lama yang sama juga muncul di entri-entri lawas dokumen ini dan di
`docs/mobile/HANDOFF-MEJA-DAN-PESANAN.md`. Entri lama sengaja **tidak** kami
sunting — ia catatan rilis, bukan acuan. Acuan yang berlaku adalah
`docs/API-CONTRACT.md`, yang blok pisah-porsinya sudah ditulis ulang dan kini
memuat aturan pewarisan ini lengkap dengan akibat biayanya.

---

## Rilis: Sajian batal tidak ditagih + refund sebagian per sajian

> Sudah di-merge ke production. **Ada migrasi DB** (`0093`, seluruhnya aditif:
> `sale_refunds`, `sale_items.qty_refund`, `sales.subtotal_asal/diskon_asal/
> pb1_asal/refund_total`).

### 🔴 WAJIB — baris bill berstatus `batal` **tidak boleh ditagih**

`OpenBillItemDto` bertambah `pesanan_status: PesananStatus`. Baris yang dapur
tandai `batal` **tak jadi dibuat** — di lapangan sebabnya bahannya ternyata
habis — jadi pembeli tidak boleh membayarnya.

Barisnya **tetap harus ikut** di `PUT /open-bill/:id` (menghilangkannya ditolak
server, dan jejak pembatalannya ikut lenyap), tapi **keluar** dari subtotal,
struk, dan payload `POST /penjualan`. Pisahkan dua daftar: satu utuh untuk PUT,
satu tersaring untuk uang. Server versi lama tidak mengirim field ini —
perlakukan `null` sebagai "normal", jangan sampai seluruh bill mendadak gratis.

Sudah dikerjakan di klien Flutter (`CartState.linesTagih`).

### 🔴 WAJIB — kirim `client_ref` pada refund, dan PAKAI ULANG saat mencoba lagi

Refund yang terkirim dua kali **mengembalikan uang dua kali**. Pagar "melebihi
sisa porsi" tidak menolong: selama masih ada porsi tersisa, permintaan kedua sah
menurut aturan dan langsung dijalankan.

Buat kuncinya **sekali** saat tombol pertama ditekan, lalu pakai kunci yang sama
di tiap percobaan. Membuat kunci baru tiap percobaan sama saja dengan tidak
mengirimnya — justru percobaan KEDUA-lah yang harus membawa kunci yang sama.
Sudah dikerjakan di klien Flutter (`_RefundSheetState._clientRef`).

### 🟢 BARU — `POST /api/penjualan/:id/refund` (kasir boleh)

Untuk transaksi yang **sudah dibayar** lalu ketahuan bahannya habis. Kasir boleh
melakukannya sendiri — pembelinya sedang berdiri di depan kasir — dan tiap
refund menyimpan siapa, kapan, berapa, serta alasannya.

Req `{ alasan?, items: [{ sale_item_id, qty }] }` → res `{ ok, nominal,
total_lama, total_baru }`. Rincian lengkap di `docs/API-CONTRACT.md` §7.

### 🔴 WAJIB — layar yang menampilkan `GET /api/penjualan/:id` harus memakai `qty − qty_refund`

Ini bagian yang paling mudah terlewat. `sale_items.qty` **tidak** dikurangi saat
refund (berapa yang dipesan dan berapa yang dikembalikan adalah dua fakta
berbeda), dan `line_total` juga masih nilai asal. Sementara itu
`sales.subtotal/total` **sudah** menyusut.

Artinya: layar yang masih menjumlahkan `line_total` akan menampilkan struk yang
bertentangan dengan totalnya sendiri. Hitung ulang dari
`harga_satuan × (qty − qty_refund)`, dan tampilkan porsi yang dikembalikan
sebagai keterangan supaya pembeli bisa mencocokkan dengan struk lamanya.

Juga: `nominal` **bukan** `harga_satuan × qty` — bagian diskon & PB1 milik porsi
itu ikut kembali. Jangan menghitungnya sendiri.

### 🔴 WAJIB — papan pesanan: `PesananItemRow.qty` kini porsi yang DITAGIH

`GET /api/pesanan` → tiap `items[]` bertambah **`qty_refund: number`**, dan
**`qty` sudah dikurangi olehnya** (`qty − qty_refund`, minimal 0). Untuk baris
open bill `qty_refund` selalu `0` — billnya belum dibayar, jadi belum ada uang
yang bisa dikembalikan.

Papan ini lembar perintah dapur. Sajian yang uangnya sudah dikembalikan tak
jadi dibuat — bahannya habis, itu justru sebab refundnya — jadi menampilkan
porsi mentahnya menyuruh dapur memasak sesuatu yang sudah dibatalkan dan tidak
dibayar siapa pun.

Yang perlu dikerjakan mobile: **jangan** menghitung ulang `qty` dari sumber
lain, dan tampilkan keterangan bila `qty_refund > 0` — kalau tidak, angka yang
menyusut sendiri akan terbaca seperti kesalahan sistem. Web menuliskannya
`↩ N porsi dikembalikan — jangan dibuat`, dan mencoret baris yang `qty`-nya
tinggal 0. Status barisnya sengaja TIDAK ikut berubah jadi `batal`: status
adalah catatan dapur, bukan turunan uang.

Sudah dikerjakan di klien Flutter (`PesananItem.qtyRefund` + `habisRefund`).

### 🟡 PERLU DICEK — struk termal: baris "Sudah dikembalikan"

`ReceiptData` (di `@kakarut/shared`, dipakai bersama untuk ESC/POS) bertambah
`refundTotal?: number | null`. Bila > 0, satu baris `Sudah dikembalikan`
dicetak PERSIS SESUDAH `TOTAL`; bila 0/null/undefined barisnya tak ada sama
sekali, jadi struk lama tak berubah.

Kalau mobile merakit `ReceiptData` sendiri, isi field ini dari
`sales.refund_total`. Tanpa itu, cetak ulang sesudah refund hanya menampilkan
porsi & total yang lebih kecil dari struk asli di tangan pembeli — dua kertas
berbeda angka, tak satu pun menjelaskan sebabnya. Cetak ulang justru dipakai
saat ada perselisihan.

Sudah dikerjakan di klien Flutter (`ReceiptData.refundTotal` diisi dari
`sale.refundTotal`, berikut `qtyDitagih`/`lineTotalDitagih` per baris).

### ⚪️ INFO — laporan & rekap shift kini sadar refund

Tidak ada perubahan bentuk respons; hanya **angkanya** yang kini benar sesudah
ada refund. Kalau mobile pernah menghitung ulang salah satu dari ini sendiri
dari data mentah, samakan sekarang:

- `GET /laporan` (`item_terjual[]`) dan `GET /laporan/menu-laris` menghitung
  porsi sebagai `qty − qty_refund`, omzetnya `harga_satuan ×` porsi itu. Dulu
  memakai `qty`/`line_total` mentah, sehingga rincian per menu berselisih dengan
  `omzet` di respons yang sama persis sebesar refundnya — dan menu yang bahannya
  habis justru naik peringkat "terlaris".
- `GET /laporan/bep` ikut memakai porsi & HPP yang ditagih.
- `GET /shift/aktif` & `GET /shift/:id`: refund dihitung pada shift **tempat
  uangnya keluar laci**, bukan shift transaksi aslinya. Rekap shift yang sudah
  ditutup tidak lagi bergeser sendiri ketika transaksinya direfund berhari-hari
  kemudian. Untuk refund pada shift yang sama, angkanya tidak berubah.

---

## Rilis: Terima barang hanya lewat Penerimaan + jejak "diterima oleh siapa"

> Sudah di-merge ke production. Tidak ada migrasi DB.

### 🔴 WAJIB — `POST /{mod}/tahap` dengan `ke:"dikonfirmasi"` kini **409** untuk kiriman beralamat cabang

Selama ini ada dua jalan menutup satu kiriman: tombol Terima di Penerimaan
Barang, dan "Ubah Tahap" langsung ke `dikonfirmasi`. Jalan kedua memasukkan stok
**tanpa** ada orang di cabang yang benar-benar memegang barangnya. Saat
kirimannya kurang atau rusak, pembukuan berkata "diterima" sementara tak ada
satu nama pun yang bisa ditanya.

Sekarang satu pintu saja. Baris yang punya `tujuan_branch_id` (termasuk
`tujuan_branch_id` yang baru ikut dikirim di permintaan yang sama, supaya
"pindahkan sekaligus konfirmasi" tak menyelinap lewat) ditolak dengan **409**:

> Kiriman beralamat ke cabang tidak bisa dikonfirmasi dari sini — barangnya
> harus DITERIMA di menu Penerimaan Barang oleh orang di cabang tujuan

Aturannya persis sama dengan `POST /{mod}/konfirmasi/:fakturId`, yang sudah
menolak dengan 409 sejak rilis sebelumnya.

**Yang perlu dikerjakan mobile:** layar Ubah Tahap tidak boleh lagi menawarkan
"Dikonfirmasi" untuk faktur ber-`tujuan_branch_id`; arahkan ke Penerimaan
Barang. Bila tombolnya telanjur ada, tangani 409 dengan menampilkan pesannya apa
adanya — pesannya sudah menyebutkan ke mana harus pergi.

Yang **tidak** berubah: faktur yang tinggal di cabangnya sendiri
(`tujuan_branch_id` kosong atau sama dengan `branch_id`) tetap bisa dikonfirmasi
lewat Ubah Tahap seperti biasa.

### 🟢 BARU — `diterima_oleh` + `diterima_pada` di tiap baris `GET /{mod}`

Dua kolom baru pada baris faktur beli & produksi: `diterima_oleh` (nama orang
yang menerima) dan `diterima_pada` (waktunya). Keduanya berasal dari
`confirmed_by`/`confirmed_at`.

Karena perubahan di atas menutup semua jalan lain, untuk barang beralamat cabang
kolom ini **hanya** bisa terisi lewat tombol Terima — jadi nilainya bisa
dipercaya sebagai bukti penerimaan, dan kosongnya berarti barang itu memang
belum diterima siapa pun. (Untuk faktur CK-lokal yang masuk stok sendiri,
isinya adalah orang yang memajukan tahapnya.)

Satu faktur bisa diterima bertahap; bila ingin menampilkan satu nama per faktur,
ambil baris dengan `diterima_pada` **paling akhir**. Jejak per-faktur yang lebih
lengkap tetap ada di `GET /penerimaan/riwayat`.

---

## Rilis: Riwayat penerimaan barang (per faktur)

> Sudah di-merge ke production. Tidak ada migrasi DB.

### 🟢 BARU — `GET /penerimaan/riwayat`: jejak kiriman yang sudah diterima/ditolak

`GET /api/penerimaan` sengaja hanya memuat yang BELUM selesai. Akibatnya begitu
sebuah kiriman diterima, kartunya lenyap tanpa jejak — tak ada catatan kapan
diterima, oleh siapa, dan berapa yang benar-benar masuk dibanding yang dikirim.
Padahal justru itu yang dicari saat stok tak cocok.

Query: `branch_id?` (atau `all`), `dari?`/`sampai?` (`YYYY-MM-DD`), `page?`
(default 1), `per_page?` (default 20, maks 100).
Res: `{ rows: RiwayatPenerimaanFaktur[], total, page, per_page }`.

**Satu entri = SATU FAKTUR**, satuan yang sama dengan daftar Menunggu — orang
gudang tak perlu berpindah cara pandang saat mencocokkan surat jalan. Tiap entri
membawa `nomor` (PB-/PR-/TF-), `waktu` (keputusan terakhir), `oleh` (penerima),
`hasil` (`diterima` / `sebagian` / `ditolak`), dan `items[]` dengan qty yang
benar-benar diterima **plus** `qty_dipesan` (yang dikirim) — selisih itulah yang
dicari orang.

Dua hal yang mudah keliru saat memakainya:

1. **Halaman dipotong per FAKTUR, bukan per baris.** Jangan hitung `total`
   sebagai jumlah barang; ia jumlah surat jalan.
2. **`dari`/`sampai` menyaring SAAT DIPUTUSKAN**, bukan tanggal faktur dibuat.
   Orang mencari "penerimaan minggu lalu" berdasarkan kapan mereka menerimanya.

### 🟡 PERLU DICEK — `GET /absensi/rekap?status=arsip` sempat kehilangan baris

Batas bulannya dulu dihitung pada tengah malam **UTC**, padahal seluruh endpoint
itu bekerja dalam zona perusahaan. Untuk WIB (UTC+7) keduanya berselisih 7 jam,
jadi karyawan yang diarsipkan antara **00:00–07:00** waktu setempat pada tanggal
1 dianggap "keluar bulan lalu" dan hilang dari rekap arsip bulan itu. Sudah
diperbaiki — tak ada perubahan bentuk respons, hanya barisnya jadi lengkap.

---

## Rilis: Kiriman antar-cabang — "sudah kirim tapi tak sampai" ditutup

> **Sudah di-merge ke production** (PR #137, 31 Jul 2026). Tidak ada migrasi DB.

### 🔴 WAJIB — `POST /{mod}/konfirmasi/:fakturId` kini **409** untuk kiriman beralamat

**Bug yang diperbaiki.** Satu baris kiriman membawa dua keterangan yang harus
dibaca bersama: `branch_id` ("barang ini sekarang ada di mana") dan
`tujuan_branch_id` ("alamatnya ke mana"). Layar Penerimaan cabang hanya
menampilkan kiriman yang **keduanya sama**.

Dari lima pintu kirim yang ada, satu — **Ubah Tahap** (`POST /{mod}/tahap`
dengan `tujuan_branch_id`) — memindahkan `branch_id` **tanpa** memperbarui
`tujuan_branch_id`. Kardusnya berpindah, alamatnya tertinggal. Akibatnya faktur
berbunyi "Dikirim", tapi tak satu pun layar bisa menerimanya: `GET /penerimaan`
cabang tujuan kosong, dan stok cabang tak pernah bertambah. Korban utamanya
jalur **produksi** (alamatnya jadi kosong sama sekali). Barangnya hilang dari
pembukuan tanpa satu pun galat.

Sekarang keduanya selalu berpindah bersama. Konsekuensi yang menyentuh mobile:

- Sesudah dikirim lewat `POST /{mod}/tahap` + `tujuan_branch_id`, baris itu
  **muncul di `GET /penerimaan`** cabang tujuan dan berstatus `menunggu`.
- `POST /{mod}/konfirmasi/:fakturId` **menolak** faktur beralamat dengan
  **409** (dulu jalur beli lolos diam-diam, dan stoknya masuk tanpa ada yang
  menerima). Selesaikan lewat `POST /penerimaan/:fakturId/terima`.
  **Satu barang, satu pintu.**
- Stok cabang tujuan baru bertambah **saat diterima**, bukan saat dikirim.

**Yang perlu tim mobile lakukan:** kalau layar kalian memanggil
`/{mod}/konfirmasi` untuk faktur yang punya `tujuan_branch_id`, ganti ke
`/penerimaan/:fakturId/terima`. Tangani **409** dengan menunjukkan pesannya apa
adanya — ia sudah menjelaskan harus lewat Penerimaan.

### 🟢 BARU — `GET /penerimaan/anomali`: pendeteksi kiriman menggantung

Res: `{ jumlah, qty_total, rows: [{id, faktur_id, tipe, status, qty, waktu,
bahan, satuan, posisi_sekarang, dikirim_dari, umur_hari}] }`.

Memuat barang yang **sudah berpindah cabang tapi tak bisa diterima siapa pun**.
**Nilai sehatnya `jumlah: 0`** — apa pun di atas nol berarti ada barang yang
hilang dari pembukuan dan perlu ditangani manusia.

Yang **belum** dikirim (masih di cabang asalnya) sengaja tidak muncul: kalau ikut
ditampilkan, cabang bisa "menerima" barang yang fisiknya masih di rak pengirim.
Peran terkunci cabang hanya melihat yang mendarat di cabangnya sendiri — mereka
justru yang paling berguna melihatnya, kardusnya ada di rak mereka.

Cocok dijadikan lencana peringatan di layar Penerimaan; kalau `jumlah` 0
(keadaan normal), jangan tampilkan apa pun.

### 🟢 BARU — `POST /penerimaan/anomali/tutup`: hapuskan kiriman yang terlanjur menggantung

**[owner/admin]** — req `{ ids: uuid[] (1..500), alasan? }`, res `{ ditutup, dilewati }`.

Untuk barang yang cabangnya **sudah dikompensasi manual** (Stok Awal, opname,
atau faktur manual). Barang itu **tidak boleh diterima** lewat
`/penerimaan/:id/terima`: penerimaan menyetel `waktu = now()` yang jatuh
**sesudah** garis Stok Awal, jadi qty-nya ditumpuk di atas saldo pembuka —
terhitung dua kali. Jalan yang benar adalah dihapuskan.

Soft-delete → bisa dipulihkan dari Tempat Sampah kalau ternyata salah.

**Yang perlu diketahui saat memakainya:** daftar `ids` **tidak dipercaya
server**. Predikat menggantung dihitung ulang di sana dengan definisi yang sama
persis dengan `GET /anomali`, dan `ids` hanya dipakai sebagai irisan. Jadi id
baris sehat tidak akan menghapus apa pun — ia dilaporkan di `dilewati`, bukan
menggagalkan seluruh permintaan. Kalau `ditutup` lebih kecil dari yang kalian
kirim, itu wajar: daftarnya basi, muat ulang `/anomali`.

---

## Rilis: Tombol 🥡 kini memindahkan UANG dan STOK

> Sudah di-merge ke production. Tidak ada migrasi DB. **Mengubah perilaku lama**
> pada satu titik, dan titik itu menyentuh laba-rugi — tolong baca sampai habis
> sebelum merilis layar papan pesanan berikutnya.

### 🔴 WAJIB — `POST .../sajian` pada penjualan yang SUDAH DIBAYAR menghitung ulang biayanya

Dulu `sajian_takeaway` adalah penanda murni: menekan 🥡 hanya mengubah instruksi
penyajian. Itu ternyata melubangi pembukuan. Kasus nyata dari lapangan: pesanan
dibukukan di meja dine-in, lalu pelanggan berubah pikiran dan minta dibungkus.
Dusnya benar-benar diambil dari rak — tapi HPP tetap memakai basis dine-in (yang
**melewati** kemasan) dan `sale_consumptions` tak pernah mencatat dusnya. Owner
melihat laba lebih besar dari kenyataan, dan stok kemasan habis tanpa jejak.

Sekarang **basis biaya sebuah baris = `sajian_takeaway`**, bukan `is_dine_in`.
Akibatnya, menandai baris pada transaksi yang sudah dibayar akan:

- menulis ulang `hpp_satuan` tiap baris dan `sales.total_hpp`;
- menulis ulang `sale_consumptions` transaksi itu (kemasan take away masuk /
  keluar dari pemakaian bahan) → **saldo stok bergerak**;
- mencatat perpindahannya di `GET /api/pesanan/:jenis/:id/log`, mis.
  `"Diubah jadi bawa pulang (HPP Rp 8.000 → Rp 9.500)"`.

**Yang perlu tim mobile lakukan:**

1. **Segarkan data setelah menekan 🥡** — bukan hanya kartu papannya. Layar
   Riwayat Transaksi, Laporan (laba-rugi), dan Stok bisa ikut berubah. Responsnya
   kini membawa `total_hpp` (HPP transaksi sesudah hitung-ulang) supaya kalian
   tak perlu menebak; `null` berarti open bill (tak ada yang dihitung ulang).
2. **Jangan sajikan tombol ini sebagai aksi ringan.** Pada pesanan yang sudah
   dibayar ia menggerakkan uang. Kalau layar kalian punya konfirmasi untuk aksi
   berdampak, tombol ini masuk kategori itu.

`is_dine_in` **tidak** berubah — ia tetap fakta pembukuan (di mana pesanan
dimakan; dasar pemisahan omzet dan label meja pada nota). Jadi badge "diubah"
yang membandingkan `sajian_takeaway` dengan `is_dine_in` tetap bekerja seperti
sebelumnya.

Operasinya **idempoten**: bolak-balik TA → dine-in → TA mendarat di angka yang
sama persis, karena selalu dihitung dari nol. Penjualan di Tempat Sampah tidak
dihitung ulang.

### 🟢 BARU — tanda TA dari dapur pada bill BELUM DIBAYAR akhirnya sampai ke angka

Celah kedua, dan yang paling sering terlihat: dapur menandai satu sajian bawa
pulang selagi bill masih terbuka. Penandanya memang ikut ke baris penjualan saat
kasir menagih — tapi biayanya dulu diambil dari `is_dine_in`, jadi kemasannya
hilang tepat di titik pembayaran. Sekarang penanda itu yang jadi basis biaya,
sehingga kemasan masuk HPP dan stoknya berkurang begitu dibayar. **Tanpa
endpoint baru** — cukup `open_bill_item_id` tetap dikirim saat membayar (sudah
wajib sejak rilis harga terkunci).

### ⚪️ INFO — prasyarat data: bahan harus bertanda `is_packaging`

Aturan take away hanya bergigi bila resep menunya memuat bahan ber-`is_packaging`
(dus/box/plastik). Tanpa itu, HPP bawa pulang = HPP dine-in dan menekan 🥡 tak
mengubah apa pun — bukan bug. Field-nya sudah lama ada di
`POST/PATCH /api/bahan` dan di `BahanDto`; yang baru adalah **web akhirnya punya
centang "🥡 Kemasan TA"** untuk mengisinya (sebelumnya hanya badge baca-saja, dan
tak ada satu pun cara membuatnya dari antarmuka). Kalau layar bahan baku di
mobile bisa menyunting bahan, pertimbangkan menampilkan centang yang sama.

---

## Rilis: Papan pesanan — urutan "terakhir diubah" + `selesai` tak menghidupkan yang batal

> Sudah di-merge ke production. Tidak ada migrasi DB. **Mengubah perilaku lama**
> pada dua titik; keduanya menyempit, bukan melebar.

### 🟡 PERLU DICEK — `GET /api/pesanan` diurut "terakhir DIUBAH", bukan "terakhir masuk"

Kuncinya sekarang **`status_pada ?? waktu`, menurun**. Dapur menandai sajian
sepanjang shift, dan kartu yang baru disentuh adalah kartu yang sedang dikerjakan
orang — itu yang harus di depan mata. Kartu yang belum pernah disentuh jatuh ke
waktu masuknya, jadi pesanan baru tetap di atas dan tak ada yang tenggelam.

Kalau layar papan kalian memakai urutan dari server apa adanya, tak ada yang
perlu dikerjakan. Kalau kalian mengurut ulang sendiri **atau** memperbarui kartu
secara optimistis, pakai kunci yang sama — kalau tidak, kartu yang baru ditandai
tetap di tempatnya sampai polling berikutnya.

### 🔴 WAJIB (kalau memakai pintasan kartu) — `status:"selesai"` tak menyentuh baris `batal`

`POST /api/pesanan/:jenis/:id/status` dengan `{"status":"selesai"}` dulu membuat
**semua** baris jadi `selesai`, termasuk yang sudah dibatalkan. Sekarang baris
`batal` dibiarkan.

Menandai sebuah pesanan kelar bukan alasan menghidupkan lagi sajian yang
dibatalkan — porsinya tak pernah keluar dari dapur, dan papan yang mengklaim
sebaliknya berbohong tentang apa yang disajikan. Kartunya **tetap** pindah ke
kolom Selesai, karena status kartu hanya menuntut tak ada lagi baris
`dikerjakan`. `dikerjakan` dan `batal` tetap mengenai semua baris.

⚪️ **INFO** — di web, pintasan kartu kini satu tombol bernama **"Pindahkan ke
Selesai"**; "batal semua" dan "kembalikan semua" dihapus dari antarmuka.
Endpoint-nya masih menerima ketiga status, jadi tak ada yang rusak di mobile.
Alasannya: membatalkan sepiring makanan adalah keputusan per sajian, dan satu
tombol yang melakukannya serentak menghapus keterangan siapa membatalkan apa.

### ⚪️ INFO — aturan turunan kartu kini di `@kakarut/shared`

`turunkanStatusPesanan`, `ringkasPesanan`, `kunciUrutPesanan`, dan
`urutkanPesanan` tinggal di satu tempat dan dipakai server maupun web. Tidak ada
perubahan bentuk respons — hanya jaminan bahwa yang dihitung klien sama dengan
yang dikirim server.

---

## Rilis: `PUT /open-bill/:id` tak lagi bisa MENGHAPUS baris bill

> Sudah di-merge ke production. Tidak ada migrasi DB. **Mengubah perilaku
> lama** — baca §🔴 di bawah sebelum merilis build mobile berikutnya.

Balasan lengkapnya ada di `docs/mobile/BALASAN-HAPUS-BARIS-BILL.md`.

### 🔴 WAJIB — baris bill yang dihilangkan dari `items[]` sekarang ditolak 400

Dulu: baris bill yang tak berpasangan dengan `items[]` yang dikirim
**di-hard-delete**. Bill sudah tayang di papan dapur begitu disimpan, jadi baris
itu bisa saja sudah dimasak — dan hilangnya tak meninggalkan jejak siapa pun.

Sekarang seluruh `PUT` ditolak:

```json
{
  "error": "Pesanan yang sudah masuk dapur tidak bisa dihapus dari sini — batalkan per sajian di Papan Pesanan.",
  "kode": "baris_bill_tak_bisa_dihapus",
  "item_ids": ["<id baris yang akan terhapus>"]
}
```

**Baca `kode`, jangan teks `error`** — kalimatnya ditulis untuk kasir dan bisa
berubah; `kode` tidak.

**Penolakan dihitung sebelum apa pun ditulis.** Bill tidak berubah sedikit pun
saat 400 — tidak qty, tidak `customer_nama`. `PUT` yang gagal gagal seluruhnya,
termasuk pesanan tambahan di payload yang sama.

Yang **tetap boleh** lewat `PUT`: menambah baris baru, mengubah
qty/catatan/`dine_in_override`, `pisah_dari`, dan memindahkan meja.

| Perlu | Pakai |
| --- | --- |
| Batal **satu sajian** | `POST /api/pesanan/open_bill/:billId/item/:itemId/status` `{"status":"batal"}` — barisnya tetap ada, berjejak |
| Batal **seluruh bill** | `DELETE /api/open-bill/:id` (tak berubah) |

### 🟡 PERLU DICEK — jangan syaratkan baris bill ada di katalog

`GET /api/menu` menyaring menu nonaktif. Klien yang menyusun keranjang dari
katalog akan **membuang** baris bill yang menunya baru diarsipkan ("bakso
habis") — tanpa ada yang menekan apa pun. Digabung dengan gerbang di atas,
akibatnya bukan lagi baris hilang diam-diam, tapi bill itu **tak bisa disimpan
sama sekali**.

Aturannya: untuk menampilkan baris bill, `items[].menu_nama` +
`items[].harga_satuan` dari bill adalah **sumber yang benar**. Katalog hanya
pelengkap (foto, kategori, ketersediaan).

Mobile sudah menutup ini di `a33cfd0`; web ikut diperbaiki di rilis ini.

---

## Rilis: `pisah_dari` — memecah porsi di `PUT /open-bill/:id`

> **Sudah di-merge ke production** (PR #132, 30 Jul 2026).
>
> Tidak ada migrasi DB. Field **baru** pada body `PUT`/`POST /api/open-bill`;
> tidak ada perilaku lama yang berubah.

### 🟢 BARU — `items[].pisah_dari` di `PUT /api/open-bill/:id`

Menjawab pertanyaan tim mobile: **tidak**, `PUT` TIDAK memetakan `items[].id`
lewat map seperti pembayaran. Mengirim `id` yang sama dua kali ditolak **400**
("Baris bill dikirim lebih dari sekali"), dan itu memang disengaja — kedua field
punya arti berbeda:

| Field | Arti | Boleh berulang? |
| --- | --- | --- |
| `id` | **pasangan** — baris lama mana yang diperbarui baris ini | **tidak**, 1:1 |
| `pisah_dari` | **warisan** — baris BARU yang mewarisi harga terkunci & status dapur | **ya**, many:1 |

Jadi jangan hapus penjaga kalian — ganti dengan `pisah_dari`:

```jsonc
{ "items": [
    { "id": "B1",         "menu_id": "M", "qty": 2 },
    { "pisah_dari": "B1", "menu_id": "M", "qty": 1, "dine_in_override": false }
]}
```

Baris pecahan mewarisi `harga_satuan`, `menu_nama`, dan trio status dapur.
`sajian_takeaway` **tidak** diwarisi — memecah porsi justru dilakukan supaya
penyajiannya berbeda, jadi penandanya lahir dari `dine_in_override` baris itu
sendiri saat bill dibayar.

**Solusi sementara kalian (id hanya pada kemunculan pertama) bukan "aman tapi
tidak ideal" — itu bug harga yang sama** yang baru kalian balikkan, cuma di
momen yang berbeda: porsi pecahannya jadi baris baru berharga hari ini, jadi
pembeli ditagih lebih mahal, dan porsi yang sudah matang kembali ke antrean
dapur. Tolong pindah ke `pisah_dari`.

Ditolak **400**: `pisah_dari` bersamaan dengan `id`, menunjuk baris bill lain /
tak ada, beda `menu_id`, atau dipakai di `POST /api/open-bill` (bill baru belum
punya baris untuk diwarisi).

---

## Rilis: Pisah porsi berbagi `open_bill_item_id` + cacah penyajian di riwayat

> **Sudah di-merge ke production** (PR #132, 30 Jul 2026).
>
> Tidak ada migrasi DB, tidak ada perubahan perilaku server — satu field baru +
> satu aturan yang **diperjelas**.

### 🔴 WAJIB — baris PISAH PORSI harus tetap membawa `open_bill_item_id`

Memecah 3 porsi jadi 2 di piring + 1 dibungkus adalah keputusan **pengemasan**
saat bayar, **bukan pesanan baru**. Kirim baris pecahannya dengan
`open_bill_item_id` **yang sama** — id itu memang boleh berulang, dan server
sudah mendukungnya hari ini (pemetaan `id → harga` dan `id → status` lewat map).

```jsonc
{ "open_bill_id": "…", "items": [
    { "menu_id": "M", "qty": 2, "open_bill_item_id": "B1", "is_dine_in": true  },
    { "menu_id": "M", "qty": 1, "open_bill_item_id": "B1", "is_dine_in": false }
]}
```

Menghilangkan id pada baris pecahan merusak **dua** hal, keduanya sunyi:

1. **harga lepas dari kunci** → pembeli ditagih harga hari pembayaran;
2. **pewarisan status lepas** → `pesananStatus` jatuh ke bawaan `dikerjakan`,
   jadi sajian yang **sudah selesai kembali ke antrean dapur** saat pelanggan
   membayar.

Dikunci uji end-to-end di `verify-api.sh` §154(f2).

Server **tidak** memeriksa `sum(qty)` pecahan terhadap qty baris bill-nya —
sengaja, karena alur web yang sudah jalan mengizinkan kasir menaikkan qty baris
bill saat membayar. Jaga konsistensinya di klien.

### ⚪️ INFO — `open_bill_item_id` TETAP opsional (tidak jadi 400)

Rencana mengetatkannya **dibatalkan**. Baris tanpa id itu sah — pesanan tambahan
yang baru diketik saat membayar memang tak punya baris bill dan memang memakai
harga hari ini. Server tak bisa membedakannya dari "klien lupa"; keduanya
identik di kabel. Mewajibkannya akan mematikan pesanan tambahan, bukan menutup
lubangnya.

Yang tetap berlaku: **"tidak ada galat" bukan bukti field itu terkirim.**
Pastikan lewat pengujian klien. Kalau nanti perlu kepastian dari server, jalannya
penanda niat eksplisit per baris (`harga_hari_ini: true`) — belum ada, minta bila
perlu.

### 🟢 BARU — `RiwayatTransaksiRow.item_takeaway` & `item_dine_in`

Cacah baris per cara penyajian. `sajian_takeaway` adalah `bool_and`: ia `false`
begitu SATU baris tetap di piring, jadi tak bisa membedakan "semuanya di piring"
dari "sebagian dibungkus". Dua cacah ini yang membedakannya — pakai untuk
menulis "2 dari 3 dibungkus" alih-alih badge mutlak.

`item_takeaway + item_dine_in == jumlah_item` selalu.

---

## Rilis: Satu meja = satu bill + pilihan tamu sama / tamu baru

> **Sudah di-merge ke production** (PR #132, 30 Jul 2026).
>
> Tidak ada migrasi DB. Satu field baru pada DTO yang sudah ada + satu aturan
> baru yang **menolak permintaan yang dulu berhasil**.

Laporan dari lapangan: **kasir bisa membuat dua bill untuk satu meja di waktu
yang sama** — lalu saat tamu pulang salah satunya tertinggal, tidak tertagih,
dan baru terasa saat tutup kasir selisih.

Keputusan owner: **selama masih ada open bill di meja itu, tidak boleh bikin
bill kedua.** Pesanan tambahan wajib masuk ke bill yang masih terbuka.

### 🔴 WAJIB — `POST /api/open-bill` kini **409** di meja dine-in yang sudah punya bill

Permintaan yang dulu berhasil sekarang ditolak. Badan galatnya berkode:

```json
{ "error": "Meja 5 masih punya bill yang belum dibayar — tambahkan pesanan ke bill itu",
  "kode": "meja_sudah_ada_bill",
  "bill_id": "<uuid bill yang harus dipakai>" }
```

`bill_id` sengaja ikut supaya klien tak perlu mencari sendiri: muat bill itu
(`GET /api/open-bill/:id`), gabungkan keranjang yang sekarang, lalu simpan lewat
**`PUT /api/open-bill/:id`**. Itu satu-satunya jalan menambah pesanan ke meja
yang sudah punya bill.

**Baca `kode`, jangan mencocokkan teks pesannya.**

Alur yang disarankan supaya kasir tak menabrak galat: sebelum menyimpan bill
baru, cek `openBills.where((b) => b.meja_id == mejaTerpilih.id)` — kalau tidak
kosong, langsung tawarkan "buka bill itu" alih-alih tombol simpan.

**`PUT` ikut dijaga.** Memindahkan bill ke meja yang sudah punya bill lain juga
**409** dengan kode yang sama. Tanpa itu larangannya cuma menutup pintu depan:
bikin bill di meja lain lalu pindahkan. Menyimpan ulang bill di mejanya **sendiri**
tetap boleh — itu justru jalur "tambahkan pesanan".

### ⚪️ INFO — dua pengecualian yang TIDAK dijaga

1. **Ruang Tunggu (meja `takeaway`) dikecualikan.** Seluruh pesanan bawa pulang
   cabang menunjuk ke satu baris takeaway yang tak bisa dihapus. Kalau ia ikut
   dijaga, satu bill bawa pulang yang terparkir akan memblokir **semua** pesanan
   bawa pulang berikutnya — jalur itu mati. Bill kedua di Ruang Tunggu tetap
   **201**.
2. **Bill tanpa `meja_id`** tak punya apa pun untuk bertabrakan → tetap **201**.

Juga tidak dijaga: **penjualan langsung** (`POST /api/penjualan`) di meja yang
punya bill berjalan. Yang dilarang hanya bill kedua, bukan transaksi kedua.

Setelah bill lama dibayar **atau** dibatalkan, mejanya bebas dan boleh punya
bill baru lagi — kalau tidak, satu bill batal akan mengunci mejanya selamanya.

### 🟢 BARU — `OpenBillRow.meja_id`

`GET /api/open-bill` kini menyertakan `meja_id: string | null` di samping
`meja_label`. Tidak ada field lama yang berubah.

**Cocokkan bill ke meja lewat `meja_id`, JANGAN `meja_label`** — label itu
snapshot saat bill dibuat, jadi pencocokan lewat nama gagal begitu mejanya
diganti nama. Dan gagalnya **sunyi**: kasir tak melihat peringatan, lalu
menabrak 409 tanpa tahu sebabnya.

`null` = mejanya sudah dihapus dari master (`meja_id` ber-`onDelete: set null`)
atau bill dibuat tanpa meja.

### 🔴 WAJIB — meja SUDAH BAYAR dipilih lagi: tanya tamunya sama atau baru

`lunas_masih_duduk: true` = semuanya lunas tapi meja belum dibereskan. Kalau
kasir memilih meja itu lagi, ada **dua kejadian yang server tak bisa
membedakan**, dan keduanya sah:

| Pilihan | Yang harus dilakukan klien |
| --- | --- |
| 🍽 **Tamu yang sama — tambah pesanan** | pakai mejanya apa adanya + isikan `konsumen_nama`/`konsumen_wa` ke keranjang |
| ✓ **Tamu baru — bereskan meja dulu** | `POST /api/meja/:id/kosongkan` **dulu** (200 langsung, tanpa `paksa`), baru pakai mejanya |

**Kalau tidak ditanya, papan berbohong.** Tamu baru di meja yang belum
dibereskan membuat `sejak` tetap menunjuk transaksi tamu **sebelumnya** — papan
bilang "sudah duduk 2 jam" untuk orang yang baru lima menit duduk, dan salahnya
bertahan sampai jendela okupansi **12 jam** meluruhkannya. Membereskan meja
menulis batas di `meja_kosong_logs`, dan itulah satu-satunya yang memotong
hitungan itu.

Meja yang masih punya bill belum dibayar TIDAK masuk alur ini — di sana jalurnya
"tambahkan ke bill yang ada" (lihat 409 di atas).

### 🟢 BARU — `MejaStatusDto.konsumen_nama` & `konsumen_wa`

Konsumen pada transaksi **terbaru** yang masih menempati meja itu. **Selalu
`null` bila mejanya `kosong`**, jadi klien tak pernah menawarkan tamu yang sudah
dibereskan.

Gunanya: tanpa ini, tamu member yang memesan dua kali di meja yang sama tercatat
sebagai satu transaksi ber-member dan satu tanpa member — poin/riwayatnya
terputus justru pada tamu yang paling sering datang. Kasir tetap boleh
menghapus/mengganti namanya.

### 🔴 WAJIB — layar meja di mobile: status okupansi + Kosongkan

Endpoint `GET /api/meja/status`, `POST /api/meja/:id/kosongkan`, dan
`GET /api/meja/:id/log` **sudah tayang di production sejak PR #129** dan sudah
terbuka untuk token `cashier` — tapi mobile belum memakainya sama sekali.
Akibatnya kasir mobile bekerja buta: tak tahu meja mana yang terisi, dan tak
punya cara membereskan meja saat tamu pulang.

Dengan aturan baru di atas, ini jadi lebih mendesak: tanpa status di pemilih
meja, kasir baru tahu mejanya sudah terisi **setelah** ditolak 409.

**Langkah lengkap + empat jebakan yang tak boleh diulang ada di
`docs/mobile/PROMPT-MEJA-KASIR.md`.**

### ⚪️ INFO — web sudah disesuaikan di rilis ini

Web sudah menampilkan status okupansi + tombol Kosongkan di modal Pilih Meja.
Rilis ini menambahkan dua hal: (1) pendahuluan 409-nya — menekan **Open Bill** di
meja yang sudah punya bill langsung membuka daftar bill itu dengan tombol "Buka
bill", tanpa opsi "tetap buat bill baru" karena server memang menolaknya; dan
(2) dialog "tamu yang sama / tamu baru" saat memilih meja yang sudah dibayar,
persis seperti yang diminta di atas untuk mobile.

---

## Rilis: Status pesanan turun ke SETIAP BARIS (papan pesanan per sajian)

> **Sudah di-merge ke production** (PR #132, 30 Jul 2026).
>
> Ada migrasi DB (`0092`): kolom status **pindah** dari `sales`/`open_bills` ke
> `sale_items`/`open_bill_items`, plus `pesanan_logs.item_nama`. Migrasinya
> menyalin nilai lama ke tiap baris sebelum kolom lamanya dibuang — data
> pengerjaan yang sedang berjalan tidak hilang.

Permintaan owner: *"selesai, take away dan batal itu per baris pesanan per bill,
bukan seluruh bill — jadi nanti ketika selesai bisa kirim satu satu dan kita tau
mana yang sudah dan mana yang belum."*

Satu bill berisi minuman yang keluar duluan dan gorengan yang menyusul. Dengan
satu tombol untuk seluruh bill, dapur harus menahan "selesai" sampai sajian
terakhir jadi — dan tak seorang pun bisa tahu mana yang sudah keluar.

### 🟡 PERLU DICEK — `PesananRow.status` & `sajian_takeaway` kini TURUNAN, bukan kolom

Bentuk responsnya **tidak berubah** — `GET /api/pesanan` tetap mengembalikan
`PesananRow[]` dengan `status` dan `sajian_takeaway` di kartunya. Yang berubah
adalah **asal nilainya**: keduanya sekarang dihitung dari `items[]` saat dibaca.

| Field kartu | Aturan turunannya |
| --- | --- |
| `status` | `batal` bila **semua** baris batal; `selesai` bila **tak ada lagi** baris `dikerjakan`; selain itu `dikerjakan` |
| `sajian_takeaway` | `true` hanya bila **SEMUA** baris bertanda bawa pulang |

Jangan menyimpan sendiri agregat ini di sisi klien: agregat tersimpan harus ikut
diperbarui di setiap perubahan baris, dan satu yang terlewat membuat papan
berbohong. Baca ulang `GET /api/pesanan` setelah tiap aksi.

`PesananRow` juga bertambah `item_selesai` dan `item_batal` (cacah baris) untuk
ringkasan "2/3 selesai". `PesananItemRow` bertambah `id`, `status`,
`sajian_takeaway`, `status_oleh`, `status_pada`. `PesananLogRow` bertambah
`item_nama` (`null` = aksinya mengenai seluruh pesanan).

### 🟢 BARU — endpoint per baris

| Endpoint | Guna |
| --- | --- |
| `POST /api/pesanan/:jenis/:id/item/:itemId/status` | tandai **satu sajian** `dikerjakan`/`selesai`/`batal` |
| `POST /api/pesanan/:jenis/:id/item/:itemId/sajian` | penanda bawa pulang **satu sajian** |

`:itemId` = `PesananItemRow.id`. Responsnya
`{ ok, status, kartu_status }` — `kartu_status` adalah status kartu setelah
diturunkan ulang, jadi layar bisa memindahkan kartunya tanpa memuat ulang dulu.
**409** bila baris itu baru saja diubah orang lain (dua orang di dapur menekan
tombol yang sama) — muat ulang papan, jangan kirim paksa.

Dua endpoint setingkat kartu yang lama **tetap ada** sebagai pintasan "semua
baris" (`POST .../status` dan `POST .../sajian`) — pesanan satu-dua sajian
adalah mayoritas. Bedanya, versi kartu **tidak** ber-409 balapan: perintahnya
"jadikan semuanya X", jadi dua orang yang menekannya bersamaan sampai di hasil
yang sama.

### 🔴 WAJIB — kirim `open_bill_item_id` saat membayar open bill

Pewarisan status ke penjualan sekarang **per baris**, dan pencocokannya lewat
`items[].open_bill_item_id` pada `POST /api/penjualan`. Field itu sudah ada sejak
rilis kunci harga open bill dan sudah dibutuhkan untuk alasan itu — sekarang ia
juga yang membawa pekerjaan dapur ikut pindah.

Tanpa field itu, tiap baris penjualan lahir sebagai pekerjaan baru yang belum
tersentuh: **sajian yang sudah selesai akan kembali ke antrean dapur** begitu
pelanggan membayar.

> ### ⚠️ TOLONG DICEK ULANG DI KODE, JANGAN DARI INGATAN
>
> **Server tidak menolak permintaan tanpa field ini.** Skemanya
> `open_bill_item_id: z.string().uuid().nullish()` — opsional. Bila tak dikirim,
> `createSale` diam-diam memakai `menus.harga_jual` **hari pembayaran** (bukan
> harga yang disepakati pembeli) dan baris penjualannya lahir `dikerjakan`.
> Tidak ada 400, tidak ada peringatan, tidak ada apa pun di log.
>
> Artinya: klien yang **belum** mengirimnya tak akan pernah tahu — sejak rilis
> kunci harga pun tidak. "Tidak ada galat" **bukan** bukti field ini terkirim.
> Buka kode pembayaran open bill dan pastikan tiap baris keranjang membawa
> `id` baris bill-nya (`OpenBillDetail.items[].id`), bukan hanya `menu_id`.
>
> Kami sengaja **tidak** menjadikannya 400 di rilis ini: kalau ternyata mobile
> belum mengirimnya, mengetatkan server akan mematikan pembayaran open bill di
> produksi, bukan memperbaikinya. Beri tahu kami hasil pengecekannya — kalau
> sudah aman, gerbangnya bisa kami ketatkan supaya lubang ini tertutup
> selamanya.

### ⚪️ INFO — `RiwayatTransaksiRow.sajian_takeaway` ikut jadi turunan

Nilainya `true` hanya bila SELURUH baris transaksi bertanda bawa pulang. Badge
"diubah setelah transaksi" (`sajian_takeaway == is_dine_in`) masih berguna, tapi
bacalah arahnya hati-hati:

- `true` pada nota **dine-in** = semuanya dipindah jadi bawa pulang;
- `false` pada nota **bawa pulang** = **ada** yang dikembalikan ke piring —
  belum tentu semuanya. Hindari label "disajikan di tempat" yang mutlak.

Penandanya juga **lahir per baris** (`= !sale_items.is_dine_in`), jadi satu nota
bisa berisi sajian yang dibungkus dan sajian yang di piring sekaligus — persis
yang mustahil diwakili satu penanda setingkat transaksi.

### ⚪️ INFO — pembatalan bill & status meja ikut mengikuti baris

`DELETE /api/open-bill/:id` sekarang menandai `batal` pada **setiap** barisnya
(selain mengisi `closed_at`). Sebaliknya, bill yang seluruh barisnya batal
otomatis tertutup — dan satu baris yang dikembalikan ke antrean **membukanya
lagi** untuk kasir. Yang terlihat kasir tak berubah.

`GET /api/meja/status` juga menurun dari baris: transaksi baru dianggap tidak
lagi mengisi meja hanya kalau **seluruh** sajiannya dibatalkan.

---

## Rilis: `sebab` terstruktur pada 409 penjualan — jawaban pertanyaan antrean offline

> **Sudah di-merge ke production** (PR #131, 29 Jul 2026).
>
> Tidak ada migrasi DB. Perubahan **aditif**: satu field baru pada badan galat.

Menjawab pertanyaan yang menggantung dari mobile: *"409 pada `penjualan` kami
perlakukan sebagai 'sudah berhasil' untuk SEMUA sebab, karena kami tak bisa
membedakannya. Kalau `sebab`-nya bisa dibedakan, kirimkan kodenya."*

**Bisa — dan aturan sementara itu memang berisiko.** Kami audit seluruh 409 yang
bisa keluar dari jalur penjualan: dari empat sebab, hanya **satu** yang berarti
transaksinya sudah tercatat. Tiga sisanya berarti transaksinya **tidak pernah
tercatat**, jadi membuangnya dari antrean = kehilangan transaksi.

### 🔴 WAJIB — persempit aturannya ke `sebab == "bill_sudah_dibayar"`

`POST /api/penjualan` yang menolak dengan 409 kini **selalu** membawa `sebab` di
badan galat (`{ error, sebab }`), dan `sebab` yang sama ikut pada item gagal
`POST /api/sync` (`hasil[].sebab`).

| `sebab` | Artinya | Tercatat? | Tindakan |
| --- | --- | --- | --- |
| `bill_sudah_dibayar` | bill sudah punya penjualan | **YA** | aman dibuang dari antrean |
| `bill_dibatalkan` | bill ditutup lewat pembatalan, tanpa penjualan | **TIDAK** | jangan dibuang |
| `kasir_belum_dibuka` | tak ada shift terbuka (jalur online) | **TIDAK** | gerbang "Buka Kasir" |
| `shift_tidak_cocok` | tak ada shift mencakup `waktu` (jalur `/sync`) | **TIDAK** | tampilkan + `data.shift_terdekat` |

Dua yang pertama berasal dari sumber yang sama — `open_bill_id` yang bill-nya
sudah tertutup — dengan **kode HTTP identik dan arti berlawanan**. Itulah yang
membuat aturan "semua 409 = sudah berhasil" berbahaya: bill yang **dibatalkan**
kasir lalu dikirim ulang oleh antrean akan hilang tanpa jejak.

`shift_tidak_cocok` juga sudah ada sebelum ini dan **sudah** dikirim server —
tapi aturan "semua 409" ikut membuangnya, padahal itu justru kasus yang paling
perlu dilihat kasir.

### ⚪️ INFO — `sebab` kini bisa datang dari mana saja

Sebelumnya hanya galat yang dilempar eksekutor di modul `/sync` yang membawa
`sebab`; galat dari modul lain (mis. `createSale`) sampai sebagai 409 telanjang.
Sekarang `app.onError` dan penampung galat `/sync` sama-sama meneruskan `sebab`
bila galatnya membawanya, jadi kode sebab tak lagi mati di perbatasan modul.

### 🧪 Cara memicu 409-nya untuk uji lapangan

Mobile menyebut jalur ini belum bisa dibuktikan di perangkat. Dua resep, dua
sebab berbeda — keduanya dipakai di `verify-api.sh` dan bisa dijalankan manual:

**`bill_sudah_dibayar`** — bayar bill yang sama dua kali:
1. `POST /api/open-bill` → simpan `id`
2. `POST /api/penjualan` dengan `open_bill_id` itu → **201**
3. `POST /api/penjualan` lagi dengan `open_bill_id` yang sama → **409**
   `sebab: "bill_sudah_dibayar"`

**`bill_dibatalkan`** — inilah yang berbahaya kalau dibuang:
1. `POST /api/open-bill` → simpan `id`
2. `DELETE /api/open-bill/<id>` (batalkan)
3. `POST /api/penjualan` dengan `open_bill_id` itu → **409**
   `sebab: "bill_dibatalkan"`

Untuk menguji lewat antrean, bungkus langkah terakhir sebagai perintah
`{tipe:"penjualan", payload:{open_bill_id:…}}` di `POST /api/sync` — hasilnya
`hasil[0] = { status:"gagal", kode:409, sebab:"bill_dibatalkan" }`.

### ⚪️ INFO — `MejaStatusDto` sudah ada di Lampiran A

Menjawab pertanyaan di §2 balasan mobile: ya, bentuk respons
`GET /api/meja/status` sudah tercatat lengkap — blok `/api/meja` di
`docs/API-CONTRACT.md` dan definisi `MejaStatusDto` di Lampiran A. Tak perlu
menebak.

---

## Rilis: Perbaikan Laporan Kebersihan (`saya=1`, validasi query, transaksi)

> **Sudah di-merge ke production** (PR #129, 29 Jul 2026).
>
> Ada migrasi DB (`0091`): dedup `cleaning_report_items` lalu indeks unik
> `(report_id, area_id)`. Tidak ada perubahan kolom maupun bentuk response.

Hasil audit fitur Laporan Kebersihan. Tidak ada lubang keamanan yang ditemukan —
isolasi perusahaan, gerbang peran, dan pemeriksaan kepemilikan semuanya utuh.
Yang diperbaiki: dua **500** yang bisa dipicu klien, satu layar yang memakai data
orang lain, dan tiga penyimpangan penulisan data.

### 🔴 WAJIB — layar pengisian harus mengirim `?saya=1`

`GET /api/kebersihan` sekarang menerima `saya=1`, yang memaksa penyempitan ke
laporan pemanggil untuk **semua** peran.

Selama ini endpoint itu hanya menyempit sendiri untuk peran terkunci cabang
(`cashier`/`tim`/`kitchen`/`bar`). Untuk owner/admin ia mengembalikan laporan
**seluruh karyawan**. Klien yang memakainya sebagai "laporan saya" akan:
menandai kartu sesi sebagai sudah terisi padahal yang mengisi orang lain,
memuat checklist orang lain saat kartunya dibuka, dan mengarahkan tombol
Perbarui ke `PATCH /api/kebersihan/<id orang lain>` — yang ditolak **403**.
Akibatnya admin yang punya cabang **tak bisa** mengirim laporannya sendiri.

Kalau layar pengisian mobile memanggil `GET /api/kebersihan` polos, tambahkan
`?saya=1`. Peran terkunci cabang tidak berubah perilaku sama sekali.

### 🟡 PERLU DICEK — `GET /api/kebersihan/area` punya bawaan baru untuk manajemen

Endpoint ini melayani dua layar yang berbeda, jadi saringannya kini harus dipilih:

| Layar | Kirim | Isinya |
| --- | --- | --- |
| Pengisian checklist | `?aktif=1` (tanpa `branch_id`) | cabang penugasan sendiri, hanya yang aktif |
| Master area | `?branch_id=all` | seluruh area perusahaan, termasuk nonaktif |

Untuk peran terkunci cabang **tidak ada yang berubah** — mereka selalu menerima
area lokasinya yang aktif. Yang berubah hanya bawaan bagi owner/admin: dulu
tanpa query mereka menerima SEMUA area perusahaan, termasuk area cabang lain dan
area nonaktif — yaitu persis yang ditolak jalur tulis dengan **400**.

### 🟡 PERLU DICEK — dua query yang dulu menjatuhkan server kini 400/fallback

| Permintaan | Dulu | Sekarang |
| --- | --- | --- |
| `rekap?bulan=2026-13` atau `2026-00` | **500** | **200**, jatuh ke bulan berjalan |
| `?branch_id=<bukan-uuid>` (rekap & daftar) | **500** | **400** |

Pola bulan dulu `\d{4}-\d{2}`, sehingga bulan 00/13/99 lolos lalu dirakit jadi
tanggal mustahil (`2026-13-01`) dan Postgres melempar. Ini menggigit klien yang
menyusun bulan dari indeks berbasis-0 atau kena off-by-one di bulan Desember.
`branch_id` yang bukan UUID juga masuk langsung ke klausa `WHERE` kolom uuid.

### 🟡 PERLU DICEK — `PATCH /api/kebersihan/:id` berhenti menghapus `catatan`

`items` tetap **mengganti seluruh** checklist. `catatan` kini bersifat **patch**:

- field tidak dikirim → nilai lama **dibiarkan**
- field dikirim `null` → dikosongkan

Dulu keduanya sama-sama menulis NULL, jadi klien yang cuma membetulkan checklist
ikut menghapus pesan karyawan ke owner tanpa galat dan tanpa jejak. Klien yang
selama ini selalu mengirim `catatan` tidak berubah perilaku.

### 🟡 PERLU DICEK — `PATCH` bisa membalas **409** saat dua perangkat bentrok

Kalau dua perangkat mem-PATCH laporan yang sama nyaris bersamaan, salah satunya
kini kalah dengan **409** *"Laporan ini baru saja diperbarui dari perangkat lain
— muat ulang lalu coba lagi"*. Tangani seperti bentrok biasa: muat ulang
laporannya (`GET /api/kebersihan/:id`) lalu kirim ulang perubahannya.

Sebelum ini keduanya sama-sama **berhasil**, dan checklist jadi ganda —
`total_area`, `area_bersih`, `jumlah_foto`, dan `area_kotor` di rekap owner
semuanya berlipat. Lebih buruk lagi, angka itu **membeku**: esok harinya PATCH
lintas-tanggal ditolak 409 sehingga tak ada yang bisa membetulkannya.

`409` pada `PATCH` sekarang punya dua arti — laporan hari sebelumnya, atau
bentrok perangkat. Bedakan dari teks pesannya bila perlu.

### ⚪️ INFO — area nonaktif ditolak, penulisan jadi atomik

`POST` dan `PATCH` kini menolak `area_id` yang sudah dinonaktifkan owner
(**400**, pesannya menyebut jumlah baris yang bermasalah). Muat ulang
`GET /api/kebersihan/area` bila menerimanya.

Keduanya juga menulis dalam satu transaksi, jadi laporan tanpa item atau
checklist yang hilang separuh jalan tidak lagi mungkin.

### ⚪️ INFO — migrasi `0091` membersihkan duplikat lama

Database yang sudah terlanjur punya checklist ganda dibereskan otomatis saat
migrasi: baris kembar per `(report_id, area_id)` dibuang, menyisakan yang paling
berisi (berfoto dulu, lalu yang bercatatan). Baris ber-`area_id` NULL (area
masternya sudah dihapus) sengaja tidak disentuh. Klien tak perlu berbuat apa pun
— tapi angka rekap sebuah hari bisa **turun** setelah rilis, dan itu memang
koreksi, bukan data yang hilang.

---

## Rilis: Laporan Harga dibuka untuk karyawan Central Kitchen

> **Sudah di-merge ke production** (PR #129, 29 Jul 2026).
>
> Tidak ada migrasi DB. Tidak ada perubahan bentuk request/response.

### 🟡 PERLU DICEK — dua endpoint laporan harga tak lagi khusus owner/admin

| Endpoint | Sebelum | Sesudah |
| --- | --- | --- |
| `POST /api/pembelian/laporan-harga/:fakturId/dampak` | owner/admin | gerbang grup `/pembelian/*` |
| `POST /api/pembelian/laporan-harga/:fakturId` | owner/admin | gerbang grup `/pembelian/*` |

Gerbang grup itu = **owner/admin, ATAU `tim` yang cabangnya Central Kitchen** —
sama persis dengan seluruh `/api/pembelian/*` lainnya. Kedua rute ini dulu satu-
satunya yang menyempitkan diri lagi di dalam grup; penyempitan itu dihapus.

Yang **tetap 403**: `cashier`, `kitchen`, `bar`, dan `tim` di cabang **store** —
mereka ditolak gerbang grup, jadi tak ada pelonggaran ke luar Central Kitchen.

**Yang perlu dicek di klien:** kalau layar mobile menyembunyikan tombol "Laporan
Harga" berdasarkan peran, longgarkan syaratnya agar akun CK ikut melihatnya.
Web justru tak pernah menyaring per peran — tombolnya sudah muncul untuk tim CK
dan server-lah yang menolak, sehingga gejalanya adalah "peran tidak diizinkan"
saat tombol ditekan. Bila klien mobile menyalin logika yang sama, tak ada yang
perlu diubah.

**Kenapa dibuka:** yang belanja dan memegang notanya adalah tim CK. Selama hanya
manajemen yang boleh menyimpan, harga riil baru masuk kalau manajemen sempat
menyalinnya — dan selama belum, RAB belanja berikutnya memakai harga basi.
Pengamannya bukan peran, melainkan pratinjau `/dampak` (menghitung pergeseran
food cost tiap menu **sebelum** apa pun ditulis) plus `updated_by` +
`laporan_harga_at` yang tersimpan di tiap baris yang dilaporkan — pelakunya
tampil sebagai `diubah_oleh` pada baris `GET /api/pembelian`.

---

## Rilis: Status meja isi/kosong (`/api/meja/status`) + gerbang tulis `/api/meja`

> **Sudah di-merge ke production** (PR #129, 29 Jul 2026).
>
> Ada migrasi DB (`0090`): tabel `meja_kosong_logs` + 2 indeks bantu. Tidak ada
> perubahan kolom pada tabel lama.

Sampai sekarang tak ada cara apa pun mengetahui meja mana yang kosong: tabel
meja hanya master data. Waiter menghafal atau berkeliling.

### 🟢 BARU — `GET /api/meja/status` dan kawan-kawannya

| Endpoint | Guna |
| --- | --- |
| `GET /api/meja/status` | `MejaStatusDto[]` — **hanya meja `dine_in`** |
| `POST /api/meja/:id/kosongkan` | bereskan meja; `{ paksa?: bool }` |
| `GET /api/meja/:id/log` | "siapa membereskan, kapan" |

Detail lengkap + alasannya: blok `/api/meja` di `docs/API-CONTRACT.md`. Tiga hal
yang paling mudah salah dipahami:

1. **Dibayar ≠ kosong.** Orang lazim bayar dulu lalu duduk. Meja baru bebas saat
   ada yang menekan Kosongkan. Jangan bikin klien mengosongkan meja sendiri
   setelah transaksi berhasil.
2. **Meja terisi tetap boleh dipilih.** Statusnya memberi tahu, bukan melarang —
   melanjutkan open bill di meja terisi wajib bisa, dan penjualan langsung di
   meja terisi juga sah. Jangan menyaring meja terisi dari pemilih meja.
   *(Disusul rilis berikutnya: bill **KEDUA** di satu meja dine-in kini ditolak
   server **409** `meja_sudah_ada_bill`. Yang dilarang cuma itu — pemilihan
   mejanya tetap bebas.)*
3. **Ruang Tunggu tidak punya status** dan tidak muncul di daftar sama sekali.
   Seluruh penjualan bawa pulang menunjuk ke satu baris itu; menandainya terisi
   akan mengunci jalur bawa pulang cabang selamanya.

Tombol Kosongkan bertahap dua: kalau meja masih punya bill belum dibayar,
permintaan pertama ditolak **409** dengan badan `{ kode: "bill_berjalan",
bill_terbuka: N }`. Tampilkan konfirmasi kedua, lalu kirim ulang dengan
`{ paksa: true }`. Tagihannya **tidak dibatalkan** — tetap ada di
`GET /api/open-bill`. **Baca `kode`, jangan mencocokkan teks pesannya** — teks
bisa berubah kapan saja.

### 🔴 WAJIB — `/api/meja` yang MENGUBAH kini tertutup untuk tim/kitchen/bar

`POST /api/meja`, `PUT /api/meja/tata-letak`, `PATCH /api/meja/:id`, dan
`DELETE /api/meja/:id` sekarang **[owner/admin/cashier]**. Klien yang memakai
token `tim`, `kitchen`, atau `bar` untuk keempatnya akan mulai mendapat **403**.

**Aplikasi kasir tidak terdampak:** token `cashier` tetap boleh menulis. Yang
justru perlu diperiksa adalah **pemilih meja** di layar Kasir — lihat poin 2 di
atas: meja terisi WAJIB tetap muncul dan tetap bisa dipilih. Menyaringnya
membuat pemasangan meja batal saat melanjutkan open bill (tagihan sah jadi tak
bisa ditagih) dan membuat `dineIn` jatuh ke nilai cadangan `true`, sehingga
pesanan bawa pulang terbukukan makan-di-tempat dengan HPP salah.

Ini menambal lubang yang sudah ada, bukan pengetatan baru yang direncanakan:
modul meja selama ini **tidak punya gerbang peran sama sekali**, sehingga akun
dapur bisa menghapus meja atau menimpa denah lewat API walau tombolnya tak ada
di layar mana pun. `GET /api/meja` sendiri **tetap [any]** dan `MejaDto` tidak
berubah satu byte pun.

Dua penjaga baru yang bisa mengejutkan: menghapus atau menonaktifkan meja yang
**masih terisi** kini ditolak **409** ("kosongkan dulu"). Sebelumnya berhasil
dan membuat tagihan yang masih hidup jadi yatim (`meja_id` ber-`onDelete: set
null`).

### ⚪️ INFO — cache ETag tidak perlu disentuh

Status okupansi sengaja **tidak** ditempel ke `GET /api/meja`. Daftar master itu
tetap ber-ETag dan tetap kena 304 seperti biasa; `GET /api/meja/status` adalah
endpoint terpisah tanpa ETag yang memang harus ditarik berkala (web memakai 30
detik).

---

## Rilis: Papan Pesanan Masuk (`/api/pesanan`) + open bill ditutup server

> **Sudah di-merge ke production** (PR #129, 29 Jul 2026).
>
> Ada migrasi DB (`0089`): enum `pesanan_status`, kolom baru di `sales` &
> `open_bills`, tabel `pesanan_logs`.

Sebelum ini sistem **tak punya konsep status pesanan sama sekali**. Baris
`sales` lahir sudah-dibayar dan tak pernah berubah lagi; satu-satunya artefak
"belum selesai" adalah open bill, yang **hanya bisa dibaca kasir**. Dapur tak
punya layar kerja apa pun untuk pesanan pelanggan — jadi pesanan "tertinggal"
tanpa ada tempat mengeceknya.

> **Papannya sendiri layar komputer cabang — mobile tak perlu membangunnya.**
> Tapi JANGAN lewati entri ini: bagian 🔴 WAJIB di bawah mengubah perilaku
> `POST /api/penjualan`, dan justru mobile yang paling terdampak karena
> **antrean sinkron offline** (`POST /api/sync`) memang mengirim ulang
> transaksi yang sama.

### 🟢 BARU — `GET /api/pesanan` dan kawan-kawannya

Papan menggabungkan **open bill yang belum dibayar** + **penjualan hari ini**
jadi satu daftar kartu, dan bisa dibaca peran `kitchen`/`bar`/`tim` — bukan
hanya kasir. Detail lengkap: blok `/api/pesanan` di `docs/API-CONTRACT.md`.

| Endpoint | Guna |
| --- | --- |
| `GET /api/pesanan` | daftar kartu (`PesananRow[]`), item disertakan inline |
| `POST /api/pesanan/:jenis/:id/status` | `dikerjakan` / `selesai` / `batal` |
| `POST /api/pesanan/:jenis/:id/sajian` | penanda bawa pulang |
| `GET /api/pesanan/:jenis/:id/log` | "siapa menandai apa, kapan" |

`:jenis` = `open_bill` atau `penjualan`. Status **ikut terbawa** saat bill
dibayar, jadi satu pesanan tetap satu kartu — bukan dua.

> **Sudah disusul rilis berikutnya.** Status pindah ke **tiap baris**; kedua
> endpoint `status`/`sajian` di atas kini pintasan "semua baris", dan ada versi
> `.../item/:itemId/...` yang menjadi tombol utamanya. Lihat entri **"Status
> pesanan turun ke SETIAP BARIS"** di paling atas dokumen ini.

### 🔴 WAJIB — jangan lagi kirim `DELETE /api/open-bill/:id` setelah membayar

`POST /api/penjualan` dengan `open_bill_id` sekarang **menutup bill-nya sendiri
di dalam transaksi yang sama**. Dua akibat langsung untuk klien:

- **Hapus panggilan `DELETE` sesudah bayar.** Sudah mubazir. Web dulu
  mengirimnya *fire-and-forget* (gagal diam-diam saat jaringan putus) dan jalur
  `POST /api/sync` **tak pernah** mengirimnya sama sekali — jadi bill hantu
  memang sudah menumpuk, cuma belum terlihat karena daftarnya hanya dibuka
  kasir. Begitu papan menayangkannya, hantu itu jadi kartu ganda.
- **Membayar bill yang sudah ditutup → `409`.** Tombol bayar tertekan dua kali
  atau antrean offline yang mengirim ulang tak lagi menghasilkan dua transaksi.
  Perlakukan `409` sebagai "sudah berhasil sebelumnya", bukan kegagalan.

`DELETE /api/open-bill/:id` sendiri **tidak dihapus** — sekarang ia
*membatalkan* (status `batal` + baris riwayat). Bill tetap hilang dari
`GET /api/open-bill` dan `GET /api/open-bill/:id` → `404` seperti dulu, jadi
alur "batalkan bill" di klien tak perlu diubah.

### 🟡 PERLU DICEK — `RiwayatTransaksiRow.sajian_takeaway`

Field baru pada daftar `GET /api/penjualan`. **Bukan pengganti `is_dine_in`.**

- `is_dine_in` = fakta pembukuan; nota, laporan, dan perhitungan bahan tetap
  memakainya. Tombol bawa-pulang di papan **tidak** menyentuhnya.
- `sajian_takeaway` = instruksi penyajian, boleh diubah dapur setelah transaksi.

Penandanya **lahir sesuai pembukuannya** (`sajian_takeaway = !is_dine_in`),
sehingga `sajian_takeaway == is_dine_in` berarti memang ada yang mengubahnya —
itu sinyal untuk badge "diubah setelah transaksi". Transaksi lama diselaraskan
otomatis saat server boot, jadi tak ada baris warisan yang salah tanda.

> **Risiko yang disadari:** `sales.pesanan_status` lahir NOT NULL DEFAULT
> `dikerjakan`, sehingga SELURUH penjualan lama bernilai `dikerjakan`. Papan
> menyaring per tanggal jadi baris lama tak pernah tampil, tapi laporan apa pun
> yang kelak menghitung "pesanan belum selesai" lintas tanggal akan salah bila
> tidak membatasi tanggalnya.

---

## Rilis: Detail produksi — BERAPA BATCH, bukan cuma gramnya (`batch_teks`)

> **Sudah di-merge ke production** (PR #128).
>
> Tidak ada migrasi DB. Dua field baru pada baris `GET /api/produksi` &
> `GET /api/pembelian`; keduanya **aditif dan opsional**.

Keluhan yang memicunya, dari layar Detail Produksi (web DAN mobile):

> *"tidak ada jumlah batch yang harus dikerjakan, hanya jumlah gramnya saja.
> Lalu tidak ada kepala tabelnya — ini 2.000 gram itu apa, terus '—' itu apa?"*

### 🟢 BARU — `batch` & `batch_teks`

`qty` menjawab **"jadinya berapa"**. Yang dikerjakan orang di dapur adalah
**mengulang resep sekian kali** — dan itu tak pernah dikirim ke klien mana pun,
jadi pelaksana harus membagi sendiri di kepala tiap kali membuka faktur.

| Field | Isi |
| --- | --- |
| `batch` | `number \| null` — mis. `3` (= `qty ÷ isi`) |
| `batch_teks` | `string \| null` — mis. `"3 batch × 700 ml"` |

`null` pada **bahan beli** (tak punya resep) dan saat `isi ≤ 1` (tak ada
pengelompokan batch — `"2.100 batch × 1 ml"` tak berarti). Bila pembagiannya tak
bulat, teksnya diberi awalan `≈` (mis. `"≈ 2,36 batch × 700 ml"`) supaya tak
terbaca sebagai angka bulat.

Tampilkan **di samping/bawah `qty_teks`, jangan menggantikannya** — keduanya
menjawab pertanyaan berbeda: berapa hasilnya, vs berapa kali masak. Teksnya
ditulis server (fungsi yang sama dipakai web) supaya keduanya mustahil berbeda,
persis alasan `qty_teks` dulu dibuat.

### 🟡 PERLU DICEK — tabel baris faktur butuh KEPALA KOLOM

Ini bukan perubahan API, tapi keluhannya menyebut mobile juga. Di web, tabel
baris faktur tak punya `<thead>` sama sekali: pembaca melihat `+2.100 ml` dan
`—` tanpa tahu kolomnya apa. Sudah diperbaiki jadi:

| Bahan diproduksi | Hasil & batch | Rak simpan |
| --- | --- | --- |
| Sambal chilli oil 📖 resep | +2.100 ml<br>🍳 3 batch × 700 ml | — |

(Untuk faktur beli: **Bahan dibeli / Jumlah / Rak simpan / Biaya**.) Kolom "—"
yang membingungkan itu adalah **rak simpan**, memang kosong sampai barang masuk
stok. Mohon beri label serupa di mobile.

---

## Rilis: Tutup kasir HITUNG BUTA + kunci hitungan + ACC selisih owner

> **Sudah di-merge ke production** (PR #127, 28 Jul 2026) — menjawab pertanyaan
> nomor 3 di balasan mobile. `POST /shift/kunci-hitungan` yang sebelumnya **404**
> kini aktif; fallback Tingkat 1 di mobile boleh tetap dipertahankan sebagai
> jaring pengaman, tapi sejak rilis ini `•••` datang dari server, bukan dari UI.
>
> Migrasi DB **0087** (`shifts.selisih_status` dkk) & **0088**
> (`shifts.hitungan_dikunci_at`) — semuanya nullable, shift lama tetap sah.

**Kontrak ini menjawab usulan `PROMPTBACKENDSELISIHKAS.md` dari tim mobile.**
Usulan itu diterima hampir seluruhnya, termasuk tiga hal yang lebih baik dari
rancangan awal server: `penjualan_tunai` **tidak** dikirim 0, `status_selisih`
punya nilai `'pas'` tersendiri, dan ada endpoint pengunci hitungan. Perbedaan
penamaan yang tersisa disebut eksplisit di bawah — server sudah **mengikuti
penamaan mobile**, jadi tak ada yang perlu diubah di sisi mobile kecuali yang
ditandai.

Server memilih **Tingkat 2** (buta di server). Tingkat 1 (buta di UI saja)
tetap jalan tanpa perubahan — lihat "jalur satu langkah" di bawah.

### 🔴 WAJIB — nama field berubah & tipe melonggar

Field pada `Shift` **berganti nama**, mengikuti usulan mobile:

| Lama | Baru |
| --- | --- |
| `buta` | `hitung_buta` |
| `selisih_status` | `status_selisih` |
| `disetujui_oleh` | `selisih_disetujui_oleh` |
| `disetujui_pada` | `selisih_diputus_pada` |
| `tolak_alasan` | `alasan_tolak` |

Dan tipe yang melonggar:

| Field | Dulu | Sekarang |
| --- | --- | --- |
| `kas_sistem` | `number` | `number \| null` |
| `penjualan_tunai` | `number` | `number \| null` |

### 🔴 WAJIB — `penjualan_tunai` bisa `null`, **bukan 0**

Untuk peran terkunci cabang (kasir/tim), selagi shift **terbuka** DAN hitungan
**belum dikunci**:

| Field | Nilai |
| --- | --- |
| `hitung_buta` | `true` |
| `kas_sistem` | `null` |
| `penjualan_tunai` | `null` |
| `selisih` | `null` |
| `modal_awal`, `jumlah_transaksi`, non-tunai | tetap terisi |

Mobile benar: mengirim `0` adalah kebohongan yang tak bisa dibedakan dari "belum
ada penjualan tunai hari ini". Server sekarang mengirim `null`. Tampilkan `•••`
bila `hitung_buta`, jangan `Rp 0`.

`modal_awal` **tidak** ikut disembunyikan (usulan mobile menyebutnya) — itu
angka yang kasir sendiri ketik saat buka kasir, dan tanpa `penjualan_tunai` ia
tak membocorkan apa pun.

**Jangan menghitung sendiri `modal_awal + penjualan_tunai` sebagai pengganti** —
itu persis yang dicegah.

### 🟢 BARU — `POST /api/shift/kunci-hitungan` (momen reveal)

```
POST /api/shift/kunci-hitungan   body: { "uang_fisik": number }
→ 200 { uang_fisik, kas_sistem, selisih }
```

Persis seperti usulan mobile. Setelah ini `GET /shift/aktif` berhenti membutakan
(shift belum ditutup), jadi layar bisa langsung menampilkan angka lengkap.

- Nominal **berbeda** dikirim ulang → **409**, body `{ error, uang_fisik,
  kas_sistem, selisih }` berisi nominal **pertama**.
- Nominal **sama** dikirim ulang → tetap **200**. Retry jaringan bukan
  kecurangan, dan menolaknya akan menyandera shift.

Tombol **Kunci hitungan** yang sudah mobile buat cocok langsung ke endpoint ini.

Baca status penguncian dari `Shift.uang_fisik != null` (dan `ditutup_pada ==
null`), **bukan** dari state lokal — kalau aplikasi ditutup di antara mengunci
dan menutup, kasir harus mendarat di langkah yang sama, bukan disuruh menghitung
ulang.

### ⚪️ `selisih_alasan` — jawabannya (a) **dan** (b)

Body `POST /shift/tutup` lengkapnya:

```
{ uang_fisik?: number(≥0)|null, catatan?: string|null,
  selisih_alasan?: string|null (max 300) }
```

- **(a) benar** — bila `selisih ≠ 0` dan `selisih_alasan` tak dikirim, server
  menyalin `catatan` ke `selisih_alasan`. **Mobile tidak perlu berubah.**
- **(b) juga benar** — `selisih_alasan` diterima sebagai field terpisah, dan
  menang bila keduanya dikirim. Pakai ini kalau nanti mau memisahkan "catatan
  penutupan" dari "alasan selisih" di UI.

Urutannya: `selisih_alasan?.trim() || catatan?.trim() || null`, dan hanya
diisi saat `selisih ≠ 0` (shift `pas` menyimpan `catatan` saja).

**Soal kekhawatiran field asing:** validasinya **tidak** strict — field yang tak
dikenal diabaikan (di-strip), bukan ditolak. Jadi mengirim field yang belum
pasti diterima tak akan menggagalkan penutupan shift. Sudah dikunci di
verify-api: penutupan diuji dengan satu field karangan ikut di body.

### 🟡 PERLU DICEK — `POST /shift/tutup`: `uang_fisik` jadi opsional

- Sudah `kunci-hitungan` → `uang_fisik` boleh dihilangkan (diambil dari yang
  terkunci). Bila tetap dikirim dan **berbeda** → **409**.
- Belum mengunci → `uang_fisik` **wajib**; tanpa itu **400**. Inilah jalur satu
  langkah, jadi klien Tingkat 1 tetap berjalan tanpa perubahan kode.

### 🟢 BARU — `status_selisih` punya nilai `'pas'`

| Nilai | Arti |
| --- | --- |
| `null` | shift masih **terbuka** — belum ada yang dinilai |
| `"pas"` | sudah ditutup, uang fisik sama dengan kas sistem, tak perlu persetujuan |
| `"menunggu"` | ada selisih, owner/admin belum memutuskan |
| `"disetujui"` / `"ditolak"` | sudah diputuskan |

Usulan mobile diterima: memakai `null` untuk dua makna sekaligus membuat klien
tak bisa membedakan "belum ditutup" dari "tidak ada selisih".

Ambang "pas" adalah **0,005** — itu murni pembulatan `numeric(14,2)`, **bukan**
toleransi bisnis (lihat jawaban pertanyaan 1).

Field pendamping: `selisih_alasan` (keterangan kasir), `selisih_disetujui_oleh`,
`selisih_diputus_pada`, `alasan_tolak`, dan `hitungan_dikunci_pada`
(ISO `string | null` — jejak audit, `null` bila ditutup satu langkah tanpa
mengunci; boleh tidak ditampilkan).

`POST /shift/tutup` mengisi `status_selisih` otomatis. Kasir tak pernah bisa
mengubahnya.

**`selisih_disetujui_oleh` terisi saat DITOLAK juga.** Namanya memang warisan
kolom DB dan menyesatkan — maknanya **pemutus**, bukan "yang menyetujui". Parsing
mobile ("diputus oleh" untuk kedua kasus) sudah benar; tak ada field lain yang
diisi saat penolakan. Namanya sengaja tidak diubah lagi karena mobile sudah
rilis dengan nama ini — pasangannya `selisih_diputus_pada` menegaskan maknanya.

**Field putusan ada di SEMUA endpoint yang mengembalikan `Shift`** — termasuk
`GET /shift` (riwayat cabang), jadi penanda "⏳ menunggu / ✅ disetujui / ❌
ditolak" di layar Tutup Kasir memang berfungsi: kasir bisa melihat nasib
selisihnya sendiri tanpa akses ke layar owner. Daftarnya: `GET /shift/aktif`,
`GET /shift`, `GET /shift/:id`, respons `POST /shift/tutup`, dan respons
`POST /shift/:id/selisih/putuskan`. Keduanya dikunci di verify-api.

### 🟢 BARU — putusan owner & daftar yang menunggu

```
POST /api/shift/:id/selisih/putuskan
body: { "status": "disetujui" | "ditolak", "alasan_tolak"?: string }
```

- **409** bila sudah pernah diputuskan — *"Selisih shift ini sudah disetujui —
  tidak bisa diputuskan lagi"*, pola sama dengan `POST /pengajuan/:id/putuskan`.
- `alasan_tolak` **wajib** saat `ditolak` (400 bila kosong).
- Tidak mengubah angka apa pun; kasir yang memanggilnya dapat **403**.

```
GET /api/shift/selisih?status=menunggu[&branch_id=]
→ SelisihKasRow[]  (maks 50, urut tutup terbaru)
   { id, branch_nama, ditutup_oleh, ditutup_pada, kas_sistem,
     uang_fisik, selisih, catatan, status_selisih }
```

`status` menerima `pas` / `menunggu` / `disetujui` / `ditolak` (default
`menunggu`). `catatan` = `selisih_alasan` bila ada, jika tidak `catatan`
penutupan. Owner/admin saja (**403** untuk kasir).

Sengaja **tidak** ditempel ke `GET /shift/pantau` seperti alternatif yang mobile
tawarkan: `/pantau` bicara soal shift yang sedang berjalan **hari ini**, satu
baris per cabang — sedangkan selisih yang menunggu bisa berasal dari shift
kemarin di cabang yang hari ini belum buka. Baris itu takkan pernah punya tempat
di `/pantau`.

### ⚪️ Jawaban tiga pertanyaan di dokumen mobile

1. **Ambang toleransi selisih?** ~~Tidak ada~~ — **disepakati BELUM dipasang**
   (balasan mobile). Catatan aslinya tetap di sini sebagai alasan:
   tidak ada, dan sengaja belum dibuat.
   `0,005` di server murni pembulatan desimal. Toleransi bisnis (mis. "≤ Rp1.000
   dianggap pas") adalah **kebijakan perusahaan**, bukan konstanta — dan
   memasangnya sekarang berarti selisih di bawah ambang tak pernah sampai ke
   owner. Kalau memang diinginkan, server akan menambahkannya sebagai setelan
   perusahaan dan mengirimkannya sebagai `ambang_selisih` supaya web & mobile
   tidak menghitung sendiri-sendiri. Beri tahu saja.
2. **Setelah owner menolak?** Asumsi mobile **benar**: shift tetap tertutup,
   angka tidak diubah sama sekali, dan kasir tidak diminta menghitung ulang.
   Penolakan hanyalah penanda untuk ditindaklanjuti di luar aplikasi. Server
   memang tak menyediakan jalan untuk membuka kembali shift yang sudah ditutup.
3. **Notifikasi owner?** Ya — `GET /shift/selisih?status=menunggu` adalah sumber
   badge-nya; jumlah barisnya = angka di badge. Web memakai endpoint yang sama
   dan mem-poll tiap 60 detik saat halaman Operasional terbuka.

### ⚪️ Web sudah ikut dibenahi

Laporan lapangan yang memicu pekerjaan ini ("Kas seharusnya Rp 255.000"
terpampang di atas kolom uang fisik yang masih kosong) datang dari layar **web**,
dan halaman itu **sudah** ikut diubah di PR yang sama — bukan hanya server:
Tutup Kasir kini dua langkah (isi nominal → **Kunci Hitungan** → angka terbuka →
tutup), dan sebelum dikunci semua angka tunai tampil `•••`. Jadi begitu rilis ini
tayang, web dan mobile menutup celah yang sama pada hari yang sama.

### ⚪️ Catatan operasional

Kasir salah ketik nominal lalu terlanjur mengunci **tidak bisa membatalkannya**
— itu konsekuensi yang disengaja dari anti-pancing. Yang terjadi: shift ditutup
dengan selisih besar, lalu **owner menolaknya**. Alurnya sudah menangani kasus
ini; tak ada shift yang tersangkut. Kalau di lapangan ternyata terlalu sering,
server bisa menambah "buka kunci" khusus owner — sebut saja.

---

## Rilis: Realisasi qty boleh lebih dari RAB

> **Sudah di-merge ke production** (PR #127).
>
> Tidak ada migrasi DB. **Satu batasan dicabut** di `POST /api/{mod}/tahap/:id`,
> plus satu field baru di baris faktur.

### 🔴 WAJIB — `items[].qty` tak lagi dibatasi qty baris

Dulu `items[].qty` yang melebihi qty baris ditolak **400** (*"Qty maju melebihi
qty baris"*). Itu keliru: RAB adalah **rencana**, bukan pagu. Sayur
direncanakan 900 gr tapi hanya dijual per kilo → yang benar-benar dibeli
1.000 gr, dan angka itulah yang harus tercatat.

Sekarang satu-satunya batas adalah **qty > 0**.

| `items[].qty` vs qty baris | Yang terjadi |
| --- | --- |
| **kurang** | **split** — bagian yang maju jadi baris BARU, sisanya tetap jadi tugas |
| **sama** | seluruh baris maju apa adanya |
| **lebih** | seluruh baris maju, `qty` **diperbarui ke angka realisasi**; tak ada sisa tugas |

**Klien yang memblokir input di sisi UI (`max = qty baris`) harus melepasnya** —
kalau tidak, kasus paling umum (beli per kemasan) tetap mustahil dicatat.

### 🟢 BARU — `harga_tebakan` pada baris `GET /api/produksi` & `/api/pembelian`

`true` = `total_harga` baris itu **belum pernah dilihat manusia**: estimasi RAB,
belanja otomatis, atau hasil skala saat realisasi melebihi rencana. Baris
bertanda ini **dikecualikan dari kolam median harga acuan** — tanpa itu harga
acuan menyeret dirinya sendiri naik.

Berguna untuk menandai di UI mana harga yang masih perkiraan.

⚪️ **Harga saat qty lebih:** kirim `items[].harga` bila tahu harga riilnya —
itu menang dan menandai baris `harga_tebakan: false`. Bila tidak, server
menskalakan harga RAB (`total_harga × qty_baru ÷ qty_lama`) dan menandainya
`harga_tebakan: true`.

---

## Rilis: Isi menu untuk pembeli (`MenuDto.deskripsi`)

> **Sudah di-merge ke production** (PR #126) — endpoint sudah mengirim
> `deskripsi` sejak saat itu.
>
> Migrasi DB **0086** (`menus.deskripsi`, nullable — tak ada backfill, menu lama
> bernilai `null`). **Tak ada yang rusak**: field baru, opsional.

### 🟢 BARU — `MenuDto.deskripsi`

Daftar menu kini bisa memuat **isi tiap menu** untuk pembeli:

```
Premium Basooopa A (PBA)                                Rp 34.000
  1 baso urat besar, 2 baso kecil, 2 baso aci, 1 mie
```

| Field | Isi |
| --- | --- |
| `deskripsi` | `"1 baso urat besar, 2 baso kecil, 1 mie"` atau `null` |

Tampilkan di bawah nama menu (teks kecil, warna redup) pada layar daftar menu
dan kartu menu kasir. `null` → jangan tampilkan baris apa pun.

**Dikirim & diterima di:** `GET /api/menu`, `GET /api/menu/:id`,
`POST /api/menu`, `PUT /api/menu/:id`. Maksimum 500 karakter; `""` atau spasi
saja disimpan sebagai `null`, jadi klien cukup memeriksa satu bentuk "kosong".

⚠️ `PUT /api/menu/:id` tetap **perbarui-sebagian**: tak mengirim `deskripsi`
berarti isi menu lama dipertahankan. Kirim `""` atau `null` eksplisit untuk
mengosongkannya.

### ⚪️ INFO — kenapa BUKAN diturunkan dari `komponen`

Godaan pertamanya adalah menyusun teks ini otomatis dari resep. Data nyata
menunjukkan itu salah: resep adalah dokumen **biaya**, bukan deskripsi hidangan.

- Takarannya boleh pecahan hasil konversi gram — di katalog Basooopa ada baris
  `0,7576 butir Baso halus kecil`, yang mustahil dicetak di daftar menu.
- Memuat KEMASAN (kresek/plastik take away) dan PELENGKAP (saos & sambal) yang
  bukan "isi" yang dijanjikan ke pembeli.
- Angkanya pun kerap berbeda dari yang ingin diiklankan: resep menyebut
  3 baso aci, sementara menu cetaknya menulis 2.

Web menyediakan tombol **"Ambil dari resep"** yang hanya membuat **draf**
(kemasan & pelengkap dibuang, pecahan dibulatkan ke atas), lalu teksnya
dirapikan pemilik. Mobile tak perlu meniru tombol itu — cukup **tampilkan
`deskripsi` apa adanya**.

---

## Rilis: Satuan kiriman ditulis SERVER (`qty_teks`)

> **Sudah di-merge ke production** (PR #125).
>
> **Tidak ada migrasi DB.** Lanjutan langsung dari koreksi satuan di bawah —
> kali ini bukan cuma dokumentasi, tapi field baru yang membuat salah satuan
> tidak mungkin lagi terjadi.

### 🔴 WAJIB — pakai `qty_teks`, berhenti merangkai satuan sendiri

Koreksi kontrak di bawah menjelaskan bahwa `qty` selalu dalam `satuan`. Karena
mobile ditulis Flutter (tak bisa mengimpor paket `shared` yang dipakai web),
aturan itu tetap harus diketik ulang di sisi mobile — dan di situlah "900 kg"
lahir. Sekarang **server yang menulis teksnya**, jadi tak ada lagi yang perlu
ditebak:

| Field baru | Isi | Sifat |
| --- | --- | --- |
| `qty_teks` | `"900 gr"` | **tampilkan apa adanya** |
| `qty_setara` | `"≈ 0,9 kg"` / `null` | pelengkap — boleh di samping, **tak boleh menggantikan** |

```dart
// ❌ jangan lagi
Text('${row.qty} ${row.satuanBeli ?? row.satuan}');

// ✅ cukup
Text(row.qtyTeks);
if (row.qtySetara != null) Text(row.qtySetara!, style: kecilAbuAbu);
```

Angkanya sudah diformat gaya Indonesia (`2.000`, `0,9`) — jangan diformat ulang.
`qty` mentah tetap dikirim untuk perhitungan; `qty_teks` khusus tampilan.

**Endpoint yang sudah membawanya:**

| Endpoint | Field |
| --- | --- |
| `GET /api/transfer-stok` (`items[]`) | `qty_teks`, `qty_setara` |
| `GET /api/transfer-stok/saldo` | `tersedia_teks`, `tersedia_setara` (sisa siap kirim) |
| `GET /api/penerimaan` | `qty_teks`, `qty_setara`, `qty_dipesan_teks` |
| `GET /api/produksi`, `GET /api/pembelian` | `qty_teks`, `qty_setara` |

Empat kasus dari faktur PB-0058 dikunci uji otomatis dan sekarang berbunyi:

| Bahan | `qty_teks` | `qty_setara` |
| --- | --- | --- |
| Sayur | `900 gr` | `≈ 0,9 kg` |
| Mie basah | `2.000 gr` | `2 kg` |
| Air Mineral 330 ml | `24 botol` | `1 dus` |
| Air biasa | `15.000 ml` | `15 liter` |

⚪️ `satuan`, `satuan_beli`, `isi`, dan `is_batch` **tetap dikirim** — tak ada
yang dihapus, jadi layar yang belum diperbarui tidak rusak. Tapi selama masih
merangkai sendiri, layar itu masih menampilkan satuan yang salah.

---

## Rilis: Kiriman ikut aturan kemasan belanja

> **Sudah di-merge ke production** (PR #125).
>
> **Tidak ada migrasi DB.** Satu aturan validasi baru pada dua endpoint kiriman,
> plus tiga field baru di `TransferStokSaldoRow`.

### 🔴 WAJIB — qty kiriman ditolak bila bukan kelipatan kemasan

Barang yang hanya bisa **DIBELI** per kemasan utuh sekarang juga hanya boleh
**DIKIRIM** per kemasan utuh. Sayur yang dibeli per kg tak bisa dikirim 900 gr.

Berlaku di:

- `POST /api/transfer-stok`
- `POST /api/produksi/kirim-hasil/:fakturId`

**Kapan aturannya menyala** — ketiganya harus benar:

| Syarat | Nilai |
| --- | --- |
| `pengadaan` | `"beli"` |
| `isi` | `> 1` |
| `boleh_eceran` | `false` |

Lalu `qty` (selalu dalam `satuan` kerja — lihat koreksi satuan di bawah) wajib
kelipatan `isi`.

**Bahan `pengadaan: "produksi"` SENGAJA tidak ikut aturan ini.** Di sana `isi`
adalah **ukuran batch**, bukan kemasan fisik: CK memproduksi 100 butir baso lalu
mengirim 40 butir ke cabang adalah alur normal, dan mengunci kelipatan 100 akan
membuat cabang tak bisa dilayani.

**Pengecualian "kirim habis":** bila `qty` sama persis dengan seluruh sisa yang
boleh dikirim (`saldo − dalam_jalan`), kiriman tetap diterima walau bukan
kelipatan. Tanpa ini sisa 900 gr terjebak selamanya di gudang asal.

Pesan 400-nya sudah bisa langsung ditampilkan apa adanya:

```
"Sayur" hanya bisa dikirim per kemasan penuh — 1 kg = 1000 gr.
Kirim 1000 atau 2000 gr, bukan 1500 gr.
```

### 🟢 BARU — `TransferStokSaldoRow` += `isi`, `satuan_beli`, `wajib_kelipatan`

`GET /api/transfer-stok/saldo` kini mengirim bahan yang dibutuhkan untuk
memvalidasi di sisi UI, **sebelum** user menunggu 400 dari server:

```dart
bool qtySalah(SaldoRow r, double qty) {
  if (!r.wajibKelipatan || r.isi <= 1) return false;
  final sisa = r.saldo - r.dalamJalan;
  if ((qty - sisa).abs() < 1e-6) return false;      // kirim habis
  final k = qty / r.isi;
  return (k - k.roundToDouble()).abs() >= 1e-6;
}
```

Tampilkan petunjuknya di bawah input qty, mis.
*"Kelipatan 1000 gr (1 kg) — kirim 1000 atau 2000 gr"*. Web sudah melakukan ini
di halaman Transfer Stok; mobile sebaiknya sama supaya user tak kena tolak
mendadak.

⚪️ Urutan pemeriksaan di server: **kecukupan stok dulu**, kelipatan kemasan
belakangan. Jadi qty melebihi stok tetap memberi pesan "stok kurang", bukan
pesan kemasan yang menyesatkan.

---

## Koreksi kontrak: satuan baris faktur (`qty` vs `satuan_beli` vs `is_batch`)

> **Tidak ada perubahan API.** Ini klarifikasi kontrak yang selama ini kurang
> tegas — dan satu bug tampilan di aplikasi mobile yang perlu diperbaiki.

### 🔴 WAJIB — baris faktur di mobile menampilkan satuan yang salah

Pada faktur yang sama (PB-0058), web dan mobile menulis angka yang **sama persis**
tapi satuan yang **berbeda**:

| Bahan | Web (benar) | Mobile (salah) |
| --- | --- | --- |
| Sayur | `900 gr` | `900 kg` ← beda **1000×** |
| Mie basah | `2.000 gr` | `2000 batch` |
| Air Mineral 330 ml | `24 botol` | `24 batch` |
| Air biasa | `15.000 ml` | `15000 batch` |

Angkanya tidak salah — **labelnya** yang salah. Mobile memasangkan `qty` dengan
`satuan_beli` (atau dengan kata "batch" saat `is_batch` true), padahal:

**`qty` SELALU dinyatakan dalam `satuan` (satuan kerja/resep).**

Saat faktur dibuat, server sudah mengonversi input ke satuan kerja —
`qty = mode === "batch" ? jumlah × isi : jumlah`. Jadi begitu baris tersimpan,
`qty` tidak pernah lagi berada dalam satuan kemasan, **sekalipun `is_batch`
true**. `is_batch` itu catatan **cara input**, bukan satuan.

**Perbaikannya satu baris:** tampilkan `qty` bersama **`satuan`**.

```dart
// ❌ salah — dua-duanya bikin 900 gr terbaca sebagai 900 kg / 900 batch
final label = row.isBatch ? 'batch' : (row.satuanBeli ?? row.satuan);

// ✅ benar
final label = row.satuan;
```

`satuan_beli` hanya untuk **input pembelian** dan **dokumen belanja**. Bila
memang mau menampilkan setara kemasannya, hitung `qty ÷ isi` dan lewati bila
`satuan_beli` null atau `isi ≤ 1` — mis. Sayur `900 ÷ 1000` → "≈ 0,9 kg".

Tabel lengkapnya ada di `docs/API-CONTRACT.md` bagian
`/api/produksi` dan `/api/pembelian`.

---

## Rilis: Tiga angka yang tak boleh berubah diam-diam

> **Sudah di-merge ke production** (PR #125).
>
> Migrasi DB **0085** (`open_bill_items.harga_satuan` + `menu_nama`).
> **Dua kontrak berubah** — `PUT /api/menu/:id` dan `OpenBillItemDto`. Baca 🔴
> dan 🟡 di bawah sebelum rilis berikutnya.

### 🔴 WAJIB — `PUT /api/menu/:id` sekarang PERBARUI SEBAGIAN

Dulu `PUT` memakai skema yang sama dengan `POST`, lengkap dengan nilai default.
Artinya klien yang hanya ingin mengganti satu field **ikut menghapus** yang lain:

| Tidak dikirim | Dulu | Sekarang |
| --- | --- | --- |
| `komponen` | **seluruh resep menu terhapus** | resep dipertahankan |
| `image_url` | foto terhapus | foto dipertahankan |
| `is_active` | menu terarsip **aktif kembali** | status dipertahankan |
| `kode` | kode digenerate ulang | kode lama dipertahankan |
| `branch_ids` | (sudah dipertahankan) | tak berubah |

Sekarang **`undefined` = jangan sentuh**; `null`/`[]` eksplisit tetap berarti
"kosongkan" (`{"komponen":[]}` mengosongkan resep, `{"image_url":null}` menghapus
foto, `{"kode":""}` menggenerate ulang kode).

**Yang perlu dikerjakan:**
- Kirim `PUT` **parsial** untuk edit sebagian — jauh lebih aman dan kini sah,
  termasuk `PUT {"harga_jual":25000}` saja (validasi paket/reguler dijalankan
  atas nilai hasil gabungan, jadi tak lagi ditolak "wajib punya mult").
- **Bila selama ini mengandalkan ganti-total untuk mengosongkan resep**, mulai
  kirim `komponen: []` eksplisit.
- Klien yang memang selalu mengirim body penuh **tidak perlu berubah apa pun**.

### 🔴 WAJIB — open bill mengunci harga; kirim `open_bill_id` saat bayar

`open_bill_items` dulu hanya menyimpan `menu_id` + `qty`, jadi bill yang dibuka
hari ini lalu dibayar besok ditagih harga menu **terbaru** — bukan harga yang
disepakati pembeli. Sekarang tiap baris membawa `harga_satuan` dan `menu_nama`
hasil snapshot **server** saat baris dibuat.

`OpenBillItemDto` bertambah tiga field: **`id`**, `menu_nama`, `harga_satuan`.

**Yang perlu dikerjakan:**
1. **Tampilkan/hitung total bill dari `harga_satuan`**, bukan dari `harga_jual`
   di katalog menu. Bila keduanya berbeda, beri tanda bahwa yang berlaku adalah
   harga saat memesan.
2. **`PUT /api/open-bill/:id` → sertakan `items[].id`** untuk baris yang sudah
   ada. Server memasangkan baris kiriman ke baris lama: `id` dulu, lalu sisanya
   dicocokkan per `menu_id` berurutan — jadi klien lama yang belum mengirim `id`
   **tetap aman**, kecuali bila satu menu muncul di lebih dari satu baris. Baris
   tanpa pasangan = tambahan baru → memakai harga hari ini.
3. **Saat membayar (`POST /api/penjualan`)** kirim `open_bill_id` transaksi +
   `items[].open_bill_item_id` per baris yang berasal dari bill. Tanpa itu,
   pembayaran memakai harga menu hari ini dan kuncinya sia-sia.
   Server menolak **400** bila `open_bill_item_id` bukan milik bill tersebut,
   tak cocok `menu_id`-nya, atau dikirim tanpa `open_bill_id`; **404** bila
   bill-nya bukan milik cabang itu. `qty` bebas berubah saat pembayaran.

Yang dikunci hanya **harga jual**. `hpp_satuan` tetap dihitung saat pembayaran
dari resep × harga acuan bahan saat itu — biaya bahan memang biaya saat
disajikan.

> **Data lama:** bill yang masih terbuka saat migrasi dikunci ke harga menu
> **saat migrasi** — harga saat bill itu dibuat memang tak pernah tersimpan.

### 🟡 PERLU DICEK — setelan Metode HPP kini benar-benar dipakai (dan labelnya dikoreksi)

Setelan `companies.metode_hpp` tersimpan tapi tak pernah dibaca: kartu
persediaan **selalu** FIFO apa pun pilihan owner. Sekarang setelan itu
dihormati di `GET /api/stok/fifo/:ingredientId`.

- **Aliran barang tetap FIFO** — `lots[].terpakai`/`sisa`, kedaluwarsa, dan
  `saldo` tidak berubah sedikit pun. Yang mengikuti setelan hanya
  `pemakaian[].hpp`.
- Mode `average` memakai **rata-rata bergerak** seluruh sisa stok sesaat sebelum
  barang keluar. Di mode ini `pemakaian[].rincian` (lot fisik yang keluar)
  **sengaja tidak menjumlah** ke `hpp` — jangan tampilkan seolah-olah begitu.
- `FifoPemakaian` bertambah **`harga_rata: number | null`** — terisi hanya di
  mode `average`, dan `null` bila rata-ratanya tak bisa dihitung (ada sisa lot
  tanpa harga, atau qty jatuh ke stok minus).
- **Dampak angka:** perusahaan bermetode `average` (nilai bawaan) akan melihat
  `hpp` pemakaian **berbeda dari sebelumnya**. Angkanya sekarang benar; yang
  dulu keliru.

⚪️ **INFO — HPP di laporan laba-rugi TIDAK memakai setelan ini** dan tidak
pernah memakainya. `sale_items.hpp_satuan` dikunci saat pembayaran dari
**resep × harga acuan bahan** saat itu, lalu laporan menjumlah snapshot itu.
Teks bantu di aplikasi web yang menyebut setelan ini "dasar hitung laba-rugi"
sudah dikoreksi — samakan bila layar mobile menyalin kalimat lamanya.

---

## Rilis: Harga menu berubah sendiri — lacak, setop, perbaiki

**Sudah di-merge ke production.**

> Migrasi DB **0084** (`companies.food_cost_maks`, `productions.harga_tebakan`,
> tabel `menu_price_logs`). **Tidak ada endpoint lama yang berubah kontraknya.**
> Satu perubahan **perilaku** di `POST /api/pembelian/laporan-harga/:fakturId` —
> baca 🟡 di bawah.

### Latar: kenapa food cost naik tanpa ada yang mengubah harga jual

`hpp`, `harga_saran`, `harga_jual_bulat`, dan `food_cost_persen` **tidak pernah
disimpan** — server menghitungnya ulang tiap request dari `ingredients.harga_beli
÷ isi` yang berlaku saat itu. Yang tersimpan hanya `menus.harga_jual`. Karena
`food_cost = hpp ÷ harga_jual`, food cost bisa melonjak serempak di semua menu
walau tak satu pun menu disimpan ulang. **Jangan cache `hpp`/`food_cost_persen`
di sisi klien lebih lama dari daftar menunya sendiri.**

### 🟡 PERLU DICEK — kolam median harga acuan kini menyaring TEBAKAN

`POST /api/pembelian/laporan-harga/:fakturId` menyegarkan `ingredients.harga_beli`
ke **median** riwayat pembelian. Sebelumnya kolam median memuat semua lot
dikonfirmasi yang punya `total_harga` — termasuk baris faktur yang dibuat
**tanpa** harga, yang `total_harga`-nya cuma tebakan `qty × harga acuan saat itu`.
Akibatnya harga acuan menyeret dirinya sendiri (acuan → tebakan → median →
acuan) dan HPP seluruh menu hanyut naik.

Sekarang kolam median hanya memuat lot yang harganya **pernah dilihat manusia**
(`productions.harga_tebakan = false`): harga diisi di `POST /{mod}/faktur`,
dilaporkan lewat endpoint laporan harga, atau direalisasi lewat
`POST /{mod}/tahap` (`items[].harga`).

**Yang perlu dicek di mobile:** bila aplikasi membuat faktur beli **tanpa**
`total_harga`, lot itu kini tak lagi ikut menentukan harga acuan sampai
harganya dilaporkan. Ini yang diinginkan — tapi kalau layar Anda menampilkan
"harga acuan" hasil hitungan sendiri, angkanya bisa berbeda dari server.

### 🟢 BARU — `perbarui_acuan` pada Laporan Harga (default `true`)

```jsonc
POST /api/pembelian/laporan-harga/:fakturId
{ "items": [{ "id": "…", "total_harga": 42000 }],
  "perbarui_acuan": false }   // opsional
```

**Bawaannya `true`, jadi klien lama tak berubah perilaku.** Kirim `false` untuk
mencatat nota tanpa menyentuh harga acuan bahan (nota beli eceran darurat yang
tak mewakili harga pasar). Mencatat nota ≠ mengubah harga acuan — kalau layar
mobile punya tombol Laporan Harga, sebaiknya kalimat itu ikut ditampilkan.

### 🟢 BARU — pratinjau dampak sebelum menyimpan

`POST /api/pembelian/laporan-harga/:fakturId/dampak` (owner/admin, beli saja) —
body sama dengan endpoint simpan, **tidak menulis apa pun**, mengembalikan
`DampakLaporanHarga`:

| Field | Isi |
| --- | --- |
| `food_cost_maks` | ambang food cost perusahaan (%) |
| `bahan[]` | `acuan_lama` → `acuan_baru` per bahan + `jumlah_menu_terdampak` |
| `menu_lewat_ambang[]` | menu aktif yang **menyeberang** ambang gara-gara laporan ini |

POST (bukan GET) karena dampaknya bergantung pada angka yang sedang **diketik**
user, bukan yang sudah tersimpan. Server memakai fungsi hitung yang sama dengan
endpoint simpan, jadi pratinjau tak bisa berbeda dari hasilnya.

### 🟢 BARU — Analisis Harga + terapkan harga saran massal

| | |
| --- | --- |
| `GET /api/menu/analisis-harga` | **owner/admin** — `AnalisisHargaRow[]`, urut food cost menurun |
| `GET /api/menu/:id/riwayat-harga` | **owner/admin** — `MenuPriceLogRow[]` (maks 50, terbaru dulu) |
| `POST /api/menu/terapkan-saran` | **owner/admin** — `{ ids: uuid[] }` → `TerapkanSaranHasil` |

`AnalisisHargaRow` = `MenuDto` + `menu_diperbarui` + `food_cost_maks` +
`penyumbang[]` (maks 5 bahan penyumbang HPP terbesar). Kunci pembacaannya:
sandingkan `menu_diperbarui` dengan `penyumbang[].bahan_diperbarui` — kalau
tanggal bahan **lebih baru** dari tanggal menu, yang bergerak adalah harga
bahan, bukan harga jual.

`POST /api/menu/terapkan-saran` menyetel `harga_jual = harga_jual_bulat` yang
**dihitung ulang di server**; angka yang dikirim klien diabaikan. Ini mengubah
harga yang ditagih ke pembeli — **wajib konfirmasi eksplisit** yang menyebut
jumlah menu dan total perubahan rupiah sebelum memanggilnya.

### ⚪️ INFO — riwayat harga jual menu

`POST /api/menu` menulis baris pembuka (`sebab: "buat"`, `harga_lama: null`).
`PUT /api/menu/:id` menulis baris `"manual"` **hanya bila `harga_jual` atau
markup benar-benar berubah** — menyimpan ulang foto/resep tidak menambah baris.

### ⚪️ INFO — ambang food cost perusahaan

`PATCH /api/company` menerima `food_cost_maks` (0..100, default **40**).
Tersedia di `GET /api/company` sebagai `foodCostMaks` (respons company memakai
camelCase kolom DB, bukan snake_case seperti DTO lain).

---

## Rilis: Laporan kebersihan harian (tim CK + seluruh tim cabang)

> **Sudah di-merge ke production** (PR #124). Migrasi DB **0083** (enum
> `kebersihan_sesi` + tabel `cleaning_areas`, `cleaning_reports`,
> `cleaning_report_items`). Perubahan API **aditif** — tak ada endpoint lama
> yang berubah perilaku.

### 🟢 BARU — `/api/kebersihan`: karyawan melapor per sesi, owner membaca rekap harian

Tiap karyawan (tim CK maupun tim cabang) mengisi checklist kebersihan untuk
sesi **pagi / siang / malam**, lengkap dengan foto bukti. Owner membacanya
sebagai rekap **satu kotak satu hari** berisi laporan semua tim.

| | |
| --- | --- |
| `GET /api/kebersihan/area` | daftar area checklist untuk lokasi pemanggil |
| `POST\|PATCH\|DELETE /api/kebersihan/area[/:id]` | **owner/admin** — master area |
| `GET /api/kebersihan/rekap` | **owner/admin** — `?bulan=` `?branch_id=` `?sesi=` |
| `GET /api/kebersihan/ringkas` | **owner/admin** — `{ tanggal, total, kotor }` untuk badge |
| `GET /api/kebersihan` | `?dari=` `?sampai=` `?branch_id=` `?sesi=` |
| `GET /api/kebersihan/:id` | pemilik atau owner/admin |
| `POST /api/kebersihan` | semua peran, atas nama diri sendiri |
| `PATCH /api/kebersihan/:id` | **pemilik**, hanya di hari yang sama |
| `PATCH /api/kebersihan/:id/catatan` | **owner/admin** — balasan untuk pelapor |
| `DELETE /api/kebersihan/:id` | pemilik (hari itu) atau owner/admin |

**Lima hal yang mudah salah kalau tidak dibaca:**

1. **Jangan kirim `tanggal`.** Server menurunkannya dari zona waktu perusahaan.
   Field itu diabaikan diam-diam, jadi laporan tak bisa dibuat mundur — jangan
   bangun UI "pilih tanggal" untuk pengisian.
2. **Jangan kirim `branch_id` saat membuat laporan.** Diambil dari keanggotaan
   pelapor. Akun tanpa cabang → **400**.
3. **Foto wajib minimal satu per laporan.** Kalau semua baris `foto_url` kosong
   → **400 "Lampirkan minimal 1 foto bukti"**. Kunci tombol Kirim di klien
   supaya galat ini tak pernah terlihat pengguna.
4. **Satu laporan per sesi per hari.** Mengirim sesi yang sama dua kali →
   **409**; tampilkan tombol "Perbarui" (`PATCH`), bukan pesan galat mentah.
5. **Peran terkunci cabang hanya melihat laporan MILIKNYA** — sama seperti
   `/pengajuan`. `branch_id` diabaikan untuk mereka.

Tiga sesi resmi (konstanta `SESI_KEBERSIHAN`) — pakai apa adanya:

| kode | label |
| --- | --- |
| `pagi` | 🌅 Pagi |
| `siang` | ☀️ Siang |
| `malam` | 🌙 Malam |

**Master area** punya `branch_id` yang boleh `null` = berlaku di semua lokasi;
terisi = khusus lokasi itu (mis. "Chiller" hanya untuk Central Kitchen).
Karyawan hanya menerima area yang berlaku untuk cabangnya, dan memakai area
milik cabang lain ditolak **400**.

**Riwayat tahan hapus:** tiap baris checklist menyimpan salinan nama area
(`area_nama`). Kalau owner menghapus areanya, `area_id` jadi `null` tapi nama
tetap terbaca — tampilkan `area_nama`, jangan lookup ke master.

**Bentuk rekap dibalik dari rekap absen.** `RekapKebersihanDto.hari[]` adalah
**day-major**: satu entri = satu hari (terbaru dulu) berisi `laporan[]` semua
tim hari itu, plus `total`, `area_kotor`, dan `sesi.{pagi,siang,malam}`. Hari
tanpa laporan tetap dikirim dengan `total: 0` — jangan disaring, justru hari
bolong itulah yang ingin dilihat owner.

DTO baru: `AreaKebersihanDto`, `LaporanKebersihanItem`, `LaporanKebersihanDto`,
`LaporanKebersihanRingkas`, `RekapKebersihanHari`, `RekapKebersihanDto`
(Lampiran A pada `docs/API-CONTRACT.md`).

---

## Rilis: Pengajuan cuti & libur + rekap absen bulanan

> **Sudah di-merge ke production.** Migrasi DB **0082** (tabel `leave_requests`
> + 3 enum). Perubahan API **aditif** — tak ada endpoint lama yang berubah
> perilaku.

### 🟢 BARU — `/api/pengajuan`: karyawan mengajukan cuti/libur, owner/admin ACC

Sebelum ini ketidakhadiran hanya berarti "tidak ada baris di `attendances`" —
tak terbedakan antara alpa, cuti, dan libur yang memang disepakati. Sekarang ada
alurnya.

| | |
| --- | --- |
| `GET /api/pengajuan` | `?status=` `?dari=` `?sampai=` `?branch_id=` |
| `POST /api/pengajuan` | semua peran, atas nama diri sendiri |
| `PATCH /api/pengajuan/:id` | **owner/admin** — `{ status: "disetujui"\|"ditolak", alasan_tolak? }` |
| `DELETE /api/pengajuan/:id` | pemohon membatalkan miliknya selama masih `menunggu` |

**Dua hal yang mudah salah kalau tidak dibaca:**

1. **Jangan kirim `jenis`.** Server menurunkannya sendiri dari `kategori`
   (`cuti` vs `libur`). Kalau kalian mengirimnya, field itu diabaikan.
2. **Peran terkunci cabang (`cashier`/`tim`/`kitchen`/`bar`) hanya melihat
   pengajuan MILIKNYA** — beda dari `GET /absensi` yang memang terbuka
   se-cabang. Pengajuan memuat alasan pribadi (mis. sakit), jadi tak dibagikan
   ke sesama karyawan. `branch_id` diabaikan untuk peran itu.

Delapan kategori resmi (dropdown pengajuan) — pakai daftar ini apa adanya:

| kode | jenis | label |
| --- | --- | --- |
| `tahunan` | cuti | 🌴 Cuti Tahunan |
| `sakit` | cuti | 🤒 Sakit |
| `izin` | cuti | 📝 Izin |
| `melahirkan` | cuti | 🍼 Melahirkan |
| `penting` | cuti | 🙏 Keperluan Penting |
| `mingguan` | libur | 🗓 Libur Mingguan |
| `tukar_jadwal` | libur | 🔁 Tukar Jadwal |
| `tanggal_merah` | libur | 🎉 Tanggal Merah |

Galat yang perlu ditangani di layar pengajuan: **409** = tanggalnya bertindih
dengan pengajuan pemohon sendiri yang masih `menunggu`/`disetujui` (tampilkan
pesannya apa adanya, minta ia membatalkan yang lama); **400** = rentang > 100
hari atau `selesai < mulai`. Lampiran (surat dokter) memakai
`POST /api/upload?tujuan=bukti` yang sudah ada, lalu kirim `lampiran_url`.

### 🟢 BARU — `GET /api/absensi/rekap` (khusus owner/admin)

Rekap SEBULAN lintas karyawan: `?bulan=YYYY-MM` + `?branch_id=` +
`?status=aktif|arsip|semua` (**bawaan `aktif`** — karyawan yang sudah keluar tak
ikut mengotori daftar & angka "tidak hadir"; `arsip` menampilkan mereka, dan
tiap baris membawa `arsip_pada`). Balikannya
`RekapAbsenDto` — per karyawan ada `hadir` / `tidak_hadir` / `cuti` / `libur`
plus `harian[]` **selalu sepanjang jumlah hari bulan itu** (urut tanggal
1..akhir), jadi bisa dirender langsung sebagai kolom tanpa mengisi lubang.

Aturan hitungnya (tak ada tabel jadwal kerja — outlet dianggap buka tiap hari):
ada cap absen → `hadir`; ada cuti/libur **disetujui** → `cuti`/`libur`; selain
itu → `alpa`. Status `kosong` = tanggal belum lewat, sebelum karyawan bergabung,
atau setelah ia diarsipkan — **tak pernah dihitung**, sehingga karyawan baru
tidak terlihat alpa sebulan penuh.

Gerbangnya **owner/admin**, dipasang inline pada rutenya — `/absensi/*` lain
tetap terbuka untuk 6 peran seperti sebelumnya.

### ⚪️ INFO — `attendances` tidak berubah

Cap absen tetap seperti sekarang (alternasi masuk/keluar per tanggal bisnis).
Cuti/libur disimpan di tabel terpisah dan hanya dibaca saat menyusun rekap, jadi
alur absen yang sudah kalian pasang tak perlu disentuh.

---

## Rilis: Sesi menyusul perubahan peran (`/auth/me` + `branch`)

> **Sudah di-merge ke production.** Tidak ada migrasi DB. Perubahan API **aditif**.

### 🔴 WAJIB — segarkan sesi dari `/api/auth/me`, jangan percaya sesi tersimpan

Bug yang baru kami perbaiki di web, dan **kemungkinan besar ada juga di mobile**
karena penyebabnya sama.

Peran & cabang karyawan bisa diubah admin **saat sesinya sedang berjalan**.
Token TIDAK dicabut saat itu (hanya reset password yang mencabut) dan memang
tidak perlu: `requireAuth` membaca ulang keanggotaan dari database pada **setiap**
request, jadi sisi server sudah langsung memakai peran baru. Yang basi hanyalah
**salinan sesi di perangkat** — dan menu/izin dibangun dari salinan itu.

Gejalanya persis seperti laporan yang kami terima: akun yang sudah dijadikan
`bar` tetap menampilkan menu peran lamanya (tanpa Produksi & Resep), dan
**memuat ulang aplikasi tidak menolong** karena sesi tersimpan ikut bertahan.
Satu-satunya jalan keluar sebelumnya: logout lalu login lagi.

**Yang perlu kalian lakukan:**

1. Panggil `GET /api/auth/me` **saat app dibuka** dan **tiap kali kembali ke
   foreground** (`AppLifecycleState.resumed`). Beri jeda minimum (kami pakai
   30 detik) supaya tidak jadi polling.
2. Timpakan `user` / `company` / `branch` dari respons ke sesi tersimpan.
   **`token` tidak berubah** — jangan ikut ditimpa/dihapus.
3. Bila `user.role` **atau** `user.branch_id` berbeda dari yang tersimpan:
   buang cache data lokal (termasuk ETag yang kalian simpan) dan bangun ulang
   menu/izin — cakupan datanya ikut berubah.
4. `401` dari `/auth/me` = keanggotaan dicabut/diarsip → hapus sesi, ke login.
   Ini juga menutup kasus karyawan yang sudah diarsip tapi aplikasinya masih
   terlihat "hidup".

### 🟢 BARU — `GET /api/auth/me` kini mengembalikan `branch`

Sebelumnya `{ user, company }`; sekarang `{ user, company, branch }` dengan
`branch: { id, nama } | null` — **bentuknya jadi sama persis dengan sesi login
minus `token`**, supaya bisa langsung ditimpakan tanpa mapping khusus.

```jsonc
// GET /api/auth/me
{
  "user": { "sub": "…", "email": "…", "nama": "…", "is_super_admin": false,
            "company_id": "…", "role": "bar", "branch_id": "…" },
  "company": { "id": "…", "nama": "…", /* … */ },
  "branch": { "id": "…", "nama": "Ahmad Yani - Garut" }   // ← BARU
}
```

Aditif: klien lama yang mengabaikan field ini tidak terpengaruh.

### ⚪️ INFO — peran diubah ≠ sesi dicabut

Sengaja begitu. Kalau setiap perubahan peran mencabut token, karyawan akan
terlempar ke layar login di tengah kerja. Yang kami pilih: token tetap sah,
otorisasi server ikut peran baru **seketika**, dan klien menyusul lewat
`/auth/me`. Yang mencabut token hanyalah **reset/ganti password**
(`token_version` naik → semua token lama jadi `401`).

---

## Rilis: Transfer stok hanya dari Central Kitchen

**Sudah di-merge ke production.**

> **Sudah di production.** Tidak ada migrasi DB.

### 🔴 WAJIB — `POST /api/transfer-stok` kini **403** bila asal bukan Central Kitchen

Aturan arah stok dipersempit: **yang boleh MENGIRIM hanya Central Kitchen**.
Cabang — termasuk divisi `kitchen`/`bar` — hanya **melihat** kiriman yang
menuju ke sana, lalu menerimanya di `/penerimaan`.

Ditegakkan pada cabang **ASAL**, bukan pada peran. Artinya **owner pun ditolak**
saat mengirim dari toko:

```
POST /api/transfer-stok  { asal_branch_id: <toko>, ... }
→ 403 "Transfer stok hanya bisa dikirim DARI Central Kitchen — \"Pusat\" bukan Central Kitchen"
```

**Yang perlu kalian lakukan** bila punya layar Transfer Stok: batasi pilihan
cabang asal ke lokasi bertipe `central_kitchen` saja (`GET /api/cabang` →
`tipe === "central_kitchen"`). Kalau tak ada CK yang bisa dipakai pengguna itu,
sembunyikan formulir kirimnya dan tampilkan riwayat saja — jangan biarkan
tombol yang pasti gagal.

### 🟢 BARU — kasir sekarang boleh MEMBACA `/api/transfer-stok*`

Gerbang peran endpoint dilonggarkan sampai `cashier`. Sebelumnya kasir dapat
**403** di semua metode; kini `GET` berhasil (dibatasi cabangnya sendiri, sama
seperti peran terkunci lain). Kasir tetap **tidak bisa** membuat transfer —
cabangnya bukan CK.

Gunanya: kasir bisa melihat barang yang sedang menuju cabangnya tanpa harus
menunggu munculnya di Penerimaan.

### ⚪️ INFO — respons `304` hanya membawa sedikit header

Terkait ETag yang baru kalian pakai. Respons **304 dibangun ulang dari nol**
dan hanya menyisakan sekumpulan header standar (`cache-control`, `etag`,
`vary`, `date`, `expires`, `content-location`). **Header khusus tidak ikut**
kecuali sengaja dipasang ulang.

Kami sudah kena batunya: `X-Kakarut-Build` hilang pada 304, browser memakai
ulang nilai lama dari cache-nya, dan aplikasi web terus mengira ada versi baru
— dialog "ada pembaruan" berputar tanpa henti. Sudah diperbaiki (header itu
kini dipasang ulang di luar middleware ETag) dan dikunci uji.

**Untuk kalian:** kalau ada header khusus yang kalian baca dari respons
endpoint ber-ETag (`/menu`, `/kategori`, `/cabang`, `/meja`), jangan berasumsi
header itu ada saat `304`. Sebutkan header apa saja yang kalian andalkan —
kami pasang ulang seperti `X-Kakarut-Build`.

### ⚪️ INFO — keputusan produk: resep dibatasi per divisi

Di aplikasi web, peran pelaksana kini hanya melihat resep yang **mereka**
produksi: bar → resep bar, kitchen → resep kitchen, kru CK → resep CK.
Owner/admin tetap melihat semua.

**Server tidak berubah** — `GET /api/bahan` tetap mengembalikan seluruh bahan,
karena endpoint yang sama dipakai layar Stok/Opname/Penerimaan yang memang
butuh daftar penuh. Jadi kalau mobile punya layar Resep, penyaringannya perlu
dikerjakan di sisi klien memakai `produksi_di` + `divisi_produksi` pada
`BahanDto`, supaya perilakunya sama dengan web.

---

## Rilis: Penjualan offline yang tak menemukan shift cocok

**Sudah di-merge ke production.**

> **Sudah di production.** Penahan rilis aplikasi mobile untuk bagian ini sudah
> lepas.
>
> Menjawab dokumen kalian *"Untuk tim backend — penjualan offline yang tak
> menemukan shift cocok"*. **Opsi A dikerjakan.** Migrasi DB: `0080`
> (menambah `sales.shift_id`).

### ⚪️ INFO — koreksi premis: dulu TIDAK ada penautan sale↔shift

Dokumen kalian menulis "sale ditautkan ke shift". Sebelum rilis ini itu tidak
benar: `sales` tak punya kolom shift sama sekali — hubungannya **disimpulkan
dari waktu** (`rekapWindow` menyaring `waktu BETWEEN dibuka_pada AND
ditutup_pada`). Akibatnya Opsi A tak bisa dikerjakan sebagai perubahan kecil di
`/sync`: menautkan sale jam 20.45 ke shift yang ditutup 20.30 tetap **tidak**
memasukkannya ke rekap, dan `ada_transaksi_susulan:true` akan jadi penanda
bohong. Karena itu kolom **`sales.shift_id`** ditambahkan supaya penautannya
nyata. Baris lama tetap dihitung lewat jendela waktu (tidak perlu backfill,
tidak ada hitung ganda).

### 🟢 BARU — fallback shift: 409 itu hilang untuk kasus kalian

`POST /api/sync` `tipe:"penjualan"` sekarang mencari shift dua tahap:

1. shift yang jendelanya memuat `waktu` (seperti dulu), **plus toleransi 5
   menit di sisi buka** untuk jam perangkat yang mundur;
2. bila tak ada — shift terakhir cabang itu yang **ditutup paling dekat sebelum
   `waktu`**, syarat `waktu ≤ ditutup_pada + 6 jam` **DAN** tanggal bisnis sama
   (zona waktu perusahaan).

Sale masuk lewat jalur 2 tetap **ikut terhitung di rekap & selisih kas** shift
itu. Skenario kalian (tutup 20.30, jual 20.45) kini `status:"ok"`.

### 🟢 BARU — `data` hasil `penjualan` membawa konteks shift

```jsonc
{ "status": "ok", "kode": 201, "data": {
    "shift": { "id": "…", "dibuka_pada": "…", "ditutup_pada": "…" },
    "ada_transaksi_susulan": true,
    "di_luar_jendela_shift": true   // dibukukan lewat toleransi jalur 2
}}
```

Pakai `di_luar_jendela_shift` untuk memunculkan "transaksi masuk ke shift yang
sudah ditutup — periksa selisih kas", bukan diam-diam sukses.

**Yang TIDAK bisa kami penuhi:** `nomor` shift. Tabel `shifts` tidak punya
kolom nomor — tidak ada "SH-0142" di sistem ini. Shift dikenali lewat `id` +
`dibuka_pada`/`ditutup_pada`. Kalau kalian butuh label pendek, bilang; itu
fitur baru (penomoran shift), bukan penambahan field.

### 🟢 BARU — `shift_buka` bisa diantre offline

Konsekuensi dari merapatkan snapshot jadi 6 jam: pemadaman panjang berarti nol
transaksi, karena `POST /shift/buka` online-only. `shift_buka` kini tipe sync:

```jsonc
{ "client_ref": "…", "tipe": "shift_buka", "waktu": "2026-03-10T01:00:00Z",
  "payload": { "modal_awal": 250000 } }   // branch_id opsional
```

`waktu` jadi **`opened_at`** — bukan jam sinkron. Shift yang dibuka 08.00 lalu
disinkron 20.00 membuat seluruh penjualan hari itu jatuh di dalam jendelanya
secara wajar, **tanpa** menyentuh toleransi 6 jam sama sekali. Itu jalur yang
kami sarankan untuk pemadaman panjang.

- **Gerbang absen tetap ada**, dinilai pada **tanggal bisnis `waktu`** (bukan
  hari sinkron). Kirim `absen_saya` lebih dulu dalam batch yang sama — perintah
  dieksekusi berurutan. Belum absen di tanggal itu → **gagal 400**.
- **Sudah ada shift terbuka** (manajer membukanya lewat web) → **tetap `ok`**,
  membalas shift yang ADA + `data.sudah_terbuka:true`, tidak membuat shift
  kedua. Sengaja tidak digagalkan supaya penjualan yang bersandar padanya tak
  kehilangan tempat berpijak.
- `data` = DTO `Shift` + `sudah_terbuka`.

**`shift_tutup` TIDAK dibuka untuk sync** — `closed_at` memakai jam server,
jadi menutup lewat sync akan mencatat jam yang salah. Shift yang dibuka offline
tetap terbuka sampai ditutup online; itu justru lebih benar karena jam tutup
mengikuti kapan kasir benar-benar mengakhiri.

### 🟡 PERLU DICEK — 409 kini membawa `sebab` + `data`

`SyncItemResult` bertambah **`sebab?: string`**. Saat `penjualan` benar-benar
tak menemukan shift:

```jsonc
{ "status": "gagal", "kode": 409, "error": "Tidak ada shift kasir yang mencakup waktu transaksi ini",
  "sebab": "shift_tidak_cocok",
  "data": { "shift_terdekat": { "id": "…", "dibuka_pada": "…", "ditutup_pada": "…" } } }
```

`shift_terdekat` bernilai `null` bila memang tak ada shift sebelum `waktu`.
Penolakan tersimpan dibalas **utuh** saat retry (`status:"sudah_ada"` + `sebab`
+ `data`), jadi konteksnya tidak hilang. Opsi B poin 2 (`shift_id` opsional di
`SaleBody`) **tidak** dikerjakan — dengan Opsi A jalan, tidak ada lagi kasus
yang butuh kasir memilih shift manual.

### ⚪️ INFO — `sudah_ada` pada item SUKSES membalas `data` UTUH

Berlaku untuk **semua** tipe, bukan hanya kegagalan. Retry `penjualan` membawa
`shift` + `ada_transaksi_susulan` + `di_luar_jendela_shift`; retry `shift_buka`
membawa DTO shift + `sudah_terbuka` + `modal_awal`. Jadi peringatan kalian
("masuk ke shift yang sudah ditutup", "modal awal tidak dipakai") tetap muncul
walau perangkat mati tepat setelah server membukukan.

**Satu hal yang perlu diperhatikan:** yang dibalas adalah **hasil saat perintah
dieksekusi**, bukan penilaian ulang keadaan sekarang. Retry `shift_buka` yang
dulu benar-benar membuat shift tetap membalas `sudah_terbuka:false`, walau
sekarang shift itu memang sudah terbuka. Itu memang semantik idempotensi yang
benar — jangan diperlakukan sebagai keadaan terkini.

Perilaku ini dikunci uji (`verify-api` §137 & §138), jadi penyempitan payload di
kemudian hari akan ketahuan, bukan menghilangkan peringatan kalian diam-diam.

### 🟢 BARU — batas usia `waktu` jadi per tipe

`penjualan` **30 hari** (naik dari 7), tipe lain tetap **7 hari**. Sesuai usul
kalian: perangkat cadangan / outlet event yang offline berminggu-minggu tak
lagi kehilangan seluruh antreannya. Lewat batas tetap **gagal 400**.

### ⚪️ INFO — jawaban pertanyaan §2 kalian

Batas jendela shift **inklusif di kedua ujung** (`dibuka_pada ≤ waktu ≤
ditutup_pada`). `waktu` yang jatuh **sebelum** shift pertama hari itu: dulu
409, sekarang masih 409 **kecuali** selisihnya ≤ 5 menit (toleransi jam
perangkat mundur yang kalian sebut) — di luar itu tetap ditolak, karena
fallback hanya melihat ke belakang ke shift yang sudah ditutup.

### ⚪️ INFO — `ShiftTransaksiRow` bertambah `susulan`

`GET /api/shift/:id` → tiap baris `transaksi` kini punya `susulan: boolean`
(true = masuk setelah shift ditutup). Field tambahan, tidak merusak.

### 🟢 BARU — ETag / `304 Not Modified` pada endpoint daftar master data

Menjawab usulan kalian: revalidasi latar tak perlu lagi menarik badan penuh
setiap kali cache disajikan saat sinyal jelek.

Berlaku untuk **`GET /menu`, `/kategori`, `/cabang`, `/meja`** — dan hanya itu.
Setiap `200` membawa `ETag`; kirim balik sebagai `If-None-Match` → **`304` tanpa
badan** bila belum ada perubahan.

| Hal | Nilai |
| --- | --- |
| Header respons tambahan | `ETag`, `Cache-Control: private, no-cache`, `Vary: Authorization` |
| Klien lama (tanpa `If-None-Match`) | `200` berbadan, persis seperti sebelumnya |
| Urutan rilis | **tidak mengikat** — boleh naik & dipakai kapan saja |
| Saat badan ter-gzip | ETag jadi `W/"…"`; pencocokan mengabaikan awalan `W/`, kirim balik apa adanya |

**Kunci penyimpanan ETag harus memuat query string** — `/menu` dan `/meja`
disaring `?branch_id=`, jadi satu kunci global akan menyilangkan data
antar-cabang.

**Batasnya jujur:** yang dihemat hanya byte di kabel. Digest dihitung dari badan
respons yang sudah jadi, jadi query DB tetap berjalan penuh. `304` = "server
bekerja lalu tidak mengirim", bukan "server menjawab tanpa bekerja".

**`/menu/ketersediaan` sengaja TIDAK ber-ETag** — isinya berubah tiap penjualan,
jadi digest-nya nyaris tak pernah cocok dan hanya menambah kerja.

**Soal urutan field JSON yang kalian ingatkan:** benar, dan bukan hipotetis di
sini. Tiga tempat diperbaiki bersama rilis ini — `komponen` dan `branch_ids`
pada `/menu` dibangun dari query **tanpa `ORDER BY`**, dan `/cabang` diurut
`created_at` yang identik untuk cabang-cabang yang dibuat dalam satu transaksi.
Semua query daftar kini punya pemutus seri. verify-api §139 mengunci sifat itu
dengan membandingkan ETag enam permintaan beruntun per endpoint, supaya
kegoyahan urutan gagal di CI alih-alih menyamar jadi "hit rate rendah".

---

## Rilis: Transfer Stok + perbaikan integritas stok

> **Sudah di-merge ke production** (PR #114). Endpoint di bawah sudah aktif —
> bagian 🟢 boleh langsung dikerjakan tanpa koordinasi rilis lagi.
>
> **Baseline:** perubahan di bawah dihitung dari kontrak sebelum PR #114.
> Migrasi DB yang menyertainya: `0079` (menambah jenis dokumen `transfer`).

### 🔴 WAJIB — `RencanaBahanRow.saldo_ck` berubah arti

Sebelumnya field ini berisi **saldo fisik** Central Kitchen. Sekarang berisi
**stok CK yang benar-benar bisa dijanjikan** ke cabang, yaitu:

```
saldo_ck = saldo fisik CK − barang yang sudah dikirim tapi belum diterima cabang mana pun
```

Akibatnya angka yang muncul **bisa lebih kecil dari sebelumnya**, dan itu benar.
Kalau layar mobile menampilkan field ini dengan label "stok CK", ganti labelnya
jadi sesuatu seperti **"siap dikirim"** atau **"tersedia di CK"** — kalau tetap
ditulis "stok CK", angkanya akan terlihat tidak cocok dengan halaman Stok CK
(yang memang menampilkan saldo fisik, termasuk barang di jalan).

Alasannya: saldo asal sengaja baru berkurang saat cabang tujuan mengonfirmasi
penerimaan (supaya barang di jalan tidak hilang dari pembukuan). Karena itu
saldo mentah tidak boleh dipakai sebagai batas pengiriman baru — kalau dipakai,
stok yang sama bisa dijanjikan ke dua permintaan dan saldo CK jadi minus.

### 🔴 WAJIB — `kirim` pada respons rencana bisa `null` di kondisi yang dulu terisi

Endpoint: `POST /api/rekomendasi/menu/faktur`

Karena aturan di atas, perencana kini bisa mengambil keputusan berbeda:
permintaan kedua yang dulu direncanakan **"tinggal kirim dari CK"** sekarang
dialihkan menjadi **work-order produksi** bila stok CK sudah habis dijanjikan.

Praktisnya: **jangan asumsikan `kirim` selalu ada** ketika stok CK terlihat
cukup. Tangani ketiga kemungkinan (`kirim`, `produksi`, `beli`) secara
independen — masing-masing bisa `null`.

### 🟡 PERLU DICEK — pesan error baru saat mengirim stok

Endpoint: `POST /api/produksi/kirim/:fakturId` dan
`POST /api/produksi/kirim-hasil/:fakturId`

Bisa menolak dengan **400** dan pesan seperti:

> `Stok CK tidak cukup untuk daging uji66 (tersedia 0 gr, 2500 masih dalam perjalanan ke cabang lain) — kurangi jumlah kiriman`

Pesan ini sudah menjelaskan sebab **dan** solusinya, jadi **tampilkan apa
adanya** ke pengguna. Jangan diganti dengan pesan generik semacam "gagal
mengirim" — pengguna tidak akan tahu barangnya sebenarnya sedang di jalan.

### 🟡 PERLU DICEK — `GET /api/produksi` tidak lagi memuat faktur transfer

Faktur bernomor **TF-** (Transfer Stok) memakai tabel yang sama dengan produksi,
tetapi bukan pekerjaan produksi — kini disaring keluar dari daftar dan dari
hitungan badge `/api/produksi`.

Kalau mobile menampilkan jumlah pekerjaan produksi, angkanya bisa **turun**
setelah rilis ini. Itu perbaikan, bukan data hilang: faktur transfer tetap
terlihat di `/api/transfer-stok` dan `/api/penerimaan`.

### 🟡 PERLU DICEK — faktur TF- masuk ke layar Penerimaan yang sudah ada

Endpoint: `GET /api/penerimaan?branch_id=`

Kiriman transfer **otomatis muncul** di sini tanpa perubahan kode di mobile —
alur terima/tolak yang sudah ada langsung bekerja. Yang perlu disesuaikan hanya
tampilannya: bedakan nomor **TF-** (transfer manual/ad-hoc) dari **PR-**
(kiriman dari Permintaan Stok), supaya kasir tahu asal-usul barangnya.

Kasir **tidak** bisa membuat transfer, tapi tetap bisa menerimanya. *(Diperbarui
di rilis "Transfer stok hanya dari Central Kitchen": kasir kini juga boleh
**membaca** `/api/transfer-stok`, dan yang boleh mengirim hanya CK.)*

### 🟢 BARU — Transfer Stok (4 endpoint)

Memindahkan stok yang **sudah ada (ready)** antar lokasi (CK↔cabang atau
cabang↔cabang) dalam satu faktur multi bahan, nomor **TF-**. Contoh kasus:
barang kiriman rusak di jalan lalu perlu dikirim ulang dari CK.

Gerbang peran: **owner, admin, tim, kitchen, bar** (kasir tidak). Peran yang
terkunci cabang hanya boleh mengirim **dari cabangnya sendiri**.

| Endpoint | Guna |
| --- | --- |
| `GET /api/transfer-stok/saldo?branch_id=` | Isi pemilih bahan + batas qty. Hanya bahan yang **masih tersisa** (`saldo − dalam_jalan > 0`) |
| `GET /api/transfer-stok?per_page=` | Riwayat faktur transfer (terbaru dulu), per faktur beserta `items[]` |
| `POST /api/transfer-stok` | Kirim transfer → **201** `{ ok, faktur_id, nomor, asal, tujuan, jumlah_baris }` |
| `POST /api/transfer-stok/:fakturId/batal` | Batalkan selagi belum diproses tujuan |

Tipe baru di Lampiran A: `TransferStokSaldoRow`, `TransferStokItemRow`,
`TransferStokFaktur`.

**Dua hal yang wajib ditiru kalau layar ini dibuat di mobile:**

1. **Batas jumlah kirim adalah `saldo − dalam_jalan`, bukan `saldo`.** Field
   `saldo` adalah stok fisik (termasuk barang di jalan) dan `dalam_jalan` adalah
   yang sudah dijanjikan keluar. Tampilkan angka tersedia = selisihnya, dan beri
   catatan kecil "N dalam perjalanan" bila `dalam_jalan > 0`. Server tetap
   menolak dengan 400 kalau dilanggar, tapi lebih baik dicegah di form.
2. **Tandai jenis bahan.** Tiap baris membawa `pengadaan` (`"beli"` /
   `"produksi"`). Ini permintaan eksplisit dari sisi bisnis: tabel harus jelas
   mana bahan yang dibeli jadi dan mana yang diproduksi sendiri.

Kode error: **400** (asal = tujuan; asal/tujuan Kantor; bahan tidak valid,
nonaktif, atau tidak melacak stok; qty melebihi yang tersedia), **403** (peran
terkunci mengirim dari cabang lain), **404** (cabang/faktur tidak ditemukan),
**409** (membatalkan transfer yang sudah diproses tujuan).

### ⚪️ INFO — Transfer Stok belum bisa diantrekan offline

Antrean offline `POST /api/sync` baru menerima jalur **`produksi`** dan
**`pembelian`**. Transfer Stok **belum** termasuk, jadi fitur ini butuh koneksi.
Bila mobile membutuhkannya offline, itu pekerjaan tambahan di sisi server —
sampaikan supaya bisa dijadwalkan.

### ⚪️ INFO — jenis dokumen baru `transfer`

Migrasi `0079` menambah nilai `transfer` pada enum `dokumen_jenis`, dengan
prefiks nomor **TF-**. Ini pembeda tegas antara faktur transfer dan kiriman
jalur lain. Tidak ada yang perlu diubah di mobile; disebutkan agar penomoran
`TF-xxxx` tidak dikira anomali.

---

## Cara memelihara berkas ini

Tambahkan satu bagian **Rilis** baru di atas setiap kali ada perubahan API yang
dikirim ke tim mobile, dengan urutan yang sama: 🔴 WAJIB lebih dulu, lalu 🟡, 🟢,
⚪️. Sebutkan juga nomor migrasi DB bila ada, supaya jelas rilis server mana yang
dibutuhkan.

Untuk perubahan yang mengubah **arti** sebuah field (bukan menambah field baru),
selalu tulis rumus atau definisi barunya secara eksplisit — jenis perubahan itu
yang paling sering lolos dari review karena bentuk JSON-nya tidak berubah.

## Verifikasi email: kode 6 angka BERDAMPINGAN dengan tautan

> Sudah di-merge ke production
>
> Tidak ada migrasi yang menyentuh data mobile. **Alur deep link yang sekarang
> dipakai aplikasi TETAP BEKERJA tanpa perubahan kode apa pun.**

🟡 **PERLU DICEK** — build yang ada **tidak pecah**. Yang berubah: email
verifikasi kini memuat **kode 6 angka** (jalan utama untuk web) **di atas**
tautan deep link. Tautannya masih diterbitkan, masih 64 hex, masih
`APP_BASE_URL/verifikasi-email?token=…`, dan `POST /auth/verify-email
{ token }` masih memulangkan sesi seperti biasa.

**SATU HAL YANG BENAR-BENAR BERUBAH, dan wajib dibaca kalau layar verifikasi
mobile punya kotak "tempel kode":**

Kontrak lama berbunyi *"email verifikasi juga menampilkan kode yang mudah
disalin — nilainya **identik** dengan parameter `token`"*, jadi kode yang
ditempel user boleh dikirim sebagai `{ token }`. **Itu tidak lagi benar.**
Kode 6 angka dan token tautan kini **dua rahasia berbeda** dari satu
penerbitan. Menempel kode 6 angka ke medan `{ token }` akan **ditolak 400**.

- Kalau layar tempel-kode itu **ada** → kirim sebagai **`{ email, kode }`**.
- Kalau **tidak ada** (hanya deep link) → tak ada yang perlu dikerjakan.

**Medan baru pada balasan** `register` dan `resend-verification`:

| Medan | Arti |
| --- | --- |
| `retry_after_detik` | **120**. Jarak minimum sebelum kode berikutnya boleh diminta. Nilainya TETAP dan SAMA untuk email terdaftar maupun tidak — tak membocorkan apa pun. |
| `dev_verify_kode` | Hanya-dev, seperti `dev_verify_url`. Tak pernah muncul di produksi. |

**JARAK 2 MENIT DIJAGA SERVER, bukan cuma tampilan.** Tekanan "kirim ulang"
yang terlalu cepat tetap dibalas `200` netral, tetapi **tidak mengirim apa
pun** — dan **tidak merusak** kode/tautan yang sedang dipegang user (yang lama
tetap berlaku). Untuk tombol kirim ulang: pakai `retry_after_detik`, dan
**simpan tenggatnya** — hitung mundur yang cuma hidup di memori akan tampak
siap lagi sesudah layarnya dibuka ulang, lalu ditolak diam-diam oleh server.

**Batas lain yang perlu diketahui:** kode/tautan berlaku **60 menit**; kode
mati **permanen** sesudah **5** tebakan salah (sesudah itu kirim ulang
**langsung** boleh — kode yang sudah mati tak menahan jaraknya); dan balasan
gagal `verify-email` **sengaja netral** — "kode salah" dan "email tak
terdaftar" dijawab kalimat yang sama, jadi jangan menyimpulkan apa pun dari
teksnya. Sediakan tombol kirim ulang sebagai jalan keluarnya.
