import { TagihMeja } from "./TagihMeja";
import { PeriksaStatis } from "./PeriksaStatis";
import { useState } from "react";
import { useCabangData } from "../../context/BranchContext";
import { useAuth } from "../../context/AuthContext";
import { usePrinter } from "../../context/PrinterContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { CabangDto, CompanyRow, ItemPesanMeja, OrderSlipData } from "@kakarut/shared";
import { api } from "../../lib/api";
import { ErrorText, btnPrimary, btnSecondary } from "../../components/ui";
import { kodePesananMeja, formatRupiahTagihan as formatRupiah, waktuKertasWIB } from "../../lib/format";

type Order = { id: string; meja: string; items: ItemPesanMeja[]; bayar_dulu?: boolean; pembayaran?: string|null; nominal?: number|null };

/** "Extra keju ×2" (bentuk `tambahan` dari server) → add-on slip. */
export function addonDariTambahan(t: string): { nama: string; jumlah: number } {
  const m = /^(.*) ×(\d+)$/.exec(t);
  return m ? { nama: m[1], jumlah: Number(m[2]) } : { nama: t, jumlah: 1 };
}

/**
 * ANTREAN PESANAN QR — kini di layar KASIR (permintaan pemilik 2026-12-14):
 * pesanan tamu masuk ke kasir dulu; kasir menerima → TIKET PESANAN (menu &
 * jumlah, tanpa harga) langsung tercetak → pesanannya baru tampil di papan
 * Pesanan Masuk. Papan Pesanan Masuk tak lagi memuat konfirmasi apa pun.
 *
 * Tiket hanya dicetak bila printer thermal terpilih — mode "Cetak Browser"
 * butuh dialog cetak per kertas, jadi di sana pesanannya cukup diterima.
 */
export function AntreanQr() {
  const client = useQueryClient();
  const { auth } = useAuth();
  const { isThermal, printOrderSlip } = usePrinter();
  const { query: branchQuery, id: branchId } = useCabangData();
  const q = useQuery({
    queryKey: ["pesanan-meja-qr", branchQuery],
    queryFn: () => api<Order[]>(`/pesan-meja-staf${branchQuery}`),
    refetchInterval: 5000,
  });
  // Kunci query SAMA dengan KasirPage → tak ada permintaan tambahan.
  const { data: company } = useQuery({ queryKey: ["company"], queryFn: () => api<CompanyRow>("/company") });
  const { data: daftarCabang } = useQuery({ queryKey: ["cabang"], queryFn: () => api<CabangDto[]>("/cabang") });
  const [gagalCetak, setGagalCetak] = useState<{ order: Order; pesan: string } | null>(null);

  async function cetakTiket(o: Order) {
    const data: OrderSlipData = {
      companyNama: company?.nama ?? "",
      branchNama: daftarCabang?.find((b) => b.id === branchId)?.nama ?? "",
      nomor: null,
      waktu: waktuKertasWIB(new Date()),
      isDineIn: true,
      mejaLabel: o.meja,
      items: o.items.map((i) => ({
        nama: i.nama,
        qty: i.qty,
        catatan: i.catatan?.trim() || null,
        addons: i.tambahan.map(addonDariTambahan),
      })),
      kasir: auth?.user.nama ?? null,
    };
    setGagalCetak(null);
    try {
      await printOrderSlip(data);
    } catch (e) {
      setGagalCetak({ order: o, pesan: e instanceof Error ? e.message : String(e) });
    }
  }

  const aksi = useMutation({
    mutationFn: ({ order, aksi }: { order: Order; aksi: "terima" | "tolak" }) =>
      api(`/pesan-meja-staf/${order.id}${branchQuery}`, { method: "POST", body: { aksi } }),
    onSuccess: (_, { order, aksi }) => {
      // Dicetak SESUDAH server menerima: tiket berarti "masuk dapur", dan itu
      // baru benar begitu pesanannya sudah di bill + papan Pesanan Masuk.
      if (aksi === "terima" && isThermal) void cetakTiket(order);
      return Promise.all(
        ["pesanan-meja-qr", "pesanan", "open-bill", "meja-status"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      <h2 className="font-bold">Pesanan QR menunggu konfirmasi</h2>
      <ErrorText error={q.error || aksi.error} />
      {gagalCetak && (
        <div className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          Pesanan {gagalCetak.order.meja} sudah diterima, tapi tiketnya gagal dicetak: {gagalCetak.pesan}{" "}
          <button className="font-semibold underline" onClick={() => void cetakTiket(gagalCetak.order)}>
            Cetak ulang
          </button>
        </div>
      )}
      {!q.error && q.data && q.data.length === 0 && (
        <p className="mt-2 text-sm text-stone-600">Tidak ada pesanan QR yang menunggu.</p>
      )}
      {q.data?.map((o) => (
        <div key={o.id} className="mt-3 border-t border-amber-200 pt-3">
          <b>{o.meja}</b>
          {o.bayar_dulu && <p>Kode pesanan <strong>{kodePesananMeja(o.id)}</strong></p>}
          {o.pembayaran === "lunas" && <p className="font-semibold text-emerald-700">Lunas QRIS sandbox · {formatRupiah(o.nominal ?? 0)}</p>}
          {o.items.map((i, n) => (
            <p key={n}>
              {i.qty} × {i.nama} · {formatRupiah(i.harga * i.qty)}
              {i.tambahan.length > 0 && " · " + i.tambahan.join(", ")}{" "}
              {i.catatan && " · " + i.catatan}
            </p>
          ))}
          {o.pembayaran === "verifikasi" ? <div className="mt-2">
            <p>Menunggu verifikasi · {formatRupiah(o.nominal ?? 0)}</p>
            <PeriksaStatis id={o.id} meja={o.meja} cabang={branchQuery} selesai={()=>{for(const key of ["pesanan-meja-qr","pesanan","meja-status","open-bill"]) void client.invalidateQueries({queryKey:[key]});}}/>
          </div> : <div className="mt-2 flex flex-wrap gap-2">
            {o.bayar_dulu ? <TagihMeja id={o.id} meja={o.meja} cabang={branchQuery} /> : <button
              disabled={aksi.isPending}
              className={btnPrimary}
              onClick={() => aksi.mutate({ order: o, aksi: "terima" })}
            >
              {isThermal ? "Terima & cetak tiket" : "Terima ke dapur"}
            </button>}
            <button
              disabled={aksi.isPending}
              className={btnSecondary}
              onClick={() => {
                if (confirm("Tolak pesanan dari " + o.meja + "?"))
                  aksi.mutate({ order: o, aksi: "tolak" });
              }}
            >
              Tolak
            </button>
          </div>}
        </div>
      ))}
    </section>
  );
}
