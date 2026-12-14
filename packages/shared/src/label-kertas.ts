/**
 * LABEL KERTAS — kata-kata tetap di struk & bon, per negara.
 *
 * Indonesia: persis kata yang selama ini tercetak; tak satu huruf pun berubah.
 *
 * Arab Saudi: kertasnya dipegang pembeli di Saudi, dan faktur pajak wajib
 * memuat bahasa Arab — jadi labelnya Inggris + Arab ("Subtotal / المجموع").
 * Huruf Arab hanya bisa dicetak bila perangkatnya sanggup MELUKIS baris
 * (`EscPosBuilder.bisaArab`); tanpa itu yang tercetak bahasa Inggrisnya saja,
 * bukan baris kosong.
 *
 * Layar aplikasi (untuk kasir) tetap berbahasa Indonesia; yang diterjemahkan
 * hanya kertas untuk pembeli. Ponsel mencerminkan tabel ini di
 * `receipt_builder.dart` dan mengadunya lewat `acuan:struk-mobile`.
 */
import { profilNegara } from "./negara";

interface Label {
  id: string;
  en: string;
  ar: string;
}

export const LABEL_KERTAS = {
  fakturPajak: { id: "Simplified Tax Invoice", en: "Simplified Tax Invoice", ar: "فاتورة ضريبية مبسطة" },
  nomorVat: { id: "VAT No", en: "VAT No", ar: "الرقم الضريبي" },
  telp: { id: "Telp", en: "Tel", ar: "هاتف" },
  cabang: { id: "Cabang", en: "Branch", ar: "الفرع" },
  dineIn: { id: "Dine-in", en: "Dine-in", ar: "محلي" },
  bawaPulang: { id: "Bawa pulang", en: "Take away", ar: "سفري" },
  antrian: { id: "Antrian", en: "Order No.", ar: "رقم الطلب" },
  meja: { id: "Meja", en: "Table", ar: "طاولة" },
  subtotal: { id: "Subtotal", en: "Subtotal", ar: "المجموع" },
  diskon: { id: "Diskon", en: "Discount", ar: "الخصم" },
  kanal: { id: "Kanal", en: "Channel", ar: "القناة" },
  termasuk: { id: "Termasuk", en: "Includes", ar: "يشمل" },
  service: { id: "Service", en: "Service", ar: "رسوم الخدمة" },
  serviceDineIn: { id: "Service dine-in", en: "Service", ar: "رسوم الخدمة" },
  poinDitukar: { id: "Poin ditukar", en: "Points used", ar: "نقاط مستخدمة" },
  poinDiperoleh: { id: "Poin diperoleh", en: "Points earned", ar: "نقاط مكتسبة" },
  pajak: { id: "PB1", en: "VAT", ar: "ضريبة القيمة المضافة" },
  total: { id: "TOTAL", en: "TOTAL", ar: "الإجمالي" },
  sudahDikembalikan: { id: "Sudah dikembalikan", en: "Refunded", ar: "المسترد" },
  metode: { id: "Metode", en: "Payment", ar: "الدفع" },
  tunai: { id: "Tunai", en: "Cash", ar: "نقدي" },
  qris: { id: "QRIS", en: "Card", ar: "بطاقة" },
  transfer: { id: "Transfer", en: "Transfer", ar: "تحويل" },
  campuran: { id: "Campuran", en: "Split", ar: "متعدد" },
  piutang: { id: "Piutang", en: "On account", ar: "آجل" },
  dp: { id: "DP reservasi", en: "Deposit", ar: "عربون" },
  uangDiterima: { id: "Uang diterima", en: "Received", ar: "المستلم" },
  kembali: { id: "Kembali", en: "Change", ar: "الباقي" },
  catatan: { id: "Catatan", en: "Note", ar: "ملاحظة" },
  kasir: { id: "Kasir", en: "Cashier", ar: "الكاشير" },
  terimaKasih: { id: "Terima kasih!", en: "Thank you!", ar: "شكراً لكم" },
  pindaiUlasan: { id: "Pindai untuk beri ulasan", en: "Scan to leave a review", ar: "امسح الرمز لتقييمنا" },
  salinan: { id: "** SALINAN **", en: "** COPY **", ar: "نسخة" },
  cetakUlang: { id: "CETAK ULANG / COPY", en: "REPRINT", ar: "إعادة طباعة" },
  bonTagihan: { id: "BON TAGIHAN", en: "BILL", ar: "فاتورة مبدئية" },
  belumDibayar: { id: "BELUM DIBAYAR", en: "NOT PAID", ar: "غير مدفوعة" },
  belumDibayarKaki: { id: "*** BELUM DIBAYAR ***", en: "*** NOT PAID ***", ar: "غير مدفوعة" },
  bukanBuktiBayar: { id: "Bukan bukti pembayaran", en: "Not a payment receipt", ar: "ليست إيصال دفع" },
  totalPorsi: { id: "Total porsi", en: "Items", ar: "عدد الأصناف" },
  diskonNanti: {
    id: "Diskon (bila ada) dihitung\nsaat pembayaran",
    en: "Discount (if any) applies at payment",
    ar: "يُحتسب الخصم (إن وجد) عند الدفع",
  },
} as const satisfies Record<string, Label>;

export type KunciLabelKertas = keyof typeof LABEL_KERTAS;

export interface PenerjemahKertas {
  /** Negara ini mencetak dwibahasa (Arab Saudi)? */
  readonly dwibahasa: boolean;
  /** Label polos: "Subtotal" · "Subtotal / المجموع الفرعي". */
  l(kunci: KunciLabelKertas): string;
  /** Label + nilai di belakangnya: "Antrian 12" · "Order No. 12 / رقم الطلب". */
  nilai(kunci: KunciLabelKertas, nilai: string | number): string;
  /** "Label: nilai": "Kasir: Ali" · "Cashier: Ali / الكاشير". */
  titik(kunci: KunciLabelKertas, nilai: string): string;
  /** "Label: label": "Metode: Tunai" · "Payment: Cash / الدفع: نقدي". */
  pasangan(kunci: KunciLabelKertas, isi: KunciLabelKertas): string;
  /** Hanya teks Arabnya — "" bila kertas ini tak bisa memuat huruf Arab. */
  arab(kunci: KunciLabelKertas): string;
}

/**
 * Penerjemah label untuk satu kertas.
 *
 * `bisaArab`: sanggupkah perangkat mencetak huruf Arab di kertas ini. Layar
 * (HTML/Flutter) selalu sanggup; printer thermal hanya bila ada pelukisnya.
 *
 * Nilai SELALU ditaruh sebelum teks Arab ("Order No. 12 / رقم الطلب",
 * "Tel: 0500000000 / هاتف"): angka yang mengikuti huruf Arab ikut arah
 * kanan-ke-kiri, jadi "هاتف: 0500000000" TAMPIL sebagai "0500000000 :هاتف" —
 * terlihat sendiri saat struk pertama dilukis.
 */
export function penerjemahKertas(negara: string | null | undefined, bisaArab: boolean): PenerjemahKertas {
  if (profilNegara(negara).negara !== "SA") {
    const id = (k: KunciLabelKertas) => LABEL_KERTAS[k].id;
    return {
      dwibahasa: false,
      l: id,
      nilai: (k, v) => `${id(k)} ${v}`,
      titik: (k, v) => `${id(k)}: ${v}`,
      pasangan: (k, isi) => `${id(k)}: ${id(isi)}`,
      arab: () => "",
    };
  }
  const en = (k: KunciLabelKertas) => LABEL_KERTAS[k].en;
  const ar = (k: KunciLabelKertas) => LABEL_KERTAS[k].ar;
  if (!bisaArab) {
    return {
      dwibahasa: true,
      l: en,
      nilai: (k, v) => `${en(k)} ${v}`,
      titik: (k, v) => `${en(k)}: ${v}`,
      pasangan: (k, isi) => `${en(k)}: ${en(isi)}`,
      arab: () => "",
    };
  }
  return {
    dwibahasa: true,
    l: (k) => `${en(k)} / ${ar(k)}`,
    nilai: (k, v) => `${en(k)} ${v} / ${ar(k)}`,
    titik: (k, v) => `${en(k)}: ${v} / ${ar(k)}`,
    pasangan: (k, isi) => `${en(k)}: ${en(isi)} / ${ar(k)}: ${ar(isi)}`,
    arab: ar,
  };
}
