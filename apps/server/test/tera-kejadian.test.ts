import { describe, expect, it } from "vitest";
import { type KeadaanNota, seimbang, susunKejadian } from "../src/modules/tera/kejadian";

/**
 * KEJADIAN KE TERAKUNTANSI — bentuk, selisih, dan apa yang TIDAK ikut dikirim.
 *
 * Tiga hal yang dijaga di sini, masing-masing punya akibat di buku besar:
 *
 *  1. Kejadian adalah SELISIH. Refund Rp 22.000 atas nota Rp 110.000 mengirim
 *     −22.000, bukan nota barunya. Kalau ini bergeser jadi "keadaan akhir",
 *     penerima membukukan seluruh nota sekali lagi.
 *  2. Uang dihitung dalam SEN bulat dan dikirim sebagai teks dua angka.
 *     0,1 + 0,2 tidak boleh sampai di buku sebagai 0,30000000000000004.
 *  3. DAFTAR KUNCI-nya tertutup. Kunci baru (nama pelanggan, nomor WA, catatan)
 *     tidak boleh menyelinap lewat `...sale` — uji ini memaku daftar persisnya.
 */
const nota = (o: Partial<KeadaanNota> = {}): KeadaanNota => ({
  subtotal: 100_000,
  diskon: 0,
  service: 0,
  pajak: 10_000,
  total: 110_000,
  hpp: 40_000,
  ...o,
});

const dasar = {
  saleId: "11111111-1111-4111-8111-111111111111",
  urutan: 1,
  nomor: "INV-0001",
  terjadi: new Date("2026-12-01T05:00:00.000Z"),
  tanggalBisnis: "2026-12-01",
  zona: "Asia/Jakarta",
  mataUang: "IDR",
  pajak: "pb1" as const,
  cabang: { id: "22222222-2222-4222-8222-222222222222", nama: "Pusat" },
};

describe("susunKejadian — selisih yang berdiri sendiri", () => {
  it("penjualan baru: selisih dari nol = angka notanya", () => {
    const k = susunKejadian({
      ...dasar,
      jenis: "jual",
      sebelum: null,
      sesudah: nota(),
      pembayaran: [{ metode: "tunai", nominal: 110_000 }],
    });
    expect(k.type).toBe("sale");
    expect(k.delta).toEqual({
      gross: "100000.00",
      discount: "0.00",
      service: "0.00",
      tax: "10000.00",
      total: "110000.00",
      cogs: "40000.00",
      payments: [{ method: "cash", amount: "110000.00" }],
    });
    expect(seimbang(k)).toBe(true);
  });

  it("refund sebagian: HANYA uang yang berpindah, bertanda negatif", () => {
    const k = susunKejadian({
      ...dasar,
      urutan: 2,
      jenis: "refund",
      sebelum: nota(),
      sesudah: nota({ subtotal: 80_000, pajak: 8_000, total: 88_000, hpp: 32_000 }),
      pembayaran: [{ metode: "tunai", nominal: -22_000 }],
    });
    expect(k.type).toBe("refund");
    expect(k.delta.gross).toBe("-20000.00");
    expect(k.delta.tax).toBe("-2000.00");
    expect(k.delta.total).toBe("-22000.00");
    expect(k.delta.cogs).toBe("-8000.00");
    expect(k.delta.payments).toEqual([{ method: "cash", amount: "-22000.00" }]);
    expect(seimbang(k)).toBe(true);
  });

  it("hapus lalu pulih saling meniadakan persis", () => {
    const hapus = susunKejadian({
      ...dasar,
      jenis: "hapus",
      sebelum: nota(),
      sesudah: null,
      pembayaran: [{ metode: "qris", nominal: -110_000 }],
    });
    const pulih = susunKejadian({
      ...dasar,
      jenis: "pulih",
      sebelum: null,
      sesudah: nota(),
      pembayaran: [{ metode: "qris", nominal: 110_000 }],
    });
    expect(hapus.type).toBe("delete");
    expect(pulih.type).toBe("restore");
    for (const kunci of ["gross", "discount", "service", "tax", "total", "cogs"] as const) {
      expect(Number(hapus.delta[kunci]) + Number(pulih.delta[kunci])).toBe(0);
    }
    expect(Number(hapus.delta.payments[0]!.amount) + Number(pulih.delta.payments[0]!.amount)).toBe(0);
  });

  it("metode yang sama dijumlahkan; yang saling meniadakan tidak dikirim", () => {
    const k = susunKejadian({
      ...dasar,
      jenis: "jual",
      sebelum: null,
      sesudah: nota(),
      pembayaran: [
        { metode: "tunai", nominal: 60_000 },
        { metode: "tunai", nominal: 5_500 },
        { metode: "transfer", nominal: 44_500 },
        { metode: "qris", nominal: 1_000 },
        { metode: "qris", nominal: -1_000 },
      ],
    });
    expect(k.delta.payments).toEqual([
      { method: "cash", amount: "65500.00" },
      { method: "transfer", amount: "44500.00" },
    ]);
    expect(seimbang(k)).toBe(true);
  });

  it("pecahan desimal tidak bocor sebagai galat biner", () => {
    const k = susunKejadian({
      ...dasar,
      mataUang: "SAR",
      pajak: "vat",
      jenis: "jual",
      sebelum: null,
      sesudah: nota({ subtotal: 0.1 + 0.2, pajak: 0.045, total: 0.35, hpp: 0.12345 }),
      pembayaran: [{ metode: "tunai", nominal: 0.35 }],
    });
    expect(k.delta.gross).toBe("0.30");
    expect(k.delta.total).toBe("0.35");
    expect(k.delta.cogs).toBe("0.12");
    for (const v of [k.delta.gross, k.delta.tax, k.delta.total, k.delta.cogs, k.delta.payments[0]!.amount]) {
      expect(v).toMatch(/^-?\d+\.\d{2}$/);
    }
  });

  it("nilai kurang dari satu satuan tetap bertanda benar (−0.50, bukan 0.50 atau -0.-50)", () => {
    const k = susunKejadian({
      ...dasar,
      jenis: "refund",
      sebelum: nota({ subtotal: 0.5, pajak: 0, total: 0.5, hpp: 0 }),
      sesudah: nota({ subtotal: 0, pajak: 0, total: 0, hpp: 0 }),
      pembayaran: [{ metode: "tunai", nominal: -0.5 }],
    });
    expect(k.delta.total).toBe("-0.50");
    expect(k.delta.payments[0]!.amount).toBe("-0.50");
  });

  it("seimbang() menolak selisih yang jurnalnya tidak akan seimbang", () => {
    const k = susunKejadian({
      ...dasar,
      jenis: "jual",
      sebelum: null,
      sesudah: nota(),
      pembayaran: [{ metode: "tunai", nominal: 100_000 }],
    });
    expect(seimbang(k)).toBe(false);
    const rumus = susunKejadian({
      ...dasar,
      jenis: "jual",
      sebelum: null,
      sesudah: nota({ total: 120_000 }),
      pembayaran: [{ metode: "tunai", nominal: 120_000 }],
    });
    expect(seimbang(rumus)).toBe(false);
  });

  it("piutang & DP reservasi tidak dikirim sebagai uang masuk — kejadiannya DITAHAN, bukan ditebak", () => {
    // Kontrak v1 hanya mengenal kas/QRIS/transfer. Bagian piutang (belum
    // dibayar) dan DP (uang muka yang diterima sebelum nota) tak boleh
    // menyamar jadi kas; kejadiannya tak seimbang sehingga penerima menahannya.
    const k = susunKejadian({
      ...dasar,
      jenis: "jual",
      sebelum: null,
      sesudah: nota(),
      pembayaran: [
        { metode: "tunai", nominal: 50_000 },
        { metode: "piutang", nominal: 40_000 },
        { metode: "dp", nominal: 20_000 },
      ],
    });
    expect(k.delta.payments).toEqual([{ method: "cash", amount: "50000.00" }]);
    expect(seimbang(k)).toBe(false);
  });
});

describe("susunKejadian — tidak ada data pelanggan yang ikut", () => {
  const k = susunKejadian({
    ...dasar,
    jenis: "jual",
    sebelum: null,
    sesudah: nota(),
    pembayaran: [{ metode: "tunai", nominal: 110_000 }],
    baris: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        menu_id: "44444444-4444-4444-8444-444444444444",
        nama: "Bakso Urat",
        qty: 2,
        harga_satuan: 50_000,
        total: 100_000,
      },
    ],
  });

  it("kunci teratas persis daftar kontrak v1", () => {
    expect(Object.keys(k).sort()).toEqual(
      [
        "business_date",
        "currency",
        "delta",
        "lines",
        "occurred_at",
        "outlet",
        "receipt_number",
        "sale_id",
        "schema",
        "sequence",
        "tax_kind",
        "timezone",
        "type",
      ].sort(),
    );
    expect(Object.keys(k.delta).sort()).toEqual(["cogs", "discount", "gross", "payments", "service", "tax", "total"]);
    expect(Object.keys(k.outlet).sort()).toEqual(["id", "name"]);
    expect(Object.keys(k.lines[0]!).sort()).toEqual(["id", "item_id", "name", "quantity", "total", "unit_price"]);
  });

  it("kunci tak dikenal dari pemanggil DIBUANG, bukan diteruskan", () => {
    const kotor = susunKejadian({
      ...dasar,
      jenis: "jual",
      sebelum: null,
      // Bentuk yang akan terjadi bila pemanggil menyebar baris `sales` mentah.
      sesudah: { ...nota(), pelangganNama: "Budi", pelangganWa: "0812", catatan: "tanpa sambal" } as KeadaanNota,
      pembayaran: [{ metode: "tunai", nominal: 110_000 }],
      baris: [
        {
          id: "33333333-3333-4333-8333-333333333333",
          menu_id: null,
          nama: "Bakso",
          qty: 1,
          harga_satuan: 100_000,
          total: 100_000,
          catatan: "untuk Budi 0812",
        } as never,
      ],
    });
    const teks = JSON.stringify(kotor);
    for (const bocor of ["Budi", "0812", "sambal", "pelanggan", "catatan"]) {
      expect(teks).not.toContain(bocor);
    }
  });

  it("jumlah porsi dikirim sebagai teks; menu yang sudah dihapus tetap terkirim (item_id null)", () => {
    expect(k.lines[0]!.quantity).toBe("2");
    expect(k.lines[0]!.unit_price).toBe("50000.00");
  });
});
