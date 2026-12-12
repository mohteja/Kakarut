/**
 * Layout struk thermal (ESC/POS) — dipakai tombol "Cetak Thermal",
 * auto-print setelah pembayaran, dan Cetak Tes di pengaturan printer.
 */
import { teksAddon } from "./addon";
import { EscPosBuilder } from "./escpos";
import { KETERANGAN_SALINAN_STRUK, cetakTandaSalinan, labelCabangKertas } from "./order-slip";
import { profilNegara } from "./negara";
import type { MetodeBayar } from "./types";

const METODE_LABEL: Record<MetodeBayar, string> = {
  campuran: "Campuran",
  tunai: "Tunai",
  qris: "QRIS",
  transfer: "Transfer",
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
export function teksAddonKertas(a: AddonKertas, negara?: string | null): string {
  const tambah = a.harga * a.jumlah;
  return `  + ${teksAddon(a)}${tambah > 0 ? ` (+${formatRupiahAscii(tambah, negara)})` : ""}`;
}

export interface ReceiptData {
  /**
   * Negara perusahaan (`NEGARA`) — menentukan mata uang & nama pajak di
   * kertas. Kosong = Indonesia, jadi pemanggil lama tak berubah.
   */
  negara?: string | null;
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
  /**
   * Faktur ZATCA nota ini (Arab Saudi, cabang berunit aktif): isi QR dan nomor
   * VAT penjual. Ada = kertasnya berjudul faktur pajak sederhana dan memuat
   * QR; kosong = struk biasa.
   */
  fiskal?: { qr: string; nomorVat?: string | null } | null;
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
export function formatRupiahAscii(n: number, negara?: string | null): string {
  const profil = profilNegara(negara);
  const sign = n < 0 ? "-" : "";
  if (profil.pecahan > 0) {
    // "SAR 1,234.50" — koma ribuan, titik desimal, tetap ASCII murni.
    const [bulat, pecah] = Math.abs(n).toFixed(profil.pecahan).split(".");
    return `${sign}${profil.simbol} ${bulat.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${pecah}`;
  }
  const v = Math.round(Math.abs(n));
  return `${sign}Rp${v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

export function buildReceiptBytes(data: ReceiptData, opts: ReceiptOptions): Uint8Array {
  const b = new EscPosBuilder(opts.charsPerLine);
  // Mata uang & nama pajak ikut negara perusahaan; kosong = Indonesia.
  const rp = (n: number) => formatRupiahAscii(n, data.negara);
  const profil = profilNegara(data.negara);
  // Saudi tak mengenal QRIS; slot non-tunai yang sama dipakai untuk kartu.
  const labelMetode = (m: MetodeBayar) => (profil.negara === "SA" && m === "qris" ? "Kartu" : METODE_LABEL[m]);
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
  // Faktur pajak sederhana (ZATCA): judul + nomor VAT penjual di kepala.
  if (data.fiskal) {
    b.bold(true).text("Simplified Tax Invoice").bold(false);
    if (data.fiskal.nomorVat) b.text(`VAT No: ${data.fiskal.nomorVat}`);
  }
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
    b.line(`  ${qtyStr} x ${rp(it.hargaSatuan)}${tag}`, rp(it.lineTotal));
    for (const a of it.addons ?? []) b.text(teksAddonKertas(a, data.negara));
    if (it.catatan?.trim()) b.text(`  * ${it.catatan.trim()}`);
  }
  b.divider();

  // Total
  b.line("Subtotal", rp(data.subtotal));
  if (data.diskon && data.diskon > 0) {
    b.line(
      `Diskon${data.diskonPersen ? ` ${data.diskonPersen}%` : ""}`,
      rp(-data.diskon),
    );
  }
  if (data.pos) {
    const p = data.pos;
    if (p.kanal !== "toko") b.text("Kanal: " + p.kanal);
    if (p.promo_nama) b.line("Termasuk " + p.promo_nama, rp(p.promo));
    if (p.service > 0) b.line("Service", rp(p.service));
    if (p.poin_ditukar) b.line("Poin ditukar (" + p.poin_ditukar + ")", rp(p.tebus));
    if (p.poin_diperoleh) b.line("Poin diperoleh", String(p.poin_diperoleh));
  }
  if (data.pb1Amount > 0) {
    b.line(`${profil.labelPajak}${data.pb1Rate ? ` ${data.pb1Rate}%` : ""}`, rp(data.pb1Amount));
  }
  b.bold(true).size("tall").line("TOTAL", rp(data.total)).size("normal").bold(false);
  if (data.refundTotal && data.refundTotal > 0) {
    b.line("Sudah dikembalikan", rp(data.refundTotal));
  }

  // Metode bayar + kembalian (tunai)
  if (data.metodeBayar) {
    b.text(`Metode: ${labelMetode(data.metodeBayar)}`);
    for (const bagian of data.pembayaran ?? []) b.line(labelMetode(bagian.metode), rp(bagian.nominal));
    const tunai = data.pembayaran?.find(b => b.metode === "tunai")?.nominal ?? data.total;
    if ((data.metodeBayar === "tunai" || data.metodeBayar === "campuran") && data.uangDiterima != null) {
      b.line("Uang diterima", rp(data.uangDiterima));
      // Dipanggil LANGSUNG (bukan lewat `rp`) supaya penjaga "nilai yang diadili
      // di dalam fungsi lain" tetap melihat situs aritmetika ini.
      b.line("Kembali", formatRupiahAscii(Math.max(0, data.uangDiterima - tunai), data.negara));
    }
  }

  if (data.catatan) {
    b.divider().text(`Catatan: ${data.catatan}`);
  }

  // Nama kasir yang melayani (di bawah nota)
  if (data.kasir) b.align("left").text(`Kasir: ${data.kasir}`);

  // QR faktur ZATCA — di atas footer supaya tak terpotong sobekan kertas.
  if (data.fiskal?.qr) b.align("center").qr(data.fiskal.qr);

  // Footer
  b.align("center").text(data.footer?.trim() ? data.footer : "Terima kasih!");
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
