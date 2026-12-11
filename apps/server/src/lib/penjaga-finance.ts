import type { MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../middleware/auth";
import { segmenApi } from "./penjaga-hrd";

/**
 * PERAN FINANCE = KEUANGAN (permintaan pemilik 2026-12-02, mode Pro).
 *
 * Menu yang diminta: Beranda, Laporan, Profil Saya, Riwayat Transaksi, Stok,
 * Beli Bahan Baku, Beli Perlengkapan, Bahan Baku. Seperti HRD, yang dipakai
 * DAFTAR IZIN — modul tanpa penjaga awalan (`/menu`, `/stok`, `/penjualan`, …)
 * terbuka untuk semua anggota, dan modul yang lahir kelak harus tetap tertutup
 * untuk finance sampai sengaja dibuka di sini.
 *
 * Yang DITULIS finance: pembelian bahan baku (`/pembelian`), pembelian
 * perlengkapan (`/perlengkapan/beli…`), master bahan baku (`/bahan`) dan
 * tambah supplier cepat. Sisanya hanya DIBACA. Pintu tulis di modul-modul itu
 * tetap memakai `requireRole(...)`-nya sendiri; daftar ini hanya pagar luar.
 */
// `biaya` (2026-12-11): biaya operasional & pemilahan kas laci — bahan laba
// rugi, pekerjaan keuangan.
const BOLEH_SEMUA = new Set(["profil", "upload", "pembelian", "bahan", "laporan", "biaya"]);
/** Dibaca saja — stok, transaksi, penerimaan, dan data acuan halaman-halaman di atas. */
const BOLEH_BACA = new Set([
  "stok",
  "penjualan",
  "penerimaan",
  "company",
  "cabang",
  "menu",
  "penyimpanan",
  "kategori-bahan",
  "satuan",
  "supplier",
  "perlengkapan",
]);

export class FinanceTidakBerwenang extends HTTPException {
  readonly sebab = "finance_tidak_berwenang";
  constructor() {
    super(403, { message: "Tidak tersedia untuk peran Finance" });
  }
}

export function financeBoleh(method: string, path: string): boolean {
  const seg = segmenApi(path);
  if (BOLEH_SEMUA.has(seg)) return true;
  const baca = method === "GET" || method === "HEAD";
  // Beranda: ringkasan selisih kas shift — satu-satunya bacaan dari /shift.
  if (seg === "shift") return baca && /^\/api\/shift\/selisih\/ringkas(\?|$)/.test(path);
  if (seg === "perlengkapan" && /^\/api\/perlengkapan\/beli(\/|\?|$)/.test(path)) return true;
  // Tambah supplier cepat dari form bahan / faktur.
  if (seg === "supplier" && method === "POST" && /^\/api\/supplier\/?(\?|$)/.test(path)) return true;
  return BOLEH_BACA.has(seg) && baca;
}

export const penjagaFinance: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("auth").role === "finance" && !financeBoleh(c.req.method, c.req.path)) {
    throw new FinanceTidakBerwenang();
  }
  await next();
};
