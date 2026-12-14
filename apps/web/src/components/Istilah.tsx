import { useEffect, useRef, useState, type ReactNode } from "react";
import { negaraPerusahaan } from "../lib/format";

/**
 * KAMUS ISTILAH — satu rumah untuk arti singkatan yang dipakai aplikasi.
 *
 * Singkatannya TIDAK diganti: "HPP", "RAB", "PB1", "SO", dan "CK" sudah
 * tercetak di struk, dokumen belanja, laporan, dan aplikasi HP, dan sudah
 * jadi bahasa kerja di dapur. Yang kurang adalah artinya bagi orang yang baru
 * pertama kali membacanya — jadi artinya ditaruh tepat di tempat istilahnya
 * muncul, dan cukup ditulis sekali di sini.
 */
export const ISTILAH = {
  hpp: {
    nama: "HPP",
    arti: "Harga Pokok Penjualan — biaya bahan untuk membuat satu porsi menu.",
  },
  food_cost: {
    nama: "Food Cost",
    arti: "Persentase biaya bahan (HPP) terhadap harga jual. Makin kecil, makin besar untungnya.",
  },
  markup: {
    nama: "Markup",
    arti: "Angka pengali: HPP × markup = harga saran.",
  },
  rab: {
    nama: "RAB",
    arti: "Rencana Anggaran Belanja — daftar belanja yang diajukan sebelum barangnya dibeli.",
  },
  pb1: {
    nama: "PB1",
    arti: "Pajak restoran yang dipungut dari pembeli dan disetor ke pemerintah daerah.",
  },
  so: {
    nama: "SO",
    arti: "Stock Opname — menghitung stok fisik di rak, lalu mencocokkannya dengan catatan aplikasi.",
  },
  so_harian: {
    nama: "SO Harian",
    arti: "Cek cepat tiap hari: tandai bahan ada atau tidak ada. Tidak perlu menghitung jumlahnya.",
  },
  so_mingguan: {
    nama: "SO Mingguan",
    arti: "Hitung semua bahan tiap minggu, lalu cocokkan jumlahnya dengan catatan aplikasi.",
  },
  ck: {
    nama: "CK",
    arti: "Central Kitchen — dapur pusat yang memproduksi bahan untuk cabang.",
  },
  laba_kotor: {
    nama: "Laba kotor",
    arti: "Omzet dikurangi biaya bahan (HPP). Belum dipotong gaji, sewa, dan biaya lain.",
  },
} as const;

export type KunciIstilah = keyof typeof ISTILAH;

/**
 * Istilah bergaris titik-titik; artinya muncul saat disentuh, diklik, atau
 * difokus. Balonnya `fixed` (dihitung dari posisi istilahnya) supaya tidak
 * terpotong pembungkus tabel yang `overflow-x-auto`.
 *
 * Isi (`children`) boleh berbeda dari nama kamusnya — mis. "HPP terpakai"
 * tetap menjelaskan "HPP".
 */
export function Istilah({ k, children }: { k: KunciIstilah; children?: ReactNode }) {
  // Pajak penjualan berganti nama & arti mengikuti negara perusahaan.
  const { nama, arti } =
    k === "pb1" && negaraPerusahaan().pajak === "vat"
      ? { nama: "VAT", arti: "Pajak pertambahan nilai yang dipungut dari pembeli dan dilaporkan ke otoritas pajak (ZATCA)." }
      : ISTILAH[k];
  const akar = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  /*
   * DISEMATKAN lewat klik/ketuk. Tanpa ini klik mouse MENUTUP balonnya: kursor
   * yang datang untuk mengklik sudah membukanya lewat hover, jadi klik yang
   * "membuka-tutup" selalu jatuh di sisi tutup. Hover hanya mengintip; klik
   * menyematkan, klik lagi (atau klik di luar) melepasnya.
   */
  const sematRef = useRef(false);

  const buka = () => {
    const r = akar.current?.getBoundingClientRect();
    if (!r) return;
    const lebar = 256;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - lebar - 8));
    setPos({ top: r.bottom + 6, left });
  };
  const tutup = () => {
    sematRef.current = false;
    setPos(null);
  };

  useEffect(() => {
    if (!pos) return;
    // Balon `fixed` tak ikut bergulir — begitu halaman digeser, tutup saja.
    const diLuar = (e: Event) => {
      if (akar.current && !akar.current.contains(e.target as Node)) tutup();
    };
    window.addEventListener("scroll", tutup, true);
    document.addEventListener("pointerdown", diLuar);
    return () => {
      window.removeEventListener("scroll", tutup, true);
      document.removeEventListener("pointerdown", diLuar);
    };
  }, [pos]);

  return (
    <span
      ref={akar}
      tabIndex={0}
      role="button"
      aria-label={`${nama}: ${arti}`}
      data-testid={`istilah-${k}`}
      onMouseEnter={buka}
      onMouseLeave={() => {
        if (!sematRef.current) tutup();
      }}
      onFocus={buka}
      onBlur={tutup}
      onClick={(e) => {
        e.stopPropagation();
        if (sematRef.current) tutup();
        else {
          sematRef.current = true;
          buka();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") tutup();
      }}
      className="cursor-help underline decoration-stone-400 decoration-dotted underline-offset-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
    >
      {children ?? nama}
      {pos && (
        <span
          role="tooltip"
          data-testid="istilah-arti"
          style={{ top: pos.top, left: pos.left }}
          className="fixed z-50 block w-64 rounded-lg bg-stone-900 px-3 py-2 text-left text-xs font-normal normal-case leading-snug tracking-normal text-white shadow-lg"
        >
          <b>{nama}</b> — {arti}
        </span>
      )}
    </span>
  );
}
