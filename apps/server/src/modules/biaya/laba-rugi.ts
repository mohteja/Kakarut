/**
 * LABA RUGI BULANAN per cabang — keputusan pemilik 2026-12-11 (lihat kepala
 * `packages/shared/src/biaya-operasional.ts`).
 *
 *   pendapatan  = Σ subtotal − Σ diskon + Σ service        (PB1 titipan pajak)
 *   laba kotor  = pendapatan − HPP
 *   total biaya = komisi ojol + gaji + biaya (catatan + kas laci ber-jenis
 *                 biaya) + bagian biaya bersama
 *   laba bersih = laba kotor − total biaya
 *
 * Angka penjualannya SAMA dengan laporan penjualan (`/laporan`): nota pada
 * `sale_date` bulan itu, sesudah refund, nota terhapus tak ikut. Yang tidak
 * dihitung — dan disebut di balasannya supaya tak diam: kas laci yang belum
 * dipilah, periode gaji yang masih draft, biaya rutin yang belum dicatat.
 */
import {
  bagiMenurutBobot,
  hariPeriodeDiBulan,
  KATEGORI_BIAYA,
  porsiBiayaBulan,
  type KategoriBiaya,
  type LabaRugiBaris,
  type LabaRugiDto,
  type NilaiKategoriBiaya,
} from "@kakarut/shared";
import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { biaya, biayaRutin, branches, gajiPeriode, gajiSlip, kasShift, memberships, sales, shifts } from "../../db/schema";

const sen = (n: number) => Math.round(n * 100) / 100;

/** `YYYY-MM` → tanggal pertama & terakhirnya. */
export function rentangBulan(bulan: string): { dari: string; sampai: string } {
  const [t, b] = bulan.split("-").map(Number);
  const akhir = new Date(Date.UTC(t, b, 0)).getUTCDate();
  return { dari: `${bulan}-01`, sampai: `${bulan}-${String(akhir).padStart(2, "0")}` };
}

/** Syarat SQL: catatan biaya yang menanggung bulan berawal `dari`. */
export const biayaMenanggung = (dari: string) =>
  and(lte(biaya.bulan, dari), sql`${biaya.bulan} + (${biaya.jumlahBulan} - 1) * interval '1 month' >= ${dari}::date`);

type Tampung = Map<string | null, Map<KategoriBiaya, number>>;
function tambah(t: Tampung, cabang: string | null, kategori: KategoriBiaya, n: number) {
  const m = t.get(cabang) ?? new Map<KategoriBiaya, number>();
  m.set(kategori, (m.get(kategori) ?? 0) + n);
  t.set(cabang, m);
}
const keDaftar = (m: Map<KategoriBiaya, number> | undefined): NilaiKategoriBiaya[] =>
  KATEGORI_BIAYA.filter((k) => (m?.get(k) ?? 0) !== 0).map((k) => ({ kategori: k, nominal: sen(m!.get(k)!) }));

export async function hitungLabaRugi(p: {
  companyId: string;
  bulan: string;
  tz: string;
  /** null = semua cabang */
  branchId: string | null;
}): Promise<LabaRugiDto> {
  const { dari, sampai } = rentangBulan(p.bulan);

  const daftarCabang = await db
    .select({ id: branches.id, nama: branches.nama, tipe: branches.tipe, aktif: branches.isActive })
    .from(branches)
    .where(eq(branches.companyId, p.companyId))
    .orderBy(branches.createdAt, branches.id);

  const jual = await db
    .select({
      branch_id: sales.branchId,
      omzet: sql<number>`coalesce(sum(${sales.subtotal}), 0)::float8`,
      diskon: sql<number>`coalesce(sum(${sales.diskon}), 0)::float8`,
      service: sql<number>`coalesce(sum((${sales.pos}->>'service')::numeric), 0)::float8`,
      komisi: sql<number>`coalesce(sum((${sales.pos}->>'komisi')::numeric), 0)::float8`,
      hpp: sql<number>`coalesce(sum(${sales.totalHpp}), 0)::float8`,
    })
    .from(sales)
    .where(
      and(
        eq(sales.companyId, p.companyId),
        gte(sales.saleDate, dari),
        lte(sales.saleDate, sampai),
        isNull(sales.deletedAt),
      ),
    )
    .groupBy(sales.branchId);
  const jualPer = new Map(jual.map((r) => [r.branch_id, r]));

  // Biaya yang dicatat — porsi bulan ini.
  const biayaTampung: Tampung = new Map();
  const catatan = await db
    .select({
      branch_id: biaya.branchId,
      kategori: biaya.kategori,
      nominal: biaya.nominal,
      bulan: biaya.bulan,
      jumlah_bulan: biaya.jumlahBulan,
    })
    .from(biaya)
    .where(and(eq(biaya.companyId, p.companyId), biayaMenanggung(dari)));
  for (const r of catatan) {
    tambah(biayaTampung, r.branch_id, r.kategori, porsiBiayaBulan(r.nominal, r.bulan, r.jumlah_bulan, p.bulan));
  }

  // Kas laci: tanggal kejadian di zona perusahaan.
  const tanggalKas = sql`(${kasShift.waktu} at time zone ${p.tz})::date`;
  const kas = await db
    .select({
      branch_id: shifts.branchId,
      jenis_keluar: kasShift.jenisKeluar,
      kategori: kasShift.kategoriBiaya,
      nominal: sql<number>`coalesce(sum(${kasShift.nominal}), 0)::float8`,
      jumlah: sql<number>`count(*)::int`,
    })
    .from(kasShift)
    .innerJoin(shifts, eq(shifts.id, kasShift.shiftId))
    .where(
      and(
        eq(shifts.companyId, p.companyId),
        eq(kasShift.jenis, "keluar"),
        sql`${tanggalKas} between ${dari}::date and ${sampai}::date`,
      ),
    )
    .groupBy(shifts.branchId, kasShift.jenisKeluar, kasShift.kategoriBiaya);
  const belumDipilah = { jumlah: 0, nominal: 0 };
  for (const r of kas) {
    if (r.jenis_keluar === "biaya" && r.kategori) tambah(biayaTampung, r.branch_id, r.kategori, r.nominal);
    else if (r.jenis_keluar == null && (p.branchId == null || r.branch_id === p.branchId)) {
      belumDipilah.jumlah += r.jumlah;
      belumDipilah.nominal += r.nominal;
    }
  }

  // Gaji: bruto slip final/dibayar, porsi hari periode yang jatuh di bulan ini.
  const slip = await db
    .select({
      branch_id: memberships.branchId,
      mulai: gajiPeriode.mulai,
      selesai: gajiPeriode.selesai,
      bruto: sql<number>`greatest(coalesce((${gajiSlip.rincian}->>'bruto')::numeric, ${gajiSlip.total}), 0)::float8`,
    })
    .from(gajiSlip)
    .innerJoin(gajiPeriode, eq(gajiPeriode.id, gajiSlip.periodeId))
    // cabang karyawan = cabang keanggotaannya di perusahaan ini (tanpa
    // cabang — admin/finance kantor — jadi gaji bersama)
    .leftJoin(memberships, and(eq(memberships.userId, gajiSlip.userId), eq(memberships.companyId, p.companyId)))
    .where(
      and(
        eq(gajiSlip.companyId, p.companyId),
        eq(gajiPeriode.companyId, p.companyId),
        inArray(gajiPeriode.status, ["final", "dibayar"]),
        lte(gajiPeriode.mulai, sampai),
        gte(gajiPeriode.selesai, dari),
      ),
    );
  const gajiPer = new Map<string | null, number>();
  for (const r of slip) {
    const { hari, panjang } = hariPeriodeDiBulan(r.mulai, r.selesai, p.bulan);
    if (!panjang || !hari) continue;
    gajiPer.set(r.branch_id, (gajiPer.get(r.branch_id) ?? 0) + sen((r.bruto * hari) / panjang));
  }
  const [draft] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(gajiPeriode)
    .where(
      and(
        eq(gajiPeriode.companyId, p.companyId),
        eq(gajiPeriode.status, "draft"),
        lte(gajiPeriode.mulai, sampai),
        gte(gajiPeriode.selesai, dari),
      ),
    );

  const [rutin] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(biayaRutin)
    .where(
      and(
        eq(biayaRutin.companyId, p.companyId),
        eq(biayaRutin.aktif, true),
        p.branchId ? sql`(${biayaRutin.branchId} = ${p.branchId} or ${biayaRutin.branchId} is null)` : undefined,
        sql`not exists (select 1 from ${biaya} where ${biaya.rutinId} = ${biayaRutin.id} and ${biaya.bulan} = ${dari}::date)`,
      ),
    );

  // Biaya bersama = catatan tanpa cabang + gaji karyawan tanpa cabang.
  const biayaBersama = keDaftar(biayaTampung.get(null));
  const gajiBersama = sen(gajiPer.get(null) ?? 0);
  const totalBersama = sen(biayaBersama.reduce((a, x) => a + x.nominal, gajiBersama));

  const cabangDikenal = new Set(daftarCabang.map((b) => b.id));
  const baris = daftarCabang.map((b): LabaRugiBaris => {
    const j = jualPer.get(b.id);
    const omzet = sen(j?.omzet ?? 0);
    const diskon = sen(j?.diskon ?? 0);
    const service = sen(j?.service ?? 0);
    const pendapatan = sen(omzet - diskon + service);
    const hpp = sen(j?.hpp ?? 0);
    return {
      branch_id: b.id,
      cabang_nama: b.nama,
      omzet,
      diskon,
      service,
      pendapatan,
      hpp,
      laba_kotor: sen(pendapatan - hpp),
      komisi_ojol: sen(j?.komisi ?? 0),
      gaji: sen(gajiPer.get(b.id) ?? 0),
      biaya: keDaftar(biayaTampung.get(b.id)),
      biaya_bersama: 0,
      total_biaya: 0,
      laba_bersih: 0,
    };
  });

  // Penanggung biaya bersama: cabang yang berjualan bulan ini, atau — bila
  // belum ada penjualan sama sekali — seluruh cabang toko yang aktif (rata).
  const penanggung = baris.filter((r) => r.pendapatan > 0);
  const calon = penanggung.length
    ? penanggung
    : baris.filter((r) => daftarCabang.find((b) => b.id === r.branch_id && b.tipe === "store" && b.aktif));
  const bagian = bagiMenurutBobot(totalBersama, calon.map((r) => r.pendapatan));
  calon.forEach((r, i) => {
    r.biaya_bersama = bagian[i];
  });
  for (const r of baris) {
    const biayaSendiri = r.biaya.reduce((a, x) => a + x.nominal, 0);
    r.total_biaya = sen(r.komisi_ojol + r.gaji + biayaSendiri + r.biaya_bersama);
    r.laba_bersih = sen(r.laba_kotor - r.total_biaya);
  }

  const ada = (r: LabaRugiBaris) =>
    r.pendapatan !== 0 || r.hpp !== 0 || r.total_biaya !== 0 ||
    daftarCabang.some((b) => b.id === r.branch_id && b.aktif);
  const tampil = p.branchId ? baris.filter((r) => r.branch_id === p.branchId) : baris.filter(ada);

  let total: LabaRugiBaris;
  if (p.branchId) {
    total = tampil[0] ?? kosong(p.branchId, "");
  } else {
    total = kosong(null, "Semua cabang");
    const kategori = new Map<KategoriBiaya, number>();
    for (const r of baris) {
      for (const k of ["omzet", "diskon", "service", "pendapatan", "hpp", "laba_kotor", "komisi_ojol", "gaji",
        "biaya_bersama"] as const) {
        total[k] = sen(total[k] + r[k]);
      }
      for (const x of r.biaya) kategori.set(x.kategori, (kategori.get(x.kategori) ?? 0) + x.nominal);
    }
    // Tak ada penanggung (perusahaan tanpa cabang toko aktif): biaya bersama
    // tetap masuk gabungan utuh.
    if (!calon.length) total.biaya_bersama = totalBersama;
    // Cabang yang sudah tiada tak punya baris; catatannya tetap masuk gabungan.
    for (const [cab, m] of biayaTampung) {
      if (cab != null && !cabangDikenal.has(cab)) for (const [k, n] of m) kategori.set(k, (kategori.get(k) ?? 0) + n);
    }
    total.biaya = keDaftar(kategori);
    total.total_biaya = sen(total.komisi_ojol + total.gaji + total.biaya.reduce((a, x) => a + x.nominal, 0) +
      total.biaya_bersama);
    total.laba_bersih = sen(total.laba_kotor - total.total_biaya);
  }

  return {
    bulan: p.bulan,
    dari,
    sampai,
    cabang: tampil,
    total,
    bersama: { gaji: gajiBersama, biaya: biayaBersama, total: totalBersama },
    kas_laci_belum_dipilah: { jumlah: belumDipilah.jumlah, nominal: sen(belumDipilah.nominal) },
    rutin_belum: rutin?.n ?? 0,
    gaji_draft: draft?.n ?? 0,
  };
}

function kosong(branchId: string | null, nama: string): LabaRugiBaris {
  return {
    branch_id: branchId,
    cabang_nama: nama,
    omzet: 0,
    diskon: 0,
    service: 0,
    pendapatan: 0,
    hpp: 0,
    laba_kotor: 0,
    komisi_ojol: 0,
    gaji: 0,
    biaya: [],
    biaya_bersama: 0,
    total_biaya: 0,
    laba_bersih: 0,
  };
}
