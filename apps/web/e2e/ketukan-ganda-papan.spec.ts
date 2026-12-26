/**
 * KETUKAN GANDA DI PAPAN DAPUR (UAT 2026-12-24, lanjutan temuan 6).
 *
 * Sajian yang baru ditandai dulu pindah ke bawah kartunya, dan sajian berikutnya
 * naik ke bawah jari yang sama. Terukur 25 Des 2026: 12 dari 12 ketukan ganda
 * pada Selesai ikut menutup sajian itu — ditagih, tak pernah dimasak.
 *
 * Urutannya kini tetap (§377 di verify-api). Yang tersisa: begitu ditekan,
 * tombol di titik itu sudah lain. Yang dibaca di akhir tiap tes statusnya di
 * SERVER, bukan layar.
 */
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { absenMasuk, BASE, IZIN_BATAL, KASIR_EMAIL, KASIR_PASS, masukLewatSesi, pastikanShiftTerbuka } from "./util";

const TAMU = "Tamu Ketukan Ganda";
const SAJIAN = ["Alpukat Sultan", "Dragon Banana Bliss", "Jeruk Seger Basooopa"];

let token = "";
let bill = "";
const kepala = () => ({ Authorization: `Bearer ${token}` });
const baca = async <T>(request: APIRequestContext, jalur: string) =>
  (await (await request.get(`${BASE}/api${jalur}`, { headers: kepala() })).json()) as T;

/** Status ketiga sajiannya menurut server, dalam urutan pesanannya. */
async function status(request: APIRequestContext) {
  const { items } = await baca<{ items: { menu_nama: string; pesanan_status: string }[] }>(request, `/open-bill/${bill}`);
  expect(items.map((i) => i.menu_nama), "urutan sajiannya tetap").toEqual(SAJIAN);
  return items.map((i) => i.pesanan_status);
}

test.beforeEach(async ({ page, request }) => {
  token = await absenMasuk(request, KASIR_EMAIL, KASIR_PASS);
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  const meja = (await baca<{ id: string; tipe: string }[]>(request, "/meja")).find((m) => m.tipe === "takeaway")!;
  const menu = await baca<{ id: string; nama: string }[]>(request, "/menu");
  const r = await request.post(`${BASE}/api/open-bill`, {
    headers: kepala(),
    data: { meja_id: meja.id, customer_nama: TAMU, items: SAJIAN.map((n) => ({ menu_id: menu.find((m) => m.nama === n)!.id, qty: 1 })) },
  });
  expect(r.status(), `PREMIS: bill-nya tersimpan: ${await r.text()}`).toBe(201);
  bill = ((await r.json()) as { id: string }).id;
});
test.afterEach(async ({ request }) => {
  await request.delete(`${BASE}/api/open-bill/${bill}`, { headers: kepala(), data: IZIN_BATAL });
});

/** Tim dapur memakai papan yang sama, tanpa tombol Batalkan. */
const sebagaiDapur = (page: Page) =>
  page.route("**/api/auth/me", async (r) => {
    const asli = await r.fetch();
    const isi = (await asli.json()) as { user: object };
    await r.fulfill({ response: asli, json: { ...isi, user: { ...isi.user, role: "kitchen" } } });
  });
const kotak = (page: Page) => page.getByTestId("kotak-pesanan").filter({ hasText: TAMU });
const sajian = (page: Page, menu: string) =>
  page.locator("li").filter({ has: page.getByRole("button", { name: /Di tempat|Bawa pulang/ }), hasText: menu });
const selesai = (page: Page, menu: string) => sajian(page, menu).getByTestId("sajian-selesai");
async function bukaPapan(page: Page) {
  await page.goto("/pesanan");
  await page.getByTestId("tampilan-grid").click();
  await expect(kotak(page)).toBeVisible();
}
/** Dibuka dari papan ketik, supaya ketukan pertamanya milik tesnya sendiri. */
async function bukaKartu(page: Page) {
  await bukaPapan(page);
  await kotak(page).press("Enter");
  await expect(selesai(page, SAJIAN[0])).toBeVisible();
}
async function tengah(tombol: Locator): Promise<[number, number]> {
  const k = (await tombol.boundingBox())!;
  return [k.x + k.width / 2, k.y + k.height / 2];
}

/** Kotak pesanannya diletakkan tepat di bawah tempat tombol itu nanti muncul. */
const taruhKotak = (page: Page, x: number, y: number) =>
  kotak(page).evaluate((e, [x, y]) => { e.style.cssText = `position:fixed;width:240px;left:${x - 120}px;top:${y - 60}px`; }, [x, y]);

for (const peran of ["dapur", "kasir"]) {
  // 150 md: sebelum papannya dimuat ulang. 700 md: sesudahnya.
  for (const jeda of [150, 700]) {
    test(`${peran}, jeda ${jeda} md: ketukan ganda pada Selesai menyelesaikan sajian itu saja`, async ({ page, request }) => {
      if (peran === "dapur") await sebagaiDapur(page);
      await bukaKartu(page);
      await expect(page.getByTestId("tombol-batal-sajian")).toHaveCount(peran === "kasir" ? 3 : 0);
      for (const [i, menu] of SAJIAN.slice(0, 2).entries()) {
        const titik = await tengah(selesai(page, menu));
        await page.mouse.click(...titik);
        await page.waitForTimeout(jeda);
        await page.mouse.click(...titik);
        await page.waitForTimeout(600);
        expect(await status(request)).toEqual(SAJIAN.map((_, n) => (n <= i ? "selesai" : "dikerjakan")));
      }
      await expect(page.getByRole("heading", { name: /^Batalkan/ })).toHaveCount(0);
    });
  }
}

test("ketukan ganda yang membuka kartunya tidak menekan tombol di dalamnya", async ({ page, request }) => {
  await bukaKartu(page);
  const pindahkan = page.getByRole("button", { name: "Pindahkan ke Selesai" });
  for (const tombol of [pindahkan, selesai(page, SAJIAN[1])]) {
    const [x, y] = await tengah(tombol);
    await page.getByRole("button", { name: "Tutup", exact: true }).press("Enter");
    await taruhKotak(page, x, y);
    await page.mouse.click(x, y);
    await expect(tombol).toBeVisible();
    expect((await tengah(tombol)).map(Math.round), "PREMIS: tombolnya di bawah jari").toEqual([x, y].map(Math.round));
    await page.mouse.click(x, y);
    await page.waitForTimeout(500);
    expect(await status(request)).toEqual(["dikerjakan", "dikerjakan", "dikerjakan"]);
  }
});

test("ketukan ganda pada Di tempat: berganti sekali, tidak kembali lagi", async ({ page, request }) => {
  await bukaKartu(page);
  const titik = await tengah(sajian(page, SAJIAN[0]).getByRole("button", { name: /Di tempat|Bawa pulang/ }));
  const bungkus = async () =>
    (await baca<{ id: string; items: { sajian_takeaway: boolean }[] }[]>(request, "/pesanan"))
      .find((k) => k.id === bill)!.items[0].sajian_takeaway;
  const semula = await bungkus();
  await page.mouse.click(...titik);
  await page.waitForTimeout(150);
  await page.mouse.click(...titik);
  await page.waitForTimeout(600);
  expect(await bungkus()).toBe(!semula);
});

test("di luar kartunya tak ada yang ditahan: Tutup, lalu kotak di titik yang sama", async ({ page }) => {
  await bukaKartu(page);
  const [x, y] = await tengah(page.getByRole("button", { name: "Tutup", exact: true }));
  await taruhKotak(page, x, y);
  await page.mouse.click(x, y);
  await expect(selesai(page, SAJIAN[0])).toHaveCount(0);
  await page.mouse.click(x, y);
  await expect(selesai(page, SAJIAN[0])).toBeVisible();
});

test("dua sajian ditekan cepat berturut-turut: keduanya selesai", async ({ page, request }) => {
  await bukaKartu(page);
  const titik = await Promise.all(SAJIAN.slice(1).map((m) => tengah(selesai(page, m))));
  for (const t of titik) await page.mouse.click(...t);
  await expect.poll(() => status(request)).toEqual(["dikerjakan", "selesai", "selesai"]);
});

test("salah tekan: sedetik kemudian tombol di tempat yang sama diterima lagi", async ({ page, request }) => {
  await sebagaiDapur(page);
  const kini = Date.now();
  await page.clock.setFixedTime(kini);
  await bukaKartu(page);
  const titik = await tengah(selesai(page, SAJIAN[0]));
  await page.mouse.click(...titik);
  await expect(sajian(page, SAJIAN[0]).getByRole("button", { name: /Kembalikan/ })).toBeVisible();
  await page.clock.setFixedTime(kini + 900);
  await page.mouse.click(...titik);
  await page.waitForTimeout(400);
  expect(await status(request)).toEqual(["selesai", "dikerjakan", "dikerjakan"]);
  await page.clock.setFixedTime(kini + 1_100);
  await page.mouse.click(...titik);
  await expect.poll(() => status(request)).toEqual(["dikerjakan", "dikerjakan", "dikerjakan"]);
});

// Tekanan dari papan ketik tak punya titik: semuanya tercatat di sudut layar.
test("dari papan ketik: sajian berikutnya bisa langsung diselesaikan", async ({ page, request }) => {
  await bukaKartu(page);
  await selesai(page, SAJIAN[0]).press("Enter");
  await selesai(page, SAJIAN[1]).press("Enter");
  await expect.poll(() => status(request)).toEqual(["selesai", "selesai", "dikerjakan"]);
});
