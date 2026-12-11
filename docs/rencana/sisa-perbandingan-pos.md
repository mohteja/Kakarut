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
| 4 | Kas masuk / kas keluar laci di shift; `kas_sistem` ikut bergeser | belum di-merge (2026-12-10) |
| 5 | Laporan Tutup Toko: satu hari, semua shift, bisa dicetak (web) & tab ponsel | belum di-merge (2026-12-10) |
| 3 | Pembayaran campuran: porsi metode lain + sisanya; struk mencetak tiap porsi; rekap shift & laporan menjumlah porsi | belum di-merge (2026-12-11) |
| 7 | Service charge: setelan perusahaan (persen atas bersih), PB1 atas bersih + service; struk, bon, refund, laporan | belum di-merge (2026-12-11) |
| 6 | Kanal ojol (GoFood/GrabFood/ShopeeFood): aktif + komisi per perusahaan, harga khusus per menu, kasir memilih kanal, struk "Pesanan GoFood", laporan per kanal & komisi mengurangi estimasi profit | belum di-merge (2026-12-11) |

## Belum dikerjakan (urutan saran)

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
- Service charge: aplikasi HP kasir lama tak mengenal setelannya — total di
  layar sebelum Bayar akan lebih kecil dari yang dicatat server bila service
  diaktifkan. Perbarui aplikasi sebelum menyalakannya.
- Kanal ojol: aplikasi HP kasir lama tak punya pilihan kanal — semua
  penjualannya tercatat "Langsung" dengan harga jual biasa. Bill ojol yang
  dibuat di web tetap dibayar dengan kanal & harga bill-nya. Perbarui aplikasi
  sebelum mengaktifkan kanal ojol.
