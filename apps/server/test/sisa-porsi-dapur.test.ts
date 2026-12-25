import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { sertakanSisaPorsi } from "@kakarut/shared";
import { describe, expect, it } from "vitest";

/**
 * SISA PORSI YANG DIPISAH DAPUR (UAT 2026-12-24, lanjutan temuan 6).
 *
 * Papan dapur menyegarkan diri tiap 15 detik. Porsi yang ditambah kasir di sela
 * itu belum terlihat di sana, jadi Selesai hanya menutup yang terlihat dan
 * sisanya menjadi baris sendiri (`sisa_dari_id`). Layar kasir yang dibuka
 * sebelumnya masih menyebut satu baris untuk semuanya.
 *
 * Putaran utuhnya di verify-api §376 dan `apps/web/e2e/pesan-lagi.spec.ts`.
 */
type Kiriman = { id?: string; pisah_dari?: string; qty: number; bungkus?: true };
const baris = (id: string, qty: number, sisaDariId: string | null = null) => ({ id, qty, sisaDariId });

/** Cara `PUT /open-bill/:id` menyebut barisnya: `id` satu kali, `pisah_dari` boleh berulang. */
const simpan = (kiriman: Kiriman[], tersimpan: ReturnType<typeof baris>[]) =>
  sertakanSisaPorsi(kiriman, tersimpan, {
    asal: (it) => it.id ?? it.pisah_dari,
    utama: (it) => it.id !== undefined,
    atasNama: ({ qty, bungkus }, id, pertama) => ({ ...(pertama ? { id } : { pisah_dari: id }), qty, ...(bungkus && { bungkus }) }),
  });

/** X dua porsi; dapur melihat satu. Yang tersimpan kini X 1 porsi dan sisanya Y. */
const TERPISAH = [baris("x", 1), baris("y", 1, "x")];

describe("sertakanSisaPorsi: layar yang dibuka sebelum dapur menekan Selesai", () => {
  it("dua porsi yang sama → satu untuk yang selesai, satu untuk sisanya", () => {
    expect(simpan([{ id: "x", qty: 2 }], TERPISAH)).toEqual([{ id: "x", qty: 1 }, { id: "y", qty: 1 }]);
  });

  it("ditambah satu lagi → tambahannya tetap di baris yang disebut kasir", () => {
    expect(simpan([{ id: "x", qty: 3 }], TERPISAH)).toEqual([{ id: "x", qty: 2 }, { id: "y", qty: 1 }]);
  });

  it("dikurangi → dibiarkan, supaya pemanggilnya menolak seperti biasa", () => {
    const kiriman = [{ id: "x", qty: 1 }];
    expect(simpan(kiriman, TERPISAH)).toEqual(kiriman);
  });

  it("satu dibungkus → yang dibungkus itulah sisanya, dan baris asalnya tetap disebut", () => {
    const jadi = [{ id: "y", qty: 1, bungkus: true }, { id: "x", qty: 1 }];
    expect(simpan([{ pisah_dari: "x", qty: 1, bungkus: true }, { id: "x", qty: 1 }], TERPISAH)).toEqual(jadi);
    expect(simpan([{ id: "x", qty: 1 }, { pisah_dari: "x", qty: 1, bungkus: true }], TERPISAH)).toEqual([...jadi].reverse());
  });

  it("dua dari tiga dibungkus, satu di antaranya masih dimasak", () => {
    expect(simpan([{ id: "x", qty: 1 }, { pisah_dari: "x", qty: 2, bungkus: true }], [baris("x", 2), baris("y", 1, "x")]))
      .toEqual([{ id: "x", qty: 1 }, { pisah_dari: "x", qty: 1, bungkus: true }, { id: "y", qty: 1, bungkus: true }]);
  });

  it("sisanya terbagi ke beberapa kiriman → `id`-nya disebut sekali, selebihnya pecahannya", () => {
    expect(simpan([{ id: "x", qty: 2 }, { pisah_dari: "x", qty: 1, bungkus: true }], [baris("x", 1), baris("y", 2, "x")]))
      .toEqual([{ id: "x", qty: 1 }, { pisah_dari: "y", qty: 1 }, { id: "y", qty: 1, bungkus: true }]);
  });
});

describe("sertakanSisaPorsi: dipisah lebih dari sekali", () => {
  // Y sendiri membesar lalu dipisah lagi: Z sisa dari Y, bukan dari X.
  const BERANTAI = [baris("x", 1), baris("y", 1, "x"), baris("z", 1, "y")];

  it("layar yang hanya mengenal X, atau X dan Y", () => {
    const semua = [{ id: "x", qty: 1 }, { id: "y", qty: 1 }, { id: "z", qty: 1 }];
    expect(simpan([{ id: "x", qty: 3 }], BERANTAI)).toEqual(expect.arrayContaining(semua));
    expect(simpan([{ id: "x", qty: 1 }, { id: "y", qty: 2 }], BERANTAI)).toEqual(semua);
  });

  it("tak cukup untuk semuanya → ada yang tak tersebut, jadi tetap ditolak pemanggilnya", () => {
    expect(simpan([{ id: "x", qty: 2 }], BERANTAI).map((it) => it.id)).not.toEqual(expect.arrayContaining(["x", "y", "z"]));
  });

  it("satu baris dipisah dua kali", () => {
    expect(simpan([{ id: "x", qty: 6 }], [baris("x", 1), baris("y", 2, "x"), baris("z", 3, "x")]))
      .toEqual(expect.arrayContaining([{ id: "x", qty: 1 }, { id: "y", qty: 2 }, { id: "z", qty: 3 }]));
  });
});

describe("sertakanSisaPorsi: yang tak boleh disentuh", () => {
  it.each<[string, Kiriman[], ReturnType<typeof baris>[]]>([
    ["layarnya sudah mengenal sisanya: tambahan pada X memang untuk X", [{ id: "x", qty: 2 }, { id: "y", qty: 1 }], TERPISAH],
    ["baris yang ditambahkan perangkat lain, bukan sisa", [{ id: "x", qty: 2 }], [baris("x", 1), baris("n", 1)]],
    ["asalnya tak disebut sama sekali", [{ qty: 2 }], TERPISAH],
    ["bill yang tak pernah dipisah", [{ id: "x", qty: 2 }, { qty: 1 }], [baris("x", 2)]],
  ])("%s", (_, kiriman, tersimpan) => {
    expect(simpan(kiriman, tersimpan)).toEqual(kiriman);
  });

  it("porsi pecahan tak menyisakan galat pembulatan", () => {
    expect(simpan([{ id: "x", qty: 0.3 }], [baris("x", 0.1), baris("y", 0.2, "x")])).toEqual([{ id: "x", qty: 0.1 }, { id: "y", qty: 0.2 }]);
    // Sisanya diambil dari dua pecahan: 0,3 − 0,1 bukan 0,2 di angka biner.
    expect(simpan([{ id: "x", qty: 0.1 }, { pisah_dari: "x", qty: 0.2 }, { pisah_dari: "x", qty: 0.1 }], [baris("x", 0.1), baris("y", 0.3, "x")]))
      .toEqual([{ id: "x", qty: 0.1 }, { pisah_dari: "y", qty: 0.2 }, { id: "y", qty: 0.1 }]);
  });
});

/** Saat dibayar satu baris bill boleh disebut beberapa kali, dan tak ada yang "utama". */
it("dibayar terpecah dari layar yang terlambat: satu di piring, satu dibungkus", () => {
  const bayar = [{ baris: "x", qty: 1, piring: true }, { baris: "x", qty: 1, piring: false }];
  const cara = { asal: (it: (typeof bayar)[0]) => it.baris, atasNama: (it: (typeof bayar)[0], id: string) => ({ ...it, baris: id }) };
  expect(sertakanSisaPorsi(bayar, TERPISAH, cara)).toEqual([bayar[0], { ...bayar[1], baris: "y" }]);
});

/**
 * SATU URUTAN KUNCI untuk semua yang menulis isi bill: cabang, bill, baru barisnya.
 *
 * Dapur dulu mengunci barisnya lebih dulu, lalu menunggu cabangnya; kasir yang
 * menyimpan bill itu sebaliknya. Keduanya saling menunggu, dan salah satunya
 * dijawab "Terjadi kesalahan pada server" (terukur 25 Des 2026). verify-api §376
 * mengadunya sungguhan, tetapi balapan bisa luput; yang ini tidak.
 */
describe("yang mengubah isi bill mengunci cabangnya dulu", () => {
  const sumber = (jalur: string) =>
    readFileSync(fileURLToPath(new URL(`../src/modules/${jalur}`, import.meta.url)), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  /** Badan satu rute: dari pendaftarannya sampai rute berikutnya. */
  const rute = (isi: string, awal: string) => {
    const i = isi.indexOf(awal);
    expect(i, awal).toBeGreaterThan(-1);
    const akhir = isi.slice(i + 1).search(/\n {2}\.(get|post|put|delete)\(/);
    return isi.slice(i, akhir < 0 ? undefined : i + 1 + akhir);
  };

  it.each([
    ["pesanan/routes.ts", '"/:jenis/:id/item/:itemId/status"'],
    ["pesanan/routes.ts", '.post("/:jenis/:id/status"'],
    ["open-bill/routes.ts", '.put("/:id"'],
    ["open-bill/routes.ts", '.delete("/:id"'],
  ])("%s %s", (berkas, awal) => {
    const isi = rute(sumber(berkas), awal);
    const kunci = isi.search(/await kunci(Cabang)?Bill\(/);
    const tulis = isi.search(/\.(update|insert)\((openBills|openBillItems)\)/);
    expect(tulis, "PREMIS: rute ini memang menulis").toBeGreaterThan(-1);
    expect(kunci, "tak mengunci cabangnya").toBeGreaterThan(-1);
    expect(kunci).toBeLessThan(tulis);
  });
});
