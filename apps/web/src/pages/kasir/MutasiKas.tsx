import type { JenisKasKeluar, KategoriBiaya, MutasiKasRow } from "@kakarut/shared";
import { KATEGORI_BIAYA, LABEL_KATEGORI_BIAYA } from "@kakarut/shared";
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
          {r.jenis_keluar && (
            <span className="ml-2 rounded bg-stone-100 px-1.5 text-xs" data-testid="mutasi-jenis-keluar">
              {r.jenis_keluar === "setoran"
                ? "Setoran"
                : `Biaya · ${r.kategori_biaya ? LABEL_KATEGORI_BIAYA[r.kategori_biaya] : ""}`}
            </span>
          )}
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
  /** Kas keluar wajib dipilah: biaya (masuk laba rugi) atau setoran. */
  const [jenisKeluar, ubahJenisKeluar] = useState<JenisKasKeluar | "">("");
  const [kategori, ubahKategori] = useState<KategoriBiaya>("perlengkapan");
  const keluar = jenis === "keluar";
  const [kunci, setKunci] = useState(uuidV4);
  const simpan = useMutation({
    mutationFn: () => api(`/shift/mutasi-kas${branchQuery}`, {
      method: "POST",
      body: {
        shift_id: shiftId, client_ref: kunci, jenis, nominal: Number(angka), alasan: alasan.trim(),
        ...(keluar && {
          jenis_keluar: jenisKeluar,
          kategori_biaya: jenisKeluar === "biaya" ? kategori : null,
        }),
      },
    }),
    onSuccess: () => {
      ubahAngka("");
      ubahAlasan("");
      ubahJenisKeluar("");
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
        {keluar && (
          <label>Untuk apa?
            <select className={inputClass} value={jenisKeluar} data-testid="kas-jenis-keluar"
              onChange={(e) => ubahJenisKeluar(e.target.value as JenisKasKeluar | "")}>
              <option value="">— Pilih —</option>
              <option value="biaya">Biaya operasional (beli es, gas, dll.)</option>
              <option value="setoran">Setoran / diambil owner (bukan biaya)</option>
            </select>
          </label>
        )}
        {keluar && jenisKeluar === "biaya" && (
          <label>Kategori biaya
            <select className={inputClass} value={kategori} data-testid="kas-kategori-biaya"
              onChange={(e) => ubahKategori(e.target.value as KategoriBiaya)}>
              {KATEGORI_BIAYA.map((k) => <option key={k} value={k}>{LABEL_KATEGORI_BIAYA[k]}</option>)}
            </select>
          </label>
        )}
        <label>Nominal (Rp)
          <input className={inputClass} inputMode="numeric" value={angka}
            onChange={(e) => ubahAngka(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label>Alasan
          <input className={inputClass} value={alasan} maxLength={300} onChange={(e) => ubahAlasan(e.target.value)} />
        </label>
        <button className={btnSecondary} type="button" disabled={!Number(angka) || !alasan.trim() || (keluar && !jenisKeluar)} onClick={() => simpan.mutate()}>
          {simpan.isPending ? "Mencatat…" : `Catat kas ${jenis}`}
        </button>
        <ErrorText error={simpan.error} />
      </fieldset>
      <RiwayatMutasi shiftId={shiftId} />
    </details>
  );
}
