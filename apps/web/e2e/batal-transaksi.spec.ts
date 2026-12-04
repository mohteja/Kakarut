import { expect, test } from "@playwright/test";
import { BASE, OWNER_EMAIL, OWNER_PASS, masukLewatSesi, sesiApi } from "./util";
import { formatRupiah } from "../src/lib/format";

/**
 * BATALKAN TRANSAKSI (VOID) — permintaan pemilik 2026-12-03, mengikuti POS
 * lain: alasan wajib, transaksi tetap tercatat bertanda DIBATALKAN, dan
 * Laporan Void & Refund memuat siapa, kenapa, dan berapa.
 */
type Baris = { id: string; nomor: string; dibatalkan: boolean; total: number };

test("owner membatalkan transaksi dari Riwayat: alasan wajib, lencana Dibatalkan", async ({ page, request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const h = { Authorization: `Bearer ${token}` };
  const daftar = (await (await request.get(`${BASE}/api/penjualan?branch_id=all`, { headers: h })).json()) as Baris[];
  const target = daftar.find((r) => !r.dibatalkan && r.total > 0);
  expect(target, "PREMIS: butuh transaksi hari ini yang belum dibatalkan").toBeTruthy();

  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/kasir/riwayat");
  await page.getByText(target!.nomor, { exact: true }).first().click();
  await page.getByTestId("tombol-batalkan-transaksi").click();
  const kirim = page.getByTestId("kirim-batal");
  // Tanpa alasan tak bisa dikirim.
  await expect(kirim).toBeDisabled();
  await page.getByTestId("batal-kategori-lainnya").click();
  // "Lainnya" butuh catatan.
  await expect(kirim).toBeDisabled();
  await page.getByTestId("batal-kategori-salah_input").click();
  const metodeTunai = page.getByTestId("batal-metode-tunai");
  if (await metodeTunai.isVisible()) await metodeTunai.click();
  await expect(kirim).toBeEnabled();
  await kirim.click();

  // Server: transaksi tetap ada, bertanda dibatalkan, total 0.
  await expect
    .poll(async () => {
      const d = (await (await request.get(`${BASE}/api/penjualan/${target!.id}`, { headers: h })).json()) as {
        sale: { dibatalkanAt: string | null; total: number };
      };
      return d.sale.dibatalkanAt !== null && d.sale.total === 0;
    })
    .toBe(true);
  await page.goto("/kasir/riwayat");
  const baris = page.locator("button", { hasText: target!.nomor }).first();
  await expect(baris.getByTestId("lencana-dibatalkan")).toBeVisible();
  await expect(baris).toContainText("Salah input");
});

test("Laporan Void & Refund: angka server, baris void bertanda, unduh CSV", async ({ page, request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const lap = (await (
    await request.get(`${BASE}/api/laporan/void-refund?branch_id=all`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json()) as { total_void: number; jumlah_void: number; rows: unknown[] };
  expect(lap.jumlah_void, "PREMIS: verify-api §339 membuat transaksi void hari ini").toBeGreaterThan(0);

  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/laporan/void-refund");
  await expect(page.getByTestId("total-void")).toHaveText(formatRupiah(lap.total_void));
  await expect(page.locator('[data-testid="baris-void-refund"][data-jenis="void"]').first()).toBeVisible();
  const [csv] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("unduh-csv-void-refund").click(),
  ]);
  expect(csv.suggestedFilename()).toMatch(/^void-refund-.+\.csv$/);
});
