import { and, eq, inArray, notExists } from "drizzle-orm";
import type { Tx } from "../../db/client";
import { meja, pembayaranMeja, pesananMejaQr } from "../../db/schema";

export async function tolakPermintaanMeja(tx: Tx, companyId: string, mejaId: string) {
  // Pemanggil memegang kunci baris meja sampai seluruh keputusan tersimpan.
  await tx
    .update(pesananMejaQr)
    .set({ status: "ditolak" })
    .where(
      and(
        inArray(
          pesananMejaQr.mejaId,
          tx
            .select({ id: meja.id })
            .from(meja)
            .where(and(eq(meja.companyId, companyId), eq(meja.id, mejaId))),
        ),
        eq(pesananMejaQr.status, "menunggu"),
        notExists(tx.select({ id: pembayaranMeja.id }).from(pembayaranMeja)
          .where(and(eq(pembayaranMeja.companyId, companyId), eq(pembayaranMeja.id, pesananMejaQr.id)))) ,
      ),
    );
}
