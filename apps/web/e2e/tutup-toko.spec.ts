import { expect, test } from "@playwright/test";
import { BASE, OWNER_EMAIL, OWNER_PASS, masukLewatSesi, sesiApi } from "./util";

/**
 * LAPORAN TUTUP TOKO (permintaan pemilik 2026-12-10, poin 5): satu lembar akhir
 * hari. Layar hanya menampilkan angka server — jadi barisnya harus sama dengan
 * balasan API, dan tombol cetak tersedia.
 */
test("owner membuka Laporan → Tutup Toko: shift hari ini sama dengan API", async ({
  page,
  request,
}) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const lap = (await (
    await request.get(`${BASE}/api/laporan/tutup-toko?branch_id=all`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json()) as { shift: unknown[]; shift_masih_terbuka: number };

  await page.goto("/laporan/tutup-toko");
  await expect(page.getByTestId("laporan-tutup-toko")).toBeVisible();
  await expect(page.getByRole("link", { name: /Tutup Toko/ })).toBeVisible();
  await expect(page.getByTestId("cetak-tutup-toko")).toBeVisible();
  await expect(page.getByTestId("baris-shift-tutup-toko")).toHaveCount(
    lap.shift.length,
  );
  await expect(page.getByTestId("shift-masih-terbuka")).toHaveCount(
    lap.shift_masih_terbuka > 0 ? 1 : 0,
  );
  await expect(page.getByTestId("total-selisih")).toContainText(
    "Total selisih",
  );
});
