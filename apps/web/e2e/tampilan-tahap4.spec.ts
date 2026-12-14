/**
 * Tata letak tahap 4 (2026-12-12): emoji-sebagai-ikon di dalam halaman diganti
 * ikon garis, dan tombol/isian layar kasir di HP dibesarkan ke ≥44px.
 *
 * Dua-duanya DIUKUR DI PERAMBAN. Pasangan baca-sumbernya
 * `apps/server/test/ikon-bukan-emoji.test.ts`; yang itu tak bisa mengatakan
 * berapa piksel tinggi sebuah tombol, dan yang ini tak bisa menyisir 300 berkas.
 */
import { expect, test, type Page } from "@playwright/test";
import {
  KASIR_EMAIL, KASIR_PASS, OWNER_EMAIL, OWNER_PASS,
  absenMasuk, kosongkanMeja, masukLewatSesi, pastikanShiftTerbuka, pilihMeja,
} from "./util";

/** Emoji bergambar (bukan ✓ ✕ ★ dan bukan panah). */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{2604}\u{2606}-\u{260F}\u{2611}-\u{262F}\u{2631}-\u{26FF}\u{2B00}-\u{2BFF}]/u;

/**
 * Tombol/isian/tautan yang TAMPIL di layar kasir dan tingginya di bawah `batas`.
 * Kotak centang & radio dilewati: sasaran sentuhnya label di sebelahnya.
 */
async function terlaluPendek(page: Page, batas: number): Promise<string[]> {
  return page.evaluate((batas) => {
    const hasil: string[] = [];
    const akar = document.querySelector(".sentuh-hp");
    if (!akar) return ["PEMBUNGKUS .sentuh-hp TIDAK ADA"];
    for (const e of akar.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea")) {
      const t = (e as HTMLInputElement).type;
      if (["checkbox", "radio", "file", "hidden"].includes(t)) continue;
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (getComputedStyle(e).visibility === "hidden") continue;
      if (r.height < batas) {
        const nama = (e.getAttribute("aria-label") || e.textContent || (e as HTMLInputElement).placeholder || "")
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 40);
        hasil.push(`${Math.round(r.width)}x${Math.round(r.height)} <${e.tagName.toLowerCase()}> ${nama}`);
      }
    }
    return hasil;
  }, batas);
}

async function bukaKasirBerisi(page: Page) {
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
}

test.describe("kasir di layar HP: sasaran sentuh", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("pemilih meja, katalog, dan keranjang: tak ada tombol/isian di bawah 44px", async ({ page, request }) => {
    const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
    await kosongkanMeja(request, token, "Meja 1");
    await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
    await bukaKasirBerisi(page);

    // 1. Pemilih meja (terbuka sendiri) — dulu baris 38px dan pil "Kosongkan" 24px.
    await expect(page.getByRole("heading", { name: "Pilih Meja" })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("meja-pilih").first()).toBeVisible();
    expect(await terlaluPendek(page, 44), "pemilih meja").toEqual([]);

    // 2. Katalog — dulu chip kategori 32px dan isian cari 38px.
    await pilihMeja(page, "Meja 1");
    await expect(page.getByTestId("baris-kategori")).toBeVisible();
    expect(await terlaluPendek(page, 44), "katalog").toEqual([]);

    // 3. Keranjang berisi — dulu −/+ 28px, catatan 26px, tautan Riwayat 16px.
    await page.getByRole("button", { name: "Paket Premium" }).click();
    await page.getByRole("button", { name: /Premium Basooopa A/ }).click();
    await page.getByTestId("bilah-keranjang").click();
    await expect(page.getByRole("heading", { name: "Keranjang" })).toBeVisible();
    const kurang = page.getByRole("button", { name: "Kurangi jumlah" }).first();
    await expect(kurang, "PREMIS: baris keranjang dengan tombol −/+ tampil").toBeVisible();
    expect(await terlaluPendek(page, 44), "keranjang").toEqual([]);

    // Tombol −/+ juga cukup LEBAR — tinggi saja tak menolong ibu jari.
    const kotak = await kurang.boundingBox();
    expect(kotak!.width).toBeGreaterThanOrEqual(44);
  });
});

test.describe("kasir di layar lebar", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test("PASANGAN: aturan 44px tidak bocor ke desktop — tampilan rapatnya utuh", async ({ page, request }) => {
    const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
    await kosongkanMeja(request, token, "Meja 1");
    await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
    await bukaKasirBerisi(page);
    await pilihMeja(page, "Meja 1");
    await page.getByRole("button", { name: "Paket Premium" }).click();
    await page.getByRole("button", { name: /Premium Basooopa A/ }).click();
    const kurang = page.getByRole("button", { name: "Kurangi jumlah" }).first();
    await expect(kurang).toBeVisible();
    const kotak = await kurang.boundingBox();
    // 28px = `h-7 w-7` yang memang dirancang untuk tetikus.
    expect(kotak!.height).toBeLessThan(36);
    // …dan pengukur di atas memang BISA menemukan yang pendek: tanpa ini,
    // "daftar kosong" di uji HP bisa berarti pengukurnya buta.
    expect((await terlaluPendek(page, 44)).length).toBeGreaterThan(0);
  });
});

test.describe("ikon garis menggantikan emoji", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test("Stok: tab dan tombolnya berikon SVG, tanpa emoji", async ({ page, request }) => {
    await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
    await page.goto("/stok");
    const tabPerlengkapan = page.getByRole("button", { name: "Perlengkapan", exact: true });
    await expect(tabPerlengkapan).toBeVisible({ timeout: 10_000 });
    // Nama tombolnya kata saja (ikonnya `aria-hidden`), gambarnya SVG.
    await expect(tabPerlengkapan.locator("svg")).toHaveCount(1);

    const teks = await page.locator("main button, main a, main h1, main h2").allTextContents();
    expect(teks.length, "PREMIS: halaman Stok punya tombol untuk diperiksa").toBeGreaterThan(5);
    expect(teks.filter((t) => EMOJI.test(t))).toEqual([]);
  });

  test("sakelar tampilan Menu & HPP: 'Ikon' / 'Daftar' berikon, namanya tinggal kata", async ({ page, request }) => {
    await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
    await page.goto("/menu");
    for (const nama of ["Ikon", "Daftar"]) {
      const tombol = page.getByRole("button", { name: nama, exact: true });
      await expect(tombol).toBeVisible({ timeout: 10_000 });
      await expect(tombol.locator("svg")).toHaveCount(1);
      await expect(tombol).toHaveAttribute("aria-pressed", /true|false/);
    }
  });
});
