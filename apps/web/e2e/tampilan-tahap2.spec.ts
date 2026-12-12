/**
 * Tata letak tahap 2 (2026-12-12): ikon garis di menu samping, satu bentuk
 * pemilih cabang, dan kotak penjelasan yang bisa ditutup.
 */
import { expect, test } from "@playwright/test";
import { OWNER_EMAIL, OWNER_PASS, masukLewatSesi } from "./util";

/** Emoji bergambar (bukan panah/tanda baca) — yang dulu jadi ikon sidebar. */
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

test("menu samping: tiap tautan berikon garis, tanpa emoji", async ({ page, request }) => {
  // Sesi ditanam, bukan lewat layar login: /auth/login dibatasi 10 per 5 menit
  // per akun, dan spec ini berjalan di ujung suite saat jatahnya sudah habis.
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  const tautan = page.locator("aside nav a");
  await expect(tautan.first()).toBeVisible({ timeout: 10_000 });
  const daftar = await tautan.evaluateAll((els) =>
    els.map((a) => ({ teks: a.textContent ?? "", ikon: a.querySelectorAll("svg").length })),
  );
  expect(daftar.length, "PREMIS: owner punya banyak tautan").toBeGreaterThan(20);
  expect(daftar.filter((d) => d.ikon !== 1).map((d) => d.teks), "tautan tanpa ikon (atau berikon ganda)").toEqual([]);
  expect(daftar.filter((d) => EMOJI.test(d.teks)).map((d) => d.teks), "tautan masih memakai emoji").toEqual([]);
});

test("Beranda: lokasi dipilih lewat satu pemilih, bukan deretan tombol", async ({ page, request }) => {
  // Sesi ditanam, bukan lewat layar login: /auth/login dibatasi 10 per 5 menit
  // per akun, dan spec ini berjalan di ujung suite saat jatahnya sudah habis.
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await expect(page).toHaveURL(/\/dashboard/);
  const pemilih = page.getByLabel("Pilih lokasi beranda", { exact: true });
  await expect(pemilih).toBeVisible({ timeout: 10_000 });
  await expect(pemilih).toHaveValue("all");
  const opsi = await pemilih.locator("option").allTextContents();
  expect(opsi[0]).toBe("Semua lokasi");
  expect(opsi.length, "PREMIS: ada cabang selain 'Semua lokasi'").toBeGreaterThan(1);
  // Tombol bulat per cabang sudah tidak ada.
  await expect(page.getByRole("button", { name: opsi[1], exact: true })).toHaveCount(0);

  // Memilih cabang mengganti data yang dilihat — nama cabangnya muncul di baris tanggal.
  await pemilih.selectOption({ index: 1 });
  const nama = opsi[1].replace(/^\S+\s/, "");
  await expect(page.getByText(new RegExp(`· ${nama.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · Halo`))).toBeVisible();
});

test("penjelasan halaman: bisa ditutup, diingat, dan dibuka lagi", async ({ page, request }) => {
  // Sesi ditanam, bukan lewat layar login: /auth/login dibatasi 10 per 5 menit
  // per akun, dan spec ini berjalan di ujung suite saat jatahnya sudah habis.
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await expect(page).toHaveURL(/\/dashboard/);
  await page.goto("/pengaturan/satuan");
  const kotak = page.getByTestId("penjelasan-satuan");
  // Pertama kali: terbuka, isinya terbaca.
  await expect(kotak).toBeVisible({ timeout: 10_000 });
  await expect(kotak).toContainText("Satuan dipakai sebagai pilihan");

  await page.getByTestId("penjelasan-tutup-satuan").click();
  await expect(kotak).toHaveCount(0);
  const buka = page.getByTestId("penjelasan-buka-satuan");
  await expect(buka).toBeVisible();

  // Diingat setelah muat ulang.
  await page.reload();
  await expect(page.getByTestId("penjelasan-buka-satuan")).toBeVisible({ timeout: 10_000 });
  await expect(kotak).toHaveCount(0);

  // …dan bisa dibuka lagi.
  await page.getByTestId("penjelasan-buka-satuan").click();
  await expect(kotak).toContainText("Satuan dipakai sebagai pilihan");
});
