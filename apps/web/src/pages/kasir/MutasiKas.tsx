import type { MutasiKasRow } from "@kakarut/shared";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { uuidV4 } from "../../lib/idempoten";
import { formatRupiah, formatTanggalJam } from "../../lib/format";
import { ErrorText, btnSecondary, inputClass } from "../../components/ui";

export function RiwayatMutasi({ shiftId }: { shiftId: string }) {
  const riwayat = useQuery({
    queryKey: ["mutasi-kas", shiftId],
    queryFn: () => api<MutasiKasRow[]>(`/shift/${shiftId}/mutasi-kas`),
  });
  return (
    <div className="my-2">
      <ErrorText error={riwayat.error} />
      {riwayat.data?.length === 0 && <p className="text-sm text-stone-500">Belum ada mutasi kas.</p>}
      {riwayat.data?.map((r) => (
        <div key={r.id} className="border-t py-2 text-sm">
          <strong>Kas {r.jenis} · {formatRupiah(r.nominal)}</strong>
          <div>{r.alasan}</div>
          <div className="text-xs text-stone-500">{r.kasir} · {formatTanggalJam(r.waktu)}</div>
        </div>
      ))}
    </div>
  );
}

export function MutasiKas({ shiftId, branchQuery }: { shiftId: string; branchQuery: string }) {
  const qc = useQueryClient();
  const [jenis, ubahJenis] = useState("masuk");
  const [angka, ubahAngka] = useState("");
  const [alasan, ubahAlasan] = useState("");
  const [kunci, setKunci] = useState(uuidV4);
  const simpan = useMutation({
    mutationFn: () => api(`/shift/mutasi-kas${branchQuery}`, {
      method: "POST",
      body: { shift_id: shiftId, client_ref: kunci, jenis, nominal: Number(angka), alasan: alasan.trim() },
    }),
    onSuccess: () => {
      ubahAngka("");
      ubahAlasan("");
      setKunci(uuidV4());
      for (const key of ["shift-aktif", "mutasi-kas", "shift-detail", "shift-pantau"]) {
        qc.invalidateQueries({ queryKey: [key] });
      }
    },
  });
  return (
    <details className="my-3 rounded-lg border p-3">
      <summary>Kas masuk / keluar</summary>
      <fieldset className="mt-2 grid gap-2" disabled={simpan.isPending}>
        <label>Jenis
          <select className={inputClass} value={jenis} onChange={(e) => ubahJenis(e.target.value)}>
            <option value="masuk">Kas masuk</option>
            <option value="keluar">Kas keluar</option>
          </select>
        </label>
        <label>Nominal (Rp)
          <input className={inputClass} inputMode="numeric" value={angka}
            onChange={(e) => ubahAngka(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label>Alasan
          <input className={inputClass} value={alasan} maxLength={300} onChange={(e) => ubahAlasan(e.target.value)} />
        </label>
        <button className={btnSecondary} type="button" disabled={!Number(angka) || !alasan.trim()} onClick={() => simpan.mutate()}>
          {simpan.isPending ? "Mencatat…" : `Catat kas ${jenis}`}
        </button>
        <ErrorText error={simpan.error} />
      </fieldset>
      <RiwayatMutasi shiftId={shiftId} />
    </details>
  );
}
