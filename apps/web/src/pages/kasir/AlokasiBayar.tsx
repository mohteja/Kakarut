import type { BagianBayar, MetodeTunggal } from "@kakarut/shared";
import { formatUangRapat, labelMetodeQris, simbolUang } from "../../lib/format";
import { inputClass } from "../../components/ui";

const metode = ["tunai", "qris", "transfer"] as const;
export type IsianAlokasi = Partial<Record<MetodeTunggal, string>>;

export function rincian(nilai: IsianAlokasi): BagianBayar[] {
  return metode
    .map((m) => ({ metode: m, nominal: Number(nilai[m] || 0) }))
    .filter((bagian) => bagian.nominal > 0);
}

export function sisaAlokasi(total: number, nilai: IsianAlokasi) {
  const terisi = rincian(nilai).reduce((sum, bagian) => sum + Math.round(bagian.nominal * 100), 0);
  return (Math.round(total * 100) - terisi) / 100;
}

export function AlokasiBayar({ total, nilai, ubah }: {
  total: number;
  nilai: IsianAlokasi;
  ubah: (nilai: IsianAlokasi) => void;
}) {
  const sisa = sisaAlokasi(total, nilai);
  return (
    <fieldset className="my-2 space-y-2">
      <legend className="text-sm font-semibold">Nominal per metode</legend>
      {metode.map((m) => (
        <label key={m} className="flex items-center justify-between gap-2">
          {m === "qris" ? labelMetodeQris() : m === "tunai" ? "Tunai" : "Transfer"}
          <input
            className={inputClass}
            type="text"
            inputMode="decimal"
            placeholder={`${simbolUang()} 0`}
            value={nilai[m] ?? ""}
            onChange={(e) => {
              const angka = e.target.value.replace(",", ".");
              if (/^\d*(?:\.\d{0,2})?$/.test(angka)) ubah({ ...nilai, [m]: angka });
            }}
          />
        </label>
      ))}
      <div aria-live="polite">
        {sisa < 0 ? "Kelebihan" : "Sisa"} {formatUangRapat(Math.abs(sisa))}
      </div>
    </fieldset>
  );
}
