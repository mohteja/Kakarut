import { and, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { ATURAN_AWAL, levelDariBelanja, type LevelMember, type VersiAturanKasir } from "@kakarut/shared";
import { db } from "../../db/client";
import { aturanKasir, customers, mutasiPoin, pemakaianPromoUltah, sales } from "../../db/schema";
import { tanggalDi } from "../../lib/time";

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

/**
 * STATUS MEMBER UNTUK PROMO — level dan hak ulang tahun pada saat `waktu`.
 *
 * Level otomatis = level tertinggi yang ambangnya terlampaui oleh total
 * belanja BERSIH 12 bulan terakhir (`sales.total` sudah dikurangi refund;
 * nota terhapus tidak dihitung). Level yang DIKUNCI owner menang selama id-nya
 * masih ada di aturan; level yang sudah dihapus jatuh kembali ke otomatis.
 *
 * Ulang tahun = bulan `waktu` (zona waktu usaha) sama dengan bulan lahir, DAN
 * belum ada pemakaian promo ulang tahun di tahun itu.
 */
export async function statusMember(
  exec: Tx | typeof db,
  companyId: string,
  member: { id: string; tanggalLahir: string | null; levelKunci: string | null },
  levels: LevelMember[],
  timeZone: string,
  waktu: Date = new Date(),
) {
  const awal = new Date(waktu.getTime() - 365 * 24 * 3600 * 1000);
  const [row] = await exec
    .select({ belanja: sql<number>`coalesce(sum(${sales.total}), 0)::float8` })
    .from(sales)
    .where(
      and(
        eq(sales.companyId, companyId),
        eq(sales.customerId, member.id),
        isNull(sales.deletedAt),
        gte(sales.waktu, awal),
        lte(sales.waktu, waktu),
      ),
    );
  const belanja = row?.belanja ?? 0;
  const kunci = member.levelKunci ? levels.find((l) => l.id === member.levelKunci) ?? null : null;
  const level = kunci ?? levelDariBelanja(levels, belanja);
  const hariIni = tanggalDi(timeZone, waktu);
  const tahun = Number(hariIni.slice(0, 4));
  let ulangTahun = !!member.tanggalLahir && member.tanggalLahir.slice(5, 7) === hariIni.slice(5, 7);
  if (ulangTahun) {
    const [pakai] = await exec
      .select({ saleId: pemakaianPromoUltah.saleId })
      .from(pemakaianPromoUltah)
      .where(
        and(
          eq(pemakaianPromoUltah.companyId, companyId),
          eq(pemakaianPromoUltah.memberId, member.id),
          eq(pemakaianPromoUltah.tahun, tahun),
        ),
      );
    ulangTahun = !pakai;
  }
  return { belanja, level, levelDikunci: !!kunci, ulangTahun, tahun };
}

/** `statusMember` dari id member — membaca tanggal lahir dan kunci levelnya sendiri. */
export async function statusMemberDariId(
  exec: Tx | typeof db,
  companyId: string,
  memberId: string,
  levels: LevelMember[],
  timeZone: string,
  waktu?: Date,
) {
  const [m] = await exec
    .select({ id: customers.id, tanggalLahir: customers.tanggalLahir, levelKunci: customers.levelKunci })
    .from(customers)
    .where(and(eq(customers.companyId, companyId), eq(customers.id, memberId)));
  return m ? statusMember(exec, companyId, m, levels, timeZone, waktu) : null;
}
