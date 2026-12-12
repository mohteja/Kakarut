import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { Ikon } from "./Ikon";
import { btnSecondary } from "./ui";

/**
 * Satu aksi di dalam menu "Lainnya". `ke` → tautan; tanpa `ke` → tombol yang
 * menjalankan `onKlik`. Salah satunya wajib ada.
 */
export interface AksiLainnya {
  label: ReactNode;
  ikon?: LucideIcon;
  ke?: string;
  onKlik?: () => void;
  nonaktif?: boolean;
  /** Keterangan saat disentuh (atribut `title`). */
  keterangan?: string;
}

/**
 * MENU "LAINNYA" DI KEPALA HALAMAN.
 *
 * Kepala halaman yang memajang lima tombol sejajar (Stok: Riwayat, Stok Awal,
 * Cek Harian, SO Mingguan, Opname Perlengkapan) menghabiskan satu layar HP
 * sebelum datanya terlihat, dan tak satu pun tombolnya terbaca sebagai yang
 * utama. Aturannya: SATU tombol utama (paling banyak satu pendamping), sisanya
 * di sini.
 *
 * Aksi yang `false`/`null` dilewati — pemanggil cukup menulis
 * `syarat && { … }` — dan menu tak dirender sama sekali bila tak ada isinya.
 */
export function MenuLainnya({
  aksi,
  label = "Lainnya",
  id = "lainnya",
}: {
  aksi: (AksiLainnya | false | null | undefined)[];
  label?: string;
  /** Pembeda `data-testid` bila satu halaman punya lebih dari satu menu. */
  id?: string;
}) {
  const [buka, setBuka] = useState(false);
  const akar = useRef<HTMLDivElement>(null);
  const daftar = aksi.filter((a): a is AksiLainnya => !!a);

  useEffect(() => {
    if (!buka) return;
    const diLuar = (e: MouseEvent) => {
      if (akar.current && !akar.current.contains(e.target as Node)) setBuka(false);
    };
    const tombol = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBuka(false);
    };
    document.addEventListener("mousedown", diLuar);
    document.addEventListener("keydown", tombol);
    return () => {
      document.removeEventListener("mousedown", diLuar);
      document.removeEventListener("keydown", tombol);
    };
  }, [buka]);

  if (daftar.length === 0) return null;

  const kelasBaris =
    "flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div ref={akar} className="relative" data-testid={`menu-${id}`}>
      <button
        type="button"
        onClick={() => setBuka((b) => !b)}
        aria-haspopup="menu"
        aria-expanded={buka}
        data-testid={`menu-${id}-tombol`}
        className={`${btnSecondary} inline-flex items-center gap-1.5`}
      >
        {label}
        <Ikon i={ChevronDown} className={`transition-transform ${buka ? "rotate-180" : ""}`} />
      </button>
      {buka && (
        <div
          role="menu"
          className="absolute right-0 z-30 mt-1 w-60 overflow-hidden rounded-lg border border-stone-200 bg-white py-1 shadow-lg max-sm:left-0 max-sm:right-auto"
        >
          {daftar.map((a, i) =>
            a.ke ? (
              <Link
                key={i}
                to={a.ke}
                role="menuitem"
                title={a.keterangan}
                onClick={() => setBuka(false)}
                className={kelasBaris}
              >
                {a.ikon && <Ikon i={a.ikon} className="text-stone-500" />}
                <span className="min-w-0 flex-1">{a.label}</span>
              </Link>
            ) : (
              <button
                key={i}
                type="button"
                role="menuitem"
                title={a.keterangan}
                disabled={a.nonaktif}
                onClick={() => {
                  setBuka(false);
                  a.onKlik?.();
                }}
                className={kelasBaris}
              >
                {a.ikon && <Ikon i={a.ikon} className="text-stone-500" />}
                <span className="min-w-0 flex-1">{a.label}</span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
