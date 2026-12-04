import { expect, test } from "@playwright/test";
import type { LaporanTutupToko } from "@kakarut/shared";
import { formatRupiah } from "../src/lib/format";
import { BASE, OWNER_EMAIL, OWNER_PASS, masukLewatSesi, sesiApi } from "./util";

test("laporan tutup toko mencetak penerimaan, shift, dan rincian tanggal terpilih", async ({ page, request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const response = await request.get(`${BASE}/api/laporan/tutup-toko?branch_id=all`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok()).toBe(true);
  const data: LaporanTutupToko = await response.json();
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto(`/laporan/tutup-toko?dari=${data.tanggal}&sampai=${data.tanggal}`);
  await expect(page.getByRole("button", { name: "Cetak laporan" })).toBeEnabled();

  const cetak = page.locator("body > #dokumen-print");
  await expect(cetak).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#root")).toBeHidden();
  await expect(cetak.getByRole("heading", { name: "Laporan tutup toko" })).toBeVisible();
  for (const judul of ["Metode pembayaran", "Rekonsiliasi shift", "Rincian sumber"]) {
    await expect(cetak.getByRole("heading", { name: judul })).toBeVisible();
  }
  const penerimaan = cetak.locator("dl > div").filter({ hasText: "Penerimaan bersih" });
  await expect(penerimaan.locator("dd")).toHaveText(formatRupiah(data.penerimaan_bersih));
  if (data.sumber.length) await expect(cetak).toContainText(data.sumber.at(-1)!.keterangan);
});
