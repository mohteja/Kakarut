import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * KLIEN ZATCA — rahasia unit tak boleh sampai ke tempat yang salah, dan
 * balasan ZATCA tak boleh disalahbaca.
 *
 * Dijalankan terhadap server HTTP sungguhan di loopback (bukan `fetch`
 * tiruan): yang diuji justru perilaku jaringan — pengalihan, ukuran balasan,
 * header yang benar-benar terkirim.
 */
const PERUSAHAAN_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PERUSAHAAN_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CABANG_1 = "11111111-1111-4111-8111-111111111111";
const CABANG_2 = "22222222-2222-4222-8222-222222222222";

let zatca: Server;
let lain: Server;
let klien: typeof import("../src/modules/zatca/klien");
let lapor: typeof import("../src/modules/zatca/lapor");
const diterima: { url: string; headers: IncomingMessage["headers"]; badan: string }[] = [];
const diterimaLain: IncomingMessage["headers"][] = [];
let balasan: (res: import("node:http").ServerResponse, url: string) => void = (res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end("{}");
};

const dengar = (s: Server) =>
  new Promise<number>((selesai) => s.listen(0, "127.0.0.1", () => selesai((s.address() as AddressInfo).port)));

beforeAll(async () => {
  lain = createServer((req, res) => {
    diterimaLain.push(req.headers);
    res.end("{}");
  });
  const portLain = await dengar(lain);
  zatca = createServer((req, res) => {
    let badan = "";
    req.on("data", (c) => (badan += c));
    req.on("end", () => {
      diterima.push({ url: req.url ?? "", headers: req.headers, badan });
      if (badan.includes('"alihkan"')) {
        res.writeHead(307, { Location: `http://127.0.0.1:${portLain}/curi` });
        res.end();
        return;
      }
      balasan(res, req.url ?? "");
    });
  });
  const port = await dengar(zatca);
  // Garis miring di ujung dibuang env — jalurnya tak boleh jadi `//compliance`.
  process.env.ZATCA_URL = `http://127.0.0.1:${port}/e-invoicing/developer-portal/`;
  process.env.ZATCA_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  klien = await import("../src/modules/zatca/klien");
  lapor = await import("../src/modules/zatca/lapor");
});

afterAll(() => {
  zatca?.close();
  lain?.close();
});

describe("segel rahasia unit", () => {
  it("bolak-balik, dan tiap segel berbeda (IV acak)", () => {
    const a = klien.segelZatca(PERUSAHAAN_A, CABANG_1, "kunci", "-----BEGIN PRIVATE KEY-----\nabc\n");
    const b = klien.segelZatca(PERUSAHAAN_A, CABANG_1, "kunci", "-----BEGIN PRIVATE KEY-----\nabc\n");
    expect(a).not.toBe(b);
    expect(a).not.toContain("PRIVATE");
    expect(klien.bukaZatca(PERUSAHAAN_A, CABANG_1, "kunci", a)).toBe("-----BEGIN PRIVATE KEY-----\nabc\n");
  });

  it("segel terikat perusahaan, cabang, DAN nama medannya", () => {
    const kotak = klien.segelZatca(PERUSAHAAN_A, CABANG_1, "rahasia", "rahasia-api");
    // baris yang disalin ke perusahaan/cabang lain, atau medan yang ditukar, tak terbuka
    expect(() => klien.bukaZatca(PERUSAHAAN_B, CABANG_1, "rahasia", kotak)).toThrow();
    expect(() => klien.bukaZatca(PERUSAHAAN_A, CABANG_2, "rahasia", kotak)).toThrow();
    expect(() => klien.bukaZatca(PERUSAHAAN_A, CABANG_1, "kunci", kotak)).toThrow();
    expect(klien.bukaZatca(PERUSAHAAN_A, CABANG_1, "rahasia", kotak)).toBe("rahasia-api");
  });

  it("segel yang diubah satu byte ditolak", () => {
    const [iv, tag, data] = klien.segelZatca(PERUSAHAAN_A, CABANG_1, "kunci", "isi").split(".");
    const rusak = Buffer.from(data, "base64");
    rusak[0] ^= 1;
    expect(() => klien.bukaZatca(PERUSAHAAN_A, CABANG_1, "kunci", [iv, tag, rusak.toString("base64")].join("."))).toThrow();
  });

  it("tersedia hanya bila alamat DAN kunci induk 32 byte ada", () => {
    expect(klien.zatcaTersedia()).toBe(true);
  });
});

describe("permintaan ke Fatoora", () => {
  it("alamat dari env, header versi & bahasa, OTP hanya saat diminta", async () => {
    diterima.length = 0;
    await klien.panggilZatca("/compliance", { csr: "x" }, { otp: "123456" });
    const [p] = diterima;
    expect(p.url).toBe("/e-invoicing/developer-portal/compliance");
    expect(p.headers["accept-version"]).toBe("V2");
    expect(p.headers["accept-language"]).toBe("en");
    expect(p.headers.otp).toBe("123456");
    expect(p.headers.authorization).toBeUndefined();
    expect(p.headers["clearance-status"]).toBeUndefined();
    expect(JSON.parse(p.badan)).toEqual({ csr: "x" });
  });

  it("kredensial = Basic token:rahasia; pelaporan membawa Clearance-Status 0", async () => {
    diterima.length = 0;
    await klien.panggilZatca("/invoices/reporting/single", { uuid: "u" }, { kred: { token: "TOKEN", rahasia: "RAHASIA" }, laporan: true });
    const [p] = diterima;
    expect(Buffer.from(String(p.headers.authorization).replace(/^Basic /, ""), "base64").toString()).toBe("TOKEN:RAHASIA");
    expect(p.headers["clearance-status"]).toBe("0");
    expect(p.headers.otp).toBeUndefined();
  });

  it("pengalihan ditolak — kredensial tak ikut ke host lain", async () => {
    diterimaLain.length = 0;
    await expect(
      klien.panggilZatca("/invoices/reporting/single", { alihkan: true }, { kred: { token: "TOKEN", rahasia: "RAHASIA" } }),
    ).rejects.toThrow();
    expect(diterimaLain).toEqual([]);
  });

  it("balasan raksasa dipotong, bukan ditelan seluruhnya", async () => {
    balasan = (res) => {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(`{"errors":[{"code":"X","message":"${"m".repeat(2 * 1024 * 1024)}"}]}`);
    };
    const b = await klien.panggilZatca("/compliance/invoices", {});
    // terpotong di tengah → bukan JSON lagi; status tetap terbaca
    expect(b).toEqual({ status: 400, isi: null });
  });

  it("balasan bukan JSON tidak melempar", async () => {
    balasan = (res) => {
      res.writeHead(502);
      res.end("<html>Bad gateway</html>");
    };
    expect(await klien.panggilZatca("/compliance", {})).toEqual({ status: 502, isi: null });
  });
});

describe("membaca hasil validasi dokumen", () => {
  const baca = (status: number, isi: unknown) => klien.bacaHasilDokumen({ status, isi });

  it("200 REPORTED tanpa galat → diterima", () => {
    expect(baca(200, { reportingStatus: "REPORTED", validationResults: { status: "PASS", errorMessages: [], warningMessages: [] } }).diterima).toBe(true);
  });

  it("202 dengan peringatan → diterima, peringatannya dibawa", () => {
    const h = baca(202, {
      reportingStatus: "REPORTED",
      validationResults: { status: "WARNING", errorMessages: [], warningMessages: [{ code: "BR-KSA-98", message: "late\nreport" }] },
    });
    expect(h.diterima).toBe(true);
    expect(h.peringatan).toEqual([{ kode: "BR-KSA-98", pesan: "late report" }]);
  });

  it("200 tetapi NOT_REPORTED atau ada galat → TIDAK diterima", () => {
    expect(baca(200, { reportingStatus: "NOT_REPORTED" }).diterima).toBe(false);
    expect(baca(200, { reportingStatus: "REPORTED", validationResults: { errorMessages: [{ code: "E", message: "x" }] } }).diterima).toBe(false);
    expect(baca(200, { clearanceStatus: "NOT_CLEARED" }).diterima).toBe(false);
  });

  it("400 → ditolak beserta galatnya", () => {
    const h = baca(400, { validationResults: { errorMessages: [{ code: "invalid-invoice-hash", message: "hash" }] } });
    expect(h.diterima).toBe(false);
    expect(h.galat).toEqual([{ kode: "invalid-invoice-hash", pesan: "hash" }]);
  });

  it("409 = sudah pernah dilaporkan → diterima (kiriman ulang sesudah balasan hilang)", () => {
    expect(baca(409, { errors: [{ code: "Invoice-Errors", message: "already reported" }] }).diterima).toBe(true);
  });

  it("401 / 500 / balasan kosong → tidak diterima", () => {
    for (const s of [401, 403, 429, 500, 503]) expect(baca(s, null).diterima).toBe(false);
    expect(baca(204, null).diterima).toBe(false);
  });

  it("pesan ZATCA dipotong dan dibersihkan sebelum disimpan / ditampilkan", () => {
    const h = baca(400, { errors: Array.from({ length: 50 }, (_, n) => ({ code: `K${n}`, message: `a\r\nb${"x".repeat(1000)}` })) });
    expect(h.galat).toHaveLength(20);
    expect(h.galat[0].pesan.length).toBeLessThanOrEqual(300);
    expect(h.galat[0].pesan).not.toMatch(/[\r\n]/);
    const ringkas = klien.ringkasGalat({ status: 400, isi: { errors: [{ code: "K", message: "a\nb" }], validationResults: { errorMessages: [{ code: "V", message: "c" }] } } });
    expect(ringkas).toBe("K: a b; V: c");
    expect(klien.ringkasGalat({ status: 500, isi: null })).toBe("");
    expect(klien.ringkasGalat({ status: 400, isi: { message: "x".repeat(2000) } }).length).toBe(400);
  });
});

describe("membaca balasan CSID", () => {
  const sah = { requestID: 1234567890123, binarySecurityToken: "VE9LRU4=", secret: "rahasia" };

  it("balasan sah → token, rahasia, id permintaan sebagai teks", () => {
    expect(klien.bacaCsid({ status: 200, isi: sah })).toEqual({ idPermintaan: "1234567890123", token: "VE9LRU4=", rahasia: "rahasia" });
  });

  it("status gagal, medan hilang, atau nilai raksasa → null", () => {
    expect(klien.bacaCsid({ status: 400, isi: sah })).toBeNull();
    expect(klien.bacaCsid({ status: 200, isi: { ...sah, secret: undefined } })).toBeNull();
    expect(klien.bacaCsid({ status: 200, isi: { ...sah, binarySecurityToken: 5 } })).toBeNull();
    expect(klien.bacaCsid({ status: 200, isi: { ...sah, binarySecurityToken: "x".repeat(9000) } })).toBeNull();
    expect(klien.bacaCsid({ status: 200, isi: null })).toBeNull();
  });
});

describe("jeda lapor ulang", () => {
  it("makin panjang, dibatasi satu jam — jauh di dalam tenggat 24 jam", () => {
    const jeda = Array.from({ length: 30 }, (_, n) => lapor.jedaLaporLagi(n + 1));
    expect(jeda[0]).toBe(30_000);
    expect(jeda[1]).toBe(60_000);
    for (let n = 1; n < jeda.length; n++) expect(jeda[n]).toBeGreaterThanOrEqual(jeda[n - 1]);
    expect(Math.max(...jeda)).toBe(60 * 60_000);
    expect(lapor.jedaLaporLagi(0)).toBe(30_000);
    expect(lapor.jedaLaporLagi(1e9)).toBe(60 * 60_000);
  });
});
