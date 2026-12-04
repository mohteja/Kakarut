import { and, eq, inArray, isNotNull, lt } from "drizzle-orm";
import { db } from "../../db/client";
import {
  pembayaranMeja as bayar,
  pesananMejaQr as order,
  perubahanQrStatis as versi,
} from "../../db/schema";
export async function kedaluwarsakanStatis() {
  await db.transaction(async (tx) => {
    const habis = await tx
      .update(bayar)
      .set({ status: "kedaluwarsa" })
      .where(
        and(
          isNotNull(bayar.versiStatisId),
          eq(bayar.status, "pending"),
          lt(bayar.berakhir, new Date()),
        ),
      )
      .returning({ id: bayar.id });
    if (habis.length)
      await tx
        .update(order)
        .set({ status: "ditolak" })
        .where(
          inArray(
            order.id,
            habis.map((r) => r.id),
          ),
        );
    await tx
      .update(versi)
      .set({ status: "batal", isi: null, otp: null })
      .where(
        and(
          eq(versi.status, "usulan"),
          lt(versi.dibuat, new Date(Date.now() - 600_000)),
        ),
      );
  });
}
