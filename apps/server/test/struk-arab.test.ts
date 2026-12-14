import { describe, expect, it } from "vitest";
import {
  EscPosBuilder,
  LABEL_KERTAS,
  beraksaraArab,
  buildBonBytes,
  buildOrderSlipBytes,
  buildReceiptBytes,
  buildTestPrintBytes,
  labelCabangKertas,
  labelCabangNegara,
  lebarTitikKertas,
  pangkasKanan,
  penerjemahKertas,
  rekamLukisan,
  type GambarCetak,
  type PelukisTeks,
  type PermintaanLukis,
  type ReceiptData,
} from "@kakarut/shared";

/**
 * STRUK BERHURUF ARAB (edisi Arab Saudi).
 *
 * Printer thermal murah hanya andal mencetak ASCII; huruf Arab dulu DIBUANG
 * `sanitizeAscii`, jadi nama usaha/menu berhuruf Arab tercetak sebagai baris
 * kosong dan faktur pajak tak memuat bahasa Arab sama sekali. Sekarang baris
 * berhuruf Arab dilukis perangkatnya lalu dikirim sebagai raster `GS v 0`.
 *
 * Yang dijaga di sini: (1) tanpa pelukis — dan untuk Indonesia — tak satu byte
 * pun berubah; (2) perintah rasternya benar; (3) pelukis yang gagal tak pernah
 * menggagalkan struk; (4) kertas Saudi tak lagi berbahasa Indonesia.
 */

const opsi = { charsPerLine: 32, cut: true, drawerKick: false, feedLines: 3 };
const teks = (b: Uint8Array) => Buffer.from(b).toString("latin1");

/** Pelukis palsu: gambar 2 baris, mencatat tiap permintaan. */
function pelukisCatat(tinggi = 2) {
  const diminta: PermintaanLukis[] = [];
  const pelukis: PelukisTeks = (p) => {
    diminta.push(p);
    return { lebar: p.lebarTitik, tinggi, data: new Uint8Array((p.lebarTitik / 8) * tinggi).fill(0xaa) };
  };
  return { diminta, pelukis };
}

const RASTER = "\x1d\x76\x30\x00";
const hitungRaster = (b: Uint8Array) => teks(b).split(RASTER).length - 1;

const dasar: ReceiptData = {
  companyNama: "Al Matam",
  showAlamat: true,
  alamat: "Olaya St",
  telepon: "0500000000",
  branchNama: "Olaya",
  nomor: "TRX-20261212-0012",
  waktu: "12/12, 10.00",
  isDineIn: false,
  mejaLabel: "T3",
  customerNama: "Ahmad",
  items: [{ nama: "Shai", qty: 1, hargaSatuan: 1.5, lineTotal: 1.5 }],
  subtotal: 1.5,
  diskon: 0,
  pb1Amount: 0.23,
  pb1Rate: 15,
  total: 1.73,
  metodeBayar: "tunai",
  uangDiterima: 5,
  catatan: "extra sugar",
  kasir: "Ali",
  negara: "SA",
  fiskal: { qr: "AQhBbCBNYXRhbQ==", nomorVat: "310122393500003" },
};

describe("pengenal & ukuran", () => {
  it("beraksaraArab: hanya huruf Arab — bukan aksen, emoji, atau angka", () => {
    expect(beraksaraArab("شاي")).toBe(true);
    expect(beraksaraArab("Tea شاي 2")).toBe(true);
    expect(beraksaraArab("ﻻ")).toBe(true); // bentuk presentasi
    for (const s of ["Kopi", "Café", "🍜 Bakso", "١٢٣".normalize("NFKD").replace(/[^\d]/g, "1"), "", "中文"]) {
      expect(beraksaraArab(s), s).toBe(false);
    }
  });

  it("lebar kertas dalam titik: kelipatan 8, 58 mm = 384, 80 mm = 576", () => {
    expect(lebarTitikKertas(32)).toBe(384);
    expect(lebarTitikKertas(48)).toBe(576);
    expect(lebarTitikKertas(42)).toBe(504);
    expect(lebarTitikKertas(30)).toBe(360);
    expect(lebarTitikKertas(0)).toBe(8);
    for (let k = 1; k <= 64; k++) expect(lebarTitikKertas(k) % 8).toBe(0);
  });
});

describe("EscPosBuilder.raster", () => {
  it("GS v 0: lebar dalam BYTE, tinggi dalam titik, lalu datanya", () => {
    const g: GambarCetak = { lebar: 16, tinggi: 2, data: Uint8Array.from([1, 2, 3, 4]) };
    expect([...new EscPosBuilder(32).raster(g).build()]).toEqual([0x1d, 0x76, 0x30, 0x00, 2, 0, 2, 0, 1, 2, 3, 4]);
  });

  it("gambar tinggi dipecah per pita ≤ 255 baris, datanya utuh & berurutan", () => {
    const tinggi = 600;
    const data = Uint8Array.from({ length: tinggi }, (_, i) => i % 251);
    const b = [...new EscPosBuilder(32).raster({ lebar: 8, tinggi, data }).build()];
    const kepala = (t: number) => [0x1d, 0x76, 0x30, 0x00, 1, 0, t, 0];
    expect(b.slice(0, 8)).toEqual(kepala(255));
    expect(b.slice(8 + 255, 16 + 255)).toEqual(kepala(255));
    expect(b.slice(16 + 510, 24 + 510)).toEqual(kepala(90));
    const isi = [...b.slice(8, 8 + 255), ...b.slice(16 + 255, 16 + 510), ...b.slice(24 + 510)];
    expect(isi).toEqual([...data]);
  });

  it("menolak gambar yang ukurannya tak cocok dengan datanya", () => {
    const b = new EscPosBuilder(32);
    expect(() => b.raster({ lebar: 16, tinggi: 2, data: new Uint8Array(3) })).toThrow();
    expect(() => b.raster({ lebar: 0, tinggi: 2, data: new Uint8Array(0) })).toThrow();
    expect(() => b.raster({ lebar: 8, tinggi: 0, data: new Uint8Array(0) })).toThrow();
  });
});

describe("pangkasKanan", () => {
  it("membuang kolom byte kosong di kanan tanpa menggeser titik", () => {
    // 32 titik × 2 baris; tinta hanya di byte 0 dan 1.
    const g = { lebar: 32, tinggi: 2, data: Uint8Array.from([0x80, 0, 0, 0, 0xff, 0x01, 0, 0]) };
    expect(pangkasKanan(g)).toEqual({ lebar: 16, tinggi: 2, data: Uint8Array.from([0x80, 0, 0xff, 0x01]) });
  });

  it("gambar penuh dipulangkan apa adanya; gambar kosong tinggal 1 byte per baris", () => {
    const penuh = { lebar: 16, tinggi: 1, data: Uint8Array.from([0, 1]) };
    expect(pangkasKanan(penuh)).toBe(penuh);
    expect(pangkasKanan({ lebar: 24, tinggi: 3, data: new Uint8Array(9) })).toEqual({
      lebar: 8, tinggi: 3, data: new Uint8Array(3),
    });
  });

  it("baris yang dilukis dikirim terpangkas dan rata kiri", () => {
    // Tinta hanya di 2 byte pertama dari 48: kepala raster menyebut lebar 2.
    const pelukis: PelukisTeks = (p) => {
      const data = new Uint8Array((p.lebarTitik / 8) * 2);
      data[0] = 0xff;
      data[p.lebarTitik / 8 + 1] = 0x0f;
      return { lebar: p.lebarTitik, tinggi: 2, data };
    };
    const b = [...new EscPosBuilder(32, pelukis).text("شاي").build()];
    expect(b).toEqual([0x1d, 0x76, 0x30, 0x00, 2, 0, 2, 0, 0xff, 0, 0, 0x0f]);
  });
});

describe("baris berhuruf Arab dilukis, sisanya tetap teks", () => {
  it("tanpa pelukis: persis perilaku lama (huruf Arab dibuang, tak ada raster)", () => {
    const b = new EscPosBuilder(32).init().text("شاي Tea").line("شاي", "SAR 1.50").build();
    expect(hitungRaster(b)).toBe(0);
    expect(teks(b)).toContain("Tea\n");
  });

  it("dengan pelukis: gaya mengikuti keadaan builder; baris ASCII tak disentuh", () => {
    const { diminta, pelukis } = pelukisCatat();
    const b = new EscPosBuilder(32, pelukis)
      .init()
      .text("Latin saja")
      .align("center")
      .bold(true)
      .size("tall")
      .text("فاتورة")
      .size("normal")
      .bold(false)
      .align("left")
      .line("شاي حار", "SAR 1.50")
      .line("Subtotal", "SAR 1.50")
      .build();
    expect(diminta).toEqual([
      { kiri: "فاتورة", kanan: "", rata: "center", tebal: true, ukuran: "tall", lebarTitik: 384 },
      // NBSP dirapikan jadi spasi sebelum dilukis.
      { kiri: "شاي حار", kanan: "SAR 1.50", rata: "left", tebal: false, ukuran: "normal", lebarTitik: 384 },
    ]);
    expect(hitungRaster(b)).toBe(2);
    expect(teks(b)).toContain("Latin saja\n");
    expect(teks(b)).toContain("Subtotal" + " ".repeat(32 - 8 - 8) + "SAR 1.50\n");
    // Raster tak diikuti LF: gambarnya sendiri yang memajukan kertas. Baris
    // rata tengah: printer dipindah ke rata kiri dulu, lalu dikembalikan.
    const i = teks(b).indexOf(RASTER);
    expect(teks(b).slice(i - 3, i)).toBe("\x1b\x61\x00");
    expect(teks(b).slice(i + 8 + 96, i + 8 + 96 + 6)).toBe("\x1b\x61\x01\x1d\x21\x00");
  });

  it("init() mengembalikan gaya ke awal (ESC @ mereset printernya juga)", () => {
    const { diminta, pelukis } = pelukisCatat();
    new EscPosBuilder(32, pelukis).align("right").bold(true).size("double").init().text("شاي");
    expect(diminta[0]).toMatchObject({ rata: "left", tebal: false, ukuran: "normal" });
  });

  it("teks banyak paragraf: hanya paragraf berhuruf Arab yang dilukis", () => {
    const { diminta, pelukis } = pelukisCatat();
    const b = new EscPosBuilder(32, pelukis).text("Thank you\nشكراً لكم").build();
    expect(diminta.map((d) => d.kiri)).toEqual(["شكراً لكم"]);
    expect(teks(b)).toContain("Thank you\n");
  });

  it.each([
    ["memulangkan null", () => null],
    ["melempar", () => { throw new Error("kanvas mati"); }],
    ["lebar salah", (p: PermintaanLukis) => ({ lebar: p.lebarTitik - 8, tinggi: 1, data: new Uint8Array(p.lebarTitik / 8 - 1) })],
    ["data kurang", (p: PermintaanLukis) => ({ lebar: p.lebarTitik, tinggi: 2, data: new Uint8Array(p.lebarTitik / 8) })],
    ["tinggi nol", (p: PermintaanLukis) => ({ lebar: p.lebarTitik, tinggi: 0, data: new Uint8Array(0) })],
  ] as [string, PelukisTeks][])("pelukis yang %s tak menggagalkan struk — jatuh ke ASCII", (_n, pelukis) => {
    const b = new EscPosBuilder(32, pelukis).text("Tea شاي").line("شاي", "SAR 1.50").build();
    expect(hitungRaster(b)).toBe(0);
    expect(teks(b)).toContain("Tea\n");
    expect(teks(b)).toContain("SAR 1.50\n");
  });
});

describe("label kertas per negara", () => {
  it("Indonesia: kata yang sama dengan yang selama ini tercetak", () => {
    const t = penerjemahKertas("ID", true);
    expect(t.dwibahasa).toBe(false);
    expect(t.l("subtotal")).toBe("Subtotal");
    expect(t.nilai("antrian", 12)).toBe("Antrian 12");
    expect(t.nilai("diskon", "10%")).toBe("Diskon 10%");
    expect(t.titik("kasir", "Ali")).toBe("Kasir: Ali");
    expect(t.pasangan("metode", "qris")).toBe("Metode: QRIS");
    expect(t.arab("total")).toBe("");
    // Negara kosong/tak dikenal = Indonesia.
    expect(penerjemahKertas(null, true).l("kembali")).toBe("Kembali");
    expect(penerjemahKertas("XX", true).l("kembali")).toBe("Kembali");
  });

  it("Saudi tanpa pelukis: Inggris saja, ASCII murni", () => {
    const t = penerjemahKertas("SA", false);
    expect(t.l("subtotal")).toBe("Subtotal");
    expect(t.nilai("antrian", 12)).toBe("Order No. 12");
    expect(t.titik("kasir", "Ali")).toBe("Cashier: Ali");
    expect(t.pasangan("metode", "qris")).toBe("Payment: Card");
    expect(t.arab("total")).toBe("");
    for (const k of Object.keys(LABEL_KERTAS) as (keyof typeof LABEL_KERTAS)[]) {
      expect(/^[\x20-\x7e]+$/.test(t.l(k)), k).toBe(true);
    }
  });

  it("Saudi dengan pelukis: Inggris / Arab, nilai SEBELUM teks Arab", () => {
    const t = penerjemahKertas("SA", true);
    expect(t.l("subtotal")).toBe("Subtotal / المجموع");
    expect(t.nilai("antrian", 12)).toBe("Order No. 12 / رقم الطلب");
    expect(t.titik("kasir", "Ali")).toBe("Cashier: Ali / الكاشير");
    expect(t.pasangan("metode", "tunai")).toBe("Payment: Cash / الدفع: نقدي");
    expect(t.arab("fakturPajak")).toBe("فاتورة ضريبية مبسطة");
  });

  it("tiap label punya ketiga bahasanya; Arabnya benar-benar berhuruf Arab", () => {
    for (const [k, v] of Object.entries(LABEL_KERTAS)) {
      expect(v.id.trim(), k).not.toBe("");
      expect(/^[\x20-\x7e]+$/.test(v.en), k).toBe(true);
      expect(beraksaraArab(v.ar), k).toBe(true);
      expect(/[A-Za-z]/.test(v.ar), k).toBe(false);
    }
  });

  it("baris cabang: Indonesia tak berubah; Saudi 'Branch', tanpa awalan ganda", () => {
    expect(labelCabangNegara("Pusat", penerjemahKertas("ID", false))).toBe(labelCabangKertas("Pusat"));
    expect(labelCabangNegara("Olaya", penerjemahKertas("SA", false))).toBe("Branch: Olaya");
    expect(labelCabangNegara("Olaya", penerjemahKertas("SA", true))).toBe("Branch: Olaya / الفرع");
    expect(labelCabangNegara("Branch Olaya", penerjemahKertas("SA", true))).toBe("Branch Olaya");
    expect(labelCabangNegara("فرع العليا", penerjemahKertas("SA", true))).toBe("فرع العليا");
  });
});

describe("struk Saudi", () => {
  const INDONESIA = ["Kasir", "Kembali", "Terima kasih", "Bawa pulang", "Uang diterima", "Metode", "Antrian", "Cabang", "Catatan", "Telp", "Tunai", "Meja"];

  it("tanpa pelukis: berbahasa Inggris, tak ada lagi kata Indonesia, tak ada raster", () => {
    const b = buildReceiptBytes(dasar, opsi);
    const s = teks(b);
    expect(hitungRaster(b)).toBe(0);
    for (const kata of INDONESIA) expect(s, kata).not.toContain(kata);
    for (const kata of [
      "Tel: 0500000000", "Branch: Olaya", "Simplified Tax Invoice", "VAT No: 310122393500003", "Take away",
      "Order No. 12", "Table: T3", "Subtotal", "VAT 15%", "TOTAL", "Payment: Cash", "Received", "Change",
      "Note: extra sugar", "Cashier: Ali", "Thank you!",
    ]) {
      expect(s, kata).toContain(kata);
    }
  });

  it("dengan pelukis: judul faktur Arab di atas judul Inggris, label dwibahasa", () => {
    const { diminta, pelukis } = pelukisCatat();
    const b = buildReceiptBytes(dasar, { ...opsi, pelukis });
    const kiri = diminta.map((d) => d.kiri);
    expect(kiri).toContain("فاتورة ضريبية مبسطة");
    // Label VAT di barisnya sendiri; nomornya teks printer di bawahnya.
    expect(kiri).toContain("VAT No / الرقم الضريبي");
    expect(teks(b)).toContain("\x1b\x61\x01310122393500003\n");
    expect(kiri).toContain("VAT 15% / ضريبة القيمة المضافة");
    expect(kiri).toContain("Payment: Cash / الدفع: نقدي");
    expect(kiri).toContain("Thank you! / شكراً لكم");
    // Judul Arab: tengah & tebal, mendahului judul Inggris yang tetap teks.
    const judul = diminta.find((d) => d.kiri === "فاتورة ضريبية مبسطة")!;
    expect(judul).toMatchObject({ rata: "center", tebal: true, ukuran: "normal", kanan: "" });
    // TOTAL: tinggi 2×, tebal, nominalnya di kolom kanan gambar yang sama.
    expect(diminta.find((d) => d.kiri === "TOTAL / الإجمالي")).toMatchObject({
      kanan: "SAR 1.73", tebal: true, ukuran: "tall", rata: "left",
    });
    expect(diminta.find((d) => d.kiri === "Change / الباقي")).toMatchObject({ kanan: "SAR 3.27" });
    expect(hitungRaster(b)).toBe(diminta.length);
    // Yang tak berhuruf Arab tetap teks printer: cepat dan tajam.
    expect(teks(b)).toContain("Simplified Tax Invoice\n");
    expect(teks(b)).toContain("  1 x SAR 1.50");
  });

  it("nama usaha, menu, catatan & footer berhuruf Arab ikut tercetak", () => {
    const { diminta, pelukis } = pelukisCatat();
    buildReceiptBytes(
      {
        ...dasar,
        companyNama: "مطعم الأمل",
        items: [{ nama: "شاي كرك", qty: 2, hargaSatuan: 1.5, lineTotal: 3, catatan: "بدون سكر" }],
        footer: "أهلاً وسهلاً",
      },
      { ...opsi, pelukis },
    );
    const kiri = diminta.map((d) => d.kiri);
    expect(diminta.find((d) => d.kiri === "مطعم الأمل")).toMatchObject({ rata: "center", tebal: true, ukuran: "tall" });
    expect(kiri).toContain("شاي كرك");
    expect(kiri).toContain("  * بدون سكر");
    expect(kiri).toContain("أهلاً وسهلاً");
  });

  it("salinan & metode kartu berbahasa Inggris/Arab", () => {
    const { diminta, pelukis } = pelukisCatat();
    const data = { ...dasar, salinan: true, metodeBayar: "qris" as const, uangDiterima: null };
    expect(teks(buildReceiptBytes(data, opsi))).toContain("** COPY **");
    expect(teks(buildReceiptBytes(data, opsi))).toContain("REPRINT");
    expect(teks(buildReceiptBytes(data, opsi))).toContain("Payment: Card");
    buildReceiptBytes(data, { ...opsi, pelukis });
    const kiri = diminta.map((d) => d.kiri);
    expect(kiri.filter((k) => k === "** COPY ** / نسخة")).toHaveLength(2);
    expect(kiri).toContain("Payment: Card / الدفع: بطاقة");
  });
});

describe("Indonesia tak berubah", () => {
  const id: ReceiptData = {
    ...dasar,
    negara: "ID",
    fiskal: null,
    items: [{ nama: "Bakso", qty: 1, hargaSatuan: 10000, lineTotal: 10000 }],
    subtotal: 10000,
    pb1Amount: 1000,
    pb1Rate: 10,
    total: 11000,
    uangDiterima: 20000,
    salinan: true,
  };

  it("struk: pelukis ada atau tidak, byte-nya sama dan labelnya Indonesia", () => {
    const { diminta, pelukis } = pelukisCatat();
    const tanpa = buildReceiptBytes(id, opsi);
    expect([...buildReceiptBytes(id, { ...opsi, pelukis })]).toEqual([...tanpa]);
    expect(diminta).toEqual([]);
    const s = teks(tanpa);
    for (const kata of [
      "** SALINAN **", "CETAK ULANG / COPY", "Telp: 0500000000", "Cabang Olaya", "Bawa pulang", "Antrian 12",
      "Meja: T3", "PB1 10%", "Metode: Tunai", "Uang diterima", "Kembali", "Catatan: extra sugar", "Kasir: Ali",
      "Terima kasih!",
    ]) {
      expect(s, kata).toContain(kata);
    }
  });

  it("bon tagihan: kata Indonesia tetap; Saudi berbahasa Inggris", () => {
    const bon = {
      companyNama: "Kedai", branchNama: "Pusat", waktu: "12/12, 10.00", isDineIn: true, mejaLabel: "Meja 3",
      items: [{ nama: "Bakso", qty: 2, hargaSatuan: 10000, lineTotal: 20000 }],
      subtotal: 20000, service: 1000, pb1Amount: 2100, pb1Rate: 10, total: 23100, kasir: "Ani", catatan: "pedas",
    };
    const s = teks(buildBonBytes(bon, opsi));
    for (const kata of [
      "BON TAGIHAN", "BELUM DIBAYAR", "Cabang Pusat", "Dine-in", "Subtotal", "Service dine-in", "PB1 10%",
      "Total porsi", "Catatan: pedas", "Kasir: Ani", "*** BELUM DIBAYAR ***", "Bukan bukti pembayaran",
      "Diskon (bila ada) dihitung\nsaat pembayaran\n",
    ]) {
      expect(s, kata).toContain(kata);
    }
    const sa = teks(buildBonBytes({ ...bon, negara: "SA" }, opsi));
    for (const kata of ["BILL", "NOT PAID", "Branch: Pusat", "VAT 10%", "Items", "Cashier: Ani", "Not a payment receipt"]) {
      expect(sa, kata).toContain(kata);
    }
    expect(sa).not.toContain("BELUM DIBAYAR");
    const { diminta, pelukis } = pelukisCatat();
    buildBonBytes({ ...bon, negara: "SA" }, { ...opsi, pelukis });
    expect(diminta.map((d) => d.kiri)).toContain("BILL / فاتورة مبدئية");
  });

  it("slip dapur: label tetap bahasa aplikasi, nama menu Arab dilukis", () => {
    const slip = {
      companyNama: "Kedai", branchNama: "Pusat", nomor: "TRX-0001", waktu: "10.00", isDineIn: true,
      items: [{ nama: "شاي كرك", qty: 2 }],
    };
    const { diminta, pelukis } = pelukisCatat();
    const b = buildOrderSlipBytes(slip, { ...opsi, pelukis });
    expect(diminta).toEqual([
      { kiri: "2x شاي كرك", kanan: "", rata: "left", tebal: true, ukuran: "normal", lebarTitik: 384 },
    ]);
    expect(teks(b)).toContain("PESANAN");
    expect(teks(b)).toContain("Total porsi");
  });
});

describe("pelukis web: tata letak & bit (tanpa canvas)", async () => {
  const { arahTeks, bungkusTerukur, keBit, susunBaris } = await import("../../web/src/lib/print/susun-teks");
  // Pengukur palsu: tiap huruf 10 titik.
  const ukur = (s: string) => s.length * 10;

  it("bungkus per kata menurut lebar terukur; kata kepanjangan dipotong, tak pernah menggantung", () => {
    expect(bungkusTerukur("satu dua tiga", 80, ukur)).toEqual(["satu dua", "tiga"]);
    expect(bungkusTerukur("abcdefghijkl", 50, ukur)).toEqual(["abcde", "fghij", "kl"]);
    expect(bungkusTerukur("", 50, ukur)).toEqual([""]);
    // Lebar lebih sempit dari satu huruf: tetap selesai, satu huruf per baris.
    expect(bungkusTerukur("abc", 1, ukur)).toEqual(["a", "b", "c"]);
  });

  it("kiri … kanan: sebaris bila muat; kanan menempel di baris terakhir atau turun sendiri", () => {
    expect(susunBaris("Subtotal", "SAR 1.50", 384, ukur)).toEqual([{ kiri: "Subtotal", kanan: "SAR 1.50" }]);
    // 200 titik: kiri 21 huruf tak muat bersama kanan (80) → dibungkus.
    expect(susunBaris("satu dua tiga empat x", "SAR 1.50", 200, ukur)).toEqual([
      { kiri: "satu dua tiga empat", kanan: "" },
      { kiri: "x", kanan: "SAR 1.50" },
    ]);
    expect(susunBaris("satu dua tiga empat lima", "SAR 1.50", 200, ukur)).toEqual([
      { kiri: "satu dua tiga empat", kanan: "" },
      { kiri: "lima", kanan: "SAR 1.50" },
    ]);
    expect(susunBaris("aaaaaaaaaa bbbbbbbbbbbbbbbbb", "SAR 1.50", 200, ukur)).toEqual([
      { kiri: "aaaaaaaaaa", kanan: "" },
      { kiri: "bbbbbbbbbbbbbbbbb", kanan: "" },
      { kiri: "", kanan: "SAR 1.50" },
    ]);
    expect(susunBaris("", "SAR 1.50", 200, ukur)).toEqual([{ kiri: "", kanan: "SAR 1.50" }]);
    expect(susunBaris("teks saja", "", 384, ukur)).toEqual([{ kiri: "teks saja", kanan: "" }]);
  });

  it("arah dasar mengikuti huruf kuat pertama", () => {
    expect(arahTeks("شاي كرك")).toBe("rtl");
    expect(arahTeks("  * بدون سكر")).toBe("rtl");
    expect(arahTeks("Subtotal / المجموع")).toBe("ltr");
    expect(arahTeks("2x شاي")).toBe("ltr");
    expect(arahTeks("123")).toBe("ltr");
  });

  it("keBit: hitam = 1, bit tertinggi = titik paling kiri, baris dipad ke 8", () => {
    const H = [0, 0, 0, 255], P = [255, 255, 255, 255], T = [0, 0, 0, 0];
    // 10 titik × 2 baris.
    const rgba = [...H, ...P, ...P, ...P, ...P, ...P, ...P, ...H, ...P, ...H, ...T, ...T, ...T, ...T, ...T, ...T, ...T, ...T, ...T, ...T];
    expect([...keBit(rgba, 10, 2)]).toEqual([0b10000001, 0b01000000, 0, 0]);
    // Abu-abu gelap hasil anti-alias dihitung tinta; abu-abu terang tidak.
    expect([...keBit([120, 120, 120, 255, 200, 200, 200, 255], 2, 1)]).toEqual([0b10000000]);
  });
});

describe("halaman Cetak Tes", () => {
  it("Indonesia: rupiah, tanpa satu pun gambar — juga bila diberi pelukis", () => {
    const b = buildTestPrintBytes(opsi);
    expect(teks(b)).toContain("Rp34.000");
    expect(hitungRaster(b)).toBe(0);
    expect(teks(buildTestPrintBytes(opsi, "ID"))).toBe(teks(b));
  });

  it("Saudi: contoh nominal ber-SAR; dua baris Arab digambar bila ada pelukis", () => {
    const tanpa = buildTestPrintBytes(opsi, "SA");
    expect(teks(tanpa)).toContain("SAR 34,000.00");
    expect(teks(tanpa)).not.toContain("Rp");
    expect(hitungRaster(tanpa)).toBe(0);

    const { pelukis, diminta } = pelukisCatat();
    const dengan = buildTestPrintBytes({ ...opsi, pelukis }, "SA");
    expect(hitungRaster(dengan)).toBe(2);
    expect(diminta.map((p) => [p.kiri, p.kanan])).toEqual([
      ["Arabic / عربي", "SAR 12.50"],
      ["اختبار الطباعة العربية", ""],
    ]);
    expect(teks(dengan)).toContain("SAR 34,000.00");
  });
});

describe("bon tagihan Saudi untuk ponsel: dipotong di tiap baris bergambar", async () => {
  const { responsBon } = await import("../src/modules/print/kertas");
  const bon = {
    companyNama: "مطعم الماتم", branchNama: "Olaya", waktu: "12/12, 10.00", isDineIn: true, mejaLabel: "T3",
    customerNama: "Ahmad",
    items: [
      { nama: "كبسة لحم", qty: 1, hargaSatuan: 12.5, lineTotal: 12.5, catatan: "بدون بصل" },
      { nama: "Shai", qty: 2, hargaSatuan: 1.5, lineTotal: 3 },
    ],
    subtotal: 15.5, service: 0, pb1Amount: 2.33, pb1Rate: 15, total: 17.83, kasir: "Ali", negara: "SA",
  };
  const sambung = (k: { potongan: Uint8Array[] }, gambar: Uint8Array[]) => {
    const keluar: number[] = [];
    k.potongan.forEach((p, i) => {
      keluar.push(...p);
      if (i < gambar.length) keluar.push(...gambar[i]);
    });
    return keluar;
  };
  /** Raster yang dipancarkan builder untuk gambar `g` — rumus `lukis()`. */
  const raster = (g: GambarCetak) => [...new EscPosBuilder(32).raster(pangkasKanan(g)).build()];

  it("INTI: potongan + gambar ponsel = byte yang sama dengan pelukis langsung", () => {
    for (const charsPerLine of [32, 48]) {
      const o = { ...opsi, charsPerLine };
      const { pelukis } = pelukisCatat(3);
      const langsung = [...buildBonBytes(bon, { ...o, pelukis })];
      const k = rekamLukisan((p) => buildBonBytes(bon, { ...o, pelukis: p }))!;
      expect(k).not.toBeNull();
      expect(k.potongan).toHaveLength(k.lukis.length + 1);
      expect(sambung(k, k.lukis.map((p) => new Uint8Array(raster(pelukis(p)!))))).toEqual(langsung);
      // Yang diminta dilukis: label Arab, nama usaha & menu berhuruf Arab.
      expect(k.lukis.map((p) => p.kiri)).toEqual(
        expect.arrayContaining(["مطعم الماتم", "BILL / فاتورة مبدئية", "كبسة لحم", "TOTAL / الإجمالي"]),
      );
      expect(k.lukis.every((p) => p.lebarTitik === lebarTitikKertas(charsPerLine))).toBe(true);
    }
  });

  it("tak ada baris Arab → null; Indonesia tak pernah dipotong", () => {
    expect(rekamLukisan((p) => new EscPosBuilder(32, p).text("Latin saja").build())).toBeNull();
    const id = responsBon({ ...bon, negara: "ID" }, opsi);
    expect(id.arab).toBeNull();
    expect(Buffer.from(id.data, "base64")).toEqual(Buffer.from(buildBonBytes({ ...bon, negara: "ID" }, opsi)));
  });

  it("balasan Saudi: `data` tetap bon Inggris utuh, `arab` bisa disambung", () => {
    const r = responsBon(bon, opsi);
    // Jalur lama (dan cadangan bila ponsel gagal melukis): Inggris, tanpa raster.
    expect(Buffer.from(r.data, "base64")).toEqual(Buffer.from(buildBonBytes(bon, opsi)));
    expect(hitungRaster(Buffer.from(r.data, "base64"))).toBe(0);
    expect(r.teks).toContain("NOT PAID");
    expect(r.arab).not.toBeNull();
    const potongan = r.arab!.potongan.map((b) => new Uint8Array(Buffer.from(b, "base64")));
    expect(potongan).toHaveLength(r.arab!.lukis.length + 1);
    // Tak satu pun potongan memuat raster: semuanya sudah dipotong keluar.
    for (const p of potongan) expect(hitungRaster(p)).toBe(0);
    // Janji bon tetap: tak ada baris pembayaran di versi dwibahasa.
    const semua = teks(new Uint8Array(sambung({ potongan }, [])));
    for (const kata of ["Payment", "Change", "Thank you"]) expect(semua).not.toContain(kata);
    // Balasannya JSON murni (dikirim lewat c.json).
    expect(JSON.parse(JSON.stringify(r.arab))).toEqual(r.arab);
  });
});
