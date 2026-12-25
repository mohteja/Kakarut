import type { OpenBillDetail, OpenBillItemDto } from "@kakarut/shared";
import { describe, expect, it } from "vitest";
import { cocokkanBill, pesananBaruDari } from "../../web/src/lib/bill-tersimpan";

/**
 * JAWABAN OPEN BILL HILANG, LALU PESANANNYA BERUBAH (UAT 2026-12-24, temuan 6).
 *
 * Kunci yang sama memulangkan bill yang tadi tersimpan, dengan isinya yang
 * TADI. Dua kekeliruan yang mungkin, dan keduanya sunyi:
 *
 *  - dinyatakan "sama" padahal berbeda → keranjang dikosongkan, dan tambahan
 *    tamunya tak pernah sampai ke dapur maupun ke tagihan;
 *  - barisnya dipasangkan ke baris yang keliru → catatan atau harga terkunci
 *    pindah ke pesanan orang lain.
 *
 * Putaran utuhnya di `apps/web/e2e/muat-ulang-di-tengah-pesanan.spec.ts`.
 */
const addon = (id: string, jumlah = 1) => ({ addon_id: id, grup_nama: "g", nama: id, harga: 1000, jumlah });
type Isi = { menu: string; qty?: number; catatan?: string; bungkus?: boolean | null; addons?: ReturnType<typeof addon>[] };

const diBill = (id: string, x: Isi, pesanan_status: OpenBillItemDto["pesanan_status"] = "dikerjakan"): OpenBillItemDto => ({
  id, menu_id: x.menu, menu_nama: x.menu, harga_satuan: 9000, qty: x.qty ?? 1,
  dine_in_override: x.bungkus ?? null, catatan: x.catatan ?? null,
  pesanan_status, addons: x.addons ?? [],
});
const diLayar = (key: string, x: Isi): { key: string; billItemId?: string } & ReturnType<typeof isiLayar> => ({ key, ...isiLayar(x) });
const isiLayar = (x: Isi) => ({
  menu: { id: x.menu }, qty: x.qty ?? 1, addons: x.addons ?? [],
  dineInOverride: x.bungkus ?? null, catatan: x.catatan ?? "",
});
/** Baris yang sudah membawa id bill-nya, seperti sesudah bill dibuka. */
const dariBill = (id: string, x: Isi) => ({ ...diLayar(id, x), billItemId: id });
const bill = (items: OpenBillItemDto[], kepala: Partial<OpenBillDetail> = {}): OpenBillDetail => ({
  id: "bill", meja_id: "ta", meja_label: "Kasir & Take Away", nomor_antrean: 7,
  customer_nama: "Budi", customer_wa: null, catatan: null, sidik: "sidik", items, ...kepala,
});
const layar = (cart: ReturnType<typeof diLayar>[], kepala = {}) => ({
  mejaId: "ta", nama: "Budi", wa: "", cart, ...kepala,
});

describe("isinya masih sama → tak ada yang perlu disusulkan", () => {
  it("apa adanya, juga bila urutannya lain dan ketikannya berspasi", () => {
    const h = cocokkanBill(
      layar(
        [diLayar("a", { menu: "soto", catatan: " pedas " }), diLayar("b", { menu: "teh", qty: 2 })],
        { nama: "Budi ", wa: " 0811 " },
      ),
      bill(
        [diBill("2", { menu: "teh", qty: 2 }), diBill("1", { menu: "soto", catatan: "pedas" })],
        { customer_wa: "0811" },
      ),
    );
    expect(h).toMatchObject({ sama: true, perluDilihat: false, tertinggal: [] });
  });

  it.each<[string, Isi, Isi]>([
    ["porsinya", { menu: "soto", qty: 2 }, { menu: "soto" }],
    ["catatannya", { menu: "soto", catatan: "pedas" }, { menu: "soto" }],
    ["catatannya dihapus", { menu: "soto" }, { menu: "soto", catatan: "pedas" }],
    ["dibungkus", { menu: "soto", bungkus: false }, { menu: "soto" }],
  ])("beda %s saja sudah bukan “sama”, tapi barisnya tetap yang itu", (_, kini, tadi) => {
    const h = cocokkanBill(layar([diLayar("a", kini)]), bill([diBill("1", tadi)]));
    expect(h).toMatchObject({ sama: false, perluDilihat: false, tertinggal: [] });
    expect(h.cart).toMatchObject([{ key: "a", billItemId: "1", qty: kini.qty ?? 1, catatan: kini.catatan ?? "" }]);
  });

  it.each([
    ["mejanya", { mejaId: "m4" }],
    ["namanya", { nama: "Budiman" }],
    ["nomornya", { wa: "0811" }],
  ])("beda %s saja juga bukan “sama”", (_, kepala) => {
    const satu = [diLayar("a", { menu: "soto" })];
    expect(cocokkanBill(layar(satu, kepala), bill([diBill("1", { menu: "soto" })])).sama).toBe(false);
  });

  /**
   * Seluruh pasangan keranjang × bill berisi 0–3 baris dari empat ragam baris.
   * "Sama" hanya boleh keluar bila isinya memang sama, dan tak satu baris bill
   * pun boleh hilang dari hitungan: berpasangan, atau dilaporkan tertinggal.
   */
  it("tak pernah menyatakan “sama” untuk isi yang berbeda, dan tak pernah kehilangan baris", () => {
    const RAGAM: Isi[] = [
      { menu: "soto" }, { menu: "soto", qty: 2 }, { menu: "soto", addons: [addon("telur")] }, { menu: "teh" },
    ];
    const daftar: number[][] = [[]];
    for (let mulai = 0, n = 0; n < 3; n++) {
      const akhir = daftar.length;
      for (let i = mulai; i < akhir; i++) RAGAM.forEach((_, r) => daftar.push([...daftar[i], r]));
      mulai = akhir;
    }
    expect(daftar).toHaveLength(1 + 4 + 16 + 64);
    for (const tadi of daftar) {
      for (const kini of daftar) {
        const h = cocokkanBill(
          layar(kini.map((r, i) => diLayar(`k${i}`, RAGAM[r]))),
          bill(tadi.map((r, i) => diBill(`b${i}`, RAGAM[r]))),
        );
        const beda = `bill [${tadi}] layar [${kini}]`;
        expect(h.sama, beda).toBe([...tadi].sort().join() === [...kini].sort().join());
        expect(h.cart.map((l) => l.key), beda).toEqual(kini.map((_, i) => `k${i}`));
        const berpasangan = h.cart.flatMap((l) => ("billItemId" in l ? [l.billItemId] : []));
        expect([...berpasangan, ...h.tertinggal.map((b) => b.id)].sort(), beda).toEqual(tadi.map((_, i) => `b${i}`));
      }
    }
  });
});

describe("yang berubah disusulkan ke baris yang benar", () => {
  it("tambahan: baris lamanya membawa id, harga terkunci, dan status dapurnya; yang baru tidak", () => {
    const h = cocokkanBill(
      layar([diLayar("a", { menu: "soto" }), diLayar("b", { menu: "teh" })]),
      bill([diBill("1", { menu: "soto" })]),
    );
    expect(h).toMatchObject({ sama: false, perluDilihat: false });
    expect(h.cart).toEqual([
      { ...diLayar("a", { menu: "soto" }), billItemId: "1", hargaKunci: 9000, pesananStatus: "dikerjakan" },
      diLayar("b", { menu: "teh" }),
    ]);
  });

  it("menu yang sama dengan add-on lain, atau jumlah add-on lain, adalah baris lain", () => {
    const h = cocokkanBill(
      layar([diLayar("a", { menu: "soto", addons: [addon("telur")] })]),
      bill([diBill("polos", { menu: "soto" }), diBill("telur", { menu: "soto", addons: [addon("telur")] })]),
    );
    expect(h.cart).toMatchObject([{ billItemId: "telur" }]);
    expect(h.tertinggal.map((b) => b.id)).toEqual(["polos"]);
    const dua = cocokkanBill(
      layar([diLayar("a", { menu: "soto", addons: [addon("telur", 2)] })]),
      bill([diBill("telur", { menu: "soto", addons: [addon("telur")] })]),
    );
    expect(dua.cart).toEqual([diLayar("a", { menu: "soto", addons: [addon("telur", 2)] })]);
  });

  it("yang persis sama didahulukan: catatan pesanan QR di meja itu tak tertimpa", () => {
    const h = cocokkanBill(
      layar([diLayar("a", { menu: "soto", catatan: "tanpa sambal" })]),
      bill([diBill("qr", { menu: "soto", catatan: "pedas" }), diBill("kasir", { menu: "soto", catatan: "tanpa sambal" })]),
    );
    expect(h.cart).toMatchObject([{ billItemId: "kasir" }]);
    expect(h.tertinggal.map((b) => b.id)).toEqual(["qr"]);
  });
});

/**
 * Di antara kiriman yang jawabannya hilang dan ulangannya, dapur bisa sudah
 * menutup satu sajian. Porsi yang menempel ke baris itu ikut batal (tak dimasak,
 * tak ditagih) atau ikut selesai (ditagih, tapi dapurnya tak pernah tahu), juga
 * kalau yang ditekan sesudah ini Bayar.
 */
describe.each(["batal", "selesai"] as const)("sajiannya sudah %s di dapur", (status) => {
  const lagi = { menu: "soto", qty: 3, catatan: "pedas" };

  it("porsi tambahannya berdiri sendiri; yang lama tetap sebanyak yang dilihat dapur", () => {
    const h = cocokkanBill(
      layar([diLayar("a", lagi), diLayar("b", { menu: "teh" })]),
      bill([diBill("1", { menu: "soto" }, status), diBill("2", { menu: "teh" })]),
    );
    expect(h).toMatchObject({ sama: false, perluDilihat: false, tertinggal: [] });
    expect(h.cart).toEqual([
      { ...diLayar("1", { ...lagi, qty: 1 }), billItemId: "1", hargaKunci: 9000, pesananStatus: status },
      diLayar("a", { ...lagi, qty: 2 }),
      { ...diLayar("b", { menu: "teh" }), billItemId: "2", hargaKunci: 9000, pesananStatus: "dikerjakan" },
    ]);
  });

  it.each([["sama banyak", 1], ["lebih sedikit", 2]])("PASANGAN: porsinya %s → tak ada pesanan baru", (_, qty) => {
    const h = cocokkanBill(layar([diLayar("a", { menu: "soto" })]), bill([diBill("1", { menu: "soto", qty }, status)]));
    expect(h.cart).toMatchObject([{ key: "a", qty: 1, billItemId: "1", pesananStatus: status }]);
  });
});
it("PASANGAN: baris yang masih dikerjakan membesar di tempat", () => {
  const h = cocokkanBill(layar([diLayar("a", { menu: "soto", qty: 3 })]), bill([diBill("1", { menu: "soto" })]));
  expect(h.cart).toMatchObject([{ key: "a", qty: 3, billItemId: "1" }]);
});

it("porsi pecahan: tambahannya dihitung pada ketelitian yang disimpan server", () => {
  // 0.3 − 0.1 di JavaScript 0.19999999999999998; di struk dan di dapur 0,2.
  const h = cocokkanBill(layar([dariBill("1", { menu: "daging", qty: 0.3 })]), bill([diBill("1", { menu: "daging", qty: 0.1 }, "selesai")]));
  expect(h.cart.map((l) => l.qty)).toEqual([0.1, 0.2]);
});

/**
 * PERBARUI BILL yang jawabannya hilang. Layarnya mengirim "soto ×2" pada baris
 * yang di dapur baru saja selesai; server menyimpannya sebagai dua baris, dan
 * yang kedua belum dikenal layar ini.
 */
describe("porsi tambahannya sudah dipisah server", () => {
  const dipisah = [diBill("1", { menu: "soto" }, "selesai"), diBill("2", { menu: "soto" })];

  it("isinya sama → tak ada yang disusulkan, jadi porsinya tak dobel", () => {
    const h = cocokkanBill(layar([dariBill("1", { menu: "soto", qty: 2 })]), bill(dipisah));
    expect(h).toMatchObject({ sama: true, perluDilihat: false, tertinggal: [] });
    expect(h.cart).toMatchObject([
      { billItemId: "1", qty: 1, pesananStatus: "selesai" },
      { billItemId: "2", qty: 1, pesananStatus: "dikerjakan" },
    ]);
  });

  it("ditambah satu lagi sesudah itu → hanya baris barunya yang naik", () => {
    const h = cocokkanBill(layar([dariBill("1", { menu: "soto", qty: 3 }), diLayar("b", { menu: "teh" })]), bill(dipisah));
    expect(h).toMatchObject({ sama: false, perluDilihat: false, tertinggal: [] });
    expect(h.cart).toMatchObject([{ billItemId: "1", qty: 1 }, { billItemId: "2", qty: 2 }, { key: "b" }]);
    expect(h.cart[2]).not.toHaveProperty("billItemId");
  });

  it("yang kedua pun sudah selesai → satu lagi tetap jadi pesanan baru", () => {
    const h = cocokkanBill(
      layar([dariBill("1", { menu: "soto", qty: 3 })]),
      bill([dipisah[0], diBill("2", { menu: "soto" }, "selesai")]),
    );
    expect(h.cart).toMatchObject([{ billItemId: "1", qty: 1 }, { billItemId: "2", qty: 1 }, { qty: 1 }]);
    expect(h.cart[2]).not.toHaveProperty("billItemId");
    expect(new Set(h.cart.map((l) => l.key)).size).toBe(3);
  });

  /** Perangkat lain bisa menambah menu yang sama di sela itu. Barisnya milik mereka. */
  it("baris perangkat lain tak direbut: yang catatannya lain, atau yang porsinya lain selama ada yang pas", () => {
    const dua = layar([dariBill("1", { menu: "soto", qty: 2 })]);
    const beda = cocokkanBill(dua, bill([dipisah[0], diBill("lain", { menu: "soto", catatan: "pedas" })]));
    expect(beda.cart).toMatchObject([{ billItemId: "1", qty: 1 }, { qty: 1, catatan: "" }]);
    expect(beda.cart[1]).not.toHaveProperty("billItemId");
    expect(beda.tertinggal.map((b) => b.id)).toEqual(["lain"]);

    const pas = cocokkanBill(dua, bill([dipisah[0], diBill("lain", { menu: "soto", qty: 2 }), dipisah[1]]));
    expect(pas.cart).toMatchObject([{ billItemId: "1", qty: 1 }, { billItemId: "2", qty: 1 }]);
    expect(pas.tertinggal.map((b) => b.id)).toEqual(["lain"]);
  });

  it("catatan yang diubah pada sajian yang sudah selesai pun disusulkan", () => {
    const pedas = { menu: "soto", catatan: "pedas" };
    const h = cocokkanBill(layar([dariBill("1", { ...pedas, qty: 2 })]), bill([dipisah[0], diBill("2", pedas)]));
    expect(h.sama).toBe(false);
    expect(h.cart).toMatchObject([{ billItemId: "1", catatan: "pedas" }, { billItemId: "2", catatan: "pedas" }]);
  });
});

/** Id membuatnya menimpa baris lama; harga dan status lama membuat layarnya berbohong. */
it("pesanan baru dari baris tersimpan: catatan, penyajian, dan add-on ikut; id, harga, dan statusnya tidak", () => {
  const isi = { menu: "soto", catatan: "pedas", bungkus: true, addons: [addon("telur")] };
  const lama = { ...dariBill("1", { ...isi, qty: 3 }), hargaKunci: 9000, pesananStatus: "selesai" as const };
  expect(pesananBaruDari(lama, "baru", 1)).toEqual(diLayar("baru", isi));
  expect(lama, "asalnya tak berubah").toMatchObject({ billItemId: "1", hargaKunci: 9000, pesananStatus: "selesai", qty: 3 });
});

it("baris yang membawa id tetap ke barisnya, walau baris lain lebih mirip", () => {
  const h = cocokkanBill(
    layar([dariBill("1", { menu: "soto", catatan: "pedas" }), diLayar("b", { menu: "soto", catatan: "biasa" })]),
    bill([diBill("2", { menu: "soto", catatan: "pedas" }), diBill("1", { menu: "soto", catatan: "biasa" })]),
  );
  expect(h.cart).toMatchObject([{ key: "1", billItemId: "1" }, { key: "b", billItemId: "2" }]);
});

/**
 * Berapa pun dapur sudah menutupnya di sela itu, porsinya tak boleh hilang atau
 * bertambah, dan tak satu pun boleh menumpang di baris yang sudah ditutup.
 */
it("porsi di layar = porsi sesudah dicocokkan, untuk setiap susunan status", () => {
  const STATUS = ["dikerjakan", "selesai", "batal"] as const;
  const susunan: { qty: number; status: (typeof STATUS)[number] }[][] = [[]];
  for (const satu of [...susunan]) for (const qty of [1, 2]) for (const status of STATUS) susunan.push([...satu, { qty, status }]);
  for (const satu of susunan.slice(1, 7)) for (const qty of [1, 2]) for (const status of STATUS) susunan.push([...satu, { qty, status }]);
  expect(susunan).toHaveLength(1 + 6 + 36);
  let dipisah = 0;
  for (const tadi of susunan) {
    for (const kini of [[1], [2], [4], [1, 1], [3, 1], [2, 4]]) {
      for (const berId of [false, true]) {
        if (berId && kini.length > tadi.length) continue;
        const h = cocokkanBill(
          layar(kini.map((qty, i) => (berId ? dariBill(`b${i}`, { menu: "soto", qty }) : diLayar(`k${i}`, { menu: "soto", qty })))),
          bill(tadi.map((b, i) => diBill(`b${i}`, { menu: "soto", qty: b.qty }, b.status))),
        );
        const beda = `bill ${JSON.stringify(tadi)} layar [${kini}] berId ${berId}`;
        const jumlah = (xs: { qty: number }[]) => xs.reduce((a, x) => a + x.qty, 0);
        expect(jumlah(h.cart), beda).toBe(kini.reduce((a, q) => a + q, 0));
        for (const l of h.cart as { qty: number; billItemId?: string }[]) {
          const asal = tadi[Number(l.billItemId?.slice(1))];
          if (asal && asal.status !== "dikerjakan") expect(l.qty, beda).toBeLessThanOrEqual(asal.qty);
        }
        const berpasangan = h.cart.flatMap((l) => l.billItemId ?? []);
        expect([...berpasangan, ...h.tertinggal.map((b) => b.id)].sort(), beda).toEqual(tadi.map((_, i) => `b${i}`));
        expect(new Set(h.cart.map((l) => l.key)).size, beda).toBe(h.cart.length);
        if (h.cart.length > kini.length) dipisah++;
      }
    }
  }
  expect(dipisah, "PREMIS: susunannya memang memuat yang harus dipisah").toBeGreaterThan(50);
});

describe("yang akan hilang atau tertimpa diperlihatkan dulu", () => {
  const soto = [diLayar("a", { menu: "soto" })];
  const billSoto = (kepala = {}) => bill([diBill("1", { menu: "soto" })], kepala);

  it("baris bill yang tak ada di layar", () => {
    const h = cocokkanBill(layar(soto), bill([diBill("1", { menu: "soto" }), diBill("2", { menu: "teh" })]));
    expect(h).toMatchObject({ perluDilihat: true, tertinggal: [{ id: "2" }] });
  });

  it.each([
    ["nama lain", { nama: "Sari" }, {}],
    ["nomor lain", { nama: "", wa: "0822" }, { customer_nama: null, customer_wa: "0811" }],
  ])("tamunya sudah orang lain: %s", (_, kini, tadi) => {
    expect(cocokkanBill(layar(soto, kini), billSoto(tadi)).perluDilihat).toBe(true);
  });

  it.each([
    ["namanya baru sempat diketik", { nama: "Budi" }, { customer_nama: null }],
    ["namanya sengaja dihapus", { nama: "" }, {}],
    ["mejanya diganti", { mejaId: "m4" }, {}],
  ])("%s → bukan tamu lain, langsung disusulkan", (_, kini, tadi) => {
    expect(cocokkanBill(layar(soto, kini), billSoto(tadi))).toMatchObject({ sama: false, perluDilihat: false });
  });
});
