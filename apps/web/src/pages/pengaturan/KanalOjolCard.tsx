import { LABEL_KANAL, angkaDari, type KanalOjol, type KanalOjolDto } from "@kakarut/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Card, ErrorText, inputClass } from "../../components/ui";
import { api } from "../../lib/api";

/**
 * KANAL OJOL (2026-12-11): GoFood / GrabFood / ShopeeFood. Menyalakan kanal
 * memunculkan pilihannya di kasir; komisi (persen atas nilai bersih) dicatat
 * per transaksi dan mengurangi estimasi profit di laporan. Harga khusus per
 * menu diatur di form menu — tanpa harga khusus, kanal memakai harga jual biasa.
 */
export function KanalOjolCard({ tamu }: { tamu: boolean }) {
  const { data, error } = useQuery({
    queryKey: ["kanal-ojol"],
    queryFn: () => api<KanalOjolDto[]>("/company/kanal"),
  });
  return (
    <Card className="mt-4 space-y-3 p-5" data-testid="kartu-kanal-ojol">
      <div>
        <h2 className="font-semibold">🛵 Kanal ojol</h2>
        <p className="text-xs text-stone-500">
          Pesanan GoFood, GrabFood, dan ShopeeFood dicatat terpisah dengan harga & komisinya sendiri.
          Harga per menu diatur di halaman Menu; menu tanpa harga khusus memakai harga jual biasa.
          Service charge tidak berlaku untuk pesanan ojol.
        </p>
      </div>
      <ErrorText error={error} />
      {(data ?? []).map((k) => (
        <BarisKanal key={k.kanal} k={k} tamu={tamu} />
      ))}
    </Card>
  );
}

function BarisKanal({ k, tamu }: { k: KanalOjolDto; tamu: boolean }) {
  const queryClient = useQueryClient();
  const [komisi, setKomisi] = useState(String(k.komisi_persen ?? 20));
  const komisiNum = angkaDari(komisi);
  const komisiSah = Number.isFinite(komisiNum) && komisiNum >= 0 && komisiNum <= 100;
  const simpan = useMutation({
    mutationFn: (aktif: boolean) =>
      api<KanalOjolDto[]>(`/company/kanal/${k.kanal}`, {
        method: "PUT",
        body: { aktif, ...(komisiSah ? { komisi_persen: komisiNum } : {}) },
      }),
    onSuccess: (rows) => queryClient.setQueryData(["kanal-ojol"], rows),
  });
  const label = LABEL_KANAL[k.kanal as KanalOjol];
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 p-3">
      <label className="flex min-w-36 items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={k.aktif}
          disabled={tamu || simpan.isPending}
          aria-label={`Aktifkan ${label}`}
          onChange={(e) => simpan.mutate(e.target.checked)}
        />
        {label}
      </label>
      <label className="flex items-center gap-2 text-sm text-stone-600">
        Komisi
        <input
          className={`${inputClass} w-20`}
          inputMode="decimal"
          aria-label={`Komisi ${label}`}
          value={komisi}
          onChange={(e) => setKomisi(e.target.value)}
        />
        %
      </label>
      <button
        type="button"
        className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm hover:bg-stone-50 disabled:opacity-50"
        disabled={tamu || simpan.isPending || !komisiSah}
        onClick={() => simpan.mutate(k.aktif)}
      >
        Simpan komisi
      </button>
      {!komisiSah && <span className="text-xs text-red-600">Komisi 0–100</span>}
      <ErrorText error={simpan.error} />
    </div>
  );
}
