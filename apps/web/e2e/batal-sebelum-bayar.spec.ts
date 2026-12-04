import { expect, test } from "@playwright/test";
import {
  BASE,
  IZIN_BATAL,
  KASIR_EMAIL,
  KASIR_PASS,
  OWNER_EMAIL,
  OWNER_PASS,
  masukLewatSesi,
  sesiApi,
} from "./util";

/**
 * PEMBATALAN SEBELUM BAYAR (permintaan pemilik 2026-12-03): kasir
 * membatalkan sajian open bill yang sudah masuk dapur — hanya dengan alasan +
 * PIN owner/admin, dan kejadiannya muncul di Laporan Void & Refund.
 */
type Meja = { id: string; tipe: string };
type Menu = { id: string };

test("kasir membatalkan sajian open bill di papan: alasan + PIN wajib, tercatat di laporan", async ({
  page,
  request,
}) => {
  const { token } = await sesiApi(request, KASIR_EMAIL, KASIR_PASS);
  const h = { Authorization: `Bearer ${token}` };
  const meja = (await (
    await request.get(`${BASE}/api/meja`, { headers: h })
  ).json()) as Meja[];
  const ta = meja.find((m) => m.tipe === "takeaway")!;
  const menu = (
    (await (
      await request.get(`${BASE}/api/menu`, { headers: h })
    ).json()) as Menu[]
  )[0];
  const nama = `Batal e2e ${Date.now() % 100000}`;
  const r = await request.post(`${BASE}/api/open-bill`, {
    headers: h,
    data: {
      meja_id: ta.id,
      customer_nama: nama,
      items: [{ menu_id: menu.id, qty: 1 }],
    },
  });
  expect(r.ok(), "premis: open bill tersimpan").toBeTruthy();
  const billId = ((await r.json()) as { id: string }).id;

  try {
    await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
    await page.goto("/pesanan");
    await page.getByTestId("chip-antrean").filter({ hasText: nama }).click();
    await page.getByTestId("tombol-batal-sajian").first().click();
    const kirim = page.getByTestId("kirim-batal-sajian");
    await expect(kirim).toBeDisabled();
    await page.getByTestId("batal-sajian-kategori-pelanggan_batal").click();
    // Tanpa PIN belum bisa dikirim.
    await expect(kirim).toBeDisabled();
    await page
      .getByLabel("PIN owner/admin batal sajian")
      .fill(IZIN_BATAL.pin_owner);
    await kirim.click();
    await expect(page.getByTestId("modal-batal-sajian")).toHaveCount(0);

    const { token: tOwner } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
    await expect
      .poll(async () => {
        const lap = (await (
          await request.get(`${BASE}/api/laporan/void-refund?branch_id=all`, {
            headers: { Authorization: `Bearer ${tOwner}` },
          })
        ).json()) as {
          rows: { sale_id: string; jenis: string; alasan: string | null }[];
        };
        return (
          lap.rows.find(
            (x) => x.sale_id === billId && x.jenis === "batal_pesanan",
          )?.alasan ?? null
        );
      })
      .toBe("Pelanggan batal");
  } finally {
    await request.delete(`${BASE}/api/open-bill/${billId}`, {
      headers: h,
      data: IZIN_BATAL,
    });
  }
});
