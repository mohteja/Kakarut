import { and, desc, eq, lte, sql } from "drizzle-orm";
import { ATURAN_AWAL, type VersiAturanKasir } from "@kakarut/shared";
import { db } from "../../db/client";
import { aturanKasir, mutasiPoin } from "../../db/schema";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function bacaAturan(
  exec: Tx | typeof db,
  companyId: string,
  waktu?: Date,
): Promise<VersiAturanKasir> {
  const [row] = await exec
    .select()
    .from(aturanKasir)
    .where(and(eq(aturanKasir.companyId, companyId), waktu ? lte(aturanKasir.waktu, waktu) : undefined))
    .orderBy(desc(aturanKasir.waktu), desc(aturanKasir.id))
    .limit(1);
  return { versi: row?.id ?? null, aturan: row?.aturan ?? ATURAN_AWAL };
}
export async function saldoPoin(exec: Tx | typeof db, companyId: string, memberId: string) {
  const [row] = await exec
    .select({ saldo: sql<number>`coalesce(sum(${mutasiPoin.perubahan}), 0)::float8` })
    .from(mutasiPoin)
    .where(and(eq(mutasiPoin.companyId, companyId), eq(mutasiPoin.memberId, memberId)));
  return row.saldo;
}
