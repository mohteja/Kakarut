import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { BellRingIcon } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Ikon } from "../../components/Ikon";
import { useCabangData } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { akuiPesananQr, type PesananQrMenunggu } from "../../lib/bunyiPesananQr";
import { AntreanQr } from "../pesanan/AntreanQr";

/** Parameter URL yang membuka jendela antrean QR di layar Kasir. */
export const PARAM_ANTREAN_QR = "qr";

/**
 * Konfirmasi pesanan QR meja di layar KASIR (bukan lagi di Pesanan Masuk).
 *
 * Jendelanya dibuka lewat `?qr=1` — supaya kartu pemberitahuan di Layout
 * (halaman mana pun) bisa langsung membukanya — dan berlapis DI ATAS jendela
 * "Pilih Meja" yang terbuka sendiri saat belum ada meja terpilih (z-50).
 * Bilah kuningnya tetap ada untuk kasir yang menutup kartu pemberitahuan.
 *
 * POP-UP (permintaan pemilik 2026-12-14: "di kasir munculkan pop up ketika
 * ada orderan dari meja"): pesanan yang DATANG selagi layar Kasir terbuka
 * membuka jendela ini sendiri. Pesanan yang sudah menunggu saat Kasir dibuka
 * cukup lewat bilah + kartu pemberitahuan — tak ada jendela mendadak tiap
 * kali kasir kembali ke layar ini.
 */
export function AntreanQrKasir({ companyNama, branchNama }: { companyNama: string; branchNama: string }) {
  const [params, setParams] = useSearchParams();
  const buka = params.get(PARAM_ANTREAN_QR) === "1";
  const { query: branchQuery } = useCabangData();
  const q = useQuery({
    queryKey: ["pesanan-meja-qr", branchQuery],
    queryFn: () => api<PesananQrMenunggu[]>(`/pesan-meja-staf${branchQuery}`),
    refetchInterval: 10_000,
  });
  const n = q.data?.length ?? 0;
  // Klik kasir di bilah / jendela = sudah tahu → dering berhenti (kedipnya
  // tetap sampai pesanannya ditangani).
  const akui = () => akuiPesananQr((q.data ?? []).map((o) => o.id));
  const setBuka = (v: boolean) =>
    setParams(
      (p) => {
        const baru = new URLSearchParams(p);
        if (v) baru.set(PARAM_ANTREAN_QR, "1");
        else baru.delete(PARAM_ANTREAN_QR);
        return baru;
      },
      { replace: true },
    );

  // `null` = belum ada bacaan; bacaan pertama hanya MENCATAT yang sudah ada.
  const dikenal = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!q.data) return;
    const ids = q.data.map((o) => o.id);
    if (dikenal.current === null) {
      dikenal.current = new Set(ids);
      return;
    }
    const baru = ids.filter((id) => !dikenal.current!.has(id));
    if (baru.length === 0) return;
    for (const id of baru) dikenal.current.add(id);
    if (!buka) setBuka(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hanya saat data berganti
  }, [q.data]);

  return (
    <>
      {/* Gagal memuat ≠ tidak ada pesanan: bilah yang lenyap saat polling
          gagal akan mengklaim "tak ada yang menunggu". */}
      {q.isError && n === 0 && (
        <button
          type="button"
          onClick={() => setBuka(true)}
          className="flex w-full items-center justify-between gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-left text-sm text-red-800"
          data-testid="bilah-antrean-qr-gagal"
        >
          <b>Antrean pesanan QR gagal dimuat</b>
          <span className="font-semibold underline">Buka</span>
        </button>
      )}
      {n > 0 && (
        <button
          type="button"
          onClick={() => {
            akui();
            setBuka(true);
          }}
          className="kedip-qr flex w-full items-center justify-between gap-2 rounded-lg border-2 px-3 py-2 text-left text-sm text-amber-900"
          data-testid="bilah-antrean-qr"
        >
          <b>
            <Ikon i={BellRingIcon} /> {n} pesanan QR menunggu konfirmasi
          </b>
          <span className="font-semibold underline">Konfirmasi</span>
        </button>
      )}
      {buka && (
        <div
          className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/40 p-4 print:hidden"
          onClick={() => {
            akui();
            setBuka(false);
          }}
        >
          <div
            role="dialog"
            aria-label="Pesanan QR meja"
            className="mt-10 w-full max-w-lg rounded-xl bg-white p-4 shadow-xl"
            onClick={(e) => {
              e.stopPropagation();
              akui();
            }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold text-stone-800">Pesanan QR meja</h2>
              <button onClick={() => setBuka(false)} className="text-stone-400 hover:text-stone-700" aria-label="Tutup">
                ✕
              </button>
            </div>
            <AntreanQr companyNama={companyNama} branchNama={branchNama} />
          </div>
        </div>
      )}
    </>
  );
}
