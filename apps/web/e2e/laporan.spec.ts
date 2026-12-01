import { expect, test, type Page } from "@playwright/test";
import { BASE, hariBerdata, hariWIB, masukLewatSesi, OWNER_EMAIL, OWNER_PASS, pilihHariLaporan, sesiApi } from "./util";
import { rentangPeriode } from "../src/lib/periode";

/**
 * LAPORAN DI BROWSER MENAMPILKAN ANGKA YANG SAMA DENGAN SERVERNYA.
 *
 * §286 `verify-api.sh` membandingkan kelima rute /laporan/* dengan angka yang
 * dihitung tangan. Spec ini menjaga langkah terakhirnya: kartu dan tabel di
 * layar menampilkan PERSIS angka balasan API untuk periode & cabang yang sama
 * — bukan angka yang dirakit ulang di klien. Pemetaan cakupan 2026-09-02
 * menemukan empat halaman laporan tak pernah disentuh satu uji pun, dan
 * pembacaan pertamanya menemukan satu rakitan yang salah: "sebelum refund,
 * omzetnya {omzet + total_refund}" (omzet kotor + nominal refund bersih).
 *
 * Datanya milik seed + verify-api yang berjalan sebelum suite ini di gerbang;
 * yang dijaga di sini kesetaraan layar ↔ API, bukan nilai mutlaknya. Karena
 * itu harinya juga bukan "hari ini" melainkan hari terakhir yang BERDATA
 * (`hariBerdata`) — lihat util.ts untuk run yang melintasi tengah malam WIB.
 */

type Laporan = {
  omzet: number;
  jumlah_transaksi: number;
  total_diskon: number;
  total_refund: number;
  jumlah_refund: number;
  omzet_sebelum_refund: number;
  total_hpp: number;
  estimasi_profit: number;
  pb1_terkumpul: number;
  per_jam: { jam: number; jumlah: number; omzet: number }[];
};

/** Angka dari teks "Rp 48.000" / "1.284" → 48000 / 1284 (tanda minus dihormati). */
function angka(teks: string): number {
  const m = teks.replace(/\s/g, "").match(/-?[\d.]+/);
  if (!m) throw new Error(`tak ada angka di "${teks}"`);
  return Number(m[0].replace(/\./g, "").replace(/^-/, "-"));
}

/**
 * Label StatCard: div kapital kecil (`uppercase`) yang teksnya PERSIS `label`.
 * `getByText("Omzet")` saja mengenai 4 elemen (kartu, judul tabel, kaki tabel).
 */
function labelKartu(page: Page, label: string) {
  return page.locator("div.uppercase", { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }).first();
}

/** Nilai StatCard: div tepat sesudah labelnya. */
async function nilaiKartu(page: Page, label: string): Promise<number> {
  return angka(await labelKartu(page, label).locator("xpath=following-sibling::div[1]").innerText());
}

test.describe("laporan di browser = balasan API", () => {
  test("kartu penjualan, grafik per jam, dan keterangan refund memakai angka server", async ({
    page,
    request,
  }) => {
    // Sesi lewat API (tersimpan per email di util) — bukan lewat layar login:
    // `POST /auth/login` dibatasi 10 per 5 menit per (IP+email), dan pada jalan
    // pertama spec ini jatahnya habis lalu menyamar jadi "masih di /login".
    const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
    const { hari, balasan: lap } = await hariBerdata<Laporan>(
      request,
      token,
      "/laporan",
      (l) => l.jumlah_transaksi > 0,
    );

    await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
    await page.goto("/laporan");
    await pilihHariLaporan(page, "/laporan", hari);
    await expect(labelKartu(page, "Omzet")).toBeVisible();

    expect(await nilaiKartu(page, "Omzet")).toBe(Math.round(lap.omzet));
    expect(await nilaiKartu(page, "Transaksi")).toBe(lap.jumlah_transaksi);
    expect(await nilaiKartu(page, "Diskon Diberikan")).toBe(Math.round(lap.total_diskon));
    expect(await nilaiKartu(page, "HPP Terpakai")).toBe(Math.round(lap.total_hpp));
    expect(await nilaiKartu(page, "Estimasi Profit")).toBe(Math.round(lap.estimasi_profit));
    expect(await nilaiKartu(page, "PB1 Terkumpul")).toBe(Math.round(lap.pb1_terkumpul));

    // Kaki tabel per-jam: Σ batang = kartu (server menjamin; layar cuma mencetak).
    // Tabel per-jam terlipat di <details>; "Transaksi per Jam" ada dua (judul
    // dan ringkasan lipatannya), jadi yang dibuka adalah ringkasan <details>-nya.
    const lipatan = page.locator("details", { hasText: /Total/ }).first();
    await lipatan.locator("summary").click();
    const kaki = lipatan.locator("tfoot tr").last();
    const selKaki = await kaki.locator("td").allInnerTexts();
    expect(angka(selKaki[1])).toBe(lap.per_jam.reduce((a, d) => a + d.jumlah, 0));
    expect(angka(selKaki[2])).toBe(Math.round(lap.per_jam.reduce((a, d) => a + d.omzet, 0)));

    // Keterangan refund — angka "sebelum refund" milik server, bukan rakitan
    // omzet + total_refund (yang salah karena satuannya berbeda).
    if (lap.total_refund > 0) {
      const ket = page.getByText(/sebelum refund, omzetnya/);
      await expect(ket).toBeVisible();
      const teks = await ket.innerText();
      const m = teks.match(/sebelum refund, omzetnya\s*Rp\s*([\d.]+)/);
      expect(m, `kalimat refund memuat angkanya: ${teks}`).toBeTruthy();
      expect(Number(m![1].replace(/\./g, ""))).toBe(Math.round(lap.omzet_sebelum_refund));
    }
  });

  test("tab Menu Terlaris, Pembelian, dan Lama Pesanan menampilkan angka server", async ({
    page,
    request,
  }) => {
    const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
    const h = { Authorization: `Bearer ${token}` };
    // Hari menu-laris & pembelian = hari terakhir ber-TRANSAKSI. Lama Pesanan
    // dicari sendiri: sajian bertanda selesai bisa absen di hari yang punya
    // penjualan (mis. penjualan kasir e2e yang tak pernah lewat Papan Pesanan),
    // dan halamannya hanya merender tabel "Per menu" bila `jumlah > 0`.
    const { hari } = await hariBerdata<{ jumlah_transaksi: number }>(
      request,
      token,
      "/laporan",
      (l) => l.jumlah_transaksi > 0,
    );
    const q = `dari=${hari}&sampai=${hari}&branch_id=all`;
    const laris = (await (await request.get(`${BASE}/api/laporan/menu-laris?${q}`, { headers: h })).json()) as {
      total_qty: number;
      items: { nama: string; qty_total: number }[];
    };
    const beli = (await (await request.get(`${BASE}/api/laporan/pembelian?${q}`, { headers: h })).json()) as {
      total_pengeluaran: number;
      jumlah_faktur: number;
      jumlah_item: number;
    };
    const { hari: hariDurasi, balasan: durasi } = await hariBerdata<{ jumlah: number; riwayat: unknown[] }>(
      request,
      token,
      "/laporan/durasi-pesanan",
      (d) => d.jumlah > 0,
    );

    await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
    await page.goto("/laporan/menu-laris");
    await pilihHariLaporan(page, "/laporan/menu-laris", hari);
    await expect(page.getByText("Total porsi")).toBeVisible();
    if (laris.items.length > 0) {
      // Baris teratas = item pertama balasan, dengan porsinya.
      const teratas = page.getByText(laris.items[0].nama, { exact: true }).first();
      await expect(teratas).toBeVisible();
      await expect(page.getByText(`${new Intl.NumberFormat("id-ID").format(laris.items[0].qty_total)} porsi`).first()).toBeVisible();
    }

    // Add-on terlaris & keterangan isi paket selalu tampil (2026-12-01).
    await expect(page.getByTestId("addon-laris")).toBeVisible();

    await page.goto("/laporan/pembelian");
    await pilihHariLaporan(page, "/laporan/pembelian", hari);
    await expect(labelKartu(page, "Total Pengeluaran")).toBeVisible();
    expect(await nilaiKartu(page, "Total Pengeluaran")).toBe(Math.round(beli.total_pengeluaran));
    expect(await nilaiKartu(page, "Jumlah Faktur")).toBe(beli.jumlah_faktur);
    expect(await nilaiKartu(page, "Jumlah Baris Bahan")).toBe(beli.jumlah_item);

    await page.goto("/laporan/durasi-pesanan");
    await pilihHariLaporan(page, "/laporan/durasi-pesanan", hariDurasi);
    await expect(page.getByText("Per menu")).toBeVisible();
    // "menampilkan N dari M" — N = panjang riwayat yang dikirim, M = jumlah.
    await expect(page.getByText(String(durasi.riwayat.length), { exact: true }).first()).toBeVisible();
  });

  test("dropdown periode mengisi tanggalnya, angkanya = API, dan periodenya terbawa antar tab", async ({ page, request }) => {
    // Rumus kalendernya dipaku `periode-laporan.test.ts`; yang dijaga di sini
    // SAMBUNGANNYA: pilihan → kedua input → permintaan → kartu.
    const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
    await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
    await page.goto("/laporan");

    const periode = page.getByLabel("Periode");
    const tgl = page.locator('input[type="date"]');
    await expect(periode).toHaveValue("hari-ini");

    const r = rentangPeriode("bulan-lalu", hariWIB());
    const balasan = page.waitForResponse(
      (x) => x.url().includes(`/api/laporan?dari=${r.dari}&sampai=${r.sampai}`) && x.ok(),
    );
    await periode.selectOption({ label: "Bulan lalu" });
    await balasan;
    await expect(tgl.nth(0)).toHaveValue(r.dari);
    await expect(tgl.nth(1)).toHaveValue(r.sampai);

    const api = await request.get(`${BASE}/api/laporan?dari=${r.dari}&sampai=${r.sampai}&branch_id=all`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const lap = (await api.json()) as Laporan;
    await expect(labelKartu(page, "Omzet")).toBeVisible();
    expect(await nilaiKartu(page, "Omzet")).toBe(Math.round(lap.omzet));
    expect(await nilaiKartu(page, "Transaksi")).toBe(lap.jumlah_transaksi);

    // PINDAH TAB → periodenya ikut. Tanpa itu, Menu Terlaris membuka HARI INI
    // dan dua angka dari dua periode berbeda berdiri di bawah judul yang sama.
    const larisBulanLalu = page.waitForResponse(
      (x) => x.url().includes(`/api/laporan/menu-laris?dari=${r.dari}&sampai=${r.sampai}`) && x.ok(),
    );
    await page.getByRole("link", { name: /Menu Terlaris/ }).click();
    await expect(page).toHaveURL(/\/laporan\/menu-laris\?periode=bulan-lalu$/);
    await larisBulanLalu;
    await expect(periode).toHaveValue("bulan-lalu");
    await expect(tgl.nth(0)).toHaveValue(r.dari);
    await expect(tgl.nth(1)).toHaveValue(r.sampai);

    // …dan selamat dari muat ulang.
    await page.reload();
    await expect(periode).toHaveValue("bulan-lalu");
    await expect(tgl.nth(0)).toHaveValue(r.dari);

    // Tanggal digeser tangan → rentangnya bukan lagi "Bulan lalu", dan
    // dropdown yang tetap berkata begitu akan berbohong.
    const geser = r.dari.slice(0, 8) + "05";
    await tgl.nth(0).fill(geser);
    await expect(periode).toHaveValue("");
    await expect(periode.locator("option:checked")).toHaveText("Pilih tanggal");

    // Rentang tangan juga terbawa — apa adanya, bukan dikembalikan ke nama.
    await page.getByRole("link", { name: /Pembelian/ }).click();
    await expect(page).toHaveURL(new RegExp(`/laporan/pembelian\\?dari=${geser}&sampai=${r.sampai}$`));
    await expect(tgl.nth(0)).toHaveValue(geser);
    await expect(tgl.nth(1)).toHaveValue(r.sampai);
    await expect(periode).toHaveValue("");
  });
});

/**
 * PENDAPATAN MAKANAN vs MINUMAN (permintaan pemilik 2026-11-12): dua kartu
 * dengan angka SERVER apa adanya, dan tabel item bisa disaring per jenis.
 */
test("laporan: pendapatan dipisah makanan & minuman", async ({ page, request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const lap = (await (
    await request.get(`${BASE}/api/laporan?branch_id=all`, { headers: { Authorization: `Bearer ${token}` } })
  ).json()) as { per_jenis: { jenis: string; omzet: number }[] };
  expect(lap.per_jenis.map((j) => j.jenis)).toEqual(["makanan", "minuman"]);

  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/laporan");
  const bagian = page.getByTestId("laporan-per-jenis");
  await expect(bagian).toBeVisible();
  await expect(bagian.getByTestId("jenis-makanan")).toContainText("Makanan");
  await expect(bagian.getByTestId("jenis-minuman")).toContainText("Minuman");
  // Saringan item: memilih Minuman hanya menyisakan baris 🥤 (atau kosong).
  await page.getByTestId("saring-item-minuman").click();
  const baris = page.locator("tbody tr").filter({ hasText: "🍛" });
  await expect(baris).toHaveCount(0);
});

/**
 * LAPORAN SELISIH PEMAKAIAN (permintaan pemilik 2026-12-01): resep vs nyata.
 * Data dibuat verify-api §335 (kuah +20%, seledri −80%) pada hari ini.
 */
test("laporan selisih pemakaian: angka server, status, dan saran resep", async ({ page, request }) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const lap = (await (
    await request.get(`${BASE}/api/laporan/selisih-pemakaian?branch_id=all`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  ).json()) as { jumlah_lewat_ambang: number; rows: { nama: string; status: string; saran: unknown[] }[] };

  await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
  await page.goto("/laporan/selisih-pemakaian");
  await expect(page.getByTestId("jumlah-lewat-ambang")).toHaveText(`${lap.jumlah_lewat_ambang} bahan`);
  await expect(page.getByTestId("baris-selisih")).toHaveCount(lap.rows.length);
  const denganSaran = lap.rows.find((r) => r.saran.length > 0);
  if (denganSaran) {
    const baris = page.getByTestId("baris-selisih").filter({ hasText: denganSaran.nama });
    await baris.getByTestId("tombol-saran").click();
    await expect(page.getByTestId("saran-resep")).toContainText("→");
    await expect(page.getByTestId("saran-resep").getByRole("link", { name: /Ubah resep/ }).first()).toBeVisible();
  }
});
