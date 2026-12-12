import {
  Children,
  Fragment,
  isValidElement,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronRight } from "lucide-react";
import { useLocation } from "react-router-dom";
import { Ikon } from "./Ikon";
import { bacaLokal, tulisLokal } from "../lib/simpanan";

/**
 * Kelompok tautan sidebar yang bisa dilipat.
 *
 * Sidebar owner dulu satu daftar datar berisi 31 tautan. Di sini tautan yang
 * sama dikumpulkan per urusan (Penjualan, Stok & Belanja, …) dan tiap kelompok
 * bisa dilipat. Tiga aturannya:
 *
 * 1. Kelompok tanpa isi tidak dirender — syarat tiap tautan tetap ditulis di
 *    `Layout.tsx`, jadi kelompoknya ikut hilang bila semua tautannya hilang.
 * 2. Kelompok yang memuat halaman yang sedang dibuka selalu terbuka saat
 *    halaman itu didatangi, supaya tautan aktifnya tak pernah tersembunyi.
 * 3. Kelompok yang terlipat tetap memberi tanda (titik oranye) bila ada
 *    lencana di dalamnya — lencana yang terlipat bukan berarti nol.
 *
 * Isinya tetap dirender saat terlipat (disembunyikan dengan `hidden`), sebab
 * aturan 2 dan 3 dibaca dari tautannya sendiri, bukan dari daftar kedua yang
 * harus dijaga sama.
 */

const KUNCI = "kakarut:nav-grup:";

function bacaSimpanan(id: string): boolean | null {
  const v = bacaLokal(KUNCI + id);
  return v === "1" ? true : v === "0" ? false : null;
}

/** Anak yang sungguh dirender; fragmen dibuka supaya `<>{false}</>` terhitung kosong. */
function isiNyata(n: ReactNode): ReactNode[] {
  return Children.toArray(n).flatMap((c) =>
    isValidElement<{ children?: ReactNode }>(c) && c.type === Fragment
      ? isiNyata(c.props.children)
      : [c],
  );
}

export function NavGrup({
  id,
  judul,
  awalBuka = true,
  children,
}: {
  /** Kunci simpanan pilihan lipat; juga dipakai `data-testid="nav-grup-<id>"`. */
  id: string;
  judul: string;
  /** Keadaan saat pengguna belum pernah melipat/membukanya di perangkat ini. */
  awalBuka?: boolean;
  children: ReactNode;
}) {
  const [buka, setBuka] = useState(() => bacaSimpanan(id) ?? awalBuka);
  const [adaLencana, setAdaLencana] = useState(false);
  const isi = useRef<HTMLDivElement>(null);
  const idIsi = useId();
  const { pathname } = useLocation();

  // Aturan 2 — hanya saat halamannya berganti, jadi pengguna tetap bisa
  // melipat kelompok dari halaman yang sedang ia buka.
  //
  // "Memuat halaman" = memuat tautan aktif yang PALING SPESIFIK. `NavLink`
  // tanpa `end` ikut aktif pada awalan: "Menu & HPP" (/menu) menyala di
  // /menu/lihat, "Perlengkapan" di /perlengkapan/beli. Tanpa saringan ini
  // membuka Lihat Menu ikut membuka kelompok Menu & Bahan.
  useLayoutEffect(() => {
    const aktif = (akar: ParentNode | null | undefined) => [
      ...(akar?.querySelectorAll<HTMLAnchorElement>('a[aria-current="page"]') ?? []),
    ];
    const milik = aktif(isi.current);
    if (milik.length === 0) return;
    const terpanjang = Math.max(...aktif(isi.current?.closest("nav")).map((a) => a.pathname.length));
    if (milik.some((a) => a.pathname.length === terpanjang)) setBuka(true);
  }, [pathname]);

  // Aturan 3 — tiap render, karena lencana datang dari kueri berkala.
  useLayoutEffect(() => {
    setAdaLencana(!!isi.current?.querySelector('[data-testid^="nav-lencana-"]'));
  });

  if (isiNyata(children).length === 0) return null;

  return (
    <div data-testid={`nav-grup-${id}`} className="mt-2 flex flex-col gap-1">
      <button
        type="button"
        aria-expanded={buka}
        aria-controls={idIsi}
        onClick={(e) => {
          // <nav> menutup drawer HP pada tiap klik; melipat kelompok bukan navigasi.
          e.stopPropagation();
          setBuka(!buka);
          tulisLokal(KUNCI + id, !buka ? "1" : "0");
        }}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-stone-400 hover:bg-stone-800 hover:text-white"
      >
        <span className="min-w-0 flex-1 truncate">{judul}</span>
        {!buka && adaLencana && (
          <span
            data-testid={`nav-grup-tanda-${id}`}
            title="Ada yang perlu dilihat di dalam"
            aria-label="ada yang perlu dilihat"
            className="h-2 w-2 shrink-0 rounded-full bg-orange-500"
          />
        )}
        <Ikon i={ChevronRight} className={`text-sm transition-transform ${buka ? "rotate-90" : ""}`} />
      </button>
      <div id={idIsi} ref={isi} className={buka ? "flex flex-col gap-1" : "hidden"}>
        {children}
      </div>
    </div>
  );
}
