import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { KasShiftRow } from "@kakarut/shared";
import { ErrorText, btnPrimary, inputClass } from "./ui";
import { api, bacaTerpotong } from "../lib/api";
import { formatAngka, formatRupiah, formatTanggalJam } from "../lib/format";
import { uuidV4 } from "../lib/idempoten";

/**
 * KAS MASUK / KAS KELUAR LACI (permintaan pemilik 2026-12-10) — uang yang
 * diambil dari laci (beli es batu, setor ke owner) atau ditambahkan (tambah
 * uang kembalian). Dicatat pada shift yang sedang buka; "kas seharusnya" di
 * Tutup Kasir ikut bergeser, jadi tutup kasir tak lagi minus karenanya.
 *
 * `bolehCatat` = shift terbuka DAN hitungan laci belum dikunci (server menolak
 * sesudahnya — mencatat kas setelah melihat selisih adalah menambal selisih).
 */
export function KasShiftPanel({
  shiftId,
  bolehCatat,
  branchQuery = "",
}: {
  shiftId: string;
  bolehCatat: boolean;
  branchQuery?: string;
}) {
  const qc = useQueryClient();
  const [jenis, setJenis] = useState<"keluar" | "masuk">("keluar");
  const [nominal, setNominal] = useState("");
  const [keterangan, setKeterangan] = useState("");
  const [terpotong, setTerpotong] = useState<number | null>(null);
  const ref = useRef<string | null>(null);
  const { data: rows, error } = useQuery({
    queryKey: ["kas-shift", shiftId],
    queryFn: () =>
      api<KasShiftRow[]>(`/shift/${shiftId}/kas`, {
        bacaHeader: bacaTerpotong(setTerpotong),
      }),
  });
  const catat = useMutation({
    mutationFn: () => {
      ref.current ??= uuidV4();
      return api(`/shift/kas${branchQuery}`, {
        method: "POST",
        body: {
          client_ref: ref.current,
          jenis,
          nominal: Number(nominal),
          keterangan: keterangan.trim(),
        },
      });
    },
    onSuccess: () => {
      ref.current = null;
      setNominal("");
      setKeterangan("");
      qc.invalidateQueries({ queryKey: ["kas-shift", shiftId] });
      qc.invalidateQueries({ queryKey: ["shift-aktif"] });
      qc.invalidateQueries({ queryKey: ["shift-riwayat"] });
    },
  });

  return (
    <div className="space-y-3" data-testid="kas-shift">
      {bolehCatat && (
        <div className="space-y-2 rounded-lg border border-stone-200 p-3">
          <div className="flex gap-2">
            {(
              [
                ["keluar", "➖ Kas keluar"],
                ["masuk", "➕ Kas masuk"],
              ] as const
            ).map(([j, label]) => (
              <button
                key={j}
                type="button"
                data-testid={`kas-jenis-${j}`}
                onClick={() => {
                  ref.current = null;
                  setJenis(j);
                }}
                className={`flex-1 rounded-lg border px-3 py-2 text-sm font-semibold ${
                  jenis === j
                    ? j === "keluar"
                      ? "border-red-600 bg-red-600 text-white"
                      : "border-green-600 bg-green-600 text-white"
                    : "border-stone-300 bg-white text-stone-700"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="text"
            inputMode="numeric"
            value={nominal ? formatAngka(Number(nominal), 0) : ""}
            onChange={(e) => {
              ref.current = null;
              setNominal(e.target.value.replace(/\D/g, ""));
            }}
            placeholder="Nominal (Rp)"
            aria-label="Nominal kas"
            className={inputClass}
          />
          <input
            value={keterangan}
            onChange={(e) => {
              ref.current = null;
              setKeterangan(e.target.value);
            }}
            maxLength={200}
            placeholder={
              jenis === "keluar"
                ? "Untuk apa? mis. beli es batu, setor ke owner"
                : "Dari mana? mis. tambah uang kembalian"
            }
            aria-label="Keterangan kas"
            className={inputClass}
          />
          <ErrorText error={catat.error} />
          <button
            type="button"
            data-testid="catat-kas"
            disabled={
              !(Number(nominal) > 0) ||
              keterangan.trim().length < 3 ||
              catat.isPending
            }
            onClick={() => catat.mutate()}
            className={`${btnPrimary} w-full`}
          >
            {catat.isPending ? "Menyimpan…" : `Catat kas ${jenis}`}
          </button>
        </div>
      )}
      {error ? (
        <ErrorText error={error} />
      ) : (rows ?? []).length === 0 ? (
        <div className="text-sm text-stone-400">
          Belum ada kas masuk/keluar di shift ini.
        </div>
      ) : (
        <ul className="divide-y divide-stone-100 rounded-lg border border-stone-200">
          {(rows ?? []).map((r) => (
            <li
              key={r.id}
              className="flex items-start justify-between gap-2 px-3 py-2 text-sm"
              data-testid="baris-kas"
            >
              <div className="min-w-0">
                <div className="font-medium text-stone-800">{r.keterangan}</div>
                <div className="text-xs text-stone-500">
                  {formatTanggalJam(r.waktu)}
                  {r.oleh ? ` · ${r.oleh}` : ""}
                </div>
              </div>
              <div
                className={`shrink-0 font-semibold ${r.jenis === "keluar" ? "text-red-600" : "text-green-700"}`}
              >
                {r.jenis === "keluar" ? "−" : "+"}
                {formatRupiah(r.nominal)}
              </div>
            </li>
          ))}
        </ul>
      )}
      {terpotong !== null && (
        <div className="text-xs text-amber-700">
          Hanya {terpotong} catatan terbaru yang ditampilkan.
        </div>
      )}
    </div>
  );
}
