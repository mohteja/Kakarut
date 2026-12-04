import { expect, test } from "@playwright/test";
import { ATURAN_AWAL, type MenuDto, type MejaDto } from "@kakarut/shared";
import {
  BASE, IZIN_BATAL, KASIR_EMAIL, KASIR_PASS, absenMasuk, masukLewatSesi, pastikanShiftTerbuka,
} from "./util";

test("ganti open bill membersihkan voucher, poin, dan alokasi pembayaran tamu sebelumnya", async ({ page, request }) => {
  const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  const headers = { Authorization: `Bearer ${token}` };
  const menus: MenuDto[] = await (await request.get(`${BASE}/api/menu`, { headers })).json();
  const meja: MejaDto[] = await (await request.get(`${BASE}/api/meja`, { headers })).json();
  const takeaway = meja.find((m) => m.tipe === "takeaway")!;
  const menu = menus.find((m) => m.nama.startsWith("Premium Basooopa A"))!;
  const ids: string[] = [];
  const nama = ["Pertama", "Kedua"].map((tamu) => `Uji ganti bill ${tamu} ${Date.now()}`);
  try {
    for (const [i, tamu] of nama.entries()) {
      const r = await request.post(`${BASE}/api/open-bill`, { headers, data: {
        meja_id: takeaway.id, customer_nama: tamu, customer_wa: `08123456100${i}`,
        items: [{ menu_id: menu.id, qty: 1 }],
      } });
      expect(r.ok()).toBeTruthy();
      ids.push((await r.json()).id);
    }
    await page.route("**/api/aturan-kasir", route => route.fulfill({ json: {
      versi: "b2eb88c1-19e8-4f29-9d99-a91399753fa3",
      aturan: { ...ATURAN_AWAL, nilai_poin: 100, promo: [{
        aktif: true, jenis: "voucher", kode: "TAMU1", nama: "Voucher tamu", persen: 10,
      }] },
    } }));
    await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
    await page.goto("/kasir");
    await pastikanShiftTerbuka(page);
    await page.getByRole("button", { name: "Tutup", exact: true }).click();
    const lanjut = page.getByRole("button", { name: /Lanjut →/ });
    const pembayaran = page.getByRole("button", { name: /Lanjut ke Pembayaran/ });
    await page.getByRole("button", { name: new RegExp(nama[0]) }).click();
    await lanjut.click();
    await page.getByLabel("Kode voucher").fill("TAMU1");
    await page.getByLabel("Tukar poin member").fill("2");
    await pembayaran.click();
    await page.getByRole("button", { name: "Campuran", exact: true }).click();
    await page.getByPlaceholder("Rp 0").first().fill("1000");
    await page.getByRole("button", { name: "Tutup", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(nama[1]) }).click();
    await expect(page.getByPlaceholder("👤 Nama konsumen")).toHaveValue(nama[1]);
    await lanjut.click();
    await expect(page.getByLabel("Kode voucher")).toHaveValue("");
    await expect(page.getByLabel("Tukar poin member")).toHaveValue("");
    await pembayaran.click();
    await expect(page.getByPlaceholder("Rp 0")).toHaveCount(0);
    await page.getByRole("button", { name: "Campuran", exact: true }).click();
    await expect(page.getByPlaceholder("Rp 0").first()).toHaveValue("");
  } finally {
    for (const id of ids) {
      const r = await request.delete(`${BASE}/api/open-bill/${id}`, { headers, data: IZIN_BATAL });
      expect(r.ok(), "bersihkan bill uji").toBeTruthy();
    }
  }
});
