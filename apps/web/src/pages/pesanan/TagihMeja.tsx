import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MetodeTunggal, TagihanKasirMejaDto } from "@kakarut/shared";
import { ErrorText, Modal, btnPrimary, btnSecondary, inputClass } from "../../components/ui";
import { api } from "../../lib/api";
import { kodePesananMeja, formatRupiahTagihan } from "../../lib/format";

export function TagihMeja({ id, meja, cabang: branchQuery }: { id: string; meja: string; cabang: string }) {
  const [buka, setBuka] = useState(false);
  const [metode, setMetode] = useState<MetodeTunggal>("tunai");
  const path = `/pesan-meja-staf/${id}${branchQuery}`;
  const client = useQueryClient();
  const tagihan = useQuery({
    queryKey: ["tagihan-meja", id, branchQuery], enabled: buka,
    queryFn: () => api<TagihanKasirMejaDto>(path, { method: "POST", body: { aksi: "tagihan" } }),
    retry: false,
  });
  const bayar = useMutation({
    mutationFn: (total: number) => api(path, { method: "POST", body: {
      aksi: "bayar", metode, total_dilihat: total,
    } }),
    onError: () => { void tagihan.refetch(); },
    onSuccess: () => {
      setBuka(false);
      for (const key of ["pesanan-meja-qr", "pesanan", "meja-status", "riwayat", "shift-aktif"]) {
        void client.invalidateQueries({ queryKey: [key] });
      }
    },
  });
  return <>
    <button className={`${btnPrimary} tombol-aksi-qr`} onClick={() => { bayar.reset(); setBuka(true); }}>Tagih di kasir</button>
    <Modal open={buka} onClose={() => { if (!bayar.isPending) setBuka(false); }} title={"Pembayaran · " + meja}>
      <p>Kode pesanan <strong>{kodePesananMeja(id)}</strong></p>
      {tagihan.data && <p className="mb-3 font-bold">Total tagihan {formatRupiahTagihan(tagihan.data.total)}</p>}
      <label className="block">Metode pembayaran
        <select className={inputClass} value={metode} disabled={bayar.isPending}
          onChange={e => setMetode(e.target.value as MetodeTunggal)}>
          <option value="tunai">Tunai</option><option value="qris">QRIS di kasir</option><option value="transfer">Transfer</option>
        </select>
      </label>
      <p className="my-3 text-sm">Konfirmasi setelah pembayaran diterima. Pesanan akan dikirim ke dapur.</p>
      <ErrorText error={tagihan.error || bayar.error} />
      {tagihan.isError && <button className={btnSecondary} onClick={() => void tagihan.refetch()}>Muat ulang tagihan</button>}
      <button className={btnPrimary} disabled={!tagihan.isSuccess || tagihan.isFetching || bayar.isPending}
        onClick={() => tagihan.data && bayar.mutate(tagihan.data.total)}>
        Konfirmasi lunas dan kirim ke dapur
      </button>
    </Modal>
  </>;
}
