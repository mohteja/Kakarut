import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { catatanBatalWajib, dibatalkanDapur, KODE_KATEGORI_BATAL } from "@kakarut/shared";
import type { PesananStatus } from "@kakarut/shared";
import type { Tx } from "../../db/client";
import { pembatalanPesanan } from "../../db/schema";
import { izinRefundKasir, POLA_PIN_REFUND } from "../../lib/pin-refund";
import { BATAS_UANG, pastikanMuat } from "../../lib/batas-angka";

/**
 * PEMBATALAN SEBELUM BAYAR (permintaan pemilik 2026-12-03) — aturan satu
 * rumah untuk ketiga pintu: `DELETE /open-bill/:id`, dan status `batal` per
 * sajian / per kartu open bill di Papan Pesanan.
 *
 * Seperti POS lain: pesanan yang sudah masuk dapur hanya bisa dibatalkan
 * dengan ALASAN (kategori `KATEGORI_BATAL`, "Lainnya" + catatan) dan PIN
 * owner/admin. Yang nilainya nol (bill kosong, baris yang sudah batal) tak
 * perlu izin — tak ada yang hilang.
 */
export const IzinBatalField = {
  kategori: z.enum(KODE_KATEGORI_BATAL).optional(),
  catatan: z.string().trim().max(300).nullish(),
  pin_owner: z.string().regex(POLA_PIN_REFUND, "PIN harus 6 angka").nullish(),
};

export const IzinBatalBody = z.object(IzinBatalField).strict();
export type IzinBatal = z.infer<typeof IzinBatalBody>;

export class AlasanBatalWajib extends HTTPException {
  readonly sebab = "alasan_batal_wajib";
  constructor(message: string) {
    super(400, { message });
  }
}

export interface IzinBatalSah {
  kategori: string;
  catatan: string | null;
  /** owner/admin pemberi PIN; null = yang membatalkan owner/admin sendiri */
  disetujuiOleh: string | null;
}

/** Periksa alasan + PIN. `null` = tak perlu izin (nilai nol). */
export async function periksaIzinBatal(
  auth: { role: string | null; sub: string; company_id: string | null },
  body: IzinBatal,
  nilai: number,
): Promise<IzinBatalSah | null> {
  if (!(nilai > 0)) return null;
  if (!body.kategori) {
    throw new AlasanBatalWajib("Pilih alasan pembatalan — pesanan ini sudah masuk dapur");
  }
  const catatan = body.catatan?.trim() || null;
  if (catatanBatalWajib(body.kategori) && !catatan) {
    throw new AlasanBatalWajib('Tulis catatan untuk alasan "Lainnya"');
  }
  const manajemen = auth.role === "owner" || auth.role === "admin";
  const disetujuiOleh = manajemen
    ? null
    : await izinRefundKasir(auth.company_id!, body.pin_owner, auth.sub, "Pembatalan");
  return { kategori: body.kategori, catatan, disetujuiOleh };
}

export async function catatPembatalan(
  tx: Tx,
  p: {
    companyId: string;
    branchId: string;
    openBillId: string;
    labelBill: string | null;
    item: string;
    nilai: number;
    cakupan: "bill" | "sajian";
    kasirId: string | null;
    userId: string;
    izin: IzinBatalSah;
  },
): Promise<void> {
  await tx.insert(pembatalanPesanan).values({
    companyId: p.companyId,
    branchId: p.branchId,
    openBillId: p.openBillId,
    labelBill: p.labelBill,
    item: p.item,
    nilai: p.nilai,
    cakupan: p.cakupan,
    kategori: p.izin.kategori,
    catatan: p.izin.catatan,
    kasirId: p.kasirId,
    userId: p.userId,
    disetujuiOleh: p.izin.disetujuiOleh,
  });
}

/** Nilai & ringkasan baris yang BENAR-BENAR dibatalkan (yang sudah batal tak dihitung). */
export function ringkasBatal(
  rows: { menuNama: string; hargaSatuan: number; qty: number; status: PesananStatus }[],
): { nilai: number; item: string } {
  const hidup = rows.filter((r) => !dibatalkanDapur(r.status));
  const nilai = Math.round(hidup.reduce((a, r) => a + r.hargaSatuan * r.qty, 0));
  pastikanMuat(nilai, BATAS_UANG, "Nilai pesanan yang dibatalkan");
  return {
    nilai,
    item: hidup.map((r) => `${r.menuNama} ×${Number(r.qty)}`).join(", "),
  };
}
