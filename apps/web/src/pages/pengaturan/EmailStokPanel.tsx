import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CompanyRow, EmailStokDto } from "@kakarut/shared";
import { jumlahBahanStok } from "@kakarut/shared";
import { Card, ErrorText } from "../../components/ui";
import { api } from "../../lib/api";
import { formatAngka, formatTanggalJam } from "../../lib/format";

/**
 * EMAIL STOK HARIAN — sakelar (pemilik saja) + pratinjau isi email bila
 * dikirim SEKARANG, supaya jelas apa dan ke siapa yang datang tiap pagi.
 */
export function EmailStokPanel({ bolehUbah }: { bolehUbah: boolean }) {
  const client = useQueryClient();
  // Pratinjau menghitung saldo SEMUA cabang — jangan diulang tiap fokus jendela.
  const q = useQuery({
    queryKey: ["email-stok"],
    queryFn: () => api<EmailStokDto>("/company/email-stok"),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const simpan = useMutation({
    mutationFn: (aktif: boolean) =>
      api<CompanyRow>("/company", { method: "PATCH", body: { email_stok_aktif: aktif } }),
    onSuccess: async () => {
      await Promise.all(
        [["email-stok"], ["company"]].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
    },
  });
  const d = q.data;
  const jam = `${String(d?.jam ?? 7).padStart(2, "0")}.00`;
  return (
    <Card className="mb-4 space-y-3 p-5" data-testid="panel-email-stok">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-5"
          data-testid="sakelar-email-stok"
          checked={simpan.isPending ? simpan.variables : (d?.aktif ?? false)}
          disabled={!d || !bolehUbah || simpan.isPending}
          onChange={(e) => simpan.mutate(e.target.checked)}
        />
        <span>
          <strong>Email stok menipis/habis tiap pagi</strong>
          <span className="block text-sm text-stone-600">
            Tiap pukul {jam} (zona waktu usaha), owner &amp; admin menerima satu email berisi bahan yang
            menipis atau habis per cabang. Bila semua aman, tidak ada email.
            {!bolehUbah && " Hanya pemilik yang dapat mengubahnya."}
          </span>
        </span>
      </label>
      {d && (
        <div className="rounded-lg bg-stone-50 p-3 text-sm text-stone-700">
          <div>
            <b>Penerima:</b> {d.penerima.length ? d.penerima.join(", ") : "— (belum ada owner/admin aktif)"}
          </div>
          {d.terakhir_kirim && (
            <div className="text-xs text-stone-500">
              Terakhir diproses {formatTanggalJam(d.terakhir_kirim)}
            </div>
          )}
          <div className="mt-2 font-medium">Bila dikirim sekarang:</div>
          {d.cabang.length === 0 ? (
            <div data-testid="pratinjau-stok-aman">Semua stok aman — tidak ada email.</div>
          ) : (
            <ul className="mt-1 space-y-1" data-testid="pratinjau-email-stok">
              {d.cabang.map((c) => (
                <li key={c.branch_id}>
                  <b>{c.nama}</b>: <span className="text-red-600">{c.habis} habis</span>, {c.menipis} menipis
                  <span className="block text-xs text-stone-500">
                    {c.bahan
                      .slice(0, 6)
                      .map((b) => `${b.nama} (${formatAngka(b.saldo)} ${b.satuan})`)
                      .join(", ")}
                    {jumlahBahanStok(c) > 6 && ", …"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <ErrorText error={q.error || simpan.error} />
    </Card>
  );
}
