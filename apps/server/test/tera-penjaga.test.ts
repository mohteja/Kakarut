import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { butaKomentar } from "../src/scripts/buta-komentar";

/**
 * PENJAGA SAMBUNGAN TERAKUNTANSI — hal yang hilang tanpa ada uji yang memerah.
 *
 * Uji perilaku memeriksa yang ADA. Berkas ini memeriksa yang mudah LENYAP:
 * pencatat antrean dicopot dari salah satu jalur uang, kunci ikut terpilih ke
 * balasan API, alamat tujuan jadi isian pengguna, gerbang pemilik terlepas.
 */
const akar = fileURLToPath(new URL("../src/", import.meta.url));
const baca = (rel: string) => butaKomentar(readFileSync(join(akar, rel), "utf8"));

function semuaTs(dir: string): string[] {
  return readdirSync(dir).flatMap((nama) => {
    const p = join(dir, nama);
    if (statSync(p).isDirectory()) return semuaTs(p);
    return nama.endsWith(".ts") ? [p] : [];
  });
}

describe("setiap jalur yang mengubah uang nota menulis antrean", () => {
  /*
   * Populasi DITURUNKAN: setiap berkas yang menulis tabel `sales`. Yang boleh
   * tanpa pencatat hanya yang didaftar di bawah beserta alasannya — jadi
   * penulis `sales` BARU (mis. modul piutang) memerahkan uji ini sampai ia
   * memutuskan: mencatat, atau menjelaskan kenapa tidak.
   */
  const BUKAN_UANG: Record<string, string> = {
    "modules/penjualan/rekalkulasi.ts":
      "hanya menulis ulang `total_hpp`; dipanggil dari refund (yang mencatat) dan dari koreksi resep — HPP di tahap 1 hanya angka pembanding, bukan jurnal",
  };
  const penulis = semuaTs(akar)
    .map((p) => p.slice(akar.length))
    .filter((rel) => !rel.startsWith("scripts/") && !rel.startsWith("db/"))
    .filter((rel) => /\.(insert|update)\(sales\)/.test(baca(rel)));

  it("populasinya terlihat (penjaga yang buta selalu hijau)", () => {
    expect(penulis.sort()).toEqual(
      [
        "modules/penjualan/refund.ts",
        "modules/penjualan/rekalkulasi.ts",
        "modules/penjualan/routes.ts",
        "modules/penjualan/service.ts",
        "modules/sampah/routes.ts",
      ].sort(),
    );
  });

  it.each(penulis.filter((rel) => !(rel in BUKAN_UANG)))("%s memanggil catatKejadianTera", (rel) => {
    expect(baca(rel)).toMatch(/await catatKejadianTera\(tx,/);
  });

  it("daftar pengecualian tidak membusuk", () => {
    for (const rel of Object.keys(BUKAN_UANG)) {
      expect(penulis).toContain(rel);
      expect(baca(rel)).not.toMatch(/\.insert\(sales\)/);
      expect(baca(rel)).toMatch(/\.set\(\{\s*totalHpp\s*\}\)/);
    }
  });

  it("pencatat selalu menerima `tx` — tidak pernah klien `db` di luar transaksi", () => {
    for (const rel of penulis) {
      expect(baca(rel)).not.toMatch(/catatKejadianTera\(db\b/);
    }
    expect(baca("modules/tera/antrean.ts")).not.toMatch(/import \{[^}]*\bdb\b[^}]*\} from "\.\.\/\.\.\/db\/client"/);
    expect(baca("modules/tera/antrean.ts")).toMatch(/import type \{ Tx \} from "\.\.\/\.\.\/db\/client"/);
  });

  it("hapus dan pulih mencatat DI DALAM transaksi yang mengubah `deleted_at`", () => {
    for (const rel of ["modules/penjualan/routes.ts", "modules/sampah/routes.ts"]) {
      const src = baca(rel);
      const i = src.indexOf("await catatKejadianTera(tx,");
      expect(i).toBeGreaterThan(-1);
      const sebelum = src.slice(0, i);
      expect(sebelum.lastIndexOf("db.transaction(")).toBeGreaterThan(-1);
      // Penulisan `sales` terdekat sebelum pencatat ada di transaksi yang sama.
      expect(sebelum.lastIndexOf(".update(sales)")).toBeGreaterThan(sebelum.lastIndexOf("db.transaction("));
    }
  });
});

describe("kunci sambungan tidak punya jalan keluar", () => {
  const rute = baca("modules/tera/routes.ts");
  const klien = baca("modules/tera/klien.ts");
  const kirim = baca("modules/tera/kirim.ts");

  it("rute setelan tidak pernah MEMILIH kolom kunci", () => {
    // Satu-satunya sentuhan: menulis kunci tersegel saat menyambung.
    expect(rute).not.toMatch(/kunci:\s*sambunganTera\.kunci/);
    expect(rute).not.toMatch(/bukaKunci/);
    expect(rute).not.toMatch(/\.select\(\)\s*\.from\(sambunganTera\)/);
    expect(rute.match(/segelKunci\(/g)).toHaveLength(1);
  });

  it("kunci hanya dibuka di pengirim, tepat sebelum dipakai", () => {
    const pembuka = semuaTs(akar)
      .map((p) => p.slice(akar.length))
      .filter((rel) => /bukaKunci\(/.test(baca(rel)));
    expect(pembuka.sort()).toEqual(["modules/tera/kirim.ts", "modules/tera/klien.ts"]);
  });

  it("tak ada log yang bisa memuat kunci, header, atau isi kejadian", () => {
    for (const [nama, src] of [["klien", klien], ["kirim", kirim], ["rute", rute], ["antrean", baca("modules/tera/antrean.ts")]] as const) {
      for (const m of src.matchAll(/console\.\w+\(([^)]*)\)/g)) {
        // Hanya teks tetap: tanpa variabel, tanpa templat.
        expect(m[1], `${nama}: ${m[0]}`).toMatch(/^\s*"[^"$]*"\s*$/);
      }
    }
  });

  it("galat jaringan tidak diteruskan mentah ke layar (bisa memuat alamat/header)", () => {
    expect(kirim).toMatch(/catch \{\s*await tunda\(b, "TeraKuntansi belum dapat dihubungi"/);
    expect(rute).toMatch(/throw new HTTPException\(502, \{ message: "TeraKuntansi belum dapat dihubungi/);
  });

  it("DTO sambungan tidak punya ruang untuk kunci", () => {
    const tipe = butaKomentar(readFileSync(join(akar, "../../../packages/shared/src/types.ts"), "utf8"));
    const dto = /export interface SambunganTeraDto \{([\s\S]*?)\n\}/.exec(tipe)![1]!;
    expect(dto).toMatch(/petunjuk: string \| null/);
    expect(dto).not.toMatch(/\bkunci\s*[?:]/);
    expect(dto).not.toMatch(/secret|token|rahasia/i);
  });
});

describe("tujuan pengiriman bukan masukan pengguna", () => {
  const klien = baca("modules/tera/klien.ts");
  const rute = baca("modules/tera/routes.ts");

  it("alamat hanya dari env server, pengalihan ditolak, ada batas waktu", () => {
    expect(klien).toMatch(/new URL\(jalur, env\.TERA_AKUNTANSI_URL\)/);
    expect(klien.match(/fetch\(/g)).toHaveLength(1);
    expect(klien).toMatch(/redirect: "error"/);
    expect(klien).toMatch(/signal: AbortSignal\.timeout\(BATAS_WAKTU_MS\)/);
  });

  it("jalur tujuan daftar tertutup — bukan teks bebas", () => {
    expect(klien).toMatch(/type Jalur = "\/api\/kasir\/v1\/sambungan" \| "\/api\/kasir\/v1\/events";/);
  });

  it("badan permintaan sambung hanya menerima `kunci`", () => {
    expect(rute).toMatch(/const SambungBody = z\.object\(\{ kunci: z\.string\(\)\.trim\(\)\.max\(200\) \}\)\.strict\(\);/);
    expect(rute).not.toMatch(/url|alamat|host/i);
  });

  it("env menolak alamat http selain localhost, dan alamat berkredensial", () => {
    const env = baca("config/env.ts");
    expect(env).toMatch(/u\.username \|\| u\.password \|\| u\.search \|\| u\.hash/);
    expect(env).toMatch(/u\.protocol === "https:" \|\| \(u\.protocol === "http:" && \["localhost", "127\.0\.0\.1"\]\.includes\(u\.hostname\)\)/);
  });
});

describe("gerbang dan isolasi perusahaan", () => {
  const app = baca("app.ts");
  const rute = baca("modules/tera/routes.ts");

  it("setelan sambungan khusus pemilik — di app DAN di modulnya", () => {
    expect(app).toMatch(/tenant\.use\("\/integrasi\/\*", requireRole\("owner"\)\)/);
    expect(rute).toMatch(/\.use\("\*", requireRole\("owner"\)\)/);
  });

  it("setiap kueri rute mengurung perusahaan pemanggil", () => {
    // Setiap pernyataan atas kedua tabel memuat companyId dari token.
    const pernyataan = rute.split(/(?=\b(?:db|tx)\s*\.\s*(?:select|update|delete|insert)\b)/).slice(1);
    expect(pernyataan.length).toBeGreaterThanOrEqual(8);
    for (const p of pernyataan) {
      const sampai = p.search(/;\s*\n/);
      const badan = sampai === -1 ? p : p.slice(0, sampai);
      expect(badan, badan.slice(0, 120)).toMatch(/companyId/);
    }
    expect(rute).not.toMatch(/c\.req\.(query|param)\("company/);
  });

  it("kirim ulang hanya menyentuh kejadian DITOLAK milik perusahaan itu", () => {
    expect(rute).toMatch(
      /eq\(antreanTera\.id, id\), eq\(antreanTera\.companyId, companyId\), eq\(antreanTera\.status, "ditolak"\)/,
    );
  });
});

describe("pengirim", () => {
  it("jeda coba lagi: 30 dtk, berlipat dua, berhenti di 1 jam", async () => {
    const { jedaCobaLagi } = await import("../src/modules/tera/kirim");
    expect(jedaCobaLagi(1)).toBe(30_000);
    expect(jedaCobaLagi(2)).toBe(60_000);
    expect(jedaCobaLagi(3)).toBe(120_000);
    expect(jedaCobaLagi(8)).toBe(60 * 60_000);
    expect(jedaCobaLagi(10_000)).toBe(60 * 60_000);
    expect(jedaCobaLagi(0)).toBe(30_000);
    expect(jedaCobaLagi(-5)).toBe(30_000);
  });

  it("id kejadian = id baris antrean; kirim ulang tidak pernah membuat id baru", () => {
    const kirim = baca("modules/tera/kirim.ts");
    expect(kirim).toMatch(/\{ event_id: b\.id, \.\.\.\(b\.isi as object\) \}/);
    const rute = baca("modules/tera/routes.ts");
    // Kirim ulang = ubah status baris yang sama, bukan sisipkan baris baru.
    expect(rute).not.toMatch(/\.insert\(antreanTera\)/);
  });

  it("401/403 tidak membuang kejadian dan tidak menandainya ditolak", () => {
    const kirim = baca("modules/tera/kirim.ts");
    const blok = /if \(status === 401 \|\| status === 403\) \{([\s\S]*?)return "berhenti";/.exec(kirim)![1]!;
    expect(blok).not.toMatch(/status: "ditolak"/);
    expect(blok).not.toMatch(/\.delete\(/);
    expect(blok).toMatch(/JEDA_KUNCI_DITOLAK_MS/);
  });

  it("penolakan permanen hanya untuk 409 dan 422", () => {
    const kirim = baca("modules/tera/kirim.ts");
    expect(kirim.match(/status: "ditolak"/g)).toHaveLength(1);
    expect(kirim).toMatch(/if \(status === 409 \|\| status === 422\) \{/);
  });
});
