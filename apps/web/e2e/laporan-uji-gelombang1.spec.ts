import { expect, test } from "@playwright/test";
import { BASE, KASIR_EMAIL, KASIR_PASS, OWNER_EMAIL, OWNER_PASS, absenMasuk, masukLewatSesi, pastikanShiftTerbuka, sesiApi, tampak, IZIN_BATAL } from "./util";

/**
 * LAPORAN UJI 31 OKT 2026 — gelombang 1, yang hanya terlihat di layar:
 *   - jalur asing → halaman "tidak ditemukan" (server menjawab 404);
 *   - akun tamu: pita "akun demo" & aksi berbahaya disembunyikan;
 *   - Pilih Meja di layar HP 375 px: nama meja tak lagi terpotong "M…".
 */

const TAMU_OWNER = "owner-demo@terakasir.app";
const TAMU_KASIR = "kasir-demo@terakasir.app";
const PASS_TAMU = "demoterakasir";

test("jalur asing menampilkan halaman tidak ditemukan (bukan dilempar ke /login)", async ({ page }) => {
  const res = await page.goto("/abc-laporan-uji");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Halaman tidak ditemukan" })).toBeVisible();
  await expect(page).toHaveURL(/\/abc-laporan-uji$/);
});

test("akun tamu: pita demo tampil, ganti password & hapus akun disembunyikan", async ({ page, request }) => {
  await masukLewatSesi(page, request, TAMU_OWNER, PASS_TAMU);
  await page.goto("/profil");
  await expect(page.getByTestId("pita-tamu")).toBeVisible();
  await expect(page.getByTestId("pita-tamu")).toContainText("123456");
  await expect(page.getByTestId("catatan-tamu")).toBeVisible();
  await expect(page.getByRole("button", { name: "Simpan Password Baru" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Hapus Akun" })).toHaveCount(0);
});

test("Pilih Meja di layar 375 px: nama meja terisi terbaca utuh", async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  // Buka kasir mensyaratkan absen masuk lebih dulu.
  await absenMasuk(request, TAMU_KASIR, PASS_TAMU);
  await masukLewatSesi(page, request, TAMU_KASIR, PASS_TAMU);
  await page.goto("/kasir");
  await pastikanShiftTerbuka(page);
  const modal = page.getByRole("heading", { name: "Pilih Meja" });
  if (!(await tampak(modal))) await page.getByRole("button", { name: /Pilih meja/ }).first().click();
  await expect(modal).toBeVisible();

  const tombol = page.getByTestId("meja-pilih");
  await expect(tombol.first()).toBeVisible();
  // Data demo selalu punya meja terisi (open bill) — itu baris yang dulu terpotong.
  await expect(page.getByRole("button", { name: "✓ Kosongkan" }).first()).toBeVisible();
  const terpotong = await tombol.evaluateAll((els) =>
    els
      .map((el) => el.querySelector("span"))
      .filter((s): s is HTMLSpanElement => s != null)
      .filter((s) => s.scrollWidth > s.clientWidth + 1)
      .map((s) => s.textContent),
  );
  expect(terpotong, "nama meja yang terpotong").toEqual([]);
  for (const nama of ["Meja 1", "Meja 2", "Meja 3"]) {
    await expect(tombol.filter({ hasText: nama }).first()).toBeVisible();
  }
});

/**
 * UJI WEB 31 OKT 2026, W-35: "+ Kategori baru" dari form menu dulu memuat
 * ulang halaman — modal kategori (bukan portal) dirender DI DALAM form menu,
 * jadi Simpan kategori mengirim form menu secara native dan isiannya hilang.
 */
test("form menu: kategori baru tersimpan tanpa memuat ulang halaman, isian tetap", async ({ page, request }) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/menu/baru");
  const namaMenu = page.locator("label", { hasText: "Nama menu" }).locator("xpath=following-sibling::input");
  await namaMenu.fill("Menu Uji W35");

  await page.getByRole("button", { name: "+ Kategori baru" }).click();
  await page.getByRole("button", { name: "+ Tambah Kategori" }).click();
  const namaKat = `Kat W35 ${Date.now() % 100000}`;
  const dialog = page.locator("form").filter({ has: page.getByRole("button", { name: "Simpan", exact: true }) }).last();
  await dialog.locator("input").first().fill(namaKat);
  await dialog.getByRole("button", { name: "Simpan", exact: true }).click();

  // Kategori muncul di daftar modal → simpan sungguh terjadi, bukan reload.
  await expect(page.locator("span", { hasText: namaKat })).toBeVisible();
  await page.getByRole("button", { name: "Tutup" }).click();
  await expect(page).toHaveURL(/\/menu\/baru$/);
  await expect(namaMenu).toHaveValue("Menu Uji W35");
  await expect(page.locator("select option", { hasText: namaKat })).toHaveCount(1);
});

/**
 * UJI ULANG 31 OKT 2026 — pesan gagal cetak LAN muncul DUA kali: `printBytes`
 * menulis status galat lalu melempar ulang ke `aksi`, dan kedua kotak merah
 * menampilkan kalimat yang sama.
 */
test("printer LAN tak terjangkau: pesan gagal tampil SATU kali", async ({ page, request }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "kakarut.printer",
      JSON.stringify({
        v: 1, transport: "lan", lanHost: "192.0.2.10", lanPort: 9100, paperWidth: 58,
        charsPerLine: null, autoPrint: false, cutEnabled: false, drawerKickEnabled: false,
        feedLines: 3, btDeviceName: null, chunkSize: 100, chunkDelayMs: 20,
      }),
    );
  });
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/pengaturan/printer");
  await page.getByRole("button", { name: /Cetak Tes/ }).click();
  const pesan = page.getByText(/Gagal mencetak ke 192\.0\.2\.10:9100/);
  await expect(pesan.first()).toBeVisible({ timeout: 15_000 });
  await expect(pesan).toHaveCount(1);
});

/**
 * UJI ULANG 31 OKT 2026 — "Hapus" menu hanya menonaktifkan (riwayat penjualan
 * tetap merujuknya), dan dulu tak ada jalan kembali dari aplikasi.
 */
test("menu yang dinonaktifkan bisa diaktifkan lagi dari daftar Menu", async ({ page, request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const h = { Authorization: `Bearer ${token}` };
  const kat = (await (await request.get(`${BASE}/api/kategori`, { headers: h })).json()) as { id: string }[];
  expect(kat.length, "PREMIS: ada kategori menu").toBeGreaterThan(0);
  const nama = `Menu Pulih ${Date.now() % 100000}`;
  const dibuat = await request.post(`${BASE}/api/menu`, {
    headers: h,
    data: { nama, category_id: kat[0].id, tipe: "regular", mult: 1, harga_jual: 12000 },
  });
  expect(dibuat.ok(), `POST /menu (status ${dibuat.status()})`).toBeTruthy();
  const { id } = (await dibuat.json()) as { id: string };
  expect((await request.delete(`${BASE}/api/menu/${id}`, { headers: h })).ok()).toBeTruthy();

  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/menu");
  const panel = page.getByTestId("menu-nonaktif");
  await panel.getByRole("button", { name: /Menu nonaktif/ }).click();
  const baris = panel.locator("div", { hasText: nama }).last();
  await expect(baris).toBeVisible();
  await baris.getByRole("button", { name: "Aktifkan lagi" }).click();
  await expect(panel.getByText(nama)).toHaveCount(0);

  const sesudah = (await (await request.get(`${BASE}/api/menu/${id}`, { headers: h })).json()) as {
    is_active: boolean;
  };
  expect(sesudah.is_active).toBe(true);
  // Rapikan: menu uji tak ikut tampil di kasir spec lain.
  await request.delete(`${BASE}/api/menu/${id}`, { headers: h });
});

/**
 * PERMINTAAN PEMILIK 2026-11-03: owner & admin MEMANTAU papan Pesanan Masuk —
 * terlihat juga dari lokasi Kantor — tapi tak bisa menandai apa pun.
 */
test("papan Pesanan Masuk: owner lihat saja, tanpa tombol tanda", async ({ page, request }) => {
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await expect(page.getByRole("link", { name: /Pesanan Masuk/ })).toBeVisible();
  await page.goto("/pesanan");
  await expect(page.getByTestId("pesanan-lihat-saja")).toBeVisible();
  // Tombol tanda kini hidup di DETAIL (ketuk kotak grid) — periksa di sana.
  await page.getByTestId("saringan-semua").click();
  // Papan kini bawaannya DENAH (2026-11-11); kotak grid ada di tampilan Grid.
  await page.getByTestId("tampilan-grid").click();
  await page.getByTestId("kotak-pesanan").first().click();
  await expect(page.getByRole("button", { name: "Riwayat" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Pindahkan ke Selesai/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "✅ Selesai", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Kembalikan/ })).toHaveCount(0);
});

/**
 * ALARM TENGGAT (permintaan pemilik 2026-11-11): pesanan yang belum selesai
 * dalam 10 menit → kotaknya merah berkedip + spanduk + suara. Jam peramban
 * dimajukan 11 menit (`clock.setFixedTime`).
 *
 * Uji ini membuat PESANANNYA SENDIRI (open bill segar bernama unik) dan
 * hanya menilai kotak itu. Versi lama mengandaikan papan bebas pesanan
 * terlambat sebelum jam dimajukan — benar selama verify-api selesai < 10
 * menit; begitu suitenya tumbuh, pesanan awalnya sudah terlambat sungguhan
 * dan uji ini merah di CI (40 kotak terlambat) padahal alarmnya benar.
 */
test("papan Pesanan Masuk: lewat 10 menit → kotak merah berkedip + spanduk alarm", async ({ page, request }) => {
  const { token: tKasir } = await sesiApi(request, KASIR_EMAIL, KASIR_PASS);
  const hKasir = { Authorization: `Bearer ${tKasir}` };
  const menu = ((await (await request.get(`${BASE}/api/menu`, { headers: hKasir })).json()) as { id: string }[])[0];
  const nama = `Alarm e2e ${Date.now() % 100000}`;
  const buat = await request.post(`${BASE}/api/open-bill`, {
    headers: hKasir,
    data: { customer_nama: nama, items: [{ menu_id: menu.id, qty: 1 }] },
  });
  expect(buat.ok(), "PREMIS: pesanan segar tersimpan").toBeTruthy();
  const billId = ((await buat.json()) as { id: string }).id;
  try {
    await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
    await page.goto("/pesanan");
    await page.getByTestId("tampilan-grid").click();
    const kotak = page.getByTestId("kotak-pesanan").filter({ hasText: nama });
    // Sebelum tenggat: pesanan segar ini BELUM terlambat.
    await expect(kotak).toBeVisible();
    await expect(kotak).not.toHaveAttribute("data-terlambat", "ya");

    await page.clock.setFixedTime(Date.now() + 11 * 60_000);
    await page.reload();
    await expect(kotak).toHaveAttribute("data-terlambat", "ya");
    await expect(kotak).toHaveClass(/kedip-alarm/);
    await expect(page.getByTestId("spanduk-terlambat")).toContainText("lewat 10 menit");
    // Spanduk hanya menyebut beberapa yang paling lama menunggu; pesanan
    // segar ini ada di balik "tampilkan semua" bila yang terlambat banyak.
    const semua = page.getByTestId("spanduk-terlambat-semua");
    if (await tampak(semua, 1500)) await semua.click();
    await expect(page.getByTestId("spanduk-terlambat")).toContainText(nama);
    // Suara SELALU aktif: tak ada tombol mati — hanya pembuka kunci peramban.
    await expect(page.getByText("Suara alarm mati")).toHaveCount(0);
    const aktifkan = page.getByTestId("tombol-aktifkan-suara");
    if (await aktifkan.isVisible()) await aktifkan.click();
    await expect(page.getByTestId("suara-alarm-aktif")).toBeVisible();
  } finally {
    await request.delete(`${BASE}/api/open-bill/${billId}`, { headers: hKasir, data: IZIN_BATAL });
  }
});

/**
 * PAPAN GRID (permintaan pemilik 2026-11-08): kanban diganti grid kotak 4
 * kolom. Tiap kotak menghitung makanan & minuman yang sudah/belum dikirim dan
 * memperlihatkan pratinjau menu; ketuk → detail per sajian.
 */
test("papan Pesanan Masuk: grid kotak berhitungan makanan/minuman, ketuk membuka detail", async ({
  page,
  request,
}) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const papan = (await (
    await request.get(`${BASE}/api/pesanan`, { headers: { Authorization: `Bearer ${token}` } })
  ).json()) as { items: { jenis: string }[] }[];
  expect(papan.length, "PREMIS: papan hari ini berisi pesanan (dibuat verify-api)").toBeGreaterThan(0);
  expect(papan.flatMap((p) => p.items).every((it) => it.jenis === "makanan" || it.jenis === "minuman")).toBe(true);

  await page.setViewportSize({ width: 1400, height: 900 });
  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/pesanan");
  await page.getByTestId("saringan-semua").click();
  await page.getByTestId("tampilan-grid").click();
  const kotak = page.getByTestId("kotak-pesanan");
  await expect(kotak.first()).toBeVisible();
  // Empat kotak sebaris di layar lebar (bila pesanannya cukup).
  if ((await kotak.count()) >= 4) {
    const y = await Promise.all([0, 1, 2, 3].map(async (i) => (await kotak.nth(i).boundingBox())!.y));
    expect(new Set(y.map((v) => Math.round(v))).size).toBe(1);
  }
  await expect(kotak.first().getByTestId("hitung-makanan")).toBeVisible();
  await expect(kotak.first().getByTestId("hitung-minuman")).toBeVisible();

  await kotak.first().click();
  const detail = page.getByRole("button", { name: "Riwayat" });
  await expect(detail).toBeVisible();
  // Owner tetap mode pantau di dalam detail.
  await expect(page.getByRole("button", { name: /Pindahkan ke Selesai/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Tutup" }).click();
  await expect(detail).toHaveCount(0);
});

/**
 * PERAN HRD (2026-11-08): personalia — menu Rekap Absen, Karyawan, Rekap
 * Kebersihan, Absen, Profil; tanpa omzet/stok/menu. Halaman di luar itu
 * dialihkan ke Rekap Absen (dulu peran tak dikenal berputar ke /kasir).
 */
test("HRD: menu personalia, halaman lain dialihkan, tak bisa memberi peran owner", async ({ page, request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const email = `hrd.e2e.${Date.now() % 1000000}@basooopa.id`;
  const dibuat = await request.post(`${BASE}/api/karyawan`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { nama: "HRD E2E", email, password: "HrdE2ePass!", role: "hrd" },
  });
  expect(dibuat.status(), "POST /karyawan role hrd").toBe(201);

  await masukLewatSesi(page, request, email, "HrdE2ePass!");
  await page.goto("/kasir");
  await expect(page).toHaveURL(/\/rekap-absen$/);
  const nav = page.locator("aside nav");
  for (const t of ["Rekap Absen", "Karyawan", "Rekap Kebersihan", "Absen", "Profil Saya"]) {
    await expect(nav.getByRole("link", { name: new RegExp(t) }).first()).toBeVisible();
  }
  for (const t of ["Laporan", "Stok", "Menu & HPP", "Riwayat Transaksi"]) {
    // Nama tautan = teksnya saja (ikonnya `aria-hidden`); lencana boleh menempel di belakang.
    await expect(nav.getByRole("link", { name: new RegExp(`^${t}( ?\\d+)?$`) })).toHaveCount(0);
  }

  await page.goto("/pengaturan/karyawan");
  await expect(page).toHaveURL(/\/pengaturan\/karyawan$/);
  await expect(page.locator('option[value="owner"]')).toHaveCount(0);
});

/**
 * PERAN FINANCE (permintaan pemilik 2026-12-02, mode Pro): Beranda, Laporan,
 * Profil Saya, Riwayat Transaksi, Stok, Beli Bahan Baku, Beli Perlengkapan,
 * Bahan Baku — dan TIDAK ADA menu lain. Halaman di luar itu dialihkan ke
 * Beranda.
 */
test("Finance: tepat delapan menu, halaman lain dialihkan, harga beli terlihat", async ({ page, request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const email = `fin.e2e.${Date.now() % 1000000}@basooopa.id`;
  const dibuat = await request.post(`${BASE}/api/karyawan`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { nama: "Finance E2E", email, password: "FinE2ePass!", role: "finance" },
  });
  expect(dibuat.status(), "POST /karyawan role finance").toBe(201);

  await masukLewatSesi(page, request, email, "FinE2ePass!");
  await page.goto("/kasir");
  await expect(page).toHaveURL(/\/dashboard$/);
  const nav = page.locator("aside nav");
  await expect(nav.getByRole("link")).toHaveText([
    /Beranda/,
    /Laporan/,
    /Profil Saya/,
    /Riwayat Transaksi/,
    /Stok/,
    /Beli Bahan Baku/,
    /Beli Perlengkapan/,
    /Bahan Baku/,
  ]);

  await page.goto("/pengaturan/karyawan");
  await expect(page).toHaveURL(/\/dashboard$/);

  // Laporan terbuka (server: /laporan/* kini owner/admin/finance).
  await page.goto("/laporan");
  await expect(page.getByText(/gagal dimuat/i)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Laporan" })).toBeVisible();

  // Bahan Baku: tombol tambah bahan ada (finance mengelola master bahan).
  await page.goto("/bahan");
  await expect(page).toHaveURL(/\/bahan$/);
  await expect(page.getByRole("button", { name: /Tambah Bahan Baku/ })).toBeVisible();
  // Kategori bahan tetap urusan owner/admin (server menolak tulis finance).
  // Sejak tahap 3 Kategori tinggal di menu "Lainnya" — buka dulu, atau
  // hitungan nol di bawah benar untuk SEMUA peran dan tak menguji apa pun.
  await page.getByTestId("menu-lainnya-tombol").click();
  await expect(page.getByRole("menuitem", { name: /Export CSV/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Kategori/ })).toHaveCount(0);
});
