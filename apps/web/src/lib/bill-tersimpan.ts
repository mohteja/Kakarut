import {
  bisaDitambah, keSkalaKolom, SKALA_QTY_BARIS_KOLOM, tandaAddon,
  type AddonBarisDto, type OpenBillDetail, type OpenBillItemDto,
} from "@kakarut/shared";
import { kunciPesanan, uuidV4, type KunciPesanan } from "./idempoten";

/** Baris keranjang, sejauh yang perlu dibandingkan dengan baris bill. */
export interface BarisLayar {
  key: string;
  menu: { id: string; nama?: string };
  qty: number;
  addons: AddonBarisDto[];
  dineInOverride: boolean | null;
  catatan: string;
  /** Tiga berikut hanya ada pada baris yang sudah tersimpan di bill. */
  billItemId?: string;
  hargaKunci?: number;
  pesananStatus?: OpenBillItemDto["pesanan_status"];
}

/** Yang dipegang layar kasir dari sebuah bill, sejauh yang ikut ditulis saat menyimpan. */
export interface LayarBill<B extends BarisLayar> {
  mejaId: string | null;
  nama: string;
  wa: string;
  cart: B[];
}

/** Dua pilihan add-on sama bila tandanya sama. */
export const tandaPilihan = (a: AddonBarisDto[]) => tandaAddon(a.map((x) => ({ id: x.addon_id, jumlah: x.jumlah })));
const barisnya = (l: BarisLayar, b: OpenBillItemDto) => l.billItemId === b.id;
export const semenu = (l: BarisLayar, b: OpenBillItemDto) =>
  l.menu.id === b.menu_id && tandaPilihan(l.addons) === tandaPilihan(b.addons);
const kembar = (l: BarisLayar, b: OpenBillItemDto) =>
  semenu(l, b) && l.dineInOverride === b.dine_in_override && l.catatan.trim() === (b.catatan ?? "");
const persis = (l: BarisLayar, b: OpenBillItemDto) => kembar(l, b) && l.qty === b.qty;

/** Porsi pada ketelitian kolomnya: 0,3 − 0,1 tak boleh jadi 0,19999…. */
export const skalaPorsi = (n: number) => keSkalaKolom(n, SKALA_QTY_BARIS_KOLOM);
/** Porsi yang bertambah dari [tadi] ke [kini]; negatif bila berkurang. */
export const selisihPorsi = (kini: { qty: number }, tadi: { qty: number }) => skalaPorsi(kini.qty - tadi.qty);

/** Pesanan yang sama, tapi belum pernah dilihat dapur: tanpa id, harga terkunci, dan statusnya. */
export function pesananBaruDari<B extends BarisLayar>(l: B, key: string, qty: number): B {
  const baru: BarisLayar = { ...l, key, qty };
  delete baru.billItemId;
  delete baru.hargaKunci;
  delete baru.pesananStatus;
  return baru as B;
}

/**
 * KIRIMAN BILL YANG TADI TERNYATA SUDAH TERSIMPAN (UAT 2026-12-24, temuan 6).
 *
 * Jawabannya hilang di jalan, tamunya menambah satu menu, kasir menekan
 * tombolnya lagi. Server memulangkan bill yang tadi dengan isinya yang TADI.
 * Yang di layar harus disusulkan ke bill itu juga; bill kedua untuk satu tamu
 * bawa pulang tak ada lagi yang menahan, sebab di sana banyak bill memang sah.
 *
 * `sama`: tak ada yang perlu disusulkan. `perluDilihat`: menyusulkannya akan
 * menghilangkan atau menimpa sesuatu (baris yang tak ada di layar, atau pesanan
 * atas nama tamu lain), jadi kasir melihat bill-nya dulu.
 */
export function cocokkanBill<B extends BarisLayar>(
  layar: LayarBill<B>,
  bill: OpenBillDetail,
) {
  const tertinggal = [...bill.items];
  const ambil = (cocok: (b: OpenBillItemDto) => boolean) => {
    const i = tertinggal.findIndex(cocok);
    return i < 0 ? undefined : tertinggal.splice(i, 1)[0];
  };
  const pasangan = new Map<B, OpenBillItemDto>();
  // Yang persis sama didahulukan. Pesanan QR di meja yang sama bisa menunya
  // sama dengan catatan lain, dan catatannya tak boleh tertimpa.
  for (const cocok of [barisnya, persis, semenu]) {
    for (const l of layar.cart) {
      const b = pasangan.has(l) ? undefined : ambil((x) => cocok(l, x));
      if (b) pasangan.set(l, b);
    }
  }
  let berubah = false;
  const pasangkan = (l: B, b: OpenBillItemDto | undefined): B[] => {
    if (!b) {
      berubah = true;
      return [l];
    }
    const tersimpan = { ...l, billItemId: b.id, hargaKunci: b.harga_satuan, pesananStatus: b.pesanan_status };
    if (bisaDitambah(b.pesanan_status) || l.qty <= b.qty) {
      berubah ||= !persis(l, b);
      return [tersimpan];
    }
    // Dapur sudah menutupnya di sela itu. Yang ditutup tetap sebanyak yang ia
    // lihat; tambahannya pesanan baru, yang bisa jadi sudah dipisah server.
    const lama = { ...tersimpan, key: b.id, qty: b.qty };
    berubah ||= !persis(lama, b);
    const sisa = pesananBaruDari(l, l.key === b.id ? uuidV4() : l.key, selisihPorsi(l, b));
    return [lama, ...pasangkan(sisa, ambil((x) => persis(sisa, x)) ?? ambil((x) => kembar(sisa, x)))];
  };
  /** Tiap baris layar, searah urutannya: lebih dari satu bila porsinya sudah terpisah di bill. */
  const potongan = layar.cart.map((l) => pasangkan(l, pasangan.get(l)));
  const identitas = [[bill.customer_nama ?? "", layar.nama.trim()], [bill.customer_wa ?? "", layar.wa.trim()]];
  return {
    /** Keranjangnya; baris yang sudah ada di bill membawa id, harga terkunci, dan status dapurnya. */
    cart: potongan.flat(),
    potongan,
    tertinggal,
    sama:
      !berubah &&
      tertinggal.length === 0 &&
      layar.mejaId === bill.meja_id &&
      identitas.every(([tadi, kini]) => tadi === kini),
    perluDilihat: tertinggal.length > 0 || identitas.some(([tadi, kini]) => tadi && kini && tadi !== kini),
  };
}

/**
 * Kunci simpanan sebuah bill, dan isi layar tiap percobaan yang berangkat
 * dengannya. Dari semua percobaan sekunci, server hanya mengerjakan SATU, lalu
 * menyebut yang mana (`kiriman_tersimpan`): nomor urutnya di sini.
 */
export type KunciBill<B extends BarisLayar> = KunciPesanan & { percobaan: LayarBill<B>[] };

/** [layar] berangkat lagi: kuncinya tetap selama masih pesanan yang tadi. */
export function catatPercobaan<B extends BarisLayar>(lama: KunciBill<B> | null, layar: LayarBill<B>): KunciBill<B> {
  const kunci = kunciPesanan(lama, layar.cart.map((l) => l.key));
  // Kunci dari keranjang yang dititipkan versi aplikasi sebelum ini tak membawanya.
  const sebelumnya = kunci.ref === lama?.ref ? (lama.percobaan ?? []) : [];
  const tadi = sebelumnya[sebelumnya.length - 1];
  // Ditekan lagi tanpa mengubah apa pun: masih percobaan yang tadi.
  const sama =
    tadi && tadi.cart === layar.cart && tadi.mejaId === layar.mejaId && tadi.nama === layar.nama && tadi.wa === layar.wa;
  return { ...kunci, percobaan: sama ? sebelumnya : [...sebelumnya, layar] };
}

/** Isi layar percobaan yang menurut [bill] tersimpan; `undefined` bila server tak menyebutnya. */
export const percobaanTersimpan = <B extends BarisLayar>(kunci: KunciBill<B> | null, bill: OpenBillDetail) =>
  kunci?.percobaan[Number(bill.kiriman_tersimpan) - 1];
