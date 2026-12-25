import { expect, it } from "vitest";
import type { LaporanTutupToko } from "@kakarut/shared";
import { csvTutupToko } from "../../web/src/lib/csv-laporan";

/**
 * CSV Tutup Toko membawa DP dan pelunasan yang tak lewat laci, sama seperti
 * layarnya. Tanpa kolom ini pembukuan yang bersumber dari berkasnya mencatat
 * QRIS lebih kecil daripada yang masuk rekening (UAT 2026-12-24, Rp38.700).
 */
it("baris metode memuat DP, pelunasan, dan totalnya di kolom yang benar", () => {
  const lap: LaporanTutupToko = {
    tanggal: "2026-12-24", diperbarui_pada: "2026-12-24T10:00:00.000Z", jumlah_nota: 1,
    penjualan: 50_000, diskon: 0, refund: 8_000, void: 0, penerimaan_bersih: 42_000, kas_masuk: 0, kas_keluar: 0,
    per_metode: [{ metode: "qris", diterima: 50_000, dikembalikan: 8_000, bersih: 42_000,
      dp_reservasi: 30_000, pelunasan_piutang: 8_700, total: 80_700 }],
    shift: [], sumber: [], sumber_terpotong: false,
  };
  const baris = csvTutupToko(lap, "Pusat").split("\n").map((b) => b.split(","));
  const i = baris.findIndex((b) => b[0] === "Metode");
  expect(Object.fromEntries(baris[i]!.map((k, j) => [k, baris[i + 1]![j]]))).toEqual({
    Metode: "qris", Diterima: "50000", Dikembalikan: "8000", Bersih: "42000",
    "DP reservasi di luar laci": "30000", "Pelunasan piutang di luar laci": "8700", Total: "80700",
  });
  expect(baris[i + 1]).toHaveLength(baris[i]!.length);
});
