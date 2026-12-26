import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ambilTitipan, buangTitipanOrangLain, daftarkanTitipan, titipkanKeranjang,
} from "../../web/src/lib/keranjang-titipan";

/**
 * KERANJANG KASIR SELAMAT DARI HALAMAN YANG DIBUANG — UAT 2026-12-24, temuan 6.
 *
 * Yang dijaga di sini aturan KEPEMILIKANNYA. Perangkat kasir dipakai
 * bergantian: keranjang yang jatuh ke orang berikutnya adalah pesanan (dan nama
 * tamu) milik orang lain yang siap dibayar atas namanya. Putaran utuhnya di
 * peramban ada di `apps/web/e2e/sesi-habis-di-tengah-pesanan.spec.ts` dan
 * `muat-ulang-di-tengah-pesanan.spec.ts`.
 */
const SARI = { sub: "sari", company_id: "c1", role: "cashier", branch_id: "b1" } as const;
const isi = { cart: [{ menu: "Mi ayam", qty: 2 }], kunciBayar: "ref-1" };

let rak: Map<string, string>;
const asli = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
const pasang = (d: PropertyDescriptor) =>
  Object.defineProperty(globalThis, "sessionStorage", { ...d, configurable: true });

let cabut: () => void;
beforeEach(() => {
  rak = new Map();
  pasang({
    value: {
      getItem: (k: string) => rak.get(k) ?? null,
      setItem: (k: string, v: string) => void rak.set(k, v),
      removeItem: (k: string) => void rak.delete(k),
    },
  });
  cabut = daftarkanTitipan(() => ({ pemilik: SARI, isi }));
});
afterEach(() => {
  cabut();
  if (asli) Object.defineProperty(globalThis, "sessionStorage", asli);
  else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
});

describe("titipan kembali ke pemiliknya, sekali", () => {
  it("orang yang sama mendapatkannya utuh; pengambilan kedua kosong", () => {
    titipkanKeranjang();
    expect(ambilTitipan(SARI)).toEqual(isi);
    expect(ambilTitipan(SARI)).toBeNull();
    expect(rak.size).toBe(0);
  });

  it.each([
    ["orang lain", { ...SARI, sub: "budi" }],
    ["perusahaan lain", { ...SARI, company_id: "c2" }],
    ["peran lain", { ...SARI, role: "tim" as const }],
    ["cabang lain", { ...SARI, branch_id: "b2" }],
  ])("%s tidak mendapatkannya, dan titipannya habis", (_, lain) => {
    titipkanKeranjang();
    expect(ambilTitipan(lain)).toBeNull();
    expect(ambilTitipan(SARI)).toBeNull();
  });

  it("login orang lain membuangnya walau ia tak membuka layar kasir", () => {
    titipkanKeranjang();
    buangTitipanOrangLain(SARI);
    expect(rak.size, "login pemiliknya sendiri membiarkannya").toBe(1);
    buangTitipanOrangLain({ ...SARI, sub: "budi" });
    expect(rak.size).toBe(0);
  });
});

describe("tak pernah menghalangi perpindahan ke layar login", () => {
  it("keranjang kosong atau layar kasir sudah ditutup → tak menulis apa pun", () => {
    cabut();
    titipkanKeranjang();
    cabut = daftarkanTitipan(() => null);
    titipkanKeranjang();
    expect(rak.size).toBe(0);
  });

  it("layar kasir yang LAMA ditutup tidak mencabut pendaftaran yang baru", () => {
    const lama = cabut;
    cabut = daftarkanTitipan(() => ({ pemilik: SARI, isi: "baru" }));
    lama();
    titipkanKeranjang();
    expect(ambilTitipan(SARI)).toBe("baru");
  });

  it("penyimpanan diblokir atau penuh → diam, bukan melempar", () => {
    pasang({ get: () => { throw new Error("SecurityError"); } });
    expect(titipkanKeranjang).not.toThrow();
    expect(ambilTitipan(SARI)).toBeNull();
    pasang({ value: { getItem: () => null, removeItem: () => {}, setItem: () => { throw new Error("QuotaExceededError"); } } });
    expect(titipkanKeranjang).not.toThrow();
  });

  it("isi yang rusak dibuang, jadi tak bisa menjatuhkan layar kasir dua kali", () => {
    titipkanKeranjang();
    for (const k of rak.keys()) rak.set(k, "{separuh");
    expect(ambilTitipan(SARI)).toBeNull();
    expect(rak.size).toBe(0);
  });
});

describe("pemasangannya", () => {
  const web = (p: string) => readFileSync(new URL(`../../web/src/${p}`, import.meta.url), "utf8");

  it("dititipkan SEBELUM dokumennya dibuang", () => {
    const badan = web("lib/api.ts").split("function umumkanSesiMati(): void {")[1].split("\n}")[0];
    expect(badan.indexOf("titipkanKeranjang();")).toBeGreaterThan(-1);
    expect(badan.indexOf("titipkanKeranjang();")).toBeLessThan(badan.indexOf("window.location.href ="));
  });

  it("sesi baru membuang titipan orang lain", () => {
    const badan = web("context/AuthContext.tsx").split("const setSession = useCallback(")[1].split("\n  );")[0];
    expect(badan).toContain("buangTitipanOrangLain(data.user);");
  });

  it("PIN owner/admin tidak ikut dititipkan", () => {
    const badan = web("pages/kasir/KasirPage.tsx").split("const isiKeranjang = {")[1].split("\n  };")[0];
    expect(badan).toContain("diskonNilai");
    expect(badan).not.toMatch(/pin/i);
  });
});
