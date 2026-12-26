/**
 * SESI HABIS DI TENGAH PESANAN (UAT 2026-12-24, temuan 6).
 *
 * Sesi berumur 12 jam: kasir yang masuk pukul 08.00 dikeluarkan pukul 20.00, di
 * tengah apa pun yang sedang ia kerjakan. Layar login mengatakan sebabnya
 * (`sesi-berakhir.spec.ts`), tapi pesanan yang belum dibayar hilang, karena
 * perpindahannya memuat ulang seluruh dokumen dan keranjangnya hanya hidup di
 * memori.
 *
 * Yang diukur di sini satu putaran utuh di peramban: keranjang terisi → server
 * menolak tokennya → login → keranjangnya kembali, DAN hanya untuk orang yang
 * mengetiknya.
 *
 * LOGINNYA LEWAT LAYAR, jawabannya sesi yang sudah dibeli sekali untuk seluruh
 * suite (`sesiApi`): `/auth/login` dibatasi 10 per 5 menit per akun.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  KASIR_EMAIL, KASIR_PASS, absenMasuk, kosongkanMeja, pastikanShiftTerbuka, pilihMeja, sesiApi,
} from "./util";

const MEJA = "Meja 4";
const MENU = /Premium Basooopa A/;

/** `sub` lain = orang lain di mata aplikasi, walau tokennya sama. */
async function masuk(page: Page, request: APIRequestContext, sub?: string) {
  const sesi = await sesiApi(request, KASIR_EMAIL, KASIR_PASS);
  const user = { ...(sesi.user as object), ...(sub ? { sub } : {}) };
  await page.route("**/api/auth/login", (r) => r.fulfill({ json: { ...sesi, user } }), { times: 1 });
  await page.getByLabel("Email").fill(KASIR_EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(KASIR_PASS);
  await page.getByRole("button", { name: "Masuk" }).click();
  await expect(page).toHaveURL(/\/kasir/);
}

/** Server tak lagi menerima token ini — 12 jam lewat, password diganti, atau akun dinonaktifkan. */
async function sesiDitolakServer(page: Page) {
  await page.evaluate(() => {
    const sesi = JSON.parse(window.localStorage.getItem("kakarut.auth")!);
    window.localStorage.setItem("kakarut.auth", JSON.stringify({ ...sesi, token: "token.yang.dicabut" }));
  });
}

/** Baris keranjang, dihitung dari kotak catatannya — satu per baris. */
const catatan = (page: Page) => page.getByPlaceholder(/tanpa gula/);

async function isiKeranjang(page: Page) {
  await pilihMeja(page, MEJA);
  await page.getByRole("button", { name: "Paket Premium" }).click();
  await page.getByRole("button", { name: MENU }).click();
  await catatan(page).fill("tanpa sambal");
  await page.getByPlaceholder("Nama konsumen").fill("Tamu Meja Empat");
}

test.beforeEach(async ({ page, request }) => {
  const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await kosongkanMeja(request, token, MEJA);
  await page.goto("/login");
  await masuk(page, request);
  await pastikanShiftTerbuka(page);
});

test("kasir yang sama masuk lagi: pesanannya kembali, dan pembayaran yang sempat tercatat tidak tercatat dua kali", async ({ page, request }) => {
  await isiKeranjang(page);
  await page.getByRole("button", { name: /Lanjut →/ }).click();
  await page.getByRole("button", { name: /Lanjut ke Pembayaran/ }).click();
  await page.getByRole("button", { name: /Uang pas/ }).click();

  // Server mencatat penjualannya, tapi jawabannya tak sampai ke kasir.
  let nomor = "";
  await page.route("**/api/penjualan", async (r) => {
    nomor = ((await (await r.fetch()).json()) as { sale: { nomor: string } }).sale.nomor;
    await r.fulfill({ status: 504, json: { error: "Jawaban terlambat" } });
  }, { times: 1 });
  const bayar = page.getByRole("button", { name: /Simpan & Cetak/ });
  await bayar.click();
  await expect.poll(() => nomor).toMatch(/PUSAT-\d{8}-\d{4}/);

  // Kasir mencoba lagi, dan saat itulah sesinya ternyata sudah berakhir.
  await sesiDitolakServer(page);
  await expect(bayar).toBeEnabled();
  await bayar.click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText(/Sesi Anda berakhir/)).toBeVisible();

  await masuk(page, request);
  await expect(catatan(page)).toHaveCount(1);
  await expect(catatan(page)).toHaveValue("tanpa sambal");
  await expect(page.getByPlaceholder("Nama konsumen")).toHaveValue("Tamu Meja Empat");
  await expect(page.getByRole("button", { name: new RegExp(`Meja\\s*${MEJA}`) })).toBeVisible();
  // Mejanya sudah terpilih, jadi pemilih meja tak menghalangi.
  await expect(page.getByRole("heading", { name: "Pilih Meja" })).toHaveCount(0);

  await page.getByRole("button", { name: /Lanjut →/ }).click();
  await page.getByRole("button", { name: /Lanjut ke Pembayaran/ }).click();
  await page.getByRole("button", { name: /Simpan & Cetak/ }).click();
  await expect(page.locator("#struk-print")).toContainText(nomor);
  await page.getByRole("button", { name: "Transaksi Baru" }).click();
  await expect(catatan(page)).toHaveCount(0);
});

test("kasir lain yang masuk tidak menerima keranjang kasir sebelumnya", async ({ page, request }) => {
  await isiKeranjang(page);
  await sesiDitolakServer(page);
  await page.getByRole("button", { name: MENU }).click();
  await expect(page).toHaveURL(/\/login/);

  await masuk(page, request, "11111111-2222-4333-8444-555555555555");
  await expect(page.getByRole("heading", { name: "Pilih Meja" })).toBeVisible();
  await expect(catatan(page)).toHaveCount(0);

  // …dan kasir pertama yang kembali sesudahnya pun mulai dari kosong.
  await sesiDitolakServer(page);
  await page.goto("/kasir");
  await expect(page).toHaveURL(/\/login/);
  await masuk(page, request);
  await expect(page.getByRole("heading", { name: "Pilih Meja" })).toBeVisible();
  await expect(catatan(page)).toHaveCount(0);
});

test("keluar sendiri: keranjangnya tidak dititipkan", async ({ page, request }) => {
  await isiKeranjang(page);
  // Token suite dipakai bersama; pencabutannya di server dicegat di sini.
  await page.route("**/api/auth/logout", (r) => r.fulfill({ json: { ok: true } }));
  await page.getByRole("button", { name: "Keluar" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await masuk(page, request);
  await expect(page.getByRole("heading", { name: "Pilih Meja" })).toBeVisible();
  await expect(catatan(page)).toHaveCount(0);
});

test("sesinya diakhiri tab lain: keranjang di tab ini ikut selamat", async ({ page, request, context }) => {
  await isiKeranjang(page);
  // Tab lain yang lebih dulu tahu sesinya mati menghapus sesi bersama itu.
  const lain = await context.newPage();
  await lain.goto("/privasi");
  await lain.evaluate(() => window.localStorage.removeItem("kakarut.auth"));
  await expect(page).toHaveURL(/\/login/);
  // Selebar HP keranjangnya lembar yang tertutup; yang terputus harus langsung tampak.
  await page.setViewportSize({ width: 390, height: 844 });
  await masuk(page, request);
  await expect(catatan(page)).toHaveValue("tanpa sambal");
  await expect(catatan(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pilih Meja" })).toHaveCount(0);
});
