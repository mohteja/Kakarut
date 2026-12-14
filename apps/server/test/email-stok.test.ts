import { describe, expect, it } from "vitest";
import { sudahWaktunya, suratStok } from "../src/lib/email-stok";

const cabang = [
  {
    branch_id: "b1",
    nama: "Pusat <A>",
    habis: 1,
    menipis: 2,
    terpotong: true,
    bahan: [
      { nama: "Gula & Garam", saldo: 0, satuan: "gr", stok_minimum: 500, status: "habis" as const },
      { nama: "Kopi", saldo: 120.5, satuan: "gr", stok_minimum: 0, status: "menipis" as const },
    ],
  },
];

describe("email stok harian", () => {
  it("isi: ringkasan di subjek, habis lebih dulu, minimum disebut bila diatur", () => {
    const s = suratStok({ usaha: "Basooopa", tanggal: "2026-12-11", cabang, tautan: "https://x.id/stok" });
    expect(s.subject).toBe("Stok Basooopa: 1 habis, 2 menipis");
    expect(s.text).toContain("HABIS — Gula & Garam: sisa 0 gr (minimum 500)");
    expect(s.text).toContain("menipis — Kopi: sisa 120,5 gr");
    expect(s.text).not.toContain("Kopi: sisa 120,5 gr (minimum");
    expect(s.text).toContain("… dan 1 bahan lainnya");
    expect(s.text).toContain("https://x.id/stok");
  });

  it("HTML melolos nama dari pengguna", () => {
    const s = suratStok({ usaha: "<b>X</b>", tanggal: "2026-12-11", cabang, tautan: null });
    expect(s.html).toContain("&lt;b&gt;X&lt;/b&gt;");
    expect(s.html).toContain("Pusat &lt;A&gt;");
    expect(s.html).toContain("Gula &amp; Garam");
    expect(s.html).not.toContain("<b>X</b>");
  });

  it("jam kirim mengikuti zona usaha: 07.00 WIB = 00.00 UTC", () => {
    expect(sudahWaktunya("Asia/Jakarta", new Date("2026-12-10T23:59:00Z"))).toBe(false);
    expect(sudahWaktunya("Asia/Jakarta", new Date("2026-12-11T00:00:00Z"))).toBe(true);
    expect(sudahWaktunya("Asia/Makassar", new Date("2026-12-10T23:30:00Z"))).toBe(true);
  });
});
