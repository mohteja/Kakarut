/**
 * Penerbit dokumen fiskal ZATCA — dipanggil DI DALAM transaksi jual/refund.
 *
 * Faktur dan penjualannya tersimpan bersama atau gagal bersama: tak ada
 * penjualan Saudi (di cabang yang unitnya aktif) tanpa faktur bertanda, dan
 * tak ada nomor urut faktur yang terbakar oleh transaksi yang batal.
 *
 * RANTAI: baris unit dikunci (FOR UPDATE) → ICV naik satu → PIH = hash
 * dokumen sebelumnya → dokumen ditandatangani → hash barunya disimpan di unit.
 * Dua kasir di satu cabang antre di kunci itu; tak mungkin ada dua dokumen
 * dengan ICV sama (dan indeks unik menjaganya sekali lagi).
 *
 * Cabang tanpa unit aktif tidak menerbitkan apa pun dan penjualannya jalan
 * seperti biasa — itu keadaan sah bagi usaha yang belum wajib/terdaftar.
 */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { Tx } from "../../db/client";
import { companies, zatcaDokumen, zatcaUnit } from "../../db/schema";
import { tanggalDi } from "../../lib/time";
import { duaDesimal, susunDokumen, type BarisDokumen, type IsiDokumen, type KodeBayar, type PenjualZatca } from "./dokumen";
import { GalatZatca } from "./galat";
import { bukaZatca } from "./klien";
import { bacaSertifikat } from "./sertifikat";
import { tandaTanganiDokumen } from "./tanda";

export interface FiskalNota {
  /** isi QR (base64 TLV) untuk struk */
  qr: string;
  nomor: string;
  jenis: "faktur" | "nota_kredit";
  /** nomor VAT penjual — tercetak di kepala faktur */
  nomor_vat: string;
}

const halalah = (n: number) => Math.round(n * 100);

export function jamDi(zona: string, d: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: zona, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(d);
}

const KODE_BAYAR: Record<string, KodeBayar> = { tunai: "10", qris: "48", transfer: "42" };
export const kodeBayar = (metode: string): KodeBayar => KODE_BAYAR[metode] ?? "1";

export function penjualDari(p: typeof zatcaUnit.$inferSelect["penjual"]): PenjualZatca {
  return {
    nama: p.nama,
    nomorVat: p.nomorVat,
    idLain: { skema: "CRN", nilai: p.crn },
    alamat: { jalan: p.jalan, noBangunan: p.noBangunan, distrik: p.distrik, kota: p.kota, kodePos: p.kodePos, noTambahan: p.noTambahan },
  };
}

type Unit = typeof zatcaUnit.$inferSelect;

async function unitAktifTerkunci(tx: Tx, companyId: string, branchId: string): Promise<Unit | null> {
  const [unit] = await tx
    .select()
    .from(zatcaUnit)
    .where(and(eq(zatcaUnit.companyId, companyId), eq(zatcaUnit.branchId, branchId), eq(zatcaUnit.status, "aktif")))
    .for("update");
  return unit ?? null;
}

/**
 * Menandatangani `isi` sebagai dokumen berikutnya di rantai unit, lalu
 * menyimpannya. `harapan` = angka yang SUDAH diputuskan kasir; dokumen yang
 * totalnya berbeda satu halalah pun tidak diterbitkan.
 */
async function terbitkan(
  tx: Tx,
  unit: Unit,
  p: {
    saleId: string;
    jenis: "faktur" | "nota_kredit";
    nomor: string;
    terbit: Date;
    zona: string;
    baris: BarisDokumen[];
    potongan: number;
    biaya: number;
    tarif: number;
    vat?: number;
    metode: string;
    acuan?: { nomor: string; alasan: string };
    harapan: { total: number; vat: number };
  },
): Promise<FiskalNota> {
  if (!unit.sertifikat) throw new HTTPException(409, { message: "Unit ZATCA cabang ini belum punya sertifikat." });
  const uuid = randomUUID();
  const isi: IsiDokumen = {
    jenis: p.jenis,
    nomor: p.nomor,
    uuid,
    tanggal: tanggalDi(p.zona, p.terbit),
    jam: jamDi(p.zona, p.terbit),
    icv: unit.icv + 1,
    pih: unit.hashTerakhir,
    penjual: penjualDari(unit.penjual),
    baris: p.baris,
    potongan: p.potongan,
    biaya: p.biaya,
    tarifVat: p.tarif,
    kodeBayar: kodeBayar(p.metode),
    acuan: p.acuan,
    vat: p.vat,
  };
  let dok;
  try {
    dok = susunDokumen(isi);
  } catch (e) {
    // Hanya kalimat mesin fiskal sendiri yang diteruskan; galat lain naik apa adanya ke penangan 500.
    if (!(e instanceof GalatZatca)) throw e;
    const alasan = e.alasan.replace(/^Dokumen ZATCA tidak sah: /, "");
    throw new HTTPException(409, { message: `Faktur ZATCA tidak dapat diterbitkan: ${alasan}` });
  }
  if (dok.total.total !== halalah(p.harapan.total) || dok.total.vat !== halalah(p.harapan.vat)) {
    throw new HTTPException(409, {
      message:
        `Faktur ZATCA tidak dapat diterbitkan: totalnya (SAR ${duaDesimal(dok.total.total)}, VAT ${duaDesimal(dok.total.vat)}) ` +
        "berbeda dari hitungan kasir. Periksa setelan VAT dan service di Pengaturan.",
    });
  }
  const bertanda = tandaTanganiDokumen(
    dok,
    { namaPenjual: isi.penjual.nama, nomorVat: isi.penjual.nomorVat, tanggal: isi.tanggal, jam: isi.jam },
    { kunciPrivatPem: bukaZatca(unit.companyId, unit.branchId, "kunci", unit.kunci), sertifikat: bacaSertifikat(unit.sertifikat) },
    p.terbit,
  );
  await tx.insert(zatcaDokumen).values({
    id: uuid,
    companyId: unit.companyId,
    branchId: unit.branchId,
    unitId: unit.id,
    saleId: p.saleId,
    jenis: p.jenis,
    nomor: p.nomor,
    icv: isi.icv,
    hash: bertanda.hash,
    pih: isi.pih,
    xml: bertanda.xml,
    qr: bertanda.qr,
    total: dok.total.total / 100,
    vat: dok.total.vat / 100,
    tarif: p.tarif,
    terbit: p.terbit,
  });
  await tx.update(zatcaUnit).set({ icv: isi.icv, hashTerakhir: bertanda.hash }).where(eq(zatcaUnit.id, unit.id));
  return { qr: bertanda.qr, nomor: p.nomor, jenis: p.jenis, nomor_vat: isi.penjual.nomorVat };
}

export interface NotaUntukZatca {
  id: string;
  companyId: string;
  branchId: string;
  nomor: string;
  waktu: Date;
  subtotal: number;
  diskon: number;
  pb1Amount: number;
  total: number;
  metodeBayar: string;
  pos: { service: number; service_kena_pb1?: boolean } | null;
}

/** Faktur sederhana untuk sebuah penjualan baru. `null` = cabang tanpa unit aktif. */
export async function terbitkanFaktur(
  tx: Tx,
  p: {
    /** Perusahaan dari TOKEN pemanggil — bukan dibaca dari barisnya. */
    companyId: string;
    nota: NotaUntukZatca;
    baris: { nama: string; qty: number; hargaSatuan: number; lineTotal: number }[];
  },
): Promise<FiskalNota | null> {
  const [perusahaan] = await tx
    .select({ negara: companies.negara, timezone: companies.timezone, pb1Enabled: companies.pb1Enabled, pb1Rate: companies.pb1Rate })
    .from(companies)
    .where(eq(companies.id, p.companyId));
  if (perusahaan?.negara !== "SA") return null;
  const unit = await unitAktifTerkunci(tx, p.companyId, p.nota.branchId);
  if (!unit) return null;
  if (!perusahaan.pb1Enabled || !(perusahaan.pb1Rate > 0)) {
    throw new HTTPException(409, { message: "Cabang ini menerbitkan faktur ZATCA, jadi VAT harus menyala di Pengaturan." });
  }
  const service = p.nota.pos?.service ?? 0;
  if (service > 0 && !p.nota.pos?.service_kena_pb1) {
    throw new HTTPException(409, { message: "Faktur ZATCA: biaya service harus dikenai VAT. Ubah di Aturan Kasir." });
  }
  return terbitkan(tx, unit, {
    saleId: p.nota.id,
    jenis: "faktur",
    nomor: p.nota.nomor,
    terbit: p.nota.waktu,
    zona: perusahaan.timezone,
    baris: p.baris.map((b) => ({ nama: b.nama, qty: b.qty, hargaSatuan: b.hargaSatuan, jumlah: b.lineTotal })),
    potongan: p.nota.diskon,
    biaya: service,
    tarif: perusahaan.pb1Rate,
    metode: p.nota.metodeBayar,
    harapan: { total: p.nota.total, vat: p.nota.pb1Amount },
  });
}

/**
 * Nota kredit untuk SATU kejadian refund/batal: selisih angka nota sebelum
 * dan sesudahnya, merujuk faktur asal. `null` = nota itu tak pernah
 * difakturkan (dijual sebelum unit aktif) — tak ada yang perlu dikoreksi.
 */
export async function terbitkanNotaKredit(
  tx: Tx,
  p: {
    companyId: string;
    branchId: string;
    saleId: string;
    zona: string;
    baris: { nama: string; qty: number; hargaSatuan: number }[];
    /** selisih POSITIF: sebelum − sesudah */
    selisih: { diskon: number; service: number; pajak: number; total: number };
    alasan: string;
    metode: string;
  },
): Promise<FiskalNota | null> {
  const [faktur] = await tx
    .select({ nomor: zatcaDokumen.nomor, tarif: zatcaDokumen.tarif })
    .from(zatcaDokumen)
    .where(and(eq(zatcaDokumen.companyId, p.companyId), eq(zatcaDokumen.saleId, p.saleId), eq(zatcaDokumen.jenis, "faktur")));
  if (!faktur) return null;
  if (halalah(p.selisih.total) <= 0) return null;
  const unit = await unitAktifTerkunci(tx, p.companyId, p.branchId);
  if (!unit) {
    throw new HTTPException(409, { message: "Nota ini sudah difakturkan ke ZATCA, tetapi unit penerbit cabangnya tidak aktif. Aktifkan lagi sebelum refund." });
  }
  const [{ n }] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(zatcaDokumen)
    .where(and(eq(zatcaDokumen.companyId, p.companyId), eq(zatcaDokumen.saleId, p.saleId), eq(zatcaDokumen.jenis, "nota_kredit")));
  return terbitkan(tx, unit, {
    saleId: p.saleId,
    jenis: "nota_kredit",
    nomor: `${faktur.nomor}-K${n + 1}`,
    terbit: new Date(),
    zona: p.zona,
    baris: p.baris.map((b) => ({ nama: b.nama, qty: b.qty, hargaSatuan: b.hargaSatuan, jumlah: Math.round(b.hargaSatuan * b.qty * 100) / 100 })),
    potongan: p.selisih.diskon,
    biaya: p.selisih.service,
    tarif: faktur.tarif,
    // Pajak yang dikembalikan sudah diputuskan rumus refund kasir (sebanding
    // porsi); nota kredit melaporkan angka itu, bukan menghitung versinya sendiri.
    vat: p.selisih.pajak,
    metode: p.metode,
    acuan: { nomor: faktur.nomor, alasan: p.alasan.trim() || "Refund" },
    harapan: { total: p.selisih.total, vat: p.selisih.pajak },
  });
}

/** Faktur sebuah nota untuk dicetak ulang di struk (QR + nomor). */
export async function fiskalNota(dbAtauTx: Pick<Tx, "select">, companyId: string, saleId: string): Promise<FiskalNota | null> {
  const [f] = await dbAtauTx
    .select({ qr: zatcaDokumen.qr, nomor: zatcaDokumen.nomor, penjual: zatcaUnit.penjual })
    .from(zatcaDokumen)
    .innerJoin(zatcaUnit, and(eq(zatcaUnit.id, zatcaDokumen.unitId), eq(zatcaUnit.companyId, zatcaDokumen.companyId)))
    .where(and(eq(zatcaDokumen.companyId, companyId), eq(zatcaDokumen.saleId, saleId), eq(zatcaDokumen.jenis, "faktur")));
  return f ? { qr: f.qr, nomor: f.nomor, jenis: "faktur", nomor_vat: f.penjual.nomorVat } : null;
}

/** Apakah sebuah nota sudah punya dokumen fiskal (dipakai untuk menolak hapus). */
export async function notaSudahDifakturkan(tx: Pick<Tx, "select">, companyId: string, saleId: string): Promise<boolean> {
  const [ada] = await tx
    .select({ id: zatcaDokumen.id })
    .from(zatcaDokumen)
    .where(and(eq(zatcaDokumen.companyId, companyId), eq(zatcaDokumen.saleId, saleId)))
    .limit(1);
  return !!ada;
}
