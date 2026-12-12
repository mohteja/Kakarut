/**
 * Klien HTTP ke TeraKuntansi dan penyegel kunci sambungan.
 *
 * TIGA PAGAR terhadap bocornya kunci atau data ke tempat yang salah:
 *
 *  1. ALAMAT TUJUAN BUKAN MASUKAN PENGGUNA. Ia datang dari env server
 *     (`TERA_AKUNTANSI_URL`). Pemilik hanya menempelkan kunci — jadi tidak ada
 *     cara mengarahkan server ini mengirim kunci atau angka penjualan ke
 *     alamat pilihan orang (SSRF / pencurian kunci lewat URL palsu).
 *  2. PENGALIHAN DITOLAK (`redirect: "error"`). Balasan 30x dari mana pun tidak
 *     diikuti, jadi header `Authorization` tidak pernah terbawa ke host lain.
 *  3. KUNCI TERSEGEL DI DATABASE (AES-256-GCM, AAD = perusahaan) dan tidak
 *     pernah dikembalikan lewat API mana pun. Cadangan database yang bocor
 *     tidak memuat kunci yang bisa dipakai.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { env } from "../../config/env";

/** `tks_<16 heksa id kunci>_<43 karakter rahasia base64url>` */
export const POLA_KUNCI = /^tks_[0-9a-f]{16}_[A-Za-z0-9_-]{43}$/;
export const petunjukKunci = (kunci: string) => kunci.slice(0, 20);

const BATAS_WAKTU_MS = 10_000;
const BATAS_BALASAN = 64 * 1024;

function kunciInduk(): Buffer {
  const kunci = Buffer.from(env.TERA_ENCRYPTION_KEY ?? "", "base64");
  if (kunci.length !== 32) {
    throw new HTTPException(503, { message: "Pengelola server perlu menyiapkan TERA_ENCRYPTION_KEY." });
  }
  return kunci;
}

// Awalan AAD memisahkan ranah: segel ini tidak bisa ditukar dengan segel
// modul lain walau kebetulan memakai kunci induk yang sama.
const aad = (companyId: string) => Buffer.from(`tera-sambungan:${companyId}`);

export function segelKunci(companyId: string, kunci: string): string {
  const iv = randomBytes(12);
  const sandi = createCipheriv("aes-256-gcm", kunciInduk(), iv);
  sandi.setAAD(aad(companyId));
  const data = Buffer.concat([sandi.update(kunci, "utf8"), sandi.final()]);
  return [iv, sandi.getAuthTag(), data].map((v) => v.toString("base64")).join(".");
}

export function bukaKunci(companyId: string, kotak: string): string {
  const [iv, tag, data] = kotak.split(".").map((v) => Buffer.from(v, "base64"));
  const sandi = createDecipheriv("aes-256-gcm", kunciInduk(), iv);
  sandi.setAAD(aad(companyId));
  sandi.setAuthTag(tag);
  return Buffer.concat([sandi.update(data), sandi.final()]).toString("utf8");
}

/** Integrasi hanya hidup bila pengelola server mengisi alamat DAN kunci induk. */
export function teraTersedia(): boolean {
  return !!env.TERA_AKUNTANSI_URL && Buffer.from(env.TERA_ENCRYPTION_KEY ?? "", "base64").length === 32;
}

export interface BalasanTera {
  status: number;
  isi: unknown;
}

type Jalur = "/api/kasir/v1/sambungan" | "/api/kasir/v1/events";

/**
 * Satu permintaan ke TeraKuntansi. Melempar hanya untuk gangguan jaringan /
 * batas waktu; status HTTP apa pun dipulangkan supaya pemanggil yang memutuskan.
 */
export async function panggilTera(kunci: string, jalur: Jalur, badan?: unknown): Promise<BalasanTera> {
  if (!env.TERA_AKUNTANSI_URL) {
    throw new HTTPException(503, { message: "Integrasi TeraKuntansi belum disiapkan di server ini." });
  }
  if (!POLA_KUNCI.test(kunci)) throw new Error("Bentuk kunci sambungan tidak dikenal");
  const res = await fetch(new URL(jalur, env.TERA_AKUNTANSI_URL), {
    method: badan === undefined ? "GET" : "POST",
    redirect: "error",
    signal: AbortSignal.timeout(BATAS_WAKTU_MS),
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${kunci}`,
      "User-Agent": "Terakasir-Integrasi/1",
      ...(badan === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: badan === undefined ? undefined : JSON.stringify(badan),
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

/**
 * Badan balasan dibaca per potongan dan DIHENTIKAN di batasnya. `res.text()`
 * lalu memotong tidak cukup: seluruh badan sudah telanjur masuk memori, jadi
 * penerima yang salah (atau dibajak) tetap bisa membanjiri server kasir.
 */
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
    // Sambungannya sudah putus atau sudah habis dibaca: tak ada yang perlu
    // dibatalkan, dan yang terbaca tetap sah dipakai.
    await pembaca.cancel().catch(() => {});
  }
  return Buffer.concat(potongan).toString("utf8");
}

export const balasanSambungan = z.object({
  company_name: z.string().max(200),
  currency: z.string().max(10),
  ready: z.boolean(),
  missing: z.array(z.string().max(100)).max(50),
});

export const balasanKejadian = z.object({
  status: z.enum(["posted", "held", "ignored"]),
  journal_number: z.string().max(100).nullish(),
  reason: z.string().max(500).nullish(),
});

/** Pesan galat dari penerima, dipotong dan tanpa baris baru (aman untuk log/layar). */
export function pesanGalat(isi: unknown): string {
  const detail = (isi as { detail?: unknown } | null)?.detail;
  const teks = typeof detail === "string" ? detail : "";
  return teks.replace(/[\r\n\t]+/g, " ").slice(0, 300);
}
