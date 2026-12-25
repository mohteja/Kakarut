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

/** DP non-tunai tak punya baris kas laci. Sampai 2026-12-24 ia tak tampil di laporan ini sama sekali. */
test("DP reservasi lewat transfer tampil di bawah metodenya, lengkap dengan totalnya", async ({ page, request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const headers = { Authorization: `Bearer ${token}` };
  const [{ branch_id }] = await (await request.get(`${BASE}/api/shift/pantau`, { headers })).json();
  const rsv = await request.post(`${BASE}/api/reservasi`, {
    headers,
    data: {
      client_ref: crypto.randomUUID(),
      branch_id,
      nama: "Tamu Tutup Toko",
      wa: "081234567890",
      jumlah_orang: 2,
      waktu: new Date(Date.now() + 86_400_000).toISOString(),
    },
  });
  expect(rsv.ok(), await rsv.text()).toBe(true);
  const { id, nomor } = await rsv.json();
  const dp = await request.post(`${BASE}/api/reservasi/${id}/dp`, {
    headers,
    data: { client_ref: crypto.randomUUID(), metode: "transfer", nominal: 12_345 },
  });
  expect(dp.ok(), await dp.text()).toBe(true);
  const laporan: LaporanTutupToko = await (
    await request.get(`${BASE}/api/laporan/tutup-toko?branch_id=all`, { headers })
  ).json();
  const transfer = laporan.per_metode.find((m) => m.metode === "transfer")!;
  expect(transfer.dp_reservasi, "DP-nya ada di balasan").not.toBe(0);

  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto(`/laporan/tutup-toko?dari=${laporan.tanggal}&sampai=${laporan.tanggal}`);
  const layar = page.locator("#root");
  await expect(layar).toContainText(`Ditambah DP reservasi ${formatRupiah(transfer.dp_reservasi)}`);
  await expect(layar).toContainText(`Total TRANSFER ${formatRupiah(transfer.total)}`);
  await expect(layar).toContainText(`TRANSFER · Tamu Tutup Toko (${nomor})`);
});
