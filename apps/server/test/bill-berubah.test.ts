import type { OpenBillDetail, OpenBillItemDto } from "@kakarut/shared";
import { describe, expect, it } from "vitest";
import { BAGIAN_KEPALA, pesanBillBerubah, susunUlangBill, terimaTersimpan } from "../../web/src/lib/bill-berubah";
import { catatPercobaan, percobaanTersimpan, type KunciBill } from "../../web/src/lib/bill-tersimpan";

/**
 * BILL BERUBAH DI PERANGKAT LAIN SELAGI TERBUKA DI KASIR WEB
 * (UAT 2026-12-24, lanjutan temuan 6).
 *
 * Terukur 26 Des 2026 pada server sungguhan, dua kasir web di satu bill:
 * masing-masing menaikkan porsi sajian yang sama dari 1 ke 2. Dua-duanya
 * dijawab 200 dan bill-nya berisi 2, padahal yang dipesan 3. Sekarang kiriman
 * kedua ditolak 409 `bill_berubah`, dan layarnya disusun ulang di atas isi
 * segar bill itu. Dua kekeliruan yang mungkin di sini sama mahalnya:
 *
 *  - pesanan baru kasir ini ikut terbuang saat layarnya dimuat ulang;
 *  - perubahan perangkat lain tertimpa lagi oleh tekanan berikutnya, kali ini
 *    dengan sidik yang segar, jadi server tak lagi punya alasan menolaknya.
 *
 * Putaran utuhnya, di peramban, di `apps/web/e2e/dua-kasir-satu-bill.spec.ts`.
 */
type Isi = { menu: string; qty?: number; catatan?: string | null; saji?: boolean | null };
type Status = OpenBillItemDto["pesanan_status"];

const diBill = (id: string, x: Isi, pesanan_status: Status = "dikerjakan"): OpenBillItemDto => ({
  id, menu_id: x.menu, menu_nama: `Menu ${x.menu}`, harga_satuan: 9000, qty: x.qty ?? 1,
  dine_in_override: x.saji ?? null, catatan: x.catatan ?? null, pesanan_status, addons: [],
});
/** Baris keranjang dari baris bill, seperti `barisDariBill` di halaman kasir. */
const dariBill = (b: OpenBillItemDto) => ({
  key: b.id, menu: { id: b.menu_id, nama: b.menu_nama }, qty: b.qty, addons: b.addons,
  dineInOverride: b.dine_in_override, catatan: b.catatan ?? "",
  billItemId: b.id as string | undefined, hargaKunci: b.harga_satuan as number | undefined,
  pesananStatus: b.pesanan_status as Status | undefined,
});
type Baris = ReturnType<typeof dariBill>;
/** Pesanan baru yang belum disimpan. */
const baru = (key: string, x: Isi): Baris => ({
  key, menu: { id: x.menu, nama: `Menu ${x.menu}` }, qty: x.qty ?? 1, addons: [],
  dineInOverride: x.saji ?? null, catatan: x.catatan ?? "",
  billItemId: undefined, hargaKunci: undefined, pesananStatus: undefined,
});
const bill = (items: OpenBillItemDto[], kepala: Partial<OpenBillDetail> = {}): OpenBillDetail => ({
  id: "bill", meja_id: "m1", meja_label: "Meja 1", nomor_antrean: null,
  customer_nama: "Budi", customer_wa: null, catatan: null, sidik: "sidik", items, ...kepala,
});
/** Layar yang baru memuat [b], sebelum kasirnya mengubah apa pun. */
const layarDari = (b: OpenBillDetail) => ({
  mejaId: b.meja_id, nama: b.customer_nama ?? "", wa: b.customer_wa ?? "", cart: b.items.map(dariBill),
});
let urut = 0;
const susun = (layar: ReturnType<typeof layarDari>, dasar: OpenBillDetail | null, segar: OpenBillDetail) =>
  susunUlangBill(layar, dasar, segar, { dariBill, kunciBaru: () => `baru-${++urut}` });
/** Ringkas: "porsi menu[ catatan][ #id]"; baris tanpa id = pesanan baru. */
const ringkas = (cart: Baris[]) =>
  cart.map((l) => `${l.qty} ${l.menu.id}${l.catatan ? ` (${l.catatan})` : ""}${l.billItemId ? ` #${l.billItemId}` : ""}`);
const porsi = (cart: Baris[], menu: string) => cart.filter((l) => l.menu.id === menu).reduce((a, l) => a + l.qty, 0);

const AWAL = bill([diBill("a", { menu: "bakso" }), diBill("b", { menu: "teh", qty: 2, catatan: "es sedikit" })]);
const ubah = (b: OpenBillDetail, id: string, isi: Partial<OpenBillItemDto>): OpenBillDetail => ({
  ...b, items: b.items.map((x) => (x.id === id ? { ...x, ...isi } : x)),
});
const naik = (l: ReturnType<typeof layarDari>, key: string, n = 1) => ({
  ...l, cart: l.cart.map((x) => (x.key === key ? { ...x, qty: x.qty + n } : x)),
});

describe("pesanan baru kasir ini tak pernah hilang", () => {
  it("YANG TERUKUR: dua kasir menaikkan porsi yang sama dari 1 ke 2 → 3, bukan 2", () => {
    const h = susun(naik(layarDari(AWAL), "a"), AWAL, ubah(AWAL, "a", { qty: 2 }));
    expect(ringkas(h.cart)).toEqual(["3 bakso #a", "2 teh (es sedikit) #b"]);
    expect(h.tertimpa).toEqual([]);
  });

  it("perangkat lain menambah sajian, kasir ini juga: dua-duanya ada, yang baru tetap di bawah", () => {
    const layar = layarDari(AWAL);
    layar.cart.push(baru("x", { menu: "jeruk" }));
    const segar = bill([...AWAL.items, diBill("c", { menu: "jeruk", catatan: "perangkat lain" })]);
    const h = susun(layar, AWAL, segar);
    expect(ringkas(h.cart)).toEqual(["1 bakso #a", "2 teh (es sedikit) #b", "1 jeruk (perangkat lain) #c", "1 jeruk"]);
    expect(h.cart.map((l) => l.key)).toEqual(["a", "b", "c", "x"]);
    expect(h.tertimpa).toEqual([]);
  });

  it("baris yang belum disimpan tak bergeser dari tempatnya di antara baris bill", () => {
    const layar = layarDari(AWAL);
    layar.cart.splice(1, 0, baru("x", { menu: "bakso", catatan: "tanpa kuah" }));
    const h = susun(layar, AWAL, bill([...AWAL.items, diBill("c", { menu: "jeruk" })]));
    expect(h.cart.map((l) => l.key)).toEqual(["a", "x", "b", "c"]);
  });

  it.each<Status>(["selesai", "batal"])(
    "dapur menandainya %s di sela itu: tambahannya jadi pesanan baru tepat di bawahnya, bukan menumpang",
    (status) => {
      const layar = naik(layarDari(AWAL), "a", 2);
      const h = susun(layar, AWAL, bill([diBill("a", { menu: "bakso" }, status), AWAL.items[1], diBill("c", { menu: "jeruk" })]));
      expect(ringkas(h.cart)).toEqual(["1 bakso #a", "2 bakso", "2 teh (es sedikit) #b", "1 jeruk #c"]);
      const [lama, tambahan] = h.cart;
      expect(lama.pesananStatus).toBe(status);
      // Tanpa id, harga terkunci, dan status: dapur menerimanya sebagai pesanan baru.
      expect(Object.keys(tambahan).filter((k) => ["billItemId", "hargaKunci", "pesananStatus"].includes(k))).toEqual([]);
      expect(tambahan.key).not.toBe("a");
      expect(h.tertimpa).toEqual([]);
    },
  );

  it("dapur memisah sisa porsinya, dan kasir ini menambah satu: empat porsi tetap empat", () => {
    // Selesai di papan hanya menutup porsi yang terlihat di sana; sisanya baris sendiri.
    const dasar = bill([diBill("a", { menu: "bakso", qty: 3 })]);
    const segar = bill([diBill("a", { menu: "bakso", qty: 2 }, "selesai"), diBill("a2", { menu: "bakso" }), diBill("c", { menu: "jeruk" })]);
    const h = susun(naik(layarDari(dasar), "a"), dasar, segar);
    expect(ringkas(h.cart)).toEqual(["2 bakso #a", "1 bakso", "1 bakso #a2", "1 jeruk #c"]);
    expect(porsi(h.cart, "bakso")).toBe(4);
  });

  it("porsi pecahan tak menumbuhkan ekor pembulatan", () => {
    const dasar = bill([diBill("a", { menu: "bakso", qty: 0.1 })]);
    const layar = naik(layarDari(dasar), "a", 0.2);
    const h = susun(layar, dasar, ubah(dasar, "a", { qty: 0.4 }));
    expect(h.cart[0].qty).toBe(0.6);
  });

  it("status, harga terkunci, dan id baris selalu yang segar", () => {
    const h = susun(layarDari(AWAL), AWAL, ubah(AWAL, "a", { pesanan_status: "selesai", harga_satuan: 9500 }));
    expect(h.cart[0]).toMatchObject({ billItemId: "a", pesananStatus: "selesai", hargaKunci: 9500, qty: 1 });
  });
});

describe("isian dipadukan satu per satu", () => {
  const BAKSO = "Menu bakso";
  it.each<[string, string | null, string, string | null, string, string[]]>([
    ["hanya di sana", null, "", "pedas", "pedas", []],
    ["hanya di sini", null, "pedas", null, "pedas", []],
    ["dua-duanya, isinya sama", null, "pedas", "pedas", "pedas", []],
    ["dua-duanya, isinya lain", null, "pedas", "manis", "manis", [BAKSO]],
    ["dihapus di sini, diganti di sana", "pedas", "", "manis", "manis", [BAKSO]],
    ["diganti di sini, dihapus di sana", "pedas", "manis", null, "", [BAKSO]],
    ["spasi yang terketik bukan perubahan", "pedas", " pedas ", "manis", "manis", []],
    ["yang masih diketik di sini tak dirapikan", null, "pedas ", null, "pedas ", []],
  ])("catatan sajian diubah %s", (_, dasar, saya, mereka, hasil, tertimpa) => {
    const d = ubah(AWAL, "a", { catatan: dasar });
    const layar = layarDari(d);
    layar.cart[0].catatan = saya;
    const h = susun(layar, d, ubah(AWAL, "a", { catatan: mereka }));
    expect(h.cart[0].catatan).toBe(hasil);
    expect(h.tertimpa).toEqual(tertimpa);
  });

  it.each<[string, boolean | null, boolean | null, boolean | null, boolean | null, string[]]>([
    ["hanya di sana", null, null, false, false, []],
    ["hanya di sini", null, true, null, true, []],
    ["dua-duanya, sama", null, true, true, true, []],
    ["dua-duanya, lain", null, true, false, false, [BAKSO]],
    ["dikembalikan di sini, diganti di sana", true, null, false, false, [BAKSO]],
  ])("penyajian diubah %s", (_, dasar, saya, mereka, hasil, tertimpa) => {
    const d = ubah(AWAL, "a", { dine_in_override: dasar });
    const layar = layarDari(d);
    layar.cart[0].dineInOverride = saya;
    const h = susun(layar, d, ubah(AWAL, "a", { dine_in_override: mereka }));
    expect(h.cart[0].dineInOverride).toBe(hasil);
    expect(h.tertimpa).toEqual(tertimpa);
  });

  it.each<[string, number, number, number, string[]]>([
    ["di sana tetap", 3, 2, 2, []],
    ["di sana ikut dikurangi sama banyak", 2, 2, 2, []],
    ["di sana malah ditambah", 4, 4, 4, [BAKSO]],
    ["di sana dikurangi lebih banyak", 1, 1, 1, [BAKSO]],
  ])("porsi yang DIKURANGI di sini (3 → 2), %s", (_, mereka, hasil, jumlah, tertimpa) => {
    const d = ubah(AWAL, "a", { qty: 3 });
    const h = susun(naik(layarDari(d), "a", -1), d, ubah(AWAL, "a", { qty: mereka }));
    expect(h.cart[0].qty).toBe(hasil);
    expect(porsi(h.cart, "bakso")).toBe(jumlah);
    expect(h.tertimpa).toEqual(tertimpa);
  });

  it("porsi yang ditambah di sini tetap ikut walau catatannya kalah", () => {
    const layar = naik(layarDari(AWAL), "a");
    layar.cart[0].catatan = "pedas";
    const h = susun(layar, AWAL, ubah(AWAL, "a", { qty: 4, catatan: "manis" }));
    expect(ringkas(h.cart)[0]).toBe("5 bakso (manis) #a");
    expect(h.tertimpa).toEqual([BAKSO]);
  });

  it.each<[string, Partial<OpenBillDetail>, object, Partial<OpenBillDetail>, object, string[]]>([
    ["meja dipindah di sana", {}, {}, { meja_id: "m2" }, { mejaId: "m2" }, []],
    ["meja dipindah di sini", {}, { mejaId: "m3" }, {}, { mejaId: "m3" }, []],
    ["meja dipindah di dua tempat", {}, { mejaId: "m3" }, { meja_id: "m2" }, { mejaId: "m2" }, [BAGIAN_KEPALA.meja]],
    ["nama diganti di sana", {}, {}, { customer_nama: "Bu Sari" }, { nama: "Bu Sari" }, []],
    ["nama diganti di sini", {}, { nama: "Pak Budi " }, {}, { nama: "Pak Budi " }, []],
    ["nama diganti di dua tempat", {}, { nama: "Pak Budi" }, { customer_nama: "Bu Sari" }, { nama: "Bu Sari" }, [BAGIAN_KEPALA.nama]],
    ["nama dihapus di sana", {}, {}, { customer_nama: null }, { nama: "" }, []],
    ["nomor diisi di sana", {}, {}, { customer_wa: "0812" }, { wa: "0812" }, []],
    ["nomor diisi di sini", {}, { wa: "0811" }, {}, { wa: "0811" }, []],
    ["nomor diisi di dua tempat", {}, { wa: "0811" }, { customer_wa: "0812" }, { wa: "0812" }, [BAGIAN_KEPALA.wa]],
    ["nomor yang sama diisi di dua tempat", {}, { wa: "0812 " }, { customer_wa: "0812" }, { wa: "0812" }, []],
  ])("kepala bill: %s", (_, dasar, saya, mereka, hasil, tertimpa) => {
    const d = bill(AWAL.items, dasar);
    const h = susun({ ...layarDari(d), ...saya }, d, bill(AWAL.items, { ...dasar, ...mereka }));
    expect(h).toMatchObject(hasil);
    expect(h.tertimpa).toEqual(tertimpa);
  });

  it("tiap bagian disebut sekali, sajian dulu lalu kepala bill", () => {
    const layar = { ...layarDari(AWAL), nama: "Pak Budi", wa: "0811" };
    layar.cart[0] = { ...layar.cart[0], catatan: "pedas", dineInOverride: true };
    layar.cart[1] = { ...layar.cart[1], catatan: "tanpa es" };
    let segar = ubah(AWAL, "a", { catatan: "manis", dine_in_override: false });
    segar = { ...ubah(segar, "b", { catatan: "es banyak" }), customer_nama: "Bu Sari", customer_wa: "0812" };
    expect(susun(layar, AWAL, segar).tertimpa).toEqual([BAKSO, "Menu teh", BAGIAN_KEPALA.nama, BAGIAN_KEPALA.wa]);
  });
});

describe("tanpa pegangan (keranjang titipan versi lama)", () => {
  it("yang berbeda dianggap perubahan kasir ini, dan pesanan QR yang baru masuk ikut tampil", () => {
    const layar = { ...naik(layarDari(AWAL), "a"), nama: "Pak Budi" };
    layar.cart[1] = { ...layar.cart[1], catatan: "tanpa es" };
    layar.cart.push(baru("x", { menu: "jeruk" }));
    const h = susun(layar, null, bill([...AWAL.items, diBill("qr", { menu: "nasi" })]));
    expect(ringkas(h.cart)).toEqual(["2 bakso #a", "2 teh (tanpa es) #b", "1 nasi #qr", "1 jeruk"]);
    expect(h).toMatchObject({ nama: "Pak Budi", mejaId: "m1", tertimpa: [] });
  });
});

describe("pegangan layar yang keliru tak menjatuhkan apa pun", () => {
  it("baris yang tak ada lagi di bill dilepas; porsi tambahannya tetap jadi pesanan baru", () => {
    const layar = naik(layarDari(AWAL), "a");
    const h = susun(layar, AWAL, bill([AWAL.items[1]]));
    expect(ringkas(h.cart)).toEqual(["1 bakso", "2 teh (es sedikit) #b"]);
    expect(h.tertimpa).toEqual([]);
  });

  it("…dan catatan yang sempat diubah di sana disebut", () => {
    const layar = layarDari(AWAL);
    layar.cart[0].catatan = "pedas";
    const h = susun(layar, AWAL, bill([AWAL.items[1]]));
    expect(ringkas(h.cart)).toEqual(["2 teh (es sedikit) #b"]);
    expect(h.tertimpa).toEqual(["Menu bakso"]);
  });

  it("baris yang tak dikenal dasarnya dianggap perubahan kasir ini", () => {
    const layar = layarDari(bill([...AWAL.items, diBill("c", { menu: "jeruk", qty: 2, catatan: "dingin" })]));
    const h = susun(layar, AWAL, bill([...AWAL.items, diBill("c", { menu: "jeruk" })]));
    expect(ringkas(h.cart)).toEqual(["1 bakso #a", "2 teh (es sedikit) #b", "2 jeruk (dingin) #c"]);
    expect(h.tertimpa).toEqual([]);
  });
});

/**
 * Seluruh gabungan: tiga hal yang bisa dilakukan kasir ini × lima yang bisa
 * terjadi di sana. Yang dijaga bukan satu hasil, melainkan janji-janjinya:
 * tak satu porsi pun hilang atau dobel, tiap baris bill tampil tepat sekali,
 * dan yang tertimpa selalu disebut.
 */
describe("seluruh gabungan perubahan di sini dan di sana", () => {
  const DI_SINI = ["naikkan bakso", "ganti catatan teh", "tambah jeruk"] as const;
  const DI_SANA = ["naikkan bakso", "ganti catatan teh", "tambah jeruk", "bakso selesai", "pindah meja"] as const;
  const himpunan = <T,>(xs: readonly T[]) =>
    Array.from({ length: 1 << xs.length }, (_, m) => xs.filter((_, i) => m & (1 << i)));

  it(`${1 << DI_SINI.length} × ${1 << DI_SANA.length} gabungan`, () => {
    let diperiksa = 0;
    for (const sini of himpunan(DI_SINI)) {
      for (const sana of himpunan(DI_SANA)) {
        let layar = layarDari(AWAL);
        if (sini.includes("naikkan bakso")) layar = naik(layar, "a");
        if (sini.includes("ganti catatan teh")) layar.cart[1] = { ...layar.cart[1], catatan: "tanpa es" };
        if (sini.includes("tambah jeruk")) layar.cart.push(baru("x", { menu: "jeruk" }));
        let segar = AWAL;
        if (sana.includes("naikkan bakso")) segar = ubah(segar, "a", { qty: 2 });
        if (sana.includes("ganti catatan teh")) segar = ubah(segar, "b", { catatan: "es banyak" });
        if (sana.includes("tambah jeruk")) segar = { ...segar, items: [...segar.items, diBill("c", { menu: "jeruk" })] };
        if (sana.includes("bakso selesai")) segar = ubah(segar, "a", { pesanan_status: "selesai" });
        if (sana.includes("pindah meja")) segar = { ...segar, meja_id: "m2" };

        const h = susun(layar, AWAL, segar);
        const apa = `di sini [${sini}] di sana [${sana}]`;
        const porsiSegar = (menu: string) => segar.items.filter((b) => b.menu_id === menu).reduce((a, b) => a + b.qty, 0);
        expect(porsi(h.cart, "bakso"), apa).toBe(porsiSegar("bakso") + (sini.includes("naikkan bakso") ? 1 : 0));
        expect(porsi(h.cart, "teh"), apa).toBe(2);
        expect(porsi(h.cart, "jeruk"), apa).toBe(porsiSegar("jeruk") + (sini.includes("tambah jeruk") ? 1 : 0));
        // Tiap baris bill tampil tepat sekali, dengan status segarnya.
        expect(h.cart.flatMap((l) => (l.billItemId ? [l.billItemId] : [])), apa).toEqual(segar.items.map((b) => b.id));
        for (const b of segar.items) {
          expect(h.cart.find((l) => l.billItemId === b.id)?.pesananStatus, apa).toBe(b.pesanan_status);
        }
        // Tak ada porsi yang menumpang di baris yang sudah ditutup dapur.
        const bakso = h.cart.find((l) => l.billItemId === "a")!;
        if (sana.includes("bakso selesai")) expect(bakso.qty, apa).toBe(porsiSegar("bakso"));
        // Catatan: milik sana bila sana mengubahnya; kalau tidak, milik sini.
        const teh = h.cart.find((l) => l.billItemId === "b")!;
        expect(teh.catatan, apa).toBe(
          sana.includes("ganti catatan teh") ? "es banyak" : sini.includes("ganti catatan teh") ? "tanpa es" : "es sedikit",
        );
        expect(h.tertimpa, apa).toEqual(
          sini.includes("ganti catatan teh") && sana.includes("ganti catatan teh") ? ["Menu teh"] : [],
        );
        expect(h.mejaId, apa).toBe(segar.meja_id);
        expect(h.nama, apa).toBe("Budi");
        diperiksa++;
      }
    }
    expect(diperiksa).toBe(8 * 32);
  });
});

/**
 * JAWABAN SIMPANANNYA HILANG, lalu kasir lain mengubah bill-nya sebelum tombolnya
 * ditekan lagi. Layar dan bill saja tak cukup untuk membedakan "tamuku menambah
 * satu" dari "di sana ditambah satu"; pembandingnya isi yang tadi tersimpan.
 */
describe("simpanan yang jawabannya hilang ternyata tersimpan", () => {
  type Layar = ReturnType<typeof layarDari>;
  const kosongJadiNull = (x: string) => x.trim() || null;
  let nomor = 0;
  /** `PUT /open-bill/:id` secukupnya: tambahan pada sajian yang sudah ditutup dapur jadi baris sendiri. */
  const simpan = (b: OpenBillDetail, l: Layar): OpenBillDetail => ({
    ...b,
    meja_id: l.mejaId, customer_nama: kosongJadiNull(l.nama), customer_wa: kosongJadiNull(l.wa),
    items: [
      ...b.items.flatMap((x) => {
        const y = l.cart.find((c) => c.billItemId === x.id);
        if (!y) throw new Error(`baris ${x.id} hilang dari kiriman`);
        const isi = { ...x, catatan: kosongJadiNull(y.catatan), dine_in_override: y.dineInOverride };
        if (x.pesanan_status === "dikerjakan" || y.qty <= x.qty) return [{ ...isi, qty: y.qty }];
        return [isi, { ...isi, id: `r${++nomor}`, qty: y.qty - x.qty, pesanan_status: "dikerjakan" as const }];
      }),
      ...l.cart.filter((c) => !c.billItemId).map((c) =>
        diBill(`r${++nomor}`, { menu: c.menu.id, qty: c.qty, catatan: kosongJadiNull(c.catatan), saji: c.dineInOverride })),
    ],
  });
  const terima = (layar: Layar, terkirim: Layar | undefined, segar: OpenBillDetail) =>
    terimaTersimpan(layar, terkirim, segar, { dariBill, kunciBaru: () => `baru-${++urut}` });
  const satu = bill([diBill("a", { menu: "bakso" })]);

  it("YANG TERUKUR: 1 → 2 tersimpan, di sana jadi 3, di sini ditambah satu lagi → 4, bukan 3", () => {
    const terkirim = naik(layarDari(satu), "a");
    const segar = ubah(simpan(satu, terkirim), "a", { qty: 3 });
    const h = terima(naik(terkirim, "a"), terkirim, segar);
    expect(ringkas(h.cart)).toEqual(["4 bakso #a"]);
    expect(h).toMatchObject({ diubahDiSana: true, takDiLayar: false, tertimpa: [] });
  });

  it("layarnya tak berubah sejak itu: isi di sana yang dipakai, dan kasir tak diminta mengurangi porsi orang lain", () => {
    const terkirim = naik(layarDari(satu), "a");
    const h = terima(terkirim, terkirim, ubah(simpan(satu, terkirim), "a", { qty: 3, catatan: "tanpa es" }));
    expect(ringkas(h.cart)).toEqual(["3 bakso (tanpa es) #a"]);
    expect(h).toMatchObject({ diubahDiSana: true, takDiLayar: false, tertimpa: [] });
  });

  it("tak ada yang mengubahnya: tambahan sesudahnya saja yang belum tersimpan", () => {
    const terkirim = naik(layarDari(satu), "a");
    terkirim.cart.push(baru("x", { menu: "teh" }));
    const kini = naik(naik(terkirim, "a"), "x", 2);
    const segar = simpan(satu, terkirim);
    const h = terima(kini, terkirim, segar);
    expect(ringkas(h.cart)).toEqual(["3 bakso #a", `3 teh #${segar.items[1].id}`]);
    expect(h).toMatchObject({ diubahDiSana: false, takDiLayar: false, tertimpa: [] });
  });

  it("bill BARU: menu yang sama sudah ditambah di sana, dan nama tamunya diisi di sana", () => {
    const terkirim: Layar = { mejaId: "m1", nama: "", wa: "", cart: [baru("x", { menu: "bakso" })] };
    const segar = simpan({ ...bill([]), customer_nama: null }, terkirim);
    const id = segar.items[0].id;
    const h = terima(naik(terkirim, "x"), terkirim, { ...ubah(segar, id, { qty: 2 }), customer_nama: "Bu Sari" });
    expect(ringkas(h.cart)).toEqual([`3 bakso #${id}`]);
    expect(h).toMatchObject({ nama: "Bu Sari", diubahDiSana: true, takDiLayar: false });
  });

  it("dihapus dari layar sesudah itu, padahal telanjur masuk dapur: tampil lagi, tak hilang diam-diam", () => {
    const terkirim = layarDari(satu);
    terkirim.cart.push(baru("x", { menu: "teh" }));
    const segar = simpan(satu, terkirim);
    const h = terima({ ...terkirim, cart: terkirim.cart.slice(0, 1) }, terkirim, segar);
    expect(ringkas(h.cart)).toEqual(["1 bakso #a", `1 teh #${segar.items[1].id}`]);
    expect(h).toMatchObject({ diubahDiSana: false, takDiLayar: true });
  });

  it("porsi tambahannya sudah jadi baris sendiri, lalu catatannya diganti di sana: tak terhitung dua kali", () => {
    const selesai = ubah(satu, "a", { pesanan_status: "selesai" });
    const terkirim = naik(layarDari(satu), "a");
    const tersimpan = simpan(selesai, terkirim);
    const sisa = tersimpan.items[1].id;
    const h = terima(naik(terkirim, "a"), terkirim, ubah(tersimpan, sisa, { catatan: "pedas" }));
    expect(ringkas(h.cart)).toEqual(["1 bakso #a", `2 bakso (pedas) #${sisa}`]);
    expect(h).toMatchObject({ diubahDiSana: true, takDiLayar: false, tertimpa: [] });
  });

  it.each<[string, number, string[], boolean]>([
    ["sebagian dari yang ditambah: tetap minta izin seperti biasa", 3, ["1 bakso #a", "2 bakso #S"], false],
    ["seluruh yang ditambah: barisnya tampil lagi, sebab dapur sudah memasaknya", 1, ["1 bakso #a", "3 bakso #S"], true],
  ])("porsinya dikurangi lagi sesudah itu, %s", (_, qty, isi, takDiLayar) => {
    const terkirim = naik(layarDari(satu), "a", 3);
    const segar = simpan(ubah(satu, "a", { pesanan_status: "selesai" }), terkirim);
    const h = terima({ ...terkirim, cart: [{ ...terkirim.cart[0], qty }] }, terkirim, segar);
    expect(ringkas(h.cart)).toEqual(isi.map((x) => x.replace("#S", `#${segar.items[1].id}`)));
    expect(h.takDiLayar).toBe(takDiLayar);
  });

  it("tanpa catatan percobaannya (titipan versi lama): semua bedanya dianggap perubahan kasir ini", () => {
    const terkirim = naik(layarDari(satu), "a");
    const segar = bill([...simpan(satu, terkirim).items, diBill("q", { menu: "teh" })]);
    const h = terima(naik(terkirim, "a"), undefined, segar);
    expect(ringkas(h.cart)).toEqual(["3 bakso #a", "1 teh #q"]);
    expect(h).toMatchObject({ diubahDiSana: false, takDiLayar: true, tertimpa: [] });
  });

  /**
   * Seluruh gabungan: apa yang dikerjakan dapur sebelum simpanannya sampai, apa
   * yang tersimpan, apa yang diubah di sana sesudahnya, dan apa yang diubah di
   * layar ini sesudahnya. Layar hasilnya lalu disimpan sungguhan. Porsi tiap
   * menu harus persis yang ada di bill ditambah pesanan yang belum terkirim.
   */
  const kasus = <K extends string>(...k: K[]) =>
    Array.from({ length: 1 << k.length }, (_, n) => new Set(k.filter((_, i) => n & (1 << i))));
  const DIKIRIM = kasus("naik", "menu baru", "catatan");
  const DI_SANA = kasus("naik", "menu sama", "catatan", "dapur selesai", "nama");
  const SESUDAH = kasus("naik", "naik menu baru", "hapus menu baru", "menu lain", "catatan");
  const DAPUR: (Status | null)[] = [null, "selesai", "batal"];

  // Satu tes per keadaan dapur, bukan satu untuk semuanya: 24.576 gabungan makan
  // 2–4 detik di CI, terlalu dekat dengan batas 5 detik per tes.
  it.each(DAPUR)(`dapur %s: ${DIKIRIM.length} × ${DI_SANA.length} × ${SESUDAH.length} gabungan`, (dapur) => {
    const jumlah = (xs: { qty: number }[]) => xs.reduce((a, x) => a + x.qty, 0);
    const diMenu = (b: OpenBillDetail, menu: string) => jumlah(b.items.filter((x) => x.menu_id === menu));
    for (const kirim of DIKIRIM) for (const sana of DI_SANA) for (const lalu of SESUDAH) {
      const nama = JSON.stringify([dapur, [...kirim], [...sana], [...lalu]]);
      let terkirim = layarDari(AWAL);
      if (kirim.has("naik")) terkirim = naik(terkirim, "a");
      if (kirim.has("catatan")) terkirim.cart[1] = { ...terkirim.cart[1], catatan: "tanpa es" };
      if (kirim.has("menu baru")) terkirim.cart.push(baru("x", { menu: "jeruk" }));

      let segar = simpan(dapur ? ubah(AWAL, "a", { pesanan_status: dapur }) : AWAL, terkirim);
      // Baris bakso yang masih bisa ditambah di sana: yang terakhir.
      const bakso = segar.items.filter((x) => x.menu_id === "bakso").at(-1)!;
      if (sana.has("naik") && bakso.pesanan_status === "dikerjakan") segar = ubah(segar, bakso.id, { qty: bakso.qty + 1 });
      if (sana.has("menu sama")) segar = bill([...segar.items, diBill(`r${++nomor}`, { menu: "jeruk", catatan: "lain" })]);
      if (sana.has("catatan")) segar = ubah(segar, "b", { catatan: "di sana" });
      if (sana.has("dapur selesai")) segar = ubah(segar, bakso.id, { pesanan_status: "selesai" });
      if (sana.has("nama")) segar = { ...segar, customer_nama: "Bu Sari" };

      let kini = terkirim;
      const punyaX = kirim.has("menu baru");
      if (lalu.has("naik")) kini = naik(kini, "a");
      if (lalu.has("naik menu baru")) kini = naik(kini, "x");
      if (lalu.has("hapus menu baru")) kini = { ...kini, cart: kini.cart.filter((l) => l.key !== "x") };
      if (lalu.has("menu lain")) kini = { ...kini, cart: [...kini.cart, baru("y", { menu: "kopi" })] };
      if (lalu.has("catatan")) kini = { ...kini, cart: kini.cart.map((l) => (l.key === "b" ? { ...l, catatan: "kini" } : l)) };

      const h = terima(kini, terkirim, segar);
      expect(h.cart.flatMap((l) => l.billItemId ?? []).sort(), `tiap baris bill sekali: ${nama}`)
        .toEqual(segar.items.map((x) => x.id).sort());
      expect(new Set(h.cart.map((l) => l.key)).size, `kunci kembar: ${nama}`).toBe(h.cart.length);

      const akhir = simpan(segar, h);
      const tambahX = punyaX && lalu.has("naik menu baru") && !lalu.has("hapus menu baru") ? 1 : 0;
      expect(
        ["bakso", "teh", "jeruk", "kopi"].map((m) => diMenu(akhir, m) - diMenu(segar, m)),
        `yang belum terkirim, dan hanya itu: ${nama}`,
      ).toEqual([lalu.has("naik") ? 1 : 0, 0, tambahX, lalu.has("menu lain") ? 1 : 0]);
      expect(akhir.customer_nama, nama).toBe(sana.has("nama") ? "Bu Sari" : "Budi");

      const disana = sana.has("catatan") ? "di sana" : null;
      expect(akhir.items.find((x) => x.id === "b")!.catatan, `catatan: ${nama}`)
        .toBe(disana ?? (lalu.has("catatan") ? "kini" : kirim.has("catatan") ? "tanpa es" : "es sedikit"));
      expect(h.tertimpa, `yang kalah disebut: ${nama}`).toEqual(disana && lalu.has("catatan") ? ["Menu teh"] : []);

      const diubah = sana.has("menu sama") || sana.has("catatan") || sana.has("nama") ||
        (sana.has("naik") && bakso.pesanan_status === "dikerjakan");
      expect(h.diubahDiSana, `diubah di sana: ${nama}`).toBe(diubah);
      expect(h.takDiLayar, `tak di layar: ${nama}`)
        .toBe(sana.has("menu sama") || (punyaX && lalu.has("hapus menu baru")));
    }
  });
});

describe("nomor percobaan menyimpan", () => {
  const layar = (...kunci: string[]) => ({
    mejaId: null, nama: "", wa: "", cart: kunci.map((k) => baru(k, { menu: "bakso" })),
  });
  const jawab = (n?: string) => bill([], n === undefined ? {} : { kiriman_tersimpan: n });

  it("percobaan pesanan yang sama sekunci, dan jawabannya menemukan isi yang tersimpan", () => {
    const satu = catatPercobaan(null, layar("a"));
    const dua = catatPercobaan(satu, layar("a", "b"));
    expect(dua.ref).toBe(satu.ref);
    expect(percobaanTersimpan(dua, jawab("1"))).toEqual(layar("a"));
    expect(percobaanTersimpan(dua, jawab("2"))).toEqual(layar("a", "b"));
  });

  it("ditekan lagi tanpa mengubah apa pun: percobaan yang sama, daftarnya tak memanjang", () => {
    const l = layar("a");
    const satu = catatPercobaan(null, l);
    expect(catatPercobaan(satu, { ...l })).toEqual(satu);
    // Satu isian saja berbeda sudah percobaan lain.
    for (const lain of [{ cart: [...l.cart] }, { mejaId: "m1" }, { nama: "Budi" }, { wa: "0812" }]) {
      expect(catatPercobaan(satu, { ...l, ...lain }).percobaan, JSON.stringify(lain)).toHaveLength(2);
    }
  });

  it("pesanan lain berkunci lain, dan daftarnya mulai lagi dari satu", () => {
    const satu = catatPercobaan(null, layar("a"));
    const lain = catatPercobaan(satu, layar("z"));
    expect(lain.ref).not.toBe(satu.ref);
    expect(lain.percobaan).toEqual([layar("z")]);
  });

  it("ikut titipan; titipan versi lama tak membawa daftarnya", () => {
    const titipan = JSON.parse(JSON.stringify(catatPercobaan(null, layar("a")))) as KunciBill<Baris>;
    expect(catatPercobaan(titipan, layar("a")).percobaan).toHaveLength(2);
    const lama = { ref: titipan.ref, tanda: titipan.tanda } as KunciBill<Baris>;
    expect(catatPercobaan(lama, layar("a"))).toMatchObject({ ref: titipan.ref, percobaan: [{}] });
  });

  it.each([undefined, "", "9", "apa"])("jawaban yang tak menyebut percobaannya (%s) → tak ditebak", (n) => {
    expect(percobaanTersimpan(catatPercobaan(null, layar("a")), jawab(n))).toBeUndefined();
    expect(percobaanTersimpan(null, jawab(n))).toBeUndefined();
  });
});

describe("kalimat untuk kasirnya", () => {
  const AWALAN = "Bill ini berubah di perangkat lain. Isinya sudah dimuat ulang dan pesanan baru Anda tetap ada.";
  it("tak ada yang tertimpa: cukup diperiksa lalu ditekan lagi", () => {
    expect(pesanBillBerubah([], "tekan Perbarui Bill")).toBe(`${AWALAN} Periksa, lalu tekan Perbarui Bill lagi.`);
  });

  it.each([
    [["Bakso Polos"], "Bakso Polos"],
    [["Bakso Polos", "nama tamu"], "Bakso Polos dan nama tamu"],
    [["Bakso Polos", "Es Teh", "meja"], "Bakso Polos, Es Teh, dan meja"],
  ])("yang tertimpa disebut satu per satu: %j", (tertimpa, sebutan) => {
    expect(pesanBillBerubah(tertimpa, "tekan Perbarui Bill")).toBe(
      `${AWALAN} Perubahan Anda pada ${sebutan} tidak dipakai karena bagian itu juga diubah di sana. ` +
        "Periksa lagi, lalu tekan Perbarui Bill.",
    );
  });
});
