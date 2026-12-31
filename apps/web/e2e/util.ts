/**
 * Perkakas bersama untuk uji end-to-end.
 *
 * SATU RUMAH, bukan disalin per berkas. Ketiga spec di sini memerlukan
 * prasyarat yang SAMA (absen masuk, shift terbuka, meja bebas), dan prasyarat
 * itu bertambah seiring produknya. Saat `pos.spec.ts` diperbaiki, ketiga
 * salinan `login()` yang ada ternyata sudah usang dengan cara yang sama —
 * persis bentuk cacat yang dijaga `konsep-satu-rumah.test.ts` di sisi server.
 */
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

export const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
export const KASIR_EMAIL = process.env.E2E_KASIR_EMAIL ?? "kasir@basooopa.id";
export const KASIR_PASS = process.env.E2E_KASIR_PASS ?? "Kasir123!";
export const OWNER_EMAIL = process.env.E2E_OWNER_EMAIL ?? "terahokiindonesia@gmail.com";
export const OWNER_PASS = process.env.E2E_OWNER_PASS ?? "Basooopa123!";
export const SA_EMAIL = process.env.E2E_SA_EMAIL ?? "superadmin@kakarut.id";
export const SA_PASS = process.env.E2E_SA_PASS ?? "SuperAdmin123!";

/**
 * Tempat `globalSetup` menaruh sesi yang sudah dibeli sekali untuk seluruh
 * suite. Dibaca `sesiApi` sebelum ia menyentuh jaringan.
 */
export const BERKAS_SESI =
  process.env.E2E_SESI_FILE ?? new URL("../test-results/.sesi-e2e.json", import.meta.url).pathname;

/**
 * Sidebar dikelompokkan (`NavGrup`), dan sebagian kelompok terlipat bawaannya
 * (Menu & Bahan di Kantor, Karyawan, Pengaturan, Absen & Profil owner/admin).
 * Tautan di dalam kelompok terlipat ADA di DOM tapi tak terlihat — buka dulu.
 * `id` = akhiran `data-testid="nav-grup-<id>"`.
 */
export async function bukaGrupNav(page: Page, id: string) {
  const tombol = page.getByTestId(`nav-grup-${id}`).getByRole("button").first();
  await tombol.waitFor({ state: "visible", timeout: 10_000 });
  if ((await tombol.getAttribute("aria-expanded")) !== "true") await tombol.click();
}

export async function login(page: Page, email: string, pass: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  // `exact`, dan itu bukan kerapian: tombol "Tampilkan password" di dalam
  // medannya juga bernama-aksesibel mengandung kata "password", jadi pencarian
  // substring (bawaan `getByLabel`) memulangkan DUA elemen dan seluruh spec
  // yang memakai pembantu ini mati dengan "strict mode violation" — kegagalan
  // yang menuduh spec-nya padahal yang berubah komponennya.
  await page.getByLabel("Password", { exact: true }).fill(pass);
  await page.getByRole("button", { name: "Masuk" }).click();
}

/**
 * "Apakah elemen ini muncul?" — DITUNGGU, bukan ditembak sekejap.
 *
 * `isVisible()` memulangkan jawaban SEKARANG JUGA. Dipakai tepat setelah
 * navigasi atau sebuah mutasi, ia hampir selalu memulangkan false — bukan
 * karena elemennya tak akan muncul, melainkan karena ia belum sempat. Cabang
 * "kalau belum ada, klik tombolnya" lalu berjalan salah dan kliknya mengenai
 * overlay yang justru sedang muncul. Dua kali menggigit saat berkas ini
 * ditulis, di dua langkah berbeda.
 */
export async function tampak(l: Locator, ms = 5000) {
  return l
    .waitFor({ state: "visible", timeout: ms })
    .then(() => true)
    .catch(() => false);
}

/**
 * Token API, DISIMPAN per email selama satu jalan.
 *
 * KENAPA DISIMPAN, dan ini bukan optimasi. `POST /auth/login` dibatasi
 * 10 percobaan per 5 menit per (IP + email) — penjaga tebak-password yang
 * memang harus ada. Tiap spec memakai dua login untuk akun yang sama (satu
 * lewat API untuk menyiapkan absen, satu lewat layar), jadi tanpa penyimpanan
 * ini jalan ketiga berturut-turut MENTOK kuota dan seluruh suite memerah
 * karena alasan yang sama sekali bukan kode.
 *
 * Terukur saat berkas ini ditulis: jalan 1 lolos 5/5, jalan 2 lolos 4/5,
 * jalan 3 lolos 3/5 — makin lama makin merah tanpa satu baris pun berubah.
 */
/**
 * Muat sesi yang sudah dibeli `globalSetup`, sekali per proses worker.
 *
 * Cache modul di bawah mati bersama worker-nya, dan Playwright MENYALAKAN
 * ULANG worker tiap kali sebuah test gagal — jadi tanpa berkas ini satu
 * kegagalan membuat tiap berkas spec sesudahnya membayar login lagi sampai
 * kuotanya habis. Berkasnya hidup di luar proses, jadi ia selamat.
 */
let sudahMuatBerkas = false;
function muatSesiBerkas() {
  if (sudahMuatBerkas) return;
  sudahMuatBerkas = true;
  try {
    const isi = JSON.parse(readFileSync(BERKAS_SESI, "utf8")) as Record<
      string,
      { token: string; user: unknown }
    >;
    for (const [email, sesi] of Object.entries(isi)) {
      if (!sesiTersimpan.has(email)) sesiTersimpan.set(email, sesi);
    }
  } catch {
    // Tak ada berkasnya (dijalankan tanpa globalSetup, mis. satu spec lewat
    // `--grep`): jatuh ke jalur login biasa. Bukan galat.
  }
}

export async function sesiApi(request: APIRequestContext, email: string, pass: string) {
  muatSesiBerkas();
  const tersimpan = sesiTersimpan.get(email);
  if (tersimpan) return tersimpan;
  const masuk = await request.post(`${BASE}/api/auth/login`, { data: { email, password: pass } });
  if (masuk.status() === 429) {
    throw new Error(
      `KUOTA LOGIN HABIS untuk ${email} — /auth/login dibatasi 10 per 5 menit per (IP+email). ` +
        "INI BUKAN BUG KODE: tunggu beberapa menit, atau jalankan suite ini terhadap server yang baru dinyalakan.",
    );
  }
  expect(masuk.ok(), `login API (status ${masuk.status()})`).toBeTruthy();
  // Badan login SUDAH berbentuk `AuthState` yang disimpan web di
  // `localStorage["kakarut.auth"]` — tak perlu disusun ulang dari /profil.
  const sesi = (await masuk.json()) as { token: string; user: unknown };
  sesiTersimpan.set(email, sesi);
  return sesi;
}

/**
 * Absen masuk lewat API — syarat `POST /shift/buka` (400 "Absen masuk dulu
 * sebelum buka kasir" tanpa ini).
 *
 * Lewat API, bukan lewat layar, karena layar absen menuntut FOTO SWAFOTO dan
 * berada di dalam radius titik cabang — dua hal yang tak bisa dipalsukan
 * browser tanpa menumpulkan penjaganya. Yang diuji spec-spec ini alur JUALAN;
 * absen punya asersinya sendiri di verify-api.
 */
const sesiTersimpan = new Map<string, { token: string; user: unknown }>();

/**
 * PASTIKAN HADIR — dan namanya sengaja tak lagi "absen masuk", sebab itulah
 * kekeliruan yang membuat fungsi ini salah selama ini.
 *
 * `POST /absensi/saya` adalah **TOGGLE**, bukan "pastikan masuk": ia mencatat
 * KEBALIKAN dari cap terakhir. Versi lama menembaknya tanpa melihat keadaan
 * dan menerima 201/409 sebagai "beres" — jadi pada kasir yang SUDAH hadir ia
 * justru MEMULANGKANNYA, dan `POST /shift/buka` sesudahnya ditolak "Absen
 * masuk dulu". Yang terlihat di spec: judul "Kasir Belum Dibuka" tak pernah
 * hilang, di layar yang tak ada hubungannya dengan absen.
 *
 * verify-api sudah membayar pelajaran ini (lihat `pastikanHadir` di
 * `scripts/verify-api.sh` dan §188 yang melahirkannya) dan menuliskannya
 * panjang lebar — lalu pintu e2e-nya dibiarkan terbuka. Ia tak pernah menggigit
 * karena keadaan sisa KEBETULAN selalu "belum hadir"; begitu verify-api
 * tumbuh dan meninggalkan kasir dalam keadaan `keluar`, ia menggigit.
 *
 * Yang dibaca `GET /absensi/status`, bukan `.tipe` dari toggle-nya: status itu
 * memanggil `sedangHadir`, fungsi yang SAMA PERSIS dengan gerbang
 * `POST /shift/buka`. Selama keduanya satu sumber, jawabannya tak bisa
 * menyimpang.
 */
export async function absenMasuk(request: APIRequestContext, email: string, pass: string) {
  const { token } = await sesiApi(request, email, pass);
  const h = { Authorization: `Bearer ${token}` };
  const hadir = async () => {
    const r = await request.get(`${BASE}/api/absensi/status`, { headers: h });
    return ((await r.json()) as { hadir?: boolean }).hadir === true;
  };
  if (!(await hadir())) {
    await request.post(`${BASE}/api/absensi/saya`, {
      headers: h,
      data: { foto_url: "https://example.com/e2e-absen.jpg" },
    });
  }
  expect(await hadir(), `${email} tidak berhasil dibuat HADIR — /shift/buka pasti ditolak`).toBe(
    true,
  );
  return token;
}

/**
 * Kosongkan meja uji supaya jalan KEDUA tidak gagal oleh sisa jalan pertama.
 *
 * Sesudah dibayar, meja dine-in tetap `isi` dengan `lunas_masih_duduk: true` —
 * tamunya sudah bayar tapi belum beranjak. Itu perilaku POS yang benar, bukan
 * kebocoran: mejanya baru bebas setelah dibereskan. Tanpa langkah ini, uji
 * hanya lulus di basis data yang baru di-seed, dan merahnya di jalan kedua tak
 * mengatakan apa pun tentang kodenya.
 */
export async function kosongkanMeja(request: APIRequestContext, token: string, nama: string) {
  const st = await request.get(`${BASE}/api/meja/status`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const baris = ((await st.json()) as { meja_id: string; nama: string; status: string }[]).find(
    (m) => m.nama === nama,
  );
  if (!baris || baris.status === "kosong") return;
  await request.post(`${BASE}/api/meja/${baris.meja_id}/kosongkan`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { paksa: true },
  });
}

/**
 * Kartu "Kasir & Take Away" di denah papan, ditaruh di tempat lapang selama
 * satu tes. Yang dipulangkan: cara mengembalikannya.
 *
 * verify-api menyebar semua meja, dan kartu ini mendarat di tepi kiri denah.
 * Isinya pesanan bawa pulang dari semua spec sebelumnya, jadi ia melebar ke
 * luar denah dan sebagian nomor antreannya terpotong atau tertutup meja lain.
 * Yang terpotong bergantung pada banyaknya sisa pesanan dan lebar huruf
 * mesinnya: hijau di Mac, merah di CI (2026-12-26).
 */
export async function lapangkanTakeAway(request: APIRequestContext) {
  const { token } = await sesiApi(request, KASIR_EMAIL, KASIR_PASS);
  const headers = { Authorization: `Bearer ${token}` };
  type Letak = { id: string; tipe: string; pos_x: number; pos_y: number };
  const taruh = async ({ id, pos_x, pos_y }: Letak) => {
    const r = await request.put(`${BASE}/api/meja/tata-letak`, { headers, data: { items: [{ id, pos_x, pos_y }] } });
    expect(r.ok(), "premis: letak meja take away tersimpan").toBeTruthy();
  };
  const semua = (await (await request.get(`${BASE}/api/meja`, { headers })).json()) as Letak[];
  const semula = semua.find((m) => m.tipe === "takeaway")!;
  await taruh({ ...semula, pos_x: 60, pos_y: 60 });
  return () => taruh(semula);
}

/**
 * Masuk dengan MENANAM SESI, bukan lewat layar login.
 *
 * `POST /auth/login` dibatasi 10 per 5 menit per (IP + email). Spec yang tidak
 * sedang menguji layar login tak perlu memakai jatah itu: sesi web disimpan di
 * `localStorage["kakarut.auth"]` (lihat `AUTH_STORAGE_KEY` di lib/api.ts), dan
 * tokennya sudah ada di tangan dari setup API yang tersimpan.
 *
 * `pos.spec.ts` sengaja TETAP memakai layar login — di sanalah login memang
 * bagian dari yang diuji. Yang dihemat hanya spec yang menumpang lewat.
 */
export async function masukLewatSesi(
  page: Page,
  request: APIRequestContext,
  email: string,
  pass: string,
) {
  /*
   * SESINYA DIAMBIL APA ADANYA DARI BALASAN LOGIN, bukan disusun ulang dari
   * `/profil` — dan `sesiApi` di atas sudah menuliskan alasannya:
   * *"Badan login SUDAH berbentuk `AuthState` … tak perlu disusun ulang dari
   * /profil."* Versi pertama fungsi ini menyusunnya ulang, dan kedua bentuk
   * itu TIDAK sama:
   *
   *   login  → { sub, email, nama, role, company_id, branch_id, is_super_admin }
   *   profil → { email, nama, role, cabang, employee_code }
   *
   * Sesi tanpa `company_id`/`branch_id`/`sub` cukup untuk halaman kasir —
   * yang kebetulan satu-satunya yang dikunjungi spec lama — dan DIAM-DIAM
   * gagal untuk halaman bergerbang peran: `/pengaturan/meja` memantulkan
   * pengunjungnya ke `/dashboard`, jadi premis "layarnya terbuka" runtuh
   * tanpa satu galat pun. Terukur saat spec mutasi ditulis: `getByText(nama)`
   * tak pernah menemukan apa pun, dan yang salah bukan pemilihnya melainkan
   * halaman yang tak pernah terbuka.
   */
  const sesi = await sesiApi(request, email, pass);
  await page.addInitScript(
    ([kunci, isi]) => window.localStorage.setItem(kunci as string, isi as string),
    ["kakarut.auth", JSON.stringify(sesi)] as const,
  );
  await page.goto("/");
}

/** Buka shift bila memang belum terbuka (shift adalah keadaan yang bertahan). */
export async function pastikanShiftTerbuka(page: Page) {
  const belumDibuka = page.getByRole("heading", { name: "Kasir Belum Dibuka" });
  if (await tampak(belumDibuka)) {
    await page.getByPlaceholder("mis. 200000").fill("200000");
    await page.getByRole("button", { name: /Buka Kasir/ }).click();
  }
  await expect(belumDibuka).toHaveCount(0);
}

/** Pilih meja bernama `nama` (modal muncul sendiri bila belum ada meja terpilih). */
export async function pilihMeja(page: Page, nama: string) {
  const modal = page.getByRole("heading", { name: "Pilih Meja" });
  if (!(await tampak(modal))) {
    await page.getByRole("button", { name: /Pilih meja/ }).first().click();
  }
  await expect(modal).toBeVisible();
  await page.getByPlaceholder(/Cari meja/).fill(nama.replace(/\D+/g, ""));
  await page.getByRole("button", { name: new RegExp(nama) }).click();
  // DITUNGGU sampai modalnya benar-benar tutup: selama overlay masih terpasang
  // ia mencegat klik berikutnya, dan yang terlihat cuma "tombol X tak ditemukan"
  // di langkah setelahnya — jauh dari sebabnya.
  await expect(modal).toHaveCount(0);
}

/** Tanggal kalender WIB "YYYY-MM-DD" — rumus yang sama dengan `hariIniWIB` web. */
export function hariWIB(t = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(t);
}

/**
 * HARI TERAKHIR YANG PUNYA DATA — bukan "hari ini".
 *
 * Spec laporan memakai data yang ditinggalkan verify-api, dan versi pertamanya
 * menganggap data itu selalu bertanggal HARI INI (WIB). Anggapan itu runtuh
 * begitu verify-api dan Playwright dipisah tengah malam WIB (17.00 UTC): run
 * CI yang kebetulan melintasinya, atau suite yang dijalankan ulang besok
 * paginya terhadap basis data yang sama. Terukur: verify-api 11 Okt, e2e
 * 12 Okt 08.05 WIB → laporan "hari ini" kosong dan tiga test merah oleh
 * PREMIS-nya sendiri, tanpa satu baris kode pun salah.
 *
 * Yang dijaga spec-spec itu kesetaraan layar ↔ API pada periode yang SAMA,
 * bukan periode tertentu — jadi hari mana pun yang berdata sama sahnya. Mundur
 * dari hari ini paling jauh `batasHari`; jalan normal berhenti di langkah
 * pertama. Tak ketemu → galat yang menyebut sebabnya, bukan angka nol.
 */
export async function hariBerdata<T>(
  request: APIRequestContext,
  token: string,
  rute: string,
  berdata: (balasan: T) => boolean,
  batasHari = 14,
): Promise<{ hari: string; balasan: T }> {
  const sekarang = Date.now();
  for (let mundur = 0; mundur < batasHari; mundur++) {
    const hari = hariWIB(new Date(sekarang - mundur * 86_400_000));
    const r = await request.get(`${BASE}/api${rute}?dari=${hari}&sampai=${hari}&branch_id=all`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(r.ok(), `GET ${rute} ${hari} (status ${r.status()})`).toBeTruthy();
    const balasan = (await r.json()) as T;
    if (berdata(balasan)) return { hari, balasan };
  }
  throw new Error(
    `PREMIS: ${rute} kosong di ${batasHari} hari terakhir — jalankan verify-api terhadap ` +
      "basis data ini sebelum suite e2e (urutan gerbang CI).",
  );
}

/**
 * Pilih SATU hari di halaman laporan lewat input tanggalnya — jalur orang.
 *
 * Halaman laporan dibuka pada hari ini; bila `hari` lain, kedua input diisi
 * dan yang DITUNGGU adalah balasan untuk rentang akhirnya. Tanpa penantian
 * itu asersi sesudahnya bisa membaca kartu dari rentang sebelumnya — angka
 * yang benar untuk periode yang salah, persis yang dijaga spec-nya.
 *
 * Dibandingkan dengan isi input, bukan dengan jam test: jam peramban dan jam
 * test bisa berselisih hari tepat di tengah malam.
 */
export async function pilihHariLaporan(page: Page, rute: string, hari: string) {
  const tgl = page.locator('input[type="date"]');
  await expect(tgl).toHaveCount(2);
  if ((await tgl.nth(0).inputValue()) === hari && (await tgl.nth(1).inputValue()) === hari) return;
  const balasan = page.waitForResponse(
    (r) => r.url().includes(`/api${rute}?dari=${hari}&sampai=${hari}`) && r.ok(),
  );
  // `dari` dulu: hari berdata tak pernah sesudah hari ini, jadi `dari` yang
  // baru selalu sah terhadap `max={sampai}` lama.
  await tgl.nth(0).fill(hari);
  await tgl.nth(1).fill(hari);
  await balasan;
}

/**
 * Pembatalan SEBELUM BAYAR (2026-12-03) wajib alasan + PIN owner/admin. PIN
 * owner diatur verify-api (`PIN_OWNER`) yang selalu jalan lebih dulu.
 */
export const IZIN_BATAL = {
  kategori: "salah_input",
  pin_owner: process.env.E2E_PIN_OWNER ?? "246810",
} as const;
