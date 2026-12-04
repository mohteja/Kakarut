import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { masukLewatSesi, OWNER_EMAIL, OWNER_PASS } from "./util";

test("tamu melihat nominal QRIS, lalu lunas sebelum kasir mengirim pesanan ke dapur", async ({ page }) => {
  const token = randomUUID(), id = randomUUID(), menu = randomUUID();
  let status = "pending", dapur = "menunggu", ref = "", jumlahKirim = 0;
  await page.route("**/api/pesan-meja", async route => {
    if (route.request().method() === "POST") {
      jumlahKirim++;
      const kirim = route.request().postDataJSON();
      expect(kirim.bayar).toBe("qris");
      ref = kirim.ref;
      await route.fulfill({ json: {id, status:dapur},status:201 });
    } else await route.fulfill({json:{usaha:"Warung Uji", cabang:"Pusat",meja:"Meja 7",buka:true,qris_sandbox:true,
      menu:[{id:menu,nama:"Nasi ayam",harga:20000,kategori:"Makanan",grup:[],deskripsi:null,gambar:null}]}});
  });
  await page.route("**/api/pesan-meja/status/*", route=>route.fulfill({json:{id,status:dapur,
    pembayaran:{status,nominal:22000,qr_url:status === "pending" ? "https://api.sandbox.midtrans.com/v2/qris/sample/qr-code" : null,
      berakhir:new Date(Date.now()+900000).toISOString()}}}));
  await page.route("https://api.sandbox.midtrans.com/**", route=>route.fulfill({status:200,contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg"/>'}));
  await page.goto("/pesan-meja#"+token);
  await page.getByRole("button",{name:/Nasi ayam/}).click();
  await page.getByRole("button",{name:/Tambah ke pesanan/}).click();
  await page.getByRole("button",{name:/Lihat pesanan/}).click();
  await page.getByRole("button",{name:/Bayar sekarang dengan QRIS sandbox/}).click();
  await expect(page.getByRole("img",{name:"QRIS pembayaran sandbox"})).toBeVisible();
  await expect(page.getByText(/Total QRIS sandbox.*22.000/)).toBeVisible();
  status="lunas";
  await page.reload();
  await expect(page.getByText("Lunas melalui QRIS sandbox")).toBeVisible();
  await expect(page.getByRole("heading",{name:"Menunggu konfirmasi kasir"})).toBeVisible();
  dapur="diterima";
  await expect(page.getByRole("heading",{name:"Pesanan diterima dapur"})).toBeVisible({timeout:10000});
  expect(ref).not.toBe("");
  expect(jumlahKirim).toBe(1);
});

test("owner menemukan pengaturan merchant dan alamat notifikasi pada halaman meja", async ({page, request}) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/pengaturan/meja");
  await page.getByText("Pembayaran meja · Midtrans sandbox", {exact:true}).click();
  await expect(page.getByLabel("Merchant ID sandbox")).toBeVisible();
  await expect(page.getByLabel("Server Key sandbox")).toHaveAttribute("type","password");
  await expect(page.getByLabel("Server Key sandbox")).toBeEmpty();
  await expect(page.getByLabel("URL notifikasi pembayaran di dashboard Midtrans")).toHaveValue(/\/api\/pesan-meja\/midtrans$/);
});
