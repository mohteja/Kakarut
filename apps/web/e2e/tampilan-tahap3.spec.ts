/**
 * Tata letak tahap 3 (2026-12-12): tombol kepala halaman diringkas ke menu
 * "Lainnya", kolom lanjutan Menu & HPP di balik satu tombol, istilah yang
 * menjelaskan dirinya, dan tombol Aksi yang tak lagi dua baris.
 */
import { expect, test } from "@playwright/test";
import { OWNER_EMAIL, OWNER_PASS, masukLewatSesi } from "./util";

test.use({ viewport: { width: 1366, height: 768 } });

test("Stok: satu tombol utama, sisanya di menu Lainnya", async ({ page, request }) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/stok");
  const utama = page.getByRole("link", { name: "SO Mingguan", exact: true });
  await expect(utama).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("link", { name: "SO Harian", exact: true })).toBeVisible();

  // Yang dulu berjajar di kepala halaman kini tidak tampil sebelum menunya dibuka.
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await page.getByTestId("menu-lainnya-tombol").click();
  const butir = await page.getByRole("menuitem").allTextContents();
  expect(butir).toEqual(["Riwayat SO", "Stok Awal", "SO Perlengkapan"]);

  // Esc menutup; butirnya benar-benar tautan yang berpindah halaman.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await page.getByTestId("menu-lainnya-tombol").click();
  await page.getByRole("menuitem", { name: "Riwayat SO" }).click();
  await expect(page).toHaveURL(/\/stok\/opname\/riwayat/);
});

test("Menu & HPP: Food Cost muat di layar laptop; rincian harga di balik tombol dan diingat", async ({
  page,
  request,
}) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/menu");
  const tabel = page.locator("table").first();
  await expect(tabel).toBeVisible({ timeout: 10_000 });
  const kepala = () => tabel.locator("thead th").allTextContents();

  // Bawaan ringkas: kolom lanjutan tidak dirender.
  expect((await kepala()).filter(Boolean)).toEqual(["Kode", "Menu", "HPP", "Harga Jual", "Food Cost"]);
  // Food Cost — kolom yang dulu terpotong — seluruhnya di dalam layar.
  const kotak = await tabel.locator("thead th", { hasText: "Food Cost" }).boundingBox();
  expect(kotak, "PREMIS: kepala Food Cost terukur").not.toBeNull();
  expect(kotak!.x + kotak!.width).toBeLessThanOrEqual(1366);

  const tombol = page.getByTestId("menu-rincian-harga");
  await expect(tombol).toHaveAttribute("aria-pressed", "false");
  await tombol.click();
  expect((await kepala()).filter(Boolean)).toEqual([
    "Kode",
    "Menu",
    "HPP",
    "HPP Dine-in",
    "Markup",
    "Harga Saran",
    "Saran Bulat",
    "Harga Jual",
    "Food Cost",
  ]);

  // Pilihannya diingat perangkat ini.
  await page.reload();
  await expect(page.getByTestId("menu-rincian-harga")).toHaveAttribute("aria-pressed", "true", {
    timeout: 10_000,
  });
  await page.getByTestId("menu-rincian-harga").click();
  await expect(page.getByTestId("menu-rincian-harga")).toHaveAttribute("aria-pressed", "false");
});

test("istilah: HPP menjelaskan dirinya saat disentuh", async ({ page, request }) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/menu");
  const hpp = page.getByRole("heading", { level: 1 }).getByTestId("istilah-hpp");
  await expect(hpp).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("istilah-arti")).toHaveCount(0);
  await hpp.click();
  await expect(page.getByTestId("istilah-arti")).toContainText("Harga Pokok Penjualan");
  // Balonnya di dalam layar, bukan terpotong di tepi.
  const kotak = await page.getByTestId("istilah-arti").boundingBox();
  expect(kotak!.x).toBeGreaterThanOrEqual(0);
  expect(kotak!.x + kotak!.width).toBeLessThanOrEqual(1366);
  await hpp.click();
  await expect(page.getByTestId("istilah-arti")).toHaveCount(0);
});

test("Karyawan: tombol Aksi satu baris", async ({ page, request }) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/pengaturan/karyawan");
  const aksi = page.getByRole("button", { name: "Aksi", exact: true }).first();
  await expect(aksi).toBeVisible({ timeout: 10_000 });
  const kotak = await aksi.boundingBox();
  // Satu baris teks 14px + padding ≈ 30px; dua baris ≈ 50px.
  expect(kotak!.height).toBeLessThan(40);
});

test("Beranda: angka penjualan berwarna gelap, bukan warna tombol", async ({ page, request }) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await expect(page).toHaveURL(/\/dashboard/);
  // Di dalam <main>: menu samping juga punya kelompok bernama "Penjualan".
  const label = page.locator("main").getByText("Penjualan", { exact: true }).first();
  await expect(label).toBeVisible({ timeout: 10_000 });
  const angka = label.locator("xpath=following-sibling::div[1]");
  await expect(angka).toContainText("Rp");
  await expect(angka).not.toHaveClass(/text-orange/);
});
