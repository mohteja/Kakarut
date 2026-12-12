import { EscPosBuilder, buildOrderSlipBytes, type PelukisTeks } from "@kakarut/shared";
import { describe, expect, it } from "vitest";

/**
 * Slip pesanan (tiket dapur web): add-on dan catatan MENJOROK di bawah menunya.
 *
 * Sebelumnya `b.text("   + Extra mie")` — `wrapText` membuang spasi depan,
 * jadi add-on & catatan tercetak rata kiri, sejajar nama menu, dan terbaca
 * di dapur sebagai pesanan sendiri. Ponsel mencerminkannya di
 * `tiket_ukuran_test.dart` ("tag, add-on, catatan MENJOROK").
 */
const latin = (b: Uint8Array) => Buffer.from(b).toString("latin1");

function slip(kolom: number, pelukis: PelukisTeks | null = null) {
  return latin(
    buildOrderSlipBytes(
      {
        companyNama: "Kedai",
        branchNama: "Pusat",
        waktu: "01/12 10.00",
        isDineIn: true,
        items: [
          {
            nama: "Mie Ayam",
            qty: 2,
            tag: "TA",
            addons: [{ nama: "Extra mie", jumlah: 2 }],
            catatan: "pedas sekali, telurnya setengah matang ya",
          },
        ],
      },
      { charsPerLine: kolom, feedLines: 0, cut: false, drawerKick: false, pelukis },
    ),
  );
}

describe("slip pesanan: add-on & catatan menjorok", () => {
  it("INTI 32 kolom: awalan di baris pertama, lanjutan catatan ikut menjorok", () => {
    const t = slip(32);
    expect(t).toContain("\x1bE\x00   + Extra mie x2\n   * pedas sekali, telurnya\n     setengah matang ya\n");
    // nama menu sendiri tetap rata kiri
    expect(t).toContain("2x Mie Ayam (TA)");
  });

  it("48 kolom: catatan muat satu baris, tetap menjorok", () => {
    expect(slip(48)).toContain("\n   * pedas sekali, telurnya setengah matang ya\n");
  });

  it("tak ada baris lanjutan yang melebihi lebar kertas", () => {
    for (const kolom of [32, 42, 48]) {
      const b = new EscPosBuilder(kolom).menjorok("   * ", "kata ".repeat(40) + "x".repeat(60)).build();
      for (const baris of latin(b).split("\n").filter(Boolean)) {
        expect(baris.length).toBeLessThanOrEqual(kolom);
        expect(baris.startsWith("   * ") || baris.startsWith("     ")).toBe(true);
      }
    }
  });

  it("PASANGAN: `text` membuang spasi depan — itulah sebabnya `menjorok` ada", () => {
    expect(latin(new EscPosBuilder(32).text("   + Extra mie").build())).toBe("+ Extra mie\n");
  });

  it("catatan berhuruf Arab tetap diserahkan ke pelukis, utuh dengan awalannya", () => {
    const diminta: string[] = [];
    const pelukis: PelukisTeks = (p) => {
      diminta.push(p.kiri);
      return { lebar: p.lebarTitik, tinggi: 1, data: new Uint8Array(p.lebarTitik / 8) };
    };
    new EscPosBuilder(32, pelukis).menjorok("   * ", "بدون سكر");
    expect(diminta).toEqual(["   * بدون سكر"]);
  });
});
