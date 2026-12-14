/**
 * Layout struk thermal (ESC/POS) — dipakai tombol "Cetak Thermal",
 * auto-print setelah pembayaran, dan Cetak Tes di pengaturan printer.
 */
import { teksAddon } from "./addon";
import { EscPosBuilder } from "./escpos";
import { KETERANGAN_SALINAN_STRUK, cetakTandaSalinan, labelCabangKertas } from "./order-slip";
import type { MetodeBayar } from "./types";

const METODE_LABEL: Record<MetodeBayar, string> = {
  campuran: "Campuran",
  tunai: "Tunai",
  qris: "QRIS",
  transfer: "Transfer",
  piutang: "Piutang",
  dp: "DP reservasi",
};

export interface ReceiptItem {
  nama: string;
  qty: number;
  hargaSatuan: number;
  lineTotal: number;
  /** penanda per baris, mis. "DI" saat item dine-in di transaksi bawa pulang */
  tag?: string | null;
  /** catatan personalisasi per baris (mis. "tanpa gula") */
  catatan?: string | null;
  /** add-on per porsi — harganya SUDAH termasuk di `hargaSatuan` */
  addons?: AddonKertas[] | null;
}

/** Add-on sejauh yang dicetak di struk & bon: nama, jumlah, harga per pilih. */
export interface AddonKertas {
  nama: string;
  jumlah: number;
  harga: number;
}

/**
 * "  + Extra mie x2 (+Rp6.000)" — gratis cukup namanya. Tambahan harganya di
 * dalam kurung, BUKAN di kolom kanan: kolom kanan adalah total baris, dan
 * angka add-on di sana terbaca sebagai baris tagihan kedua.
 */
export function teksAddonKertas(a: AddonKertas): string {
  const tambah = a.harga * a.jumlah;
  return `  + ${teksAddon(a)}${tambah > 0 ? ` (+${formatRupiahAscii(tambah)})` : ""}`;
}

export interface ReceiptData {
  companyNama: string;
  alamat?: string | null;
  telepon?: string | null;
  /** tampilkan alamat & telepon di header struk */
  showAlamat: boolean;
  branchNama: string;
  nomor: string;
  /** waktu yang SUDAH diformat (mis. "09/07 14.30") */
  waktu: string;
  isDineIn: boolean;
  /** label meja terpilih (mis. "Meja 3" / "Ruang Tunggu"); null bila tak ada */
  mejaLabel?: string | null;
  /** nama konsumen/member (null/undefined bila tanpa member) */
  customerNama?: string | null;
  /** nomor WhatsApp konsumen */
  customerWa?: string | null;
  items: ReceiptItem[];
  subtotal: number;
  /** potongan harga per transaksi (Rp); 0/undefined = tanpa diskon */
  diskon?: number;
  /** persen diskon bila mode persen (utk label "Diskon 10%"); null = nominal */
  diskonPersen?: number | null;
  pos?: import("./types").PosNota | null;
  pb1Amount: number;
  pb1Rate?: number | null;
  total: number;
  /** metode pembayaran (null/undefined → tak ditampilkan) */
  pembayaran?: import("./types").BagianBayar[];
  metodeBayar?: MetodeBayar | null;
  /** uang tunai diterima (untuk hitung kembalian di struk) */
  uangDiterima?: number | null;
  /**
   * Uang yang SUDAH DIKEMBALIKAN atas nota ini (kumulatif; 0/undefined = belum
   * pernah ada refund).
   *
   * Barisnya dicetak SESUDAH total, dan totalnya sendiri sudah menyusut. Tanpa
   * baris ini, struk cetak ulang hanya menampilkan porsi & total yang lebih
   * kecil dari struk asli di tangan pembeli — dua kertas dengan angka berbeda
   * dan tak satu pun menjelaskan sebabnya. Cetak ulang justru dipakai saat ada
   * perselisihan, jadi di situlah keterangannya paling dibutuhkan.
   */
  refundTotal?: number | null;
  catatan?: string | null;
  /** nama kasir yang melayani (dicetak di bawah nota) */
  kasir?: string | null;
  /** teks footer dari pengaturan perusahaan */
  footer?: string | null;
  /** cetakan KEDUA dst. dari nota yang sama — kepala & kaki bertanda SALINAN */
  salinan?: boolean;
  /** tautan ulasan (`tautanUlasan`) — dicetak sebagai QR di bawah footer; null = tanpa */
  ulasanUrl?: string | null;
}

export interface ReceiptOptions {
  charsPerLine: number;
  cut: boolean;
  drawerKick: boolean;
  feedLines: number;
}

/**
 * Format rupiah ASCII murni ("Rp34.000"). Jangan pakai Intl "id-ID" untuk
 * struk thermal — hasilnya mengandung no-break space (0xA0).
 */
export function formatRupiahAscii(n: number): string {
  const v = Math.round(Math.abs(n));
  const sign = n < 0 ? "-" : "";
  return `${sign}Rp${v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/**
 * Kembalian yang tertulis di struk (cetak maupun WhatsApp) — SATU rumah:
 * uang diterima dikurangi bagian TUNAI (pembayaran campuran) atau total,
 * tak pernah minus.
 */
export function kembalianStruk(
  total: number,
  uangDiterima: number,
  pembayaran?: readonly { metode: MetodeBayar; nominal: number }[] | null,
): number {
  const tunai = pembayaran?.find((b) => b.metode === "tunai")?.nominal ?? total;
  return Math.max(0, uangDiterima - tunai);
}

export function buildReceiptBytes(data: ReceiptData, opts: ReceiptOptions): Uint8Array {
  const b = new EscPosBuilder(opts.charsPerLine);
  b.init();
  if (opts.drawerKick) b.drawerKick();
  if (data.salinan) cetakTandaSalinan(b, KETERANGAN_SALINAN_STRUK);

  // Header
  b.align("center").bold(true).size("tall").text(data.companyNama).size("normal").bold(false);
  if (data.showAlamat) {
    if (data.alamat) b.text(data.alamat);
    if (data.telepon) b.text(`Telp: ${data.telepon}`);
  }
  b.text(labelCabangKertas(data.branchNama));
  b.align("left").divider();
  b.line(data.nomor, data.waktu);
  b.text(data.isDineIn ? "Dine-in" : "Bawa pulang");
  // Nomor antrian (urutan hari ini, dari akhir nomor struk) — paling menonjol
  const antrian = Number(data.nomor.slice(-4));
  if (Number.isFinite(antrian) && antrian > 0) {
    b.align("center").bold(true).size("tall").text(`Antrian ${antrian}`).size("normal").bold(false).align("left");
  }
  // Identitas pesanan: nama konsumen bila ada, jika tidak → meja
  const pesananUntuk = data.customerNama || data.mejaLabel;
  if (pesananUntuk) {
    b.align("center").bold(true).text(pesananUntuk).bold(false).align("left");
  }
  if (data.customerNama && data.mejaLabel) b.text(`Meja: ${data.mejaLabel}`);
  // Catatan: nomor WhatsApp konsumen SENGAJA tidak dicetak (privasi).
  b.divider();

  // Item
  for (const it of data.items) {
    b.text(it.nama);
    const qtyStr = Number.isInteger(it.qty) ? String(it.qty) : it.qty.toFixed(2);
    const tag = it.tag ? ` (${it.tag})` : "";
    b.line(`  ${qtyStr} x ${formatRupiahAscii(it.hargaSatuan)}${tag}`, formatRupiahAscii(it.lineTotal));
    for (const a of it.addons ?? []) b.text(teksAddonKertas(a));
    if (it.catatan?.trim()) b.text(`  * ${it.catatan.trim()}`);
  }
  b.divider();

  // Total
  b.line("Subtotal", formatRupiahAscii(data.subtotal));
  if (data.diskon && data.diskon > 0) {
    b.line(
      `Diskon${data.diskonPersen ? ` ${data.diskonPersen}%` : ""}`,
      formatRupiahAscii(-data.diskon),
    );
  }
  if (data.pos) {
    const p = data.pos;
    if (p.kanal !== "toko") b.text("Kanal: " + p.kanal);
    if (p.promo_nama) b.line("Termasuk " + p.promo_nama, formatRupiahAscii(p.promo));
    if (p.service > 0) b.line("Service", formatRupiahAscii(p.service));
    if (p.poin_ditukar) b.line("Poin ditukar (" + p.poin_ditukar + ")", formatRupiahAscii(p.tebus));
    if (p.poin_diperoleh) b.line("Poin diperoleh", String(p.poin_diperoleh));
  }
  if (data.pb1Amount > 0) {
    b.line(`PB1${data.pb1Rate ? ` ${data.pb1Rate}%` : ""}`, formatRupiahAscii(data.pb1Amount));
  }
  b.bold(true).size("tall").line("TOTAL", formatRupiahAscii(data.total)).size("normal").bold(false);
  if (data.refundTotal && data.refundTotal > 0) {
    b.line("Sudah dikembalikan", formatRupiahAscii(data.refundTotal));
  }

  // Metode bayar + kembalian (tunai)
  if (data.metodeBayar) {
    b.text(`Metode: ${METODE_LABEL[data.metodeBayar]}`);
    for (const bagian of data.pembayaran ?? []) b.line(METODE_LABEL[bagian.metode], formatRupiahAscii(bagian.nominal));
    if ((data.metodeBayar === "tunai" || data.metodeBayar === "campuran") && data.uangDiterima != null) {
      b.line("Uang diterima", formatRupiahAscii(data.uangDiterima));
      b.line("Kembali", formatRupiahAscii(kembalianStruk(data.total, data.uangDiterima, data.pembayaran)));
    }
  }

  if (data.catatan) {
    b.divider().text(`Catatan: ${data.catatan}`);
  }

  // Nama kasir yang melayani (di bawah nota)
  if (data.kasir) b.align("left").text(`Kasir: ${data.kasir}`);

  // Footer
  b.align("center").text(data.footer?.trim() ? data.footer : "Terima kasih!");
  if (data.ulasanUrl?.trim()) b.feed(1).text("Pindai untuk beri ulasan").qr(data.ulasanUrl.trim());
  if (data.salinan) cetakTandaSalinan(b.divider(), KETERANGAN_SALINAN_STRUK);

  b.feed(opts.feedLines);
  if (opts.cut) b.cut();
  return b.build();
}

/** Halaman tes: penggaris kolom + contoh gaya, untuk cek lebar & koneksi. */
export function buildTestPrintBytes(opts: ReceiptOptions): Uint8Array {
  const b = new EscPosBuilder(opts.charsPerLine);
  b.init();
  b.align("center").bold(true).text("=== CETAK TES ===").bold(false);
  b.align("left");
  let ruler = "";
  for (let i = 1; i <= opts.charsPerLine; i++) ruler += String(i % 10);
  b.text(ruler);
  b.text(`Lebar: ${opts.charsPerLine} kolom`);
  b.bold(true).text("Teks tebal").bold(false);
  b.size("tall").text("Teks tinggi 2x").size("normal");
  b.line("Kiri", "Kanan");
  b.line("Contoh item", formatRupiahAscii(34000));
  b.align("center").text("Jika semua baris rapi,");
  b.text("printer siap dipakai.");
  b.feed(opts.feedLines);
  if (opts.cut) b.cut();
  return b.build();
}
