/**
 * NEGARA → UANG. Dua janji yang dijaga di sini:
 *
 *   1. Rupiah TIDAK bergeser. Setiap rumus uang yang kini menerima `pecahan`
 *      harus memulangkan angka yang sama persis dengan sebelum negara kedua
 *      ada, bila `pecahan` tak dikirim atau 0.
 *   2. Riyal dibulatkan ke halalah dengan benar — termasuk titik tengah yang
 *      floating point menggelincirkannya (15% × 12,50 = 1,875 → 1,88).
 */
import { describe, expect, it } from "vitest";
import {
  ATURAN_AWAL,
  batasDiskonRupiah,
  bulatUang,
  diskonPerluPin,
  hitungAturanKasir,
  hitungPb1,
  hitungUangSetelahRefund,
  negaraDikenal,
  persenUang,
  profilNegara,
  tarifPb1Struk,
} from "@kakarut/shared";

describe("profil negara", () => {
  it("Indonesia: rupiah tanpa pecahan, PB1", () => {
    expect(profilNegara("ID")).toMatchObject({ mataUang: "IDR", pecahan: 0, pajak: "pb1", zonaBawaan: "Asia/Jakarta" });
  });
  it("Saudi: riyal dua pecahan, VAT 15%, zona Riyadh", () => {
    expect(profilNegara("SA")).toMatchObject({
      mataUang: "SAR", pecahan: 2, pajak: "vat", tarifPajakBawaan: 15, zonaBawaan: "Asia/Riyadh",
    });
  });
  it("nilai tak dikenal, kosong, atau null jatuh ke Indonesia", () => {
    for (const n of [undefined, null, "", "sa", "US", "XX"]) expect(profilNegara(n).negara).toBe("ID");
    expect(negaraDikenal("SA")).toBe(true);
    expect(negaraDikenal("sa")).toBe(false);
    expect(negaraDikenal(1)).toBe(false);
  });
});

describe("rupiah tidak bergeser", () => {
  // Rumus LAMA, disalin apa adanya dari sebelum `pecahan` ada.
  const pb1Lama = (subtotal: number, rate: number) => Math.round(subtotal * (rate / 100));
  const diskonLama = (subtotal: number, persen: number) => Math.min(subtotal, Math.round((subtotal * persen) / 100));

  it("hitungPb1 tanpa pecahan = rumus lama, di seluruh kisi", () => {
    for (const sub of [0, 1, 5, 15, 995, 1005, 12345, 33333, 99999, 1234567, 87654321]) {
      for (const rate of [0, 5, 7.5, 10, 11, 12.5, 15, 100]) {
        expect(hitungPb1(sub, rate)).toBe(pb1Lama(sub, rate));
        expect(hitungPb1(sub, rate, 0)).toBe(pb1Lama(sub, rate));
      }
    }
  });
  it("batasDiskonRupiah tanpa pecahan = rumus lama", () => {
    for (const sub of [0, 1, 15, 995, 12345, 99999, 1234567]) {
      for (const p of [0, 2.5, 7.5, 10, 33.33, 50, 100]) {
        expect(batasDiskonRupiah(sub, p)).toBe(diskonLama(sub, p));
      }
    }
  });
  it("bulatUang(…, 0) adalah Math.round", () => {
    for (const n of [0, 0.4, 0.5, 1.5, 2.5, -0.5, 1234.49, 1234.5]) expect(bulatUang(n)).toBe(Math.round(n));
  });
  it("hitungAturanKasir: hasil sama dengan dan tanpa pecahan 0", () => {
    const masuk = {
      aturan: { ...ATURAN_AWAL, service_persen: 5, service_kena_pb1: true, komisi: { gofood: 20 } },
      kanal: "gofood" as const,
      items: [
        { menu: "a", qty: 3, harga: 12500, dineIn: true },
        { menu: "b", qty: 1, harga: 7333, dineIn: false },
      ],
      branch: "c", jam: "12:00", voucher: "", diskonManual: 1500, poin: 0, pb1Persen: 10, member: false, tanggal: "2026-12-01",
    };
    expect(hitungAturanKasir({ ...masuk, pecahan: 0 })).toEqual(hitungAturanKasir(masuk));
  });
  it("refund: hasil sama dengan dan tanpa pecahan 0", () => {
    const baris = [
      { hargaSatuan: 12500, qty: 3, qtyRefund: 1 },
      { hargaSatuan: 7333, qty: 2, qtyRefund: 0 },
    ];
    const asal = { subtotal: 52166, diskon: 5217, pb1: 4695 };
    expect(hitungUangSetelahRefund(baris, asal, 0)).toEqual(hitungUangSetelahRefund(baris, asal));
  });
});

describe("riyal dibulatkan ke halalah", () => {
  it("15% dari 1,50 adalah 0,23 — bukan 0,22 dari 1.5 * 0.15", () => {
    // Jebakannya nyata: 392 dari 30.000 dasar pertama membulat salah bila
    // dihitung `dasar * (15 / 100)` lalu dibulatkan.
    expect(Math.round(1.5 * (15 / 100) * 100) / 100).toBe(0.22);
    expect(hitungPb1(1.5, 15, 2)).toBe(0.23);
    expect(persenUang(1.5, 15, 2)).toBe(0.23);
    expect(hitungPb1(12.5, 15, 2)).toBe(1.88);
  });
  it("VAT = bulat(dasar × 15%) untuk SETIAP dasar 0,01 … 300,00", () => {
    // Dihitung ulang dengan bilangan bulat murni — cara otoritas pajak memeriksanya.
    for (let h = 1; h <= 30000; h += 1) {
      const harap = Math.floor((h * 15 + 50) / 100) / 100;
      expect(hitungPb1(h / 100, 15, 2)).toBe(harap);
    }
  });
  it("tarif berpecahan (7,5%) tetap tepat", () => {
    expect(hitungPb1(10.2, 7.5, 2)).toBe(0.77); // 0,765 → 0,77
    expect(hitungPb1(0.01, 15, 2)).toBe(0);
    expect(hitungPb1(0.04, 15, 2)).toBe(0.01); // 0,006 → 0,01
  });
  it("diskon persen dibulatkan ke halalah dan tak melebihi subtotal", () => {
    expect(batasDiskonRupiah(12.5, 15, 2)).toBe(1.88);
    expect(batasDiskonRupiah(19.99, 100, 2)).toBe(19.99);
    expect(batasDiskonRupiah(19.99, 10, 2)).toBe(2);
  });
  it("diskonPerluPin membandingkan dengan batas berpecahan", () => {
    // batas 10% dari 19,99 = 2,00; rupiah akan membulatkannya ke 2 juga, tapi
    // 12,50 × 15% = 1,88 di riyal dan 2 di rupiah — keputusannya berbeda.
    expect(diskonPerluPin(1.9, 12.5, 15, null, 2)).toBe(true);
    expect(diskonPerluPin(1.88, 12.5, 15, null, 2)).toBe(false);
    expect(diskonPerluPin(1.9, 12.5, 15, null)).toBe(false);
  });
  it("hitungAturanKasir: service & VAT berpecahan, total = dasar + service + VAT", () => {
    const h = hitungAturanKasir({
      aturan: { ...ATURAN_AWAL, service_persen: 10, service_kena_pb1: true },
      kanal: "toko",
      items: [
        { menu: "a", qty: 1, harga: 12.5, dineIn: true },
        { menu: "b", qty: 2, harga: 3.75, dineIn: true },
      ],
      branch: "c", jam: "12:00", voucher: "", diskonManual: 0, poin: 0, pb1Persen: 15, member: false, pecahan: 2, tanggal: "2026-12-01",
    });
    expect(h.dasar).toBe(20);
    expect(h.service).toBe(2);
    expect(h.pb1).toBe(3.3); // 15% × 22,00
    expect(h.total).toBe(25.3);
    // rincian per baris menjumlah ke total — tak ada halalah yang hilang
    expect(Math.round(h.baris.reduce((a, b) => a + b.pb1, 0) * 100)).toBe(330);
    expect(Math.round(h.baris.reduce((a, b) => a + b.service, 0) * 100)).toBe(200);
  });
  it("refund sebagian menjaga halalah", () => {
    const asal = { subtotal: 25, diskon: 2.5, pb1: 3.38 }; // 15% × 22,50 = 3,375 → 3,38
    const r = hitungUangSetelahRefund(
      [
        { hargaSatuan: 12.5, qty: 1, qtyRefund: 1 },
        { hargaSatuan: 6.25, qty: 2, qtyRefund: 0 },
      ],
      asal,
      2,
    );
    expect(r.subtotal).toBe(12.5);
    expect(r.diskon).toBe(1.25);
    expect(r.pb1).toBe(1.69);
    expect(r.total).toBe(12.94);
  });
  it("tarifPb1Struk membaca balik 15% dari nominal berpecahan", () => {
    expect(tarifPb1Struk(12.5, 0, 1.88, 2)).toBe(15);
    expect(tarifPb1Struk(100, 10, 13.5, 2)).toBe(15);
  });
});

describe("profil fiskal untuk TeraKuntansi ikut negara", () => {
  it("Indonesia: IDR + PB1; pajak mati → none", async () => {
    const { profilFiskal } = await import("../src/modules/tera/antrean");
    expect(profilFiskal({ timezone: "Asia/Jakarta", pb1Enabled: true, negara: "ID" })).toEqual({
      zona: "Asia/Jakarta", mataUang: "IDR", pajak: "pb1",
    });
    expect(profilFiskal({ timezone: "Asia/Jakarta", pb1Enabled: false }).pajak).toBe("none");
    // pemanggil lama yang belum mengirim negara tetap mendapat Indonesia
    expect(profilFiskal({ timezone: "Asia/Makassar", pb1Enabled: true }).mataUang).toBe("IDR");
  });
  it("Saudi: SAR + VAT", async () => {
    const { profilFiskal } = await import("../src/modules/tera/antrean");
    expect(profilFiskal({ timezone: "Asia/Riyadh", pb1Enabled: true, negara: "SA" })).toEqual({
      zona: "Asia/Riyadh", mataUang: "SAR", pajak: "vat",
    });
  });
});

describe("kertas & isian ikut negara", () => {
  it("formatRupiahAscii: rupiah tak berubah, riyal dua desimal ASCII", async () => {
    const { formatRupiahAscii } = await import("@kakarut/shared");
    expect(formatRupiahAscii(34000)).toBe("Rp34.000");
    expect(formatRupiahAscii(-1234567)).toBe("-Rp1.234.567");
    expect(formatRupiahAscii(34000, "ID")).toBe("Rp34.000");
    expect(formatRupiahAscii(1234.5, "SA")).toBe("SAR 1,234.50");
    expect(formatRupiahAscii(-0.05, "SA")).toBe("-SAR 0.05");
    // tak boleh ada karakter non-ASCII (printer thermal)
    expect(/^[\x20-\x7e]+$/.test(formatRupiahAscii(9876543.21, "SA"))).toBe(true);
  });
  it("struk thermal Saudi menulis VAT dan SAR; Indonesia tetap PB1 dan Rp", async () => {
    const { buildReceiptBytes } = await import("@kakarut/shared");
    const dasar = {
      companyNama: "Uji", showAlamat: false, branchNama: "Pusat", nomor: "A-0001", waktu: "12/12 10.00",
      isDineIn: true, items: [{ nama: "Kopi", qty: 1, hargaSatuan: 12.5, lineTotal: 12.5 }],
      subtotal: 12.5, pb1Amount: 1.88, pb1Rate: 15, total: 14.38, metodeBayar: "qris" as const,
    };
    const opsi = { charsPerLine: 32, cut: false, drawerKick: false, feedLines: 0 };
    const teks = (b: Uint8Array) => Buffer.from(b).toString("latin1");
    const sa = teks(buildReceiptBytes({ ...dasar, negara: "SA" }, opsi));
    expect(sa).toContain("VAT 15%");
    expect(sa).toContain("SAR 14.38");
    // Kertas Saudi berbahasa Inggris (+ Arab bila perangkatnya bisa melukis).
    expect(sa).toContain("Payment: Card");
    expect(sa).not.toContain("Metode");
    expect(sa).not.toContain("PB1");
    expect(sa).not.toContain("Rp");
    const id = teks(buildReceiptBytes({ ...dasar, subtotal: 12500, pb1Amount: 1250, pb1Rate: 10, total: 13750,
      items: [{ nama: "Kopi", qty: 1, hargaSatuan: 12500, lineTotal: 12500 }] }, opsi));
    expect(id).toContain("PB1 10%");
    expect(id).toContain("Rp13.750");
    expect(id).toContain("Metode: QRIS");
  });
  it("angkaDari: kaidah id-ID bawaan tak berubah; en-US membaca titik sebagai desimal", async () => {
    const { angkaDari, aturKaidahAngka, kaidahAngka, teksAngka } = await import("@kakarut/shared");
    expect(kaidahAngka()).toBe("id-ID");
    expect(angkaDari("1.500")).toBe(1500);
    expect(angkaDari("1,5")).toBe(1.5);
    expect(teksAngka(0.125)).toBe("0,125");
    try {
      aturKaidahAngka("en-US");
      expect(angkaDari("1.500")).toBe(1.5);
      expect(angkaDari("1,500")).toBe(1500);
      expect(angkaDari("1,234.50")).toBe(1234.5);
      expect(angkaDari("SAR 12.50")).toBe(12.5);
      expect(angkaDari("12.5.0")).toBeNaN();
      expect(angkaDari("12abc")).toBeNaN();
      expect(angkaDari("")).toBeNaN();
      expect(teksAngka(0.125)).toBe("0.125");
      // bolak-balik utuh: yang dicetak untuk kotak isian terbaca balik sama
      for (const n of [0.125, 1.375, 12.5, 1500, 0.001]) expect(angkaDari(teksAngka(n))).toBe(n);
    } finally {
      aturKaidahAngka("id-ID");
    }
    expect(angkaDari("1.500")).toBe(1500);
  });
});
