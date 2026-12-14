import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { butaKomentar } from "../src/scripts/buta-komentar";

/**
 * PENJAGA FAKTUR ZATCA — hal yang hilang tanpa ada uji yang memerah.
 *
 * Uji perilaku (`zatca-mesin`, `zatca-klien`, §347 verify-api) memeriksa yang
 * ADA. Berkas ini memeriksa yang mudah LENYAP: penerbit faktur dicopot dari
 * jalur jual atau refund, kunci penanda ikut terpilih ke balasan API, alamat
 * Fatoora jadi isian pengguna, arsip fiskal mendapat jalan hapus atau jalan
 * ubah, gerbang pemilik terlepas.
 */
const akar = fileURLToPath(new URL("../src/", import.meta.url));
const baca = (rel: string) => butaKomentar(readFileSync(join(akar, rel), "utf8"));
const mentah = (rel: string) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");

function semuaTs(dir: string): string[] {
  return readdirSync(dir).flatMap((nama) => {
    const p = join(dir, nama);
    if (statSync(p).isDirectory()) return semuaTs(p);
    return nama.endsWith(".ts") ? [p] : [];
  });
}
const semua = semuaTs(akar).map((p) => p.slice(akar.length));
const yangMemuat = (pola: RegExp) => semua.filter((rel) => pola.test(baca(rel))).sort();

describe("tiap jalur uang nota melewati penerbit fiskal", () => {
  it("setiap berkas yang MEMBUAT nota memanggil penerbit faktur, di dalam transaksinya", () => {
    // Populasi DITURUNKAN: penulis `insert(sales)` baru memerahkan uji ini.
    const pembuat = yangMemuat(/\.insert\(sales\)/).filter((rel) => !rel.startsWith("seed/") && !rel.startsWith("scripts/") && !rel.startsWith("lib/reset-demo"));
    expect(pembuat).toEqual(["modules/penjualan/service.ts"]);
    for (const rel of pembuat) expect(baca(rel)).toMatch(/await terbitkanFaktur\(tx,/);
    expect(yangMemuat(/terbitkanFaktur\(db\b/)).toEqual([]);
  });

  it("perusahaan Indonesia dilewati TEGAS; yang tak diketahui negaranya tetap diperiksa", () => {
    // `siap` nota QRIS lama tak membawa `negara` — maka syaratnya `=== "ID"`,
    // bukan `!== "SA"`: nota Saudi yang tertunda tak boleh lolos tanpa faktur.
    expect(baca("modules/penjualan/service.ts")).toMatch(/siap\.negara === "ID" \? null : await terbitkanFaktur\(tx,/);
  });

  it("refund dan batal menerbitkan nota kredit di transaksi yang sama", () => {
    const refund = baca("modules/penjualan/refund.ts");
    expect(refund).toMatch(/await terbitkanNotaKredit\(tx,/);
    expect(yangMemuat(/terbitkanNotaKredit\(/)).toEqual(["modules/penjualan/refund.ts", "modules/zatca/terbit.ts"]);
    // pajak yang dilaporkan = selisih pajak yang diputuskan rumus refund, bukan hitungan kedua
    expect(refund).toMatch(/pajak: bulatUang\(sale\.pb1Amount - sesudah\.pb1, pecahan\)/);
  });

  it("nota berfaktur tak bisa dihapus: periksa DULU, di transaksi yang sama dengan hapusnya", () => {
    const rute = baca("modules/penjualan/routes.ts");
    const periksa = rute.indexOf("await notaSudahDifakturkan(tx,");
    expect(periksa).toBeGreaterThan(-1);
    const hapus = rute.indexOf("deletedAt: new Date()", periksa);
    expect(hapus).toBeGreaterThan(periksa);
    // tak ada `db.transaction(` lain di antaranya → keduanya satu transaksi
    expect(rute.slice(periksa, hapus)).not.toMatch(/db\.transaction\(/);
    // dan tak ada penghapus-lunak nota lain di luar rute itu
    expect(yangMemuat(/\.update\(sales\)[\s\S]{0,80}deletedAt: new Date\(\)/)).toEqual(["modules/penjualan/routes.ts"]);
  });

  it("unit dikunci saat menerbitkan — dua kasir tak bisa memakai ICV yang sama", () => {
    const terbit = baca("modules/zatca/terbit.ts");
    expect(terbit).toMatch(/eq\(zatcaUnit\.status, "aktif"\)\)\)\s*\.for\("update"\)/);
    expect(terbit).toMatch(/icv: unit\.icv \+ 1/);
    expect(terbit).toMatch(/pih: unit\.hashTerakhir/);
    expect(terbit).toMatch(/\.set\(\{ icv: isi\.icv, hashTerakhir: bertanda\.hash \}\)/);
  });

  it("dokumen yang totalnya berbeda dari nota TIDAK terbit", () => {
    expect(baca("modules/zatca/terbit.ts")).toMatch(
      /dok\.total\.total !== halalah\(p\.harapan\.total\) \|\| dok\.total\.vat !== halalah\(p\.harapan\.vat\)/,
    );
  });
});

describe("arsip fiskal tak punya jalan hapus maupun jalan ubah", () => {
  it("tak ada penghapus dokumen; unit hanya bisa dihapus selagi draf", () => {
    expect(yangMemuat(/\.delete\(zatcaDokumen\)/)).toEqual([]);
    expect(yangMemuat(/\.delete\(zatcaUnit\)/)).toEqual(["modules/zatca/routes.ts"]);
    const rute = baca("modules/zatca/routes.ts");
    expect(rute.match(/\.delete\(zatcaUnit\)/g)).toHaveLength(1);
    expect(rute).toMatch(/\.delete\(zatcaUnit\)\s*\.where\(and\([^;]*eq\(zatcaUnit\.status, "draf"\)\)\)/);
  });

  it("pembaruan dokumen hanya menyentuh status pelaporan — isi bertanda tak pernah ditulis ulang", () => {
    const penulis = yangMemuat(/\.update\(zatcaDokumen\)/);
    expect(penulis).toEqual(["modules/zatca/lapor.ts", "modules/zatca/routes.ts"]);
    for (const rel of penulis) {
      for (const m of baca(rel).matchAll(/\.update\(zatcaDokumen\)\s*\.set\(\{([\s\S]*?)\}\)\s*\.where/g)) {
        const medan = [...m[1].matchAll(/(?:^|[,{\s])([A-Za-z]+)\s*:/g)].map((k) => k[1]);
        for (const k of medan) {
          expect(["status", "dilaporkan", "galat", "catatan", "cobaLagi", "percobaan", "kode", "pesan"], `${rel}: ${k}`).toContain(k);
        }
      }
    }
  });

  it("basis data: menghapus unit atau cabang tidak ikut melenyapkan arsip; ICV unik per unit", () => {
    const sql = mentah("drizzle/0135_zatca.sql");
    expect(sql).toMatch(/"zatca_dokumen_unit_id_zatca_unit_id_fk"[^;]*ON DELETE no action/);
    expect(sql).toMatch(/"zatca_unit_branch_id_branches_id_fk"[^;]*ON DELETE no action/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX "zatca_dokumen_urutan" ON "zatca_dokumen" USING btree \("unit_id","icv"\)/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX "zatca_unit_cabang" ON "zatca_unit" USING btree \("branch_id"\)/);
    // nota kredit merujuk nota lewat id TANPA kunci asing: arsip tak boleh ikut nasib barisnya
    expect(sql).not.toMatch(/zatca_dokumen_sale_id/);
  });

  it("perusahaan tak punya jalan hapus di luar reset demo", () => {
    expect(yangMemuat(/\.delete\(companies\)/)).toEqual(["lib/reset-demo.ts"]);
    expect(yangMemuat(/\.delete\(branches\)/)).toEqual([]);
  });
});

describe("kunci penanda dan rahasia unit tidak punya jalan keluar", () => {
  const rute = baca("modules/zatca/routes.ts");

  it("seluruh rute setelan hanya untuk pemilik", () => {
    expect(rute).toMatch(/new Hono<AppEnv>\(\)\s*\.use\("\*", requireRole\("owner"\)\)/);
    expect(baca("app.ts")).toMatch(/\.route\("\/zatca", zatcaRoutes\)/);
  });

  it("ringkasan yang dipulangkan tak pernah MEMILIH kolom rahasia", () => {
    const awal = rute.indexOf("async function status(");
    const akhir = rute.indexOf("function isiCsr(");
    expect(awal).toBeGreaterThan(-1);
    expect(akhir).toBeGreaterThan(awal);
    const ringkasan = rute.slice(awal, akhir);
    expect(ringkasan).not.toMatch(/zatcaUnit\.(kunci|rahasia|csr|sertifikat)\b/);
    expect(ringkasan).not.toMatch(/\.select\(\)/);
  });

  it("setiap balasan JSON rute = ringkasan, daftar dokumen, atau { ok }", () => {
    // Tiap `c.json(` diambil sampai akhir barisnya (yang berlanjut ke baris
    // berikut tercatat sebagai teks kosong lalu diperiksa baris sesudahnya).
    const balasan = [...rute.matchAll(/c\.json\(([^\n]*)\n\s*([^\n]*)/g)].map((m) => m[1].trim() || m[2].trim());
    expect(balasan).toHaveLength(7);
    const BOLEH = [
      'await status(c.get("auth").company_id!)))',
      "await status(companyId));",
      "{ ok: true });",
      "potongLarik(c, rows, BATAS_DAFTAR).map((r): DokumenZatcaDto => ({",
    ];
    for (const b of balasan) expect(BOLEH, b).toContain(b);
    // baris unit utuh (`select()`) hanya dibaca di aktivasi dan tak pernah jadi balasan
    expect(rute).not.toMatch(/c\.json\(\s*unit\b/);
    expect(rute).not.toMatch(/c\.json\([^)]*(kepatuhan|produksi|kunciPem)/);
  });

  it("DTO setelan tidak punya ruang untuk kunci, rahasia, CSR, atau sertifikat", () => {
    const tipe = readFileSync(fileURLToPath(new URL("../../../packages/shared/src/types.ts", import.meta.url)), "utf8");
    const awal = tipe.indexOf("export interface PenjualZatcaDto");
    const akhir = tipe.indexOf("export interface FiskalNotaDto");
    expect(awal).toBeGreaterThan(-1);
    expect(akhir).toBeGreaterThan(awal);
    expect(butaKomentar(tipe.slice(awal, akhir))).not.toMatch(/\b(kunci|rahasia|secret|csr|token|xml)\b\??:/);
    expect(butaKomentar(tipe.slice(awal, akhir))).not.toMatch(/\bsertifikat\??:/);
  });

  it("rahasia hanya dibuka di tiga tempat yang memakainya", () => {
    expect(yangMemuat(/bukaZatca\(/)).toEqual([
      "modules/zatca/klien.ts",
      "modules/zatca/lapor.ts",
      "modules/zatca/routes.ts",
      "modules/zatca/terbit.ts",
    ]);
    // kunci penanda (bukan rahasia API) hanya dibuka untuk menandatangani
    expect(yangMemuat(/bukaZatca\([^)]*"kunci"/)).toEqual(["modules/zatca/routes.ts", "modules/zatca/terbit.ts"]);
  });

  it("kunci penanda dibuat di server dan langsung disegel", () => {
    expect(rute).toMatch(/kunci: segelZatca\(companyId, cabang\.id, "kunci", kunci\)/);
    expect(rute).toMatch(/rahasia: segelZatca\(companyId, cabang\.id, "rahasia", produksi\.rahasia\)/);
    // badan permintaan tak punya medan kunci/sertifikat: pemilik tak bisa menanam miliknya
    const badan = rute.slice(rute.indexOf("const PenjualBody"), rute.indexOf("const DaftarQuery"));
    expect(badan).not.toMatch(/\b(kunci|sertifikat|rahasia|csr|url|alamatApi)\s*:/);
    expect(badan.match(/\.strict\(\)/g)).toHaveLength(2);
  });

  it("tak ada log yang bisa memuat kunci, header, atau isi dokumen", () => {
    for (const rel of semua.filter((r) => r.startsWith("modules/zatca/"))) {
      for (const m of baca(rel).matchAll(/console\.\w+\(([^)]*)\)/g)) {
        expect(m[1], `${rel}: ${m[0]}`).toMatch(/^\s*"[^"$]*"\s*$/);
      }
    }
  });
});

describe("tujuan pengiriman ditetapkan server", () => {
  const klien = baca("modules/zatca/klien.ts");

  it("alamat Fatoora hanya dari env; jalurnya daftar tertutup", () => {
    expect(klien.match(/fetch\(/g)).toHaveLength(1);
    expect(klien).toMatch(/fetch\(`\$\{env\.ZATCA_URL\}\$\{jalur\}`/);
    expect(klien).toMatch(/type Jalur = "\/compliance" \| "\/compliance\/invoices" \| "\/production\/csids" \| "\/invoices\/reporting\/single";/);
    expect(yangMemuat(/ZATCA_URL/).filter((r) => r.startsWith("modules/"))).toEqual(["modules/zatca/klien.ts"]);
  });

  it("pengalihan ditolak, ada batas waktu, balasan dibatasi", () => {
    expect(klien).toMatch(/redirect: "error"/);
    expect(klien).toMatch(/signal: AbortSignal\.timeout\(BATAS_WAKTU_MS\)/);
    expect(klien).toMatch(/terbaca < BATAS_BALASAN/);
  });

  it("selain modul zatca tak ada yang memanggil Fatoora", () => {
    expect(yangMemuat(/panggilZatca\(/)).toEqual(["modules/zatca/klien.ts", "modules/zatca/lapor.ts", "modules/zatca/routes.ts"]);
  });

  it("galat jaringan tidak diteruskan mentah ke layar", () => {
    expect(baca("modules/zatca/lapor.ts")).toMatch(/catch \{\s*await tunda\(b, "ZATCA belum dapat dihubungi"/);
    expect(baca("modules/zatca/routes.ts")).toMatch(/return gagal\("ZATCA belum dapat dihubungi\. Coba lagi dengan OTP baru\.", 502\)/);
  });
});

describe("pelapor", () => {
  const lapor = baca("modules/zatca/lapor.ts");

  it("dijadwalkan saat server hidup", () => {
    expect(baca("index.ts")).toMatch(/jadwalkanLaporZatca\(\)/);
  });

  it("klaim memakai kunci baris + sewa, dan menjaga urutan ICV per unit", () => {
    expect(lapor).toMatch(/\.for\("update", \{ skipLocked: true \}\)/);
    expect(lapor).toMatch(/notExists\(/);
    expect(lapor).toMatch(/lt\(lebihAwal\.icv, zatcaDokumen\.icv\)/);
  });

  it("kredensial ditolak dicatat di unit dan menahan antreannya — bukan menolak dokumen", () => {
    const i = lapor.indexOf("status === 401 || status === 403");
    expect(i).toBeGreaterThan(-1);
    const blok = lapor.slice(i, lapor.indexOf("status === 429", i));
    expect(blok).toMatch(/\.update\(zatcaUnit\)/);
    expect(blok).not.toMatch(/status: "ditolak"/);
  });
});

describe("kunci unit dan sertifikatnya tak bisa terpisah", () => {
  const rute = baca("modules/zatca/routes.ts");

  it("data penjual (dan kuncinya) hanya diganti selama unit MASIH draf saat ditulis", () => {
    // Syaratnya di UPDATE, bukan di pembacaan sebelumnya: aktivasi yang
    // selesai di antara keduanya tak boleh ditimpa kunci baru.
    const i = rute.indexOf('.put("/unit/:branchId"');
    const blok = rute.slice(i, rute.indexOf('.delete("/unit/:branchId"', i));
    expect(blok).toMatch(/\.update\(zatcaUnit\)\s*\.set\(nilai\)\s*\.where\(and\([^;]*eq\(zatcaUnit\.status, "draf"\)\)\)\s*\.returning\(/);
    expect(blok).toMatch(/\.onConflictDoNothing\(\{ target: zatcaUnit\.branchId \}\)\s*\.returning\(/);
    expect(blok).toMatch(/if \(!tersimpan\.length\) \{\s*throw new HTTPException\(409/);
  });

  it("aktivasi hanya menempelkan sertifikat ke kunci yang dipakainya, dan memeriksa hasilnya", () => {
    const i = rute.indexOf('.post("/unit/:branchId/aktifkan"');
    expect(i).toBeGreaterThan(-1);
    const blok = rute.slice(i, rute.indexOf('.post("/unit/:branchId/perbarui"', i));
    expect(blok).toMatch(/status: "aktif"/);
    expect(blok).toMatch(/eq\(zatcaUnit\.status, "draf"\),\s*eq\(zatcaUnit\.kunci, unit\.kunci\)/);
    expect(blok).toMatch(/if \(!jadi\) \{\s*throw new HTTPException\(409/);
  });
});

describe("pembaruan sertifikat unit aktif", () => {
  const rute = baca("modules/zatca/routes.ts");
  const awal = rute.indexOf('.post("/unit/:branchId/perbarui"');
  const blok = rute.slice(awal, rute.indexOf('.get("/dokumen"', awal));
  const daftar = rute.slice(rute.indexOf("async function daftarkanKeZatca("), rute.indexOf("export const zatcaRoutes"));

  it("hanya untuk unit yang SUDAH aktif, dengan kunci penanda BARU yang dibuat di server", () => {
    expect(awal).toBeGreaterThan(-1);
    expect(blok).toMatch(/if \(unit\?\.status !== "aktif"\) \{\s*throw new HTTPException\(409/);
    expect(blok).toMatch(/const kunci = buatKunciPrivatPem\(\);/);
    // kunci lama tak dibuka: yang didaftarkan kunci baru, bukan kunci yang sedang terpasang
    expect(blok).not.toMatch(/bukaZatca\(/);
    // data penjual dan serial unit tak berubah — CSR-nya disusun dari yang tersimpan
    expect(blok).toMatch(/isiCsr\(unit\.penjual, cabang\.nama, unit\.id\)/);
  });

  it("kunci, sertifikat, dan rahasia ditukar dalam SATU pernyataan bersyarat yang hasilnya diperiksa", () => {
    const tukar = /\.update\(zatcaUnit\)\s*\.set\(\{([\s\S]*?)\}\)\s*\.where\(([\s\S]*?)\)\s*\.returning\(/.exec(blok);
    expect(tukar).not.toBeNull();
    const [, medan, syarat] = tukar!;
    for (const m of ["kunci: segelZatca(companyId, cabang.id, \"kunci\", kunci)", "csr,", "sertifikat: produksi.token", "rahasia: segelZatca(companyId, cabang.id, \"rahasia\", produksi.rahasia)", "sertifikatSampai: produksi.berlakuSampai", "galat: null"]) {
      expect(medan, m).toContain(m);
    }
    // ICV, hash rantai, data penjual, dan status TIDAK ikut ditulis: rantainya berlanjut
    expect(medan).not.toMatch(/\b(icv|hashTerakhir|penjual|status)\s*:/);
    expect(syarat).toMatch(/eq\(zatcaUnit\.status, "aktif"\),\s*eq\(zatcaUnit\.kunci, unit\.kunci\)/);
    expect(blok.match(/\.update\(zatcaUnit\)/g)).toHaveLength(1);
    expect(blok).toMatch(/if \(!ditukar\) return false;/);
    expect(blok).toMatch(/if \(!jadi\) \{\s*throw new HTTPException\(409/);
  });

  it("antrean yang ditahan dilepas di transaksi yang sama — tanpa menyentuh dokumen yang sedang dipegang pelapor", () => {
    expect(blok).toMatch(/\.update\(zatcaDokumen\)\s*\.set\(\{ cobaLagi: new Date\(\) \}\)/);
    expect(blok).toMatch(/eq\(zatcaDokumen\.status, "menunggu"\),\s*gt\(zatcaDokumen\.cobaLagi, new Date\(Date\.now\(\) \+ SEWA_MS\)\)/);
    expect(baca("modules/zatca/lapor.ts")).toMatch(/export const SEWA_MS = /);
  });

  it("dokumen contoh mengambil nomor dari rantai HIDUP dengan baris unit terkunci", () => {
    // Unit aktif tetap berjualan selama pembaruan: nomornya tak boleh dibaca
    // di luar kunci baris yang juga dipegang penerbit faktur.
    expect(daftar).toMatch(/await db\.transaction\(async \(tx\) => \{\s*const \[ujung\] = await tx\s*\.select\(\{ icv: zatcaUnit\.icv, hashTerakhir: zatcaUnit\.hashTerakhir \}\)[\s\S]*?\.for\("update"\);/);
    expect(daftar).toMatch(/eq\(zatcaUnit\.status, unit\.status\),\s*eq\(zatcaUnit\.kunci, unit\.kunci\)/);
    expect(daftar).toMatch(/const icv = ujung\.icv \+ 1;/);
    expect(daftar).toMatch(/pih: ujung\.hashTerakhir,/);
    expect(daftar).toMatch(/await tx\s*\.update\(zatcaUnit\)\s*\.set\(\{ icv, hashTerakhir: bertanda\.hash \}\)/);
    // nomor tak pernah diambil dari baris yang dibaca pemanggil sebelum pendaftaran dimulai
    expect(daftar).not.toMatch(/unit\.icv|unit\.hashTerakhir/);
  });

  it("pendaftaran tak menulis kunci atau sertifikat; kegagalannya hanya dicatat di unit yang masih draf", () => {
    for (const m of daftar.matchAll(/\.update\(zatcaUnit\)\s*\.set\(\{([\s\S]*?)\}\)/g)) {
      expect(m[1]).not.toMatch(/\b(kunci|csr|sertifikat|rahasia|status)\s*:/);
    }
    expect(daftar).toMatch(/if \(unit\.status === "draf"\) \{\s*await db\s*\.update\(zatcaUnit\)\s*\.set\(\{ galat: pesan, galatPada: new Date\(\) \}\)\s*\.where\(and\([^;]*eq\(zatcaUnit\.status, "draf"\)\)\);/);
    // dan tak memanggil `gagal` dari dalam transaksi yang mengunci baris unit
    const trx = /await db\.transaction\(async \(tx\) => \{([\s\S]*?)\n    \}\);/.exec(daftar);
    expect(trx).not.toBeNull();
    expect(trx![1]).not.toMatch(/gagal\(/);
  });

  it("kalimat galat unit menunjuk ke jalan pulihnya", () => {
    expect(baca("modules/zatca/lapor.ts")).toMatch(/Perbarui sertifikat unit ini dengan OTP baru dari portal Fatoora\./);
  });
});

describe("kalimat galat mesin fiskal", () => {
  it("mesin hanya melempar GalatZatca; tepi HTTP tak meneruskan pesan galat lain", async () => {
    const mesin = ["der", "kunci", "csr", "sertifikat", "sertifikat-uji", "dokumen", "tanda", "periksa"];
    for (const m of mesin) expect(baca(`modules/zatca/${m}.ts`), m).not.toMatch(/throw new Error\(/);
    const { GalatZatca, alasanZatca } = await import("../src/modules/zatca/galat");
    expect(alasanZatca(new GalatZatca("VAT tidak cocok"))).toBe("VAT tidak cocok");
    expect(alasanZatca(new Error('Failed query: select "kunci" from "zatca_unit"'))).toBe("sebab tidak dikenali");
    expect(alasanZatca("teks", "XML tidak terbaca")).toBe("XML tidak terbaca");
  });
});
