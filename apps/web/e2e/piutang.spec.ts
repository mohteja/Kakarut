/**
 * PIUTANG MEMBER — dari layar kasir sungguhan, bukan dari API.
 *
 * Yang tak bisa dijawab verify-api §345: tombol "Piutang" muncul untuk nota
 * ber-No. WA, struknya menyebut metode Piutang, dan kasir bisa membuka
 * halaman Piutang lalu menerima pelunasan tunai yang masuk kas shift-nya.
 * Batasnya diatur owner lewat API (halaman batasnya owner-only).
 */
import { expect, test } from "@playwright/test";
import {
  BASE,
  KASIR_EMAIL,
  KASIR_PASS,
  OWNER_EMAIL,
  OWNER_PASS,
  absenMasuk,
  masukLewatSesi,
  pastikanShiftTerbuka,
  pilihMeja,
  sesiApi,
} from "./util";

/** Meja 1–4 dipakai spec lain; take away menampung banyak bill sekaligus. */
const MEJA = "Kasir & Take Away";

test("kasir: jual piutang ke member lalu terima pelunasan tunai", async ({ page, request }) => {
  const wa = `0813${String(Date.now()).slice(-8)}`;
  const { token: tOwner } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const owner = { Authorization: `Bearer ${tOwner}` };
  const buat = await request.post(`${BASE}/api/customer`, { headers: owner, data: { nama: "Tamu Piutang", wa } });
  expect(buat.ok(), await buat.text()).toBe(true);
  const { id } = (await buat.json()) as { id: string };
  const batas = await request.put(`${BASE}/api/piutang/member/${id}/batas`, {
    headers: owner,
    data: { batas_piutang: 5_000_000 },
  });
  expect(batas.ok(), await batas.text()).toBe(true);

  await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  await pilihMeja(page, MEJA);
  // Take away menampung banyak bill; bila spec lain sedang punya bill terbuka
  // di sana, modal daftar muncul — pilihMeja sudah menunggu modal meja tutup,
  // jadi modal ini (kalau ada) sudah terpasang saat diperiksa.
  const baru = page.getByTestId("take-away-baru");
  if (await baru.isVisible()) await baru.click();

  await page.getByRole("button", { name: "Paket Premium" }).click();
  await page.getByRole("button", { name: /Premium Basooopa A/ }).click();
  await page.getByPlaceholder("👤 Nama konsumen").fill("Tamu Piutang");
  await page.getByPlaceholder("📱 No. WhatsApp").fill(wa);
  await page.getByRole("button", { name: /Lanjut →/ }).click();
  await page.getByRole("button", { name: /Lanjut ke Pembayaran/ }).click();
  await page.getByRole("button", { name: "Piutang", exact: true }).click();
  await expect(page.getByTestId("info-piutang")).toContainText("Dicatat sebagai utang Tamu Piutang");
  await page.getByRole("button", { name: /Simpan & Cetak/ }).click();

  const struk = page.locator("#struk-print");
  await expect(struk).toContainText("Piutang");
  const total = (await struk.innerText()).match(/TOTAL\s*Rp\s*([\d.]+)/)?.[1];
  expect(total, "premis: total struk terbaca").toBeTruthy();

  await page.goto("/piutang");
  await page.getByLabel("Cari member piutang").fill(wa);
  await page.getByTestId(`baris-piutang-${wa}`).click();
  await expect(page.getByTestId("saldo-piutang")).toContainText(total!);

  await page.getByRole("button", { name: "Lunas" }).click();
  await page.getByRole("button", { name: /^Terima Rp/ }).click();
  await expect(page.getByTestId("hasil-pelunasan")).toContainText("masuk kas shift");
  await expect(page.getByTestId("saldo-piutang")).toHaveText(/^Rp\s0$/);
});
