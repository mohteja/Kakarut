import { expect, test } from "@playwright/test";
import { BASE, OWNER_EMAIL, OWNER_PASS, masukLewatSesi, sesiApi } from "./util";

/**
 * SO HARIAN = DAILY SPOT CHECK (permintaan pemilik 2026-11-11, diubah
 * 2026-12-02): tiap bahan tampil dengan jumlah sistemnya; cukup tandai ada /
 * tidak ada — tanpa jumlah. Yang tidak ada (tanpa jumlah) menjadi "perlu
 * dihitung" di SO Mingguan (Weekly Full Count).
 */
test("SO Harian: ada / tidak ada tanpa jumlah → tersimpan; yang tidak ada jadi perlu dihitung", async ({
  page,
  request,
}) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/stok/cek-harian");
  await expect(page.getByTestId("status-cek-harian")).toBeVisible();
  await expect(page.getByTestId("status-opname-mingguan")).toBeVisible();
  // Pilih tempat dulu (2026-12-02) — owner boleh "Semua tempat".
  await expect(page.getByTestId("pilih-tempat-harian")).toBeVisible();
  await page.getByTestId("tempat-harian").filter({ hasText: "Semua tempat" }).click();
  await expect(page.getByTestId("tempat-terpilih")).toContainText("Semua tempat");
  const baris = page.getByTestId("baris-cek-harian");
  await expect(baris.first()).toBeVisible();
  const nama = (await baris.first().locator(".font-medium").first().innerText()).trim();
  // Jumlah sistem tampil — pertanyaannya "ada segitu?".
  await expect(baris.first()).toContainText("ada segitu?");

  // Satu bahan TIDAK ADA tanpa jumlah → tetap bisa disimpan (SO Harian =
  // spot check, 2026-12-02), dengan keterangan "perlu dihitung".
  await baris.first().getByRole("button", { name: "Tidak ada", exact: true }).click();
  await page.getByTestId("tandai-semua-sesuai").click();
  const simpan = page.getByRole("button", { name: "Simpan SO Harian" });
  await expect(simpan).toBeEnabled();
  await expect(page.getByText(/tidak ada tanpa jumlah/)).toBeVisible();
  await simpan.click();
  await expect(page.getByTestId("hasil-cek-harian")).toContainText("1 tidak ada");
  await expect(page.getByTestId("status-cek-harian")).toContainText("sudah dicek");

  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const st = (await (
    await request.get(`${BASE}/api/stok/cek-harian`, { headers: { Authorization: `Bearer ${token}` } })
  ).json()) as { perlu_dihitung: { nama: string }[] };
  expect(st.perlu_dihitung.map((p) => p.nama)).toContain(nama);

  // Sesudah simpan kembali ke pilihan tempat, dengan progres hari ini.
  await expect(page.getByTestId("tempat-harian").filter({ hasText: "Semua tempat" })).toContainText(
    "sudah dicek hari ini",
  );
  // Rapikan: semua ada lagi, supaya uji lain melihat keadaan bersih.
  await page.getByTestId("tempat-harian").filter({ hasText: "Semua tempat" }).click();
  await baris.first().getByRole("button", { name: "Ada", exact: true }).click();
  await page.getByTestId("tandai-semua-sesuai").click();
  await simpan.click();
  await expect(page.getByTestId("hasil-cek-harian")).toContainText("0 tidak ada");
});
