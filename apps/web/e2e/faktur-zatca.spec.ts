/**
 * FAKTUR ZATCA DI LAYAR PEMILIK (perusahaan Arab Saudi).
 *
 * Verify-api §347 sudah mengukur API-nya: penerbitan, nota kredit, pelaporan,
 * urutan, penolakan. Yang diukur di sini LAYARNYA: pemilik Saudi menemukan
 * menunya, mendaftarkan cabang, mengaktifkannya dengan OTP, memperbarui
 * sertifikatnya saat hampir habis, dan sepanjang jalan itu tak ada kunci penanda, CSR, sertifikat, maupun rahasia API yang
 * sampai ke peramban. Pemilik Indonesia dan kasir tak melihat menunya.
 *
 * Server ZATCA-nya TIRUAN (`scripts/zatca-palsu.ts`), dinyalakan spec ini di
 * port yang sama dengan `ZATCA_URL` server uji. Ia memeriksa tiap dokumen
 * dengan mesin periksa kita sendiri — lulus di sini membuktikan alurnya utuh,
 * bukan kepatuhan pada ZATCA yang asli.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { BASE, bukaGrupNav, KASIR_EMAIL, KASIR_PASS, login, masukLewatSesi, OWNER_EMAIL, OWNER_PASS } from "./util";

const PORT = Number(process.env.ZATCA_PORT_UJI ?? 3918);
const TIRUAN = `http://127.0.0.1:${PORT}`;
const AKAR_REPO = fileURLToPath(new URL("../../../", import.meta.url));
const PASS = "Zatca123!Uji";
const XFF = { "X-Forwarded-For": "203.0.113.151" };
const NOMOR_VAT = "399999999900003";
/** Teks yang TAK boleh pernah sampai ke peramban. */
const TERLARANG = /BEGIN (EC )?PRIVATE KEY|BEGIN CERTIFICATE REQUEST|"(kunci|rahasia|csr|sertifikat)"\s*:/;

let tiruan: ChildProcess | undefined;
let emailSaudi = "";

/** Akun segar → perusahaan Arab Saudi (zona Riyadh, VAT 15% menyala sejak lahir). */
async function perusahaanSaudi(request: APIRequestContext): Promise<string> {
  const email = `zatca-e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@contoh.id`;
  const daftar = await request.post(`${BASE}/api/auth/register`, {
    headers: XFF,
    data: { nama: "Pemilik Saudi E2E", email, password: PASS },
  });
  expect(daftar.ok(), `register (${daftar.status()})`).toBeTruthy();
  const { dev_verify_kode } = (await daftar.json()) as { dev_verify_kode?: string };
  expect(dev_verify_kode, "PREMIS: server uji tanpa SMTP memulangkan kode").toBeTruthy();
  const verif = await request.post(`${BASE}/api/auth/verify-email`, { headers: XFF, data: { email, kode: dev_verify_kode } });
  expect(verif.ok(), `verify-email (${verif.status()})`).toBeTruthy();
  const { token } = (await verif.json()) as { token: string };
  const usaha = await request.post(`${BASE}/api/onboarding/perusahaan`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      nama: "Matam E2E",
      jenis_usaha: "kafe_kopi",
      alamat: "King Fahd Rd 1, Riyadh",
      telepon: "+966 50 123 4567",
      negara: "SA",
    },
  });
  expect(usaha.ok(), `onboarding (${usaha.status()})`).toBeTruthy();
  const sesi = (await usaha.json()) as { company: { negara: string } };
  expect(sesi.company.negara).toBe("SA");
  return email;
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ request }) => {
  tiruan = spawn("node", ["--import", "tsx", "scripts/zatca-palsu.ts", String(PORT)], { cwd: AKAR_REPO, stdio: "ignore" });
  await expect
    .poll(async () => (await request.get(`${TIRUAN}/__uji/keadaan`).catch(() => null))?.ok() ?? false, { timeout: 20_000 })
    .toBe(true);
  await request.post(`${TIRUAN}/__uji/atur`, { data: { mode: "normal", otp: "123456" } });
  emailSaudi = await perusahaanSaudi(request);
});

test.afterAll(() => {
  tiruan?.kill();
});

test("pemilik Saudi: daftarkan cabang → OTP salah ditolak → OTP benar → unit Aktif, tanpa rahasia di peramban", async ({
  page,
}) => {
  // Seluruh balasan /api/zatca direkam: yang diperiksa bukan cuma DOM-nya.
  const balasan: string[] = [];
  page.on("response", async (r) => {
    if (r.url().includes("/api/zatca")) balasan.push(await r.text().catch(() => ""));
  });

  await login(page, emailSaudi, PASS);
  await bukaGrupNav(page, "pengaturan");
  await page.getByRole("link", { name: "Faktur ZATCA" }).click();
  await expect(page.getByRole("heading", { name: "Faktur ZATCA" })).toBeVisible({ timeout: 10_000 });
  // PREMIS: server uji diboot dengan ZATCA_URL + ZATCA_ENCRYPTION_KEY.
  await expect(page.getByText("Faktur ZATCA belum disiapkan di server ini")).toHaveCount(0);

  const kartu = page.locator('[data-uji="unit-zatca"]').first();
  await expect(kartu.getByText("Belum didaftarkan")).toBeVisible();

  // 1. Data penjual → unit draf.
  await kartu.getByRole("button", { name: "Daftarkan cabang ini" }).click();
  await page.getByLabel("Nama wajib pajak terdaftar").fill("Matam E2E & Co");
  await page.getByLabel("Nomor VAT").fill(NOMOR_VAT);
  await page.getByLabel("Nomor registrasi dagang (CRN)").fill("1010010000");
  await page.getByLabel("Bidang usaha").fill("Restaurant");
  await page.getByLabel("Nama jalan").fill("King Fahd Rd");
  await page.getByLabel("Nomor bangunan").fill("2322");
  await page.getByLabel("Distrik").fill("Al Olaya");
  await page.getByLabel("Kota").fill("Riyadh");
  await page.getByLabel("Kode pos").fill("12211");
  await page.getByRole("button", { name: "Simpan" }).click();
  await expect(kartu.getByText("Menunggu aktivasi")).toBeVisible({ timeout: 10_000 });
  await expect(kartu.getByText(NOMOR_VAT)).toBeVisible();
  await expect(kartu.getByText("Matam E2E & Co")).toBeVisible();

  // 2. OTP salah: ditolak dengan kalimat yang terbaca, unit tetap draf.
  await kartu.getByRole("button", { name: "Aktifkan dengan OTP" }).click();
  await page.getByLabel("Kode OTP").fill("000000");
  await page.getByRole("button", { name: "Aktifkan", exact: true }).click();
  await expect(page.getByText(/ZATCA menolak pendaftaran/).first()).toBeVisible({ timeout: 15_000 });
  // OTP sekali pakai: tak ditinggal di medan sesudah gagal.
  await expect(page.getByLabel("Kode OTP")).toHaveValue("");

  // 3. OTP benar: sertifikat, tiga dokumen contoh, lalu aktif.
  await page.getByLabel("Kode OTP").fill("123456");
  await page.getByRole("button", { name: "Aktifkan", exact: true }).click();
  await expect(kartu.getByText("Aktif", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(kartu.getByText("Sertifikat berlaku sampai:")).toBeVisible();
  // Tiga dokumen contoh memakai nomor urut 1–3.
  await expect(kartu.getByText("Dokumen terbit:")).toBeVisible();
  // Unit aktif tak bisa diubah atau dihapus dari layar ini.
  await expect(kartu.getByRole("button", { name: "Ubah data penjual" })).toHaveCount(0);
  await expect(kartu.getByRole("button", { name: "Hapus draf" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Arsip dokumen" })).toBeVisible();

  // INTI: tak ada bahan rahasia di DOM, di penyimpanan peramban, atau di balasan API.
  expect(await page.content(), "DOM memuat bahan rahasia").not.toMatch(TERLARANG);
  const simpanan = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
  expect(simpanan, "penyimpanan peramban memuat bahan rahasia").not.toMatch(TERLARANG);
  expect(balasan.length, "balasan /api/zatca tak terekam — pemeriksaannya kosong").toBeGreaterThan(2);
  expect(balasan.join("\n"), "balasan /api/zatca memuat bahan rahasia").not.toMatch(TERLARANG);
});

test("pemilik Saudi: perbarui sertifikat unit aktif — OTP salah ditolak, sertifikat hampir habis diingatkan, tanpa rahasia di peramban", async ({
  page,
  request,
}) => {
  const balasan: string[] = [];
  page.on("response", async (r) => {
    if (r.url().includes("/api/zatca")) balasan.push(await r.text().catch(() => ""));
  });
  const perbarui = async (otp: string) => {
    await kartu.getByRole("button", { name: "Perbarui sertifikat" }).click();
    await expect(page.getByText("Server membuat kunci penanda baru")).toBeVisible();
    await page.getByLabel("Kode OTP").fill(otp);
    await page.getByRole("button", { name: "Perbarui", exact: true }).click();
  };

  await masukLewatSesi(page, request, emailSaudi, PASS);
  await page.goto("/pengaturan/zatca");
  const kartu = page.locator('[data-uji="unit-zatca"]').first();
  // PREMIS: unit ini diaktifkan uji sebelumnya; sertifikatnya berlaku setahun.
  await expect(kartu.getByText("Aktif", { exact: true })).toBeVisible({ timeout: 10_000 });
  const peringatan = kartu.locator('[data-uji="sertifikat-hampir-berakhir"]');
  await expect(peringatan).toHaveCount(0);
  const barisTerbit = kartu.getByText("Dokumen terbit:").locator("xpath=..");
  await expect(barisTerbit).toContainText("3");

  // 1. OTP salah: ditolak dengan kalimat yang terbaca; unit TETAP aktif dan
  //    tak mendapat catatan galat (ia masih berjualan dengan sertifikat lama).
  await perbarui("000000");
  await expect(page.getByText(/ZATCA menolak pendaftaran/).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel("Kode OTP")).toHaveValue("");
  await page.getByRole("button", { name: "Batal" }).click();
  await expect(kartu.getByText("Aktif", { exact: true })).toBeVisible();
  await expect(kartu.getByText(/ZATCA menolak pendaftaran/)).toHaveCount(0);
  await expect(barisTerbit).toContainText("3");

  // 2. OTP benar. Server tiruan menerbitkan sertifikat 10 hari: pembaruannya
  //    berhasil DAN kartunya langsung mengingatkan bahwa sertifikat ini pendek.
  await request.post(`${TIRUAN}/__uji/atur`, { data: { hariBerlaku: 10 } });
  await perbarui("123456");
  await expect(kartu.getByRole("status")).toContainText("Sertifikat diperbarui", { timeout: 20_000 });
  await expect(kartu.getByText("Aktif", { exact: true })).toBeVisible();
  await expect(peringatan).toContainText("10 hari lagi");
  // Tiga dokumen contoh baru menyambung nomor urut unit: 3 → 6.
  await expect(barisTerbit).toContainText("6");

  // 3. Diperbarui lagi dengan sertifikat setahun: peringatannya hilang.
  await request.post(`${TIRUAN}/__uji/atur`, { data: { hariBerlaku: 365 } });
  await perbarui("123456");
  await expect(barisTerbit).toContainText("9", { timeout: 20_000 });
  await expect(peringatan).toHaveCount(0);
  await expect(kartu.getByRole("status")).toContainText("Sertifikat diperbarui");

  // INTI: kunci baru, CSR baru, sertifikat baru — tak satu pun sampai ke peramban.
  expect(await page.content(), "DOM memuat bahan rahasia").not.toMatch(TERLARANG);
  const simpanan = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]));
  expect(simpanan, "penyimpanan peramban memuat bahan rahasia").not.toMatch(TERLARANG);
  expect(balasan.length, "balasan /api/zatca tak terekam — pemeriksaannya kosong").toBeGreaterThan(3);
  expect(balasan.join("\n"), "balasan /api/zatca memuat bahan rahasia").not.toMatch(TERLARANG);
  // Server tiruan melihat tiga pendaftaran penuh untuk SATU unit.
  const z = (await (await request.get(`${TIRUAN}/__uji/keadaan`)).json()) as {
    kredensial: { jenis: string; unit: string }[];
    rantai: { bolong: number[]; ujung: number }[];
    catatan: { galat: string[] }[];
  };
  const produksi = z.kredensial.filter((k) => k.jenis === "produksi");
  expect(produksi).toHaveLength(3);
  expect(new Set(produksi.map((k) => k.unit)).size).toBe(1);
  expect(z.rantai).toEqual([expect.objectContaining({ bolong: [], ujung: 9 })]);
  expect(z.catatan.flatMap((c) => c.galat)).toEqual([]);
});

test("printer perusahaan Saudi: Cetak Tes mengirim baris Arab sebagai GAMBAR", async ({ page, request }) => {
  /*
   * Printer thermal murah tak punya huruf Arab; baris berhuruf Arab dilukis di
   * canvas lalu dikirim sebagai raster `GS v 0`. Uji unit memeriksa perintahnya
   * dengan pelukis palsu — hanya di peramban sungguhan bisa dibuktikan bahwa
   * canvas benar-benar MENGGAMBAR sesuatu (ada tinta) selebar kertas.
   */
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "kakarut.printer",
      JSON.stringify({
        v: 1, transport: "mock", paperWidth: 58, charsPerLine: null, autoPrint: false, cutEnabled: false,
        drawerKickEnabled: false, feedLines: 3, btDeviceName: null, chunkSize: 100, chunkDelayMs: 20,
      }),
    );
  });
  await masukLewatSesi(page, request, emailSaudi, PASS);
  await page.goto("/pengaturan/printer");
  await expect(page.getByText("Metode cetak")).toBeVisible();
  await page.getByRole("button", { name: /Cetak Tes/ }).click();
  await page.waitForFunction(
    () => ((window as unknown as { __kakarutPrintCapture?: number[][] }).__kakarutPrintCapture?.length ?? 0) >= 1,
  );
  const b = await page.evaluate(
    () => (window as unknown as { __kakarutPrintCapture: number[][] }).__kakarutPrintCapture[0],
  );
  // Kumpulkan tiap pita raster: 1D 76 30 00 xL xH yL yH + data.
  const pita: { lebarByte: number; tinggi: number; tinta: number }[] = [];
  for (let i = 0; i + 8 <= b.length; i++) {
    if (b[i] !== 0x1d || b[i + 1] !== 0x76 || b[i + 2] !== 0x30 || b[i + 3] !== 0x00) continue;
    const lebarByte = b[i + 4] | (b[i + 5] << 8);
    const tinggi = b[i + 6] | (b[i + 7] << 8);
    const data = b.slice(i + 8, i + 8 + lebarByte * tinggi);
    expect(data.length, "raster terpotong").toBe(lebarByte * tinggi);
    pita.push({ lebarByte, tinggi, tinta: data.filter((x) => x !== 0).length });
    i += 7 + lebarByte * tinggi;
  }
  // Dua baris berhuruf Arab di halaman tes: "Arabic / عربي … SAR 12.50" dan judulnya.
  expect(pita).toHaveLength(2);
  for (const p of pita) {
    expect(p.lebarByte, "tak lebih lebar dari kertas 58 mm (384 titik)").toBeLessThanOrEqual(48);
    expect(p.tinggi).toBeGreaterThanOrEqual(30);
    expect(p.tinta, "gambar kosong — canvas tak menggambar apa pun").toBeGreaterThan(40);
  }
  // Baris dua kolom memakai lebar penuh: nominalnya menempel di tepi kanan.
  expect(pita[0].lebarByte).toBe(48);
  // Sisanya tetap teks printer.
  const teks = b.map((x) => (x >= 0x20 && x <= 0x7e ? String.fromCharCode(x) : "")).join("");
  expect(teks).toContain("CETAK TES");
});

test("pemilik Indonesia: menunya tak ada, halamannya menjelaskan kenapa", async ({ page, request }) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/pengaturan/zatca");
  await expect(page.getByRole("heading", { name: "Faktur ZATCA" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("hanya untuk perusahaan yang terdaftar di Arab Saudi")).toBeVisible();
  await expect(page.locator('[data-uji="unit-zatca"]')).toHaveCount(0);
  await bukaGrupNav(page, "pengaturan");
  // Premis: kelompoknya benar-benar terbuka (tetangganya terlihat).
  await expect(page.getByRole("link", { name: "Sambungan TeraKuntansi" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Faktur ZATCA" })).toHaveCount(0);
});

test("kasir tak sampai ke halaman Faktur ZATCA", async ({ page, request }) => {
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/pengaturan/zatca");
  await expect(page.locator("nav").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("heading", { name: "Faktur ZATCA" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Faktur ZATCA" })).toHaveCount(0);
});
