import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import {
  masukLewatSesi,
  KASIR_EMAIL,
  KASIR_PASS,
  OWNER_EMAIL,
  OWNER_PASS,
} from "./util";

const gambar =
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAC0lEQVR4AWOgAgAAAEQAAZ+iuIQAAAAASUVORK5CYII=";

test("pelanggan mengunggah bukti, lalu menunggu keputusan kasir", async ({
  page,
}) => {
  const id = randomUUID(),
    menu = randomUUID(),
    token = randomUUID();
  let status = "pending",
    ref = "";
  await page.route("**/api/pesan-meja", async (route) => {
    const req = route.request();
    expect(req.headers()["x-meja-qr"]).toBe(token);
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      expect(body.bayar).toBe("statis");
      ref = body.ref;
      await route.fulfill({ status: 201, json: { id, status: "menunggu" } });
    } else
      await route.fulfill({
        json: {
          usaha: "Warung Uji",
          cabang: "Pusat",
          meja: "Meja 7",
          buka: true,
          qris_statis: true,
          menu: [
            {
              id: menu,
              nama: "Nasi ayam",
              harga: 20000,
              kategori: "Makanan",
              grup: [],
              deskripsi: null,
              gambar: null,
            },
          ],
        },
      });
  });
  await page.route("**/api/pesan-meja/status/*", (r) =>
    r.fulfill({
      json: {
        id,
        status: status === "lunas" ? "diterima" : "menunggu",
        pembayaran: {
          statis: true,
          status,
          nominal: 20000,
          qr_url: null,
          berakhir: new Date(Date.now() + 900000).toISOString(),
        },
      },
    }),
  );
  await page.route("**/api/pesan-meja/statis/gambar", (r) =>
    r.fulfill({
      json: {
        merchant: "WARUNG UJI",
        payload: "contoh QR tampilan lokal",
        catatan: null,
      },
    }),
  );
  await page.route("**/api/pesan-meja/statis/bukti", async (r) => {
    const b = r.request().postDataJSON();
    expect(b.ref).toBe(ref);
    expect(b.png).toMatch(/^iVBOR/);
    status = "verifikasi";
    await r.fulfill({ json: { ok: true } });
  });
  await page.goto("/pesan-meja#" + token);
  for (const nama of [
    /Nasi ayam/,
    /Tambah ke pesanan/,
    /Lihat pesanan/,
    /Bayar dengan QRIS statis/,
  ])
    await page.getByRole("button", { name: nama }).click();
  await expect(
    page.getByRole("img", { name: "QRIS statis cabang" }),
  ).toBeVisible();
  await expect(page.getByText("WARUNG UJI", { exact: true })).toBeVisible();
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 30;
    c.getContext("2d")!.fillRect(1, 1, 20, 20);
    return c.toDataURL().split(",")[1];
  });
  await page
    .getByLabel("Bukti bayar")
    .setInputFiles({
      name: "bukti.png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    });
  await page.getByRole("button", { name: /Kirim bukti/ }).click();
  await expect(
    page.getByRole("heading", { name: "Menunggu verifikasi kasir" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "QRIS statis cabang" }),
  ).toHaveCount(0);
  status = "lunas";
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Pesanan diterima dapur" }),
  ).toBeVisible();
});

test("kasir tetap bisa dipilih setelah pengiriman ulang QRIS ditolak", async ({page}) => {
  const token = randomUUID(), ref = randomUUID();
  await page.addInitScript(({token, ref}) => {
    sessionStorage.setItem("pesan-meja." + token, JSON.stringify({
      ref, bayar: "statis", items: [{menu_id: ref, nama: "Nasi", harga: 20000, qty: 1, tambahan: [], addons: [], catatan: ""}],
    }));
  }, {token, ref});
  const kiriman: {bayar: string; ref: string}[] = [];
  await page.route("**/api/pesan-meja/status/*", route =>
    route.fulfill({status: 404, json: {error: "Pesanan belum ditemukan."}}));
  await page.route("**/api/pesan-meja", route => {
    if (route.request().method() === "GET")
      return route.fulfill({json: {usaha: "Uji", cabang: "Pusat", meja: "Meja 1", buka: true, menu: []}});
    kiriman.push(route.request().postDataJSON());
    return kiriman.length === 1
      ? route.fulfill({status: 409, json: {error: "QRIS pilihan belum aktif untuk cabang ini."}})
      : route.fulfill({status: 201, json: {id: randomUUID(), status: "menunggu"}});
  });
  await page.goto("/pesan-meja#" + token);
  await page.getByRole("button", {name: /Lihat pesanan/}).click();
  await page.getByRole("button", {name: "Periksa dan kirim ulang"}).click();
  await expect(page.getByText("QRIS pilihan belum aktif untuk cabang ini.")).toBeVisible();
  await page.getByRole("button", {name: "Kirim ke kasir"}).click();
  await expect(page.getByText("Pembayaran di kasir.")).toBeVisible();
  expect(kiriman.map(x => x.bayar)).toEqual(["statis", "kasir"]);
  expect(kiriman[0].ref).toBe(ref);
  expect(kiriman[1].ref).not.toBe(ref);
});

test("kasir meninjau bukti dan mengisi referensi merchant", async ({
  page,
  request,
}) => {
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  const id = randomUUID();
  let lunas = false;
  await page.route(/\/api\/pesan-meja-staf(?:\?|$)/, (r) =>
    r.fulfill({
      json: lunas
        ? []
        : [
            {
              id,
              meja: "Meja bukti UAT",
              items: [],
              pembayaran: "verifikasi",
              nominal: 20000,
            },
          ],
    }),
  );
  await page.route("**/api/pesan-meja-staf/statis/lihat*", (r) =>
    r.fulfill({
      json: {
        merchant: "WARUNG UJI",
        nominal: 20000,
        png: gambar,
        tiket: "tiket-simulasi",
      },
    }),
  );
  await page.route("**/api/pesan-meja-staf/statis/putus*", async (r) => {
    expect(r.request().postDataJSON()).toMatchObject({
      id,
      tiket: "tiket-simulasi",
      aksi: "terima",
      referensi: "REF1234567",
    });
    lunas = true;
    await r.fulfill({ json: { ok: true } });
  });
  await page.goto("/kasir?qr=1");
  await page.getByRole("button", { name: "Periksa bukti bayar" }).click();
  const terima = page.getByRole("button", {
    name: "Konfirmasi lunas & kirim ke dapur",
  });
  await expect(terima).toBeDisabled();
  await page.getByLabel(/Nomor referensi/).fill("REF1234567");
  await terima.click();
  await expect(page.getByText("Meja bukti UAT")).toHaveCount(0);
  expect(lunas).toBe(true);
});

test("owner melihat pengaturan QRIS statis per cabang", async ({
  page,
  request,
}) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/pengaturan/meja");
  await page.getByText("QRIS statis cabang", { exact: true }).click();
  await expect(page.getByLabel("Password owner")).toHaveAttribute(
    "type",
    "password",
  );
  await expect(
    page.getByRole("button", { name: "Kirim kode ke email owner" }),
  ).toBeDisabled();
});
