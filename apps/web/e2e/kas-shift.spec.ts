import { expect, test } from "@playwright/test";
import {
  BASE,
  KASIR_EMAIL,
  KASIR_PASS,
  masukLewatSesi,
  pastikanShiftTerbuka,
  sesiApi,
} from "./util";

/**
 * KAS MASUK / KELUAR LACI (permintaan pemilik 2026-12-10): kasir mencatat uang
 * laci di luar penjualan di Tutup Kasir; kas seharusnya ikut bergeser.
 */
test("kasir mencatat kas keluar di Tutup Kasir → tercatat & kas keluar bertambah", async ({
  page,
  request,
}) => {
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  const { token } = await sesiApi(request, KASIR_EMAIL, KASIR_PASS);
  const h = { Authorization: `Bearer ${token}` };
  const sebelum = (await (
    await request.get(`${BASE}/api/shift/aktif`, { headers: h })
  ).json()) as {
    uang_fisik: number | null;
    kas_keluar: number;
  };
  test.skip(
    sebelum.uang_fisik != null,
    "hitungan laci shift ini sudah dikunci — kas tak bisa dicatat",
  );

  await page.goto("/kasir/tutup");
  const panel = page.getByTestId("kas-shift");
  await panel.getByTestId("kas-jenis-keluar").click();
  await panel.getByLabel("Nominal kas").fill("1250");
  await panel.getByLabel("Keterangan kas").fill("uji e2e beli es batu");
  await panel.getByTestId("catat-kas").click();
  await expect(
    panel.getByTestId("baris-kas").filter({ hasText: "uji e2e beli es batu" }),
  ).toBeVisible();

  await expect
    .poll(async () => {
      const s = (await (
        await request.get(`${BASE}/api/shift/aktif`, { headers: h })
      ).json()) as {
        kas_keluar: number;
      };
      return s.kas_keluar - sebelum.kas_keluar;
    })
    .toBe(1250);
});
