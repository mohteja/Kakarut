/**
 * STRUK VIA WHATSAPP — dari struk sungguhan di DOM, bukan dari fungsi teksnya.
 *
 * Yang tak bisa dijawab uji unit `struk-wa.test.ts`: nomor member nota ikut
 * terisi di panel, tautannya benar-benar membawa struk NOTA INI (nomornya,
 * totalnya, nama konsumennya), nomor yang tak sah mematikan tautannya, dan
 * mengosongkan nomor tetap memberi tautan (WhatsApp meminta pilih kontak).
 * Tautannya tidak diklik — membuka WhatsApp bukan urusan peramban uji.
 */
import { expect, test } from "@playwright/test";
import {
  KASIR_EMAIL,
  KASIR_PASS,
  absenMasuk,
  kosongkanMeja,
  masukLewatSesi,
  pastikanShiftTerbuka,
  pilihMeja,
} from "./util";

test("kasir: struk → Kirim WA membawa nota ini ke nomor member", async ({ page, request }) => {
  const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await kosongkanMeja(request, token, "Meja 4");
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  await pilihMeja(page, "Meja 4");

  await page.getByRole("button", { name: "Paket Premium" }).click();
  await page.getByRole("button", { name: /Premium Basooopa A/ }).click();
  // Menu dan mejanya sama dengan nota `muat-ulang-di-tengah-pesanan.spec.ts`.
  // Tanpa catatan ini, dua spec yang berdekatan waktunya dianggap pembayaran kembar.
  await page.getByPlaceholder(/tanpa gula/).fill(`struk WA ${Date.now() % 100_000}`);
  await page.getByPlaceholder("Nama konsumen").fill("Tamu Struk WA");
  await page.getByPlaceholder("No. WhatsApp").fill("0812 3456 7001");

  await page.getByRole("button", { name: /Lanjut →/ }).click();
  await page.getByRole("button", { name: /Lanjut ke Pembayaran/ }).click();
  await page.getByRole("button", { name: /Uang pas/ }).click();
  await page.getByRole("button", { name: /Simpan & Cetak/ }).click();

  await expect(page.locator("#struk-print")).toContainText("TOTAL");
  const nomorStruk = (await page.locator("#struk-print").innerText()).match(/PUSAT-\d{8}-\d{4}/)?.[0];
  expect(nomorStruk, "premis: nomor struk terbaca").toBeTruthy();

  await page.getByRole("button", { name: /Kirim WA/ }).click();
  const panel = page.getByTestId("panel-struk-wa");
  const nomor = panel.getByLabel("Nomor WhatsApp pembeli");
  await expect(nomor, "nomor member nota tak ikut terisi").toHaveValue(/81234567001$/);

  const tautan = panel.getByRole("link", { name: "Buka WhatsApp" });
  const href = (await tautan.getAttribute("href")) ?? "";
  expect(href.startsWith("https://wa.me/6281234567001?text="), href).toBe(true);
  const teks = decodeURIComponent(href.split("?text=")[1] ?? "");
  expect(teks).toContain(`Struk *${nomorStruk}*`);
  expect(teks).toContain("Atas nama: Tamu Struk WA");
  expect(teks).toContain("Premium Basooopa A");
  expect(teks).toMatch(/\*TOTAL: Rp[\d.]+\*/);
  expect(teks, "nomor WA pembeli tak boleh ikut di isi struk").not.toContain("34567001");

  // Nomor tak sah → tak ada tautan, tombolnya mati, dan alasannya tampil.
  await nomor.fill("12345");
  await expect(panel.getByText(/tidak valid/)).toBeVisible();
  await expect(tautan).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Buka WhatsApp" })).toBeDisabled();

  // Dikosongkan → tetap bisa dikirim; WhatsApp meminta pilih kontak.
  await nomor.fill("");
  await expect(tautan).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/);
});
