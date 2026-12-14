import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Kategori kasir dalam SATU baris yang bisa digeser.
 *
 * Bentuk lamanya `flex-wrap`: dengan belasan kategori ia memakan 3–4 baris,
 * dan di layar 1366×768 katalognya tinggal menampilkan satu baris kartu menu.
 * Tinggi baris ini tetap berapa pun jumlah kategorinya.
 *
 * Yang tak terlihat tetap harus terasa ADA: tepi yang masih punya isi diberi
 * pudar, dan di layar bermouse (≥ md) diberi tombol panah — menggeser
 * mendatar dengan roda mouse bukan hal yang diketahui semua kasir.
 *
 * `kunciAktif` = kategori yang sedang dipilih; saat berubah, chip-nya digeser
 * masuk pandangan (chip ditandai `data-aktif="true"` oleh pemanggil).
 */
export function BarisKategori({ kunciAktif, children }: { kunciAktif: string; children: ReactNode }) {
  const gulir = useRef<HTMLDivElement>(null);
  const [kiri, setKiri] = useState(false);
  const [kanan, setKanan] = useState(false);

  const ukur = useCallback(() => {
    const el = gulir.current;
    if (!el) return;
    setKiri(el.scrollLeft > 4);
    setKanan(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = gulir.current;
    if (!el) return;
    ukur();
    const ro = new ResizeObserver(ukur);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ukur]);

  // Jumlah/nama kategori berubah (ganti cabang, kanal) → ukur ulang.
  useEffect(ukur);

  useEffect(() => {
    const el = gulir.current;
    const chip = el?.querySelector<HTMLElement>('[data-aktif="true"]');
    if (!el || !chip) return;
    // Hanya geser MENDATAR di dalam baris ini — `scrollIntoView` ikut
    // menggulung halaman bila barisnya sedang di luar layar.
    const sela = 40;
    const kiriChip = chip.offsetLeft - el.offsetLeft;
    if (kiriChip < el.scrollLeft + sela) el.scrollLeft = Math.max(0, kiriChip - sela);
    else if (kiriChip + chip.offsetWidth > el.scrollLeft + el.clientWidth - sela)
      el.scrollLeft = kiriChip + chip.offsetWidth - el.clientWidth + sela;
  }, [kunciAktif]);

  const geser = (arah: 1 | -1) => {
    const el = gulir.current;
    if (el) el.scrollBy({ left: arah * el.clientWidth * 0.8, behavior: "smooth" });
  };

  const panah =
    "absolute top-1/2 z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-stone-300 bg-white text-stone-600 shadow-sm hover:bg-stone-50 md:flex";

  return (
    <div className="relative mb-3" data-testid="baris-kategori">
      <div
        ref={gulir}
        onScroll={ukur}
        className="flex gap-2 overflow-x-auto scroll-px-10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>
      {kiri && (
        <>
          <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-stone-100 to-transparent" />
          <button type="button" aria-label="Kategori sebelumnya" onClick={() => geser(-1)} className={`${panah} left-0`}>
            ‹
          </button>
        </>
      )}
      {kanan && (
        <>
          <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-stone-100 to-transparent" />
          <button type="button" aria-label="Kategori berikutnya" onClick={() => geser(1)} className={`${panah} right-0`}>
            ›
          </button>
        </>
      )}
    </div>
  );
}
