import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { butaKomentar } from "../src/scripts/buta-komentar";
import { jawabanHilang, kunciPesanan, type KunciPesanan } from "../../web/src/lib/idempoten";
import { daftarBerkas } from "./util/templat-html";

/**
 * SATU KUNCI UNTUK SATU PESANAN (UAT 2026-12-24, temuan 6).
 *
 * Server memulangkan hasil PERTAMA untuk `client_ref` yang sama, apa pun isi
 * kiriman keduanya. Di kasir itu salah dua arah:
 *
 *  - kunci baru untuk pesanan yang SAMA → penjualan atau bill kembar. Terukur
 *    25 Des 2026: `-0005` dan `-0006` untuk satu pembayaran, TA-7 dan TA-8
 *    untuk satu pesanan bawa pulang;
 *  - kunci lama untuk pesanan LAIN → struk orang lain, dan pesanan barunya tak
 *    pernah tercatat. Terukur di hari yang sama: "Tamu Baru" memesan es teh,
 *    struknya bakso polos milik "Tamu Lama".
 *
 * Putaran utuhnya di peramban ada di
 * `apps/web/e2e/muat-ulang-di-tengah-pesanan.spec.ts`, dan sisi server Open
 * Bill di §155 `scripts/verify-api.sh`.
 */
const web = (p: string) =>
  butaKomentar(readFileSync(new URL(`../../web/src/${p}`, import.meta.url), "utf8"));

describe("kunci ikut pesanannya", () => {
  /** Penandanya baris keranjang, satu tanda per baris: pembayaran maupun Open Bill. */
  const bayar = (lama: KunciPesanan | null, ...baris: string[]) => kunciPesanan(lama, baris);
  const pertama = bayar(null, "a", "b");

  it("kunci pertama UUID v4, dan tiap pesanan punya kuncinya sendiri", () => {
    expect(pertama.ref).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(bayar(null, "a", "b").ref).not.toBe(pertama.ref);
  });

  it.each([
    ["diulang apa adanya", ["a", "b"]],
    ["ditambah satu baris", ["a", "b", "c"]],
    ["dikurangi satu baris", ["b"]],
  ])("pesanan yang sama, %s → kunci yang sama", (_, baris) => {
    expect(bayar(pertama, ...baris).ref).toBe(pertama.ref);
  });

  it("semua barisnya sudah diganti → pesanan orang lain, kunci baru", () => {
    expect(bayar(pertama, "c").ref).not.toBe(pertama.ref);
  });

  it("baris yang ikut di percobaan kedua pun sudah terikat", () => {
    // [a,b] terkirim → [b,c] terkirim ulang → [c]. Server mungkin mencatat
    // [b,c]; kunci baru untuk [c] menagih c dua kali.
    const ulang = bayar(pertama, "b", "c");
    expect(bayar(ulang, "c").ref).toBe(pertama.ref);
    // Yang pertama tetap diingat: bisa jadi justru itu yang tercatat.
    expect(bayar(ulang, "a").ref).toBe(pertama.ref);
    expect(bayar(ulang, "d").ref).not.toBe(pertama.ref);
  });

  it("selamat dari penitipan: kuncinya utuh sesudah lewat JSON", () => {
    const titipan = JSON.parse(JSON.stringify(pertama)) as KunciPesanan;
    expect(bayar(titipan, "a", "b").ref).toBe(pertama.ref);
  });
});

describe("tak ada jawaban, atau jawabannya memang menolak", () => {
  const galat = (status: number, data?: Record<string, unknown>) =>
    Object.assign(new Error(`status ${status}`), { status, data });

  it.each([
    ["koneksi putus", galat(0)],
    ["server mati di tengah jalan", galat(502)],
    ["galat server", galat(500, { error: "Terjadi kesalahan pada server" })],
    ["kiriman yang tadi masih dikerjakan", galat(409, { sebab: "sedang_diproses" })],
  ])("%s → mungkin tercatat", (_, e) => expect(jawabanHilang(e)).toBe(true));

  it.each([
    ["stok kurang", galat(400, { error: "Stok tidak cukup" })],
    ["meja sudah punya bill", galat(409, { kode: "meja_sudah_ada_bill" })],
    ["galat di layar sendiri", new TypeError("x is undefined")],
    ["tak ada galat", null],
  ])("%s → pasti tidak tercatat", (_, e) => expect(jawabanHilang(e)).toBe(false));
});

describe("muat ulang yang ditawarkan aplikasi tidak membuang pesanan", () => {
  it("pesanannya dititipkan SEBELUM halamannya dibuang", () => {
    const badan = web("lib/muat-ulang.ts");
    const titip = badan.indexOf("titipkanKeranjang(true);");
    expect(titip).toBeGreaterThan(-1);
    expect(badan.indexOf("window.location.reload();")).toBeGreaterThan(titip);
  });

  it("tak ada tombol muat ulang yang lewat jalan lain", () => {
    const pemanggil = daftarBerkas("web").filter((b) => /location\s*\.\s*reload\b/.test(web(b)));
    // `BatasGalat` sengaja tidak menitipkan: isi yang baru saja menjatuhkan
    // layar tak boleh dipasang lagi begitu halamannya kembali.
    expect(pemanggil.sort()).toEqual(["components/BatasGalat.tsx", "lib/muat-ulang.ts"]);
  });
});
