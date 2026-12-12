/**
 * SLIP PESANAN (bon dapur) — menu & jumlah saja, TANPA HARGA.
 *
 * Kertas kedua di kasir, dipakai untuk dua hal yang sama-sama bukan bukti
 * pembayaran: lembar yang dibawa ke dapur/bar, dan lembar yang ditinggalkan di
 * meja tamu supaya mereka bisa mencocokkan pesanannya. Dicetak pada Open Bill
 * (yang memang belum dibayar) maupun pada penjualan yang langsung lunas.
 *
 * KENAPA TIPENYA SENDIRI, bukan menumpang `ReceiptData`.
 *
 * `OrderSlipItem` TIDAK PUNYA kolom harga sama sekali. Kalau slip ini dibangun
 * dari `ReceiptData`, "tanpa harga" cuma jadi pilihan saat mencetak — dan
 * pilihan bisa dibatalkan tanpa sengaja oleh siapa pun yang kelak menambahkan
 * satu baris `b.line(...)` di sini. Dengan tipe yang memang tak membawa
 * angkanya, harga tak bisa bocor ke kertas ini meski ada yang mencobanya:
 * tak ada nilai yang bisa dicetak.
 *
 * Nomor & antrian sengaja OPSIONAL: penjualan lunas punya nomor nota, Open
 * Bill belum tentu. Yang menggantikannya sebagai identitas adalah MEJA dan
 * nama tamu — dan itu memang yang dipakai orang dapur untuk mengantar.
 */
import { teksAddon } from "./addon";
import { EscPosBuilder } from "./escpos";
import type { KunciLabelKertas, PenerjemahKertas } from "./label-kertas";
import type { ReceiptOptions } from "./receipt";

export interface OrderSlipItem {
  nama: string;
  qty: number;
  /** penanda per baris, mis. "DI"/"TA" saat sajiannya beda dari transaksinya */
  tag?: string | null;
  /** catatan personalisasi per baris (mis. "tanpa gula") */
  catatan?: string | null;
  /**
   * Add-on per porsi ("Extra mie x2", "Tanpa sayur") — perintah untuk dapur.
   * SENGAJA hanya nama & jumlah: tipe ini tak membawa harga, sama seperti
   * barisnya.
   */
  addons?: { nama: string; jumlah: number }[] | null;
}

export interface OrderSlipData {
  companyNama: string;
  branchNama: string;
  /** nomor nota bila sudah ada; Open Bill yang belum bernomor → null */
  nomor?: string | null;
  /** waktu yang SUDAH diformat (mis. "09/07 14.30") */
  waktu: string;
  isDineIn: boolean;
  mejaLabel?: string | null;
  customerNama?: string | null;
  items: OrderSlipItem[];
  /** catatan pesanan (bukan catatan baris) */
  catatan?: string | null;
  kasir?: string | null;
  /** cetakan KEDUA dst. dari pesanan yang sama — lihat `cetakTandaSalinan` */
  salinan?: boolean;
}

/**
 * Tanda CETAK ULANG di kepala & kaki kertas.
 *
 * Permintaan pemilik: nota yang dicetak kedua kalinya harus kelihatan salinan,
 * "biar tidak disangka orderan baru". Di dapur, dua kertas berisi pesanan yang
 * sama tanpa tanda apa pun dibaca sebagai dua pesanan — dan dimasak dua kali.
 * Dicetak di ATAS (yang pertama dibaca) dan di BAWAH (yang tersisa saat kertas
 * disobek di tengah). Ponsel mencerminkannya di `receipt_builder.dart`.
 */
export const TEKS_SALINAN = "** SALINAN **";
export function cetakTandaSalinan(b: EscPosBuilder, keterangan: string): void {
  b.align("center").bold(true).size("tall").text(TEKS_SALINAN).size("normal");
  b.text(keterangan).bold(false).align("left");
}
export const KETERANGAN_SALINAN_STRUK = "CETAK ULANG / COPY";

/**
 * Tanda salinan untuk kertas PEMBELI (struk), dalam bahasa negaranya.
 * Indonesia: persis `cetakTandaSalinan(b, KETERANGAN_SALINAN_STRUK)`.
 */
export function cetakTandaSalinanKertas(
  b: EscPosBuilder,
  t: PenerjemahKertas,
  keterangan: KunciLabelKertas,
): void {
  b.align("center").bold(true).size("tall").text(t.l("salinan")).size("normal");
  b.text(t.l(keterangan)).bold(false).align("left");
}
export const KETERANGAN_SALINAN_PESANAN = "BUKAN PESANAN BARU";

/**
 * Baris cabang di kepala kertas & struk layar: "Cabang <nama>" — kecuali
 * namanya SUDAH diawali "Cabang" (laporan uji 31 Okt 2026: "Cabang Cabang
 * Demo"). Satu rumah untuk struk, bon tagihan, dan slip pesanan; ponsel
 * mencerminkannya di `receipt_builder.dart`.
 */
export function labelCabangKertas(nama: string): string {
  const n = nama.trim();
  return /^cabang\b/i.test(n) ? n : `Cabang ${n}`;
}

/**
 * Baris cabang dalam bahasa negaranya. Indonesia: `labelCabangKertas`.
 * Saudi: "Branch / الفرع: Olaya" — kecuali namanya sudah menyebut cabang.
 */
export function labelCabangNegara(nama: string, t: PenerjemahKertas): string {
  if (!t.dwibahasa) return labelCabangKertas(nama);
  const n = nama.trim();
  return /^(branch|cabang)\b/i.test(n) || n.startsWith("فرع") || n.startsWith("الفرع") ? n : t.titik("cabang", n);
}

/**
 * Waktu untuk KERTAS: "21/08, 14.30" — tanggal & jam pada zona yang diminta.
 *
 * Di sini, bukan di masing-masing klien: struk dan slip beredar berdampingan di
 * meja yang sama, dan dua rumusan yang menyimpang sedikit saja membuat dua
 * kertas untuk satu pesanan berbunyi jam berbeda — tanpa cara bagi yang
 * membacanya untuk tahu mana yang benar. Web membungkusnya di `lib/format.ts`
 * (yang memang memaku WIB); server mengoper zona perusahaan.
 */
export function waktuKertas(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(d);
}

/** Jumlah porsi di slip — cacah, bukan rupiah. */
export function totalPorsi(items: OrderSlipItem[]): number {
  return items.reduce((a, it) => a + it.qty, 0);
}

/** Qty tanpa desimal palsu: 2 → "2", 1.5 → "1.5". */
function qtyTeksSlip(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : String(qty);
}

export function buildOrderSlipBytes(data: OrderSlipData, opts: ReceiptOptions): Uint8Array {
  // Slip ini untuk dapur: labelnya tetap bahasa aplikasi. Pelukis diteruskan
  // supaya NAMA menu/tamu berhuruf Arab tercetak, bukan jadi baris kosong.
  const b = new EscPosBuilder(opts.charsPerLine, opts.pelukis ?? null);
  b.init();
  // SENGAJA tanpa `drawerKick`: slip ini bukan pembayaran, dan membuka laci
  // tiap kali pesanan dikirim ke dapur adalah undangan bagi selisih kas.

  // Judul lebih dulu, sebelum apa pun. Kertas ini beredar di dapur dan di meja
  // tamu berdampingan dengan struk sungguhan; yang pertama harus dijawab
  // olehnya adalah "ini bukan bukti bayar".
  if (data.salinan) cetakTandaSalinan(b, KETERANGAN_SALINAN_PESANAN);
  b.align("center").bold(true).size("tall").text("PESANAN").size("normal");
  b.text(data.companyNama).bold(false);
  b.text(labelCabangKertas(data.branchNama));
  b.align("left").divider();

  if (data.nomor) b.line(data.nomor, data.waktu);
  else b.line("", data.waktu);
  b.text(data.isDineIn ? "Dine-in" : "Bawa pulang");

  // Nomor antrian: dari empat digit terakhir nomor nota, sama seperti struk.
  const antrian = data.nomor ? Number(data.nomor.slice(-4)) : NaN;
  if (Number.isFinite(antrian) && antrian > 0) {
    b.align("center")
      .bold(true)
      .size("tall")
      .text(`Antrian ${antrian}`)
      .size("normal")
      .bold(false)
      .align("left");
  }

  // Identitas antar: meja lebih dulu — itu yang dipakai mengantarkan makanan.
  // (Pada struk urutannya kebalikannya, sebab di sana yang dicari nama tamu.)
  if (data.mejaLabel) {
    b.align("center").bold(true).size("tall").text(data.mejaLabel).size("normal").bold(false).align("left");
  }
  if (data.customerNama) {
    b.align("center").bold(true).text(data.customerNama).bold(false).align("left");
  }
  b.divider();

  /*
   * Barisnya: "2x Nasi Goreng" — jumlah DI DEPAN, tanpa kolom kanan.
   *
   * Struk menaruh angka di kanan karena di sana yang disejajarkan rupiah. Di
   * sini tak ada kolom kanan sama sekali, jadi jumlahnya dibawa ke depan di
   * mana mata membacanya lebih dulu — yang dicari orang dapur "berapa", bukan
   * "apa".
   */
  for (const it of data.items) {
    const tag = it.tag ? ` (${it.tag})` : "";
    b.bold(true).text(`${qtyTeksSlip(it.qty)}x ${it.nama}${tag}`).bold(false);
    // Add-on SEBELUM catatan: ia bagian dari pesanannya, catatan keterangannya.
    // `menjorok`, bukan `text`: `text` membuang spasi depan, jadi keduanya
    // dulu tercetak sejajar nama menu dan terbaca sebagai pesanan sendiri.
    for (const a of it.addons ?? []) b.menjorok("   + ", teksAddon(a));
    if (it.catatan?.trim()) b.menjorok("   * ", it.catatan.trim());
  }
  b.divider();

  // Cacah porsi — angka, tapi bukan uang. Berguna untuk memeriksa cepat bahwa
  // tak ada baris yang tertinggal saat slipnya sobek atau tercetak separuh.
  b.line("Total porsi", String(totalPorsi(data.items)));

  if (data.catatan?.trim()) b.divider().text(`Catatan: ${data.catatan.trim()}`);
  if (data.kasir) b.text(`Kasir: ${data.kasir}`);
  if (data.salinan) cetakTandaSalinan(b.divider(), KETERANGAN_SALINAN_PESANAN);

  b.feed(opts.feedLines);
  if (opts.cut) b.cut();
  return b.build();
}
