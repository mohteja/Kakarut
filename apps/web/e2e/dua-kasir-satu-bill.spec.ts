/**
 * DUA KASIR, SATU BILL (UAT 2026-12-24, lanjutan temuan 6).
 *
 * `PUT /open-bill/:id` menulis ulang seluruh isi bill dari layar pengirimnya,
 * dan pembayaran menagih bill itu dari layar yang sama. Terukur 26 Des 2026
 * pada layar yang dimuat sebelum kasir lain menyimpan perubahannya:
 *
 *   Perbarui Bill   dua kasir menaikkan satu sajian 1 → 2: dua-duanya 200,
 *                   bill-nya 2 padahal dipesan 3;
 *   Bayar           kasir lain menaikkannya ke 2, layar ini juga lalu membayar:
 *                   201, struknya 2 porsi, dapurnya memasak 2, dipesan 3.
 *
 * Tak satu pun memberi pesan. Sekarang kiriman dari layar yang tertinggal
 * ditahan server, isinya dimuat ulang di sini dengan pesanan baru kasirnya
 * tetap ada, dan baru tersimpan sesudah ia menekan lagi.
 *
 * Kasir lain diperankan lewat API. Yang dibaca di akhir tiap tes isi bill,
 * penjualan, dan papan dapur di SERVER, bukan layar.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  absenMasuk, BASE, IZIN_BATAL, KASIR_EMAIL, KASIR_PASS, masukLewatSesi, pastikanShiftTerbuka, pilihMeja,
} from "./util";

const TAMU = "Tamu Dua Kasir";
/** Tiap tes tamunya sendiri: yang sudah dibayar tinggal di papan dapur, dan ikut terhitung. */
let tamu = TAMU;
const [SATU, DUA, TIGA] = ["Alpukat Sultan", "Dragon Banana Bliss", "Jeruk Seger Basooopa"];

type Baris = {
  id: string; menu_id: string; menu_nama: string; qty: number; pesanan_status: string;
  catatan: string | null; dine_in_override: boolean | null;
};
type Bill = { id: string; sidik: string; customer_nama: string | null; items: Baris[] };
type Kiriman = { id?: string; menu_id: string; qty: number; catatan?: string | null; dine_in_override?: boolean | null };
type Kartu = { customer: string | null; items: { nama: string; qty: number; status: string }[] };
type Jual = { items: { menuNama: string; qty: number; catatan: string | null }[] };

let token = "";
const kepala = () => ({ Authorization: `Bearer ${token}` });
const baca = async <T>(request: APIRequestContext, jalur: string) =>
  (await (await request.get(`${BASE}/api${jalur}`, { headers: kepala() })).json()) as T;
const menuId = async (request: APIRequestContext, nama: string) =>
  (await baca<{ id: string; nama: string }[]>(request, "/menu")).find((m) => m.nama === nama)!.id;

async function bereskan(request: APIRequestContext) {
  for (const b of await baca<{ id: string; customer_nama: string | null }[]>(request, "/open-bill")) {
    if (b.customer_nama?.startsWith(TAMU)) {
      await request.delete(`${BASE}/api/open-bill/${b.id}`, { headers: kepala(), data: IZIN_BATAL });
    }
  }
}
/** Bill bawa pulang yang masih dimasak: satu porsi [SATU] dan satu porsi [DUA]. */
async function buatBill(request: APIRequestContext) {
  const meja = (await baca<{ id: string; tipe: string }[]>(request, "/meja")).find((m) => m.tipe === "takeaway")!;
  const items = [{ menu_id: await menuId(request, SATU), qty: 1 }, { menu_id: await menuId(request, DUA), qty: 1 }];
  const r = await request.post(`${BASE}/api/open-bill`, { headers: kepala(), data: { meja_id: meja.id, customer_nama: tamu, items } });
  expect(r.status(), "PREMIS: bill-nya tersimpan").toBe(201);
  return (await r.json()) as Bill;
}
/**
 * Kasir lain membuka bill yang sama dan menyimpan perubahannya LEBIH DULU.
 * [ubah] menerima isi bill saat itu; yang dipulangkannya ikut dikirim sebagai kepala bill.
 */
async function kasirLain(request: APIRequestContext, bill: Bill, ubah: (items: Kiriman[], satu: Kiriman) => object | void) {
  const kini = await baca<Bill>(request, `/open-bill/${bill.id}`);
  const items: Kiriman[] = kini.items.map((i) => ({
    id: i.id, menu_id: i.menu_id, qty: i.qty,
    ...(i.catatan ? { catatan: i.catatan } : {}),
    ...(i.dine_in_override !== null ? { dine_in_override: i.dine_in_override } : {}),
  }));
  const satu = items[kini.items.findIndex((i) => i.menu_nama === SATU)];
  const kepalaBill = ubah(items, satu) ?? {};
  const r = await request.put(`${BASE}/api/open-bill/${bill.id}`, { headers: kepala(), data: { ...kepalaBill, items, sidik: kini.sidik } });
  expect(r.ok(), `PREMIS: perubahan kasir lain tersimpan (${await r.text()})`).toBe(true);
}
const tersimpan = async (request: APIRequestContext, bill: Bill) => {
  const b = await baca<Bill>(request, `/open-bill/${bill.id}`);
  return {
    tamu: b.customer_nama,
    isi: b.items.map((i) => `${i.qty} ${i.menu_nama}${i.catatan ? ` (${i.catatan})` : ""} ${i.pesanan_status}`).sort(),
  };
};
/** Yang masih harus dibuat dapur untuk tamu ini, dibaca dari papannya. */
const harusDibuat = async (request: APIRequestContext) =>
  (await baca<Kartu[]>(request, "/pesanan")).filter((k) => k.customer === tamu)
    .flatMap((k) => k.items).filter((i) => i.status === "dikerjakan").map((i) => `${i.qty} ${i.nama}`).sort();

const baris = (page: Page) => page.getByPlaceholder(/tanpa gula/).locator("..");
const sajian = (page: Page, menu: string) => baris(page).filter({ hasText: menu });
const catatan = (page: Page, menu: string) => sajian(page, menu).getByPlaceholder(/tanpa gula/);
const belumDisimpan = (page: Page) => baris(page).filter({ hasText: "Baru — belum disimpan" });
const namaTamu = (page: Page) => page.getByPlaceholder("Nama konsumen");
const naikkan = (page: Page, menu: string) => sajian(page, menu).getByRole("button", { name: "Tambah jumlah" }).click();
const perbarui = (page: Page) => page.getByRole("button", { name: "Perbarui Bill" }).click();
const kabar = (page: Page) => page.getByText("Bill ini berubah di perangkat lain");
async function ketukMenu(page: Page, menu: string) {
  await page.getByRole("button", { name: "Minuman Segar" }).click();
  await page.getByRole("button", { name: new RegExp(menu) }).first().click();
}
async function bukaBillnya(page: Page) {
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  await pilihMeja(page, "Kasir & Take Away");
  await page.getByTestId("daftar-take-away").getByRole("button", { name: new RegExp(tamu) }).click();
  await expect(baris(page)).toHaveCount(2);
}
/** Ditahan: kabarnya terbaca utuh, dan keranjangnya TIDAK dikosongkan. */
async function ditahan(page: Page, jumlahBaris: number) {
  await expect(kabar(page)).toBeVisible();
  await expect(kabar(page)).toBeInViewport({ ratio: 1 });
  await expect(baris(page)).toHaveCount(jumlahBaris);
}
async function simpanLagi(page: Page) {
  await perbarui(page);
  await expect(baris(page)).toHaveCount(0);
}
/** Dari keranjang sampai tombol terakhir jendela pembayaran. */
async function tekanBayar(page: Page) {
  await page.getByRole("button", { name: /Lanjut →/ }).click();
  await lanjutBayar(page);
}
async function lanjutBayar(page: Page) {
  await page.getByRole("button", { name: /Lanjut ke Pembayaran/ }).click();
  await page.getByRole("button", { name: /Uang pas/ }).click();
  await page.getByRole("button", { name: /Simpan & Cetak/ }).click();
}
/** Pembayarannya ditahan: belum ada struk, dan jendelanya kembali ke baca-ulang pesanan. */
async function bayarDitahan(page: Page) {
  await expect(page.getByTestId("bill-berubah-bayar")).toContainText("Bill ini berubah di perangkat lain");
  await expect(page.getByRole("heading", { name: "Resume Order" })).toBeVisible();
  await expect(page.locator("#struk-print")).toHaveCount(0);
}
/** Penjualan yang benar-benar tercatat, dari jawaban servernya. */
async function terjual(page: Page, lalu: () => Promise<void>) {
  const jawaban = page.waitForResponse(
    (r) => r.url().endsWith("/api/penjualan") && r.request().method() === "POST" && r.status() === 201,
  );
  await lalu();
  const { items } = (await (await jawaban).json()) as Jual;
  await expect(page.locator("#struk-print")).toHaveCount(1);
  return items.map((i) => `${i.qty} ${i.menuNama}${i.catatan ? ` (${i.catatan})` : ""}`).sort();
}

test.beforeEach(async ({ page, request }) => {
  tamu = `${TAMU} ${Date.now() % 1_000_000}`;
  token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await bereskan(request);
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
});
test.afterEach(({ request }) => bereskan(request));

test("dua kasir menaikkan porsi sajian yang sama: yang kedua diberi tahu, dan ketiga porsinya tersimpan", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  await kasirLain(request, bill, (_, satu) => { satu.qty = 2; });

  // Layar ini belum tahu: baginya porsinya naik dari 1 ke 2.
  await naikkan(page, SATU);
  await expect(sajian(page, SATU)).toContainText("× 2");
  await perbarui(page);
  await ditahan(page, 2);
  await expect(kabar(page)).toContainText("pesanan baru Anda tetap ada. Periksa, lalu tekan Perbarui Bill lagi.");
  await expect(sajian(page, SATU), "dua porsi di sana, satu lagi dari sini").toContainText("× 3");
  expect((await tersimpan(request, bill)).isi, "belum ada yang ditulis").toEqual([`1 ${DUA} dikerjakan`, `2 ${SATU} dikerjakan`]);

  await simpanLagi(page);
  expect((await tersimpan(request, bill)).isi).toEqual([`1 ${DUA} dikerjakan`, `3 ${SATU} dikerjakan`]);
  expect(await harusDibuat(request)).toEqual([`1 ${DUA}`, `3 ${SATU}`]);
});

test("kasir lain mengganti catatan sajian dan nama tamunya, kasir ini menambah menu: tak ada yang kembali ke isi lama", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  const namaBaru = `${tamu} (meja luar)`;
  await kasirLain(request, bill, (_, satu) => {
    satu.catatan = "tanpa es";
    return { customer_nama: namaBaru };
  });

  await ketukMenu(page, TIGA);
  await expect(belumDisimpan(page)).toContainText(TIGA);
  await perbarui(page);
  await ditahan(page, 3);
  await expect(catatan(page, SATU)).toHaveValue("tanpa es");
  await expect(namaTamu(page)).toHaveValue(namaBaru);
  await expect(belumDisimpan(page), "pesanan barunya masih di layar").toContainText(TIGA);

  await simpanLagi(page);
  expect(await tersimpan(request, bill)).toEqual({
    tamu: namaBaru,
    isi: [`1 ${SATU} (tanpa es) dikerjakan`, `1 ${DUA} dikerjakan`, `1 ${TIGA} dikerjakan`],
  });
});

test("catatan yang sama diganti di dua layar: milik kasir lain yang dipakai, dan kasir ini diberi tahu sajian yang mana", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  await kasirLain(request, bill, (_, satu) => { satu.catatan = "tanpa es"; });

  await catatan(page, SATU).fill("es banyak");
  await catatan(page, DUA).fill("gelas besar");
  await perbarui(page);
  await ditahan(page, 2);
  await expect(kabar(page)).toContainText(
    `Perubahan Anda pada ${SATU} tidak dipakai karena bagian itu juga diubah di sana. Periksa lagi, lalu tekan Perbarui Bill.`,
  );
  await expect(catatan(page, SATU)).toHaveValue("tanpa es");
  await expect(catatan(page, DUA), "yang hanya diubah di sini dipertahankan").toHaveValue("gelas besar");

  await simpanLagi(page);
  expect((await tersimpan(request, bill)).isi).toEqual([`1 ${SATU} (tanpa es) dikerjakan`, `1 ${DUA} (gelas besar) dikerjakan`]);
});

test("aplikasinya diperbarui di tengah pesanan: pegangan bill-nya ikut dititipkan", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  await naikkan(page, SATU);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("kakarut:update-available")));
  const dimuat = page.waitForEvent("load");
  await page.getByRole("button", { name: "Perbarui sekarang" }).click();
  await dimuat;
  await expect(sajian(page, SATU)).toContainText("× 2");
  await kasirLain(request, bill, (_, satu) => { satu.qty = 2; });

  await perbarui(page);
  await ditahan(page, 2);
  await expect(sajian(page, SATU)).toContainText("× 3");
  await simpanLagi(page);
  expect((await tersimpan(request, bill)).isi).toEqual([`1 ${DUA} dikerjakan`, `3 ${SATU} dikerjakan`]);
});

test("disimpan lewat “Yakin ganti meja?”: jendelanya menutup supaya isinya terbaca, dan mejanya belum berganti", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  await kasirLain(request, bill, (_, satu) => { satu.qty = 2; });
  await naikkan(page, SATU);

  await page.getByRole("button", { name: /^Meja\s*Kasir & Take Away/ }).click();
  await page.getByRole("button", { name: /Simpan perubahan di/ }).click();
  await ditahan(page, 2);
  await expect(page.getByRole("heading", { name: "Yakin ganti meja?" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Pilih Meja" })).toHaveCount(0);
  await expect(sajian(page, SATU)).toContainText("× 3");
});

test("menu yang diketuk selagi simpanannya di jalan ikut dipasang di atas isi segarnya", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  await kasirLain(request, bill, (_, satu) => { satu.qty = 2; });
  let lepas = () => {};
  const jalan = new Promise<void>((r) => { lepas = r; });
  await page.route(`**/api/open-bill/${bill.id}`, async (r) => {
    if (r.request().method() === "PUT") await jalan;
    await r.fallback();
  });
  await naikkan(page, SATU);
  await perbarui(page);
  await expect(page.getByRole("button", { name: "Menyimpan…" })).toBeVisible();
  await ketukMenu(page, TIGA);
  await expect(belumDisimpan(page)).toContainText(TIGA);
  lepas();

  await ditahan(page, 3);
  await expect(belumDisimpan(page)).toContainText(TIGA);
  await simpanLagi(page);
  expect((await tersimpan(request, bill)).isi).toEqual([`1 ${DUA} dikerjakan`, `1 ${TIGA} dikerjakan`, `3 ${SATU} dikerjakan`]);
});

/*
 * JAWABAN SIMPANANNYA HILANG. Layar ini tak tahu perubahannya tersimpan atau
 * tidak, dan kasir lain bisa mengubah bill-nya sebelum tombolnya ditekan lagi.
 * Dulu yang dibandingkan hanya layar dengan bill: satu porsi dari sana dan satu
 * porsi dari sini terbaca sebagai "sudah sama".
 */
/** Kiriman pertama ke [jalur] terputus; [sampai] = sesudah tersimpan di server, atau sebelum tiba di sana. */
async function putuskanSekali(page: Page, metode: "POST" | "PUT", jalur: string, sampai = true) {
  let kiriman = 0;
  await page.route(`**/api${jalur}`, async (r) => {
    if (r.request().method() !== metode || kiriman++ > 0) return r.fallback();
    if (sampai) expect((await r.fetch()).ok(), "PREMIS: perubahannya memang tersimpan").toBe(true);
    await r.abort("connectionreset");
  });
}
const belumPasti = (page: Page) => expect(page.getByTestId("kiriman-belum-pasti")).toContainText("belum pasti tersimpan");
/** Bill terbuka, satu porsi [SATU] ditambah, dan jawaban Perbarui Bill-nya hilang. */
async function perbaruiTerputus(page: Page, bill: Bill, sampai = true) {
  await putuskanSekali(page, "PUT", `/open-bill/${bill.id}`, sampai);
  await bukaBillnya(page);
  await naikkan(page, SATU);
  await perbarui(page);
  await belumPasti(page);
}

test("jawaban Perbarui Bill hilang, lalu kasir lain dan kasir ini sama-sama menambah satu porsi: keempatnya tersimpan", async ({ page, request }) => {
  const bill = await buatBill(request);
  await perbaruiTerputus(page, bill);
  // Yang tersimpan 2. Kasir lain menambah satu, tamunya di sini juga.
  await kasirLain(request, bill, (_, satu) => { satu.qty += 1; });
  await naikkan(page, SATU);

  await perbarui(page);
  await ditahan(page, 2);
  await expect(sajian(page, SATU)).toContainText("× 4");
  await simpanLagi(page);
  expect((await tersimpan(request, bill)).isi).toEqual([`1 ${DUA} dikerjakan`, `4 ${SATU} dikerjakan`]);
});

test("jawaban Perbarui Bill hilang, dan porsi serta catatannya diubah di sana: kasir tidak diminta PIN untuk porsi orang lain", async ({ page, request }) => {
  const bill = await buatBill(request);
  await perbaruiTerputus(page, bill);
  await kasirLain(request, bill, (_, satu) => { satu.qty += 1; satu.catatan = "tanpa es"; });

  await perbarui(page);
  await ditahan(page, 2);
  await expect(page.getByRole("heading", { name: /Kurangi porsi/ })).toHaveCount(0);
  await expect(sajian(page, SATU)).toContainText("× 3");
  await expect(catatan(page, SATU)).toHaveValue("tanpa es");
  await simpanLagi(page);
  expect((await tersimpan(request, bill)).isi).toEqual([`1 ${DUA} dikerjakan`, `3 ${SATU} (tanpa es) dikerjakan`]);
});

test("jawaban Open Bill hilang, dan kasir lain sudah menambah di bill itu: porsi dari dua layar tetap ada semua", async ({ page, request }) => {
  await putuskanSekali(page, "POST", "/open-bill");
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  await pilihMeja(page, "Kasir & Take Away");
  const baru = page.getByTestId("take-away-baru");
  if (await baru.isVisible()) await baru.click();
  await ketukMenu(page, SATU);
  await namaTamu(page).fill(tamu);
  await page.getByRole("button", { name: "Open Bill", exact: true }).click();
  await belumPasti(page);

  const bill = (await baca<Bill[]>(request, "/open-bill")).find((b) => b.customer_nama === tamu)!;
  await kasirLain(request, bill, (_, satu) => { satu.qty = 2; });
  await naikkan(page, SATU);
  await page.getByRole("button", { name: "Open Bill", exact: true }).click();
  await ditahan(page, 1);
  await expect(sajian(page, SATU)).toContainText("× 3");
  await simpanLagi(page);
  expect(await tersimpan(request, bill)).toEqual({ tamu, isi: [`3 ${SATU} dikerjakan`] });
  expect((await baca<Bill[]>(request, "/open-bill")).filter((b) => b.customer_nama === tamu), "tetap satu bill").toHaveLength(1);
});

test("jawaban Perbarui Bill hilang, bill-nya dibuka lagi dari daftar, lalu ditambah satu: bertambah satu saja", async ({ page, request }) => {
  const bill = await buatBill(request);
  await perbaruiTerputus(page, bill);
  await kasirLain(request, bill, (_, satu) => { satu.qty += 1; });
  await page.getByRole("button", { name: new RegExp(`${tamu}.*item`) }).click();
  await expect(sajian(page, SATU)).toContainText("× 3");
  await expect(page.getByTestId("kiriman-belum-pasti")).toHaveCount(0);

  await naikkan(page, SATU);
  await simpanLagi(page);
  await expect(kabar(page)).toHaveCount(0);
  expect((await tersimpan(request, bill)).isi).toEqual([`1 ${DUA} dikerjakan`, `4 ${SATU} dikerjakan`]);
});

test("bill lain dibuka selagi simpanannya ditahan di jalan: layarnya tidak kembali ke bill yang tadi", async ({ page, request }) => {
  const bill = await buatBill(request);
  const pertama = tamu;
  tamu = `${pertama} B`;
  const lain = await buatBill(request);
  await kasirLain(request, lain, (_, satu) => { satu.catatan = "bill lain"; });
  tamu = pertama;
  let lepas = () => {};
  const jalan = new Promise<void>((r) => { lepas = r; });
  await page.route(`**/api/open-bill/${bill.id}`, async (r) => {
    if (r.request().method() === "PUT") await jalan;
    await r.fallback();
  });
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  await pilihMeja(page, "Kasir & Take Away");
  await page.getByTestId("daftar-take-away").getByRole("button", { name: new RegExp(`${pertama}\\b(?! B)`) }).click();
  await expect(baris(page)).toHaveCount(2);
  await kasirLain(request, bill, (_, satu) => { satu.qty = 2; });
  await naikkan(page, SATU);
  await perbarui(page);
  await page.getByRole("button", { name: new RegExp(`${pertama} B.*item`) }).click();
  await expect(catatan(page, SATU)).toHaveValue("bill lain");

  const ditolak = page.waitForResponse((r) => r.request().method() === "PUT" && r.status() === 409);
  const dimuat = page.waitForResponse((r) => r.request().method() === "GET" && r.url().endsWith(`/open-bill/${bill.id}`));
  lepas();
  await Promise.all([ditolak, dimuat]);
  await page.waitForTimeout(300);
  await expect(catatan(page, SATU), "masih bill yang dibuka terakhir").toHaveValue("bill lain");
  await expect(namaTamu(page)).toHaveValue(`${pertama} B`);
  await expect(kabar(page)).toHaveCount(0);
});

test("kasir lain menaikkan porsinya, layar ini juga lalu langsung Bayar: ditahan dulu, lalu ketiganya ditagih dan dimasak", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  await kasirLain(request, bill, (_, satu) => { satu.qty = 2; });

  await naikkan(page, SATU);
  await tekanBayar(page);
  await bayarDitahan(page);
  // Uang yang tadi disebut ke tamu sudah bukan totalnya: kasir membacakannya lagi.
  await expect(page.getByText(/Total berubah dari/)).toBeVisible();
  await expect(page.getByText(`3× ${SATU}`)).toBeVisible();
  expect((await tersimpan(request, bill)).isi, "bill-nya masih terbuka dan belum disentuh").toEqual(
    [`1 ${DUA} dikerjakan`, `2 ${SATU} dikerjakan`],
  );

  expect(await terjual(page, () => lanjutBayar(page))).toEqual([`1 ${DUA}`, `3 ${SATU}`]);
  expect(await harusDibuat(request)).toEqual([`1 ${DUA}`, `3 ${SATU}`]);
});

test("jawaban Perbarui Bill hilang lalu langsung Bayar: perubahan dari layar ini sendiri tidak dihitung dua kali", async ({ page, request }) => {
  const bill = await buatBill(request);
  await putuskanSekali(page, "PUT", `/open-bill/${bill.id}`);
  await bukaBillnya(page);
  await naikkan(page, SATU);
  await ketukMenu(page, TIGA);
  await perbarui(page);
  await belumPasti(page);

  await tekanBayar(page);
  await expect(page.getByTestId("bill-berubah-bayar")).toHaveText(
    "Perubahan bill ini tadi ternyata sudah tersimpan, dan isinya sudah dimuat ulang. Periksa, lalu lanjutkan pembayarannya lagi.",
  );
  await expect(page.getByRole("heading", { name: "Resume Order" })).toBeVisible();
  await expect(page.getByText(/Total berubah dari/)).toHaveCount(0);
  expect(await terjual(page, () => lanjutBayar(page))).toEqual([`1 ${DUA}`, `1 ${TIGA}`, `2 ${SATU}`]);
  expect(await harusDibuat(request)).toEqual([`1 ${DUA}`, `1 ${TIGA}`, `2 ${SATU}`]);
});

for (const [nasib, sampai, porsi] of [["ternyata tersimpan", true, 4], ["ternyata tak pernah sampai", false, 3]] as const) {
  test(`jawaban Perbarui Bill hilang (${nasib}), kasir lain menambah satu, lalu langsung Bayar: ${porsi} porsi`, async ({ page, request }) => {
    const bill = await buatBill(request);
    await perbaruiTerputus(page, bill, sampai);
    await kasirLain(request, bill, (_, satu) => { satu.qty += 1; });
    if (sampai) await naikkan(page, SATU); // tamunya menambah satu lagi sesudah itu

    await tekanBayar(page);
    await bayarDitahan(page);
    await expect(page.getByText(`${porsi}× ${SATU}`)).toBeVisible();
    expect(await terjual(page, () => lanjutBayar(page))).toEqual([`1 ${DUA}`, `${porsi} ${SATU}`]);
    expect(await harusDibuat(request)).toEqual([`1 ${DUA}`, `${porsi} ${SATU}`]);
  });
}

for (const ikutMenambah of [true, false]) {
  test(`kasir lain menambah sajian, layar ini ${ikutMenambah ? "menambah yang sama" : "tak mengubah apa pun"} lalu langsung Bayar: semuanya ditagih`, async ({ page, request }) => {
    const bill = await buatBill(request);
    await bukaBillnya(page);
    const tiga = await menuId(request, TIGA);
    await kasirLain(request, bill, (items) => { items.push({ menu_id: tiga, qty: 1, catatan: "kasir lain" }); });

    if (ikutMenambah) await ketukMenu(page, TIGA);
    await tekanBayar(page);
    await bayarDitahan(page);
    await expect(page.getByText(/Total berubah dari/)).toBeVisible();

    const semua = [`1 ${DUA}`, `1 ${SATU}`, `1 ${TIGA} (kasir lain)`, ...(ikutMenambah ? [`1 ${TIGA}`] : [])].sort();
    expect(await terjual(page, () => lanjutBayar(page))).toEqual(semua);
    expect(await harusDibuat(request)).toEqual([`1 ${DUA}`, `1 ${SATU}`, ...Array(ikutMenambah ? 2 : 1).fill(`1 ${TIGA}`)].sort());
  });
}

test("kasir lain mengganti catatan sajian, layar ini langsung Bayar: totalnya tetap, catatannya yang baru", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  await kasirLain(request, bill, (_, satu) => { satu.catatan = "tanpa es"; });

  await tekanBayar(page);
  await bayarDitahan(page);
  await expect(page.getByText(/Total berubah dari/)).toHaveCount(0);
  await expect(page.getByText("* tanpa es")).toBeVisible();
  expect(await terjual(page, () => lanjutBayar(page))).toEqual([`1 ${SATU} (tanpa es)`, `1 ${DUA}`]);
});

test("tak ada yang berubah di sana: Perbarui Bill dan Bayar jalan seperti biasa, tanpa kabar apa pun", async ({ page, request }) => {
  const bill = await buatBill(request);
  await bukaBillnya(page);
  await naikkan(page, SATU);
  await simpanLagi(page);
  await expect(kabar(page)).toHaveCount(0);
  expect((await tersimpan(request, bill)).isi).toEqual([`1 ${DUA} dikerjakan`, `2 ${SATU} dikerjakan`]);

  await bukaBillnya(page);
  await naikkan(page, DUA);
  expect(await terjual(page, () => tekanBayar(page))).toEqual([`2 ${SATU}`, `2 ${DUA}`]);
});
