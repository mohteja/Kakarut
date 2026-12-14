import { Info, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { bacaLokal, tulisLokal } from "../lib/simpanan";
import { Ikon } from "./Ikon";

/**
 * Kotak penjelasan "cara kerja halaman ini" yang bisa ditutup — dan diingat.
 *
 * Penjelasan seperti ini berguna SEKALI: saat halamannya pertama dibuka.
 * Dulu ia kotak biru yang selalu tampil, jadi kasir yang sudah setahun
 * memakai Papan Pesanan tetap menggulung melewati dua paragraf yang sama
 * tiap hari, di atas data yang sebenarnya ia cari.
 *
 * - Pertama kali: TERBUKA. Tak ada penjelasan yang mendadak hilang bagi
 *   pengguna baru (atau perangkat baru).
 * - Ditutup (✕): tinggal satu tombol kecil "ⓘ <judul>" untuk membukanya lagi.
 *   Pilihannya disimpan per perangkat, per halaman (`id`).
 *
 * Jangan dipakai untuk PERINGATAN atau keadaan data (stok minus, menunggu
 * ACC, gagal memuat): yang itu harus selalu terlihat.
 */

const KUNCI = "kakarut:penjelasan:";

export function Penjelasan({
  id,
  judul = "Cara kerja halaman ini",
  className = "mb-3",
  children,
}: {
  /** Kunci simpanan; juga `data-testid="penjelasan-<id>"`. Unik per kotak. */
  id: string;
  /** Teks tombol saat kotaknya tertutup. */
  judul?: string;
  /** Jarak luar (mis. "mb-4") — berlaku untuk kotak maupun tombolnya. */
  className?: string;
  children: ReactNode;
}) {
  const [buka, setBuka] = useState(() => bacaLokal(KUNCI + id) !== "0");
  const atur = (nilai: boolean) => {
    setBuka(nilai);
    tulisLokal(KUNCI + id, nilai ? "1" : "0");
  };

  if (!buka) {
    return (
      <div className={className}>
        <button
          type="button"
          data-testid={`penjelasan-buka-${id}`}
          aria-expanded={false}
          onClick={() => atur(true)}
          className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-3 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
        >
          <Ikon i={Info} />
          {judul}
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid={`penjelasan-${id}`}
      className={`${className} flex items-start gap-2 rounded-lg bg-blue-50 px-4 py-2 text-sm text-blue-800`}
    >
      <div className="min-w-0 flex-1">{children}</div>
      <button
        type="button"
        data-testid={`penjelasan-tutup-${id}`}
        aria-label="Sembunyikan penjelasan"
        title={`Sembunyikan — bisa dibuka lagi lewat tombol “${judul}”`}
        onClick={() => atur(false)}
        className="-mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-blue-700 hover:bg-blue-100"
      >
        <Ikon i={X} />
      </button>
    </div>
  );
}
