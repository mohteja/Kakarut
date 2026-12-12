/**
 * Pencatat antrean keluar ke TeraKuntansi.
 *
 * Dipanggil DI DALAM transaksi pemanggil (jual, refund, batal, hapus, pulih).
 * Kejadian dan perubahan penjualannya tersimpan bersama atau gagal bersama —
 * itu yang membuat "semua transaksi tercatat" bisa dijamin, bukan diharapkan.
 *
 * Perusahaan yang belum disambungkan tidak menulis apa pun: satu bacaan kunci
 * utama, lalu pulang.
 */
import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "../../db/client";
import { antreanTera, branches, companies, refundPayments, salePayments, saleRefunds, sales, sambunganTera } from "../../db/schema";
import { kunciAntrean } from "../../lib/kunci";
import { profilNegara } from "@kakarut/shared";
import { tanggalDi } from "../../lib/time";
import { type BagianUang, type BarisKejadian, type JenisKejadian, type KeadaanNota, susunKejadian } from "./kejadian";

type Metode = "tunai" | "qris" | "transfer";

export interface NotaUntukTera {
  id: string;
  companyId: string;
  branchId: string;
  nomor: string;
}

/**
 * Mata uang dan jenis pajak perusahaan, diturunkan dari negaranya
 * (`profilNegara`): Indonesia → IDR + PB1, Saudi → SAR + VAT.
 */
export function profilFiskal(company: { timezone: string; pb1Enabled: boolean; negara?: string | null }) {
  const profil = profilNegara(company.negara);
  return {
    zona: company.timezone,
    mataUang: profil.mataUang,
    pajak: company.pb1Enabled ? profil.pajak : ("none" as const),
  };
}

export async function catatKejadianTera(
  tx: Tx,
  p: {
    jenis: JenisKejadian;
    nota: NotaUntukTera;
    /** kosong = dibaca dari cabang nota (hanya bila perusahaan tersambung) */
    cabangNama?: string;
    terjadi: Date;
    /**
     * Tanggal bisnis kejadian INI. Kosong = dihitung dari `terjadi` di zona
     * perusahaan (refund hari berikutnya ≠ tanggal nota asalnya).
     */
    tanggalBisnis?: string;
    sebelum: KeadaanNota | null;
    sesudah: KeadaanNota | null;
    pembayaran: BagianUang[];
    baris?: BarisKejadian[];
  },
): Promise<void> {
  const [sambungan] = await tx
    .select({ companyId: sambunganTera.companyId })
    .from(sambunganTera)
    .where(eq(sambunganTera.companyId, p.nota.companyId));
  if (!sambungan) return;
  const [company] = await tx
    .select({ timezone: companies.timezone, pb1Enabled: companies.pb1Enabled, negara: companies.negara })
    .from(companies)
    .where(eq(companies.id, p.nota.companyId));
  if (!company) return;
  const profil = profilFiskal(company);
  let cabangNama = p.cabangNama;
  if (cabangNama === undefined) {
    const [cabang] = await tx
      .select({ nama: branches.nama })
      .from(branches)
      .where(and(eq(branches.companyId, p.nota.companyId), eq(branches.id, p.nota.branchId)));
    cabangNama = cabang?.nama ?? "";
  }

  /*
   * Nomor urut per nota. MAX+1 dijaga kunci antrean per nota — tidak
   * bergantung pada pemanggil yang kebetulan sudah memegang baris notanya —
   * dan indeks unik (company, sale, urutan) lapis keduanya.
   */
  await kunciAntrean(tx, "tera-urutan", p.nota.companyId, p.nota.id);
  const [terakhir] = await tx
    .select({ n: sql<number>`COALESCE(MAX(${antreanTera.urutan}), 0)::int` })
    .from(antreanTera)
    .where(and(eq(antreanTera.companyId, p.nota.companyId), eq(antreanTera.saleId, p.nota.id)));
  const urutan = (terakhir?.n ?? 0) + 1;

  await tx.insert(antreanTera).values({
    companyId: p.nota.companyId,
    branchId: p.nota.branchId,
    saleId: p.nota.id,
    urutan,
    jenis: p.jenis,
    isi: susunKejadian({
      jenis: p.jenis,
      saleId: p.nota.id,
      urutan,
      nomor: p.nota.nomor,
      terjadi: p.terjadi,
      tanggalBisnis: p.tanggalBisnis ?? tanggalDi(profil.zona, p.terjadi),
      zona: profil.zona,
      mataUang: profil.mataUang,
      pajak: profil.pajak,
      cabang: { id: p.nota.branchId, nama: cabangNama },
      sebelum: p.sebelum,
      sesudah: p.sesudah,
      pembayaran: p.pembayaran,
      baris: p.baris,
    }),
  });
}

/**
 * Uang yang MASIH dipegang dari satu nota, per metode: pembayaran awal
 * dikurangi semua pengembalian (yang bisa lewat metode lain).
 *
 * Dipakai saat nota dihapus/dipulihkan: yang dibalik di buku harus persis
 * sisa yang masih tercatat, bukan total awalnya.
 */
export async function uangBersihNota(
  tx: Tx,
  nota: { id: string; companyId: string; metodeBayar: Metode | "campuran"; total: number; refundTotal: number },
): Promise<BagianUang[]> {
  const sen = (n: number) => Math.round(n * 100);
  const per = new Map<Metode, number>();
  const tambah = (m: Metode, s: number) => per.set(m, (per.get(m) ?? 0) + s);

  if (nota.metodeBayar === "campuran") {
    // Dijumlah per metode di database: paling banyak tiga baris, berapa pun
    // potongan pembayarannya.
    const bagian = await tx
      .select({ metode: salePayments.metode, sen: sql<string>`COALESCE(SUM(ROUND(${salePayments.nominal} * 100)), 0)` })
      .from(salePayments)
      .innerJoin(sales, eq(sales.id, salePayments.saleId))
      .where(and(eq(sales.companyId, nota.companyId), eq(salePayments.saleId, nota.id)))
      .groupBy(salePayments.metode);
    for (const b of bagian) if (b.metode !== "campuran") tambah(b.metode, Number(b.sen));
  } else {
    tambah(nota.metodeBayar, sen(nota.total) + sen(nota.refundTotal));
  }

  // Pengembalian dijumlah per metode di database.
  if (nota.metodeBayar === "campuran") {
    // Refund nota campuran menyimpan rinciannya di `refund_payments`.
    const rinci = await tx
      .select({ metode: refundPayments.metode, sen: sql<string>`COALESCE(SUM(ROUND(${refundPayments.nominal} * 100)), 0)` })
      .from(refundPayments)
      .innerJoin(saleRefunds, eq(saleRefunds.id, refundPayments.refundId))
      .where(and(eq(saleRefunds.companyId, nota.companyId), eq(saleRefunds.saleId, nota.id)))
      .groupBy(refundPayments.metode);
    for (const r of rinci) if (r.metode !== "campuran") tambah(r.metode, -Number(r.sen));
  } else {
    // SATU baris, berapa pun kali nota itu direfund: tiap metode dijumlah di
    // kolomnya sendiri. Baris lama tanpa metode kembali pulang lewat metode
    // bayar notanya.
    const [kembali] = await tx
      .select({
        tunai: sql<string>`COALESCE(SUM(ROUND(${saleRefunds.nominal} * 100)) FILTER (WHERE ${saleRefunds.metodeKembali} = 'tunai'), 0)`,
        qris: sql<string>`COALESCE(SUM(ROUND(${saleRefunds.nominal} * 100)) FILTER (WHERE ${saleRefunds.metodeKembali} = 'qris'), 0)`,
        transfer: sql<string>`COALESCE(SUM(ROUND(${saleRefunds.nominal} * 100)) FILTER (WHERE ${saleRefunds.metodeKembali} = 'transfer'), 0)`,
        tanpa: sql<string>`COALESCE(SUM(ROUND(${saleRefunds.nominal} * 100)) FILTER (WHERE ${saleRefunds.metodeKembali} IS NULL), 0)`,
      })
      .from(saleRefunds)
      .where(and(eq(saleRefunds.companyId, nota.companyId), eq(saleRefunds.saleId, nota.id)));
    if (kembali) {
      tambah("tunai", -Number(kembali.tunai));
      tambah("qris", -Number(kembali.qris));
      tambah("transfer", -Number(kembali.transfer));
      tambah(nota.metodeBayar, -Number(kembali.tanpa));
    }
  }
  return [...per].filter(([, s]) => s !== 0).map(([metode, s]) => ({ metode, nominal: s / 100 }));
}

export const keadaan = (s: {
  subtotal: number;
  diskon: number;
  pb1Amount: number;
  total: number;
  totalHpp: number;
  pos: { service: number } | null;
}): KeadaanNota => ({
  subtotal: s.subtotal,
  diskon: s.diskon,
  service: s.pos?.service ?? 0,
  pajak: s.pb1Amount,
  total: s.total,
  hpp: s.totalHpp,
});
