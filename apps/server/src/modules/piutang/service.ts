/**
 * PIUTANG MEMBER (bayar nanti) — keputusan pemilik 2026-12-11:
 *   · kasir boleh mencatat piutang, HANYA untuk member terdaftar (ber-WA), dan
 *     tak boleh melewati batas piutang member yang ditetapkan owner/admin
 *     (`customers.batas_piutang`; 0 = tak boleh berutang);
 *   · boleh DP: nota campuran dengan bagian `piutang` (mis. tunai + piutang);
 *   · pelunasan dicatat kasir maupun owner/admin; pelunasan TUNAI masuk kas
 *     shift yang sedang buka di cabangnya (sebagai kas masuk).
 *
 * Keputusan pemilik 2026-12-12 (audit):
 *   · pelunasan QRIS/transfer oleh KASIR wajib PIN owner/admin — tak ada uang
 *     fisik yang bisa dicocokkan di tutup kasir;
 *   · saldo MINUS adalah DEPOSIT member (mis. nota yang sudah dilunasi lalu
 *     direfund/void): dipakai lebih dulu oleh nota piutang berikutnya, juga
 *     bagi member tanpa batas piutang.
 *
 * Saldo SELALU dihitung dari buku `mutasi_piutang`, tak pernah disimpan.
 * Penjualan piutang memerlukan koneksi: batasnya hanya bisa diperiksa di
 * server, dan transaksi susulan (offline) sudah terjadi — menolaknya di sini
 * berarti barang sudah dibawa pulang tanpa catatan.
 */
import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { BagianBayar, MetodeBayar } from "@kakarut/shared";
import { db, type Tx } from "../../db/client";
import { customers, mutasiPiutang } from "../../db/schema";

type DbAtauTx = typeof db | Tx;

export async function saldoPiutang(exec: DbAtauTx, companyId: string, memberId: string): Promise<number> {
  const [r] = await exec
    .select({ saldo: sql<number>`coalesce(sum(${mutasiPiutang.perubahan}), 0)::float8` })
    .from(mutasiPiutang)
    .where(and(eq(mutasiPiutang.companyId, companyId), eq(mutasiPiutang.memberId, memberId)));
  return r?.saldo ?? 0;
}

/** Bagian piutang sebuah pembayaran: seluruh total bila metodenya `piutang`. */
export function bagianPiutang(metode: MetodeBayar, total: number, bagian: readonly BagianBayar[]): number {
  if (metode === "piutang") return total;
  if (metode !== "campuran") return 0;
  return bagian.find((b) => b.metode === "piutang")?.nominal ?? 0;
}

/** Deposit member = saldo piutang yang MINUS (toko berutang ke member). */
export function depositMember(saldo: number): number {
  return saldo < 0 ? -saldo : 0;
}

/** Sisa ruang berutang: batas − saldo (deposit ikut menambah), tak kurang dari 0. */
export function sisaBatas(batas: number, saldo: number): number {
  return Math.max(0, Math.round((batas - saldo) * 100) / 100);
}

const rp = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

/**
 * Tolak piutang yang tak sah. Pemanggil WAJIB sudah mengunci baris member
 * (`upsertCustomer` meng-UPDATE barisnya di transaksi yang sama), supaya dua
 * nota piutang serentak untuk member yang sama tak sama-sama lolos batas.
 */
export async function pastikanPiutangBoleh(
  tx: Tx,
  p: {
    companyId: string;
    member: { id: string; nama: string } | null;
    piutang: number;
    transaksiSusulan?: boolean;
  },
): Promise<void> {
  if (!(p.piutang > 0)) return;
  if (p.transaksiSusulan) {
    throw new HTTPException(409, { message: "Penjualan piutang memerlukan koneksi" });
  }
  if (!p.member) {
    throw new HTTPException(400, {
      message: "Piutang hanya untuk member — isi nama dan No. WhatsApp pembeli",
    });
  }
  const [m] = await tx
    .select({ batas: customers.batasPiutang })
    .from(customers)
    .where(and(eq(customers.id, p.member.id), eq(customers.companyId, p.companyId)))
    .for("update");
  const batas = m?.batas ?? 0;
  const saldo = await saldoPiutang(tx, p.companyId, p.member.id);
  // Deposit (saldo minus) menambah ruang: yang dicek utang SESUDAH nota ini.
  if (Math.round((saldo + p.piutang) * 100) > Math.round(batas * 100)) {
    const deposit = depositMember(saldo);
    if (batas <= 0) {
      throw new HTTPException(409, {
        message:
          deposit > 0
            ? `Deposit ${p.member.nama} hanya ${rp(deposit)} dan member ini belum diberi batas piutang`
            : `${p.member.nama} belum diberi batas piutang — owner/admin mengaturnya di halaman Piutang`,
      });
    }
    const sisa = sisaBatas(batas, saldo);
    throw new HTTPException(409, {
      message: deposit > 0
        ? `Melebihi batas piutang ${p.member.nama}: sisa ${rp(sisa)} (batas ${rp(batas)} + deposit ${rp(deposit)})`
        : `Melebihi batas piutang ${p.member.nama}: sisa batas ${rp(sisa)} (utang ${rp(saldo)} dari batas ${rp(batas)})`,
    });
  }
}

/** Kunci baris member (`FOR UPDATE`) — 404 bila bukan milik perusahaan ini. */
export async function kunciMember(tx: Tx, companyId: string, memberId: string): Promise<{ id: string; nama: string }> {
  const [m] = await tx
    .select({ id: customers.id, nama: customers.nama })
    .from(customers)
    .where(and(eq(customers.id, memberId), eq(customers.companyId, companyId)))
    .for("update");
  if (!m) throw new HTTPException(404, { message: "Member tidak ditemukan" });
  return m;
}
