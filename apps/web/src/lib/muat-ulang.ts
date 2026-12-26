import { titipkanKeranjang } from "./keranjang-titipan";

/**
 * MUAT ULANG YANG DITAWARKAN APLIKASI INI SENDIRI (UAT 2026-12-24, temuan 6).
 *
 * Lapisan "Server sedang diperbarui" muncul tepat saat jawaban server hilang,
 * jadi "Muat ulang sekarang" paling sering ditekan sesudah pembayaran yang
 * nasibnya belum diketahui. Dulu pesanannya ikut terbuang bersama halamannya:
 * kasir mengetiknya lagi, dan penjualannya tercatat dua kali.
 *
 * `BatasGalat` sengaja tidak lewat sini: isi yang baru saja menjatuhkan layar
 * tak boleh dipasang lagi begitu halamannya kembali.
 */
export function muatUlang(): void {
  titipkanKeranjang(true);
  window.location.reload();
}
