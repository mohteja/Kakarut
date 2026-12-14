/**
 * Tata letak tahap 1 (2026-12-12): menu samping berkelompok, kasir HP dengan
 * bilah keranjang di bawah, kategori kasir satu baris.
 *
 * Ketiganya perubahan TAMPILAN, dan justru karena itu perlu uji sendiri: spec
 * lain berjalan di layar lebar, tempat keranjang selalu tampil dan bilah
 * bawahnya `md:hidden` — jadi alur HP bisa rusak total tanpa satu pun spec
 * memerah.
 */
import { expect, test } from "@playwright/test";
import {
  KASIR_EMAIL, KASIR_PASS, OWNER_EMAIL, OWNER_PASS,
  absenMasuk, kosongkanMeja, login, masukLewatSesi, pastikanShiftTerbuka, pilihMeja,
} from "./util";

test.describe("kasir di layar HP", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("menu tampil dulu; bilah bawah menghitung isi dan membuka keranjang", async ({ page, request }) => {
    const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
    await kosongkanMeja(request, token, "Meja 1");
    await login(page, KASIR_EMAIL, KASIR_PASS);
    await expect(page).toHaveURL(/\/kasir/);
    await pastikanShiftTerbuka(page);
    await pilihMeja(page, "Meja 1");

    // Keranjang TIDAK lagi menutupi menu; yang tampil bilahnya.
    const bilah = page.getByTestId("bilah-keranjang");
    await expect(bilah).toBeVisible();
    await expect(bilah).toContainText("Meja 1");
    await expect(bilah).toContainText("Keranjang kosong");
    await expect(page.getByRole("heading", { name: "Keranjang" })).toBeHidden();

    // Kategori satu baris, berapa pun jumlahnya (dulu 3–4 baris).
    const kotak = await page.getByTestId("baris-kategori").boundingBox();
    expect(kotak, "baris kategori tak dirender").not.toBeNull();
    expect(kotak!.height).toBeLessThan(60);

    // Kategori di luar layar tetap terjangkau, dan menunya masuk keranjang.
    await page.getByRole("button", { name: "Paket Premium" }).click();
    await page.getByRole("button", { name: /Premium Basooopa A/ }).click();
    await expect(bilah).toContainText(/1 item · Rp/);

    // Bilah → lembar keranjang, lengkap dengan tombol bayarnya.
    await bilah.click();
    await expect(page.getByRole("heading", { name: "Keranjang" })).toBeVisible();
    await expect(page.getByText("Kanal penjualan")).toBeVisible();
    await expect(page.getByRole("button", { name: /Lanjut →/ })).toBeVisible();
    await expect(bilah).toHaveCount(0);

    // …dan jalan pulangnya ke menu.
    await page.getByTestId("keranjang-kembali").click();
    await expect(bilah).toBeVisible();
    await expect(page.getByRole("heading", { name: "Keranjang" })).toBeHidden();
  });
});

test("menu samping: kelompok dilipat, pilihannya diingat, halaman aktif membukanya", async ({ page, request }) => {
  // Sesi ditanam: jatah /auth/login (10 per 5 menit per akun) dipakai spec
  // yang memang menguji layar login.
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  const nav = page.locator("aside nav");
  const tombol = (id: string) => page.getByTestId(`nav-grup-${id}`).getByRole("button").first();

  // Bawaan: Penjualan terbuka, Pengaturan terlipat.
  await expect(tombol("penjualan")).toHaveAttribute("aria-expanded", "true", { timeout: 10_000 });
  await expect(tombol("pengaturan")).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByRole("link", { name: /Riwayat Transaksi/ })).toBeVisible();
  await expect(nav.getByRole("link", { name: /Supplier/ })).toBeHidden();

  // Melipat Penjualan bertahan setelah muat ulang.
  await tombol("penjualan").click();
  await expect(nav.getByRole("link", { name: /Riwayat Transaksi/ })).toBeHidden();
  await page.reload();
  await expect(tombol("penjualan")).toHaveAttribute("aria-expanded", "false", { timeout: 10_000 });
  await expect(nav.getByRole("link", { name: /Riwayat Transaksi/ })).toBeHidden();

  // Halaman di kelompok terlipat → kelompoknya terbuka sendiri, tautan aktifnya terlihat.
  await page.goto("/pengaturan/supplier");
  await expect(nav.getByRole("link", { name: /Supplier/ })).toBeVisible({ timeout: 10_000 });
  await expect(tombol("pengaturan")).toHaveAttribute("aria-expanded", "true");
  // Lihat Menu (/menu/lihat) TIDAK ikut membuka Menu & Bahan walau "/menu" berawalan sama.
  await page.goto("/menu/lihat");
  await expect(tombol("menu")).toHaveAttribute("aria-expanded", "false");
});
