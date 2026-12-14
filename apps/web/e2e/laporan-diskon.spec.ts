import { expect, test } from "@playwright/test";
import { BASE, OWNER_EMAIL, OWNER_PASS, masukLewatSesi, sesiApi } from "./util";
import { formatRupiah } from "../src/lib/format";

/**
 * LAPORAN DISKON (permintaan pemilik 2026-12-03): tiap diskon kasir beralasan,
 * yang di atas batas tercatat dengan pemberi PIN. Angkanya milik server.
 */
test("Laporan Diskon: total dari server, baris beralasan & ber-PIN, unduh CSV", async ({ page, request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const lap = (await (
    await request.get(`${BASE}/api/laporan/diskon?branch_id=all`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json()) as { total_diskon: number; jumlah_dengan_pin: number; rows: unknown[] };
  expect(lap.jumlah_dengan_pin, "PREMIS: verify-api §341 memberi diskon ber-PIN hari ini").toBeGreaterThan(0);

  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/laporan/diskon");
  await expect(page.getByTestId("total-diskon")).toHaveText(formatRupiah(lap.total_diskon));
  await expect(page.getByTestId("baris-diskon").filter({ hasText: /PIN \S/ }).first()).toBeVisible();
  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByTestId("unduh-csv-diskon").click()]);
  expect(csv.suggestedFilename()).toMatch(/^diskon-.+\.csv$/);
});
