/**
 * MENU YANG SUDAH DITUTUP DAPUR, LALU DIPESAN LAGI (UAT 2026-12-24, lanjutan temuan 6).
 *
 * Satu baris punya satu status. Dulu ketukan berikutnya pada menu yang sama
 * menempel ke baris lamanya, dan kasirnya tetap membaca "tersimpan". Terukur
 * 25 Des 2026:
 *
 *   dibatalkan dapur → `Bakso Polos ×2 batal`: tak dimasak, tak ditagih;
 *   selesai dimasak  → `Bakso Polos ×2 selesai`: ditagih, dapurnya tak tahu.
 *
 * Yang dibaca di akhir tiap tes isi bill dan papan dapur di SERVER, bukan layar.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  absenMasuk, BASE, IZIN_BATAL, KASIR_EMAIL, KASIR_PASS, masukLewatSesi, OWNER_EMAIL, OWNER_PASS, pastikanShiftTerbuka,
  pilihMeja, sesiApi,
} from "./util";

const TAMU = "Tamu Pesan Lagi";
/** Tiap tes tamunya sendiri: yang sudah dibayar tinggal di papan dapur, dan ikut terhitung. */
let tamu = TAMU;
const [HABIS, LAIN] = ["Alpukat Sultan", "Dragon Banana Bliss"];
type Ditutup = "batal" | "selesai";

type Baris = {
  id: string; menu_id: string; menu_nama: string; qty: number; harga_satuan: number; pesanan_status: string;
  catatan: string | null; dine_in_override: boolean | null;
};
type Bill = { id: string; items: Baris[] };
type Kartu = { id: string; customer: string | null; items: { nama: string; qty: number; status: string }[] };

let token = "";
const kepala = () => ({ Authorization: `Bearer ${token}` });
const baca = async <T>(request: APIRequestContext, jalur: string) =>
  (await (await request.get(`${BASE}/api${jalur}`, { headers: kepala() })).json()) as T;

async function bereskan(request: APIRequestContext) {
  for (const b of await baca<{ id: string; customer_nama: string | null }[]>(request, "/open-bill")) {
    if (b.customer_nama?.startsWith(TAMU)) {
      await request.delete(`${BASE}/api/open-bill/${b.id}`, { headers: kepala(), data: IZIN_BATAL });
    }
  }
}
/** Bill bawa pulang yang masih berjalan: satu porsi dari masing-masing menu. [isi] mengubah baris pertamanya. */
async function buatBill(request: APIRequestContext, isi: object = {}) {
  const meja = (await baca<{ id: string; tipe: string }[]>(request, "/meja")).find((m) => m.tipe === "takeaway")!;
  const menu = await baca<{ id: string; nama: string }[]>(request, "/menu");
  const items = [HABIS, LAIN].map((n) => ({ menu_id: menu.find((m) => m.nama === n)!.id, qty: 1, ...(n === HABIS && isi) }));
  const r = await request.post(`${BASE}/api/open-bill`, { headers: kepala(), data: { meja_id: meja.id, customer_nama: tamu, items } });
  expect(r.status(), "PREMIS: bill-nya tersimpan").toBe(201);
  const bill = (await r.json()) as Bill;
  const harga = (n: string) => bill.items.find((i) => i.menu_nama === n)?.harga_satuan ?? 0;
  return { ...bill, habis: harga(HABIS), lain: harga(LAIN) };
}
async function dapurMenutup(request: APIRequestContext, bill: Bill, status: Ditutup, menu = HABIS) {
  const { id } = bill.items.find((i) => i.menu_nama === menu)!;
  const r = await request.post(`${BASE}/api/pesanan/open_bill/${bill.id}/item/${id}/status`, {
    headers: kepala(), data: { status, ...(status === "batal" && IZIN_BATAL) },
  });
  expect(r.ok(), `PREMIS: di dapur, satu sajiannya ${status}`).toBe(true);
}
const isiBill = async (request: APIRequestContext, bill: Bill) =>
  (await baca<Bill>(request, `/open-bill/${bill.id}`)).items.map((i) => `${i.qty} ${i.menu_nama} ${i.pesanan_status}`).sort();
/** Yang masih harus dibuat dapur untuk tamu ini, dibaca dari papannya. */
const harusDibuat = async (request: APIRequestContext) =>
  (await baca<Kartu[]>(request, "/pesanan")).filter((k) => k.customer === tamu)
    .flatMap((k) => k.items).filter((i) => i.status === "dikerjakan").map((i) => `${i.qty} ${i.nama}`).sort();

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;
const baris = (page: Page) => page.getByPlaceholder(/tanpa gula/).locator("..");
const subtotal = (page: Page) => page.getByText("Subtotal", { exact: true }).locator("..");
const ketuk = (page: Page, menu: string) => page.getByRole("button", { name: new RegExp(menu) }).first().click();

async function bukaBillnya(page: Page) {
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  await pilihMeja(page, "Kasir & Take Away");
  await page.getByTestId("daftar-take-away").getByRole("button", { name: new RegExp(tamu) }).click();
  await expect(baris(page)).toHaveCount(2);
}
const siapSaji = (page: Page) => baris(page).filter({ hasText: "Siap disajikan" });
const belumDisimpan = (page: Page) => baris(page).filter({ hasText: "Baru — belum disimpan" });
const tambah = (l: ReturnType<typeof baris>) => l.getByRole("button", { name: "Tambah jumlah" }).click();
const keKatalog = (page: Page) => page.getByRole("button", { name: "Minuman Segar" }).click();
async function simpan(page: Page) {
  await page.getByRole("button", { name: "Perbarui Bill" }).click();
  await expect(baris(page)).toHaveCount(0);
}
async function bayar(page: Page) {
  await page.getByRole("button", { name: /Lanjut →/ }).click();
  await page.getByRole("button", { name: /Lanjut ke Pembayaran/ }).click();
  await page.getByRole("button", { name: /Uang pas/ }).click();
  await page.getByRole("button", { name: /Simpan & Cetak/ }).click();
  await expect(page.locator("#struk-print")).toHaveCount(1);
  return page.locator("#struk-print").innerText();
}

test.beforeEach(async ({ page, request }) => {
  tamu = `${TAMU} ${Date.now() % 1_000_000}`;
  token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await bereskan(request);
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
});
test.afterEach(({ request }) => bereskan(request));

test("diketuk lagi: jadi pesanan baru yang ditagih dan sampai ke dapur, yang batal tetap batal", async ({ page, request }) => {
  const bill = await buatBill(request);
  await dapurMenutup(request, bill, "batal");
  // Sebab batal yang lazim: bahannya habis. Semua menu dinyatakan habis.
  await page.route("**/api/menu/ketersediaan*", async (r) => {
    const sisa = (await (await r.fetch()).json()) as object[];
    await r.fulfill({ json: sisa.map((s) => ({ ...s, porsi: 0 })) });
  });
  await bukaBillnya(page);
  const batal = baris(page).filter({ hasText: "Dibatalkan dapur" });
  await expect(batal).toContainText(HABIS);
  await expect(baris(page).filter({ hasText: "Sudah masuk pesanan" })).toContainText("Stok habis");
  await expect(batal, "bukan pesanan lagi, jadi tak kurang stok").not.toContainText("Stok habis");
  await expect(subtotal(page)).toContainText(rupiah(bill.lain));

  await keKatalog(page);
  await ketuk(page, HABIS);
  await expect(baris(page)).toHaveCount(3);
  const baru = belumDisimpan(page);
  await expect(baru).toContainText(HABIS);
  await expect(baru).toBeInViewport({ ratio: 1 });
  await expect(subtotal(page)).toContainText(rupiah(bill.lain + bill.habis));

  // Ketukan berikutnya ikut yang baru, bukan melahirkan baris ketiga.
  await ketuk(page, HABIS);
  await expect(baris(page)).toHaveCount(3);
  await expect(baru).toContainText("× 2");
  await expect(batal).toContainText("× 1");

  await simpan(page);
  expect(await isiBill(request, bill)).toEqual([`1 ${HABIS} batal`, `1 ${LAIN} dikerjakan`, `2 ${HABIS} dikerjakan`]);
  expect(await harusDibuat(request)).toEqual([`1 ${LAIN}`, `2 ${HABIS}`]);
});

for (const status of ["batal", "selesai"] as const) {
  test(`jadi ${status} di dapur selagi bill-nya terbuka di kasir: porsi tambahannya tetap sampai ke dapur`, async ({ page, request }) => {
    const bill = await buatBill(request);
    await bukaBillnya(page);
    await dapurMenutup(request, bill, status);

    // Layar ini belum tahu, jadi baginya ini satu baris yang porsinya naik.
    await tambah(baris(page).filter({ hasText: HABIS }));
    await expect(baris(page).filter({ hasText: HABIS })).toContainText("× 2");
    await simpan(page);
    expect(await isiBill(request, bill)).toEqual([`1 ${HABIS} ${status}`, `1 ${HABIS} dikerjakan`, `1 ${LAIN} dikerjakan`].sort());
    expect(await harusDibuat(request)).toEqual([`1 ${HABIS}`, `1 ${LAIN}`]);
  });

  // Barisnya sudah dipisah server dan layar ini belum tahu: kiriman keduanya
  // pernah ditolak "tidak bisa dihapus dari sini", padahal tak ada yang dihapus.
  test(`jadi ${status} di dapur, dan jawaban Perbarui Bill hilang: ditekan lagi, porsinya tidak masuk dua kali`, async ({ page, request }) => {
    const bill = await buatBill(request);
    let kiriman = 0;
    await page.route(`**/api/open-bill/${bill.id}`, async (r) => {
      if (r.request().method() !== "PUT" || kiriman++ > 0) return r.fallback();
      expect((await r.fetch()).ok(), "PREMIS: perubahannya memang tersimpan").toBe(true);
      await r.abort("connectionreset");
    });
    await bukaBillnya(page);
    await dapurMenutup(request, bill, status);
    await tambah(baris(page).filter({ hasText: HABIS }));
    await page.getByRole("button", { name: "Perbarui Bill" }).click();
    await expect(page.getByText("Perubahan bill ini belum pasti tersimpan")).toBeVisible();

    // Tamunya sempat menambah satu lagi. Hanya yang itu yang disusulkan.
    await keKatalog(page);
    await ketuk(page, LAIN);
    await simpan(page);
    expect(await isiBill(request, bill)).toEqual([`1 ${HABIS} ${status}`, `1 ${HABIS} dikerjakan`, `2 ${LAIN} dikerjakan`].sort());
  });
}

/** Perangkat lain menambah satu [menu] ke bill yang sama; layar kasir ini belum tahu. */
async function perangkatLainMenambah(request: APIRequestContext, bill: Bill, menu: string, catatan: string) {
  const { items } = await baca<Bill>(request, `/open-bill/${bill.id}`);
  const { id: menu_id } = (await baca<{ id: string; nama: string }[]>(request, "/menu")).find((m) => m.nama === menu)!;
  const r = await request.put(`${BASE}/api/open-bill/${bill.id}`, {
    headers: kepala(),
    data: { items: [...items.map((i) => ({ id: i.id, menu_id: i.menu_id, qty: i.qty })), { menu_id, qty: 1, catatan }] },
  });
  expect(r.ok(), "PREMIS: tambahan dari perangkat lain tersimpan").toBe(true);
}
const MENU_KETIGA = "Jeruk Seger Basooopa";

test("jawaban Perbarui Bill hilang, dan perangkat lain menambah pesanan di sela itu: semuanya diperlihatkan dulu", async ({ page, request }) => {
  const bill = await buatBill(request);
  let kiriman = 0;
  await page.route(`**/api/open-bill/${bill.id}`, async (r) => {
    if (r.request().method() !== "PUT" || kiriman++ > 0) return r.fallback();
    expect((await r.fetch()).ok(), "PREMIS: perubahannya memang tersimpan").toBe(true);
    await r.abort("connectionreset");
  });
  await bukaBillnya(page);
  await dapurMenutup(request, bill, "selesai");
  await tambah(baris(page).filter({ hasText: HABIS }));
  await page.getByRole("button", { name: "Perbarui Bill" }).click();
  await expect(page.getByText("Perubahan bill ini belum pasti tersimpan")).toBeVisible();
  await perangkatLainMenambah(request, bill, MENU_KETIGA, "perangkat lain");

  await page.getByRole("button", { name: "Perbarui Bill" }).click();
  await expect(page.getByText("di sana ada pesanan yang tidak ada di layar")).toBeVisible();
  await expect(baris(page)).toHaveCount(4);
  await expect(baris(page).filter({ hasText: MENU_KETIGA }).getByPlaceholder(/tanpa gula/)).toHaveValue("perangkat lain");
  await simpan(page);
  expect(await isiBill(request, bill)).toEqual(
    [`1 ${HABIS} dikerjakan`, `1 ${HABIS} selesai`, `1 ${LAIN} dikerjakan`, `1 ${MENU_KETIGA} dikerjakan`].sort(),
  );
});

// Dulu kasir kedua membaca "tidak bisa dihapus dari sini", tentang baris yang
// tak pernah ada di layarnya, dan tak ada petunjuk harus berbuat apa. Kasus dua
// kasir selebihnya di `dua-kasir-satu-bill.spec.ts`.
test("dua perangkat menambah menu yang sama: yang kedua diberi tahu, dan pesanan keduanya tersimpan", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  await perangkatLainMenambah(request, bill, MENU_KETIGA, "perangkat lain");
  await keKatalog(page);
  await ketuk(page, MENU_KETIGA);
  await page.getByRole("button", { name: "Perbarui Bill" }).click();
  await expect(page.getByText("Bill ini berubah di perangkat lain")).toBeVisible();
  await expect(baris(page)).toHaveCount(4);
  await expect(belumDisimpan(page), "pesanannya masih di layar").toContainText(MENU_KETIGA);
  const jeruk = async () =>
    (await baca<Bill>(request, `/open-bill/${bill.id}`)).items.filter((i) => i.menu_nama === MENU_KETIGA)
      .map((i) => `${i.qty} ${i.catatan ?? "-"}`).sort();
  expect(await jeruk(), "belum ada yang ditulis").toEqual(["1 perangkat lain"]);
  await simpan(page);
  expect(await jeruk()).toEqual(["1 -", "1 perangkat lain"]);
});

test("sudah selesai dimasak lalu diketuk lagi: jadi pesanan baru untuk dapur, yang lama tetap selesai", async ({ page, request }) => {
  const bill = await buatBill(request, { catatan: "es sedikit" });
  await dapurMenutup(request, bill, "selesai");
  await bukaBillnya(page);
  await expect(siapSaji(page)).toContainText(HABIS);
  await expect(subtotal(page), "sudah dimasak, jadi tetap ditagih").toContainText(rupiah(bill.lain + bill.habis));

  await keKatalog(page);
  await ketuk(page, HABIS);
  await expect(baris(page)).toHaveCount(3);
  await expect(belumDisimpan(page)).toContainText(HABIS);
  await expect(belumDisimpan(page)).toBeInViewport({ ratio: 1 });
  await ketuk(page, HABIS);
  await expect(baris(page)).toHaveCount(3);
  await expect(belumDisimpan(page)).toContainText("× 2");
  await expect(siapSaji(page)).toContainText("× 1");
  await expect(subtotal(page)).toContainText(rupiah(bill.lain + 3 * bill.habis));
  // Yang masih dimasak tetap bertambah di barisnya sendiri.
  await ketuk(page, LAIN);
  await expect(baris(page)).toHaveCount(3);

  await simpan(page);
  expect(await isiBill(request, bill)).toEqual([`1 ${HABIS} selesai`, `2 ${HABIS} dikerjakan`, `2 ${LAIN} dikerjakan`]);
  expect(await harusDibuat(request)).toEqual([`2 ${HABIS}`, `2 ${LAIN}`]);
});

test("tombol + pada yang sudah selesai: baris baru tepat di bawahnya, catatan dan penyajiannya ikut", async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 650 });
  const bill = await buatBill(request, { catatan: "es sedikit", dine_in_override: true });
  await dapurMenutup(request, bill, "selesai");
  // Urutan baris dari server tidak tetap. Yang ditekan harus bukan yang terakhir:
  // di sana "tepat di bawahnya" dan "paling bawah" tak bisa dibedakan.
  await page.route(`**/api/open-bill/${bill.id}`, async (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const b = (await (await r.fetch()).json()) as Bill;
    b.items.sort((x, y) => Number(y.menu_nama === HABIS) - Number(x.menu_nama === HABIS));
    await r.fulfill({ json: b });
  });
  await bukaBillnya(page);
  await expect(baris(page).first(), "PREMIS: masih ada baris lain di bawahnya").toContainText("Siap disajikan");

  await tambah(siapSaji(page));
  await expect(baris(page)).toHaveCount(3);
  const diBawahnya = siapSaji(page).locator("xpath=following-sibling::*[1]");
  await expect(diBawahnya).toContainText("Baru — belum disimpan");
  await expect(diBawahnya).toBeInViewport({ ratio: 1 });
  await expect(diBawahnya.getByPlaceholder(/tanpa gula/)).toHaveValue("es sedikit");
  await tambah(siapSaji(page));
  await expect(baris(page)).toHaveCount(3);
  await expect(belumDisimpan(page)).toContainText("× 2");
  await expect(siapSaji(page)).toContainText("× 1");

  // Salah tekan: yang belum disimpan masih bisa dikurangi, juga sampai habis.
  const kurangi = belumDisimpan(page).getByRole("button", { name: "Kurangi jumlah" });
  await kurangi.click();
  await kurangi.click();
  await expect(baris(page)).toHaveCount(2);
  await tambah(siapSaji(page));
  await simpan(page);
  const { items } = await baca<Bill>(request, `/open-bill/${bill.id}`);
  expect(items.filter((i) => i.menu_nama === HABIS).map((i) => [i.pesanan_status, i.qty, i.catatan, i.dine_in_override]).sort())
    .toEqual([["dikerjakan", 1, "es sedikit", true], ["selesai", 1, "es sedikit", true]]);
});

test("add-on ikut ke porsi tambahannya dengan harga hari ini; yang sudah dimasak tetap di harga saat dipesan", async ({ page, request }) => {
  const kepalaOwner = { Authorization: `Bearer ${(await sesiApi(request, OWNER_EMAIL, OWNER_PASS)).token}` };
  const kategori = await baca<{ id: string }[]>(request, "/kategori");
  const nama = `Es Uji Lagi ${Date.now() % 100000}`;
  const grup = (harga: number, id: { grup?: string; addon?: string } = {}) => ({
    addon_groups: [{ id: id.grup, nama: "Topping", min_pilih: 1, maks_pilih: 1, addons: [{ id: id.addon, nama: "Boba", harga }] }],
  });
  const buat = await request.post(`${BASE}/api/menu`, {
    headers: kepalaOwner, data: { nama, category_id: kategori[0].id, tipe: "regular", mult: 2, harga_jual: 10000, ...grup(3000) },
  });
  expect(buat.status(), await buat.text()).toBe(201);
  const menu = (await buat.json()) as { id: string; addon_groups: { id: string; addons: { id: string }[] }[] };
  const [g] = menu.addon_groups;
  const bill = await buatBill(request, { menu_id: menu.id, addons: [{ id: g.addons[0].id, jumlah: 1 }] });
  await dapurMenutup(request, bill, "selesai", nama);
  const naik = await request.put(`${BASE}/api/menu/${menu.id}`, { headers: kepalaOwner, data: grup(5000, { grup: g.id, addon: g.addons[0].id }) });
  expect(naik.ok(), await naik.text()).toBe(true);

  await bukaBillnya(page);
  await tambah(siapSaji(page));
  await expect(belumDisimpan(page)).toContainText("Boba");
  await expect(belumDisimpan(page)).toContainText(rupiah(15000));
  await expect(siapSaji(page)).toContainText(rupiah(13000));
  // Total yang dijanjikan layar sama dengan yang ditagih server.
  const struk = await bayar(page);
  expect(struk).toContain("15.000");
  expect(struk).toContain("13.000");
  expect((await harusDibuat(request)).filter((x) => x.includes(nama))).toEqual([`1 ${nama}`]);
  await request.put(`${BASE}/api/menu/${menu.id}`, { headers: kepalaOwner, data: { is_active: false } });
});

for (const [status, kali] of [["batal", 1], ["selesai", 2]] as const) {
  test(`${status}, dipesan lagi, dan langsung dibayar tanpa disimpan dulu: ada di struknya dan di papan dapur`, async ({ page, request }) => {
    await dapurMenutup(request, await buatBill(request), status);
    await bukaBillnya(page);
    await keKatalog(page);
    await ketuk(page, HABIS);
    await expect(baris(page)).toHaveCount(3);
    expect((await bayar(page)).split(HABIS), "yang batal tidak ditagih").toHaveLength(kali + 1);
    expect(await harusDibuat(request)).toEqual([`1 ${HABIS}`, `1 ${LAIN}`]);
  });
}

test("selesai dimasak selagi bill-nya terbuka, porsinya ditambah, dan langsung dibayar: tambahannya sampai ke dapur", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  await dapurMenutup(request, bill, "selesai");
  await tambah(baris(page).filter({ hasText: HABIS }));
  await expect(subtotal(page)).toContainText(rupiah(bill.lain + 2 * bill.habis));
  await bayar(page);
  expect(await harusDibuat(request)).toEqual([`1 ${HABIS}`, `1 ${LAIN}`]);
});

test("menunya sudah diarsipkan sesudah selesai dimasak: tak bisa dipesan lagi dari barisnya", async ({ page, request }) => {
  await dapurMenutup(request, await buatBill(request), "selesai");
  await page.route(/\/api\/menu(\?.*)?$/, async (r) => {
    const semua = (await (await r.fetch()).json()) as { nama: string }[];
    await r.fulfill({ json: semua.filter((m) => m.nama !== HABIS) });
  });
  await bukaBillnya(page);
  await expect(siapSaji(page)).toContainText("menu sudah tak aktif");
  await expect(siapSaji(page).getByRole("button", { name: "Tambah jumlah" })).toBeDisabled();
});

test("kertas Cetak Pesanan tidak menyuruh dapur membuat lagi yang sudah dibatalkannya", async ({ page, request }) => {
  await page.addInitScript(() => localStorage.setItem("kakarut.printer", JSON.stringify({ v: 1, transport: "mock" })));
  await dapurMenutup(request, await buatBill(request), "batal");
  await bukaBillnya(page);
  const cetak = async (ke: number) => {
    await page.getByRole("button", { name: /Cetak Pesanan/ }).click();
    const w = await page.waitForFunction((n) => (window as { __kakarutPrintCapture?: number[][] }).__kakarutPrintCapture?.[n], ke);
    return ((await w.jsonValue()) as number[]).map((b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : "")).join("");
  };
  const sebelum = await cetak(0);
  expect(sebelum).toContain(LAIN);
  expect(sebelum).not.toContain(HABIS);

  await keKatalog(page);
  await ketuk(page, HABIS);
  await expect(baris(page)).toHaveCount(3);
  expect((await cetak(1)).split(HABIS), "yang dipesan lagi, sekali").toHaveLength(2);
});

test("HP: bilah keranjang menghitung yang ditagih saja, dan naik saat menunya dipesan lagi", async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const bill = await buatBill(request);
  await dapurMenutup(request, bill, "batal");
  await bukaBillnya(page);
  await page.getByTestId("keranjang-kembali").click();
  const bilah = page.getByTestId("bilah-keranjang");
  await expect(bilah).toContainText(`1 item · ${rupiah(bill.lain)}`);
  await keKatalog(page);
  await ketuk(page, HABIS);
  await expect(bilah).toContainText(`2 item · ${rupiah(bill.lain + bill.habis)}`);
});

/**
 * PAPAN DAPUR YANG BELUM MENYEGARKAN DIRI. Ia menyegarkan tiap 15 detik, dan
 * porsi yang ditambah kasir di sela itu belum terlihat di sana. Sampai
 * 2026-12-25 satu ketukan Selesai ikut menutupnya: `Bakso Polos ×2 selesai`,
 * padahal papannya hanya pernah menampilkan satu. Yang kedua ditagih, tak pernah
 * dimasak.
 */
test.describe("porsi yang ditambah kasir sebelum papan dapurnya berubah", () => {
  /** Kartu tamu ini di papan yang tetap memajang bacaan pertamanya sampai ada tombol status yang ditekan. */
  async function bukaPapanTerlambat(page: Page) {
    let bacaan: string | undefined;
    let terlambat = true;
    await page.route("**/api/pesanan/**/status*", (r) => ((terlambat = false), r.fallback()));
    await page.route(/\/api\/pesanan\?/, async (r) => {
      if (!terlambat) return r.fallback();
      bacaan ??= await (await r.fetch()).text();
      await r.fulfill({ contentType: "application/json", body: bacaan });
    });
    await page.goto("/pesanan");
    await page.getByTestId("tampilan-grid").click();
    await bukaKartunya(page);
    await expect(sajian(page)).not.toHaveCount(0);
  }
  // Dari papan ketik: ketukan yang membuka kartunya ikut dihitung, jadi tombol
  // yang kebetulan muncul di titik itu baru menerima tekanan sedetik kemudian
  // (`ketukan-ganda-papan.spec.ts`).
  const bukaKartunya = (page: Page) => page.getByTestId("kotak-pesanan").filter({ hasText: tamu }).press("Enter");
  const sajian = (page: Page, menu?: string) =>
    page.locator("li").filter({ has: page.getByRole("button", { name: /Di tempat|Bawa pulang/ }), hasText: menu });
  const baruMasuk = (page: Page) => page.getByTestId("porsi-baru");

  /** Kasir menyimpan [porsi] untuk [HABIS], dan [lagi] sebagai pesanan baru. */
  async function kasirMenambah(request: APIRequestContext, bill: Bill, porsi: number, lagi: object[] = []) {
    const r = await request.put(`${BASE}/api/open-bill/${bill.id}`, {
      headers: kepala(),
      data: { items: [...bill.items.map((i) => ({ id: i.id, menu_id: i.menu_id, qty: i.menu_nama === HABIS ? porsi : i.qty })), ...lagi] },
    });
    expect(r.ok(), `PREMIS: tambahannya tersimpan: ${await r.text()}`).toBe(true);
  }
  /** Dapur menekan Selesai pada baris [HABIS] yang masih dimasak, dari papan yang menampilkan [terlihat] porsi. */
  async function dapurMenyelesaikan(request: APIRequestContext, bill: Bill, terlihat: number) {
    const { items } = await baca<Bill>(request, `/open-bill/${bill.id}`);
    const { id } = items.find((i) => i.menu_nama === HABIS && i.pesanan_status === "dikerjakan")!;
    const r = await request.post(`${BASE}/api/pesanan/open_bill/${bill.id}/item/${id}/status`, {
      headers: kepala(), data: { status: "selesai", porsi_terlihat: terlihat },
    });
    expect(r.ok(), `PREMIS: di dapur ${terlihat} porsi selesai: ${await r.text()}`).toBe(true);
  }

  test("Selesai per sajian: yang tampil saja yang selesai, tambahannya tetap pekerjaan dan disebut di kartunya", async ({ page, request }) => {
    const bill = await buatBill(request);
    await bukaPapanTerlambat(page);
    await kasirMenambah(request, bill, 3);
    await expect(sajian(page, HABIS), "PREMIS: papannya belum tahu").toContainText("1×");
    await sajian(page, HABIS).getByTestId("sajian-selesai").click();
    await expect(baruMasuk(page)).toHaveText(`2× ${HABIS} baru masuk, jadi belum ikut selesai.`);
    await expect(sajian(page, HABIS)).toHaveCount(2);
    expect(await isiBill(request, bill)).toEqual([`1 ${HABIS} selesai`, `1 ${LAIN} dikerjakan`, `2 ${HABIS} dikerjakan`]);
    expect(await harusDibuat(request)).toEqual([`1 ${LAIN}`, `2 ${HABIS}`]);

    // Selesai dibuat: pemberitahuannya hilang sendiri.
    await page.waitForTimeout(1_100);
    await sajian(page, HABIS).filter({ hasText: "2×" }).getByTestId("sajian-selesai").click();
    await expect(baruMasuk(page)).toHaveCount(0);
    await expect.poll(() => harusDibuat(request)).toEqual([`1 ${LAIN}`]);
  });

  test("Pindahkan ke Selesai: porsi dan pesanan yang belum tampil tetap pekerjaan, dan disebut di dekat tombolnya", async ({ page, request }) => {
    const bill = await buatBill(request);
    await bukaPapanTerlambat(page);
    const { id: menu_id } = (await baca<{ id: string; nama: string }[]>(request, "/menu")).find((m) => m.nama === MENU_KETIGA)!;
    await kasirMenambah(request, bill, 2, [{ menu_id, qty: 4 }]);
    const pindahkan = page.getByRole("button", { name: "Pindahkan ke Selesai" });
    await pindahkan.click();
    await expect(baruMasuk(page)).toContainText(`1× ${HABIS}`);
    await expect(baruMasuk(page)).toContainText(`4× ${MENU_KETIGA}`);
    await expect(baruMasuk(page)).toBeInViewport({ ratio: 1 });
    expect(await isiBill(request, bill)).toEqual(
      [`1 ${HABIS} dikerjakan`, `1 ${HABIS} selesai`, `1 ${LAIN} selesai`, `4 ${MENU_KETIGA} dikerjakan`].sort(),
    );

    // Kartunya dibuka lagi: semuanya kini terbaca, jadi tak ada lagi yang "baru
    // masuk", dan tekanan berikutnya memang menutup semuanya.
    await page.getByRole("button", { name: "Tutup", exact: true }).click();
    await expect(sajian(page)).toHaveCount(0);
    await bukaKartunya(page);
    await expect(sajian(page, HABIS)).toHaveCount(2);
    await expect(baruMasuk(page)).toHaveCount(0);
    await pindahkan.click();
    await expect.poll(() => harusDibuat(request)).toEqual([]);
    await expect(baruMasuk(page)).toHaveCount(0);
  });

  // Porsi barunya muncul sepersekian detik sesudah Selesai ditekan dan daftarnya
  // bergeser, jadi tombol Selesai-nya bisa jatuh persis di bawah jari yang sama.
  // Terukur 2026-12-25: 16 dari 18 ketukan ganda ikut menutupnya.
  test("ketukan ganda: porsi yang baru muncul tak ikut tertutup, sedetik kemudian bisa diselesaikan", async ({ page, request }) => {
    const bill = await buatBill(request);
    await bukaPapanTerlambat(page);
    await kasirMenambah(request, bill, 3);
    const ditekan = Date.now();
    await page.clock.setFixedTime(ditekan);
    await sajian(page, HABIS).getByTestId("sajian-selesai").click();
    await expect(baruMasuk(page)).toBeVisible();
    const baru = sajian(page, HABIS).filter({ hasText: "2×" }).getByTestId("sajian-selesai");
    await page.clock.setFixedTime(ditekan + 900);
    await baru.click();
    await page.getByRole("button", { name: "Pindahkan ke Selesai" }).click();
    await page.waitForTimeout(400);
    expect(await harusDibuat(request)).toEqual([`1 ${LAIN}`, `2 ${HABIS}`]);

    // Papannya digambar ulang di sela itu, dan jedanya tak boleh mulai lagi.
    await page.clock.setFixedTime(ditekan + 1_100);
    await sajian(page, LAIN).getByRole("button", { name: /Di tempat|Bawa pulang/ }).click();
    await baru.click();
    await expect.poll(() => harusDibuat(request)).toEqual([`1 ${LAIN}`]);
  });

  test("PASANGAN: papan yang sudah menampilkan tambahannya menutup barisnya utuh, tanpa pemberitahuan", async ({ page, request }) => {
    const bill = await buatBill(request);
    await kasirMenambah(request, bill, 2);
    await bukaPapanTerlambat(page);
    await sajian(page, HABIS).getByTestId("sajian-selesai").click();
    await expect.poll(() => isiBill(request, bill)).toEqual([`1 ${LAIN} dikerjakan`, `2 ${HABIS} selesai`]);
    await expect(sajian(page, HABIS)).toHaveCount(1);
    await expect(baruMasuk(page)).toHaveCount(0);
  });

  // Yang sudah dibayar porsinya tak bisa bertambah, dan yang direfund seluruhnya
  // tampil 0 porsi: menyebut "0 terlihat" akan ditolak server.
  test("pesanan yang sudah dibayar dan direfund: tetap bisa ditandai selesai", async ({ page, request }) => {
    const bill = await buatBill(request);
    const jual = await request.post(`${BASE}/api/penjualan`, {
      headers: kepala(),
      data: {
        metode_bayar: "qris", open_bill_id: bill.id, customer_nama: tamu,
        items: bill.items.map((i) => ({ menu_id: i.menu_id, qty: i.qty, open_bill_item_id: i.id })),
      },
    });
    expect(jual.status(), `PREMIS: bill-nya dibayar: ${await jual.text()}`).toBe(201);
    const nota = (await jual.json()) as { sale: { id: string }; items: { id: string; menuNama: string }[] };
    const refund = await request.post(`${BASE}/api/penjualan/${nota.sale.id}/refund`, {
      headers: { Authorization: `Bearer ${(await sesiApi(request, OWNER_EMAIL, OWNER_PASS)).token}` },
      data: { alasan: "uji", metode_kembali: "qris", items: [{ sale_item_id: nota.items.find((i) => i.menuNama === HABIS)!.id, qty: 1 }] },
    });
    expect(refund.ok(), `PREMIS: satu sajiannya direfund: ${await refund.text()}`).toBe(true);
    await bukaPapanTerlambat(page);
    await expect(sajian(page, HABIS), "PREMIS: tampil 0 porsi").toContainText("0×");
    await page.getByRole("button", { name: "Pindahkan ke Selesai" }).click();
    await expect.poll(() => harusDibuat(request)).toEqual([]);
    await sajian(page, HABIS).getByRole("button", { name: /Kembalikan/ }).click();
    await expect.poll(() => harusDibuat(request)).toEqual([`0 ${HABIS}`]);
    await page.waitForTimeout(1_100); // tombolnya muncul persis di bekas Kembalikan
    await sajian(page, HABIS).getByTestId("sajian-selesai").click();
    await expect.poll(() => harusDibuat(request)).toEqual([]);
  });

  test("bill-nya terbuka di kasir selagi dapur menyelesaikan satu dari dua porsi: disimpan lagi, tak ditolak dan tak dobel", async ({ page, request }) => {
    const bill = await buatBill(request, { qty: 2 });
    await bukaBillnya(page);
    await dapurMenyelesaikan(request, bill, 1);
    await expect(baris(page).filter({ hasText: HABIS }), "PREMIS: layar kasirnya belum tahu").toContainText("× 2");
    await keKatalog(page);
    await ketuk(page, LAIN);
    await simpan(page);
    expect(await isiBill(request, bill)).toEqual([`1 ${HABIS} dikerjakan`, `1 ${HABIS} selesai`, `2 ${LAIN} dikerjakan`]);
  });

  test("…lalu langsung dibayar dari layar itu: yang sudah dimasak tidak dipesankan lagi ke dapur", async ({ page, request }) => {
    const bill = await buatBill(request, { qty: 2 });
    await bukaBillnya(page);
    await dapurMenyelesaikan(request, bill, 1);
    await dapurMenyelesaikan(request, bill, 1);
    expect(await harusDibuat(request), "PREMIS: keduanya sudah selesai").toEqual([`1 ${LAIN}`]);
    await bayar(page);
    expect(await harusDibuat(request)).toEqual([`1 ${LAIN}`]);
  });
});
