/**
 * STRUK DIGITAL VIA WHATSAPP — teks struk yang dikirim kasir ke nomor WA
 * pembeli lewat tautan `wa.me` (tanpa API WhatsApp berbayar, tanpa server:
 * tetap bisa dipakai saat kasir offline, karena yang mengirim adalah aplikasi
 * WhatsApp di perangkat kasir).
 *
 * Isinya mengikuti struk thermal (`buildReceiptBytes`), dengan dua beda yang
 * disengaja:
 *   - Kolom kiri-kanan tak bisa dirapikan di WhatsApp (huruf proporsional),
 *     jadi tiap angka ditulis "label: nilai".
 *   - Rincian promo & penukaran poin ditulis sebagai bagian dari diskon
 *     ("termasuk …"), karena `sale.diskon` memang sudah memuat keduanya.
 *
 * Dicerminkan `lib/features/kasir/struk_wa.dart` di kakarut-mobile; fikstur
 * `test/fikstur/struk-wa-acuan.jsonl` dihasilkan dari berkas ini
 * (`npm run --silent acuan:struk-wa-mobile -w @kakarut/server`).
 */
import { teksAddon } from "./addon";
import { labelCabangKertas } from "./order-slip";
import { formatRupiahAscii, kembalianStruk, type AddonKertas, type ReceiptData } from "./receipt";
import type { MetodeBayar, PosNota } from "./types";

const METODE: Record<MetodeBayar, string> = {
  campuran: "Campuran",
  tunai: "Tunai",
  qris: "QRIS",
  transfer: "Transfer",
  piutang: "Piutang",
  dp: "DP reservasi",
};

/** Masukan teks struk WA — JSON polos supaya bisa dicerminkan apa adanya. */
export interface StrukWa {
  usaha: string;
  cabang: string;
  /** alamat & telepon hanya diisi bila struk memang menampilkannya */
  alamat?: string | null;
  telepon?: string | null;
  nomor: string;
  /** waktu yang SUDAH diformat di zona perusahaan */
  waktu: string;
  dine_in: boolean;
  meja?: string | null;
  pelanggan?: string | null;
  items: {
    nama: string;
    qty: number;
    harga: number;
    total: number;
    tag?: string | null;
    catatan?: string | null;
    addons?: AddonKertas[] | null;
  }[];
  subtotal: number;
  diskon: number;
  diskon_persen?: number | null;
  pos?: Pick<
    PosNota,
    "kanal" | "promo_nama" | "promo" | "service" | "tebus" | "poin_ditukar" | "poin_diperoleh"
  > | null;
  pb1: number;
  pb1_persen?: number | null;
  total: number;
  refund?: number | null;
  metode?: MetodeBayar | null;
  pembayaran?: { metode: MetodeBayar; nominal: number }[] | null;
  uang_diterima?: number | null;
  catatan?: string | null;
  kasir?: string | null;
  footer?: string | null;
  /** tautan "Beri ulasan" (`tautanUlasan`); null = fitur ulasan mati / nota offline */
  ulasan_url?: string | null;
}

/** "12" / "12.5" — angka ringkas, paling banyak 2 desimal. */
function angka(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/** Tanda format WhatsApp di teks bebas dibuang supaya tak merusak tampilan. */
function polos(s: string): string {
  return s.replace(/[*_~`]/g, "").trim();
}

export function strukWaDariReceipt(d: ReceiptData): StrukWa {
  return {
    usaha: d.companyNama,
    cabang: d.branchNama,
    alamat: d.showAlamat ? (d.alamat ?? null) : null,
    telepon: d.showAlamat ? (d.telepon ?? null) : null,
    nomor: d.nomor,
    waktu: d.waktu,
    dine_in: d.isDineIn,
    meja: d.mejaLabel ?? null,
    pelanggan: d.customerNama ?? null,
    items: d.items.map((it) => ({
      nama: it.nama,
      qty: it.qty,
      harga: it.hargaSatuan,
      total: it.lineTotal,
      tag: it.tag ?? null,
      catatan: it.catatan ?? null,
      addons: it.addons ?? [],
    })),
    subtotal: d.subtotal,
    diskon: d.diskon ?? 0,
    diskon_persen: d.diskonPersen ?? null,
    pos: d.pos ?? null,
    pb1: d.pb1Amount,
    pb1_persen: d.pb1Rate ?? null,
    total: d.total,
    refund: d.refundTotal ?? null,
    metode: d.metodeBayar ?? null,
    pembayaran: d.pembayaran ?? [],
    uang_diterima: d.uangDiterima ?? null,
    catatan: d.catatan ?? null,
    kasir: d.kasir ?? null,
    footer: d.footer ?? null,
    ulasan_url: d.ulasanUrl ?? null,
  };
}

export function teksStrukWa(s: StrukWa): string {
  const b: string[] = [];
  b.push(`*${polos(s.usaha)}*`);
  b.push(labelCabangKertas(s.cabang));
  if (s.alamat?.trim()) b.push(s.alamat.trim());
  if (s.telepon?.trim()) b.push(`Telp: ${s.telepon.trim()}`);
  b.push("");
  b.push(`Struk *${s.nomor}*`);
  b.push([s.waktu, s.dine_in ? "Dine-in" : "Bawa pulang", s.meja?.trim() || null].filter(Boolean).join(" · "));
  if (s.pelanggan?.trim()) b.push(`Atas nama: ${polos(s.pelanggan)}`);
  b.push("");

  for (const it of s.items) {
    const tag = it.tag ? ` (${it.tag})` : "";
    b.push(`${angka(it.qty)}x ${polos(it.nama)}${tag} = ${formatRupiahAscii(it.total)}`);
    if (it.qty !== 1) b.push(`   @ ${formatRupiahAscii(it.harga)}`);
    for (const a of it.addons ?? []) {
      const tambah = a.harga * a.jumlah;
      b.push(`   + ${teksAddon(a)}${tambah > 0 ? ` (+${formatRupiahAscii(tambah)})` : ""}`);
    }
    if (it.catatan?.trim()) b.push(`   _${polos(it.catatan)}_`);
  }
  b.push("");

  b.push(`Subtotal: ${formatRupiahAscii(s.subtotal)}`);
  const p = s.pos;
  if (s.diskon > 0) {
    b.push(`Diskon${s.diskon_persen ? ` ${angka(s.diskon_persen)}%` : ""}: ${formatRupiahAscii(-s.diskon)}`);
    if (p?.promo_nama && p.promo > 0) b.push(`   termasuk ${polos(p.promo_nama)}: ${formatRupiahAscii(p.promo)}`);
    if (p && p.poin_ditukar > 0) b.push(`   termasuk ${p.poin_ditukar} poin ditukar: ${formatRupiahAscii(p.tebus)}`);
  }
  if (p && p.service > 0) b.push(`Service: ${formatRupiahAscii(p.service)}`);
  if (s.pb1 > 0) b.push(`PB1${s.pb1_persen ? ` ${angka(s.pb1_persen)}%` : ""}: ${formatRupiahAscii(s.pb1)}`);
  b.push(`*TOTAL: ${formatRupiahAscii(s.total)}*`);
  if (s.refund && s.refund > 0) b.push(`Sudah dikembalikan: ${formatRupiahAscii(s.refund)}`);

  if (s.metode) {
    const bagian = (s.pembayaran ?? []).filter((x) => x.nominal > 0);
    b.push(`Bayar: ${METODE[s.metode]}`);
    if (bagian.length > 1) {
      for (const x of bagian) b.push(`   ${METODE[x.metode]}: ${formatRupiahAscii(x.nominal)}`);
    }
    if ((s.metode === "tunai" || s.metode === "campuran") && s.uang_diterima != null) {
      b.push(`Uang diterima: ${formatRupiahAscii(s.uang_diterima)}`);
      b.push(`Kembali: ${formatRupiahAscii(kembalianStruk(s.total, s.uang_diterima, s.pembayaran))}`);
    }
  }
  if (p && p.kanal !== "toko") b.push(`Kanal: ${p.kanal}`);
  if (p && p.poin_diperoleh > 0) b.push(`Poin diperoleh: ${p.poin_diperoleh}`);

  if (s.catatan?.trim()) {
    b.push("");
    b.push(`Catatan: ${polos(s.catatan)}`);
  }
  b.push("");
  if (s.kasir?.trim()) b.push(`Kasir: ${s.kasir.trim()}`);
  b.push(s.footer?.trim() ? s.footer.trim() : "Terima kasih!");
  if (s.ulasan_url?.trim()) {
    b.push("");
    b.push(`Beri ulasan: ${s.ulasan_url.trim()}`);
  }
  return b.join("\n");
}

/**
 * Nomor WA untuk `wa.me`: angka saja, kode negara di depan. "0812…" →
 * "62812…", "812…" → "62812…". Di luar 9–15 angka (ambang `normalizeWa`
 * server) → null.
 */
export function nomorWaInternasional(raw: string | null | undefined): string | null {
  let d = (raw ?? "").replace(/\D/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  else if (d.startsWith("8")) d = `62${d}`;
  return d.length >= 9 && d.length <= 15 ? d : null;
}

/** Tautan pembuka WhatsApp; tanpa nomor, WhatsApp meminta pilih kontak. */
export function tautanWa(nomor: string | null, teks: string): string {
  return `https://wa.me/${nomor ?? ""}?text=${encodeURIComponent(teks)}`;
}
