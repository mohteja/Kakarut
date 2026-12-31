/**
 * GANTI PASSWORD SENDIRI — satu formulir di dua halaman: Profil Saya, dan
 * halaman khusus super admin (akunnya tak punya perusahaan, jadi Profil
 * menolaknya; sampai 2026-12-31 peringatan "password masih bawaan" menyuruhnya
 * mengganti lewat menu yang tak ada).
 *
 * Aturan servernya dijaga verify-api §48 dan §381. Yang hanya terlihat di
 * peramban: tombol di peringatan merah sampai ke formulirnya, salah ketik tidak
 * melempar orangnya ke halaman login, dan tab ini tetap masuk sesudah berganti.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { BASE, OWNER_EMAIL, OWNER_PASS, SA_EMAIL, SA_PASS, login, sesiApi } from "./util";

const SANDI_LAMA = "SandiLama-1";
const SANDI_BARU = "Sementara-e2e-ganti";
const simpan = (page: Page) => page.getByRole("button", { name: "Simpan Password Baru" });

async function isi(page: Page, sekarang: string, baru: string, ulangi = baru) {
  await page.getByLabel("Password sekarang", { exact: true }).fill(sekarang);
  await page.getByLabel("Password baru", { exact: true }).fill(baru);
  await page.getByLabel("Ulangi password baru", { exact: true }).fill(ulangi);
}

async function karyawanBaru(request: APIRequestContext): Promise<string> {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const email = `ganti.sandi.${Date.now() % 1_000_000}@contoh.id`;
  const dibuat = await request.post(`${BASE}/api/karyawan`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { nama: "Karyawan Ganti Sandi", email, password: SANDI_LAMA, role: "admin" },
  });
  expect(dibuat.status(), "POST /karyawan").toBe(201);
  return email;
}

/** Spec lain dan jalan berikutnya memakai password semula, jadi ia selalu dikembalikan. */
async function kembalikanPasswordSuperAdmin(request: APIRequestContext) {
  const masuk = await request.post(`${BASE}/api/auth/login`, {
    data: { email: SA_EMAIL, password: SANDI_BARU },
  });
  if (masuk.status() === 401) return; // belum sempat berganti
  expect(masuk.ok(), `masuk dengan password sementara (status ${masuk.status()})`).toBeTruthy();
  const { token } = (await masuk.json()) as { token: string };
  const balik = await request.post(`${BASE}/api/admin/akun/password`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { password_lama: SANDI_BARU, password_baru: SA_PASS },
  });
  expect(balik.ok(), `password semula dikembalikan (status ${balik.status()})`).toBeTruthy();
}

test.describe("super admin", () => {
  test.afterEach(async ({ request }) => {
    await kembalikanPasswordSuperAdmin(request);
  });

  test("dari peringatan 'masih bawaan' ke formulirnya, sampai peringatannya padam", async ({ page }) => {
    await login(page, SA_EMAIL, SA_PASS);
    await expect(page).toHaveURL(/\/superadmin/);
    const menuSistem = page.getByRole("link", { name: /Sistem & Migrasi/ });
    const peringatan = page.getByText(/Password super admin masih bawaan/);
    await menuSistem.click();
    await expect(peringatan).toBeVisible();

    // Tombol di kartu merahnya, bukan menu di samping.
    await page.getByRole("main").getByRole("link", { name: "Ganti Password" }).click();
    await expect(page).toHaveURL(/\/superadmin\/password$/);
    await expect(page.getByRole("main").getByText(SA_EMAIL)).toBeVisible();

    await isi(page, "salah-ketik", SANDI_BARU, "tidak-sama");
    await expect(page.getByText("Password baru tidak sama.")).toBeVisible();
    await expect(simpan(page)).toBeDisabled();

    await isi(page, "salah-ketik", SANDI_BARU);
    await simpan(page).click();
    await expect(page.getByText("Password sekarang salah")).toBeVisible();
    await expect(page, "salah ketik bukan sesi berakhir").toHaveURL(/\/superadmin\/password$/);

    await isi(page, SA_PASS, SANDI_BARU);
    await simpan(page).click();
    await expect(page.getByText(/Password berhasil diganti/)).toBeVisible();

    await menuSistem.click();
    await expect(page.getByText("Terhubung")).toBeVisible();
    await expect(peringatan).toHaveCount(0);
  });
});

test("karyawan mengganti password di Profil Saya, dan tab ini tetap masuk", async ({ page, request }) => {
  const email = await karyawanBaru(request);
  await login(page, email, SANDI_LAMA);
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto("/profil");
  await isi(page, SANDI_LAMA, SANDI_BARU);
  await simpan(page).click();
  await expect(page.getByText(/Password berhasil diganti/)).toBeVisible();

  // Token lama sudah dicabut server, jadi halaman ini hanya terbuka lagi bila
  // sesi barunya benar-benar tersimpan.
  await page.reload();
  await expect(page.getByRole("main").getByText(email)).toBeVisible();
});

test("salah ketik password di Profil Saya dijawab di tempat, bukan dilempar ke login", async ({ page, request }) => {
  const email = await karyawanBaru(request);
  await login(page, email, SANDI_LAMA);
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto("/profil");

  await isi(page, "salah-ketik", SANDI_BARU);
  await simpan(page).click();
  await expect(page.getByText("Password sekarang salah")).toBeVisible();

  await page.getByLabel("PIN baru").fill("482915");
  await page.getByPlaceholder("Password akun Anda").fill("salah-ketik");
  await page.getByRole("button", { name: "Atur PIN" }).click();
  await expect(page.getByText("Password salah", { exact: true })).toBeVisible();
  // Yang sudah diketik tidak hilang: cukup password-nya yang dibetulkan.
  await expect(page.getByLabel("PIN baru")).toHaveValue("482915");

  await page.reload();
  await expect(page.getByRole("main").getByText(email), "sesinya masih hidup").toBeVisible();
});
