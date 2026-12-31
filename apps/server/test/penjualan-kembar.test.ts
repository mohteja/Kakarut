import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  bacaJejak,
  isiPesanan,
  JEDA_PUTUSAN_MS,
  PembayaranKembar,
  PORSI_WAJAR_BERULANG,
  pesanKembar,
  sudahDitegaskan,
  takBerbeda,
  wajarBerulang,
  type BarisPesanan,
} from "../src/modules/penjualan/kembar";
import { titipanTahan } from "../src/modules/sync/idempoten";

/**
 * PEMBAYARAN KEMBAR DITAHAN DULU: apa yang dianggap sama, siapa yang tidak
 * ditahan, dan kapan tekanan berikutnya diterima.
 *
 * Yang butuh database (balapan dua kiriman, ledger, `/sync`) dijaga verify-api
 * §380.
 */
const baris = (b: Partial<BarisPesanan> = {}): BarisPesanan => ({
  menuId: "bakso",
  qty: 1,
  isDineIn: true,
  catatan: null,
  addons: [],
  ...b,
});
const addon = (addonId: string, jumlah = 1) => ({ addonId, nama: addonId, jumlah });

describe("isiPesanan: dua pesanan dianggap sama", () => {
  const pesanan = [
    baris({ menuId: "bakso", qty: 2, catatan: "tanpa seledri", addons: [addon("ceker"), addon("telur", 2)] }),
    baris({ menuId: "es-teh" }),
  ];

  it("urutan baris dan urutan add-on tidak ikut dibandingkan", () => {
    const dibalik = [
      baris({ menuId: "es-teh" }),
      baris({ menuId: "bakso", qty: 2, catatan: "  Tanpa  Seledri ", addons: [addon("telur", 2), addon("ceker")] }),
    ];
    expect(isiPesanan(dibalik)).toBe(isiPesanan(pesanan));
  });

  it.each([
    ["porsinya", { qty: 3 }],
    ["menunya", { menuId: "mie" }],
    ["catatannya", { catatan: "pedas" }],
    ["dimakan di tempat atau dibawa pulang", { isDineIn: false }],
    ["add-on-nya", { addons: [addon("ceker")] }],
    ["jumlah add-on-nya", { addons: [addon("ceker"), addon("telur", 1)] }],
  ])("berbeda bila %s lain", (_, ubah) => {
    expect(isiPesanan([{ ...pesanan[0], ...ubah }, pesanan[1]])).not.toBe(isiPesanan(pesanan));
  });

  it("satu baris lebih banyak bukan pesanan yang sama, juga bila menunya sudah ada", () => {
    expect(isiPesanan([...pesanan, baris({ menuId: "es-teh" })])).not.toBe(isiPesanan(pesanan));
  });

  it("porsi pecahan dibandingkan pada dua desimal, seperti kolomnya", () => {
    // Yang tersimpan sudah dibulatkan Postgres; yang baru datang belum.
    expect(isiPesanan([baris({ qty: 0.333 })])).toBe(isiPesanan([baris({ qty: 0.33 })]));
    expect(isiPesanan([baris({ qty: 0.1 + 0.2 })])).toBe(isiPesanan([baris({ qty: 0.3 })]));
  });
});

describe("takBerbeda: nama, WA, dan catatan pesanan", () => {
  it("yang kosong tidak membedakan: isian lembar bayar hilang bersama lembarnya", () => {
    expect(takBerbeda("Budi", null)).toBe(true);
    expect(takBerbeda("  ", "Budi")).toBe(true);
    expect(takBerbeda(null, undefined)).toBe(true);
  });

  it("dua nama yang sama-sama terisi dibandingkan tanpa peduli huruf besar dan spasi", () => {
    expect(takBerbeda("budi  santoso", " Budi Santoso ")).toBe(true);
    expect(takBerbeda("Budi", "Sari")).toBe(false);
  });
});

describe("wajarBerulang: pesanan kecil yang tamunya belum tentu sama", () => {
  const nota = { isDineIn: false, mejaId: null, customerNama: null, customerWa: null };
  const budi = { ...nota, customerNama: "Budi" };

  it("bawa pulang tanpa nama sampai dua porsi tidak ditahan", () => {
    expect(wajarBerulang(nota, nota, 1)).toBe(true);
    expect(wajarBerulang(nota, nota, PORSI_WAJAR_BERULANG)).toBe(true);
    expect(wajarBerulang(nota, nota, PORSI_WAJAR_BERULANG + 1)).toBe(false);
  });

  it.each([
    ["meja makan", { isDineIn: true, mejaId: "meja-19" }],
    ["nama", { customerNama: "Budi" }],
    ["WA", { customerWa: "0812" }],
  ])("satu porsi pun dibandingkan bila %s-nya sama di kedua nota", (_, tamu) => {
    expect(wajarBerulang({ ...nota, ...tamu }, { ...nota, ...tamu }, 1)).toBe(false);
  });

  it("nama yang hanya ada di salah satunya belum berarti orang yang sama", () => {
    // Segelas es teh tanpa nama, lalu segelas lagi atas nama seorang member.
    expect(wajarBerulang(nota, budi, 1)).toBe(true);
    expect(wajarBerulang(budi, nota, 1)).toBe(true);
    // Yang banyak tetap dibandingkan: namanya bisa hilang bersama lembar bayarnya.
    expect(wajarBerulang(budi, nota, 6)).toBe(false);
  });

  it("meja bawa pulang dan nama kosong tidak mengenali siapa pun", () => {
    // Semua pembeli bawa pulang memakai meja yang sama di sana.
    const bawaPulang = { ...nota, mejaId: "take-away" };
    expect(wajarBerulang(bawaPulang, bawaPulang, 1)).toBe(true);
    const spasi = { ...nota, customerNama: "  " };
    expect(wajarBerulang(spasi, spasi, 1)).toBe(true);
  });
});

describe("sudahDitegaskan: tekanan berikutnya diterima", () => {
  const pada = "2026-12-30T07:06:00.000Z";
  const jejak = { sale_id: "nota-1", pada };
  const lewat = (ms: number) => Date.parse(pada) + ms;

  it("hanya sesudah kasir sempat membaca kabarnya", () => {
    expect(sudahDitegaskan(jejak, "nota-1", lewat(300))).toBe(false);
    expect(sudahDitegaskan(jejak, "nota-1", lewat(JEDA_PUTUSAN_MS))).toBe(true);
  });

  it("hanya untuk penjualan yang tadi disebutkan kepadanya", () => {
    expect(sudahDitegaskan(jejak, "nota-2", lewat(60_000))).toBe(false);
    expect(sudahDitegaskan(null, "nota-1", lewat(60_000))).toBe(false);
  });
});

describe("titipan di ledger", () => {
  it("terbaca hanya dari baris yang sedang ditahan", () => {
    const tahan = { sale_id: "nota-1", pada: "2026-12-30T07:06:00.000Z" };
    expect(bacaJejak(titipanTahan({ status: "gagal", hasilJson: { error: "…", tahan } }))).toEqual(tahan);
    expect(titipanTahan({ status: "gagal", hasilJson: { error: "Stok tidak cukup" } })).toBeNull();
    expect(titipanTahan({ status: "gagal", hasilJson: null })).toBeNull();
    // Hasil sukses yang kebetulan membawa kunci bernama sama bukan penahanan.
    expect(titipanTahan({ status: "ok", hasilJson: { tahan } })).toBeNull();
    expect(titipanTahan(undefined)).toBeNull();
  });

  it("titipan yang bentuknya lain diabaikan, bukan dipercaya", () => {
    expect(bacaJejak({ sale_id: 7, pada: null })).toBeNull();
    expect(bacaJejak("nota-1")).toBeNull();
    expect(bacaJejak(null)).toBeNull();
  });
});

describe("yang dibaca kasir", () => {
  const galat = new PembayaranKembar(
    { nomor: "PUSAT-20261230-0008", jam: "14:06" },
    { sale_id: "nota-1", pada: "2026-12-30T07:06:00.000Z" },
  );

  it("menyebut jam dan nomor penjualan yang sudah tercatat", () => {
    expect(galat.message).toContain("pukul 14.06 (PUSAT-20261230-0008)");
    expect(galat.sebab).toBe("penjualan_kembar");
  });

  it("kodenya 400: HP versi lama membuang lembar bayar beserta kuncinya pada 409", () => {
    expect(galat.status).toBe(400);
  });

  it("menyebut tombol yang memang ada di lembar bayar web", () => {
    // HP: "Terima Uang, Simpan & Cetak" (dijaga `bayar_kembar_test.dart`).
    const tombol = /tekan (.+) sekali lagi/.exec(pesanKembar({ nomor: "X", jam: "14:06" }))![1];
    const kasir = readFileSync(
      fileURLToPath(new URL("../../web/src/pages/kasir/KasirPage.tsx", import.meta.url)),
      "utf8",
    );
    expect(kasir).toContain(`/> ${tombol}</>`);
  });
});
