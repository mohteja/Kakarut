import type { LucideIcon } from "lucide-react";

/**
 * Ikon garis seragam (lucide) — pengganti emoji sebagai ikon.
 *
 * Emoji digambar berbeda oleh tiap perangkat (Android, iPhone, Windows), jadi
 * tombol yang sama tampak lain di tiap layar dan warnanya tak bisa diatur.
 * Ikon ini mengikuti warna dan ukuran teks di sekitarnya (`1.2em`,
 * `currentColor`).
 *
 * `inline-block` + `align`: preflight Tailwind menjadikan `svg` berjenis
 * `block`, sehingga ikon di tengah kalimat akan jatuh ke baris sendiri. Di
 * dalam wadah `flex` (menu samping) kedua kelas itu tak berpengaruh.
 *
 * `label`: untuk ikon yang BERDIRI SENDIRI sebagai isi tombol/sel — tanpanya
 * tombol itu tak punya nama bagi pembaca layar. Ikon yang mendampingi teks
 * dibiarkan `aria-hidden`: teksnya sudah menamainya.
 */
export function Ikon({
  i: Gambar,
  className = "",
  label,
}: {
  i: LucideIcon;
  className?: string;
  label?: string;
}) {
  return (
    <Gambar
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      strokeWidth={1.75}
      className={`inline-block h-[1.2em] w-[1.2em] shrink-0 align-[-0.2em] ${className}`}
    />
  );
}
