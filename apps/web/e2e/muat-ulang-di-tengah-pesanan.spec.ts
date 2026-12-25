/**
 * HALAMAN DIMUAT ULANG DI TENGAH PESANAN (UAT 2026-12-24, temuan 6).
 *
 * Lapisan "Server sedang diperbarui" muncul tepat saat jawaban server hilang,
 * dan tombolnya memuat ulang halaman. Terukur 25 Des 2026: penjualannya sudah
 * tercatat, keranjangnya kosong, kasir mengetik ulang pesanannya, dan
 * penjualannya tercatat dua kali. "Perbarui sekarang" membuang pesanan dengan
 * cara yang sama.
 *
 * Yang diukur satu putaran utuh terhadap server sungguhan: hanya JAWABANNYA yang
 * dihilangkan, catatannya tetap terjadi. Aturan kuncinya sendiri diuji di
 * `apps/server/test/kunci-pesanan.test.ts`.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  BASE, IZIN_BATAL, KASIR_EMAIL, KASIR_PASS, absenMasuk, kosongkanMeja, masukLewatSesi,
  pastikanShiftTerbuka, pilihMeja,
} from "./util";

const MEJA = "Meja 4";
const MEJA_LAIN = "Meja 3";
const TAKE_AWAY = "Kasir & Take Away";
const MENU = /Premium Basooopa A/;
const MENU_LAIN = /Premium Basooopa B/;
const LAYAR = { width: 1280, height: 900 };
test.use({ viewport: LAYAR });

let token = "";
const baca = async <T>(request: APIRequestContext, jalur: string) =>
  (await (
    await request.get(`${BASE}/api${jalur}`, { headers: { Authorization: `Bearer ${token}` } })
  ).json()) as T;

/** Nomor penjualan terbaru cabang ini. */
const nomorJual = async (request: APIRequestContext) => {
  const b = await baca<{ rows?: { nomor: string }[] } | { nomor: string }[]>(
    request, "/penjualan?per_page=100",
  );
  return (Array.isArray(b) ? b : b.rows!).map((x) => x.nomor);
};
type Bill = { id: string; meja_label: string | null };
const billDi = async (request: APIRequestContext, meja: string) =>
  (await baca<Bill[]>(request, "/open-bill")).filter((b) => b.meja_label === meja);
/** Semua bill di [meja] dengan isinya seperti yang tersimpan di SERVER. */
const isiDi = async (request: APIRequestContext, meja: string) =>
  Promise.all((await billDi(request, meja)).map(async ({ id }) => {
    const b = await baca<{
      customer_nama: string | null; items: { menu_nama: string; qty: number; catatan: string | null }[];
    }>(request, `/open-bill/${id}`);
    return {
      id, tamu: b.customer_nama,
      isi: b.items.map((i) => `${i.qty} ${i.menu_nama}${i.catatan ? `, ${i.catatan}` : ""}`).sort(),
    };
  }));
/** Bill sisa di meja yang sama menghalangi Open Bill, dan kegagalannya tampak seperti sebab lain. */
async function bereskanMeja(request: APIRequestContext) {
  for (const meja of [MEJA, MEJA_LAIN, TAKE_AWAY]) {
    for (const b of await billDi(request, meja)) {
      await request.delete(`${BASE}/api/open-bill/${b.id}`, {
        headers: { Authorization: `Bearer ${token}` }, data: IZIN_BATAL,
      });
    }
    if (meja !== TAKE_AWAY) await kosongkanMeja(request, token, meja);
  }
}

/** Koneksi yang bisa diputus dan disambung dari dalam tes. */
async function koneksi(page: Page) {
  const k = { putus: false, gagal: [] as string[] };
  await page.route("**/api/**", async (r) => {
    if (!k.putus) return r.fallback();
    k.gagal.push(new URL(r.request().url()).pathname);
    await r.abort("connectionrefused");
  });
  return k;
}

/** Kiriman pertama ke [jalur] sampai ke server dan tercatat. Nasib jawabannya terserah [lalu]. */
async function hilangkanJawaban<T>(page: Page, jalur: string, lalu: (putuskan: () => Promise<void>) => unknown) {
  const hasil: { isi: T | null } = { isi: null };
  await page.route(jalur, async (r) => {
    if (hasil.isi || r.request().method() !== "POST") return r.fallback();
    const jawab = await r.fetch();
    expect(jawab.ok(), "PREMIS: servernya memang mencatat").toBe(true);
    hasil.isi = (await jawab.json()) as T;
    await lalu(() => r.abort("connectionreset"));
  });
  return hasil;
}

async function tekanMuatUlang(page: Page, nama: string) {
  const selesai = page.waitForEvent("load");
  await page.getByRole("button", { name: nama }).click();
  await selesai;
}

/** Baris keranjang, dihitung dari kotak catatannya: satu per baris. */
const catatan = (page: Page) => page.getByPlaceholder(/tanpa gula/);
const konsumen = (page: Page) => page.getByPlaceholder("Nama konsumen");
const openBill = (page: Page) => page.getByRole("button", { name: "Open Bill", exact: true });
const perbaruiBill = (page: Page) => page.getByRole("button", { name: "Perbarui Bill" });
const pemberitahuan = (page: Page) => page.getByTestId("kiriman-belum-pasti");
const ternyataTersimpan = (page: Page) => page.getByText("Pesanan tadi ternyata sudah tersimpan");
const peringatanStok = (page: Page) => page.getByText("akan DITOLAK saat Bayar");
/**
 * Terbaca UTUH walau daftar pesanannya tertekan sampai habis. Di laptop kecil
 * itu memang terjadi, dan pemberitahuan yang ditaruh di dalamnya ikut lenyap.
 */
async function diberiTahu(page: Page, teks: string) {
  await expect(pemberitahuan(page)).toContainText(teks);
  const daftar = await catatan(page).first().evaluate((el) => {
    let d: Element = el;
    while (getComputedStyle(d).overflowY !== "auto") d = d.parentElement!;
    return d.clientHeight;
  });
  await page.setViewportSize({ width: LAYAR.width, height: LAYAR.height - daftar });
  await expect(pemberitahuan(page)).toBeInViewport({ ratio: 1 });
  await page.setViewportSize(LAYAR);
}

async function pesan(page: Page, meja: string, tamu: string) {
  await pilihMeja(page, meja);
  await page.getByRole("button", { name: "Paket Premium" }).click();
  await page.getByRole("button", { name: MENU }).click();
  await catatan(page).fill("tanpa sambal");
  await konsumen(page).fill(tamu);
}
const tambahMenuLain = (page: Page) => page.getByRole("button", { name: MENU_LAIN }).click();
async function bayar(page: Page) {
  await page.getByRole("button", { name: /Lanjut →/ }).click();
  await page.getByRole("button", { name: /Lanjut ke Pembayaran/ }).click();
  await page.getByRole("button", { name: /Uang pas/ }).click();
  await page.getByRole("button", { name: /Simpan & Cetak/ }).click();
}
async function pesananKembali(page: Page, meja: string, tamu: string) {
  await expect(catatan(page)).toHaveCount(1);
  await expect(catatan(page)).toHaveValue("tanpa sambal");
  await expect(konsumen(page)).toHaveValue(tamu);
  await expect(page.getByRole("button", { name: new RegExp(`^Meja\\s*${meja}`) })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pilih Meja" })).toHaveCount(0);
}

test.beforeEach(async ({ page, request }) => {
  token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await bereskanMeja(request);
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  // Tiap keranjang dinyatakan kurang stok: peringatannya harus ada dulu, baru
  // bisa dilihat apakah ia diam pada saatnya.
  await page.route("**/api/penjualan/cek-stok", (r) =>
    r.fulfill({
      json: {
        blokir_jual_minus: true, akan_ditolak: true, pesan: "Stok tidak cukup: Baso (sisa 0 butir, butuh 3)",
        kurang: [{ ingredient_id: "b", nama: "Baso", satuan: "butir", saldo: 0, butuh: 3 }],
      },
    }),
  );
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
});
test.afterEach(({ request }) => bereskanMeja(request));

test("pembayaran yang jawabannya hilang: pesanannya kembali walau koneksinya belum pulih, dan tetap satu penjualan", async ({ page, request }) => {
  const awal = await nomorJual(request);
  const k = await koneksi(page);
  const tercatat = await hilangkanJawaban<{ sale: { nomor: string } }>(page, "**/api/penjualan", (putuskan) => {
    k.putus = true;
    return putuskan();
  });
  await pesan(page, MEJA, "Tamu Muat Ulang");
  await bayar(page);
  await tekanMuatUlang(page, "Muat ulang sekarang");

  // Daftar mejanya gagal dibaca dulu: bacaan gagal tak boleh menghabiskan titipannya.
  await expect.poll(() => k.gagal.filter((p) => p === "/api/meja").length).toBeGreaterThan(1);
  await expect(page.getByText("Server sedang diperbarui")).toBeVisible();
  k.putus = false;

  await pesananKembali(page, MEJA, "Tamu Muat Ulang");
  await diberiTahu(page, "Pembayaran ini belum pasti tercatat");
  await bayar(page);
  await expect(page.locator("#struk-print")).toContainText(tercatat.isi!.sale.nomor);
  expect((await nomorJual(request)).filter((n) => !awal.includes(n))).toEqual([tercatat.isi!.sale.nomor]);

  await page.getByRole("button", { name: "Transaksi Baru" }).click();
  await expect(catatan(page)).toHaveCount(0);
  await expect(pemberitahuan(page)).toHaveCount(0);
});

test("dimuat ulang selagi pembayarannya masih di jalan, lalu diganti pesanan orang lain: dua penjualan, dua struk", async ({ page }) => {
  // Jawabannya tak pernah datang, dan tak pernah juga dinyatakan gagal.
  const tercatat = await hilangkanJawaban<{ sale: { nomor: string } }>(page, "**/api/penjualan", () => {});
  await pesan(page, MEJA, "Tamu Lama");
  await bayar(page);
  await expect.poll(() => tercatat.isi).not.toBeNull();
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent("kakarut:server-status", { detail: { down: true } })),
  );
  await tekanMuatUlang(page, "Muat ulang sekarang");
  await pesananKembali(page, MEJA, "Tamu Lama");
  await diberiTahu(page, "Pembayaran ini belum pasti tercatat");

  // Tamu berikutnya: baris barunya masuk dulu, baru baris lamanya dibuang.
  await tambahMenuLain(page);
  await page.getByRole("button", { name: "Kurangi jumlah" }).first().click();
  await expect(catatan(page)).toHaveCount(1);
  await expect(catatan(page)).toHaveValue("");
  await expect(pemberitahuan(page)).toHaveCount(0);
  await konsumen(page).fill("Tamu Baru");
  await bayar(page);

  // Dulu yang keluar struk "Tamu Lama", dan pesanan ini tak pernah tercatat.
  const struk = page.locator("#struk-print");
  await expect(struk).toContainText("Tamu Baru");
  await expect(struk).toContainText(MENU_LAIN);
  await expect(struk).not.toContainText(tercatat.isi!.sale.nomor);
});

test("Open Bill yang jawabannya hilang lalu pesanannya ditambah: tambahannya masuk ke bill yang sama", async ({ page, request }) => {
  const k = await koneksi(page);
  const tercatat = await hilangkanJawaban<{ id: string }>(page, "**/api/open-bill", (putuskan) => {
    k.putus = true;
    return putuskan();
  });
  await pesan(page, MEJA, "Tamu Bill");
  await expect(peringatanStok(page)).toBeVisible();
  await openBill(page).click();
  await expect.poll(() => tercatat.isi).not.toBeNull();
  k.putus = false;
  await tekanMuatUlang(page, "Muat ulang sekarang");
  await pesananKembali(page, MEJA, "Tamu Bill");
  await diberiTahu(page, "Open Bill ini belum pasti tersimpan");
  // Bahannya mungkin sudah dipotong oleh kiriman tadi; menghitungnya lagi meramal
  // penolakan yang tak akan terjadi.
  await expect(peringatanStok(page)).toHaveCount(0);
  // Daftar bill-nya sudah memuat pesanan ini sendiri.
  await expect(page.getByRole("button", { name: new RegExp(`${MEJA}.*1 item`) })).toBeVisible();

  // Tamunya memesan satu lagi sebelum tombolnya ditekan. Masih pesanan yang itu.
  await tambahMenuLain(page);
  await expect(catatan(page)).toHaveCount(2);
  await expect(pemberitahuan(page)).toBeVisible();
  await openBill(page).click();
  await expect(catatan(page)).toHaveCount(0);
  expect(await isiDi(request, MEJA)).toEqual([{
    id: tercatat.isi!.id, tamu: "Tamu Bill",
    isi: ["1 Premium Basooopa A (PBA), tanpa sambal", "1 Premium Basooopa B (PBB)"],
  }]);
});

/** Open Bill bawa pulang yang jawabannya hilang, dan daftar bill-nya tak kunjung terbaca lagi. */
async function bungkusTerputus(page: Page, lengkapi: (page: Page) => Promise<void> = async () => {}) {
  const k = await koneksi(page);
  const tercatat = await hilangkanJawaban<{ id: string; nomor_antrean: number }>(
    page, "**/api/open-bill", (putuskan) => {
      k.putus = true;
      return putuskan();
    },
  );
  let tahan = false;
  await page.route("**/api/open-bill", async (r) => {
    if (!tahan || r.request().method() !== "GET") await r.fallback();
  });
  await pesan(page, TAKE_AWAY, "Tamu Bungkus");
  await lengkapi(page);
  tahan = true;
  await openBill(page).click();
  await expect.poll(() => tercatat.isi).not.toBeNull();
  k.putus = false;
  // Lapisannya menutup sendiri begitu servernya menjawab lagi. Yang tersisa satu
  // pesan saja: "tidak terhubung" di sebelah "belum pasti" cuma membingungkan.
  await expect(page.getByText("Server sedang diperbarui")).toHaveCount(0, { timeout: 8000 });
  await diberiTahu(page, "Open Bill ini belum pasti tersimpan");
  await expect(page.getByText("Tidak dapat terhubung ke server")).toHaveCount(0);
  return { ...tercatat.isi!, lepasDaftar: () => { tahan = false; } };
}

test("Open Bill bawa pulang ditekan lagi sebelum daftar bill-nya terbaca: tetap satu bill", async ({ page, request }) => {
  const tercatat = await bungkusTerputus(page);
  await openBill(page).click();
  await expect(page.getByText(`TA-${tercatat.nomor_antrean} · Tamu Bungkus`).first()).toBeVisible();
  await expect(catatan(page)).toHaveCount(0);
  expect((await billDi(request, TAKE_AWAY)).map((b) => b.id)).toEqual([tercatat.id]);
});

/*
 * Bawa pulang boleh punya banyak bill, jadi tak ada lagi yang menahan kiriman
 * kedua: pesanan yang berubah sesudah jawabannya hilang harus menemukan bill-nya
 * sendiri. Yang salah di sini melahirkan TA-7 dan TA-8 untuk satu tamu.
 */
test("Open Bill bawa pulang yang jawabannya hilang lalu pesanannya berubah: tetap satu bill, isinya yang terakhir", async ({ page, request }) => {
  const tercatat = await bungkusTerputus(page);
  await page.getByRole("button", { name: "Tambah jumlah" }).click();
  await catatan(page).fill("pedas");
  await tambahMenuLain(page);
  await openBill(page).click();
  await expect(page.getByText(`TA-${tercatat.nomor_antrean} · Tamu Bungkus`).first()).toBeVisible();
  await expect(catatan(page)).toHaveCount(0);
  expect(await isiDi(request, TAKE_AWAY)).toEqual([{
    id: tercatat.id, tamu: "Tamu Bungkus",
    isi: ["1 Premium Basooopa B (PBB)", "2 Premium Basooopa A (PBA), pedas"],
  }]);
});

test("dapur sempat membatalkan satu menunya, lalu tamunya menambah porsi dan langsung bayar: yang tambahan tetap dimasak dan ditagih", async ({ page, request }) => {
  const { id } = await bungkusTerputus(page, tambahMenuLain);
  const { items } = await baca<{ items: { id: string; menu_nama: string }[] }>(request, `/open-bill/${id}`);
  const batal = await request.post(
    `${BASE}/api/pesanan/open_bill/${id}/item/${items.find((i) => MENU.test(i.menu_nama))!.id}/status`,
    { headers: { Authorization: `Bearer ${token}` }, data: { status: "batal", ...IZIN_BATAL } },
  );
  expect(batal.ok(), "PREMIS: dapurnya membatalkan satu sajian").toBe(true);

  await page.getByRole("button", { name: "Tambah jumlah" }).first().click();
  await konsumen(page).fill("Tamu Lain"); // supaya bill-nya diperlihatkan, bukan langsung tersimpan
  await openBill(page).click();
  await expect(ternyataTersimpan(page)).toBeVisible();
  await expect(catatan(page)).toHaveCount(3);
  await bayar(page);
  await expect(page.locator("#struk-print")).toHaveCount(1);
  const papan = await baca<{ customer: string | null; items: { nama: string; qty: number; status: string }[] }[]>(request, "/pesanan");
  expect(papan.find((k) => k.customer === "Tamu Lain")!.items.map((i) => `${i.qty} ${i.nama} ${i.status}`).sort()).toEqual([
    "1 Premium Basooopa A (PBA) dikerjakan", "1 Premium Basooopa B (PBB) dikerjakan",
  ]);
});

test("jawaban tambahannya ikut hilang: ditekan lagi, tambahannya tidak masuk dua kali", async ({ page, request }) => {
  const tercatat = await bungkusTerputus(page);
  let kiriman = 0;
  await page.route(`**/api/open-bill/${tercatat.id}`, async (r) => {
    if (r.request().method() !== "PUT" || kiriman++ > 0) return r.fallback();
    expect((await r.fetch()).ok(), "PREMIS: tambahannya memang tersimpan").toBe(true);
    await r.abort("connectionreset");
  });
  await tambahMenuLain(page);
  await openBill(page).click();
  await expect(pemberitahuan(page)).toContainText("Perubahan bill ini belum pasti tersimpan");
  await perbaruiBill(page).click();
  await expect(catatan(page)).toHaveCount(0);
  expect(kiriman).toBe(2);
  expect(await isiDi(request, TAKE_AWAY)).toMatchObject([{
    id: tercatat.id, isi: ["1 Premium Basooopa A (PBA), tanpa sambal", "1 Premium Basooopa B (PBB)"],
  }]);
});

test("Open Bill yang terputus sebelum sampai ke server lalu pesanannya ditambah: tersimpan sekali, lengkap", async ({ page, request }) => {
  const k = await koneksi(page);
  await pesan(page, TAKE_AWAY, "Tamu Bungkus");
  k.putus = true;
  await openBill(page).click();
  await expect.poll(() => k.gagal).toContain("/api/open-bill");
  k.putus = false;
  await expect(page.getByText("Server sedang diperbarui")).toHaveCount(0, { timeout: 8000 });
  await expect(pemberitahuan(page)).toBeVisible();
  expect(await billDi(request, TAKE_AWAY), "PREMIS: servernya memang tak menerima apa-apa").toEqual([]);

  await tambahMenuLain(page);
  await openBill(page).click();
  await expect(catatan(page)).toHaveCount(0);
  expect(await isiDi(request, TAKE_AWAY)).toMatchObject([{
    tamu: "Tamu Bungkus", isi: ["1 Premium Basooopa A (PBA), tanpa sambal", "1 Premium Basooopa B (PBB)"],
  }]);
});

test("mejanya diganti sesudah jawabannya hilang: bill-nya ikut pindah, tak ada yang tertinggal di meja pertama", async ({ page, request }) => {
  const k = await koneksi(page);
  const tercatat = await hilangkanJawaban<{ id: string }>(page, "**/api/open-bill", (putuskan) => {
    k.putus = true;
    return putuskan();
  });
  await pesan(page, MEJA, "Tamu Pindah");
  await openBill(page).click();
  await expect.poll(() => tercatat.isi).not.toBeNull();
  k.putus = false;
  await expect(page.getByText("Server sedang diperbarui")).toHaveCount(0, { timeout: 8000 });

  await page.getByRole("button", { name: new RegExp(`^Meja\\s*${MEJA}`) }).click();
  await page.getByRole("button", { name: /Bawa pesanan ini ke meja baru/ }).click();
  await pilihMeja(page, MEJA_LAIN);
  await openBill(page).click();
  await expect(catatan(page)).toHaveCount(0);
  expect((await billDi(request, MEJA_LAIN)).map((b) => b.id)).toEqual([tercatat.isi!.id]);
  expect(await billDi(request, MEJA)).toEqual([]);
});

/*
 * Tambahan langsung masuk. Yang akan MENGHILANGKAN atau MENIMPA sesuatu di bill
 * yang tadi tersimpan tidak: kasir melihat bill-nya dulu.
 */
for (const [kasus, lengkapi, ubah, akhir] of [
  [
    "satu menunya sudah dibuang dari layar", tambahMenuLain,
    (page: Page) => page.getByRole("button", { name: "Kurangi jumlah" }).last().click(),
    { tamu: "Tamu Bungkus", isi: ["1 Premium Basooopa A (PBA), tanpa sambal", "1 Premium Basooopa B (PBB)"] },
  ],
  [
    "nama tamunya sudah diganti", undefined,
    (page: Page) => konsumen(page).fill("Tamu Lain"),
    { tamu: "Tamu Lain", isi: ["1 Premium Basooopa A (PBA), tanpa sambal"] },
  ],
] as const) {
  test(`Open Bill yang jawabannya hilang, dan ${kasus}: bill-nya diperlihatkan dulu`, async ({ page, request }) => {
    const tercatat = await bungkusTerputus(page, lengkapi);
    const [semula] = await isiDi(request, TAKE_AWAY);
    await ubah(page);
    tercatat.lepasDaftar();
    // Laptop kecil: di sana daftar pesanannya berada di bawah batas gulungan.
    await page.setViewportSize({ width: 1366, height: 650 });
    await openBill(page).click();
    const sebutan = `TA-${tercatat.nomor_antrean} · Tamu Bungkus`;
    await expect(ternyataTersimpan(page)).toContainText(sebutan);
    // Isinya yang harus ia periksa; peringatan stok mendorongnya keluar layar.
    await expect(peringatanStok(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: sebutan })).toBeVisible();
    // Semua isinya kembali terlihat, dan yang di server belum disentuh.
    await expect(catatan(page)).toHaveCount(semula.isi.length);
    await expect(catatan(page).first()).toBeInViewport({ ratio: 1 });
    expect(await isiDi(request, TAKE_AWAY)).toEqual([semula]);

    await perbaruiBill(page).click();
    await expect(catatan(page)).toHaveCount(0);
    expect(await isiDi(request, TAKE_AWAY)).toEqual([{ id: tercatat.id, ...akhir }]);
  });
}

test("ternyata memang tamu lain: petunjuknya diikuti, dan keduanya punya bill sendiri", async ({ page, request }) => {
  await bungkusTerputus(page);
  await konsumen(page).fill("Tamu Lain");
  await openBill(page).click();
  await expect(ternyataTersimpan(page)).toBeVisible();

  await page.getByRole("button", { name: new RegExp(`^Meja\\s*${TAKE_AWAY}`) }).click();
  await page.getByRole("button", { name: /Tinggalkan perubahan/ }).click();
  await expect(ternyataTersimpan(page)).toHaveCount(0);
  await pesan(page, TAKE_AWAY, "Tamu Lain");
  await openBill(page).click();
  await expect(catatan(page)).toHaveCount(0);
  expect((await isiDi(request, TAKE_AWAY)).map((b) => b.tamu).sort()).toEqual(["Tamu Bungkus", "Tamu Lain"]);
});

test("porsinya dikurangi sesudah jawabannya hilang: minta izin seperti bill lain, bukan bill kedua", async ({ page, request }) => {
  const tercatat = await bungkusTerputus(page, (p) => p.getByRole("button", { name: "Tambah jumlah" }).click());
  await page.getByRole("button", { name: "Kurangi jumlah" }).click();
  await openBill(page).click();
  await expect(page.getByRole("heading", { name: "Kurangi porsi yang sudah masuk dapur?" })).toBeVisible();
  expect(await isiDi(request, TAKE_AWAY)).toMatchObject([{ isi: ["2 Premium Basooopa A (PBA), tanpa sambal"] }]);

  await page.getByTestId(`batal-sajian-kategori-${IZIN_BATAL.kategori}`).click();
  await page.getByLabel("PIN owner/admin kurangi porsi").fill(IZIN_BATAL.pin_owner);
  await page.getByTestId("kirim-batal-sajian").click();
  await expect(catatan(page)).toHaveCount(0);
  expect(await isiDi(request, TAKE_AWAY)).toMatchObject([
    { id: tercatat.id, isi: ["1 Premium Basooopa A (PBA), tanpa sambal"] },
  ]);
});

test("pesanan berikutnya yang isinya kebetulan sama tetap menjadi bill-nya sendiri", async ({ page, request }) => {
  const tercatat = await bungkusTerputus(page);
  await page.getByRole("button", { name: "Kurangi jumlah" }).click();
  await expect(catatan(page)).toHaveCount(0);
  await page.getByRole("button", { name: MENU }).click();
  await catatan(page).fill("tanpa sambal");
  await openBill(page).click();
  await expect(catatan(page)).toHaveCount(0);
  const bill = await billDi(request, TAKE_AWAY);
  expect(bill).toHaveLength(2);
  expect(bill.map((b) => b.id)).toContain(tercatat.id);
});

for (const sebab of ["dibatalkan", "dibayar"] as const) {
  test(`Open Bill yang tadi tersimpan sudah ${sebab} orang lain: ${
    sebab === "dibayar" ? "tak pernah ditagih lagi" : "kasir diberi tahu, lalu boleh membuat yang baru"
  }`, async ({ page, request }) => {
    const headers = { Authorization: `Bearer ${token}` };
    const k = await koneksi(page);
    const tercatat = await hilangkanJawaban<{ id: string }>(page, "**/api/open-bill", (putuskan) => {
      k.putus = true;
      return putuskan();
    });
    await pesan(page, MEJA, "Tamu Telat");
    await openBill(page).click();
    await expect.poll(() => tercatat.isi).not.toBeNull();

    // Selagi layar ini terputus, bill-nya ditutup dari perangkat lain.
    const id = tercatat.isi!.id;
    if (sebab === "dibatalkan") {
      const r = await request.delete(`${BASE}/api/open-bill/${id}`, { headers, data: IZIN_BATAL });
      expect(r.ok(), "PREMIS: bill-nya batal").toBe(true);
    } else {
      const b = await baca<{ meja_id: string; items: { id: string; menu_id: string; qty: number }[] }>(
        request, `/open-bill/${id}`,
      );
      const r = await request.post(`${BASE}/api/penjualan`, { headers, data: {
        meja_id: b.meja_id, open_bill_id: id, is_dine_in: true, metode_bayar: "tunai",
        items: b.items.map((x) => ({ menu_id: x.menu_id, qty: x.qty, open_bill_item_id: x.id })),
      } });
      expect(r.status(), "PREMIS: bill-nya lunas").toBe(201);
    }
    k.putus = false;
    await expect(page.getByText("Server sedang diperbarui")).toHaveCount(0, { timeout: 8000 });

    const tekan = async () => {
      const jawab = page.waitForResponse(
        (r) => r.url().endsWith("/api/open-bill") && r.request().method() === "POST",
      );
      await openBill(page).click();
      return (await jawab).status();
    };
    expect(await tekan()).toBe(409);
    await expect(page.getByText(`bill-nya sudah ${sebab}`)).toBeVisible();
    await expect(catatan(page), "pesanannya tetap di keranjang").toHaveCount(1);

    const lunas = sebab === "dibayar";
    expect(await tekan()).toBe(lunas ? 409 : 201);
    await expect(catatan(page)).toHaveCount(lunas ? 1 : 0);
    const kini = (await billDi(request, MEJA)).map((b) => b.id);
    expect(kini).toHaveLength(lunas ? 0 : 1);
    expect(kini).not.toContain(id);
  });
}

test("pembaruan aplikasi di tengah pesanan: “Perbarui sekarang” tidak membuang pesanannya", async ({ page }) => {
  await pesan(page, MEJA, "Tamu Pembaruan");
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("kakarut:update-available")));
  await tekanMuatUlang(page, "Perbarui sekarang");
  await pesananKembali(page, MEJA, "Tamu Pembaruan");
  // Tak ada kiriman yang menggantung, jadi tak ada yang perlu diperingatkan.
  await expect(pemberitahuan(page)).toHaveCount(0);
});
