import { expect, test, type Page } from "@playwright/test";
import { KASIR_EMAIL, KASIR_PASS, masukLewatSesi } from "./util";

/**
 * Bunyi pesanan QR di kasir web (permintaan pemilik 2026-12-14, cermin
 * `bunyi_qr.dart` di mobile). Antrean `/pesan-meja-staf` dipalsukan supaya
 * jumlah & isi pesanannya terkendali, `AudioContext` dipalsukan supaya setiap
 * nada yang DIMAINKAN tercatat (`window.__nada` = frekuensi tiap osilator),
 * dan jam dipalsukan supaya jeda cek 10 dtk / dering 3 dtk bisa dilompati.
 *
 * Aturannya (permintaan pemilik): dering TIDAK berhenti sebelum kasir
 * mengeklik pemberitahuannya, dan kartunya BERKEDIP sampai pesanannya
 * diterima / dibayar / ditolak.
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

test("pesanan QR baru membuka pop-up di Kasir dan berdering sampai diklik; kedipnya bertahan sampai ditangani", async ({
  page,
  request,
}) => {
  const { antrean, jumlahPermintaan } = await siapkan(page, "running");
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/kasir");
  await expect.poll(jumlahPermintaan).toBeGreaterThan(0);
  const spanduk = page.getByTestId("spanduk-pesanan-qr");
  const pil = page.getByTestId("pil-pesanan-qr");
  const jendela = page.getByRole("dialog", { name: "Pesanan QR meja" });
  const jumlahNada = async () => (await nada(page)).length;
  const tutupJendela = async () => {
    await jendela.getByRole("button", { name: "Tutup" }).click();
    await expect(page).toHaveURL(/\/kasir$/);
  };
  /** Diam: tak ada nada baru sepanjang `ms`. */
  const diamSelama = async (ms: number) => {
    const awal = await jumlahNada();
    await page.clock.runFor(ms);
    expect(await jumlahNada()).toBe(awal);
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
  await expect(jendela.getByTestId("pesanan-qr-menunggu")).toHaveClass(/kedip-qr/);
  // Tombol yang harus ditekan ikut berkedip (animasinya benar-benar jalan).
  const tombolTerima = jendela.getByRole("button", { name: /^Terima/ });
  await expect(tombolTerima).toHaveClass(/tombol-aksi-qr/);
  expect(await tombolTerima.evaluate((el) => getComputedStyle(el).animationName)).toBe("kedip-tombol-qr");

  // Belum diklik → terus berdering (tiap 3 dtk), bukan sekali lalu diam.
  await page.clock.runFor(9_000);
  await expect.poll(jumlahNada).toBeGreaterThanOrEqual(CHIME.length * 3);

  // Kasir mengeklik jendelanya → dering berhenti; kartunya tetap berkedip.
  await jendela.getByRole("heading", { name: "Pesanan QR meja" }).click();
  await diamSelama(30_000);
  await expect(jendela.getByTestId("pesanan-qr-menunggu")).toHaveClass(/kedip-qr/);

  // Ditutup → kartu (berkedip) + bilah (berkedip) tetap mengingatkan, tanpa
  // dering; pesanan YANG SAMA tak membuka pop-up lagi.
  await tutupJendela();
  await expect(spanduk).toContainText("Pesanan QR baru · Meja 7");
  await expect(spanduk).toHaveClass(/kedip-qr/);
  const bilah = page.getByTestId("bilah-antrean-qr");
  await expect(bilah).toContainText("1 pesanan QR menunggu konfirmasi");
  await expect(bilah).toHaveClass(/kedip-qr/);
  await diamSelama(20_000);
  await expect(jendela).toHaveCount(0);

  // Pesanan kedua → pop-up terbuka lagi berisi keduanya, berdering lagi
  // (pesanan barunya belum diklik) sampai jendelanya diklik (Tutup).
  antrean.push(pesanan("qr-2", "Meja 9"));
  await page.clock.runFor(10_000);
  await expect(jendela.getByText("Meja 9")).toBeVisible();
  await expect(jendela.getByText("Meja 7")).toBeVisible();
  const sebelumQr2 = await jumlahNada();
  await page.clock.runFor(6_000);
  await expect.poll(jumlahNada).toBeGreaterThan(sebelumQr2);
  await tutupJendela();
  await diamSelama(20_000);
  await expect(spanduk).toContainText("2 pesanan QR menunggu konfirmasi");
  // Kartunya melayang DI ATAS jendela "Pilih Meja".
  await expect(page.getByRole("heading", { name: "Pilih Meja" })).toBeVisible();

  // Kartu ditutup → menyusut jadi pil kecil yang TETAP berkedip (pesanannya
  // belum ditangani).
  await spanduk.getByRole("button", { name: "Tutup pemberitahuan pesanan QR" }).click();
  await expect(spanduk).toHaveCount(0);
  await expect(pil).toContainText("2 pesanan QR");
  await expect(pil).toHaveClass(/kedip-qr/);

  // Pesanan ketiga → pop-up lagi; ditutup → kartunya muncul lagi, dan
  // tautannya membuka jendela antrean yang sama.
  antrean.push(pesanan("qr-3", "Meja 12"));
  await page.clock.runFor(10_000);
  await expect(jendela.getByText("Meja 12")).toBeVisible();
  await tutupJendela();
  await expect(spanduk).toContainText("3 pesanan QR menunggu konfirmasi");
  await expect(pil).toHaveCount(0);
  await spanduk.getByRole("link", { name: "Konfirmasi di Kasir" }).click();
  await expect(page).toHaveURL(/\/kasir\?qr=1$/);
  await expect(spanduk).toHaveCount(0);
  for (const meja of ["Meja 7", "Meja 9", "Meja 12"]) await expect(jendela.getByText(meja)).toBeVisible();
  await tutupJendela();
  await expect(bilah).toContainText("3 pesanan QR menunggu konfirmasi");
  await expect(spanduk).toBeVisible();

  // Semua sudah diterima/ditolak → diam, tanpa kartu/pil/bilah.
  antrean.length = 0;
  await page.clock.runFor(10_000);
  await expect(spanduk).toHaveCount(0);
  await expect(pil).toHaveCount(0);
  await expect(bilah).toHaveCount(0);
  await diamSelama(60_000);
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
  // Membuka suara BUKAN tanda kasir sudah tahu: deringnya berlanjut.
  await page.clock.runFor(3_000);
  await expect.poll(async () => (await nada(page)).length).toBe(4);
  // Klik kartunya → berhenti.
  await spanduk.getByText("Pesanan QR baru · Meja 3").click();
  const sesudahKlik = (await nada(page)).length;
  await page.clock.runFor(30_000);
  expect((await nada(page)).length).toBe(sesudahKlik);
  await expect(spanduk).toHaveClass(/kedip-qr/);
});
