/**
 * RESERVASI MEJA — aturan bisnisnya di kepala tabel `reservasi` (schema.ts).
 *
 * Saldo DP SELALU dihitung dari buku `mutasi_dp_reservasi`, tak pernah
 * disimpan. Setiap penulisan yang memeriksa saldo lebih dulu mengunci baris
 * reservasinya (`kunciReservasi`), supaya dua kasir serentak tak sama-sama
 * memakai DP yang sama.
 */
import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { BagianBayar, MetodeBayar, StatusReservasi } from "@kakarut/shared";
import { db, type Tx } from "../../db/client";
import { mutasiDpReservasi, reservasi } from "../../db/schema";

type DbAtauTx = typeof db | Tx;

export async function saldoDp(exec: DbAtauTx, companyId: string, reservasiId: string): Promise<number> {
  const [r] = await exec
    .select({ saldo: sql<number>`coalesce(sum(${mutasiDpReservasi.perubahan}), 0)::float8` })
    .from(mutasiDpReservasi)
    .where(and(eq(mutasiDpReservasi.companyId, companyId), eq(mutasiDpReservasi.reservasiId, reservasiId)));
  return r?.saldo ?? 0;
}

/** Bagian DP sebuah pembayaran: seluruh total bila metodenya `dp`. */
export function bagianDp(metode: MetodeBayar, total: number, bagian: readonly BagianBayar[]): number {
  if (metode === "dp") return total;
  if (metode !== "campuran") return 0;
  return bagian.find((b) => b.metode === "dp")?.nominal ?? 0;
}

/** Kunci baris reservasi (FOR UPDATE) dan pulangkan isinya; 404 bila tak ada. */
export async function kunciReservasi(tx: Tx, companyId: string, id: string) {
  const [r] = await tx
    .select()
    .from(reservasi)
    .where(and(eq(reservasi.companyId, companyId), eq(reservasi.id, id)))
    .for("update");
  if (!r) throw new HTTPException(404, { message: "Reservasi tidak ditemukan" });
  return r;
}

/** Status yang masih "hidup" — boleh menerima DP, dipakai, diubah. */
export const RESERVASI_AKTIF: readonly StatusReservasi[] = ["menunggu", "dikonfirmasi", "datang"];

export function nomorReservasi(clientRef: string) {
  return `RSV-${clientRef.replaceAll("-", "").slice(0, 8).toUpperCase()}`;
}

export const rp = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

/**
 * Syarat memakai DP di sebuah nota. Pemanggil sudah memegang kunci reservasi.
 * DP memerlukan koneksi: saldonya hanya bisa diperiksa di server.
 */
export async function pastikanDpBoleh(
  tx: Tx,
  p: { companyId: string; branchId: string; reservasiId: string | null | undefined; dp: number; transaksiSusulan?: boolean },
) {
  if (!(p.dp > 0)) return;
  if (p.transaksiSusulan) throw new HTTPException(409, { message: "Pembayaran dengan DP reservasi memerlukan koneksi" });
  if (!p.reservasiId) throw new HTTPException(400, { message: "Pilih reservasi yang DP-nya dipakai" });
  const r = await kunciReservasi(tx, p.companyId, p.reservasiId);
  if (r.branchId !== p.branchId) throw new HTTPException(409, { message: "Reservasi ini untuk cabang lain" });
  if (r.status !== "dikonfirmasi" && r.status !== "datang") {
    throw new HTTPException(409, { message: `Reservasi ${r.nomor} tidak aktif — DP-nya tak bisa dipakai` });
  }
  const saldo = await saldoDp(tx, p.companyId, r.id);
  if (Math.round(p.dp * 100) > Math.round(saldo * 100)) {
    throw new HTTPException(409, { message: `DP reservasi ${r.nama} tinggal ${rp(saldo)}` });
  }
}

/**
 * Kunci baris cabang tujuan formulir publik: hitungan "menunggu per WA" dan
 * sisipan sesudahnya jadi satu langkah — dua kiriman serentak dari nomor yang
 * sama tak bisa sama-sama lolos batas.
 */
export async function kunciCabangReservasi(tx: Tx, companyId: string, branchId: string) {
  await tx.execute(sql`SELECT id FROM branches WHERE id = ${branchId} AND company_id = ${companyId} FOR UPDATE`);
}
