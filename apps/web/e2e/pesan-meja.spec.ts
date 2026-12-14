import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { MenuMejaQr, OpenBillDetail, OpenBillRow } from "@kakarut/shared";
import {
  BASE,
  IZIN_BATAL,
  KASIR_EMAIL,
  KASIR_PASS,
  OWNER_EMAIL,
  OWNER_PASS,
  sesiApi,
  absenMasuk,
  masukLewatSesi,
} from "./util";

declare global {
  interface Window {
    __kakarutPrintCapture?: number[][];
  }
}

test("tamu memesan dari QR, kasir mengonfirmasi dan menagih satu bill", async ({
  page,
  request,
  browser,
}) => {
  const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  const headers = { Authorization: "Bearer " + token };
  const api = BASE + "/api";
  if (!(await (await request.get(api + "/shift/aktif", { headers })).json())) {
    expect(
      (await request.post(api + "/shift/buka", { headers, data: { modal_awal: 100000 } })).ok(),
    ).toBeTruthy();
  }
  const nama = "QR " + randomUUID().slice(0, 8);
  const meja = await (
    await request.post(api + "/meja", { headers, data: { nama, tipe: "dine_in" } })
  ).json();
  expect(meja.id).toBeTruthy();
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    // Printer thermal palsu: menerima pesanan QR di kasir mencetak tiket.
    await page.addInitScript(() => {
      window.localStorage.setItem(
        "kakarut.printer",
        JSON.stringify({
          v: 1, transport: "mock", paperWidth: 58, charsPerLine: null, autoPrint: false,
          cutEnabled: false, drawerKickEnabled: false, feedLines: 3, btDeviceName: null,
          chunkSize: 100, chunkDelayMs: 20,
        }),
      );
    });
    await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
    await page.goto("/pengaturan/meja");
    await page
      .locator("div.flex.items-center.justify-between.gap-3.p-3")
      .filter({ hasText: nama })
      .getByRole("button", { name: "QR meja" })
      .click();
    const link = await page.getByRole("link", { name: "Buka menu tamu" }).getAttribute("href");
    expect(link).toBeTruthy();
    const qr = { "X-Meja-QR": new URL(link!).hash.slice(1) };
    const menu = await (await request.get(api + "/pesan-meja", { headers: qr })).json();
    const item = (menu.menu as MenuMejaQr[]).find((i) => i.grup.length === 0 && i.harga > 0)!;
    const tamu = await guest.newPage();
    await tamu.goto(link!);
    await expect(tamu.getByRole("heading", { name: nama })).toBeVisible();
    await tamu.getByLabel("Cari menu").fill(item.nama);
    await tamu
      .getByRole("button", { name: new RegExp(item.nama.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) })
      .first()
      .click();
    await tamu.getByLabel("Jumlah porsi").fill("2");
    await tamu.getByLabel("Catatan untuk dapur").fill("Kuah terpisah");
    await tamu.getByRole("button", { name: /Tambah ke pesanan/ }).click();
    await tamu.getByRole("button", { name: /Lihat pesanan/ }).click();
    const sent = tamu.waitForRequest(
      (r) => r.method() === "POST" && r.url().endsWith("/api/pesan-meja"),
    );
    await tamu.getByRole("button", { name: "Kirim ke kasir" }).click();
    const body = (await sent).postDataJSON();
    await expect(tamu.getByText("Menunggu konfirmasi kasir")).toBeVisible();
    await tamu.reload();
    await expect(tamu.getByText("Menunggu konfirmasi kasir")).toBeVisible();
    const retry = await (
      await request.post(api + "/pesan-meja", { headers: qr, data: body })
    ).json();
    const billList = async () =>
      (await (await request.get(api + "/open-bill", { headers })).json()) as OpenBillRow[];
    expect((await billList()).filter((b) => b.meja_id === meja.id)).toHaveLength(0);
    // Papan Pesanan Masuk TIDAK lagi memuat konfirmasi QR — itu urusan kasir.
    await page.goto("/pesanan");
    await expect(page.getByRole("heading", { name: "Papan Pesanan Masuk" })).toBeVisible();
    await expect(page.getByText("Pesanan QR menunggu konfirmasi")).toHaveCount(0);
    // Kartu pemberitahuan → jendela antrean di layar Kasir.
    await page.getByTestId("spanduk-pesanan-qr").getByRole("link", { name: "Konfirmasi di Kasir" }).click();
    await expect(page).toHaveURL(/\/kasir\?qr=1$/);
    const card = page
      .getByRole("dialog", { name: "Pesanan QR meja" })
      .getByTestId("pesanan-qr-menunggu")
      .filter({ hasText: nama });
    await expect(card.getByText(/Kuah terpisah/)).toBeVisible();
    await card.getByRole("button", { name: "Terima & cetak tiket" }).click();
    await expect(tamu.getByText("Pesanan diterima dapur")).toBeVisible({ timeout: 10000 });
    // Tiket pesanan tercetak SEKALI: meja, menu, catatan — tanpa harga.
    await expect
      .poll(() => page.evaluate(() => window.__kakarutPrintCapture?.length ?? 0))
      .toBe(1);
    const tiket = await page.evaluate(() =>
      String.fromCharCode(...(window.__kakarutPrintCapture?.[0] ?? [])),
    );
    expect(tiket).toContain(nama);
    expect(tiket).toContain(item.nama);
    expect(tiket).toContain("Kuah terpisah");
    expect(tiket).not.toContain("Rp");
    expect(
      (
        await request.post(api + "/pesan-meja-staf/" + retry.id, {
          headers,
          data: { aksi: "terima" },
        })
      ).ok(),
    ).toBeTruthy();
    const bill = (await billList()).find((b) => b.meja_id === meja.id)!;
    const detail = async () =>
      (await (
        await request.get(api + "/open-bill/" + bill.id, { headers })
      ).json()) as OpenBillDetail;
    const awal = await detail();
    expect(awal.items).toHaveLength(1);
    expect(awal.items[0]).toMatchObject({
      menu_id: item.id,
      qty: 2,
      catatan: "Kuah terpisah",
      harga_satuan: item.harga,
    });
    const submit = async () =>
      (
        await (
          await request.post(api + "/pesan-meja", {
            headers: qr,
            data: { ...body, ref: randomUUID() },
          })
        ).json()
      ).id;
    const ditolak = await submit();
    expect(
      (
        await request.post(api + "/pesan-meja-staf/" + ditolak, {
          headers,
          data: { aksi: "tolak" },
        })
      ).ok(),
    ).toBeTruthy();
    const ekstra = await submit();
    const terima = () =>
      request.post(api + "/pesan-meja-staf/" + ekstra, { headers, data: { aksi: "terima" } });
    expect((await Promise.all([terima(), terima()])).every((r) => r.ok())).toBeTruthy();
    expect((await billList()).filter((b) => b.meja_id === meja.id)).toHaveLength(1);
    const akhir = await detail();
    expect(akhir.items).toHaveLength(2);
    const bayar = (d: OpenBillDetail) =>
      request.post(api + "/penjualan", {
        headers,
        data: {
          meja_id: meja.id,
          open_bill_id: bill.id,
          is_dine_in: true,
          metode_bayar: "tunai",
          items: d.items.map((i) => ({ menu_id: i.menu_id, qty: i.qty, open_bill_item_id: i.id })),
        },
      });
    const tertinggal = await submit();
    expect((await bayar(awal)).status()).toBe(409);
    expect((await bayar(akhir)).status()).toBe(201);
    expect(
      (
        await request.post(api + "/pesan-meja-staf/" + tertinggal, {
          headers,
          data: { aksi: "terima" },
        })
      ).status(),
    ).toBe(409);
    expect(
      (
        await request.post(api + "/pesan-meja-staf/" + tertinggal, {
          headers,
          data: { aksi: "tolak" },
        })
      ).ok(),
    ).toBeTruthy();
    expect(
      (await request.delete(api + "/pesan-meja-staf/qr/" + meja.id, { headers })).ok(),
    ).toBeTruthy();
    expect((await request.get(api + "/pesan-meja", { headers: qr })).status()).toBe(404);
  } finally {
    await guest.close();
    await request.post(api + "/meja/" + meja.id + "/kosongkan", { headers, data: { paksa: true } });
    await request.delete(api + "/meja/" + meja.id, { headers });
  }
});

test("respons kirim terputus, status pesanan dipulihkan tanpa mengirim nota kedua", async ({
  page,
}) => {
  const token = "qr-uji-browser",
    id = randomUUID(),
    menuId = randomUUID();
  let ref = "",
    jumlahKirim = 0;
  await page.route("**/api/pesan-meja", async (route) => {
    if (route.request().method() === "POST") {
      ref = route.request().postDataJSON().ref;
      jumlahKirim++;
      return route.abort("connectionreset");
    }
    return route.fulfill({
      json: {
        meja: "Meja uji",
        usaha: "Warung",
        cabang: "Pusat",
        buka: !ref,
        menu: [{ id: menuId, nama: "Mi ayam", harga: 10000, kategori: "Makanan", grup: [] }],
      },
    });
  });
  await page.route("**/api/pesan-meja/status/*", (route) =>
    route.fulfill({ json: { id, status: "diterima" } }),
  );
  await page.goto("/pesan-meja#" + token);
  await page.getByRole("button", { name: /Mi ayam/ }).click();
  await page.getByRole("button", { name: /Tambah ke pesanan/ }).click();
  await page.getByRole("button", { name: /Lihat pesanan/ }).click();
  await page.getByRole("button", { name: "Kirim ke kasir" }).click();
  await expect.poll(() => jumlahKirim).toBe(1);
  await page.reload();
  await expect(page.getByText("Pesanan diterima dapur")).toBeVisible({ timeout: 6500 });
  expect(jumlahKirim).toBe(1);
});

test("QR tidak mencampur pesanan tamu dengan bill dari kunjungan meja sebelumnya", async ({
  request,
}) => {
  const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  const headers = { Authorization: "Bearer " + token };
  const api = BASE + "/api";
  if (!(await (await request.get(api + "/shift/aktif", { headers })).json())) {
    expect(
      (await request.post(api + "/shift/buka", { headers, data: { modal_awal: 100000 } })).ok(),
    ).toBeTruthy();
  }
  const meja = await (
    await request.post(api + "/meja", {
      headers,
      data: { nama: "Kunjungan QR " + randomUUID().slice(0, 8), tipe: "dine_in" },
    })
  ).json();
  const qpath = api + "/pesan-meja-staf/qr/" + meja.id;
  const qr = async () => ({
    "X-Meja-QR": (await (await request.post(qpath, { headers })).json()).token,
  });
  const h = await qr();
  const katalog = await (await request.get(api + "/pesan-meja", { headers: h })).json();
  const m = (katalog.menu as MenuMejaQr[]).find((m) => !m.grup.length && m.harga > 0)!;
  const kirim = (ref: string) =>
    request.post(api + "/pesan-meja", {
      headers: h,
      data: { ref, items: [{ menu_id: m.id, qty: 1, harga_dilihat: m.harga }] },
    });
  const terima = (id: string) =>
    request.post(api + "/pesan-meja-staf/" + id, { headers, data: { aksi: "terima" } });
  const kosong = () =>
    request.post(api + "/meja/" + meja.id + "/kosongkan", { headers, data: { paksa: true } });
  let bill: OpenBillDetail | undefined;
  try {
    const pertama = await (await kirim(randomUUID())).json();
    expect((await terima(pertama.id)).ok()).toBeTruthy();
    const bills = (await (
      await request.get(api + "/open-bill", { headers })
    ).json()) as OpenBillRow[];
    const bid = bills.find((b) => b.meja_id === meja.id)!.id;
    bill = (await (
      await request.get(api + "/open-bill/" + bid, { headers })
    ).json()) as OpenBillDetail;
    const tertunda = await (await kirim(randomUUID())).json();
    expect((await kosong()).ok()).toBeTruthy();
    expect((await terima(tertunda.id)).status()).toBe(409);
    const tamuBaru = await kirim(randomUUID());
    expect(tamuBaru.status()).toBe(409);
    const lagi = (await (
      await request.get(api + "/open-bill/" + bid, { headers })
    ).json()) as OpenBillDetail;
    expect(lagi.items).toHaveLength(1);
  } finally {
    if (bill)
      await request.post(api + "/penjualan", {
        headers,
        data: {
          meja_id: meja.id,
          open_bill_id: bill.id,
          is_dine_in: true,
          metode_bayar: "tunai",
          items: bill.items.map((i) => ({
            menu_id: i.menu_id,
            qty: i.qty,
            open_bill_item_id: i.id,
          })),
        },
      });
    await kosong();
    await request.delete(api + "/meja/" + meja.id, { headers });
  }
});

test("mengganti QR tidak menghidupkan lagi pesanan tertunda dari kode lama", async ({
  request,
}) => {
  const token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS),
    headers = { Authorization: "Bearer " + token };
  const api = BASE + "/api";
  if (!(await (await request.get(api + "/shift/aktif", { headers })).json()))
    expect(
      (await request.post(api + "/shift/buka", { headers, data: { modal_awal: 100000 } })).ok(),
    ).toBeTruthy();
  const meja = await (
    await request.post(api + "/meja", {
      headers,
      data: { nama: "Rotasi QR " + randomUUID().slice(0, 8), tipe: "dine_in" },
    })
  ).json();
  const qpath = api + "/pesan-meja-staf/qr/" + meja.id;
  try {
    const qr = await (await request.post(qpath, { headers })).json(),
      h = { "X-Meja-QR": qr.token };
    const menu = await (await request.get(api + "/pesan-meja", { headers: h })).json();
    const m = (menu.menu as MenuMejaQr[]).find((m) => m.harga > 0 && !m.grup.length)!;
    const r = await (
      await request.post(api + "/pesan-meja", {
        headers: h,
        data: { ref: randomUUID(), items: [{ menu_id: m.id, qty: 1, harga_dilihat: m.harga }] },
      })
    ).json();
    expect((await request.delete(qpath, { headers })).ok()).toBeTruthy();
    expect((await (await request.post(qpath, { headers })).json()).token).not.toBe(qr.token);
    const list = (await (await request.get(api + "/pesan-meja-staf", { headers })).json()) as {
      id: string;
    }[];
    expect(list.map((x) => x.id)).not.toContain(r.id);
    expect(
      (
        await request.post(api + "/pesan-meja-staf/" + r.id, { headers, data: { aksi: "terima" } })
      ).status(),
    ).toBe(409);
  } finally {
    await request.delete(api + "/meja/" + meja.id, { headers });
  }
});

test("dua meja meminta porsi terakhir pada saat bersamaan", async ({ request }) => {
  const api = BASE + "/api",
    tag = randomUUID().slice(0, 8);
  const headers = {
    Authorization: "Bearer " + (await absenMasuk(request, KASIR_EMAIL, KASIR_PASS)),
  };
  const owner = {
    Authorization: "Bearer " + (await sesiApi(request, OWNER_EMAIL, OWNER_PASS)).token,
  };
  const get = async (path: string, h = headers) =>
    (await request.get(api + path, { headers: h })).json();
  const post = async (path: string, data: unknown, h = headers) => {
    const r = await request.post(api + path, { headers: h, data });
    expect(r.ok(), path + " " + r.status()).toBeTruthy();
    return r.json();
  };
  const branch = (await get("/auth/me")).user.branch_id;
  if (!(await get("/shift/aktif"))) await post("/shift/buka", { modal_awal: 100000 });
  const awal = (await get("/company", owner)).blokirJualMinus;
  const cat = (await get("/kategori", owner))[0].id;
  const bahan = await post(
    "/bahan",
    { nama: "Bahan QR " + tag, harga_beli: 1000, isi: 1, satuan: "pcs", track_stok: true },
    owner,
  );
  const menu = await post(
    "/menu",
    {
      nama: "Menu QR " + tag,
      category_id: cat,
      harga_jual: 10000,
      mult: 1,
      komponen: [{ ingredient_id: bahan.id, qty: 1 }],
    },
    owner,
  );
  const meja: string[] = [],
    ids: string[] = [];
  try {
    await post(
      "/stok/awal",
      { branch_id: branch, items: [{ ingredient_id: bahan.id, qty: 1 }] },
      owner,
    );
    expect(
      (
        await request.patch(api + "/company", { headers: owner, data: { blokir_jual_minus: true } })
      ).ok(),
    ).toBeTruthy();
    for (const n of [1, 2]) {
      const m = await post("/meja", { nama: "Porsi QR " + n + " " + tag, tipe: "dine_in" });
      meja.push(m.id);
      const qr = await post("/pesan-meja-staf/qr/" + m.id, {});
      const r = await request.post(api + "/pesan-meja", {
        headers: { "X-Meja-QR": qr.token },
        data: { ref: randomUUID(), items: [{ menu_id: menu.id, qty: 1, harga_dilihat: 10000 }] },
      });
      expect(r.ok()).toBeTruthy();
      ids.push((await r.json()).id);
    }
    const results = await Promise.all(
      ids.map((id) =>
        request.post(api + "/pesan-meja-staf/" + id, { headers, data: { aksi: "terima" } }),
      ),
    );
    expect(results.map((r) => r.status()).sort()).toEqual([200, 400]);
    expect(
      ((await get("/open-bill")) as OpenBillRow[]).filter(
        (b) => b.meja_id && meja.includes(b.meja_id),
      ),
    ).toHaveLength(1);
  } finally {
    await request.patch(api + "/company", { headers: owner, data: { blokir_jual_minus: awal } });
    for (const id of ids)
      await request.post(api + "/pesan-meja-staf/" + id, { headers, data: { aksi: "tolak" } });
    const bills: OpenBillRow[] = await get("/open-bill");
    for (const id of meja) {
      const bill = bills.find((b) => b.meja_id === id);
      if (bill) {
        const d: OpenBillDetail = await get("/open-bill/" + bill.id);
        await post("/penjualan", {
          meja_id: id,
          open_bill_id: bill.id,
          is_dine_in: true,
          metode_bayar: "tunai",
          items: d.items.map((i) => ({ menu_id: i.menu_id, qty: i.qty, open_bill_item_id: i.id })),
        });
      }
      await post("/meja/" + id + "/kosongkan", { paksa: true });
      await request.delete(api + "/meja/" + id, { headers });
    }
    await request.delete(api + "/menu/" + menu.id, { headers: owner });
    await request.delete(api + "/bahan/" + bahan.id, { headers: owner });
  }
});

test("harga desimal dan referensi tetap benar saat respons hilang lalu server meminta jeda", async ({
  page,
}) => {
  const refs: string[] = [],
    harga: number[] = [];
  const id = randomUUID(),
    addon = randomUUID();
  await page.route("**/api/pesan-meja", async (route) => {
    if (route.request().method() === "POST") {
      const data = route.request().postDataJSON();
      refs.push(data.ref);
      harga.push(data.items[0].harga_dilihat);
      if (refs.length === 1) return route.abort("connectionreset");
      if (refs.length === 2)
        return route.fulfill({ status: 429, json: { error: "Coba sebentar lagi" } });
      return route.fulfill({ json: { id, status: "menunggu" } });
    }
    return route.fulfill({
      json: {
        meja: "Meja 2",
        usaha: "Toko",
        cabang: "Pusat",
        buka: true,
        menu: [
          {
            id,
            nama: "Menu uji",
            harga: 10.1,
            kategori: "Menu",
            grup: [
              {
                id: randomUUID(),
                nama: "Isi",
                min_pilih: 0,
                maks_pilih: 1,
                addons: [
                  { id: addon, nama: "Ekstra", harga: 20.2, is_active: true, maks_jumlah: 1 },
                ],
              },
            ],
          },
        ],
      },
    });
  });
  await page.route("**/api/pesan-meja/status/*", (route) =>
    route.fulfill(
      refs.length < 3
        ? { status: 404, json: { error: "Belum tercatat" } }
        : { json: { id, status: "diterima" } },
    ),
  );
  await page.goto("/pesan-meja#contoh");
  await page.getByRole("button", { name: /Menu uji/ }).click();
  await page.getByLabel("Jumlah Ekstra").fill("1");
  await page.getByRole("button", { name: /Tambah ke pesanan/ }).click();
  await page.getByRole("button", { name: /Lihat pesanan/ }).click();
  await expect(page.getByText(/Subtotal menu/)).toHaveText(/Rp\s*30,3/);
  await page.getByRole("button", { name: "Kirim ke kasir" }).click();
  const ulang = page.getByRole("button", { name: "Periksa dan kirim ulang" });
  await ulang.click();
  await expect(page.getByText("Coba sebentar lagi")).toBeVisible();
  await ulang.click();
  await expect(page.getByText("Pesanan diterima dapur")).toBeVisible({ timeout: 10000 });
  expect(refs).toHaveLength(3);
  expect(new Set(refs).size).toBe(1);
  expect(harga).toEqual([30.3, 30.3, 30.3]);
});

test("tambahan QR tidak membuat bill melewati batas pembayaran 500 baris", async ({ request }) => {
  const headers = {
    Authorization: "Bearer " + (await absenMasuk(request, KASIR_EMAIL, KASIR_PASS)),
  };
  const api = BASE + "/api";
  if (!(await (await request.get(api + "/shift/aktif", { headers })).json()))
    expect(
      (await request.post(api + "/shift/buka", { headers, data: { modal_awal: 100000 } })).ok(),
    ).toBeTruthy();
  const meja = await (
    await request.post(api + "/meja", {
      headers,
      data: { nama: "QR penuh " + randomUUID().slice(0, 8), tipe: "dine_in" },
    })
  ).json();
  let bid = "";
  try {
    const qr = await (
        await request.post(api + "/pesan-meja-staf/qr/" + meja.id, { headers })
      ).json(),
      h = { "X-Meja-QR": qr.token };
    const menu = await (await request.get(api + "/pesan-meja", { headers: h })).json();
    const m = (menu.menu as MenuMejaQr[]).find((m) => m.harga > 0 && !m.grup.length)!;
    const max = await request.post(api + "/open-bill", {
      headers,
      data: {
        meja_id: meja.id,
        items: Array.from({ length: 500 }, () => ({ menu_id: m.id, qty: 1 })),
      },
    });
    expect(max.status()).toBe(201);
    bid = (await max.json()).id;
    const order = await (
      await request.post(api + "/pesan-meja", {
        headers: h,
        data: { ref: randomUUID(), items: [{ menu_id: m.id, qty: 1, harga_dilihat: m.harga }] },
      })
    ).json();
    expect(
      (
        await request.post(api + "/pesan-meja-staf/" + order.id, {
          headers,
          data: { aksi: "terima" },
        })
      ).status(),
    ).toBe(409);
    const tetap = (await (
      await request.get(api + "/open-bill/" + bid, { headers })
    ).json()) as OpenBillDetail;
    expect(tetap.items).toHaveLength(500);
  } finally {
    if (bid) await request.delete(api + "/open-bill/" + bid, { headers, data: IZIN_BATAL });
    await request.post(api + "/meja/" + meja.id + "/kosongkan", { headers, data: { paksa: true } });
    await request.delete(api + "/meja/" + meja.id, { headers });
  }
});
