import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * KLIEN TERAKUNTANSI — kunci tidak boleh sampai ke tempat yang salah.
 *
 * Dijalankan terhadap server HTTP sungguhan di loopback (bukan `fetch` tiruan):
 * yang diuji justru perilaku jaringan — pengalihan, ukuran balasan, header yang
 * benar-benar terkirim.
 */
const KUNCI = `tks_${"a1".repeat(8)}_${"B".repeat(43)}`;
const PERUSAHAAN_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PERUSAHAAN_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let penerima: Server;
let lain: Server;
let klien: typeof import("../src/modules/tera/klien");
const diterima: { url: string; auth: string | undefined; badan: string }[] = [];
const diterimaLain: IncomingMessage["headers"][] = [];
let balasanBerikut: (res: import("node:http").ServerResponse) => void = (res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ company_name: "PT Uji", currency: "IDR", ready: true, missing: [] }));
};

const dengar = (s: Server) =>
  new Promise<number>((selesai) => s.listen(0, "127.0.0.1", () => selesai((s.address() as AddressInfo).port)));

beforeAll(async () => {
  lain = createServer((req, res) => {
    diterimaLain.push(req.headers);
    res.end("{}");
  });
  const portLain = await dengar(lain);
  penerima = createServer((req, res) => {
    let badan = "";
    req.on("data", (c) => (badan += c));
    req.on("end", () => {
      diterima.push({ url: req.url ?? "", auth: req.headers.authorization, badan });
      if (req.url === "/api/kasir/v1/events" && badan.includes('"alihkan"')) {
        res.writeHead(307, { Location: `http://127.0.0.1:${portLain}/curi` });
        res.end();
        return;
      }
      balasanBerikut(res);
    });
  });
  const port = await dengar(penerima);
  process.env.TERA_AKUNTANSI_URL = `http://127.0.0.1:${port}`;
  process.env.TERA_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  klien = await import("../src/modules/tera/klien");
});

afterAll(() => {
  penerima?.close();
  lain?.close();
});

describe("segel kunci sambungan", () => {
  it("bolak-balik utuh, dan teks tersegel tidak memuat kuncinya", () => {
    const kotak = klien.segelKunci(PERUSAHAAN_A, KUNCI);
    expect(kotak).not.toContain(KUNCI);
    expect(kotak).not.toContain("tks_");
    expect(klien.bukaKunci(PERUSAHAAN_A, kotak)).toBe(KUNCI);
  });

  it("dua segel atas kunci yang sama tidak pernah sama (IV acak)", () => {
    expect(klien.segelKunci(PERUSAHAAN_A, KUNCI)).not.toBe(klien.segelKunci(PERUSAHAAN_A, KUNCI));
  });

  it("segel perusahaan A TIDAK bisa dibuka sebagai perusahaan B", () => {
    // Baris `sambungan_tera` yang disalin ke perusahaan lain (galat migrasi,
    // pulihkan cadangan yang salah, atau sengaja) tidak memberi kunci A ke B.
    const kotak = klien.segelKunci(PERUSAHAAN_A, KUNCI);
    expect(() => klien.bukaKunci(PERUSAHAAN_B, kotak)).toThrow();
  });

  it("segel yang diubah satu karakter ditolak, bukan dibuka jadi sampah", () => {
    const [iv, tag, data] = klien.segelKunci(PERUSAHAAN_A, KUNCI).split(".");
    const rusak = Buffer.from(data!, "base64");
    rusak[0] = rusak[0]! ^ 1;
    expect(() => klien.bukaKunci(PERUSAHAAN_A, [iv, tag, rusak.toString("base64")].join("."))).toThrow();
  });

  it("petunjuk di layar tidak memuat satu karakter pun dari bagian rahasia", () => {
    const petunjuk = klien.petunjukKunci(KUNCI);
    expect(petunjuk).toBe(`tks_${"a1".repeat(8)}`);
    expect(KUNCI.slice(petunjuk.length)).toBe(`_${"B".repeat(43)}`);
  });
});

describe("bentuk kunci", () => {
  it.each([
    "",
    "tks_",
    `tks_${"a1".repeat(8)}_${"B".repeat(42)}`,
    `tks_${"A1".repeat(8)}_${"B".repeat(43)}`,
    `${KUNCI}\n`,
    `${KUNCI} `,
    `Bearer ${KUNCI}`,
    `tks_${"a1".repeat(8)}_${"B".repeat(42)}/`,
  ])("menolak %j", (v) => {
    expect(klien.POLA_KUNCI.test(v)).toBe(false);
  });

  it("kunci berbentuk salah tidak pernah dikirim ke mana pun", async () => {
    const sebelum = diterima.length;
    await expect(klien.panggilTera("bukan-kunci", "/api/kasir/v1/sambungan")).rejects.toThrow();
    expect(diterima.length).toBe(sebelum);
  });
});

describe("panggilTera", () => {
  it("mengirim kunci hanya di header Authorization, ke jalur yang diminta", async () => {
    diterima.length = 0;
    const r = await klien.panggilTera(KUNCI, "/api/kasir/v1/sambungan");
    expect(r.status).toBe(200);
    expect(diterima).toHaveLength(1);
    expect(diterima[0]!.url).toBe("/api/kasir/v1/sambungan");
    expect(diterima[0]!.auth).toBe(`Bearer ${KUNCI}`);
    expect(diterima[0]!.url).not.toContain("tks_");
  });

  it("badan kejadian tidak memuat kuncinya", async () => {
    diterima.length = 0;
    balasanBerikut = (res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "posted", journal_number: "KSR/INV-0001" }));
    };
    await klien.panggilTera(KUNCI, "/api/kasir/v1/events", { event_id: "x", type: "sale" });
    expect(diterima[0]!.badan).not.toContain("tks_");
  });

  it("PENGALIHAN DITOLAK — kunci tidak terbawa ke host lain", async () => {
    diterimaLain.length = 0;
    await expect(klien.panggilTera(KUNCI, "/api/kasir/v1/events", { alihkan: true })).rejects.toThrow();
    expect(diterimaLain).toHaveLength(0);
  });

  it("balasan raksasa dipotong di 64 KB, tidak ditelan seluruhnya", async () => {
    let terkirim = 0;
    balasanBerikut = (res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      const potong = "x".repeat(64 * 1024);
      const kirim = () => {
        // 32 MB bila dibaca sampai habis; pembaca yang berhenti di batas
        // menutup sambungan jauh sebelum itu.
        while (terkirim < 512 && !res.destroyed) {
          terkirim += 1;
          if (!res.write(potong)) return void res.once("drain", kirim);
        }
        res.end();
      };
      res.on("error", () => {});
      kirim();
    };
    const r = await klien.panggilTera(KUNCI, "/api/kasir/v1/sambungan");
    expect(r.status).toBe(200);
    expect(r.isi).toBeNull();
    await new Promise((s) => setTimeout(s, 100));
    expect(terkirim).toBeLessThan(512);
  });

  it("status galat dipulangkan apa adanya; pesannya dibersihkan dan dipotong", async () => {
    balasanBerikut = (res) => {
      res.writeHead(422, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: `baris satu\nbaris dua\t${"y".repeat(1000)}` }));
    };
    const r = await klien.panggilTera(KUNCI, "/api/kasir/v1/events", { a: 1 });
    expect(r.status).toBe(422);
    const pesan = klien.pesanGalat(r.isi);
    expect(pesan).not.toMatch(/[\r\n\t]/);
    expect(pesan.length).toBeLessThanOrEqual(300);
    // `detail` berbentuk daftar (galat validasi) tidak dirender mentah.
    expect(klien.pesanGalat({ detail: [{ loc: ["body", "x"], type: "missing" }] })).toBe("");
    expect(klien.pesanGalat(null)).toBe("");
  });

  it("balasan bukan JSON tidak melempar — status saja yang dipakai", async () => {
    balasanBerikut = (res) => {
      res.writeHead(502, { "Content-Type": "text/html" });
      res.end("<html>Bad Gateway</html>");
    };
    const r = await klien.panggilTera(KUNCI, "/api/kasir/v1/sambungan");
    expect(r).toEqual({ status: 502, isi: null });
  });
});

describe("bentuk balasan yang diterima", () => {
  it("balasan kejadian: status di luar tiga yang dikenal ditolak", () => {
    expect(klien.balasanKejadian.safeParse({ status: "posted" }).success).toBe(true);
    expect(klien.balasanKejadian.safeParse({ status: "held", reason: "Akun kas belum dipilih" }).success).toBe(true);
    expect(klien.balasanKejadian.safeParse({ status: "ok" }).success).toBe(false);
    expect(klien.balasanKejadian.safeParse({ status: "posted", reason: "z".repeat(501) }).success).toBe(false);
  });
});
