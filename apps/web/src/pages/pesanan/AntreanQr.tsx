import { TagihMeja } from "./TagihMeja";
import { PeriksaStatis } from "./PeriksaStatis";
import { useCabangData } from "../../context/BranchContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ItemPesanMeja } from "@kakarut/shared";
import { api } from "../../lib/api";
import { ErrorText, btnPrimary, btnSecondary } from "../../components/ui";
import { kodePesananMeja, formatRupiahTagihan as formatRupiah } from "../../lib/format";
type Order = { id: string; meja: string; items: ItemPesanMeja[]; bayar_dulu?: boolean; pembayaran?: string|null; nominal?: number|null };
export function AntreanQr() {
  const client = useQueryClient();
  const { query: branchQuery } = useCabangData();
  const q = useQuery({
    queryKey: ["pesanan-meja-qr", branchQuery],
    queryFn: () => api<Order[]>(`/pesan-meja-staf${branchQuery}`),
    refetchInterval: 5000,
  });
  const aksi = useMutation({
    mutationFn: ({ id, aksi }: { id: string; aksi: "terima" | "tolak" }) =>
      api(`/pesan-meja-staf/${id}${branchQuery}`, { method: "POST", body: { aksi } }),
    onSuccess: () =>
      Promise.all(
        ["pesanan-meja-qr", "pesanan", "open-bill", "meja-status"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  });
  if (!q.error && !q.data?.length) return null;
  return (
    <section className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <h2 className="font-bold">Pesanan QR menunggu konfirmasi</h2>
      <ErrorText error={q.error || aksi.error} />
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
              onClick={() => aksi.mutate({ id: o.id, aksi: "terima" })}
            >
              Terima ke dapur
            </button>}
            <button
              disabled={aksi.isPending}
              className={btnSecondary}
              onClick={() => {
                if (confirm("Tolak pesanan dari " + o.meja + "?"))
                  aksi.mutate({ id: o.id, aksi: "tolak" });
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
