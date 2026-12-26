import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { type BarisSidik, isiSidikBill, type KepalaSidik, sidikBill } from "../src/modules/open-bill/sidik";

/**
 * SIDIK ISI BILL (UAT 2026-12-24, lanjutan temuan 6).
 *
 * Terukur pada server sungguhan 2026-12-26: perangkat lain menambah 1 Bakso
 * "pedas" ke sebuah bill, lalu HP yang layarnya belum memuat ulang menambah
 * 1 Bakso juga. Jawabannya 200, dan bill-nya berisi SATU Bakso tanpa catatan.
 * Catatan sajian dan nama tamu yang baru diganti di sana pun kembali ke isi
 * lamanya, sama senyapnya.
 *
 * Sidik inilah yang membuat simpanan itu ditolak. Dua kekeliruannya sama
 * mahalnya:
 *
 *  - tak berubah padahal isinya berubah → simpanan basi lolos lagi;
 *  - berubah padahal tak ada yang akan tertimpa → kasir ditolak tiap kali dapur
 *    menekan Selesai, dan tombol simpannya jadi tak bisa dipercaya.
 *
 * Putaran utuhnya, lewat HTTP, di `scripts/verify-api.sh` §378.
 */
const kepala = (ubah: Partial<KepalaSidik> = {}): KepalaSidik => ({
  mejaId: "meja-1", customerNama: "Budi", customerWa: null, catatan: null, ...ubah,
});
type Baris = BarisSidik & { pesananStatus?: string };
const baris = (id: string, ubah: Partial<Baris> = {}): Baris => ({
  id, qty: "1.000", catatan: null, dineInOverride: null, sisaDariId: null, ...ubah,
});
const sidik = (b: Baris[], k: Partial<KepalaSidik> = {}) => sidikBill(kepala(k), b);

const AWAL = [baris("teh"), baris("bakso", { qty: "3.000", catatan: "pedas" })];

describe("bentuknya", () => {
  it("buram, pendek, dan sama untuk isi yang sama", () => {
    expect(sidik(AWAL)).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(sidik(AWAL)).toBe(sidik(AWAL.map((b) => ({ ...b }))));
  });

  it("isinya terbaca: kepala bill, lalu tiap baris asal dengan porsinya", () => {
    expect(JSON.parse(isiSidikBill(kepala(), AWAL))).toEqual([
      "meja-1", "Budi", "", "",
      [
        ["bakso", [['["pedas",null]', 3000]]],
        ["teh", [['["",null]', 1000]]],
      ],
    ]);
  });
});

describe("berubah bila yang akan TERTIMPA berubah", () => {
  const lain = (nama: string, b: Baris[], k: Partial<KepalaSidik> = {}) =>
    it(nama, () => expect(sidik(b, k)).not.toBe(sidik(AWAL)));

  lain("perangkat lain menambah sajian", [...AWAL, baris("bakso-2", { catatan: "pedas" })]);
  lain("porsinya ditambah", [AWAL[0], { ...AWAL[1], qty: "4.000" }]);
  lain("catatan sajiannya diganti", [AWAL[0], { ...AWAL[1], catatan: "tidak pedas" }]);
  lain("catatan sajiannya dihapus", [AWAL[0], { ...AWAL[1], catatan: null }]);
  lain("sajiannya dibungkus", [{ ...AWAL[0], dineInOverride: false }, AWAL[1]]);
  lain("sajiannya dijadikan makan di tempat", [{ ...AWAL[0], dineInOverride: true }, AWAL[1]]);
  lain("bill-nya dipindah meja", AWAL, { mejaId: "meja-2" });
  lain("bill-nya dilepas dari meja", AWAL, { mejaId: null });
  lain("nama tamunya diganti", AWAL, { customerNama: "Bu Sari" });
  lain("nomor WA-nya diisi", AWAL, { customerWa: "0812" });
  lain("catatan bill-nya diisi", AWAL, { catatan: "tamu alergi udang" });

  it("catatan yang pindah ke sajian lain bukan isi yang sama", () => {
    const tukar = [{ ...AWAL[0], catatan: "pedas" }, { ...AWAL[1], catatan: null }];
    expect(sidik(tukar)).not.toBe(sidik(AWAL));
  });

  it("dibungkus dan makan di tempat tak tertukar dengan 'ikut bill-nya'", () => {
    const tiga = [null, true, false].map((o) => sidik([baris("teh", { dineInOverride: o })]));
    expect(new Set(tiga).size).toBe(3);
  });
});

describe("TIDAK berubah bila tak ada yang akan tertimpa", () => {
  it("dapur menandai sajian: status bukan bagian dari sidik", () => {
    const ditandai = AWAL.map((b) => ({ ...b, pesananStatus: "selesai" }));
    expect(sidik(ditandai)).toBe(sidik(AWAL));
  });

  it("dapur memisah porsi yang belum terlihat: tiga porsi tetap tiga porsi", () => {
    // Selesai di papan hanya menutup porsi yang terlihat di sana; sisanya jadi
    // baris sendiri. Layar kasir yang masih menampilkan satu baris tetap sah.
    const dipisah = [
      AWAL[0],
      { ...AWAL[1], qty: "2.000" },
      baris("bakso-sisa", { catatan: "pedas", sisaDariId: "bakso" }),
    ];
    expect(sidik(dipisah)).toBe(sidik(AWAL));
  });

  it("dipisah dua kali, berantai", () => {
    const berantai = [
      AWAL[0],
      { ...AWAL[1], qty: "1.000" },
      baris("sisa-1", { catatan: "pedas", sisaDariId: "bakso" }),
      baris("sisa-2", { catatan: "pedas", sisaDariId: "sisa-1" }),
    ];
    expect(sidik(berantai)).toBe(sidik(AWAL));
  });

  it("…tapi sisa yang catatannya lalu diganti kasir lain tetap terbaca berubah", () => {
    const diganti = [
      AWAL[0],
      { ...AWAL[1], qty: "2.000" },
      baris("bakso-sisa", { catatan: "tidak pedas", sisaDariId: "bakso" }),
    ];
    expect(sidik(diganti)).not.toBe(sidik(AWAL));
  });

  it("urutan baris dari database bukan janji", () => {
    expect(sidik([...AWAL].reverse())).toBe(sidik(AWAL));
  });

  it("catatan kosong dan tanpa catatan itu sama", () => {
    expect(sidik([baris("teh", { catatan: "" })])).toBe(sidik([baris("teh")]));
    expect(sidik(AWAL, { customerWa: "" })).toBe(sidik(AWAL));
  });

  it("porsi pecahan dijumlah tanpa galat pembulatan", () => {
    // 0,1 + 0,2 bukan 0,3 dalam bilangan biner; sidiknya tak boleh ikut keliru.
    const pecah = [baris("gula", { qty: "0.100" }), baris("gula-sisa", { qty: "0.200", sisaDariId: "gula" })];
    expect(sidik(pecah)).toBe(sidik([baris("gula", { qty: "0.300" })]));
    expect(sidik([baris("gula", { qty: 0.3 })])).toBe(sidik([baris("gula", { qty: "0.300" })]));
  });

  it("rantai yang melingkar tak menggantung", () => {
    const lingkar = [baris("a", { sisaDariId: "b" }), baris("b", { sisaDariId: "a" })];
    expect(sidik(lingkar)).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it("sisa yang induknya sudah tak ada berdiri sendiri", () => {
    expect(JSON.parse(isiSidikBill(kepala(), [baris("yatim", { sisaDariId: "hilang" })]))[4]).toEqual([
      ["yatim", [['["",null]', 1000]]],
    ]);
  });
});

/**
 * Jawaban yang dipulangkan di tengah transaksi tidak membatalkan `UPDATE` yang
 * sudah jalan. Sidik yang diadili sesudah kepala bill ditulis akan menjawab 409
 * sambil meninggalkan nama tamu yang sudah tertimpa.
 */
describe("diadili sebelum satu pun ditulis", () => {
  const OB = readFileSync(fileURLToPath(new URL("../src/modules/open-bill/routes.ts", import.meta.url)), "utf8");
  const PUT = OB.slice(OB.indexOf('.put("/:id"'));

  it("di depan: sesudah penjaga bill tertutup, sebelum menu dan meja divalidasi", () => {
    const iTutup = PUT.indexOf("if (existing.closedAt) {");
    const iSidik = PUT.indexOf("if (body.sidik && body.sidik !== sidikBill(existing, lamaBaris)) return c.json(billBerubah(), 409);");
    const iMenu = PUT.indexOf("const katalog = await validateMenus");
    expect(iTutup).toBeGreaterThan(0);
    expect(iSidik).toBeGreaterThan(iTutup);
    expect(iMenu).toBeGreaterThan(iSidik);
  });

  it("di bawah kunci bill: sebelum kepala bill dan barisnya ditulis", () => {
    const TX = PUT.slice(PUT.indexOf("await db.transaction"));
    const iKunci = TX.indexOf('.for("update")');
    const iSidik = TX.indexOf("if (body.sidik && body.sidik !== sidikBill(kini, lama)) return billBerubah();");
    expect(iKunci).toBeGreaterThan(0);
    expect(iSidik).toBeGreaterThan(iKunci);
    for (const tulis of [".update(openBills)", ".update(openBillItems)", ".insert(openBillItems)", "ambilNomorAntreanHariIni(tx"]) {
      expect(TX.indexOf(tulis), `${tulis} tak ditemukan`).toBeGreaterThan(0);
      expect(TX.indexOf(tulis), `${tulis} mendahului pemeriksaan sidik`).toBeGreaterThan(iSidik);
    }
  });

  it("pesanan QR yang masuk di sela itu dijawab dengan kode yang sama, sebelum ada yang ditulis", () => {
    const TX = PUT.slice(PUT.indexOf("await db.transaction"));
    const iQr = TX.indexOf('if (tambahanQr) return billBerubah("Ada tambahan pesanan meja. Buka ulang bill.");');
    expect(iQr).toBeGreaterThan(0);
    expect(TX.indexOf(".update(openBills)")).toBeGreaterThan(iQr);
  });

  it("berkunci atau bersidik: baris tanpa id tak dipasangkan per menu", () => {
    expect(PUT).toContain("const cariPasangan = body.client_ref || body.sidik ? () => undefined : cocokPerMenu;");
  });

  /*
   * PINTU BAYAR. Terukur 26 Des 2026: kasir lain menaikkan satu sajian dari 1
   * ke 2, layar yang belum memuatnya menaikkannya juga lalu langsung membayar.
   * Jawabannya 201: tertagih dan termasak 2 porsi, padahal dipesan 3.
   */
  describe("saat dibayar", () => {
    const baca = (jalur: string) => readFileSync(fileURLToPath(new URL(`../src/modules/${jalur}`, import.meta.url)), "utf8");
    const JUAL = baca("penjualan/service.ts");
    const BLOK = JUAL.slice(JUAL.indexOf("if (params.openBillId) {"));

    it("di bawah kunci bill, dan mendahului semua penjaga yang membaca keranjang layarnya", () => {
      const iKunci = BLOK.indexOf('.for("update")');
      const iSidik = BLOK.indexOf("if (params.openBillSidik && params.openBillSidik !== sidikBill(bill, barisBill)) {");
      expect(iKunci).toBeGreaterThan(0);
      expect(iSidik).toBeGreaterThan(iKunci);
      expect(BLOK.slice(iSidik, iSidik + 300)).toMatch(/new PenjualanGagal\(\s*409,[^;]*"bill_berubah"/);
      // Penjaga lain menjawab "ditolak" tanpa menyuruh memuat ulang bill-nya.
      for (const penjaga of ["sertakanSisaPorsi(items", "Ada pesanan meja yang belum ditagih", '"baris_dibatalkan"', '"porsi_bill_tak_cocok"']) {
        expect(BLOK.indexOf(penjaga), `${penjaga} tak ditemukan`).toBeGreaterThan(0);
        expect(BLOK.indexOf(penjaga), `${penjaga} mendahului pemeriksaan sidik`).toBeGreaterThan(iSidik);
      }
    });

    it("kolom yang disidik memang dibaca pintu ini, sama lengkapnya dengan pintu simpan", () => {
      const kepalaBill = BLOK.slice(0, BLOK.indexOf(".from(openBills)"));
      for (const k of ["mejaId", "customerNama", "customerWa", "catatan"]) expect(kepalaBill).toContain(`${k}: openBills.${k},`);
      const iBaris = BLOK.indexOf("const barisBill = await tx");
      const barisBill = BLOK.slice(iBaris, BLOK.indexOf(".from(openBillItems)", iBaris));
      for (const k of ["id", "qty", "catatan", "dineInOverride", "sisaDariId"]) expect(barisBill).toContain(`${k}: openBillItems.${k},`);
    });

    it("hanya jalur online: transaksi susulan sudah terjadi, menolaknya tak mencegah apa pun", () => {
      expect(baca("penjualan/routes.ts")).toContain("openBillSidik: body.open_bill_sidik,");
      expect(baca("sync/routes.ts")).not.toContain("openBillSidik");
    });
  });
});

/**
 * PENANDA PERCOBAAN juga di bill BARU. Jawaban Open Bill bisa hilang seperti
 * jawaban Perbarui Bill, dan kasir lain bisa menambah di bill itu sebelum
 * tombolnya ditekan lagi.
 */
describe("penanda percobaan", () => {
  const OB = readFileSync(fileURLToPath(new URL("../src/modules/open-bill/routes.ts", import.meta.url)), "utf8");
  const POST = OB.slice(OB.indexOf('.post("/", zValidator("json", BillBody)'), OB.indexOf('.put("/:id"'));
  const PUT = OB.slice(OB.indexOf('.put("/:id"'));

  it.each([["POST", POST], ["PUT", PUT]])("%s: penanda tanpa kunci ditolak sebelum apa pun dikerjakan", (_, blok) => {
    const iTolak = blok.indexOf("tolakPenandaTanpaKunci(");
    expect(iTolak).toBeGreaterThan(0);
    expect(blok.indexOf("denganKlaimIdempoten")).toBeGreaterThan(iTolak);
  });

  it("yang diingat kuncinya penanda percobaan yang DIKERJAKAN, dan itu yang dijawabkan", () => {
    expect(POST).toContain("return { id: bill.id, kiriman: body.kiriman };");
    expect(POST).toMatch(/jawabTersimpan\([^;]*hasil\.data\.kiriman,\s*\)/);
  });
});
