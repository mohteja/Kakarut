import { expect, test } from "@playwright/test";
import {
  KASIR_EMAIL,
  KASIR_PASS,
  absenMasuk,
  kosongkanMeja,
  login,
  pastikanShiftTerbuka,
  pilihMeja,
} from "./util";

/**
 * PEMBAYARAN CAMPURAN (permintaan pemilik 2026-12-11, poin 3): QRIS sebagian,
 * sisanya tunai — struk mencetak tiap porsinya.
 */
test("kasir: bayar QRIS 5.000 + sisanya tunai → struk menulis Campuran & kedua porsi", async ({
  page,
  request,
}) => {
  const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await kosongkanMeja(request, token, "Meja 3");
  await login(page, KASIR_EMAIL, KASIR_PASS);
  await expect(page).toHaveURL(/\/kasir/);
  await pastikanShiftTerbuka(page);
  await pilihMeja(page, "Meja 3");

  await page.getByRole("button", { name: "Paket Premium" }).click();
  await page.getByRole("button", { name: /Premium Basooopa A/ }).click();
  await page.getByRole("button", { name: /Lanjut →/ }).click();
  await page.getByRole("button", { name: /Lanjut ke Pembayaran/ }).click();

  await page.getByTestId("tambah-porsi-bayar").click();
  const porsi = page.getByTestId("porsi-bayar");
  await porsi.getByLabel("Metode porsi lain").selectOption("qris");
  await porsi.getByLabel("Nominal porsi lain").fill("5000");
  await expect(porsi).toContainText(/Sisa Rp.*dibayar tunai/);
  // Porsi yang menutup seluruh total menahan tombol simpan.
  await porsi.getByLabel("Nominal porsi lain").fill("99000000");
  await expect(
    page.getByRole("button", { name: /Simpan & Cetak/ }),
  ).toBeDisabled();
  await porsi.getByLabel("Nominal porsi lain").fill("5000");

  await page.getByRole("button", { name: /Uang pas/ }).click();
  await page.getByRole("button", { name: /Simpan & Cetak/ }).click();

  const struk = page.locator("#struk-print");
  await expect(struk).toHaveCount(1);
  await expect(struk).toContainText("Campuran");
  await expect(struk.getByTestId("porsi-struk-qris")).toContainText("5.000");
  await expect(struk.getByTestId("porsi-struk-tunai")).toHaveCount(1);
  await page.getByRole("button", { name: "Transaksi Baru" }).click();
});
