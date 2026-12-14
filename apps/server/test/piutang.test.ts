import { describe, expect, it } from "vitest";
import { bagianPiutang, sisaBatas } from "../src/modules/piutang/service";

describe("piutang member — aturan murni", () => {
  it("bagianPiutang: nota piutang penuh = total", () => {
    expect(bagianPiutang("piutang", 25000, [])).toBe(25000);
  });
  it("bagianPiutang: DP campuran = bagian piutangnya saja", () => {
    expect(
      bagianPiutang("campuran", 20000, [
        { metode: "tunai", nominal: 5000 },
        { metode: "piutang", nominal: 15000 },
      ]),
    ).toBe(15000);
  });
  it("bagianPiutang: tunai/QRIS/campuran tanpa piutang = 0", () => {
    expect(bagianPiutang("tunai", 20000, [])).toBe(0);
    expect(bagianPiutang("qris", 20000, [])).toBe(0);
    expect(bagianPiutang("campuran", 20000, [{ metode: "tunai", nominal: 20000 }])).toBe(0);
  });
  it("sisaBatas: tak pernah negatif, pecahan sen dibulatkan", () => {
    expect(sisaBatas(50000, 20000)).toBe(30000);
    expect(sisaBatas(50000, 60000)).toBe(0);
    expect(sisaBatas(100.1, 0.2)).toBe(99.9);
  });
});
