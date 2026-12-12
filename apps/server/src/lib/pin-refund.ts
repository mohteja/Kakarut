import bcrypt from "bcryptjs";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { db, type Db, type Tx } from "../db/client";
import { memberships, users } from "../db/schema";

/** PIN refund: tepat 6 angka. */
export const POLA_PIN_REFUND = /^\d{6}$/;

/** 403 ber-`sebab` — klien bercabang atas `sebab`, bukan teks. */
export class PinRefundDitolak extends HTTPException {
  constructor(
    readonly sebab: "pin_refund_wajib" | "pin_refund_belum_diatur" | "pin_refund_salah",
    message: string,
  ) {
    super(403, { message });
  }
}

/**
 * IZIN REFUND KASIR — PIN owner/admin yang HADIR di kasir.
 *
 * Laporan uji 31 Okt 2026: kasir bisa menekan "Kembalikan uang" sendirian.
 * Pemilik memilih PIN di tempat (bukan persetujuan jarak jauh): owner/admin
 * mengatur PIN 6 angka di Profil, kasir mengetikkan PIN itu saat refund.
 *
 * Dicocokkan ke SEMUA owner/admin aktif perusahaan yang punya PIN; yang cocok
 * dicatat sebagai penyetuju (`sale_refunds.disetujui_oleh`).
 */
/**
 * PAGAR TEBAK PIN — 5 PIN SALAH per 15 menit per kasir, lalu terkunci.
 *
 * Hanya yang SALAH yang dihitung: refund sah sebanyak apa pun tak boleh
 * terhalang (versi pertama memagari semua refund dan menahan kasir yang sibuk
 * dengan 429). PIN 6 angka = sejuta kemungkinan; tanpa pagar ini kasir bisa
 * menebaknya lewat API dalam hitungan menit. Di memori proses: dengan N
 * instance, jatahnya N×5 — masih jauh dari sejuta.
 */
const MAKS_SALAH = 5;
const JENDELA_MS = 15 * 60_000;
const salahPin = new Map<string, { jumlah: number; sampai: number }>();

function terkunci(kunci: string, kini: number): boolean {
  const c = salahPin.get(kunci);
  if (!c || c.sampai <= kini) return false;
  return c.jumlah >= MAKS_SALAH;
}

function catatSalah(kunci: string, kini: number): void {
  const c = salahPin.get(kunci);
  if (!c || c.sampai <= kini) salahPin.set(kunci, { jumlah: 1, sampai: kini + JENDELA_MS });
  else c.jumlah += 1;
}

/** Kembalikan jatah yang dipesan lebih dulu (PIN ternyata benar / tak dicoba). */
function lepasJatah(kunci: string): void {
  const c = salahPin.get(kunci);
  if (c && c.jumlah > 0) c.jumlah -= 1;
}

export async function izinRefundKasir(
  companyId: string,
  pin: string | null | undefined,
  kasirId = "-",
  /** kata kerja di pesan galat: "Refund" / "Pembatalan" (2026-12-03) */
  apa = "Refund",
  koneksi: Db | Tx = db,
): Promise<string> {
  const kunci = `${companyId}:${kasirId}`;
  const kini = Date.now();
  if (terkunci(kunci, kini)) {
    throw new HTTPException(429, {
      message: "Terlalu banyak PIN salah — coba lagi 15 menit lagi.",
    });
  }
  /*
   * JATAH DIPESAN SEBELUM `await` PERTAMA, dikembalikan bila PIN-nya benar.
   *
   * Dulu hitungan salah baru naik SESUDAH kueri DB dan bcrypt. Ratusan
   * permintaan serentak semuanya lolos `terkunci()` sebelum salah ke-5
   * tercatat — pagar 5 tebakan per 15 menit jebol jadi ratusan. Memesan
   * jatahnya secara sinkron membuat permintaan ke-6 yang berpapasan langsung
   * ditolak 429.
   */
  const pesanJatah = Boolean(pin);
  if (pesanJatah) catatSalah(kunci, kini);
  let jatahKembali = pesanJatah;
  try {
    return await cocokkanPin(companyId, pin, apa, koneksi, () => {
      jatahKembali = false;
    });
  } finally {
    if (jatahKembali) lepasJatah(kunci);
  }
}

async function cocokkanPin(
  companyId: string,
  pin: string | null | undefined,
  apa: string,
  koneksi: Db | Tx,
  /** dipanggil tepat sebelum melempar "PIN salah" — jatahnya tetap terpakai */
  salah: () => void,
): Promise<string> {
  const penyetuju = await koneksi
    .select({ id: users.id, hash: users.pinRefundHash })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(
      and(
        eq(memberships.companyId, companyId),
        inArray(memberships.role, ["owner", "admin"]),
        isNull(memberships.archivedAt),
        eq(users.isActive, true),
        isNull(users.deletedAt),
        isNotNull(users.pinRefundHash),
      ),
    );
  if (penyetuju.length === 0) {
    throw new PinRefundDitolak(
      "pin_refund_belum_diatur",
      "Owner belum mengatur PIN refund — minta owner mengaturnya di Profil",
    );
  }
  if (!pin) {
    throw new PinRefundDitolak("pin_refund_wajib", `${apa} oleh kasir butuh PIN owner/admin`);
  }
  // `compare` (async), bukan `compareSync`: tiap pencocokan ±70 ms CPU per
  // penyetuju — versi sinkron membekukan event loop untuk SEMUA tenant selama
  // tebakan beruntun berlangsung.
  for (const p of penyetuju) {
    if (p.hash && (await bcrypt.compare(pin, p.hash))) return p.id;
  }
  salah();
  throw new PinRefundDitolak(
    "pin_refund_salah",
    `PIN owner/admin salah — ${apa.toLowerCase()} tidak dilakukan`,
  );
}
