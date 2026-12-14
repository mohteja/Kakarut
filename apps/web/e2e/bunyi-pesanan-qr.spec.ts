import { expect, test, type Page } from "@playwright/test";
import { KASIR_EMAIL, KASIR_PASS, masukLewatSesi } from "./util";

/**
 * Bunyi pesanan QR di kasir web (permintaan pemilik 2026-12-14, cermin
 * `bunyi_qr.dart` di mobile). Antrean `/pesan-meja-staf` dipalsukan supaya
 * jumlah & isi pesanannya terkendali, `AudioContext` dipalsukan supaya setiap
 * nada yang DIMAINKAN tercatat (`window.__nada` = frekuensi tiap osilator),
 * dan jam dipalsukan supaya jeda cek 10 dtk / ulang 30 dtk bisa dilompati.
 */

type Antrean = { id: string; meja: string; items: unknown[]; waktu: string }[];

async function siapkan(page: Page, keadaanAwal: "running" | "suspended") {
  await page.addInitScript((awal) => {
    const w = window as unknown as { __nada: number[]; AudioContext: unknown };
    w.__nada = [];
    class AudioPalsu {
      state = awal;
      currentTime = 0;
      destination = {};
      resume() {
        this.state = "running";
        return Promise.resolve();
      }
      createOscillator() {
        return {
          type: "sine",
          frequency: { value: 0 },
          connect: (x: unknown) => x,
          start() {
            w.__nada.push(this.frequency.value);
          },
          stop() {},
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect: (x: unknown) => x,
        };
      }
    }
    w.AudioContext = AudioPalsu;
  }, keadaanAwal);
  await page.clock.install();
  const antrean: Antrean = [];
  let diminta = 0;
  await page.route(/\/api\/pesan-meja-staf(\?|$)/, (r) => {
    diminta++;
    return r.fulfill({ json: antrean });
  });
  return { antrean, jumlahPermintaan: () => diminta };
}

const nada = (page: Page) => page.evaluate(() => (window as unknown as { __nada: number[] }).__nada);
const CHIME = [1318.5, 1760];
const pesanan = (id: string, meja: string) => ({
  id,
  meja,
  items: [],
  waktu: new Date().toISOString(),
});

test("pesanan QR baru membuka pop-up di Kasir, berbunyi, diulang selama menunggu, dan diam saat antrean kosong", async ({
  page,
  request,
}) => {
  const { antrean, jumlahPermintaan } = await siapkan(page, "running");
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/kasir");
  await expect.poll(jumlahPermintaan).toBeGreaterThan(0);
  const spanduk = page.getByTestId("spanduk-pesanan-qr");
  const jendela = page.getByRole("dialog", { name: "Pesanan QR meja" });
  const tutupJendela = async () => {
    await jendela.getByRole("button", { name: "Tutup" }).click();
    await expect(page).toHaveURL(/\/kasir$/);
  };
  await expect(spanduk).toHaveCount(0);
  await expect(jendela).toHaveCount(0);
  expect(await nada(page)).toEqual([]);

  // Tamu memesan → cek berikutnya (≤10 dtk) berbunyi + POP-UP antrean terbuka
  // sendiri, di atas jendela "Pilih Meja" yang terbuka sendiri di layar Kasir.
  antrean.push(pesanan("qr-1", "Meja 7"));
  await page.clock.runFor(10_000);
  await expect(jendela.getByText("Meja 7")).toBeVisible();
  await expect(page).toHaveURL(/\/kasir\?qr=1$/);
  await expect(spanduk).toHaveCount(0);
  await expect.poll(() => nada(page)).toEqual(CHIME);
  await expect(page.getByTestId("aktifkan-suara-qr")).toHaveCount(0);

  // Ditutup → kartu + bilah tetap mengingatkan; pesanan YANG SAMA tak
  // membuka pop-up lagi, tapi bunyinya diulang tiap 30 dtk.
  await tutupJendela();
  await expect(spanduk).toContainText("Pesanan QR baru · Meja 7");
  await expect(page.getByTestId("bilah-antrean-qr")).toContainText("1 pesanan QR menunggu konfirmasi");
  await page.clock.runFor(30_000);
  await expect.poll(() => nada(page)).toEqual([...CHIME, ...CHIME]);
  await expect(jendela).toHaveCount(0);

  // Pesanan kedua → pop-up terbuka lagi berisi keduanya, langsung berbunyi.
  antrean.push(pesanan("qr-2", "Meja 9"));
  await page.clock.runFor(10_000);
  await expect(jendela.getByText("Meja 9")).toBeVisible();
  await expect(jendela.getByText("Meja 7")).toBeVisible();
  await expect.poll(async () => (await nada(page)).length).toBe(6);
  await tutupJendela();
  await expect(spanduk).toContainText("2 pesanan QR menunggu konfirmasi");
  // Kartunya melayang DI ATAS jendela "Pilih Meja".
  await expect(page.getByRole("heading", { name: "Pilih Meja" })).toBeVisible();

  // Kartu ditutup → hilang (bunyi ulang tetap jalan).
  await spanduk.getByRole("button", { name: "Tutup pemberitahuan pesanan QR" }).click();
  await expect(spanduk).toHaveCount(0);
  await page.clock.runFor(30_000);
  await expect.poll(async () => (await nada(page)).length).toBe(8);

  // Pesanan ketiga → pop-up lagi; ditutup → kartunya muncul lagi, dan
  // tautannya membuka jendela antrean yang sama.
  antrean.push(pesanan("qr-3", "Meja 12"));
  await page.clock.runFor(10_000);
  await expect(jendela.getByText("Meja 12")).toBeVisible();
  await tutupJendela();
  await expect(spanduk).toContainText("3 pesanan QR menunggu konfirmasi");
  await spanduk.getByRole("link", { name: "Konfirmasi di Kasir" }).click();
  await expect(page).toHaveURL(/\/kasir\?qr=1$/);
  await expect(spanduk).toHaveCount(0);
  for (const meja of ["Meja 7", "Meja 9", "Meja 12"]) await expect(jendela.getByText(meja)).toBeVisible();
  await tutupJendela();
  await expect(page.getByTestId("bilah-antrean-qr")).toContainText("3 pesanan QR menunggu konfirmasi");
  await expect(spanduk).toBeVisible();

  // Semua sudah diterima/ditolak → diam.
  antrean.length = 0;
  await page.clock.runFor(10_000);
  const sesudahKosong = (await nada(page)).length;
  await page.clock.runFor(60_000);
  expect((await nada(page)).length).toBe(sesudahKosong);
  await expect(jendela).toHaveCount(0);
});

test("peramban belum mengizinkan suara → spanduk menawarkan Aktifkan suara", async ({
  page,
  request,
}) => {
  const { antrean } = await siapkan(page, "suspended");
  antrean.push(pesanan("qr-kunci", "Meja 3"));
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/kasir");
  const spanduk = page.getByTestId("spanduk-pesanan-qr");
  await expect(spanduk).toContainText("Pesanan QR baru · Meja 3");
  // Sudah menunggu SEBELUM Kasir dibuka → kartu + bilah, bukan pop-up mendadak.
  await expect(page.getByRole("dialog", { name: "Pesanan QR meja" })).toHaveCount(0);
  // Terkunci: tak ada yang terdengar, dan spanduk MENGATAKANNYA.
  expect(await nada(page)).toEqual([]);
  const tombol = spanduk.getByTestId("aktifkan-suara-qr");
  await tombol.click();
  // Contoh bunyinya bunyi QR (bukan alarm tenggat), lalu tombolnya hilang.
  await expect.poll(() => nada(page)).toEqual(CHIME);
  await expect(tombol).toHaveCount(0);
  // Sesudah terbuka, pengulangan 30 dtk berjalan.
  await page.clock.runFor(30_000);
  await expect.poll(async () => (await nada(page)).length).toBe(4);
});
