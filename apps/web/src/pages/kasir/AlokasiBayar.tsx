import type { BagianBayar, MetodeTunggal, SaleRow } from "@kakarut/shared";
import { formatUangRapat, labelMetodeQris, simbolUang } from "../../lib/format";
import { inputClass } from "../../components/ui";

const metode = ["tunai", "qris", "transfer", "piutang", "dp"] as const;
export type IsianAlokasi = Partial<Record<MetodeTunggal, string>>;

const LABEL: Record<MetodeTunggal, string> = {
  tunai: "Tunai",
  qris: "QRIS",
  transfer: "Transfer",
  piutang: "Piutang (bayar nanti)",
  dp: "DP reservasi",
};

export function rincian(nilai: IsianAlokasi): BagianBayar[] {
  return metode
    .map((m) => ({ metode: m, nominal: Number(nilai[m] || 0) }))
    .filter((bagian) => bagian.nominal > 0);
}

export function sisaAlokasi(total: number, nilai: IsianAlokasi) {
  const terisi = rincian(nilai).reduce((sum, bagian) => sum + Math.round(bagian.nominal * 100), 0);
  return (Math.round(total * 100) - terisi) / 100;
}

/**
 * Sisa utang SEBUAH NOTA yang belum terpotong refund. Server memotong piutang
 * LEBIH DULU pada tiap refund (`refund.ts`), jadi utang yang sudah terpotong
 * selalu `min(refundTotal, bagian piutang)` — cukup dari medan struk.
 */
export function sisaUtangNota(sale: Pick<SaleRow, "metodeBayar" | "total" | "refundTotal" | "pembayaran">): number {
  const awal =
    sale.metodeBayar === "piutang"
      ? sale.total + sale.refundTotal
      : sale.metodeBayar === "campuran"
        ? (sale.pembayaran?.find((b) => b.metode === "piutang")?.nominal ?? 0)
        : 0;
  return Math.max(0, Math.round((awal - sale.refundTotal) * 100) / 100);
}

/** Bagian DP reservasi sebuah nota campuran (0 bila tak ada). */
export function bagianDpNota(sale: Pick<SaleRow, "metodeBayar" | "pembayaran">): number {
  return sale.metodeBayar === "campuran" ? (sale.pembayaran?.find((b) => b.metode === "dp")?.nominal ?? 0) : 0;
}

/**
 * `dp`: tanpa → baris DP tak tampil; angka → baris DP boleh diisi (refund nota
 * ber-DP: bagian ini kembali ke saldo DP reservasinya, bukan uang).
 *
 * `piutang`: tanpa → baris piutang tak tampil; `"isian"` → boleh diisi (nota
 * baru untuk member); angka → bagian piutang TETAP (refund/batal nota
 * berpiutang — server menuntut angka persis itu).
 */
export function AlokasiBayar({ total, nilai, ubah, piutang, dp, dpTetap }: {
  total: number;
  nilai: IsianAlokasi;
  ubah: (nilai: IsianAlokasi) => void;
  piutang?: "isian" | number;
  dp?: number;
  /** Kasir memakai DP reservasi: bagian DP TETAP (= saldo DP), tak bisa diketik. */
  dpTetap?: number;
}) {
  const sisa = sisaAlokasi(total, nilai);
  const tampil = metode.filter((m) =>
    m === "dp" ? (dp ?? 0) > 0 || (dpTetap ?? 0) > 0
    : m !== "piutang" || (typeof piutang === "number" ? piutang > 0 : piutang === "isian"));
  return (
    <fieldset className="my-2 space-y-2">
      <legend className="text-sm font-semibold">Nominal per metode</legend>
      {tampil.map((m) => {
        const tetap = (m === "piutang" && typeof piutang === "number") || (m === "dp" && dpTetap !== undefined);
        return (
          <label key={m} className="flex items-center justify-between gap-2">
            {m === "qris" ? labelMetodeQris() : LABEL[m]}
            <input
              className={inputClass}
              type="text"
              inputMode="decimal"
              placeholder={`${simbolUang()} 0`}
              readOnly={tetap}
              value={tetap ? String(m === "dp" ? dpTetap : piutang) : (nilai[m] ?? "")}
              onChange={(e) => {
                if (tetap) return;
                const angka = e.target.value.replace(",", ".");
                if (/^\d*(?:\.\d{0,2})?$/.test(angka)) ubah({ ...nilai, [m]: angka });
              }}
            />
          </label>
        );
      })}
      {typeof piutang === "number" && piutang > 0 && (
        <div className="text-[11px] text-stone-600">Utang nota ini dikurangi lebih dulu.</div>
      )}
      {(dp ?? 0) > 0 && (
        <div className="text-[11px] text-stone-600">Bagian DP kembali ke saldo DP reservasinya (paling banyak sebesar DP yang dipakai nota ini).</div>
      )}
      <div aria-live="polite">
        {sisa < 0 ? "Kelebihan" : "Sisa"} {formatUangRapat(Math.abs(sisa))}
      </div>
    </fieldset>
  );
}
