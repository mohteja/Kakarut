import { ATURAN_AWAL, bisaDitambah, hitungAturanKasir, porsiPesananBaru, type PesananStatus, type PromoKasir } from "@kakarut/shared";
import { describe, expect, it } from "vitest";

/**
 * PORSI TAMBAHAN PADA SAJIAN YANG SUDAH DITUTUP DAPUR (UAT 2026-12-24, lanjutan
 * temuan 6).
 *
 * Satu baris punya satu status. Porsi yang menumpang di baris `selesai` ikut
 * tercatat selesai: tamunya ditagih, dapurnya tak pernah tahu harus membuatnya.
 * Terukur 25 Des 2026: `Bakso Polos ×2 selesai`, di papan tak ada apa-apa.
 *
 * Aturannya dipakai layar kasir, `PUT /open-bill/:id`, dan `POST /penjualan`.
 * Putaran utuhnya di verify-api §372 dan `apps/web/e2e/pesan-lagi.spec.ts`.
 */
const tersimpan = (id: string, qty: number, status: PesananStatus = "selesai") => ({ id, qty, status });
const kiriman = (kunci: string, asal: string, qty: number) => ({ kunci, asal, qty });
const baru = (...arg: Parameters<typeof porsiPesananBaru<string>>) => Object.fromEntries(porsiPesananBaru(...arg));

describe("bisaDitambah", () => {
  it("hanya selama dapurnya masih mengerjakan, atau belum pernah melihatnya", () => {
    expect([undefined, null, "dikerjakan", "selesai", "batal"].map(bisaDitambah)).toEqual([true, true, true, false, false]);
  });
});

describe("porsiPesananBaru", () => {
  it.each(["selesai", "batal"] as const)("baris %s: hanya lebihnya yang baru", (status) => {
    expect(baru([tersimpan("x", 2, status)], [kiriman("a", "x", 5)])).toEqual({ a: 3 });
  });

  it.each([["sama banyak", 2], ["lebih sedikit", 1]])("PASANGAN: porsinya %s → tak ada yang baru", (_, qty) => {
    expect(baru([tersimpan("x", 2)], [kiriman("a", "x", qty)])).toEqual({});
  });

  it("PASANGAN: baris yang masih dikerjakan boleh membesar di tempat", () => {
    expect(baru([tersimpan("x", 1, "dikerjakan")], [kiriman("a", "x", 9)])).toEqual({});
  });

  /**
   * Aplikasi HP memecah porsi saat membayar ("satu dibungkus"): beberapa item
   * menunjuk baris bill yang sama, dan jumlahnya tetap. Itu bukan pesanan baru.
   */
  it("satu baris dipecah ke beberapa item: dihitung dari jumlah semuanya", () => {
    const tiga = [tersimpan("x", 3)];
    expect(baru(tiga, [kiriman("a", "x", 2), kiriman("b", "x", 1)])).toEqual({});
    expect(baru(tiga, [kiriman("a", "x", 2), kiriman("b", "x", 2)])).toEqual({ b: 1 });
    expect(baru(tiga, [kiriman("a", "x", 3), kiriman("b", "x", 2)])).toEqual({ b: 2 });
    expect(baru(tiga, [kiriman("a", "x", 4), kiriman("b", "x", 2)])).toEqual({ a: 1, b: 2 });
  });

  it("tiap baris punya jatahnya sendiri, dan item yang tak menunjuk baris tersimpan dilewati", () => {
    expect(
      baru([tersimpan("x", 1), tersimpan("y", 1, "dikerjakan")], [kiriman("a", "x", 2), kiriman("b", "y", 2), kiriman("c", "z", 2)]),
    ).toEqual({ a: 1 });
  });

  it("porsi pecahan tak melahirkan sisa sekecil galat pembulatan", () => {
    expect(baru([tersimpan("x", 0.3)], [kiriman("a", "x", 0.1), kiriman("b", "x", 0.2)])).toEqual({});
  });
});

/**
 * Yang memisah barisnya server; layar kasir tetap menghitung totalnya dari satu
 * baris. Selisih satu sen saja membuat `POST /penjualan` menjawab "Tagihan
 * berubah", dan menekan bayar lagi tak menolong: layarnya tetap satu baris.
 */
describe("baris nota yang dipisah tidak mengubah tagihannya", () => {
  const promo = (isi: Partial<PromoKasir>): PromoKasir => ({
    id: "p", nama: "p", aktif: true, jenis: "voucher", menu_id: null, branch_id: null, persen: 0,
    mulai: "00:00", selesai: "23:59", beli: 1, gratis: 1, kode: "V", kuota: 9, ...isi,
  });
  const PROMO: [string, PromoKasir[]][] = [
    ["tanpa promo", []],
    ["voucher 13%", [promo({ persen: 13 })]],
    ["happy hour 7% satu menu", [promo({ jenis: "happy_hour", persen: 7, menu_id: "A" })]],
    ["beli 2 gratis 1", [promo({ jenis: "beli_gratis", beli: 2 })]],
    ["beli 1 gratis 1 satu menu", [promo({ jenis: "beli_gratis", menu_id: "A" })]],
  ];
  const item = (menu: string, qty: number, harga: number, dineIn = true) => ({ menu, qty, harga, dineIn });

  it.each(PROMO)("%s", (_, daftar) => {
    const tagihan = (items: ReturnType<typeof item>[], pecahan: number, diskonManual: number, poin: number) => {
      const h = hitungAturanKasir({
        aturan: { ...ATURAN_AWAL, promo: daftar, service_persen: 6, service_kena_pb1: true, nilai_poin: 37, rupiah_per_poin: 1000 },
        kanal: "toko", branch: "b", jam: "12:00", tanggal: "2026-12-25", voucher: "V", member: true, pb1Persen: 11,
        items, pecahan, diskonManual, poin,
      });
      return [h.total, h.diskon, h.service, h.pb1, h.dasar, h.tebus, h.diperoleh];
    };
    let diperiksa = 0;
    for (const pecahan of [0, 2])
      for (const harga of [17000, 3333.33])
        for (const [diskon, poin] of [[0, 0], [777, 0], [0, 13]])
          for (const lama of [1, 2, 3])
            for (const tambah of [1, 2])
              for (const bungkus of [true, false]) {
                const [depan, belakang] = [item("A", 2, harga + 500, !bungkus), item("B", 1, 9999, bungkus)];
                const satu = [depan, item("A", lama + tambah, harga), belakang];
                const dua = [depan, item("A", lama, harga), item("A", tambah, harga), belakang];
                expect(tagihan(dua, pecahan, diskon, poin)).toEqual(tagihan(satu, pecahan, diskon, poin));
                diperiksa++;
              }
    expect(diperiksa).toBe(144);
  });
});
