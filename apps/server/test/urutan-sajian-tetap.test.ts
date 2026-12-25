import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

/**
 * URUTAN SAJIAN DI KARTU DAPUR (UAT 2026-12-24, lanjutan temuan 6).
 *
 * Perilakunya diuji §377 `verify-api.sh`, kecuali satu yang tak bisa dibuatnya:
 * bill yang sudah terbuka SEBELUM kolom `urutan` ada. Semua barisnya bernilai 0
 * dan masuk di jam yang sama, jadi tinggal `id` yang membedakannya. Tanpa `id`,
 * sajian yang baru ditandai pindah lagi ke bawah dan ketukan kedua menutup
 * sajian yang naik ke tempatnya.
 */
it("papan, bill kasir, struk, dan slip mengurutkan sajiannya sampai ke id", () => {
  const sumber = ["open-bill", "penjualan", "pesanan"]
    .map((m) => readFileSync(fileURLToPath(new URL(`../src/modules/${m}/routes.ts`, import.meta.url)), "utf8"))
    .join("\n");
  const urut = [...sumber.matchAll(/\.orderBy\((\w+)\.pesananMasukAt([^)]*)\)/g)];
  expect(urut.map(([, tabel]) => tabel).sort()).toEqual([
    "openBillItems", "openBillItems", "saleItems", "saleItems", "saleItems",
  ]);
  for (const [, tabel, sisanya] of urut) expect(sisanya).toBe(`, ${tabel}.urutan, ${tabel}.id`);
});
