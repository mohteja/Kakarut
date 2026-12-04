import { deskripsiMutasiPoin, rincianMutasiPoin } from "../src/modules/aturan-kasir/poin";
import { describe, expect, it } from "vitest";
import { aturanUntukCabang, ATURAN_AWAL, hitungAturanKasir, sisaPos, type PromoKasir } from "@kakarut/shared";

const malam: PromoKasir = {
  id: "malam",
  nama: "Promo malam",
  aktif: true,
  jenis: "happy_hour",
  menu_id: "a",
  branch_id: "pusat",
  persen: 10,
  mulai: "22:00",
  selesai: "02:00",
  beli: 2,
  gratis: 1,
  kode: "",
  kuota: 1,
};
const awal = {
  aturan: {
    ...ATURAN_AWAL,
    promo: [malam],
    rupiah_per_poin: 10000,
    service_persen: 10,
    service_kena_pb1: true,
  },
  kanal: "gofood" as const,
  items: [
    { menu: "a", qty: 2, harga: 25000, dineIn: true },
    { menu: "a", qty: 1, harga: 25000, dineIn: false },
  ],
  branch: "pusat",
  jam: "22:00",
  voucher: "",
  diskonManual: 0,
  poin: 0,
  pb1Persen: 10,
  member: true,
};

describe("aturan kasir", () => {
  it("membatasi semua tarif dan promo ke cabang pilihan serta mempertahankan versi lama", () => {
    const pilot = { ...awal.aturan, cabang_aktif: ["pusat"] };
    expect(aturanUntukCabang(pilot, "pusat")).toBe(pilot);
    expect(aturanUntukCabang(pilot, "timur")).toBe(ATURAN_AWAL);
    expect(aturanUntukCabang({ ...pilot, cabang_aktif: [] }, "pusat")).toBe(ATURAN_AWAL);
    expect(aturanUntukCabang(awal.aturan, "timur")).toBe(awal.aturan);
  });
  it("mengapit tengah malam, termasuk awal hingga sebelum batas akhir di cabang terkait", () => {
    for (const jam of ["22:00", "23:59", "00:00", "01:59"])
      expect(hitungAturanKasir({ ...awal, jam }).promo?.id).toBe("malam");
    for (const jam of ["02:00", "21:59"]) expect(hitungAturanKasir({ ...awal, jam }).promo).toBeUndefined();
    expect(hitungAturanKasir({ ...awal, branch: "lain" }).promo).toBeUndefined();
  });

  it("membagi diskon dan pajak pada item, lalu mengembalikan jumlah yang dibayar", () => {
    const hasil = hitungAturanKasir(awal);
    expect([hasil.diskon, hasil.service, hasil.pb1, hasil.total, hasil.diperoleh]).toEqual([
      7500, 4500, 7200, 79200, 6,
    ]);
    const sisa = sisaPos(
      awal.items.map((it, i) => ({
        hargaSatuan: it.harga,
        qty: it.qty,
        qtyRefund: i === 0 ? 1 : 0,
        pos: hasil.baris[i],
      })),
    );
    expect(sisa.total).toBe(51975);
  });

  it("memenangkan beli dua gratis satu, menjaga diskon manual ketika seri", () => {
    const aturan = {
      ...awal.aturan,
      promo: [malam, { ...malam, id: "gratis", jenis: "beli_gratis" as const }],
    };
    expect(hitungAturanKasir({ ...awal, aturan }).promo?.id).toBe("gratis");
    expect(hitungAturanKasir({ ...awal, aturan, diskonManual: 25000 }).promo).toBeUndefined();
  });
  it("mengikuti pembulatan PB1 satu rupiah untuk tarif pecahan", () => {
    const h = hitungAturanKasir({ ...awal, aturan: ATURAN_AWAL, items: [awal.items[1]], pb1Persen: 1.13 });
    expect(h.pb1).toBe(283);
  });
});

it("poin yang diperoleh dan ditukar tetap tercatat saat saldo tidak berubah, termasuk refund", () => {
  expect(rincianMutasiPoin("penjualan", 2, 2)).toEqual([
    { jenis: "perolehan", perubahan: 2 },
    { jenis: "penukaran", perubahan: -2 },
  ]);
  expect(rincianMutasiPoin("refund", 2, 2)).toEqual([
    { jenis: "refund_perolehan", perubahan: -2 },
    { jenis: "refund_penukaran", perubahan: 2 },
  ]);
  expect(rincianMutasiPoin("refund", 0, 0)).toEqual([]);
  expect(deskripsiMutasiPoin("penjualan").keterangan).toBe("Saldo bersih penjualan");
});
