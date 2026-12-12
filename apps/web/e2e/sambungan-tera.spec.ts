/**
 * SAMBUNGAN TERAKUNTANSI DI LAYAR PEMILIK — dan apa yang TAK boleh pernah
 * tampil di sana.
 *
 * Kunci sambungan memberi hak menulis ke buku besar perusahaan. Verify-api
 * §345 sudah mengukur balasan API-nya; yang diukur di sini layarnya sendiri:
 * sesudah kunci ditempel dan diterima, bagian rahasianya tak boleh tersisa di
 * halaman, di medan isian, maupun di penyimpanan peramban — dan kasir tak
 * boleh sampai ke halamannya sama sekali.
 *
 * Penerimanya TIRUAN (`scripts/penerima-tera-palsu.mjs`), dinyalakan spec ini
 * di port yang sama dengan `TERA_AKUNTANSI_URL` server uji.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { BASE, KASIR_EMAIL, KASIR_PASS, masukLewatSesi, OWNER_EMAIL, OWNER_PASS, sesiApi } from "./util";

const PORT = Number(process.env.TERA_PORT_UJI ?? 3917);
const TIRUAN = `http://127.0.0.1:${PORT}`;
const KUNCI = `tks_${randomBytes(8).toString("hex")}_${randomBytes(48).toString("base64url").slice(0, 43)}`;
const RAHASIA = KUNCI.slice(21);

let penerima: ChildProcess | undefined;

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ request }) => {
  penerima = spawn("node", [fileURLToPath(new URL("../../../scripts/penerima-tera-palsu.mjs", import.meta.url)), String(PORT)], {
    stdio: "ignore",
  });
  await expect
    .poll(async () => (await request.get(`${TIRUAN}/__uji/kejadian`).catch(() => null))?.ok() ?? false, { timeout: 15_000 })
    .toBe(true);
  await request.post(`${TIRUAN}/__uji/atur`, { data: { kunci_sah: [KUNCI], mode: "posted", ready: true, missing: [] } });
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const h = { Authorization: `Bearer ${token}` };
  const s = (await (await request.get(`${BASE}/api/integrasi/tera`, { headers: h })).json()) as {
    tersedia: boolean;
    tersambung: boolean;
  };
  expect(
    s.tersedia,
    `server uji harus diboot dengan TERA_AKUNTANSI_URL=${TIRUAN} dan TERA_ENCRYPTION_KEY — tanpa itu layar ini tak teruji`,
  ).toBe(true);
  if (s.tersambung) await request.delete(`${BASE}/api/integrasi/tera`, { headers: h });
});

test.afterAll(async ({ request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  await request.delete(`${BASE}/api/integrasi/tera`, { headers: { Authorization: `Bearer ${token}` } });
  penerima?.kill();
});

test("pemilik menyambung: kunci diterima, rahasianya tak tersisa di layar", async ({ page, request }) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/pengaturan/tera");
  await expect(page.getByRole("heading", { name: "Sambungan TeraKuntansi" })).toBeVisible({ timeout: 10_000 });

  const isian = page.getByPlaceholder("tks_…");
  await isian.fill(KUNCI);
  // Medannya bertipe password: kunci tak terbaca orang di belakang bahu.
  await expect(isian).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Sambungkan" }).click();

  // Tersambung: nama pembukuan di seberang dan AWALAN kunci (id-nya saja).
  await expect(page.getByText("PT Uji TeraKuntansi").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(KUNCI.slice(0, 20)).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Putuskan" })).toBeVisible();

  // INTI: bagian rahasia tak ada di mana pun yang bisa dibaca dari peramban.
  const periksaBersih = async (kapan: string) => {
    expect(await page.content(), `DOM memuat rahasia kunci (${kapan})`).not.toContain(RAHASIA);
    const medan = await page.locator("input").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    expect(medan.join("\n"), `medan isian masih memuat kunci (${kapan})`).not.toContain(RAHASIA);
    const simpanan = await page.evaluate(() =>
      JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]),
    );
    expect(simpanan, `penyimpanan peramban memuat kunci (${kapan})`).not.toContain(RAHASIA);
  };
  await periksaBersih("sesudah menyambung");

  // Dimuat ulang: yang datang dari server pun tak membawanya.
  const balasan: string[] = [];
  page.on("response", async (r) => {
    if (r.url().includes("/api/integrasi/tera")) balasan.push(await r.text().catch(() => ""));
  });
  await page.reload();
  await expect(page.getByText("PT Uji TeraKuntansi").first()).toBeVisible({ timeout: 10_000 });
  await periksaBersih("sesudah muat ulang");
  expect(balasan.length, "balasan /integrasi/tera tak terekam — pemeriksaannya kosong").toBeGreaterThan(0);
  expect(balasan.join("\n")).not.toContain(RAHASIA);
});

test("kasir tak sampai ke halaman sambungan, dan menunya tak ada", async ({ page, request }) => {
  await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
  await page.goto("/pengaturan/tera");
  // Premis: aplikasinya sudah termuat (bukan halaman kosong yang kebetulan lolos).
  await expect(page.locator("nav").first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByPlaceholder("tks_…")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Sambungan TeraKuntansi" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Sambungan TeraKuntansi" })).toHaveCount(0);
  expect(await page.content()).not.toContain(KUNCI.slice(0, 20));
});

test("pemilik memutus: layar kembali ke isian kunci", async ({ page, request }) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/pengaturan/tera");
  await page.getByRole("button", { name: "Putuskan" }).click();
  await expect(page.getByText("Putuskan sambungan?")).toBeVisible();
  await page.getByRole("button", { name: "Putuskan", exact: true }).last().click();
  await expect(page.getByPlaceholder("tks_…")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(KUNCI.slice(0, 20))).toHaveCount(0);
});
