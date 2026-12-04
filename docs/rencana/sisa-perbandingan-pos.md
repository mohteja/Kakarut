# Rencana tersisa — perbandingan perilaku dengan POS lain

Disimpan atas permintaan pemilik (2026-12-04). Daftar ini berasal dari
perbandingan Terakasir dengan praktik POS lain (Majoo, Moka, Opaper, Toast) yang
dicek terhadap kode pada 2026-12-03.

## Sudah dikerjakan

| No | Perilaku | Rilis |
| --- | --- | --- |
| 1 | Pembatalan sebelum bayar (hapus open bill, batal sajian di papan) wajib alasan + PIN owner/admin; masuk Laporan Void & Refund | PR #256 |
| 2 | Diskon kasir wajib alasan; di atas `diskon_maks_persen` dengan PIN owner/admin; Laporan Diskon | PR #256 |
| — | Batalkan transaksi (void) + Laporan Void & Refund; hapus transaksi shift tertutup ditolak | PR #256 |

## Kebutuhan awal dan urutan pengerjaan

### 3. Pembayaran campuran (split payment)
- **Sekarang:** satu transaksi hanya satu metode (`sales.metode_bayar`).
- **POS lain:** satu struk bisa sebagian tunai + sebagian QRIS/transfer.
- **Catatan rancangan:** tabel `sale_payments` (metode, nominal) per transaksi;
  rekap shift menjumlah per metode dari tabel itu; refund/void memilih jalur
  uang kembali per metode; struk mencetak tiap pembayaran; antrean offline ikut.

### 4. Kas masuk / kas keluar di shift
- **Sekarang:** tak ada. Uang diambil dari laci (beli es batu, setor ke owner)
  tak tercatat, sehingga tutup kasir minus.
- **POS lain:** dicatat per shift dengan keterangan (+ opsional PIN untuk kas
  keluar besar).
- **Catatan rancangan:** tabel `kas_shift` (jenis masuk/keluar, nominal,
  keterangan, oleh, disetujui); kas harapan = modal + tunai − refund tunai ±
  kas_shift; tampil di Tutup Kasir & laporan.

### 5. Laporan tutup toko (akhir hari)
- **Sekarang:** rekap per shift kasir saja.
- **POS lain:** satu laporan harian gabungan semua shift: penjualan per
  metode, void, refund, diskon, kas masuk/keluar, selisih kas.
- **Catatan rancangan:** `GET /laporan/tutup-toko?tanggal&branch_id`,
  memakai rekap shift + Laporan Void & Refund + Laporan Diskon; bisa dicetak.

### 6. Harga per kanal ojol (GoFood, GrabFood, ShopeeFood)
- **Sekarang:** satu harga jual per menu; komisi ojol tak tercatat.
- **POS lain:** harga per kanal + komisi, laporan per kanal.

### 7. Service charge
- **Sekarang:** hanya PB1.
- **POS lain:** service charge (persen) terpisah dari pajak, tampil di struk.

### 8. Promo otomatis
- **Sekarang:** tak ada aturan promo (beli 2 gratis 1, happy hour, voucher).
- **Catatan:** bisa memakai kategori diskon `promo` yang sudah ada sebagai
  jejak laporannya.

### 9. Poin member / loyalitas
- **Sekarang:** data member ada, poin belum.

## Catatan rilis yang perlu diingat
- Aplikasi HP kasir lama tak bisa menghapus bill berisi pesanan dan tak bisa
  memberi diskon saat online — perbarui aplikasi.
- Owner wajib mengatur PIN di Profil.

## Rencana pelaksanaan web dan mobile

Urutan rilis yang diusulkan adalah **3 dan 4 → 5 → 6 dan 7 → 8 → 9**. Poin 3 dan 4 dapat dikembangkan paralel setelah menyepakati rumus kas laci. Poin 5 menjadi alat rekonsiliasi untuk setiap rilis berikutnya. Poin 6 dan 7 dapat dikembangkan paralel memakai contoh nota yang sama.

| No | Hasil yang perlu tersedia | Kriteria penerimaan |
| --- | --- | --- |
| 1 | **Regresi pembatalan sebelum bayar.** Jalankan alur hapus open bill dan batal sajian di web serta HP, lalu periksa jejak alasan dan persetujuan. | PIN salah atau alasan kosong mempertahankan pesanan. Pembatalan yang sah muncul satu kali di Laporan Void & Refund tanpa menimbulkan pengembalian uang atas pesanan yang belum dibayar. |
| 2 | **Regresi diskon kasir.** Periksa diskon di bawah, tepat pada, dan di atas batas perusahaan. Ulangi saat promo otomatis mulai dipakai. | Alasan tercatat, diskon di atas batas memerlukan persetujuan yang sah, dan pengelompokan diskon manual serta promo di laporan dapat ditelusuri. |
| 3 | **Pembayaran campuran.** Simpan rincian pembayaran per nota secara atomik. Di web dan HP, kasir mengisi nominal per metode, melihat sisa tagihan dan kembalian. Sertakan rincian pada struk, riwayat, refund/void, sinkron offline, dan rekap shift. | Nota Rp100.000 dibayar QRIS Rp60.000 dan tunai Rp40.000. Jika kasir menerima uang fisik Rp50.000, kembalian Rp10.000 dan laci bertambah Rp40.000. Kirim ulang transaksi atau refund menghasilkan satu pencatatan. Nota lama dengan satu metode tetap terbaca, termasuk yang sudah direfund sebagian. |
| 4 | **Kas masuk/keluar.** Catat mutasi pada shift aktif dengan nominal positif, arah, alasan, pelaku, waktu, dan bukti persetujuan bila diwajibkan. Tampilkan daftar dan koreksi lewat mutasi pembalik. Ikat pencatatan ke cabang dan shift asal. | Modal Rp200.000 + tunai Rp40.000 + kas masuk Rp20.000 − kas keluar Rp15.000 − refund tunai Rp10.000 menghasilkan kas harapan Rp235.000 di layar kasir, pantauan owner, dan detail tutup shift. Retry tidak menggandakan mutasi. Penutupan bersamaan dengan mutasi menghasilkan satu hasil yang konsisten. |
| 5 | **Laporan tutup toko.** Sediakan pilihan cabang dan tanggal, rekap per metode, diskon, void/refund, kas masuk/keluar, kas fisik dan selisih per shift. Sediakan rincian sumber dan versi cetak. | Uji dua shift, shift lintas tengah malam, refund atas nota kemarin, dan kiriman offline susulan. Tanggal operasi mengikuti zona perusahaan. Tampilkan shift terbuka dan waktu pembaruan. Selisih memakai kas fisik yang dicatat saat tutup; susulan terlihat sebagai penyesuaian. |
| 6 | **Harga per kanal ojol.** Owner mengatur harga menu dan komisi per kanal. Kasir memilih kanal sebelum memasukkan pesanan. Simpan kanal, harga yang dipakai, dan dasar komisi pada pesanan. Tambahkan penjualan bruto, komisi, serta estimasi penerimaan per kanal ke laporan. | Menu yang sama bisa terjual Rp20.000 di toko dan Rp25.000 di GoFood. Saat tarif berubah, buka ulang bill, cetak ulang struk, dan refund memakai harga tersimpan. Tampilkan harga dasar jika aturan cadangan itu dipilih owner. |
| 7 | **Service charge.** Atur tarif dan transaksi yang dikenai, lalu tampilkan dasar biaya, nominal service, PB1, dan total sejak pratinjau sampai struk dan laporan. Simpan aturan yang dipakai tiap nota. | Web, HP, dan server menghasilkan angka sama untuk dine-in, takeaway, dan bill campuran. Uji perubahan tarif setelah penjualan, pembulatan, serta refund parsial sampai penuh. |
| 8 | **Promo otomatis.** Mulai dengan happy hour untuk menu, waktu, dan cabang tertentu. Lanjutkan beli 2 gratis 1, lalu voucher. Simpan aturan yang terpakai dan alokasi potongan per item. Tampilkan promo yang terpilih di checkout dan laporan diskon. | Uji tepat di awal/akhir jadwal, dua promo yang sama-sama berlaku, serta kombinasi dengan diskon manual. Refund memakai alokasi awal. Voucher terbatas yang dipakai bersamaan di dua perangkat hanya dapat terpakai sesuai kuotanya. |
| 9 | **Poin member.** Hubungkan transaksi ke identitas member yang konsisten. Catat perolehan, penukaran, dan pembalikan poin dengan referensi nota. Tampilkan saldo dan riwayat di profil member serta nilai penukaran di checkout dan struk. | Uji transaksi tanpa member, retry pembayaran, dua perangkat menukar saldo yang sama, dan refund setelah poin dibelanjakan. Setiap gerakan saldo bisa ditelusuri ke satu kejadian. Usulan awal: poin dari penjualan offline muncul setelah sinkron; penukaran memerlukan saldo terverifikasi online. |

### Status urutan rilis pertama

Poin 3 dan 4 sudah diimplementasikan di server, web, dan Flutter untuk pengujian lokal. Kasir memilih nominal per metode saat refund atau void nota campuran. Untuk kas masuk/keluar, kasir mencatat alasan dan server mengambil nama kasir dari sesi. Pencatatan mutasi memerlukan koneksi dan shift yang masih menerima mutasi. Koreksi dilakukan dengan mutasi pembalik. Pengujian lokal menghasilkan kas Rp235.000 pada contoh penerimaan poin 4. Pilot cabang menunggu rilis server dengan migrasi 0124 dan pembaruan klien.

### Implementasi lokal poin 5–9

- **5. Tutup toko.** Web dan HP menyediakan laporan per tanggal dan cabang, rincian sumber, kas per shift dan cetak. Penjualan/refund mengikuti tanggal kejadian di zona usaha. Selisih kas mengikuti tanggal buka shift. Kiriman susulan muncul sebagai penyesuaian atas hasil saat tutup.
- **6–7. Kanal dan service.** Owner mengatur harga GoFood, GrabFood, ShopeeFood, komisi, service dine-in, dan pilihan memasukkan service ke dasar PB1. Harga kanal kosong memakai harga toko. Dasar komisi adalah penjualan bersih menu. Service dikenakan pada bagian dine-in sesudah potongan. Laporan per kanal memperlihatkan bruto, menu bersih, service, komisi, dan estimasi penerimaan.
- **8. Promo.** Kasir menerima satu potongan terbaik dari happy hour, beli dan gratis, voucher, atau diskon manual. Saat seri, diskon manual dipertahankan, lalu urutan promo menentukan pemenang. Jam mengikuti zona perusahaan dan kuota voucher diperiksa saat pembayaran online.
- **9. Member.** Owner mengatur belanja per poin dan nilai tukar. Poin diperoleh dari menu bersih sebelum service dan pajak. Penukaran memerlukan koneksi. Refund membalik alokasi pada nota asal dan dapat membuat saldo negatif. Poin tidak kedaluwarsa.

Uji lokal mencakup dua perangkat yang berebut voucher terakhir dan saldo poin, refund sesudah perubahan tarif, cetak bon dengan harga terkunci, serta kiriman offline setelah shift ditutup. Dalam contoh susulan tunai Rp27.500, selisih saat tutup tetap Rp1.000 dan penyesuaian tercatat Rp27.500.

Server memerlukan migrasi 0125 dan 0126 sesudah 0124. Konfigurasi awal memakai harga toko serta tarif dan poin nol.

### Uji simulator dan web, 4 Desember 2026

Pada iPhone 17 Pro, dua porsi GoFood seharga Rp25.000 dengan voucher 10%, service dine-in 10% dan PB1 10% menghasilkan tagihan Rp54.450. Pembayaran QRIS Rp30.000 dan tunai Rp24.450, dengan uang diterima Rp25.000, menghasilkan kembalian Rp550. Owner membuka nota HP dari web, mencetak ke PDF dan merefund satu porsi Rp27.225. Sisa tagihan Rp27.225 dan saldo dua poin terverifikasi di kedua klien.

Poin yang diperoleh dan ditukar pada satu nota tercatat sebagai dua mutasi, termasuk saat keduanya sama besar. Riwayat sebelum perincian ini tetap menampilkan saldo bersih yang tercatat.

### Regresi pembatalan dan diskon kasir

Kasir web dapat membuka bill tersimpan lalu memilih **Batalkan seluruh bill**. Di iPhone, geser bill ke kiri di daftar **Open Bill**. Pembatalan satu sajian tersedia di **Pesanan Masuk**. Kedua alur diuji di Chrome dan iPhone 17 Pro. Setiap pembatalan mencatat alasan dan penyetuju satu kali di Laporan Void & Refund. Saldo kas laci sebelum dan sesudah pembatalan sama.

Untuk nota Rp34.000 dengan batas kasir 10%, diskon manual Rp3.400 cukup dengan alasan. Rp3.401 memerlukan PIN. Voucher 20% mengganti diskon Rp3.401 dengan potongan Rp6.800, sehingga tagihan dengan PB1 10% menjadi Rp29.920. Saat nominal voucher dan diskon manual seri, kasir memberi alasan dan PIN sesuai batas diskon manual. Pengiriman ulang nota campuran dari jalur online ke sinkronisasi mengembalikan nomor nota yang sama dan mencatat kas, kuota voucher, serta poin satu kali.

### Simulasi satu hari operasional

Pada 3 Desember 2026 WIB, cabang Pusat menjalani dua shift di database uji lokal. Empat nota menghasilkan tagihan Rp194.700. Setelah refund Rp47.225 dan void Rp22.000, penerimaan bersih Rp125.475 terdiri dari tunai Rp40.900, QRIS Rp42.775, dan transfer Rp41.800. Kas masuk Rp20.000 dan kas keluar Rp15.000 tercatat sebagai mutasi laci. Skenario mencakup harga GoFood, komisi, promo voucher, service, PB1, penukaran poin, serta refund parsial nota campuran. Saldo akhir member tujuh poin.

Kas akhir shift pagi cocok dengan hitungan simulasi sebesar Rp233.900. Shift malam ditutup pukul 00.30 dengan kas sistem Rp112.000 dan hasil hitung Rp134.000. Nota tunai offline Rp22.000 masuk saat sinkron pukul 00.45. Kas sistem menjadi Rp134.000, sedangkan laporan menyimpan selisih Rp22.000 saat penutupan pada tanggal buka shift. Pengiriman ulang mempertahankan saldo tersebut. Penjualan tunai pukul 00.05 masuk laporan 4 Desember.

### Pembayaran saat shift ditutup dari perangkat lain

Dua permintaan yang berjalan bersamaan diuji di PostgreSQL lokal. Jika penutupan mendapat giliran lebih dulu, pembayaran ditolak dengan `kasir_belum_dibuka` dan jumlah nota baru nol. Jika pembayaran lebih dulu, nota tunai Rp11.000 masuk ke shift yang ditutup dengan selisih Rp0. Mengirim ulang pembayaran yang berhasil setelah shift tutup mengembalikan nota yang sama.

Di HP, kasir dapat mengoreksi voucher atau poin yang ditolak sambil mempertahankan keranjang, isian dan referensi pembayaran. Saat HP mendeteksi kondisi offline, kasir melihat persyaratan koneksi sebelum menerima uang untuk transaksi dengan voucher atau penukaran poin.

### Promo berganti saat pembayaran

Kasir web dan HP memeriksa kembali total ketika menerima pembayaran. Jika happy hour mulai atau berakhir setelah kasir menyetujui ringkasan dan nominalnya berubah, layar menunjukkan total lama dan total baru untuk dikonfirmasi. Pesanan dan isian pembayaran tetap tersedia.

Di simulasi WIB, pembayaran Rp9.000 dikonfirmasi pukul 23.59.58 dan jaringan gagal pukul 00.00.05. Antrean HP dan struk memakai jam konfirmasi. Sinkronisasi membukukan tunai Rp4.000 dan QRIS Rp5.000 pada tanggal semula. Mengirim ulang menghasilkan satu nota. Pembayaran baru setelah pukul 00.00 mengikuti harga Rp10.000.

### Uji migrasi dan pembatasan pilot per cabang

Server versi 0123 membuat nota tunai Rp60.000 dan mencatat refund Rp20.000. Sesudah migrasi 0124–0126, laporan tetap menunjukkan penerimaan bersih Rp40.000 dan kas laci Rp140.000, termasuk modal Rp100.000. Refund kedua Rp20.000 yang dikirim dua kali mengurangi kas satu kali. Menjalankan migrasi kembali mempertahankan jumlah 127 entri jurnal.

Owner dapat memilih cabang yang memakai harga ojol, komisi, service, promo, dan poin di Pengaturan Perusahaan. Dalam simulasi dua cabang, dua porsi GoFood di cabang pilot menghasilkan tagihan Rp27.500 setelah promo beli satu gratis satu dan service 10%, komisi Rp5.000 dan dua poin. Di cabang pembanding tagihannya Rp40.000, komisi dan perolehan poin nol. Antrean HP lama sebelum dan sesudah aktivasi tetap membukukan Rp20.000 per nota. Antrean HP baru dengan versi pilot tetap membukukan Rp27.500 sesudah aturan dinonaktifkan. Pengiriman ulang mempertahankan nomor nota dan kas laci.

Pilot dengan uang fisik dijadwalkan sesudah rilis server dan klien.

### Pembagian pekerjaan dan rilis

1. **Server dan data.** Perbarui skema, kontrak bersama, dan `docs/API-CONTRACT.md` untuk tiap fitur. Pertahankan permintaan pembayaran satu metode dan antrean versi lama. Tentukan cara membaca riwayat sebelum migrasi, terutama nilai asal nota dan refund. Siapkan contoh hasil yang disepakati untuk web dan Flutter.
2. **Web dan mobile.** Web menyediakan pengaturan owner, alur kasir, dan laporan. Flutter mengerjakan alur kasir dan laporan yang sesuai peran, termasuk cache aturan, sinkron, dan cetak. Untuk data yang bisa habis seperti voucher dan saldo poin, putuskan saat konfigurasi fitur mana yang memerlukan koneksi dan tampilkan alasannya sebelum kasir menerima pembayaran.
3. **Uji lintas perangkat.** Buat transaksi di satu klien, buka kembali dan cetak di klien lain, lakukan refund parsial lalu cocokkan struk, rekap shift, laporan akhir hari, serta saldo member. Ulangi dengan data lama, jaringan terputus sesudah server menerima pembayaran, dan dua perangkat bertindak bersamaan.
4. **Pilot per cabang.** Rilis server kompatibel terlebih dahulu, lanjutkan web dan mobile. Aktifkan satu gelombang di cabang uji dengan klien yang mendukungnya. Cocokkan kas fisik, rincian metode bayar dan laporan untuk satu hari operasi lengkap sebelum perluasan. Jika ada selisih tak terjelaskan, hentikan penerapan fitur pada transaksi baru sambil mempertahankan akses ke nota yang sudah tercatat.
