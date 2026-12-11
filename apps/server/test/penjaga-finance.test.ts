import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { financeBoleh } from "../src/lib/penjaga-finance";
import { bolehLihatBiaya } from "@kakarut/shared";

/**
 * PERAN FINANCE (permintaan pemilik 2026-12-02, mode Pro): beranda, laporan,
 * profil, riwayat transaksi, stok, beli bahan baku, beli perlengkapan, bahan
 * baku. DAFTAR IZIN seperti HRD — modul lain tertutup.
 */
const APP = readFileSync(fileURLToPath(new URL("../src/app.ts", import.meta.url)), "utf8");
const MODUL = fileURLToPath(new URL("../src/modules/", import.meta.url));

describe("penjaga Finance", () => {
  it("modul kerjanya terbuka penuh: pembelian, bahan, laporan, profil, upload", () => {
    for (const p of ["/api/pembelian", "/api/pembelian/faktur", "/api/bahan", "/api/bahan/x/harga", "/api/laporan", "/api/profil", "/api/upload", "/api/biaya", "/api/biaya/rutin"]) {
      expect(financeBoleh("GET", p), p).toBe(true);
      expect(financeBoleh("POST", p), p).toBe(true);
    }
  });

  it("beli perlengkapan boleh ditulis; perlengkapan lain hanya dibaca", () => {
    expect(financeBoleh("POST", "/api/perlengkapan/beli")).toBe(true);
    expect(financeBoleh("POST", "/api/perlengkapan/beli/faktur/x/tiba")).toBe(true);
    expect(financeBoleh("GET", "/api/perlengkapan/master")).toBe(true);
    expect(financeBoleh("POST", "/api/perlengkapan")).toBe(false);
    expect(financeBoleh("POST", "/api/perlengkapan/belanja")).toBe(false);
    expect(financeBoleh("POST", "/api/perlengkapan/opname")).toBe(false);
  });

  it("stok, riwayat transaksi, penerimaan: baca saja", () => {
    for (const p of ["/api/stok", "/api/stok/opname/riwayat", "/api/penjualan", "/api/penjualan/x", "/api/penerimaan"]) {
      expect(financeBoleh("GET", p), p).toBe(true);
    }
    expect(financeBoleh("POST", "/api/stok/opname")).toBe(false);
    expect(financeBoleh("POST", "/api/stok/awal")).toBe(false);
    expect(financeBoleh("DELETE", "/api/penjualan/x")).toBe(false);
    expect(financeBoleh("POST", "/api/penjualan/x/refund")).toBe(false);
  });

  it("supplier: baca + tambah cepat saja", () => {
    expect(financeBoleh("GET", "/api/supplier")).toBe(true);
    expect(financeBoleh("POST", "/api/supplier")).toBe(true);
    expect(financeBoleh("PATCH", "/api/supplier/x")).toBe(false);
  });

  it("shift: hanya ringkasan selisih untuk Beranda", () => {
    expect(financeBoleh("GET", "/api/shift/selisih/ringkas")).toBe(true);
    expect(financeBoleh("GET", "/api/shift/aktif")).toBe(false);
    expect(financeBoleh("POST", "/api/shift/buka")).toBe(false);
  });

  it("kasir, menu tulis, karyawan, gaji, pengaturan tertutup", () => {
    for (const [m, p] of [
      ["POST", "/api/penjualan"],
      ["GET", "/api/open-bill"],
      ["GET", "/api/karyawan"],
      ["GET", "/api/gaji/periode"],
      ["GET", "/api/produksi"],
      ["GET", "/api/pesanan"],
      ["POST", "/api/menu"],
      ["PATCH", "/api/company"],
      ["GET", "/api/customer"],
      ["GET", "/api/transfer-stok"],
    ] as const) {
      expect(financeBoleh(m, p), `${m} ${p}`).toBe(false);
    }
  });

  it("terpasang di rantai tenant", () => {
    expect(APP).toMatch(/new Hono<AppEnv>\(\)\.use\("\*", requireAuth, requireCompany, penjagaHrd, penjagaFinance\)/);
    expect(APP).toContain('tenant.use("/laporan/*", requireRole("owner", "admin", "finance"))');
  });

  it("finance melihat angka biaya (harga beli adalah pekerjaannya)", () => {
    expect(bolehLihatBiaya("finance")).toBe(true);
  });

  it('requireRole(…"finance") hanya di modul yang dibuka untuknya', () => {
    const terbuka = new Set(["bahan", "perlengkapan", "supplier", "shift", "users", "produksi", "laporan", "biaya"]);
    const nyasar: string[] = [];
    for (const dir of readdirSync(MODUL)) {
      if (terbuka.has(dir)) continue;
      let berkas: string[] = [];
      try {
        berkas = readdirSync(MODUL + dir).filter((f) => f.endsWith(".ts"));
      } catch {
        continue;
      }
      for (const f of berkas) {
        const isi = readFileSync(`${MODUL}${dir}/${f}`, "utf8");
        if (/requireRole\([^)]*"finance"/.test(isi)) nyasar.push(`${dir}/${f}`);
      }
    }
    expect(nyasar).toEqual([]);
  });
});
