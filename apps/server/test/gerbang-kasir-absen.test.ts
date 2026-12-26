import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { absenTipeBerikutnya, sesiHadirTerbuka } from "@kakarut/shared";

/**
 * Penjaga GERBANG BUKA KASIR — tuduhan yang menciptakan syaratnya sendiri.
 *
 * Gerbang ini punya DUA bacaan, dan dulu hanya satu yang hati-hati:
 *
 *   shiftAktif       `=== null`, ketat. Bacaan gagal (`undefined`) TIDAK
 *                    memunculkan gerbang — kasir tak terkunci di tengah
 *                    antrean, dan server tetap menolak lewat 409
 *                    `kasir_belum_dibuka`. Ini benar; jangan diubah.
 *   absensiHariIni   `= []`, longgar. Bacaan gagal terbaca "belum absen".
 *
 * Yang kedua bukan sekadar label keliru. Kotak amber-nya menyuruh menekan
 * "Absen Sekarang", sementara cap absen BERGANTIAN — `absenTipeBerikutnya`
 * memulangkan `keluar` sesudah `masuk`. Jadi kasir yang SUDAH absen masuk lalu
 * menurut akan mencap KELUAR. Sejak itu `sedangHadir` benar-benar false, dan
 * `POST /shift/buka` menolaknya sungguhan dengan pesan yang tadi cuma
 * karangan layar. Tuduhannya menciptakan syaratnya sendiri, di awal shift,
 * dengan antrean menunggu.
 */
const baca = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

/**
 * SUMBER MENTAH, tanpa pembuang komentar — disengaja.
 *
 * Berkas ini memuat literal regex (`/\D/g`) dan potongan yang menyerupai
 * pembuka komentar, jadi pembuang komentar naif justru MEMAKAN kodenya: 26 KB
 * hilang dan penjaga di bawah hijau/merah karena alasan yang salah. Semua
 * pernyataan di sini berbentuk KODE atau teks layar yang tak muncul di
 * komentar, jadi menyaring tak diperlukan. Yang melarang (`not.toContain`)
 * dibatasi ke potongan di ANTARA dua penanda kode, bukan seluruh berkas.
 */
const KODE = baca("../../web/src/pages/kasir/KasirPage.tsx");

describe("premis: inilah yang membuat 'absen lagi' berbahaya", () => {
  it("cap absen BERGANTIAN — sesudah masuk yang berikutnya keluar", () => {
    expect(absenTipeBerikutnya("masuk")).toBe("keluar");
    expect(absenTipeBerikutnya("keluar")).toBe("masuk");
    expect(absenTipeBerikutnya(null)).toBe("masuk");
  });

  it("dan buka shift MEMANG menuntut sedang-hadir, jadi cap keluar mengunci beneran", () => {
    const shift = baca("../src/modules/shift/routes.ts");
    expect(shift).toMatch(/if \(!\(await sedangHadir\(/);
    expect(shift).toContain("Absen masuk dulu sebelum buka kasir");
  });

  it("`sedangHadir` menilai dari cap TERAKHIR — satu cap keluar membalik keadaannya", () => {
    // Aturannya kini `sesiHadirTerbuka` di @kakarut/shared (dipakai bersama
    // `catatAbsen`, supaya shift lewat tengah malam dinilai sama di kedua
    // jalur — lihat absen-lintas-tengah-malam.test.ts). Yang dijaga di sini
    // tetap premisnya: cap keluar mematikan keadaan hadir.
    const t = Date.parse("2026-08-20T04:00:00Z");
    const cap = (tipe: "masuk" | "keluar") => ({
      tipe,
      waktu_ms: Date.parse("2026-08-20T01:00:00Z"),
      tanggal: "2026-08-20",
    });
    expect(sesiHadirTerbuka(cap("masuk"), null, t)).not.toBeNull();
    expect(sesiHadirTerbuka(cap("keluar"), null, t)).toBeNull();
    // …dan rutenya memang memakai aturan itu, bukan salinan sendiri.
    const absensi = baca("../src/modules/absensi/routes.ts");
    expect(absensi).toMatch(/const buka = sesiHadirTerbuka\(/);
  });
});

describe("gerbang: gagal dibaca bukan 'belum absen'", () => {
  it("galat absensi diambil dari useQuery", () => {
    expect(KODE).toMatch(/data: statusAbsen, error: gagalAbsensi/);
  });

  it("dan 'sudah absen' adalah JAWABAN server, bukan kesimpulan dari daftar harian", () => {
    // Daftar `/absensi` dikurung satu tanggal kalender; sesi hadir tidak.
    // Menyimpulkan dari sana menuduh kasir shift malam pada pukul 00:30 —
    // cap masuknya bertanggal kemarin — lalu menyodorkan tombol yang justru
    // MENUTUP sesinya. Lihat absen-lintas-tengah-malam.test.ts.
    expect(KODE).toContain('api<StatusHadirDto>(`/absensi/status${branchQuery}`)');
    expect(KODE).toContain("const sudahAbsen = statusAbsen?.hadir === true;");
    expect(KODE).not.toContain("absensiHariIni.find(");
  });

  it("percabangan gagal MENDAHULUI 'sudah absen' dan 'belum absen'", () => {
    const iGagal = KODE.indexOf("{gagalAbsensi ? (");
    const iSudah = KODE.indexOf(") : sudahAbsen ? (");
    expect(iGagal, "percabangan gagal tak ditemukan").toBeGreaterThan(0);
    expect(iSudah).toBeGreaterThan(iGagal);
  });

  it("saat gagal, layarnya TIDAK menyuruh absen lagi", () => {
    const iGagal = KODE.indexOf("{gagalAbsensi ? (");
    const iSudah = KODE.indexOf(") : sudahAbsen ? (");
    const blokGagal = KODE.slice(iGagal, iSudah);
    expect(blokGagal).toContain("tidak terbaca");
    // Tombol "Absen Sekarang" tak boleh hidup di cabang ini.
    expect(blokGagal).not.toContain("Absen Sekarang");
    expect(blokGagal).not.toContain('to="/absen"');
  });

  it("dan justru memperingatkan bahwa cap berikutnya tercatat keluar", () => {
    expect(KODE).toContain("cap berikutnya justru tercatat");
  });

  it("jalur 'memang belum absen' tetap utuh — ini bukan penghapusan syarat", () => {
    expect(KODE).toContain("Anda belum absen masuk");
    expect(KODE).toContain("<Ikon i={HandIcon} /> Absen Sekarang");
  });
});

/**
 * "BELUM ABSEN" HANYA DARI JAWABAN YANG SEGAR (UAT 2026-12-24, temuan 6).
 *
 * Penjaga di atas menutup bacaan yang GAGAL. Dua bacaan lain masih sampai ke
 * kalimat yang sama:
 *
 *   BELUM TERJAWAB   `statusAbsen` undefined → "Anda belum absen masuk", lengkap
 *                    dengan tombolnya, selama jawabannya masih di jalan.
 *   SUDAH BASI       jawaban dari sebelum kasir pindah ke halaman Absen. Kuerinya
 *                    segar 10 detik (bawaan `main.tsx`), jadi kasir yang absen
 *                    lalu kembali dalam 10 detik TETAP dituduh belum absen, dan
 *                    layarnya tak pernah meralat diri. Terukur 25 Des: masih
 *                    menuduh 11,7 detik kemudian, dengan cap `masuk` di server.
 *
 * Kasir yang menurut menekan "Absen Sekarang" sekali lagi, dan tercatat pulang.
 */
describe("gerbang: 'belum absen' hanya dari jawaban yang segar", () => {
  const i = KODE.indexOf('queryKey: ["absensi-status", branchQuery]');
  const KUERI = KODE.slice(KODE.lastIndexOf("const {", i), KODE.indexOf("});", i));
  const iPeriksa = KODE.indexOf(") : !absenTerjawab ? (");

  it("simpanan dari kunjungan sebelumnya tidak dipercaya", () => {
    expect(KUERI).toContain("isFetchedAfterMount: absenTerjawab");
    // `refetchOnMount` tak cukup: kuerinya baru menyala sesudah `/shift/aktif`
    // menjawab, dan pada saat itu yang menentukan hanya basi-tidaknya.
    expect(KUERI).toContain("staleTime: 0");
  });

  it("dan ditanyakan ulang selagi gerbangnya terbuka: absennya bisa dicap dari HP", () => {
    expect(KUERI).toContain("refetchInterval: 30_000");
  });

  it("selama belum terjawab: tidak menuduh, tidak pula menyodorkan tombol absen", () => {
    const iSudah = KODE.indexOf(") : sudahAbsen ? (");
    expect(iPeriksa, "percabangan 'belum terjawab' tak ditemukan").toBeGreaterThan(KODE.indexOf("{gagalAbsensi ? ("));
    expect(iSudah).toBeGreaterThan(iPeriksa);
    const blok = KODE.slice(iPeriksa, iSudah);
    expect(blok).toContain("Memeriksa status absen");
    expect(blok).not.toContain("Absen Sekarang");
    expect(blok).not.toContain('to="/absen"');
  });
});

/** Sifat tetangganya yang sudah benar dan justru jadi pembanding. */
describe("bacaan shift di komponen yang sama tetap ketat", () => {
  it("`=== null`, bukan `!shiftAktif` — bacaan gagal tak mengunci kasir", () => {
    expect(KODE).toContain("const kasirTutup = isKasir && shiftAktif === null;");
    expect(KODE).not.toMatch(/const kasirTutup = isKasir && !shiftAktif/);
  });

  it("dan itu aman karena server yang jadi penjaga sebenarnya", () => {
    const penjualan = baca("../src/modules/penjualan/routes.ts");
    expect(penjualan).toContain("wajibShiftTerbuka: true");
    const simpan = baca("../src/modules/penjualan/service.ts");
    expect(simpan).toMatch(/isNull\(shifts\.closedAt\)/);
    expect(simpan).toMatch(/if \(!terbuka && params\.wajibShiftTerbuka\)\s*\{\s*throw new PenjualanGagal\(409,[^;]+"kasir_belum_dibuka"\)/);
  });

  it("tombol Buka Kasir tidak dimatikan oleh tebakan absen sisi klien", () => {
    // Server yang memutuskan; layar hanya memberi tahu. Kalau tombolnya
    // dimatikan `!sudahAbsen`, bacaan absensi yang gagal akan memblokir beneran.
    expect(KODE).toMatch(/onClick=\{\(\) => bukaKasir\.mutate\(\)\}\s*\n\s*disabled=\{bukaKasir\.isPending\}/);
  });
});

/**
 * Instansi TERAKHIR dari sapuan "gagal baca jadi pernyataan" (ronde 77):
 * layar stasiun absen. Bobotnya paling ringan dari empat yang ditemukan —
 * tak ada aksi yang disesatkannya — tapi kalimatnya tetap sebuah pernyataan
 * yang dunia nyata bisa membantahnya, dan operator yang membacanya bisa
 * menyimpulkan stasiunnya rusak padahal cap-capnya ada.
 */
describe("stasiun absen: daftar hari ini", () => {
  const ABSEN = baca("../../web/src/pages/absen/AbsenPage.tsx");

  it("galatnya diambil dari useQuery", () => {
    expect(ABSEN).toMatch(/data: daftar = \[\], error: gagalDaftar/);
  });

  it("percabangan gagal mendahului 'belum ada yang absen'", () => {
    const iGagal = ABSEN.indexOf("{gagalDaftar ? (");
    const iKosong = ABSEN.indexOf("Belum ada yang absen hari ini.");
    expect(iGagal, "percabangan gagal tak ditemukan").toBeGreaterThan(0);
    expect(iKosong).toBeGreaterThan(iGagal);
  });

  it("kalimat lamanya tetap ada — untuk hari yang MEMANG masih kosong", () => {
    expect(ABSEN).toContain("Belum ada yang absen hari ini.");
  });

  it("dan halaman ini TIDAK meramal arah cap — DTO-nya tak sanggup", () => {
    // `AbsensiRow` agregat: `masuk` = cap masuk PERTAMA, `keluar` = cap keluar
    // TERAKHIR. Pada urutan masuk–keluar–masuk keduanya terisi padahal cap
    // berikutnya `keluar`, bukan `masuk`. Menebak dari data ini akan menanam
    // persis kelas cacat yang berkas uji ini ada untuk mencabutnya.
    expect(ABSEN).toContain("Sistem menentukan");
    expect(ABSEN).not.toMatch(/absenTipeBerikutnya/);
  });
});
