import { MapPin, Search } from "lucide-react";
import { useState } from "react";
import { Ikon } from "./Ikon";

/**
 * SATU bentuk pemilih cabang/lokasi untuk seluruh halaman.
 *
 * Sebelumnya ada tiga rupa untuk pekerjaan yang sama: kotak oranye "Dari
 * Kantor — data cabang" (Stok, Pesanan, …), deretan tombol bulat di Beranda
 * (30 cabang = lima baris sebelum angka pertama terlihat), dan dropdown di
 * menu samping. Pengguna harus belajar tiga kali. Bilah ini dipakai halaman
 * mana pun yang memilih "data cabang mana yang sedang saya lihat".
 *
 * `<select>` bawaan dipertahankan — di HP ia membuka pemilih sistem yang sudah
 * dikenal. Yang ditambahkan hanya kotak cari, dan hanya bila pilihannya banyak
 * (pemilih sistem di HP tak punya pencarian): ketik untuk menyaring, Enter
 * untuk langsung memilih hasil teratas.
 */

/** Di atas jumlah ini kotak cari ditampilkan. */
const BATAS_CARI = 8;

export interface OpsiLokasi {
  id: string;
  label: string;
}

export function PemilihLokasi({
  label,
  ariaLabel,
  value,
  opsi,
  onChange,
}: {
  /** Teks di kiri pemilih, mis. "Data cabang". */
  label: string;
  /** Nama aksesibel `<select>`-nya (dipakai juga oleh uji). */
  ariaLabel: string;
  value: string;
  opsi: OpsiLokasi[];
  onChange: (id: string) => void;
}) {
  const [cari, setCari] = useState("");
  const q = cari.trim().toLowerCase();
  const cocok = q ? opsi.filter((o) => o.label.toLowerCase().includes(q)) : opsi;
  // Pilihan yang sedang aktif selalu ikut tampil — tanpa itu `<select>`
  // menunjukkan opsi lain seolah-olah lokasinya sudah berganti.
  const tampil =
    !q || cocok.some((o) => o.id === value) ? cocok : [...opsi.filter((o) => o.id === value), ...cocok];

  return (
    <div
      data-testid="pemilih-lokasi"
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-stone-200 bg-white px-3 py-2 shadow-sm"
    >
      <span className="flex items-center gap-2 text-sm font-medium text-stone-600">
        <Ikon i={MapPin} className="text-orange-600" />
        {label}
      </span>
      <select
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setCari("");
        }}
        aria-label={ariaLabel}
        className="h-10 min-w-[200px] flex-1 rounded-lg border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-800 focus:border-orange-500 focus:outline-none sm:max-w-xs sm:flex-none"
      >
        {tampil.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {opsi.length > BATAS_CARI && (
        <label className="relative flex min-w-[150px] flex-1 items-center sm:max-w-[220px] sm:flex-none">
          <Ikon i={Search} className="pointer-events-none absolute left-3 text-stone-400" />
          <input
            type="search"
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !q || cocok.length === 0) return;
              e.preventDefault();
              onChange(cocok[0].id);
              setCari("");
            }}
            placeholder="Cari cabang…"
            aria-label={`Cari — ${ariaLabel}`}
            className="h-10 w-full rounded-lg border border-stone-300 bg-white pl-9 pr-3 text-sm focus:border-orange-500 focus:outline-none"
          />
        </label>
      )}
      {q && (
        <span className="text-xs text-stone-500" data-testid="pemilih-lokasi-hasil">
          {cocok.length === 0 ? "Tidak ada yang cocok" : `${cocok.length} cocok — Enter untuk memilih yang teratas`}
        </span>
      )}
    </div>
  );
}
