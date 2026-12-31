import bcrypt from "bcryptjs";
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PASSWORD_SUPERADMIN_BAWAAN } from "../src/config/env";
import { cadanganSeemberPublik, nilaiProxy, temuanPasswordSuperAdmin } from "../src/lib/pemeriksaan-setelan";
import { amatiProxy, pengamatanProxy, resetPengamatanProxy } from "../src/lib/pengamatan-proxy";

/**
 * PEMERIKSAAN SETELAN.
 *
 * Semua yang diperiksa punya bentuk sama: setelannya SAH menurut skema env,
 * servernya menyala tanpa keluhan, dan yang salah baru ketahuan berbulan-bulan
 * kemudian — saat berkas dicari dan tak ada, atau saat akun yang tak pernah
 * diganti passwordnya dipakai orang lain.
 *
 * Yang paling banyak dijaga di sini justru arah SEBALIKNYA: pemeriksa yang
 * terlalu mudah menuduh. Panel yang menyala merah pada penyebaran yang
 * baik-baik saja akan diabaikan, dan sesudah itu ia tak lagi menjaga apa pun —
 * termasuk saat temuannya benar.
 */

describe("nilaiProxy: setelan proxy versus lalu lintas nyata", () => {
  // `terpendek` bawaannya = `rantai`: lalu lintas yang seragam, yang memang
  // keadaan normal. Kasus di mana keduanya BERBEDA justru yang paling penting
  // dijaga — lihat uji "rantai yang dipanjangkan penyerang" di bawah.
  const amatan = (total: number, denganXff: number, rantai = 1, terpendek = rantai) => ({
    total,
    dengan_xff: denganXff,
    rantai_terpanjang: rantai,
    rantai_terpendek: terpendek,
  });

  it("sampel kecil belum bercerita apa pun", () => {
    // Server yang baru menyala cuma melihat beberapa permintaan pertama.
    // Menuduh dari situ berarti tiap deploy melahirkan temuan palsu.
    expect(nilaiProxy(0, amatan(49, 49))).toBeNull();
    expect(nilaiProxy(1, amatan(49, 0))).toBeNull();
    expect(nilaiProxy(0, amatan(50, 50))).not.toBeNull();
  });

  it("hops=0 padahal ADA proxy → semua orang berbagi satu ember rate-limit", () => {
    const t = nilaiProxy(0, amatan(100, 100));
    expect(t?.kode).toBe("proxy_hops_terlalu_rendah");
    expect(t?.rincian).toContain("100 dari 100");
  });

  it("hops>0 padahal TAK ADA proxy → alamat klien bisa dipalsukan", () => {
    // Persis lubang yang ditutup PR #174, kembali lewat setelan: XFF kiriman
    // klien sudah cukup panjang untuk memenuhi `hops`, jadi ia dipercaya.
    const t = nilaiProxy(1, amatan(100, 0));
    expect(t?.kode).toBe("proxy_hops_terlalu_tinggi");
  });

  /**
   * KEADAAN PRODUCTION 2026-09-02, dan ketiga tuduhan lama BUTA padanya.
   *
   * Aplikasi berdiri di belakang CDN + reverse proxy (rantai 2 entri)
   * sementara `TRUST_PROXY_HOPS` masih bawaan 1. `hops` bukan 0, XFF-nya ada,
   * rantainya tidak lebih pendek — tak satu pun cabang lama memenuhi syarat.
   * Yang tercatat di panel Log Galat: SELURUH alamat milik satu CDN, bukan
   * satu pun pengunjung.
   */
  it("hops LEBIH RENDAH daripada rantai → alamat yang tercatat adalah proxy, bukan pengunjung", () => {
    const t = nilaiProxy(1, amatan(500, 500, 2));
    expect(t?.kode).toBe("proxy_hops_terlalu_rendah_dari_rantai");
    // Rinciannya wajib menyebut angka yang benar, bukan cuma "salah setel":
    // yang membaca panel ini harus tahu harus menyetel ke berapa.
    expect(t?.rincian).toContain("Setel ke 2");
    // Dan menyebut akibat yang paling mahal — jatah yang ditanggung bersama —
    // bukan cuma soal log yang keliru.
    expect(t?.rincian).toMatch(/pembatas laju|jatah/i);
  });

  it("rantai 3 → menyuruh setel ke 3, bukan angka tetap", () => {
    expect(nilaiProxy(1, amatan(500, 500, 3))?.rincian).toContain("Setel ke 3");
    expect(nilaiProxy(2, amatan(500, 500, 3))?.kode).toBe("proxy_hops_terlalu_rendah_dari_rantai");
  });

  /**
   * RANTAI YANG DIPANJANGKAN PENYERANG TIDAK BOLEH MENAIKKAN SARANNYA.
   *
   * Siapa pun bisa mengirim `X-Forwarded-For` versinya sendiri, dan proxy di
   * depan MENAMBAHKAN entri alih-alih menggantinya. Jadi maksimum panjang
   * rantai dikendalikan peminta. Kalau saran `hops` diturunkan dari maksimum,
   * satu permintaan dengan lima entri karangan cukup untuk membuat panel ini
   * menyuruh pemiliknya menyetel angka yang membuat `ipKlien` memulangkan
   * entri karangan itu — pembatas laju login dilewati dengan mengganti satu
   * header, persis lubang yang ditulis di kepala `pengamatan-proxy.ts`.
   *
   * Dua proxy sungguhan, satu permintaan disuntik jadi tujuh entri:
   */
  it("saran `hops` tak bisa dinaikkan dengan menyuntik X-Forwarded-For", () => {
    const t = nilaiProxy(1, amatan(500, 500, 7, 2));
    expect(t?.kode).toBe("proxy_hops_terlalu_rendah_dari_rantai");
    expect(t?.rincian, "sarannya dari rantai TERPENDEK, bukan yang disuntik").toContain(
      "Setel ke 2",
    );
    expect(t?.rincian).not.toContain("Setel ke 7");
  });

  it("PASANGAN: sesudah disetel benar, suntikan pun tak membangunkan tuduhannya", () => {
    // hops=2 dengan minimum 2 → setelannya memang benar; rantai 7 dari
    // suntikan tak boleh membuat panel menuduh lagi (dan menyeret pemiliknya
    // menaikkan angka lebih jauh).
    expect(nilaiProxy(2, amatan(500, 500, 7, 2))).toBeNull();
  });

  it("hops lebih panjang daripada rantai yang benar-benar datang", () => {
    const t = nilaiProxy(2, amatan(100, 100, 1));
    expect(t?.kode).toBe("proxy_hops_lebih_panjang_dari_rantai");
    expect(t?.rincian).toContain("Setel ke 1");
  });

  describe("DIAM saat setelannya memang benar", () => {
    it("hops=1 di belakang satu proxy", () => {
      expect(nilaiProxy(1, amatan(500, 500, 1))).toBeNull();
    });
    it("hops=0 tanpa proxy", () => {
      expect(nilaiProxy(0, amatan(500, 0, 0))).toBeNull();
    });
    it("hops=2 di belakang CDN + proxy", () => {
      expect(nilaiProxy(2, amatan(500, 500, 2))).toBeNull();
    });
    // PASANGAN untuk tuduhan baru: begitu pemilik menyetelnya ke panjang
    // rantai yang benar, panelnya WAJIB diam lagi. Tuduhan yang tak bisa
    // dipadamkan dengan memperbaiki sebabnya adalah tuduhan yang akan
    // diabaikan.
    it("hops=1 di belakang satu proxy — rantai 1, bukan 2", () => {
      expect(nilaiProxy(1, amatan(500, 500, 1))).toBeNull();
    });
    it("campuran yang ambigu → tak menuduh", () => {
      // Separuh lewat proxy, separuh langsung (mis. pemantau internal). Tak
      // ada kesimpulan yang bisa dipertanggungjawabkan, jadi diam.
      expect(nilaiProxy(1, amatan(200, 100))).toBeNull();
      expect(nilaiProxy(0, amatan(200, 100))).toBeNull();
    });
  });

  it("ambangnya 90% / 10%, bukan 'ada satu saja'", () => {
    // Sedikit permintaan tanpa XFF itu normal (pemantau, probe). Yang menandai
    // salah setelan adalah MAYORITAS yang telak.
    expect(nilaiProxy(0, amatan(100, 90))?.kode).toBe("proxy_hops_terlalu_rendah");
    expect(nilaiProxy(0, amatan(100, 89))).toBeNull();
    expect(nilaiProxy(1, amatan(100, 10))?.kode).toBe("proxy_hops_terlalu_tinggi");
    expect(nilaiProxy(1, amatan(100, 11))).toBeNull();
  });
});

describe("cadanganSeemberPublik: cadangan yang menumpang bucket publik", () => {
  const keadaan = (o: Partial<Parameters<typeof cadanganSeemberPublik>[0]> = {}) =>
    cadanganSeemberPublik({
      aktif: true,
      mode: "r2",
      bucketCadangan: undefined,
      urlPublik: "https://cdn.contoh.id",
      ...o,
    });

  it("INTI: R2 + bucket cadangan kosong + bucket unggahan dilayani publik → menuduh", () => {
    const v = keadaan();
    expect(v).not.toBeNull();
    // Vonisnya menyebut ASAL publiknya — orang yang membacanya harus bisa
    // langsung memeriksa sendiri, bukan disuruh percaya.
    expect(v!.rincian).toContain("https://cdn.contoh.id");
    expect(v!.rincian).toContain("backups/");
  });

  it("DIAM saat bucket cadangan DIISI — itu justru perbaikannya", () => {
    expect(keadaan({ bucketCadangan: "kakarut-cadangan" })).toBeNull();
    // Spasi saja bukan pengisian.
    expect(keadaan({ bucketCadangan: "   " })).not.toBeNull();
  });

  it("DIAM saat bucket unggahan TAK dilayani publik", () => {
    // Tanpa asal publik, objeknya hanya terjangkau lewat kredensial S3 —
    // keadaan yang berbeda, dan menuduhnya akan melatih orang mengabaikan panel.
    expect(keadaan({ urlPublik: undefined })).toBeNull();
    expect(keadaan({ urlPublik: "  " })).toBeNull();
  });

  it("DIAM saat cadangan tak aktif, atau saat tujuannya disk lokal", () => {
    expect(keadaan({ aktif: false })).toBeNull();
    // Mode lokal punya temuannya SENDIRI (`cadangan_lokal`); dua temuan untuk
    // satu keadaan membuat panel berisik tanpa menambah kebenaran.
    expect(keadaan({ mode: "local" })).toBeNull();
  });

  it("TERPASANG: pemeriksaannya benar-benar dipanggil, bukan cuma ada", () => {
    const AKAR = fileURLToPath(new URL("../", import.meta.url));
    const sumber = readFileSync(`${AKAR}src/lib/pemeriksaan-setelan.ts`, "utf8");
    expect(sumber).toContain("cadanganSeemberPublik({");
    expect(sumber).toContain('kode: "cadangan_seember_publik"');
    expect(sumber).toContain('tingkat: "kritis"');
  });
});

describe("temuanPasswordSuperAdmin: password yang sudah diketahui orang lain", () => {
  // Biaya bcrypt 4: yang diuji vonisnya, bukan lambatnya hash.
  const akun = (password: string, email = "sa@contoh.id") => ({ email, hash: bcrypt.hashSync(password, 4) });
  const ENV_BARU = "nilai-env-yang-sudah-diganti";

  it("INTI: env sudah diganti, akunnya masih memakai nilai dari kode → tetap menuduh", async () => {
    // Urutan yang dulu lolos: akunnya lahir dengan nilai bawaan, lalu env-nya
    // diganti. Pemeriksa yang hanya membandingkan dengan env menjawab "bersih".
    const t = await temuanPasswordSuperAdmin([akun(PASSWORD_SUPERADMIN_BAWAAN)], ENV_BARU);
    expect(t?.kode).toBe("superadmin_password_bawaan");
    expect(t?.tingkat).toBe("kritis");
    expect(t?.rincian).toContain("kode sumber");
    // Tanpa kalimat ini orang akan mengganti env-nya sekali lagi.
    expect(t?.rincian).toContain("tidak mengganti password akun yang sudah ada");
  });

  it("env tak diisi (nilainya sama dengan kode) → menuduh, tanpa menyebut env yang berbeda", async () => {
    const t = await temuanPasswordSuperAdmin([akun(PASSWORD_SUPERADMIN_BAWAAN)], PASSWORD_SUPERADMIN_BAWAAN);
    expect(t?.rincian).toContain("kode sumber");
    expect(t?.rincian).not.toContain("sudah berbeda");
  });

  it("akunnya memakai nilai env → menuduh konfigurasi deploy, bukan kode sumber", async () => {
    const t = await temuanPasswordSuperAdmin([akun(ENV_BARU)], ENV_BARU);
    expect(t?.rincian).toContain("konfigurasi deploy");
    expect(t?.rincian).not.toContain("kode sumber");
  });

  it("dua akun dengan sebab berbeda → satu temuan yang menyebut keduanya", async () => {
    // Panel memakai `kode` sebagai kunci, jadi dua temuan berkode sama saling menimpa.
    const t = await temuanPasswordSuperAdmin(
      [akun(PASSWORD_SUPERADMIN_BAWAAN, "satu@contoh.id"), akun(ENV_BARU, "dua@contoh.id"), akun("sandi-pribadi", "tiga@contoh.id")],
      ENV_BARU,
    );
    expect(t?.judul).toContain("(2 akun)");
    expect(t?.rincian).toContain("satu@contoh.id memakai password bawaan");
    expect(t?.rincian).toContain("dua@contoh.id masih memakai SEED_SUPERADMIN_PASSWORD");
    expect(t?.rincian).not.toContain("tiga@contoh.id");
  });

  it("DIAM sesudah passwordnya diganti pemiliknya sendiri", async () => {
    expect(await temuanPasswordSuperAdmin([akun("sandi-pribadi")], ENV_BARU)).toBeNull();
    expect(await temuanPasswordSuperAdmin([akun("sandi-pribadi")], PASSWORD_SUPERADMIN_BAWAAN)).toBeNull();
    expect(await temuanPasswordSuperAdmin([], ENV_BARU)).toBeNull();
  });

  it("tak pernah menuliskan passwordnya di temuan (ia juga masuk log server)", async () => {
    for (const nilaiEnv of [ENV_BARU, PASSWORD_SUPERADMIN_BAWAAN]) {
      const t = await temuanPasswordSuperAdmin([akun(PASSWORD_SUPERADMIN_BAWAAN), akun(nilaiEnv)], nilaiEnv);
      const teks = JSON.stringify(t);
      expect(teks).not.toContain(PASSWORD_SUPERADMIN_BAWAAN);
      expect(teks).not.toContain(ENV_BARU);
    }
  });
});

describe("amatiProxy: mencacah bentuk lalu lintas", () => {
  beforeEach(() => resetPengamatanProxy());

  it("menghitung total dan yang membawa XFF", () => {
    amatiProxy(undefined);
    amatiProxy(null);
    amatiProxy("");
    amatiProxy("1.2.3.4");
    expect(pengamatanProxy()).toEqual({
      total: 4,
      dengan_xff: 1,
      rantai_terpanjang: 1,
      rantai_terpendek: 1,
    });
  });

  it("panjang rantai dihitung per-entri, bukan per-koma", () => {
    // "a, b," punya dua koma tapi dua alamat. Salah hitung di sini membuat
    // temuan "hops lebih panjang dari rantai" menyarankan angka yang keliru.
    amatiProxy("1.2.3.4, 5.6.7.8,");
    expect(pengamatanProxy().rantai_terpanjang).toBe(2);
  });

  it("menyimpan rantai TERPANJANG, bukan yang terakhir", () => {
    amatiProxy("1.1.1.1, 2.2.2.2, 3.3.3.3");
    amatiProxy("9.9.9.9");
    expect(pengamatanProxy().rantai_terpanjang).toBe(3);
  });

  it("dan rantai TERPENDEK, yang tak bisa dipendekkan dari luar", () => {
    // Nol berarti "belum ada rantai yang teramati" — bukan "rantai kosong".
    // Tanpa pembedaan itu, minimum akan terkunci di 0 selamanya dan saran
    // `hops` tak pernah muncul.
    expect(pengamatanProxy().rantai_terpendek).toBe(0);
    amatiProxy("1.1.1.1, 2.2.2.2, 3.3.3.3");
    expect(pengamatanProxy().rantai_terpendek).toBe(3);
    amatiProxy("1.1.1.1, 2.2.2.2");
    expect(pengamatanProxy().rantai_terpendek).toBe(2);
    // Rantai yang lebih panjang tak menaikkannya — inilah yang membuat saran
    // `hops` kebal terhadap XFF suntikan.
    amatiProxy("a, b, c, d, e, f, g");
    expect(pengamatanProxy().rantai_terpendek).toBe(2);
    expect(pengamatanProxy().rantai_terpanjang).toBe(7);
  });
});

const AKAR = new URL("../src/", import.meta.url);
const baca = (p: string) => readFileSync(fileURLToPath(new URL(p, AKAR)), "utf8");

describe("pemeriksaan setelan: terpasang di tempat yang benar", () => {
  it("dijalankan saat boot", () => {
    expect(baca("index.ts")).toMatch(/^jadwalkanPemeriksaanSetelan\(\);/m);
  });

  it("juga dipulangkan GET /admin/sistem — log boot dibaca sekali saja", () => {
    // Setengah mekanismenya ada di log, setengahnya di panel. Yang di log
    // dibaca oleh orang yang sedang menunggu deploy selesai, lalu tak pernah
    // lagi; yang di panel bisa ditanya kapan pun.
    expect(baca("modules/admin-system/routes.ts")).toContain("pemeriksaan: await periksaSetelan()");
    expect(
      readFileSync(
        fileURLToPath(new URL("../../web/src/pages/superadmin/SistemPage.tsx", AKAR)),
        "utf8",
      ),
    ).toContain("sistem.pemeriksaan");
  });

  it("health check TIDAK ikut dicacah — dan pencocokannya memakai jalur PENUH", () => {
    /*
     * Health check kontainer memukul server LANGSUNG tanpa lewat proxy. Saat
     * outlet tutup ia bisa jadi satu-satunya lalu lintas yang ada — cukup untuk
     * membuat pengamatan menyimpulkan "tak ada proxy" pada penyebaran yang
     * proxy-nya baik-baik saja.
     *
     * Versi pertama membandingkan `c.req.path !== "/health"`. Middleware-nya
     * terpasang pada sub-app yang di-mount di `/api`, dan `c.req.path`
     * memulangkan jalur PENUH — jadi pengecualiannya tak pernah cocok. Terbukti
     * saat 60 permintaan health check tetap terhitung dan melahirkan temuan
     * palsu.
     */
    const pola = baca("app.ts").match(/if \(!(.+?)\.test\(c\.req\.path\)\) amatiProxy/);
    expect(pola, "pengecualian health check harus berupa regex atas c.req.path").toBeTruthy();
    const re = new RegExp(pola![1].slice(1, -1));
    expect(re.test("/api/health")).toBe(true);
    expect(re.test("/health")).toBe(true);
    expect(re.test("/api/penjualan")).toBe(false);
    expect(re.test("/api/health-check-palsu")).toBe(false);
  });
});
