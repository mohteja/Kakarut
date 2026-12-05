import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CompanyRow } from "@kakarut/shared";
import { Card, ErrorText } from "../../components/ui";
import { api } from "../../lib/api";

export function BayarDuluMeja() {
  const client = useQueryClient();
  const queryKey = ["company"];
  const company = useQuery({ queryKey, queryFn: () => api<CompanyRow>("/company") });
  const simpan = useMutation({
    mutationFn: (aktif: boolean) => api<CompanyRow>("/company", {
      method: "PATCH", body: { bayar_dulu_qr_meja: aktif },
    }),
    onSuccess: async () => {
      await Promise.all([queryKey, ["menu-tamu"]].map(key => client.invalidateQueries({ queryKey: key })));
    },
  });
  return <Card className="mb-3 p-4">
    <label className="flex items-start gap-3">
      <input type="checkbox" className="mt-1 size-5" checked={simpan.isPending ? simpan.variables : (company.data?.bayarDuluQrMeja ?? false)}
        disabled={!company.data || simpan.isPending} onChange={e => simpan.mutate(e.target.checked)} />
      <span><strong>Proses pesanan QR meja setelah dibayar</strong>
        <span className="block text-sm text-stone-600">Berlaku untuk pesanan baru di semua cabang. Jika tamu memilih bayar di kasir, dapur menerima pesanan setelah kasir mencatat pembayaran.</span>
      </span>
    </label>
    <ErrorText error={company.error || simpan.error} />
  </Card>;
}
