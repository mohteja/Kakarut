import { describe, expect, it } from "vitest";
import { buildReceiptBytes, labelCabangKertas } from "@kakarut/shared";

/**
 * "Cabang Cabang Demo" (laporan uji 31 Okt 2026): kepala struk, bon, dan slip
 * menempelkan "Cabang " pada nama yang sudah diawali "Cabang".
 */
describe("labelCabangKertas", () => {
  it("tak menggandakan awalan, tetap menambahkannya bila belum ada", () => {
    expect(labelCabangKertas("Cabang Demo")).toBe("Cabang Demo");
    expect(labelCabangKertas("cabang 2")).toBe("cabang 2");
    expect(labelCabangKertas("  Pusat ")).toBe("Cabang Pusat");
    // "Cabangan" bukan awalan "Cabang " — kata utuh saja yang dihitung.
    expect(labelCabangKertas("Cabangan Raya")).toBe("Cabang Cabangan Raya");
  });

  it("tak ada lagi rumusan `Cabang ${…}` mentah di pembangun kertas", async () => {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    for (const f of ["receipt.ts", "bon-tagihan.ts", "order-slip.ts"]) {
      const src = readFileSync(fileURLToPath(new URL(`../../../packages/shared/src/${f}`, import.meta.url)), "utf8");
      expect(src, f).not.toContain("b.text(`Cabang ${");
      // Struk & bon (kertas pembeli) lewat `labelCabangNegara`, yang untuk
      // Indonesia memulangkan `labelCabangKertas` apa adanya.
      expect(src, f).toContain(
        f === "order-slip.ts"
          ? "b.text(labelCabangKertas(data.branchNama));"
          : "b.text(labelCabangNegara(data.branchNama, t));",
      );
    }
    expect(typeof buildReceiptBytes).toBe("function");
  });
});

import { kodeBahanDariNama } from "../src/modules/bahan/kode";

describe("kodeBahanDariNama — paling sedikit tiga huruf", () => {
  it("dua kata tak lagi dua huruf (UJI-Tepung ≠ UJI-Roti)", () => {
    expect(kodeBahanDariNama("UJI-Tepung")).toBe("UJT");
    expect(kodeBahanDariNama("UJI-Roti")).toBe("UJR");
    expect(kodeBahanDariNama("Tepung")).toBe("TEP");
    expect(kodeBahanDariNama("Mie Kuah Rebus Pedas Sekali")).toBe("MKRP");
    expect(kodeBahanDariNama("Bawang (BWG)")).toBe("BWG");
    expect(kodeBahanDariNama("A")).toBe("AXX");
  });
});
