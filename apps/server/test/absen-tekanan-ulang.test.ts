import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { absenTipeBerikutnya } from "@kakarut/shared";

/**
 * SATU NIAT ABSEN, SATU CAP — di web (UAT 2026-12-24, temuan 6).
 *
 * Cap absen BERGANTIAN: sesudah `masuk`, cap berikutnya selalu `keluar`. Dulu
 * halaman Absen web tak menandai kirimannya, jadi kalau jawaban server hilang
 * di jalan layarnya berkata "Absen Anda gagal" padahal masuknya tercatat. Orang
 * menurut, menekan lagi, dan tercatat PULANG. Sejak itu "Buka Kasir" ditolak.
 * Terukur 25 Des: `masuk,keluar` dari dua tekanan yang niatnya satu.
 *
 * Servernya sudah mengenali kiriman ulang lewat `client_ref`; yang kurang
 * hanya pengirimnya. Putaran utuhnya di peramban ada di
 * `apps/web/e2e/absen-jawaban-hilang.spec.ts`.
 */
type Modul = typeof import("../../web/src/lib/absen-sekali");

const SARI = { company_id: "c1", sub: "sari" };
const JAM = 3_600_000;

/** Server secukupnya: cap bergantian per orang, dan ref yang sama diputar ulang. */
class ServerTiruan {
  cap: ("masuk" | "keluar")[] = [];
  private buku = new Map<string, "masuk" | "keluar">();
  terima(ref: string) {
    const lama = this.buku.get(ref);
    if (lama) return lama;
    const tipe = absenTipeBerikutnya(this.cap.at(-1) ?? null);
    this.cap.push(tipe);
    this.buku.set(ref, tipe);
    return tipe;
  }
}
/** Bentuk `ApiError` web: status 0 = jaringan putus atau jawaban bukan dari aplikasi. */
const galat = (status: number, data?: Record<string, unknown>) =>
  Object.assign(new Error(`status ${status}`), { status, data });

let rak: Map<string, string>;
let jam: number;
let m: Modul;
const asli = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const pasang = (d: PropertyDescriptor) =>
  Object.defineProperty(globalThis, "localStorage", { ...d, configurable: true });

/** Dokumen baru: memori hilang, penyimpanan perangkat tinggal. */
async function muatUlang() {
  vi.resetModules();
  m = await import("../../web/src/lib/absen-sekali");
}

beforeEach(async () => {
  rak = new Map();
  jam = Date.parse("2026-12-25T00:30:00Z");
  pasang({
    value: {
      getItem: (k: string) => rak.get(k) ?? null,
      setItem: (k: string, v: string) => void rak.set(k, v),
      removeItem: (k: string) => void rak.delete(k),
    },
  });
  await muatUlang();
});
afterEach(() => {
  if (asli) Object.defineProperty(globalThis, "localStorage", asli);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
});

/** Satu tekanan. `nasib` = apa yang terjadi pada JAWABANNYA sesudah server mencatat. */
const tekan = (
  s: ServerTiruan,
  nasib: "sampai" | "hilang" = "sampai",
  niat = m.niatAbsen(SARI, "b1", null),
) =>
  m.absenSekali(niat, () => jam, async (ambilRef) => {
    const tipe = s.terima(ambilRef());
    if (nasib === "hilang") throw galat(0);
    return tipe;
  });

describe("jawaban yang hilang: tekanan berikutnya mengulang, bukan membalik", () => {
  it("premis: tanpa penanda, dua kiriman berarti masuk lalu keluar", () => {
    const s = new ServerTiruan();
    s.terima("a");
    s.terima("b");
    expect(s.cap).toEqual(["masuk", "keluar"]);
  });

  it("tekanan kedua mendapat jawaban yang pertama; server tetap satu cap", async () => {
    const s = new ServerTiruan();
    await expect(tekan(s, "hilang")).rejects.toBeInstanceOf(m.AbsenBelumPasti);
    await expect(tekan(s)).resolves.toBe("masuk");
    expect(s.cap).toEqual(["masuk"]);
  });

  it("berkali-kali hilang pun tetap satu", async () => {
    const s = new ServerTiruan();
    for (let i = 0; i < 4; i++) await tekan(s, "hilang").catch(() => {});
    await expect(tekan(s)).resolves.toBe("masuk");
    expect(s.cap).toEqual(["masuk"]);
  });

  it("selamat dari muat ulang: layar 'Server sedang diperbarui' menawarkan tombolnya", async () => {
    const s = new ServerTiruan();
    await tekan(s, "hilang").catch(() => {});
    await muatUlang();
    await expect(tekan(s)).resolves.toBe("masuk");
    expect(s.cap).toEqual(["masuk"]);
  });

  it("dokumen yang dibuang SELAGI mengirim pun: penandanya ditulis sebelum berangkat", async () => {
    const s = new ServerTiruan();
    void m.absenSekali(m.niatAbsen(SARI, "b1", null), () => jam, (ambilRef) => {
      s.terima(ambilRef());
      return new Promise<never>(() => {}); // jawabannya tak pernah dibaca siapa pun
    });
    await muatUlang();
    await expect(tekan(s)).resolves.toBe("masuk");
    expect(s.cap).toEqual(["masuk"]);
  });

  it("penyimpanan diblokir → tetap terjaga selama tabnya terbuka", async () => {
    pasang({ get: () => { throw new Error("SecurityError"); } });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await muatUlang();
    const s = new ServerTiruan();
    await tekan(s, "hilang").catch(() => {});
    await expect(tekan(s)).resolves.toBe("masuk");
    expect(s.cap).toEqual(["masuk"]);
  });
});

describe("yang memang niat baru tetap tercatat", () => {
  it("sesudah berhasil, tekanan berikutnya mencatat pulang", async () => {
    const s = new ServerTiruan();
    await expect(tekan(s)).resolves.toBe("masuk");
    await expect(tekan(s)).resolves.toBe("keluar");
    expect(rak.get("kakarut.absen-sekali") ?? null).toBeNull();
  });

  it("jawaban hilang pagi hari tidak menahan absen pulang sorenya", async () => {
    const s = new ServerTiruan();
    await tekan(s, "hilang").catch(() => {});
    jam += 8 * JAM;
    await expect(tekan(s)).resolves.toBe("keluar");
  });

  it("batasnya dua jam, dan jam perangkat yang dibetulkan mundur tidak memperpanjangnya", async () => {
    const awal = jam;
    for (const [selisih, tipe] of [[2 * JAM - 1, "masuk"], [2 * JAM + 1, "keluar"], [-3 * JAM, "keluar"]] as const) {
      rak.clear();
      jam = awal;
      const s = new ServerTiruan();
      await tekan(s, "hilang").catch(() => {});
      jam = awal + selisih;
      await expect(tekan(s), `selisih ${selisih / JAM} jam`).resolves.toBe(tipe);
    }
  });

  it("…sejak tekanan TERAKHIR yang tak terjawab: gangguan panjang tetap satu niat", async () => {
    const s = new ServerTiruan();
    for (let i = 0; i < 3; i++) {
      await tekan(s, "hilang").catch(() => {});
      jam += 1.5 * JAM;
    }
    await expect(tekan(s)).resolves.toBe("masuk");
    expect(s.cap).toEqual(["masuk"]);
  });

  it.each([
    ["orang lain", { ...SARI, sub: "budi" }, "b1", null],
    ["perusahaan lain", { ...SARI, company_id: "c2" }, "b1", null],
    ["cabang lain", SARI, "b2", null],
    ["karyawan yang dipindai", SARI, "b1", "05320938"],
  ] as const)("%s tidak memakai penanda ini", async (_, siapa, cabang, kode) => {
    const refs = new Set<string>();
    for (const niat of [m.niatAbsen(SARI, "b1", null), m.niatAbsen(siapa, cabang, kode)])
      await m.absenSekali(niat, () => jam, async (r) => { refs.add(r()); throw galat(0); }).catch(() => {});
    expect(refs.size).toBe(2);
  });

  it("kode yang sama tetap satu orang, diketik huruf kecil atau oleh petugas lain", () => {
    const a = m.niatAbsen(SARI, "b1", "ab12");
    expect(m.niatAbsen(SARI, "b1", " AB12 ")).toBe(a);
    expect(m.niatAbsen({ ...SARI, sub: "budi" }, "b1", "AB12")).toBe(a);
  });

  it("penanda basi milik siapa pun tidak menumpuk di perangkat", async () => {
    const s = new ServerTiruan();
    for (let i = 0; i < 5; i++) await tekan(s, "hilang", m.niatAbsen(SARI, "b1", `K${i}`)).catch(() => {});
    jam += 3 * JAM;
    await tekan(s, "hilang", m.niatAbsen(SARI, "b1", "K9")).catch(() => {});
    expect(Object.keys(JSON.parse(rak.get("kakarut.absen-sekali")!))).toEqual([m.niatAbsen(SARI, "b1", "K9")]);
  });

  it("isi simpanan yang rusak dianggap kosong, bukan menghalangi orang absen", async () => {
    for (const rusak of ["{separuh", "null", "[]", '{"c1|b1|sari":7}', '{"c1|b1|sari":{"ref":5,"pada":"x"}}']) {
      rak.set("kakarut.absen-sekali", rusak);
      await expect(tekan(new ServerTiruan()), rusak).resolves.toBe("masuk");
    }
  });
});

describe("layar mengatakan yang sebenarnya: gagal, atau belum pasti", () => {
  const kirim = (e: unknown, sudahBerangkat = true) =>
    m.absenSekali(m.niatAbsen(SARI, "b1", null), () => jam, async (ambilRef) => {
      if (sudahBerangkat) ambilRef();
      throw e;
    }).catch((g: unknown) => g);

  it.each([
    ["jaringan putus", galat(0)],
    ["proxy kehabisan waktu", galat(504)],
    ["tekanan pertama masih dikerjakan server", galat(409, { sebab: "sedang_diproses" })],
  ])("%s → belum pasti", async (_, e) => {
    expect(await kirim(e)).toBeInstanceOf(m.AbsenBelumPasti);
  });

  it.each([
    ["di luar radius", galat(400)],
    ["kode tak dikenal", galat(404)],
    ["bentrok yang bukan soal kiriman ulang", galat(409, { kode: "lain" })],
    ["galat yang bukan dari server", new Error("Akun di perangkat ini sudah berganti")],
  ])("%s → alasan server diteruskan apa adanya", async (_, e) => {
    expect(await kirim(e)).toBe(e);
  });

  it("fotonya saja yang gagal terkirim → memang gagal: tak ada yang bisa tercatat", async () => {
    const e = galat(0);
    expect(await kirim(e, false)).toBe(e);
    expect(rak.size).toBe(0);
  });

  it("…kecuali tekanan sebelumnya masih menggantung", async () => {
    await kirim(galat(0));
    expect(await kirim(galat(0), false)).toBeInstanceOf(m.AbsenBelumPasti);
  });

  it("penolakan di tengahnya tidak melepas penanda: yang pertama mungkin tercatat", async () => {
    const s = new ServerTiruan();
    await tekan(s, "hilang").catch(() => {});
    await kirim(galat(429));
    await expect(tekan(s)).resolves.toBe("masuk");
    expect(s.cap).toEqual(["masuk"]);
  });
});

describe("pemasangannya di halaman Absen", () => {
  const baca = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  const HAL = baca("../../web/src/pages/absen/AbsenPage.tsx");
  const KIRIM = HAL.slice(HAL.indexOf("const absen = useMutation({"), HAL.indexOf("function stopCamera()"));

  it("kedua jalur (sendiri dan pos pindai) lewat satu pintu yang bertanda", () => {
    expect(KIRIM).toMatch(/absenSekali\(\s*niatAbsen\(/);
    expect(KIRIM).toMatch(/const body = \{[^}]*client_ref: ambilRef\(\)[^}]*\}/);
    expect(HAL.match(/api<AbsenResult>\(/g)).toHaveLength(2);
    expect(KIRIM.match(/api<AbsenResult>\(/g)).toHaveLength(2);
  });

  it("penandanya diambil SESUDAH foto dan lokasi, tepat sebelum absennya berangkat", () => {
    const urut = ["/upload?tujuan=bukti", "await ambilLokasi()", "loadAuth()", "ambilRef()", "api<AbsenResult>("];
    const letak = urut.map((t) => KIRIM.indexOf(t));
    expect(letak.every((i) => i > 0), JSON.stringify(letak)).toBe(true);
    expect(letak).toEqual([...letak].sort((a, b) => a - b));
  });

  it("jam yang dipakai jam server, bukan jam perangkat", () => {
    expect(KIRIM).toContain("waktuServerKira");
    expect(KIRIM).not.toContain("Date.now");
  });

  it("daftar di bawahnya dibaca ulang juga sesudah gagal, tanpa menahan kartu galatnya", () => {
    const usai = KIRIM.slice(KIRIM.indexOf("onSettled: () => {"));
    expect(usai).toContain('void queryClient.invalidateQueries({ queryKey: ["absensi"] });');
    // TanStack menunggu janji yang DIKEMBALIKAN `onSettled` sebelum menaruh `error`.
    expect(usai).not.toMatch(/return queryClient|await queryClient/);
  });

  it("dua ketukan beruntun: kuncinya di ref, dan dilepas di tempat yang selalu jalan", () => {
    const foto = HAL.slice(HAL.indexOf("async function konfirmFoto()"), HAL.indexOf("function onSubmitKode"));
    // Sesudah satu-satunya `await`-nya: dari sini sampai `mutate` tak ada celah.
    expect(foto).toMatch(/if \(mengirimRef\.current\) return;\s*mengirimRef\.current = true;[^\n]*\s*stopCamera\(\);\s*absen\.mutate\(/);
    expect(foto.indexOf("mengirimRef.current")).toBeGreaterThan(foto.lastIndexOf("await "));
    // Bukan callback `mutate(…, { onSettled })`: itu tak dipanggil bila ada kiriman lain menyusul.
    expect(KIRIM.slice(KIRIM.indexOf("onSettled:"))).toContain("mengirimRef.current = false;");
    expect(foto).not.toMatch(/absen\.mutate\([^;]*onSettled/);
  });

  it("selama mengirim, ketiga tombol pembuka kamera mati", () => {
    expect(HAL.match(/disabled=\{(?:!kode\.trim\(\) \|\| )?absen\.isPending\}/g)).toHaveLength(4);
  });

  it("server memang menerima penandanya di kedua rute, dan memutar ulang jawabannya", () => {
    const rute = baca("../src/modules/absensi/routes.ts");
    expect(rute.match(/clientRef: body\.client_ref/g)).toHaveLength(2);
  });
});
