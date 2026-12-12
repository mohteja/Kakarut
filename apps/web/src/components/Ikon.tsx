import type { LucideIcon } from "lucide-react";

/**
 * Ikon garis seragam (Lucide) — pengganti emoji sebagai ikon antarmuka.
 *
 * Emoji digambar oleh PERANGKATNYA: 📦 di Android, iPhone, dan Windows adalah
 * tiga gambar berbeda, sebagian berwarna-warni, sebagian tak ada sama sekali
 * di ponsel lama (tampil sebagai kotak). Ikon garis ikut warna teksnya dan
 * sama di semua layar.
 *
 * Ukurannya mengikuti huruf di sekitarnya (`em`), jadi satu komponen dipakai
 * di tautan sidebar, tombol, maupun judul tanpa menyetel angka.
 *
 * `aria-hidden`: ikonnya hiasan — nama tautan/tombol tetap teksnya, sehingga
 * pembaca layar dan uji (`getByRole(..., { name })`) tak membaca nama gambar.
 */
export function Ikon({ i: Gambar, className = "" }: { i: LucideIcon; className?: string }) {
  return <Gambar aria-hidden strokeWidth={1.75} className={`h-[1.2em] w-[1.2em] shrink-0 ${className}`} />;
}
