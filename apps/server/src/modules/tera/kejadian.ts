/**
 * Bentuk kejadian yang dikirim Terakasir ke TeraKuntansi (kontrak v1).
 *
 * SETIAP KEJADIAN ADALAH SELISIH YANG BERDIRI SENDIRI. Penerima tidak perlu
 * tahu keadaan nota sebelumnya: ia cukup membukukan `delta`. Tiga hal yang
 * dibeli oleh bentuk ini:
 *
 *  1. Refund atas nota yang lahir SEBELUM perusahaan disambungkan tetap benar
 *     — yang dibukukan hanya uang yang berpindah saat refund itu.
 *  2. Urutan tiba tidak menentukan saldo. Refund yang sampai lebih dulu
 *     daripada notanya tetap menghasilkan saldo akhir yang sama.
 *  3. Kirim ulang aman: `event_id` tetap, penerima menolak yang kedua.
 *
 * Uang dikirim sebagai teks desimal dua angka ("110000.00"), bukan angka
 * JSON — supaya penerima membacanya sebagai desimal persis, tanpa lewat
 * pecahan biner.
 *
 * TIDAK ADA DATA PELANGGAN di sini (nama, nomor WA, catatan bebas). Buku besar
 * tidak memerlukannya, dan data yang tidak dikirim tidak bisa bocor.
 */

export const SKEMA_KEJADIAN = 1;

export type JenisKejadian = "jual" | "refund" | "batal" | "hapus" | "pulih";
export type MetodeKirim = "cash" | "qris" | "transfer";

const KE_METODE: Record<"tunai" | "qris" | "transfer", MetodeKirim> = {
  tunai: "cash",
  qris: "qris",
  transfer: "transfer",
};

const KE_TIPE: Record<JenisKejadian, "sale" | "refund" | "void" | "delete" | "restore"> = {
  jual: "sale",
  refund: "refund",
  batal: "void",
  hapus: "delete",
  pulih: "restore",
};

/** Angka uang satu nota pada satu saat. `null` = nota belum/tidak ada di buku. */
export interface KeadaanNota {
  subtotal: number;
  diskon: number;
  service: number;
  pajak: number;
  total: number;
  hpp: number;
}

/**
 * Metode bayar Terakasir. `piutang` (bayar nanti) dan `dp` (uang muka
 * reservasi yang diterima SEBELUM nota) bukan uang yang masuk saat kejadian,
 * dan kontrak v1 hanya mengenal kas/QRIS/transfer — lihat `susunKejadian`.
 */
export type MetodeUang = "tunai" | "qris" | "transfer" | "piutang" | "dp";

export interface BagianUang {
  metode: MetodeUang;
  /** bertanda: + uang masuk, − uang keluar */
  nominal: number;
}

export interface BarisKejadian {
  id: string;
  menu_id: string | null;
  nama: string;
  qty: number;
  harga_satuan: number;
  total: number;
}

export interface IsiKejadian {
  schema: typeof SKEMA_KEJADIAN;
  type: "sale" | "refund" | "void" | "delete" | "restore";
  sale_id: string;
  sequence: number;
  receipt_number: string;
  occurred_at: string;
  business_date: string;
  timezone: string;
  currency: string;
  tax_kind: "pb1" | "vat" | "none";
  outlet: { id: string; name: string };
  delta: {
    gross: string;
    discount: string;
    service: string;
    tax: string;
    total: string;
    cogs: string;
    payments: { method: MetodeKirim; amount: string }[];
  };
  lines: { id: string; item_id: string | null; name: string; quantity: string; unit_price: string; total: string }[];
}

const sen = (n: number) => Math.round(n * 100);
const teks = (s: number) => {
  const mutlak = Math.abs(s);
  return `${s < 0 ? "-" : ""}${Math.floor(mutlak / 100)}.${String(mutlak % 100).padStart(2, "0")}`;
};
const KOSONG: KeadaanNota = { subtotal: 0, diskon: 0, service: 0, pajak: 0, total: 0, hpp: 0 };

export function susunKejadian(p: {
  jenis: JenisKejadian;
  saleId: string;
  urutan: number;
  nomor: string;
  terjadi: Date;
  tanggalBisnis: string;
  zona: string;
  mataUang: string;
  pajak: "pb1" | "vat" | "none";
  cabang: { id: string; nama: string };
  sebelum: KeadaanNota | null;
  sesudah: KeadaanNota | null;
  pembayaran: BagianUang[];
  baris?: BarisKejadian[];
}): IsiKejadian {
  const a = p.sebelum ?? KOSONG;
  const b = p.sesudah ?? KOSONG;
  // Metode yang sama dijumlahkan: penerima memegang satu baris per akun.
  const perMetode = new Map<MetodeKirim, number>();
  for (const bagian of p.pembayaran) {
    // Piutang & DP reservasi TIDAK dikirim sebagai pembayaran: kontrak v1 tak
    // punya akun untuknya, dan menebak (mis. menganggapnya kas) membukukan
    // uang yang tak pernah masuk laci. Kejadiannya jadi tak `seimbang`, jadi
    // penerima MENAHANNYA untuk ditinjau pemilik — tak ada jurnal salah.
    if (bagian.metode === "piutang" || bagian.metode === "dp") continue;
    const m = KE_METODE[bagian.metode];
    perMetode.set(m, (perMetode.get(m) ?? 0) + sen(bagian.nominal));
  }
  return {
    schema: SKEMA_KEJADIAN,
    type: KE_TIPE[p.jenis],
    sale_id: p.saleId,
    sequence: p.urutan,
    receipt_number: p.nomor,
    occurred_at: p.terjadi.toISOString(),
    business_date: p.tanggalBisnis,
    timezone: p.zona,
    currency: p.mataUang,
    tax_kind: p.pajak,
    outlet: { id: p.cabang.id, name: p.cabang.nama },
    delta: {
      gross: teks(sen(b.subtotal) - sen(a.subtotal)),
      discount: teks(sen(b.diskon) - sen(a.diskon)),
      service: teks(sen(b.service) - sen(a.service)),
      tax: teks(sen(b.pajak) - sen(a.pajak)),
      total: teks(sen(b.total) - sen(a.total)),
      // HPP berskala 4 angka di Terakasir; buku besar memegang 2.
      cogs: teks(sen(b.hpp) - sen(a.hpp)),
      payments: [...perMetode]
        .filter(([, s]) => s !== 0)
        .map(([method, s]) => ({ method, amount: teks(s) })),
    },
    lines: (p.baris ?? []).map((r) => ({
      id: r.id,
      item_id: r.menu_id,
      name: r.nama,
      quantity: String(r.qty),
      unit_price: teks(sen(r.harga_satuan)),
      total: teks(sen(r.total)),
    })),
  };
}

/**
 * Selisih yang tidak seimbang berarti jurnalnya tidak akan seimbang. Dipakai
 * uji dan pengirim (kejadian begini tidak dibuang: penerima menahannya dan
 * pemilik melihatnya di daftar).
 */
export function seimbang(isi: IsiKejadian): boolean {
  const s = (t: string) => Math.round(Number(t) * 100);
  const d = isi.delta;
  const dibayar = d.payments.reduce((n, x) => n + s(x.amount), 0);
  return s(d.gross) - s(d.discount) + s(d.service) + s(d.tax) === s(d.total) && dibayar === s(d.total);
}
