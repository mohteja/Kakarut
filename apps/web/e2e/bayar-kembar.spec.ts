/**
 * PESANAN YANG SAMA PERSIS DIBAYAR LAGI (laporan pemilik 2026-12-30).
 *
 * Satu pembelian tercatat tiga kali dalam satu menit. Server kini menahan
 * pembayaran yang isinya sama dengan yang baru saja tercatat sampai kasirnya
 * menekan sekali lagi (`penjualan/kembar.ts`; aturannya dijaga verify-api §380).
 *
 * Yang dijaga di sini layarnya: kabarnya terbaca utuh di lembar bayar, lembarnya
 * tidak tertutup, dan dua jalan yang disebut kabar itu memang ada.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { absenMasuk, BASE, KASIR_EMAIL, KASIR_PASS, masukLewatSesi, pastikanShiftTerbuka, pilihMeja } from "./util";

const MENU = "Alpukat Sultan";
let tamu = "";
let token = "";

/** Nomor nota tamu ini yang tercatat di SERVER, terbaru dulu. */
async function nota(request: APIRequestContext) {
  const r = await request.get(`${BASE}/api/penjualan`, { headers: { Authorization: `Bearer ${token}` } });
  return ((await r.json()) as { nomor: string; konsumen: string | null }[])
    .filter((n) => n.konsumen === tamu)
    .map((n) => n.nomor);
}
const keranjang = (page: Page) => page.getByPlaceholder(/tanpa gula/);
const simpan = (page: Page) => page.getByRole("button", { name: /Simpan & Cetak/ });
const kabar = (page: Page) => page.getByText("Pesanan yang sama persis sudah dibayar");

async function bukaLembarBayar(page: Page) {
  await page.getByRole("button", { name: /Lanjut →/ }).click();
  await page.getByRole("button", { name: /Lanjut ke Pembayaran/ }).click();
  await expect(simpan(page)).toBeVisible();
}
/** Dari meja kosong sampai tombol terakhir lembar bayar, belum ditekan. */
async function susunPesanan(page: Page) {
  await pilihMeja(page, "Kasir & Take Away");
  await page.getByPlaceholder("Nama konsumen").fill(tamu);
  await page.getByRole("button", { name: "Minuman Segar" }).click();
  await page.getByRole("button", { name: new RegExp(MENU) }).first().click();
  await expect(keranjang(page)).toHaveCount(1);
  await bukaLembarBayar(page);
  await page.getByRole("button", { name: /Uang pas/ }).click();
}
/** Pesanan pertama dibayar, lalu yang sama persis disusun lagi. */
async function sampaiPembayaranKedua(page: Page) {
  await susunPesanan(page);
  await simpan(page).click();
  await expect(page.locator("#struk-print")).toHaveCount(1);
  await page.getByRole("button", { name: "Transaksi Baru" }).click();
  await susunPesanan(page);
}
async function sampaiDitahan(page: Page, request: APIRequestContext) {
  await sampaiPembayaranKedua(page);
  await simpan(page).click();

  const [pertama] = await nota(request);
  await expect(kabar(page)).toContainText(`(${pertama})`);
  await expect(kabar(page)).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#struk-print")).toHaveCount(0);
  expect(await nota(request), "belum ada nota kedua").toEqual([pertama]);
  return pertama;
}

test.beforeEach(async ({ page, request }) => {
  tamu = `Tamu Kembar ${Date.now() % 1_000_000}`;
  token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
});

test("pembelian baru yang kebetulan sama: tombol yang sama ditekan sekali lagi, dan notanya tercatat", async ({ page, request }) => {
  const pertama = await sampaiDitahan(page, request);

  // Yang lebih cepat dari dua detik dianggap ketukan ganda, bukan jawaban.
  await page.waitForTimeout(2100);
  await simpan(page).click();
  await expect(page.locator("#struk-print")).toHaveCount(1);
  const [kedua, ...lama] = await nota(request);
  expect(lama).toEqual([pertama]);
  await expect(page.locator("#struk-print")).toContainText(kedua);
});

test("pesanan yang tadi: keranjangnya dikosongkan, dan notanya tetap satu", async ({ page, request }) => {
  const pertama = await sampaiDitahan(page, request);

  await page.getByRole("button", { name: /Ubah pesanan/ }).click();
  await page.getByRole("button", { name: "← Kembali", exact: true }).click();
  await page.getByRole("button", { name: "Kurangi jumlah" }).click();
  await expect(keranjang(page)).toHaveCount(0);
  expect(await nota(request)).toEqual([pertama]);

  // Tamu berikutnya belum membayar apa pun; kabar tadi bukan tentang pesanannya.
  await page.getByRole("button", { name: /Dragon Banana Bliss/ }).first().click();
  await expect(keranjang(page)).toHaveCount(1);
  await bukaLembarBayar(page);
  await expect(kabar(page)).toHaveCount(0);
});

test("lembarnya ditutup selagi menunggu jawaban: kabarnya masih terbaca saat dibuka lagi", async ({ page }) => {
  await sampaiPembayaranKedua(page);
  let lepas = () => {};
  const ditutup = new Promise<void>((r) => { lepas = r; });
  await page.route("**/api/penjualan", async (kiriman) => {
    await ditutup;
    await kiriman.continue();
  });
  const jawaban = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/api/penjualan"));
  await simpan(page).click();
  await page.getByRole("button", { name: "Tutup", exact: true }).click();
  lepas();
  expect((await jawaban).status()).toBe(400);

  await bukaLembarBayar(page);
  await expect(kabar(page)).toBeVisible();
});
