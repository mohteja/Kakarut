/**
 * Pengosongan PAKSA hanya mengakhiri kunjungan di MEJANYA SENDIRI.
 *
 * Yang diperiksa SQL dari kueri UTUH (`toSQL()`), bukan potongan `sql`-nya
 * sendirian. Potongannya terlihat benar: kolom terinterpolasi dirender lengkap
 * dengan nama tabelnya. Baru di dalam `select({...})` atas satu tabel drizzle
 * membuang nama tabel itu, dan `= "meja_id"` teresolusi ke tabel subkuerinya
 * sendiri. Syaratnya jadi selalu benar, dan satu pengosongan paksa di meja mana
 * pun mengunci pesanan QR semua meja lain (UAT 2026-12-24, 409 lewat HTTP).
 *
 * Pasangannya yang memakai database: `scripts/verify-pesan-meja.mjs`.
 */
import { describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { openBills } from "../src/db/schema";
import { billSudahDibereskan } from "../src/modules/pesan-meja/routes";

// Bentuk yang sama dengan kedua pemakainya: `select` atas `open_bills` saja.
const kueri = db
  .select({ id: openBills.id, dibereskan: billSudahDibereskan })
  .from(openBills)
  .toSQL()
  .sql.replace(/"/g, "")
  .replace(/\s+/g, " ");

describe("bill sudah dibereskan: pengosongan paksa meja ITU, bukan meja mana pun", () => {
  it("mejanya diikat ke bill yang sedang dibaca", () => {
    expect(kueri).toContain("k.meja_id = open_bills.meja_id");
  });

  it("waktunya dibandingkan dengan waktu bill itu dibuka", () => {
    expect(kueri).toContain("k.sampai >= open_bills.created_at");
  });

  it("pengosongan biasa tidak ikut dihitung", () => {
    expect(kueri).toContain("and k.paksa and");
  });
});
