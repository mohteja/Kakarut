/**
 * KERANJANG KASIR DI LAYAR KECIL (UAT 2026-12-24, lanjutan temuan 6).
 *
 * Dulu hanya daftar pesanannya yang boleh menyusut. Begitu kotak Open Bill,
 * peringatan stok, dan tombol cetak memenuhi tingginya, daftar itu habis sampai
 * 0 px dan tombol bayarnya keluar layar. Terukur dengan delapan bill bawa
 * pulang: terjadi bahkan di 1440×900. Di HP tombolnya tak pernah menempel.
 *
 * "Utuh" di sini berarti utuh di dalam layar TANPA kasir menggulung apa pun.
 * `toBeVisible` saja tetap hijau untuk baris yang seluruhnya tergulung.
 */
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { absenMasuk, BASE, IZIN_BATAL, KASIR_EMAIL, KASIR_PASS, masukLewatSesi, pastikanShiftTerbuka, pilihMeja } from "./util";

const TAMU = Array.from({ length: 12 }, (_, i) => `Tamu Ukur ${i + 1}`);
const MINUMAN = ["Alpukat Sultan", "Dragon Banana Bliss", "Jeruk Seger Basooopa", "Kweni Tropicana", "Lemon Chill Booster", "Lime Blast Cooler"];

let token = "";
const kepala = () => ({ Authorization: `Bearer ${token}` });

async function bereskan(request: APIRequestContext) {
  const semua = (await (await request.get(`${BASE}/api/open-bill`, { headers: kepala() })).json()) as { id: string; customer_nama: string | null }[];
  for (const b of semua.filter((x) => TAMU.includes(x.customer_nama ?? ""))) {
    await request.delete(`${BASE}/api/open-bill/${b.id}`, { headers: kepala(), data: IZIN_BATAL });
  }
}
/** Bill bawa pulang yang masih berjalan, masing-masing dua menu. */
async function buatBill(request: APIRequestContext, jumlah: number) {
  const baca = async <T>(jalur: string) => (await (await request.get(`${BASE}/api${jalur}`, { headers: kepala() })).json()) as T;
  const meja = (await baca<{ id: string; tipe: string }[]>("/meja")).find((m) => m.tipe === "takeaway")!;
  const menu = await baca<{ id: string; nama: string }[]>("/menu");
  const items = MINUMAN.slice(0, 2).map((n) => ({ menu_id: menu.find((m) => m.nama === n)!.id, qty: 1, catatan: "es sedikit" }));
  for (const customer_nama of TAMU.slice(0, jumlah)) {
    const r = await request.post(`${BASE}/api/open-bill`, { headers: kepala(), data: { meja_id: meja.id, customer_nama, items } });
    expect(r.status(), "PREMIS: bill bawa pulangnya tersimpan").toBe(201);
  }
}

const catatan = (page: Page) => page.getByPlaceholder(/tanpa gula/);
/** Kotak satu baris pesanan; catatannya anak langsungnya. */
const baris = (page: Page, ke: number) => catatan(page).nth(ke).locator("..");
const peringatanStok = (page: Page) => page.getByText("Keranjang ini membuat stok minus");
const tombol = (page: Page, nama: string) => page.getByRole("button", { name: nama, exact: true });
const utuh = (l: Locator, pesan?: string) => expect(l, pesan).toBeInViewport({ ratio: 1 });
async function tombolUtuh(page: Page, simpan: "Open Bill" | "Perbarui Bill") {
  await utuh(tombol(page, simpan), simpan);
  await utuh(tombol(page, "Lanjut →"), "Lanjut");
}

const STOK_CUKUP = { blokir_jual_minus: false, akan_ditolak: false, pesan: "", kurang: [] };

/** Keadaan terburuk yang lazim: printer thermal menyala dan peringatan stoknya panjang. */
async function bukaKasir(page: Page, request: APIRequestContext, layar: [number, number], { thermal = true } = {}) {
  await page.setViewportSize({ width: layar[0], height: layar[1] });
  await page.route("**/api/penjualan/cek-stok", (r) => r.fulfill({ json: {
    blokir_jual_minus: false, akan_ditolak: false,
    pesan: `Stok tidak cukup: ${Array.from({ length: 14 }, (_, i) => `Bahan Uji ${i + 1} (sisa -40 pcs, butuh 5)`).join("; ")}`,
    kurang: [{ ingredient_id: "b", nama: "Bahan Uji 1", satuan: "pcs", saldo: -40, butuh: 5 }],
  } }));
  if (thermal) {
    await page.addInitScript(() => localStorage.setItem("kakarut.printer", JSON.stringify({ v: 1, transport: "mock" })));
  }
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
}
/** `adaBill`: daftar pesanan berjalan muncul lebih dulu, kasir memilih yang baru. */
async function pesananBaru(page: Page, adaBill = false) {
  await pilihMeja(page, "Kasir & Take Away");
  if (adaBill) await page.getByTestId("take-away-baru").click();
  await page.getByRole("button", { name: "Minuman Segar" }).click();
}
const ketuk = (page: Page, menu: string) => page.getByRole("button", { name: new RegExp(menu) }).first().click();

test.beforeEach(async ({ request }) => {
  token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await bereskan(request);
});
test.afterEach(({ request }) => bereskan(request));

for (const layar of [[1366, 650], [1280, 720], [360, 640]] as [number, number][]) {
  test(`${layar.join("×")}: bill yang dibuka langsung memperlihatkan pesanannya, dan tombolnya tetap di layar`, async ({ page, request }) => {
    await buatBill(request, 8);
    await bukaKasir(page, request, layar);
    await pilihMeja(page, "Kasir & Take Away");
    await page.getByTestId("daftar-take-away").getByRole("button", { name: /Tamu Ukur 1\b/ }).click();
    await expect(catatan(page)).toHaveCount(2);
    await expect(peringatanStok(page)).toBeVisible();

    await utuh(baris(page, 0), "pesanan pertama");
    await tombolUtuh(page, "Perbarui Bill");
    await utuh(page.getByRole("button", { name: /Cetak Pesanan/ }), "Cetak Pesanan");
    await utuh(page.getByRole("button", { name: /Cetak Bon Tagihan/ }), "Cetak Bon Tagihan");
    // Nama tamunya bisa ikut tergulung, jadi disebut lagi di sebelah totalnya.
    await utuh(page.getByTestId("pesanan-siapa"));
    await expect(page.getByTestId("pesanan-siapa")).toHaveText(/^TA-\d+ · Tamu Ukur 1$/);

    if (layar[0] < 768) {
      // Lembarnya ditutup dalam keadaan tergulung, lalu dibuka lagi.
      await catatan(page).last().click();
      await page.getByTestId("keranjang-kembali").click();
      await page.getByTestId("bilah-keranjang").click();
      await utuh(baris(page, 0), "pesanan pertama, sesudah lembarnya dibuka lagi");
    }
  });
}

test("laptop kecil: menu yang baru diketuk selalu kelihatan, juga sesudah peringatan stoknya muncul", async ({ page, request }) => {
  await buatBill(request, 8);
  await bukaKasir(page, request, [1366, 650]);
  let terbaca = false;
  await page.route("**/api/penjualan/cek-stok", (r) =>
    terbaca ? r.fallback() : r.fulfill({ status: 500, json: { error: "uji" } }));
  await pesananBaru(page, true);
  for (const [i, menu] of MINUMAN.entries()) {
    await ketuk(page, menu);
    await expect(catatan(page)).toHaveCount(i + 1);
    await utuh(baris(page, i), menu);
    // Datang sebentar kemudian, dan mengambil tempatnya dari bawah. Yang
    // pertama gagal dibaca: kotaknya lain, tempat yang diambilnya sama.
    await expect(terbaca ? peringatanStok(page) : page.getByText("Kecukupan stok keranjang tidak terbaca")).toBeVisible();
    await utuh(baris(page, i), `${menu}, sesudah peringatan stok`);
    terbaca = true;
  }
  await tombolUtuh(page, "Open Bill");

  // Yang sudah dipesan diketuk lagi: jumlahnya naik di barisnya yang lama.
  await ketuk(page, MINUMAN[0]);
  await expect(baris(page, 0)).toContainText("× 2");
  await utuh(baris(page, 0), "baris lama yang jumlahnya naik");
});

test("laptop kecil: menekan + tidak menggeser barisnya dari bawah tetikus", async ({ page, request }) => {
  await bukaKasir(page, request, [1366, 650]);
  // Cukup sampai ada menu yang dipesan dua: peringatannya baru muncul sesudah "+".
  await page.route("**/api/penjualan/cek-stok", (r) =>
    (r.request().postDataJSON() as { items: { qty: number }[] }).items.some((i) => i.qty > 1)
      ? r.fallback()
      : r.fulfill({ json: STOK_CUKUP }));
  await pesananBaru(page);
  for (const menu of MINUMAN.slice(0, 4)) await ketuk(page, menu);
  await utuh(baris(page, 3));
  const tambah = baris(page, 2).getByRole("button", { name: "Tambah jumlah" });
  await tambah.hover();
  const semula = await tambah.boundingBox();
  await tambah.click();
  await expect(peringatanStok(page)).toBeVisible();
  expect(await tambah.boundingBox()).toEqual(semula);
});

test("laptop kecil: kasir yang menggulung atau mengetik sendiri tidak ditarik kembali ke menu terakhir", async ({ page, request }) => {
  await bukaKasir(page, request, [1366, 650]);
  // Jawaban stoknya baru datang sesudah kasir menggulung ke atas.
  let lepas = () => {};
  const ditahan = new Promise<void>((lanjut) => { lepas = lanjut; });
  await page.route("**/api/penjualan/cek-stok", async (r) => {
    await ditahan;
    await r.fallback();
  });
  await pesananBaru(page);
  for (const menu of MINUMAN.slice(0, 5)) await ketuk(page, menu);
  await utuh(baris(page, 4));
  await baris(page, 4).hover();
  await page.mouse.wheel(0, -3000);
  const judul = page.getByRole("heading", { name: "Keranjang" });
  await utuh(judul);
  lepas();
  await expect(peringatanStok(page)).toBeVisible();
  await utuh(judul, "tetap di tempat kasir menggulungnya");

  // Mengetik mengubah keranjangnya di tiap huruf.
  await ketuk(page, MINUMAN[4]);
  await utuh(baris(page, 4));
  await catatan(page).first().focus();
  await page.keyboard.type("dingin");
  await expect(catatan(page).first()).toHaveValue("dingin");
  await utuh(catatan(page).first(), "catatan yang sedang diketik");
});

for (const layar of [[390, 844], [360, 640]] as [number, number][]) {
  test(`HP ${layar.join("×")}: lembarnya terbuka pada nama tamu dan pesanannya, tombolnya menempel di bawah`, async ({ page, request }) => {
    await buatBill(request, 8);
    await bukaKasir(page, request, layar);
    // Jawaban stoknya baru datang sesudah lembarnya dibuka.
    await page.route("**/api/penjualan/cek-stok", async (r) => {
      await new Promise((lanjut) => setTimeout(lanjut, 1500));
      await r.fallback();
    });
    await pesananBaru(page, true);
    for (const menu of MINUMAN.slice(0, 5)) await ketuk(page, menu);
    await page.getByTestId("bilah-keranjang").click();
    const nama = page.getByPlaceholder("Nama konsumen");
    await utuh(nama);
    const semula = await nama.boundingBox();
    await expect(peringatanStok(page)).toBeVisible();
    expect(await nama.boundingBox(), "lembarnya tidak melompat").toEqual(semula);
    await utuh(baris(page, 0), "pesanan pertama");
    await tombolUtuh(page, "Open Bill");

    // Klik percobaan: gagal kalau titiknya tertutup kaki keranjang.
    await catatan(page).nth(4).click({ trial: true });
    await utuh(catatan(page).nth(4), "catatan pesanan terakhir");
    await tombolUtuh(page, "Open Bill");
    await utuh(page.getByTestId("keranjang-kembali"), "jalan pulang ke menu");
  });
}

test("dua belas bill tersimpan: isian pesanan baru tetap terjangkau, dan bill terlama tetap bisa dibuka", async ({ page, request }) => {
  await buatBill(request, 12);
  await bukaKasir(page, request, [1366, 650]);
  await pesananBaru(page, true);
  await utuh(page.getByPlaceholder("Nama konsumen"));
  await page.getByRole("button", { name: /TA-\d+ · Tamu Ukur 1\b/ }).click();
  await expect(catatan(page)).toHaveCount(2);
});

test("bill disimpan dari keranjang yang tergulung: nomor antreannya langsung kelihatan", async ({ page, request }) => {
  // Delapan bill: keranjangnya tetap lebih panjang dari layar sesudah kosong.
  await buatBill(request, 8);
  await bukaKasir(page, request, [1366, 650]);
  await pesananBaru(page, true);
  await page.getByPlaceholder("Nama konsumen").fill(TAMU[8]);
  for (const menu of MINUMAN) await ketuk(page, menu);
  await utuh(baris(page, 5));
  await tombol(page, "Open Bill").click();
  await expect(page.getByTestId("antrean-tersimpan")).toContainText(TAMU[8]);
  await utuh(page.getByTestId("antrean-tersimpan"));
});

test("laptop kecil: pesanan yang dikembalikan sesudah halaman dimuat ulang langsung kelihatan", async ({ page, request }) => {
  await buatBill(request, 8);
  await bukaKasir(page, request, [1366, 650]);
  await pesananBaru(page, true);
  for (const menu of MINUMAN.slice(0, 2)) await ketuk(page, menu);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("kakarut:update-available")));
  const selesai = page.waitForEvent("load");
  await tombol(page, "Perbarui sekarang").click();
  await selesai;
  await expect(catatan(page)).toHaveCount(2);
  await expect(peringatanStok(page)).toBeVisible();
  await utuh(baris(page, 0), "pesanan pertama");
  await tombolUtuh(page, "Open Bill");
});

test("galat menyimpan tidak tenggelam di bawah peringatan stok yang panjang", async ({ page, request }) => {
  await bukaKasir(page, request, [1366, 650]);
  await pesananBaru(page);
  await ketuk(page, MINUMAN[0]);
  await expect(peringatanStok(page)).toBeVisible();
  const galat = "Shift kasir sudah ditutup dari perangkat lain. Buka kasir lagi sebelum menyimpan pesanan ini.";
  await page.route("**/api/open-bill", (r) =>
    r.request().method() === "POST" ? r.fulfill({ status: 400, json: { error: galat } }) : r.fallback());
  await tombol(page, "Open Bill").click();
  await utuh(page.getByText(galat));
  await utuh(baris(page, 0), "pesanannya");
  await tombolUtuh(page, "Open Bill");
});

test("saran member tidak terpotong di keranjang yang pendek", async ({ page, request }) => {
  await page.route("**/api/member-cari**", (r) => r.fulfill({
    json: Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, nama: `Rina ${i + 1}`, wa: `62811000${i}`, poin: 0 })),
  }));
  await bukaKasir(page, request, [1366, 650]);
  await pesananBaru(page);
  await ketuk(page, MINUMAN[0]);
  await expect(peringatanStok(page)).toBeVisible();
  await page.getByPlaceholder("Nama konsumen").pressSequentially("Rina");
  const saran = page.getByRole("list").filter({ has: page.getByRole("button", { name: /Rina 1/ }) });
  await utuh(saran, "daftar saran");
  await utuh(page.getByPlaceholder("Nama konsumen"), "yang sedang diketik");
});

test("PASANGAN — layar besar: pesanan biasa tampil seluruhnya, tak ada yang tergulung", async ({ page, request }) => {
  await buatBill(request, 2);
  // Hanya dua bill miliknya. Yang tertinggal dari pengujian lain di database ini
  // ikut tampil dan membuatnya tergulung (25 Des 2026: enam dari verify-api).
  await page.route("**/api/open-bill*", async (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const json = (await (await r.fetch()).json()) as { customer_nama: string | null }[];
    return r.fulfill({ json: json.filter((b) => TAMU.includes(b.customer_nama ?? "")) });
  });
  await bukaKasir(page, request, [1440, 900], { thermal: false });
  await page.route("**/api/penjualan/cek-stok", (r) => r.fulfill({ json: STOK_CUKUP }));
  await pesananBaru(page, true);
  for (const menu of MINUMAN.slice(0, 2)) await ketuk(page, menu);
  await utuh(page.getByRole("heading", { name: "Keranjang" }));
  for (const t of TAMU.slice(0, 2)) await utuh(page.getByRole("button", { name: new RegExp(`TA-\\d+ · ${t}\\b`) }), t);
  await utuh(page.getByText("Kanal penjualan"));
  await utuh(baris(page, 0));
  await utuh(baris(page, 1));
  await tombolUtuh(page, "Open Bill");
});

test("akun demo: pitanya tidak mendorong tombol bayar keluar layar", async ({ page, request }) => {
  const [email, sandi] = ["kasir-demo@terakasir.app", "demoterakasir"];
  await page.setViewportSize({ width: 1366, height: 650 });
  await absenMasuk(request, email, sandi);
  await masukLewatSesi(page, request, email, sandi);
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  await expect(page.getByRole("heading", { name: "Pilih Meja" })).toBeVisible();
  await utuh(page.getByTestId("pita-tamu"));
  await tombolUtuh(page, "Open Bill");
});
