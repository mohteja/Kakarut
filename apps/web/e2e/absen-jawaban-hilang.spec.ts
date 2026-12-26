/**
 * SATU NIAT ABSEN, SATU CAP (UAT 2026-12-24, temuan 6).
 *
 * Cap absen bergantian: sesudah `masuk`, cap berikutnya selalu `keluar`. Jadi
 * setiap kiriman yang tak diniatkan memulangkan orangnya, dan "Buka Kasir"
 * sesudahnya ditolak. Empat jalannya di web, semuanya terukur 25 Des 2026:
 * jawaban yang hilang lalu ditekan lagi, dua ketukan di tombol foto, gerbang
 * kasir yang masih menuduh "belum absen" sesudah absen, dan orang yang berganti
 * selagi GPS ditunggu.
 *
 * `hadir` dari server cukup sebagai cacah: satu cap = hadir, dua cap = pulang.
 * Aturan penandanya sendiri diuji di `apps/server/test/absen-tekanan-ulang.test.ts`.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { BASE, KASIR_EMAIL, KASIR_PASS, absenMasuk, masukLewatSesi, sesiApi } from "./util";

const kepala = async (request: APIRequestContext) => ({
  Authorization: `Bearer ${(await sesiApi(request, KASIR_EMAIL, KASIR_PASS)).token}`,
});
const hadir = async (request: APIRequestContext) => {
  const r = await request.get(`${BASE}/api/absensi/status`, { headers: await kepala(request) });
  return ((await r.json()) as { hadir: boolean }).hadir;
};

/** Kamera dan penyimpanan foto dipalsukan; absennya sendiri sampai ke server sungguhan. */
async function buka(page: Page, request: APIRequestContext, jalur: string) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const kanvas = Object.assign(document.createElement("canvas"), { width: 320, height: 240 });
        const g = kanvas.getContext("2d")!;
        let n = 0;
        setInterval(() => {
          g.fillStyle = n++ % 2 ? "#777" : "#888";
          g.fillRect(0, 0, 320, 240);
        }, 40);
        return kanvas.captureStream(25);
      },
    });
  });
  let foto = 0;
  await page.route("**/api/upload*", (r) =>
    r.fulfill({ json: { url: `https://example.com/e2e-absen-${++foto}.jpg` } }),
  );
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto(jalur);
}

/** Server mencatat absennya, jawabannya tak pernah sampai. Berlaku untuk SATU kiriman. */
async function hilangkanJawaban(page: Page, rute: RegExp, sesudahnya = () => {}) {
  let sudah = false;
  await page.route(rute, async (r) => {
    if (sudah || r.request().method() !== "POST") return r.fallback();
    sudah = true;
    expect((await r.fetch()).ok(), "PREMIS: servernya memang mencatat").toBe(true);
    sesudahnya();
    await r.abort("connectionreset");
  });
}

const tombolFoto = (page: Page) => page.getByRole("button", { name: /Ambil Foto/ });
async function kameraSiap(page: Page) {
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return (v?.srcObject as MediaStream | null)?.active && v!.videoWidth > 0 && v!.currentTime > 0;
  });
}
async function absenSendiri(page: Page) {
  await page.getByRole("button", { name: /Absen Sekarang/ }).click();
  await kameraSiap(page);
  await tombolFoto(page).click();
}
async function absenLewatKode(page: Page, kode: string) {
  await page.getByPlaceholder(/Kode karyawan/).fill(kode);
  await page.getByRole("button", { name: /Foto & Absen/ }).click();
  await kameraSiap(page);
  await tombolFoto(page).click();
}

test.beforeEach(async ({ request }) => {
  // Mulai dari "belum hadir": cap berikutnya `masuk`.
  if (await hadir(request)) {
    await request.post(`${BASE}/api/absensi/saya`, {
      headers: await kepala(request),
      data: { foto_url: "https://example.com/e2e-pulang.jpg" },
    });
  }
  expect(await hadir(request)).toBe(false);
});
// Akun ini dipakai spec lain, yang menuntutnya hadir.
test.afterEach(async ({ request }) => void (await absenMasuk(request, KASIR_EMAIL, KASIR_PASS)));

test("jawaban hilang, halaman dimuat ulang, lalu ditekan lagi: tetap satu absen masuk", async ({ page, request }) => {
  await buka(page, request, "/absen");
  // Internetnya mati persis sesudah server mencatat: sejak itu tak ada yang
  // menjawab, termasuk daftar yang dibaca ulang. Kartunya tetap harus keluar.
  let mati = false;
  await page.route("**/api/**", (r) => (mati ? undefined : r.fallback()));
  await hilangkanJawaban(page, /\/api\/absensi\/saya/, () => (mati = true));
  await absenSendiri(page);
  await expect(page.getByText("Absen Anda belum pasti tercatat")).toBeVisible();
  expect(await hadir(request)).toBe(true);

  // Satu-satunya tombol di layar "Server sedang diperbarui".
  const dimuatUlang = page.waitForEvent("load");
  await page.getByRole("button", { name: "Muat ulang sekarang" }).click();
  await dimuatUlang;
  mati = false;
  await absenSendiri(page);
  await expect(page.getByText(/Selamat datang/)).toBeVisible();
  await expect(page.getByText("tidak dicatat dua kali")).toBeVisible();
  expect(await hadir(request)).toBe(true);

  // Yang berikutnya niat baru, jadi memang pulang.
  await absenSendiri(page);
  await expect(page.getByText(/Sampai jumpa/)).toBeVisible();
  await expect(page.getByText("tidak dicatat dua kali")).toHaveCount(0);
  expect(await hadir(request)).toBe(false);
});

test("pos pindai: kode yang jawabannya hilang boleh diulang", async ({ page, request }) => {
  const profil = await request.get(`${BASE}/api/profil`, { headers: await kepala(request) });
  const kode = ((await profil.json()) as { employee_code: string }).employee_code;
  await buka(page, request, "/absen");
  await hilangkanJawaban(page, /\/api\/absensi(\?|$)/);
  await absenLewatKode(page, kode);
  await expect(page.getByText(`Absen kode ${kode} belum pasti tercatat`)).toBeVisible();
  expect(await hadir(request)).toBe(true);
  await absenLewatKode(page, kode);
  await expect(page.getByText(/Selamat datang/)).toBeVisible();
  expect(await hadir(request)).toBe(true);
});

test("dua ketukan di tombol foto: satu kiriman", async ({ page, request }) => {
  await buka(page, request, "/absen");
  let kiriman = 0;
  page.on("request", (r) => void (r.method() === "POST" && r.url().includes("/api/absensi/") && kiriman++));
  await page.getByRole("button", { name: /Absen Sekarang/ }).click();
  await kameraSiap(page);
  await tombolFoto(page).evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  await expect(page.getByText(/Selamat datang|Sampai jumpa/)).toBeVisible();
  await page.waitForTimeout(500);
  expect(kiriman).toBe(1);
  expect(await hadir(request)).toBe(true);
});

test("gerbang kasir: sesudah absen, tidak menuduh 'belum absen' walau jawabannya lambat", async ({ page, request }) => {
  await page.route("**/api/shift/aktif*", (r) => r.fulfill({ json: null }));
  await buka(page, request, "/kasir");
  const belum = page.getByText("Anda belum absen masuk");
  await expect(belum).toBeVisible();
  await page.getByRole("link", { name: /Absen Sekarang/ }).click();
  await absenSendiri(page);
  await expect(page.getByText(/Selamat datang/)).toBeVisible();

  let lepas = () => {};
  const ditahan = new Promise<void>((r) => (lepas = r));
  await page.route("**/api/absensi/status*", async (r) => { await ditahan; await r.fallback(); });
  await page.locator('a[href="/kasir"]').first().click();
  await expect(page.getByRole("heading", { name: "Kasir Belum Dibuka" })).toBeVisible();
  await expect(page.getByText("Memeriksa status absen")).toBeVisible();
  await expect(belum).toHaveCount(0);
  lepas();
  await expect(page.getByText("Sudah absen masuk hari ini")).toBeVisible();
});

test("orangnya berganti selagi GPS ditunggu: absennya tidak dikirim atas nama orang baru", async ({ page, request }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_, gagal) => {
      (window as unknown as { lepasGps: () => void }).lepasGps = () => gagal?.({ code: 3 } as GeolocationPositionError);
    };
  });
  await buka(page, request, "/absen");
  let kiriman = 0;
  page.on("request", (r) => void (r.method() === "POST" && r.url().includes("/api/absensi/") && kiriman++));
  await absenSendiri(page);
  await page.waitForFunction(() => "lepasGps" in window);
  await page.evaluate(() => {
    const sesi = JSON.parse(localStorage.getItem("kakarut.auth")!);
    sesi.user.sub = "11111111-2222-4333-8444-555555555555";
    localStorage.setItem("kakarut.auth", JSON.stringify(sesi));
    (window as unknown as { lepasGps: () => void }).lepasGps();
  });
  await expect(page.getByText(/sudah berganti/)).toBeVisible();
  expect(kiriman).toBe(0);
  expect(await hadir(request)).toBe(false);
});
