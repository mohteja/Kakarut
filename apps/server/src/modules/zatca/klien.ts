/**
 * Klien HTTP ke API Fatoora (ZATCA) dan penyegel rahasia unit.
 *
 * Pagar yang sama dengan sambungan TeraKuntansi:
 *  1. Alamat tujuan dari env server (`ZATCA_URL`), bukan masukan pengguna.
 *  2. Pengalihan ditolak — header Authorization tak pernah terbawa ke host lain.
 *  3. Kunci penanda & rahasia API tersegel (AES-256-GCM; AAD = perusahaan +
 *     cabang + nama medan) dan tak pernah dipulangkan lewat API.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { HTTPException } from "hono/http-exception";
import { env } from "../../config/env";

const BATAS_WAKTU_MS = 30_000;
const BATAS_BALASAN = 512 * 1024;

function kunciInduk(): Buffer {
  const kunci = Buffer.from(env.ZATCA_ENCRYPTION_KEY ?? "", "base64");
  if (kunci.length !== 32) {
    throw new HTTPException(503, { message: "Pengelola server perlu menyiapkan ZATCA_ENCRYPTION_KEY." });
  }
  return kunci;
}

export function zatcaTersedia(): boolean {
  return !!env.ZATCA_URL && Buffer.from(env.ZATCA_ENCRYPTION_KEY ?? "", "base64").length === 32;
}

type Medan = "kunci" | "rahasia" | "rahasia-kepatuhan";
const aad = (companyId: string, branchId: string, medan: Medan) => Buffer.from(`zatca-unit:${companyId}:${branchId}:${medan}`);

export function segelZatca(companyId: string, branchId: string, medan: Medan, teks: string): string {
  const iv = randomBytes(12);
  const sandi = createCipheriv("aes-256-gcm", kunciInduk(), iv);
  sandi.setAAD(aad(companyId, branchId, medan));
  const data = Buffer.concat([sandi.update(teks, "utf8"), sandi.final()]);
  return [iv, sandi.getAuthTag(), data].map((v) => v.toString("base64")).join(".");
}

export function bukaZatca(companyId: string, branchId: string, medan: Medan, kotak: string): string {
  const [iv, tag, data] = kotak.split(".").map((v) => Buffer.from(v, "base64"));
  const sandi = createDecipheriv("aes-256-gcm", kunciInduk(), iv);
  sandi.setAAD(aad(companyId, branchId, medan));
  sandi.setAuthTag(tag);
  return Buffer.concat([sandi.update(data), sandi.final()]).toString("utf8");
}

export interface KredZatca {
  /** binarySecurityToken */
  token: string;
  rahasia: string;
}

type Jalur = "/compliance" | "/compliance/invoices" | "/production/csids" | "/invoices/reporting/single";

export interface BalasanZatca {
  status: number;
  isi: unknown;
}

/**
 * Satu permintaan ke Fatoora. Melempar hanya untuk gangguan jaringan / batas
 * waktu; status HTTP apa pun dipulangkan supaya pemanggil yang memutuskan.
 */
export async function panggilZatca(
  jalur: Jalur,
  badan: unknown,
  opsi: { kred?: KredZatca; otp?: string; laporan?: boolean } = {},
): Promise<BalasanZatca> {
  if (!env.ZATCA_URL) throw new HTTPException(503, { message: "Faktur ZATCA belum disiapkan di server ini." });
  const res = await fetch(`${env.ZATCA_URL}${jalur}`, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(BATAS_WAKTU_MS),
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "Accept-Version": "V2",
      "Accept-Language": "en",
      ...(opsi.otp ? { OTP: opsi.otp } : {}),
      ...(opsi.laporan ? { "Clearance-Status": "0" } : {}),
      ...(opsi.kred
        ? { Authorization: `Basic ${Buffer.from(`${opsi.kred.token}:${opsi.kred.rahasia}`, "utf8").toString("base64")}` }
        : {}),
    },
    body: JSON.stringify(badan),
  });
  const teks = await bacaTerbatas(res);
  let isi: unknown = null;
  try {
    isi = JSON.parse(teks);
  } catch {
    /* bukan JSON — status saja yang dipakai */
  }
  return { status: res.status, isi };
}

async function bacaTerbatas(res: Response): Promise<string> {
  if (!res.body) return "";
  const pembaca = res.body.getReader();
  const potongan: Uint8Array[] = [];
  let terbaca = 0;
  try {
    while (terbaca < BATAS_BALASAN) {
      const { done, value } = await pembaca.read();
      if (done) break;
      const sisa = BATAS_BALASAN - terbaca;
      potongan.push(value.length > sisa ? value.subarray(0, sisa) : value);
      terbaca += Math.min(value.length, sisa);
    }
  } finally {
    // Membatalkan aliran yang sudah selesai/putus boleh gagal: isinya sudah di tangan.
    await pembaca.cancel().catch(() => {});
  }
  return Buffer.concat(potongan).toString("utf8");
}

export interface PesanZatca {
  kode: string;
  pesan: string;
}

function pesan(nilai: unknown): PesanZatca[] {
  const daftar = Array.isArray(nilai) ? nilai : nilai == null ? [] : [nilai];
  return daftar
    .filter((m): m is Record<string, unknown> => typeof m === "object" && m !== null)
    .slice(0, 20)
    .map((m) => ({
      kode: String(m.code ?? "").slice(0, 80),
      pesan: String(m.message ?? "").replace(/[\r\n\t]+/g, " ").slice(0, 300),
    }));
}

/** Hasil validasi sebuah dokumen (uji kepatuhan maupun pelaporan). */
export function bacaHasilDokumen(b: BalasanZatca): { diterima: boolean; galat: PesanZatca[]; peringatan: PesanZatca[] } {
  const isi = (typeof b.isi === "object" && b.isi !== null ? b.isi : {}) as Record<string, unknown>;
  const vr = (typeof isi.validationResults === "object" && isi.validationResults !== null ? isi.validationResults : {}) as Record<string, unknown>;
  const galat = [...pesan(vr.errorMessages), ...pesan(isi.errors)];
  const peringatan = [...pesan(vr.warningMessages), ...pesan(isi.warnings)];
  const status = String(isi.reportingStatus ?? isi.clearanceStatus ?? "");
  // 409 = dokumen ini sudah pernah dilaporkan (kiriman ulang sesudah balasan hilang).
  const diterima =
    b.status === 409 || ((b.status === 200 || b.status === 202) && galat.length === 0 && !/^NOT_/.test(status));
  return { diterima, galat, peringatan };
}

/** Balasan penerbitan CSID (kepatuhan / produksi). */
export function bacaCsid(b: BalasanZatca): { idPermintaan: string; token: string; rahasia: string } | null {
  const isi = (typeof b.isi === "object" && b.isi !== null ? b.isi : {}) as Record<string, unknown>;
  if (b.status < 200 || b.status >= 300) return null;
  if (typeof isi.binarySecurityToken !== "string" || typeof isi.secret !== "string") return null;
  if (isi.binarySecurityToken.length > 8192 || isi.secret.length > 1024) return null;
  return { idPermintaan: String(isi.requestID ?? ""), token: isi.binarySecurityToken, rahasia: isi.secret };
}

/** Pesan galat dari ZATCA untuk layar/log: dipotong, tanpa baris baru. */
export function ringkasGalat(b: BalasanZatca): string {
  const isi = b.isi as Record<string, unknown> | null;
  const daftar = [...pesan(isi?.errors), ...pesan((isi?.validationResults as Record<string, unknown> | undefined)?.errorMessages)];
  const teks = daftar.map((m) => [m.kode, m.pesan].filter(Boolean).join(": ")).join("; ") || String(isi?.message ?? "");
  return teks.replace(/[\r\n\t]+/g, " ").slice(0, 400);
}
