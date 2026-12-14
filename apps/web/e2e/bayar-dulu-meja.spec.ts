import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { KatalogMejaQrDto, MejaStatusDto, OpenBillDetail, OpenBillRow, PesananRow } from "@kakarut/shared";
import { BASE, KASIR_EMAIL, KASIR_PASS, OWNER_EMAIL, OWNER_PASS, absenMasuk, masukLewatSesi, sesiApi } from "./util";

test("bayar di kasir menahan pesanan sampai satu pembayaran dikonfirmasi", async ({ browser, page, request }) => {
  test.setTimeout(60000);
  const api = BASE + "/api";
  const owner = { Authorization: "Bearer " + (await sesiApi(request, OWNER_EMAIL, OWNER_PASS)).token };
  const kasir = { Authorization: "Bearer " + await absenMasuk(request, KASIR_EMAIL, KASIR_PASS) };
  const awal = (await (await request.get(api + "/company", { headers: owner })).json()).bayarDuluQrMeja;
  const atur = (aktif: boolean) => request.patch(api + "/company", { headers: owner, data: { bayar_dulu_qr_meja: aktif } });
  if (!(await (await request.get(api + "/shift/aktif", { headers: kasir })).json()))
    expect((await request.post(api + "/shift/buka", { headers: kasir, data: { modal_awal: 100000 } })).ok()).toBeTruthy();
  const nama = "Meja uji " + randomUUID().slice(0, 8);
  const meja = await (await request.post(api + "/meja", { headers: kasir, data: { nama, tipe: "dine_in" } })).json();
  const tamu = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    expect((await atur(false)).ok()).toBeTruthy();
    expect((await request.patch(api + "/company", { headers: kasir, data: { bayar_dulu_qr_meja: true } })).status()).toBe(403);
    await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
    await page.goto("/pengaturan/meja");
    const aturan = page.getByRole("checkbox", { name: /Proses pesanan QR meja setelah dibayar/ });
    await expect(aturan).toBeEnabled();
    await expect(aturan).not.toBeChecked();
    await aturan.click();
    await expect(aturan).toBeChecked();
    const token = (await (await request.post(api + "/pesan-meja-staf/qr/" + meja.id, { headers: kasir })).json()).token;
    const qr = { "X-Meja-QR": token };
    const katalog = async (): Promise<KatalogMejaQrDto> => (await request.get(api + "/pesan-meja", { headers: qr })).json();
    await expect.poll(async () => (await katalog()).bayar_dulu).toBe(true);
    const item = (await katalog()).menu.find(x => !x.grup.length && x.harga > 0)!;
    await tamu.goto("/pesan-meja#" + token);
    await tamu.getByLabel("Cari menu").fill(item.nama);
    await tamu.getByRole("button", { name: new RegExp(item.nama.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
    await tamu.getByRole("button", { name: /Tambah ke pesanan/ }).click();
    await tamu.getByRole("button", { name: /Lihat pesanan/ }).click();
    await expect(tamu.getByText("Jika memilih bayar di kasir", { exact: false })).toContainText(nama);
    const kiriman = tamu.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/api/pesan-meja"));
    await tamu.getByRole("button", { name: "Pesan dan bayar di kasir" }).click();
    const kirim = await kiriman;
    const { id } = await kirim.json();
    const body = kirim.request().postDataJSON();
    expect((await request.post(api + "/pesan-meja", { headers: qr, data: { ...body, ref: randomUUID(), bayar_dulu_dilihat: false } })).status()).toBe(409);
    const tindakan = (data: object) => request.post(api + "/pesan-meja-staf/" + id, { headers: kasir, data });
    const papan = async () => ((await (await request.get(api + "/pesanan", { headers: kasir })).json()) as PesananRow[]).filter(x => x.meja === nama);
    expect((await atur(false)).ok()).toBeTruthy();
    await tamu.reload();
    await expect(tamu.getByRole("heading", { name: "Menunggu pembayaran di kasir" })).toBeVisible();
    await expect(tamu.getByText(/Segera bayar ke kasir/)).toContainText(nama);
    const kode = id.slice(0, 8).toUpperCase();
    await expect(tamu.getByText(kode, { exact: true })).toBeVisible();
    expect((await tindakan({ aksi: "terima" })).status()).toBe(409);
    const { total } = await (await tindakan({ aksi: "tagihan" })).json();
    expect(total).toBeGreaterThan(0);
    expect((await tindakan({ aksi: "bayar", metode: "tunai", total_dilihat: total + 1 })).status()).toBe(409);
    expect(await papan()).toEqual([]);
    const staf = await browser.newPage();
    try {
      await masukLewatSesi(staf, request, KASIR_EMAIL, KASIR_PASS);
      await staf.goto("/kasir?qr=1");
      const kartu = staf.getByRole("dialog", { name: "Pesanan QR meja" }).getByTestId("pesanan-qr-menunggu").filter({ has: staf.getByText(nama, { exact: true }) });
      await expect(kartu.getByText(kode, { exact: true })).toBeVisible();
      await kartu.getByRole("button", { name: "Tagih di kasir" }).click();
      await expect(staf.getByText(/Total tagihan/)).toBeVisible();
      await staf.getByLabel("Metode pembayaran").selectOption("transfer");
      const balasan = staf.waitForResponse(r => r.url().includes("/pesan-meja-staf/" + id) && r.request().postDataJSON()?.aksi === "bayar");
      await staf.getByRole("button", { name: "Konfirmasi lunas dan kirim ke dapur" }).click();
      const { sale_id } = await (await balasan).json();
      expect(sale_id).toBeTruthy();
      for (const hasil of await Promise.all([1, 2].map(() => tindakan({ aksi: "bayar", metode: "transfer", total_dilihat: total })))) {
        expect((await hasil.json()).sale_id).toBe(sale_id);
      }
      expect((await tindakan({ aksi: "bayar", metode: "tunai", total_dilihat: total })).status()).toBe(409);
      expect(await papan()).toMatchObject([{ id: sale_id, dibayar: true, total, meja: nama }]);
    } finally {
      await staf.close();
    }
    await expect(tamu.getByRole("heading", { name: "Pesanan diterima dapur" })).toBeVisible({ timeout: 12000 });
    await expect(tamu.getByText(/Segera bayar ke kasir/)).toHaveCount(0);
    await tamu.route("**/api/pesan-meja/status/*", route => route.fulfill({ status: 503, json: { error: "Uji koneksi" } }));
    await tamu.reload();
    await expect(tamu.getByText("Status pembayaran belum tersedia")).toBeVisible();
    await expect(tamu.getByText(/Segera bayar ke kasir/)).toHaveCount(0);
    await tamu.unroute("**/api/pesan-meja/status/*");
    await tamu.reload();
    await expect(tamu.getByText("Lunas di kasir.")).toBeVisible();
  } finally {
    await tamu.close();
    await atur(awal);
    await request.post(api + "/meja/" + meja.id + "/kosongkan", { headers: kasir, data: { paksa: true } });
    await request.delete(api + "/meja/" + meja.id, { headers: kasir });
  }
});

test("dua checkout terpisah, meja tetap terisi sampai tamu pergi", async ({ page, request }) => {
  const api = BASE + "/api";
  const owner = { Authorization: "Bearer " + (await sesiApi(request, OWNER_EMAIL, OWNER_PASS)).token };
  const headers = { Authorization: "Bearer " + await absenMasuk(request, KASIR_EMAIL, KASIR_PASS) };
  const awal = (await (await request.get(api + "/company", { headers: owner })).json()).bayarDuluQrMeja;
  const atur = (aktif: boolean) => request.patch(api + "/company", { headers: owner, data: { bayar_dulu_qr_meja: aktif } });
  if (!(await (await request.get(api + "/shift/aktif", { headers })).json())) {
    expect((await request.post(api + "/shift/buka", { headers, data: { modal_awal: 100000 } })).ok()).toBeTruthy();
  }
  const nama = "Meja ulang " + randomUUID().slice(0, 8);
  const meja = await (await request.post(api + "/meja", { headers, data: { nama, tipe: "dine_in" } })).json();
  const kosongkan = (paksa = false) => request.post(api + "/meja/" + meja.id + "/kosongkan", { headers, data: { paksa } });
  try {
    expect((await atur(true)).ok()).toBeTruthy();
    const { token } = await (await request.post(api + "/pesan-meja-staf/qr/" + meja.id, { headers })).json();
    const qr = { "X-Meja-QR": token };
    const katalog: KatalogMejaQrDto = await (await request.get(api + "/pesan-meja", { headers: qr })).json();
    const item = katalog.menu.find(x => !x.grup.length && x.harga > 0)!;
    async function pesan() {
      const ref = randomUUID();
      const res = await request.post(api + "/pesan-meja", { headers: qr, data: {
        ref, bayar: "kasir", items: [{ menu_id: item.id, harga_dilihat: item.harga, qty: 1 }],
      } });
      expect(res.status()).toBe(201);
      return { id: (await res.json()).id as string, ref };
    }
    const status = async () => {
      const daftar: MejaStatusDto[] = await (await request.get(api + "/meja/status", { headers })).json();
      return daftar.find(x => x.meja_id === meja.id);
    };
    const aksi = (id: string, data: object) => request.post(api + "/pesan-meja-staf/" + id, { headers, data });
    const [a, b] = await Promise.all([pesan(), pesan()]);
    expect(await status()).toMatchObject({ status: "isi", qr_menunggu_bayar: 2, bill_terbuka: 0, transaksi_aktif: 0 });
    const peringatan = await kosongkan();
    expect(peringatan.status()).toBe(409);
    expect(await peringatan.json()).toMatchObject({ qr_menunggu_bayar: 2 });
    const { total } = await (await aksi(a.id, { aksi: "tagihan" })).json();
    const pembayaran = { aksi: "bayar", metode: "tunai", total_dilihat: total };
    const dibayar = await Promise.all([aksi(a.id, pembayaran), aksi(a.id, pembayaran)]);
    expect(dibayar.every(r => r.ok())).toBeTruthy();
    const [nota, ulang] = await Promise.all(dibayar.map(r => r.json()));
    expect(nota.sale_id).toBeTruthy();
    expect(ulang.sale_id).toBe(nota.sale_id);
    expect(await status()).toMatchObject({ status: "isi", qr_menunggu_bayar: 1, transaksi_aktif: 1, lunas_masih_duduk: false });
    await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
    await page.goto("/pengaturan/meja");
    const baris = page.locator("div.flex.items-center.justify-between.gap-3.p-3").filter({ hasText: nama });
    await baris.getByRole("button", { name: /Kosongkan/ }).click();
    await page.getByRole("button", { name: "Ya, kosongkan meja" }).click();
    await expect(page.getByText("1 pesanan QR akan ditolak saat meja dikosongkan.")).toBeVisible();
    await page.getByRole("button", { name: "Ya, tetap kosongkan" }).click();
    await expect.poll(status).toMatchObject({ status: "kosong", qr_menunggu_bayar: 0, transaksi_aktif: 0 });
    expect((await (await request.get(api + "/pesan-meja/status/" + b.ref, { headers: qr })).json()).status).toBe("ditolak");
    const c = await pesan();
    expect((await aksi(b.id, pembayaran)).status()).toBe(409);

    // Nota lain di meja yang sama boleh diselesaikan sebelum pembayaran QR pelanggan ini.
    expect((await atur(false)).ok()).toBeTruthy();
    const biasa = await pesan();
    expect((await aksi(biasa.id, { aksi: "terima" })).ok()).toBeTruthy();
    const daftar: OpenBillRow[] = await (await request.get(api + "/open-bill", { headers })).json();
    const bill = daftar.find(x => x.meja_id === meja.id)!;
    const detail: OpenBillDetail = await (await request.get(api + "/open-bill/" + bill.id, { headers })).json();
    const lunas = await request.post(api + "/penjualan", { headers, data: {
      meja_id: meja.id, open_bill_id: bill.id, is_dine_in: true, metode_bayar: "tunai",
      total_dilihat: total, items: detail.items.map(x => ({ menu_id: x.menu_id, qty: x.qty, open_bill_item_id: x.id })),
    } });
    expect(lunas.status()).toBe(201);
    expect((await aksi(c.id, pembayaran)).status()).toBe(200);
    expect(await status()).toMatchObject({ status: "isi", qr_menunggu_bayar: 0, transaksi_aktif: 2, lunas_masih_duduk: true });
    expect((await kosongkan()).ok()).toBeTruthy();
    expect(await status()).toMatchObject({ status: "kosong" });
  } finally {
    await atur(awal);
    await kosongkan(true);
    await request.delete(api + "/meja/" + meja.id, { headers });
  }
});
