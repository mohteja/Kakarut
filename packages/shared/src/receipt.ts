/**
 * Layout struk thermal (ESC/POS) — dipakai tombol "Cetak Thermal",
 * auto-print setelah pembayaran, dan Cetak Tes di pengaturan printer.
 */
import { teksAddon } from "./addon";
import { EscPosBuilder, type PelukisTeks } from "./escpos";
import { penerjemahKertas, type PenerjemahKertas } from "./label-kertas";
import { cetakTandaSalinanKertas, labelCabangNegara } from "./order-slip";
import { profilNegara } from "./negara";
import type { MetodeBayar } from "./types";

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
  return `${AWALAN_ADDON_KERTAS}${isiAddonKertas(a, negara)}`;
}

/** Awalan baris add-on & catatan di struk/bon — dicetak MENJOROK (`b.menjorok`). */
export const AWALAN_ADDON_KERTAS = "  + ";
export const AWALAN_CATATAN_KERTAS = "  * ";

/** Isi baris add-on tanpa awalannya: "Extra mie x2 (+Rp6.000)". */
export function isiAddonKertas(a: AddonKertas, negara?: string | null): string {
  const tambah = a.harga * a.jumlah;
  return `${teksAddon(a)}${tambah > 0 ? ` (+${formatRupiahAscii(tambah, negara)})` : ""}`;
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
  /** tautan ulasan (`tautanUlasan`) — dicetak sebagai QR di bawah footer; null = tanpa */
  ulasanUrl?: string | null;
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
  /**
   * Pelukis teks perangkat ini — diisi pemanggil HANYA untuk perusahaan yang
   * kertasnya memuat huruf Arab (Arab Saudi). Kosong = seluruh kertas ASCII,
   * persis seperti sebelum raster ada. Lihat `GambarCetak` di `escpos.ts`.
   */
  pelukis?: PelukisTeks | null;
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

/**
 * Label baris pajak: "PB1 10%" · "VAT 15%" · "VAT 15% / ضريبة القيمة المضافة".
 * Nama pajaknya dari profil negara, bukan dari tabel label — supaya negara
 * berikutnya cukup mengisi profilnya.
 */
export function labelPajakKertas(
  negara: string | null | undefined,
  tarif: number | null | undefined,
  t: PenerjemahKertas,
): string {
  const dasar = `${profilNegara(negara).labelPajak}${tarif ? ` ${tarif}%` : ""}`;
  const arab = t.arab("pajak");
  return arab ? `${dasar} / ${arab}` : dasar;
}

export function buildReceiptBytes(data: ReceiptData, opts: ReceiptOptions): Uint8Array {
  const b = new EscPosBuilder(opts.charsPerLine, opts.pelukis ?? null);
  // Mata uang & nama pajak ikut negara perusahaan; kosong = Indonesia.
  const rp = (n: number) => formatRupiahAscii(n, data.negara);
  const profil = profilNegara(data.negara);
  // Label kertas ikut negara: Indonesia apa adanya; Saudi Inggris + Arab
  // (Arabnya hanya bila perangkat ini sanggup melukisnya). Saudi tak mengenal
  // QRIS — slot non-tunai yang sama terbaca kartu (`LABEL_KERTAS.qris`).
  const t = penerjemahKertas(data.negara, b.bisaArab);
  b.init();
  if (opts.drawerKick) b.drawerKick();
  if (data.salinan) cetakTandaSalinanKertas(b, t, "cetakUlang");

  // Header
  b.align("center").bold(true).size("tall").text(data.companyNama).size("normal").bold(false);
  if (data.showAlamat) {
    if (data.alamat) b.text(data.alamat);
    if (data.telepon) b.text(t.titik("telp", data.telepon));
  }
  b.text(labelCabangNegara(data.branchNama, t));
  // Faktur pajak sederhana (ZATCA): judul + nomor VAT penjual di kepala.
  // Judul Arabnya di barisnya sendiri, di ATAS judul Inggris.
  if (data.fiskal) {
    b.bold(true);
    if (t.arab("fakturPajak")) b.text(t.arab("fakturPajak"));
    b.text("Simplified Tax Invoice").bold(false);
    // Dwibahasa: label di barisnya sendiri, nomornya di bawah sebagai teks
    // printer. Satu baris "VAT No: 3101… / الرقم الضريبي" tak muat di kertas
    // 58 mm dan terbungkus DI TENGAH label Arabnya.
    if (data.fiskal.nomorVat) {
      if (t.arab("nomorVat")) b.text(t.l("nomorVat")).text(data.fiskal.nomorVat);
      else b.text(t.titik("nomorVat", data.fiskal.nomorVat));
    }
  }
  b.align("left").divider();
  b.line(data.nomor, data.waktu);
  b.text(t.l(data.isDineIn ? "dineIn" : "bawaPulang"));
  // Nomor antrian (urutan hari ini, dari akhir nomor struk) — paling menonjol
  const antrian = Number(data.nomor.slice(-4));
  if (Number.isFinite(antrian) && antrian > 0) {
    b.align("center").bold(true).size("tall").text(t.nilai("antrian", antrian)).size("normal").bold(false).align("left");
  }
  // Identitas pesanan: nama konsumen bila ada, jika tidak → meja
  const pesananUntuk = data.customerNama || data.mejaLabel;
  if (pesananUntuk) {
    b.align("center").bold(true).text(pesananUntuk).bold(false).align("left");
  }
  if (data.customerNama && data.mejaLabel) b.text(t.titik("meja", data.mejaLabel));
  // Catatan: nomor WhatsApp konsumen SENGAJA tidak dicetak (privasi).
  b.divider();

  // Item
  for (const it of data.items) {
    b.text(it.nama);
    const qtyStr = Number.isInteger(it.qty) ? String(it.qty) : it.qty.toFixed(2);
    const tag = it.tag ? ` (${it.tag})` : "";
    b.line(`  ${qtyStr} x ${rp(it.hargaSatuan)}${tag}`, rp(it.lineTotal));
    // `menjorok`, bukan `text`: `text` membuang spasi depan, jadi add-on &
    // catatan dulu tercetak sejajar nama menu. Cermin `_teksMenjorok` ponsel.
    for (const a of it.addons ?? []) b.menjorok(AWALAN_ADDON_KERTAS, isiAddonKertas(a, data.negara));
    if (it.catatan?.trim()) b.menjorok(AWALAN_CATATAN_KERTAS, it.catatan.trim());
  }
  b.divider();

  // Total
  b.line(t.l("subtotal"), rp(data.subtotal));
  if (data.diskon && data.diskon > 0) {
    b.line(
      data.diskonPersen ? t.nilai("diskon", `${data.diskonPersen}%`) : t.l("diskon"),
      rp(-data.diskon),
    );
  }
  if (data.pos) {
    const p = data.pos;
    if (p.kanal !== "toko") b.text(t.titik("kanal", p.kanal));
    if (p.promo_nama) b.line(t.nilai("termasuk", p.promo_nama), rp(p.promo));
    if (p.service > 0) b.line(t.l("service"), rp(p.service));
    if (p.poin_ditukar) b.line(t.nilai("poinDitukar", "(" + p.poin_ditukar + ")"), rp(p.tebus));
    if (p.poin_diperoleh) b.line(t.l("poinDiperoleh"), String(p.poin_diperoleh));
  }
  if (data.pb1Amount > 0) {
    b.line(labelPajakKertas(data.negara, data.pb1Rate, t), rp(data.pb1Amount));
  }
  b.bold(true).size("tall").line(t.l("total"), rp(data.total)).size("normal").bold(false);
  if (data.refundTotal && data.refundTotal > 0) {
    b.line(t.l("sudahDikembalikan"), rp(data.refundTotal));
  }

  // Metode bayar + kembalian (tunai)
  if (data.metodeBayar) {
    b.text(t.pasangan("metode", data.metodeBayar));
    for (const bagian of data.pembayaran ?? []) b.line(t.l(bagian.metode), rp(bagian.nominal));
    if ((data.metodeBayar === "tunai" || data.metodeBayar === "campuran") && data.uangDiterima != null) {
      b.line(t.l("uangDiterima"), rp(data.uangDiterima));
      b.line(t.l("kembali"), formatRupiahAscii(kembalianStruk(data.total, data.uangDiterima, data.pembayaran), data.negara));
    }
  }

  if (data.catatan) {
    b.divider().text(t.titik("catatan", data.catatan));
  }

  // Nama kasir yang melayani (di bawah nota)
  if (data.kasir) b.align("left").text(t.titik("kasir", data.kasir));

  // QR faktur ZATCA — di atas footer supaya tak terpotong sobekan kertas.
  if (data.fiskal?.qr) b.align("center").qr(data.fiskal.qr);

  // Footer
  b.align("center").text(data.footer?.trim() ? data.footer : t.l("terimaKasih"));
  if (data.ulasanUrl?.trim()) b.feed(1).text(t.l("pindaiUlasan")).qr(data.ulasanUrl.trim());
  if (data.salinan) cetakTandaSalinanKertas(b.divider(), t, "cetakUlang");

  b.feed(opts.feedLines);
  if (opts.cut) b.cut();
  return b.build();
}

/** Halaman tes: penggaris kolom + contoh gaya, untuk cek lebar & koneksi. */
/**
 * `negara`: negara perusahaan pemilik printer — menentukan mata uang pada baris
 * contoh ("Rp 34.000" · "SAR 34,000.00"). Tak diisi = Indonesia.
 */
export function buildTestPrintBytes(opts: ReceiptOptions, negara?: string | null): Uint8Array {
  const b = new EscPosBuilder(opts.charsPerLine, opts.pelukis ?? null);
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
  b.line("Contoh item", formatRupiahAscii(34000, negara));
  // Printer perusahaan Saudi: dua baris bergambar, supaya pemilik bisa melihat
  // sendiri printernya mencetak huruf Arab (raster) sebelum dipakai berjualan.
  if (b.bisaArab) {
    b.line("Arabic / عربي", formatRupiahAscii(12.5, negara));
    b.align("center").bold(true).text("اختبار الطباعة العربية").bold(false);
  }
  b.align("center").text("Jika semua baris rapi,");
  b.text("printer siap dipakai.");
  b.feed(opts.feedLines);
  if (opts.cut) b.cut();
  return b.build();
}
