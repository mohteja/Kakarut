import { expect, test } from "@playwright/test";
import { BASE, KASIR_EMAIL, KASIR_PASS, kosongkanMeja, masukLewatSesi, OWNER_EMAIL, OWNER_PASS, pastikanShiftTerbuka, pilihMeja, sesiApi, IZIN_BATAL } from "./util";

/**
 * PAPAN DENAH + KASIR & TAKE AWAY (permintaan pemilik 2026-11-11):
 * - papan Pesanan Masuk mengikuti denah meja & ruangan;
 * - meja take away wajib satu ("Kasir & Take Away") dan menampung BANYAK
 *   pesanan sekaligus, masing-masing bernomor antrean TA-n.
 */
type Meja = { id: string; nama: string; tipe: string };
type Menu = { id: string };
type Bill = { id: string; meja_id: string; customer_nama: string | null; nomor_antrean: number | null };

async function duaBillTakeAway(request: import("@playwright/test").APIRequestContext) {
  const { token } = await sesiApi(request, KASIR_EMAIL, KASIR_PASS);
  const h = { Authorization: `Bearer ${token}` };
  const meja = (await (await request.get(`${BASE}/api/meja`, { headers: h })).json()) as Meja[];
  const ta = meja.find((m) => m.tipe === "takeaway")!;
  expect(ta.nama).toBe("Kasir & Take Away");
  const menu = ((await (await request.get(`${BASE}/api/menu`, { headers: h })).json()) as Menu[])[0];
  const ids: string[] = [];
  for (const nama of ["Tamu A e2e", "Tamu B e2e"]) {
    const r = await request.post(`${BASE}/api/open-bill`, {
      headers: h,
      data: { meja_id: ta.id, customer_nama: nama, items: [{ menu_id: menu.id, qty: 1 }] },
    });
    expect(r.ok(), `premis: bill take away ${nama} tersimpan`).toBeTruthy();
    ids.push(((await r.json()) as { id: string }).id);
  }
  return { h, ids };
}

test("papan denah: Kasir & Take Away menumpuk pesanan bernomor antrean", async ({ page, request }) => {
  const { h, ids } = await duaBillTakeAway(request);
  try {
    await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
    await page.goto("/pesanan");
    await expect(page.getByTestId("denah-pesanan")).toBeVisible();
    const kasir = page.getByTestId("denah-kasir-take-away");
    await expect(kasir).toContainText("Kasir & Take Away");
    const chipA = kasir.getByTestId("chip-antrean").filter({ hasText: "Tamu A e2e" });
    const chipB = kasir.getByTestId("chip-antrean").filter({ hasText: "Tamu B e2e" });
    await expect(chipA).toContainText(/TA-\d+/);
    await expect(chipB).toContainText(/TA-\d+/);
    await chipA.click();
    await expect(page.getByRole("button", { name: "Riwayat" })).toBeVisible();
  } finally {
    for (const id of ids) await request.delete(`${BASE}/api/open-bill/${id}`, { headers: h, data: IZIN_BATAL });
  }
});

test("kasir: pilih Kasir & Take Away → daftar pesanan take away + pesanan baru", async ({ page, request }) => {
  const { h, ids } = await duaBillTakeAway(request);
  try {
    await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
    await page.goto("/kasir");
    await pastikanShiftTerbuka(page);
    await pilihMeja(page, "Kasir & Take Away");
    const daftar = page.getByTestId("daftar-take-away");
    await expect(daftar.getByRole("button", { name: /TA-\d+ · Tamu A e2e/ })).toBeVisible();
    await expect(daftar.getByRole("button", { name: /TA-\d+ · Tamu B e2e/ })).toBeVisible();
    // Pesanan baru: modal tertutup, keranjang kosong siap diisi.
    await page.getByTestId("take-away-baru").click();
    await expect(daftar).toHaveCount(0);
  } finally {
    for (const id of ids) await request.delete(`${BASE}/api/open-bill/${id}`, { headers: h, data: IZIN_BATAL });
  }
});

/**
 * Sampai 2026-12-25 layar ini menahan pesanan bawa pulang KEDUA dengan "Kasir &
 * Take Away sudah punya bill berjalan", padahal server dan aplikasi ponselnya
 * menerima. Kasir hanya bisa menyimpan satu tamu bawa pulang pada satu waktu.
 */
test("kasir: beberapa pesanan bawa pulang disimpan berturut-turut, masing-masing bernomor sendiri", async ({ page, request }) => {
  const { token } = await sesiApi(request, KASIR_EMAIL, KASIR_PASS);
  const h = { Authorization: `Bearer ${token}` };
  const TAMU = ["Tamu C e2e", "Tamu D e2e", "Tamu E e2e"];
  const milikTes = async () =>
    ((await (await request.get(`${BASE}/api/open-bill`, { headers: h })).json()) as Bill[])
      .filter((b) => TAMU.includes(b.customer_nama ?? ""));
  try {
    await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
    await page.goto("/kasir");
    await pastikanShiftTerbuka(page);
    for (const [i, tamu] of TAMU.entries()) {
      await pilihMeja(page, "Kasir & Take Away");
      if (i > 0) await page.getByTestId("take-away-baru").click();
      await page.getByRole("button", { name: "Paket Premium" }).click();
      await page.getByRole("button", { name: /Premium Basooopa A/ }).click();
      await page.getByPlaceholder("Nama konsumen").fill(tamu);
      await page.getByRole("button", { name: "Open Bill", exact: true }).click();
      const sebutan = new RegExp(`TA-\\d+ · ${tamu}`);
      await expect(page.getByTestId("antrean-tersimpan")).toContainText(sebutan);
      // Kartunya sudah di daftar: pemilih meja berikutnya pasti melihatnya.
      await expect(page.getByRole("button", { name: sebutan })).toBeVisible();
    }
    const bill = await milikTes();
    expect(bill.map((b) => b.customer_nama).sort()).toEqual(TAMU);
    expect(new Set(bill.map((b) => b.nomor_antrean)).size).toBe(TAMU.length);
  } finally {
    for (const b of await milikTes()) {
      await request.delete(`${BASE}/api/open-bill/${b.id}`, { headers: h, data: IZIN_BATAL });
    }
  }
});

/** Pasangannya: yang dibebaskan hanya bawa pulang. */
test("kasir: meja dine-in yang punya bill tetap menahan bill kedua", async ({ page, request }) => {
  const { token } = await sesiApi(request, KASIR_EMAIL, KASIR_PASS);
  const h = { Authorization: `Bearer ${token}` };
  const meja = (await (await request.get(`${BASE}/api/meja`, { headers: h })).json()) as Meja[];
  const menu = ((await (await request.get(`${BASE}/api/menu`, { headers: h })).json()) as Menu[])[0];
  const isi = meja.find((m) => m.nama === "Meja 4")!;
  const billDiSana = async () =>
    ((await (await request.get(`${BASE}/api/open-bill`, { headers: h })).json()) as Bill[])
      .filter((b) => b.meja_id === isi.id);
  const beres = async () => {
    for (const b of await billDiSana()) {
      await request.delete(`${BASE}/api/open-bill/${b.id}`, { headers: h, data: IZIN_BATAL });
    }
    for (const nama of ["Meja 3", "Meja 4"]) await kosongkanMeja(request, token, nama);
  };
  await beres();
  try {
    const r = await request.post(`${BASE}/api/open-bill`, {
      headers: h, data: { meja_id: isi.id, items: [{ menu_id: menu.id, qty: 1 }] },
    });
    expect(r.status(), "PREMIS: Meja 4 sudah punya bill").toBe(201);

    await masukLewatSesi(page, request, KASIR_EMAIL, KASIR_PASS);
    await page.goto("/kasir");
    await pastikanShiftTerbuka(page);
    await pilihMeja(page, "Meja 3");
    await page.getByRole("button", { name: "Paket Premium" }).click();
    await page.getByRole("button", { name: /Premium Basooopa A/ }).click();
    // Pesanan yang sudah terisi dibawa ke meja yang ternyata terpakai.
    await page.getByRole("button", { name: /^Meja\s*Meja 3/ }).click();
    await page.getByRole("button", { name: /Bawa pesanan ini ke meja baru/ }).click();
    // Bukan `pilihMeja`: di belakang modalnya ada kartu bill "Meja 4" juga.
    await page.getByTestId("meja-pilih").filter({ hasText: "Meja 4" }).click();
    const modal = page.getByRole("heading", { name: "Meja 4 sudah punya bill berjalan" });
    await expect(modal).toBeVisible();
    await page.getByText("Tutup", { exact: true }).click();
    await expect(modal).toHaveCount(0);

    await page.getByRole("button", { name: "Open Bill", exact: true }).click();
    await expect(modal).toBeVisible();
    expect(await billDiSana()).toHaveLength(1);
  } finally {
    await beres();
  }
});
