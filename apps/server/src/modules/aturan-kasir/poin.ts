import type { RiwayatPoin } from "@kakarut/shared";

const keterangan = {
  penjualan: "Saldo bersih penjualan",
  refund: "Saldo bersih refund",
  perolehan: "Poin diperoleh",
  penukaran: "Poin ditukar",
  refund_perolehan: "Pembalikan poin perolehan",
  refund_penukaran: "Pengembalian poin yang ditukar",
} as const;
export type JenisMutasiPoin = keyof typeof keterangan;

export function deskripsiMutasiPoin(jenis: JenisMutasiPoin): Pick<RiwayatPoin, "jenis" | "keterangan"> {
  return {
    jenis: jenis.startsWith("refund") ? "refund" : "penjualan",
    keterangan: keterangan[jenis],
  };
}

/** Perolehan dan penukaran masing-masing mempunyai jejak, termasuk saat saldo bersih tetap. */
export function rincianMutasiPoin(kejadian: RiwayatPoin["jenis"], diperoleh: number, ditukar: number) {
  const baris: { jenis: JenisMutasiPoin; perubahan: number }[] = [];
  const refund = kejadian === "refund";
  if (diperoleh)
    baris.push({
      jenis: refund ? "refund_perolehan" : "perolehan",
      perubahan: refund ? -diperoleh : diperoleh,
    });
  if (ditukar)
    baris.push({ jenis: refund ? "refund_penukaran" : "penukaran", perubahan: refund ? ditukar : -ditukar });
  return baris;
}
