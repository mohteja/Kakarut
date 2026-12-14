import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MASA_UBAH_ULASAN_HARI, type CompanyRow } from "@kakarut/shared";
import { Card, ErrorText } from "../../components/ui";
import { api } from "../../lib/api";

/** Sakelar ulasan pelanggan (pemilik saja) — tautan di struk WA + QR di struk cetak. */
export function UlasanAktif() {
  const client = useQueryClient();
  const queryKey = ["company"];
  const company = useQuery({ queryKey, queryFn: () => api<CompanyRow>("/company") });
  const simpan = useMutation({
    mutationFn: (aktif: boolean) =>
      api<CompanyRow>("/company", { method: "PATCH", body: { ulasan_aktif: aktif } }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey });
    },
  });
  return (
    <Card className="mb-4 p-4">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-5"
          data-testid="sakelar-ulasan"
          checked={simpan.isPending ? simpan.variables : (company.data?.ulasanAktif ?? false)}
          disabled={!company.data || simpan.isPending}
          onChange={(e) => simpan.mutate(e.target.checked)}
        />
        <span>
          <strong>Minta ulasan pelanggan di struk</strong>
          <span className="block text-sm text-stone-600">
            Struk WA diberi tautan "Beri ulasan" dan struk cetak diberi QR kecil. Pembeli memberi bintang 1–5
            + komentar tanpa login, bisa diubah {MASA_UBAH_ULASAN_HARI} hari sejak nota. Hasilnya di Laporan →
            Ulasan. Nota offline baru mendapat tautan setelah tersinkron.
          </span>
        </span>
      </label>
      <ErrorText error={company.error || simpan.error} />
    </Card>
  );
}
