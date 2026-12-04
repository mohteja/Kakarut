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

## Belum dikerjakan (urutan saran)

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
