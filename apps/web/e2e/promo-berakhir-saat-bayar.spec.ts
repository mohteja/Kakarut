import { expect, test } from "@playwright/test";
import { ATURAN_AWAL } from "@kakarut/shared";
import {
  BASE, KASIR_EMAIL, KASIR_PASS, absenMasuk, kosongkanMeja, masukLewatSesi,
  pastikanShiftTerbuka, pilihMeja,
} from "./util";

test("kasir mengonfirmasi ulang nominal jika happy hour berakhir saat menerima uang", async ({ page, request }) => {
  const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await kosongkanMeja(request, token, "Meja 1");
  const me = await request.get(`${BASE}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  const zona = (await me.json()).company.timezone;
  const jam = new Intl.DateTimeFormat("en-GB", { timeZone: zona, hour: "2-digit", minute: "2-digit" });
  const awal = new Date(Math.floor(Date.now() / 60000) * 60000);
  const akhir = new Date(awal.getTime() + 60000);
  await page.clock.setFixedTime(awal);
  await page.route("**/api/aturan-kasir", route => route.fulfill({ json: {
    versi: "b2eb88c1-19e8-4f29-9d99-a91399753fa3",
    aturan: { ...ATURAN_AWAL, promo: [{
      id: "uji-happy-hour", nama: "Potongan saat uji", aktif: true, jenis: "happy_hour",
      mulai: jam.format(awal), selesai: jam.format(akhir), persen: 10, branch_id: null, menu_id: null,
    }] },
  } }));
  const kiriman: number[] = [];
  await page.route("**/api/penjualan", async route => {
    if (route.request().method() !== "POST") return route.continue();
    kiriman.push(route.request().postDataJSON().total_dilihat);
    await route.fulfill({ status: 409, json: { error: "Percobaan pembayaran uji" } });
  });
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  await pilihMeja(page, "Meja 1");
  await page.getByRole("button", { name: "Paket Premium" }).click();
  await page.getByRole("button", { name: /Premium Basooopa A/ }).click();
  await page.getByRole("button", { name: /Lanjut →/ }).click();
  await expect(page.getByText(/Potongan saat uji/)).toBeVisible();
  const lanjut = page.getByRole("button", { name: /Lanjut ke Pembayaran/ });
  const bayar = page.getByRole("button", { name: /Simpan & Cetak/ });
  await lanjut.click();
  await page.clock.setFixedTime(akhir);
  await bayar.click();
  const pesan = page.getByText(/Total berubah dari/);
  await expect(pesan).toBeVisible();
  expect(kiriman).toHaveLength(0);
  const nominal = (await pesan.innerText()).match(/Rp\s*[\d.,]+/g)!.map(s => Number(s.replace(/[^0-9,]/g, "").replace(",", ".")));
  expect(nominal[1]).toBeGreaterThan(nominal[0]);
  await lanjut.click();
  await bayar.click();
  await expect(page.getByText("Percobaan pembayaran uji")).toBeVisible();
  expect(kiriman).toEqual([nominal[1]]);
});
