/**
 * Builder perintah ESC/POS bebas-dependensi untuk printer thermal
 * (58mm = 32 kolom, 80mm = 48 kolom pada Font A).
 * Dipakai di browser (Web Bluetooth / WebUSB / RawBT) — hanya byte murni.
 */

import type { PermintaanLukis } from "./types";

export const ESCPOS = {
  /** ESC @ — reset printer */
  INIT: [0x1b, 0x40],
  /** ESC t 0 — codepage CP437 (aman untuk ASCII) */
  CODEPAGE_CP437: [0x1b, 0x74, 0x00],
  ALIGN_LEFT: [0x1b, 0x61, 0x00],
  ALIGN_CENTER: [0x1b, 0x61, 0x01],
  ALIGN_RIGHT: [0x1b, 0x61, 0x02],
  BOLD_ON: [0x1b, 0x45, 0x01],
  BOLD_OFF: [0x1b, 0x45, 0x00],
  /** GS ! n — ukuran karakter */
  SIZE_NORMAL: [0x1d, 0x21, 0x00],
  /** tinggi 2× (lebar tetap — jumlah kolom tidak berubah) */
  SIZE_TALL: [0x1d, 0x21, 0x01],
  /** tinggi & lebar 2× (kolom efektif setengah) */
  SIZE_DOUBLE: [0x1d, 0x21, 0x11],
  LF: [0x0a],
  /** GS V 66 3 — feed + potong parsial (fungsi B, paling kompatibel) */
  CUT_PARTIAL: [0x1d, 0x56, 0x42, 0x03],
  /** ESC p 0 25 250 — kick laci kas pin 2 (50ms on / 500ms off) */
  DRAWER_KICK: [0x1b, 0x70, 0x00, 0x19, 0xfa],
} as const;

/** Jumlah kolom default per lebar kertas (Font A 12×24). */
export function kolomDefault(paperWidth: 58 | 80): number {
  return paperWidth === 80 ? 48 : 32;
}

const CHAR_MAP: Record<string, string> = {
  " ": " ", // nbsp — dihasilkan Intl.NumberFormat("id-ID") untuk "Rp "
  " ": " ",
  "×": "x",
  "·": ".",
  "•": "*",
  "—": "-",
  "–": "-",
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "…": "...",
};

/**
 * Printer thermal murah hanya andal untuk ASCII 0x20–0x7E.
 * Normalisasi aksen (é→e), petakan karakter tipografi umum, buang sisanya
 * (termasuk emoji).
 */
export function sanitizeAscii(s: string): string {
  let out = "";
  const normalized = s.normalize("NFKD");
  for (const ch of normalized) {
    if (ch === "\n" || ch === "\t") {
      out += ch === "\t" ? " " : "\n";
      continue;
    }
    const mapped = CHAR_MAP[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.codePointAt(0)!;
    if (code >= 0x20 && code <= 0x7e) out += ch;
    // selain itu: combining mark / emoji / non-latin → dibuang
  }
  return out;
}

/**
 * Bungkus teks per kata agar tiap baris ≤ width.
 *
 * `width` dijepit minimal 1. Bukan kerapian: dengan `width = 0`, gelung
 * pemotong-paksa di bawah memotong nol karakter tiap putaran dan tak pernah
 * maju — larik tumbuh sampai runtime menyerah. Menjepitnya membuat fungsi ini
 * mustahil menggantung, berapa pun lebar yang diberikan pemanggil.
 */
export function wrapText(s: string, width: number): string[] {
  const lines: string[] = [];
  const w = Math.max(1, Math.floor(width));
  for (const paragraph of s.split("\n")) {
    let current = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (word.length > w) {
        // kata lebih panjang dari satu baris → potong paksa
        if (current) {
          lines.push(current);
          current = "";
        }
        let rest = word;
        while (rest.length > w) {
          lines.push(rest.slice(0, w));
          rest = rest.slice(w);
        }
        current = rest;
      } else if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= w) {
        current += ` ${word}`;
      } else {
        lines.push(current);
        current = word;
      }
    }
    lines.push(current);
  }
  return lines.length > 0 ? lines : [""];
}

/**
 * Baris dua kolom: kiri rata kiri, kanan rata kanan, dipad spasi hingga
 * tepat `width`. Kiri yang kepanjangan dibungkus; kolom kanan menempel di
 * baris terakhir.
 */
export function padLine(left: string, right: string, width: number): string[] {
  // Kolom kanan yang TIDAK MUAT di kertas: dulu ini melempar RangeError lewat
  // `" ".repeat(negatif)`, dan karena struk dibangun sekali jalan, satu baris
  // seperti itu menggagalkan SELURUH struk — kasir tak punya apa pun untuk
  // diserahkan. Sekarang kanan turun ke barisnya sendiri apa adanya; printer
  // yang membungkusnya. Jelek, tapi tercetak.
  //
  // Hari ini semua kolom kanan berupa nominal terformat (≤ ~22 karakter) atau
  // jam 12 karakter, jadi jalur ini belum terjangkau lewat layar mana pun. Ia
  // dijaga karena `padLine` diekspor dari paket bersama — pemanggil
  // berikutnya, termasuk aplikasi mobile, tak wajib tahu batas diam-diam ini.
  if (right.length >= width) {
    return [...(left ? wrapText(left, width) : []), right];
  }
  const maxLeft = width - right.length - 1;
  if (left.length <= maxLeft) {
    return [left + " ".repeat(width - left.length - right.length) + right];
  }
  const wrapped = wrapText(left, width);
  const last = wrapped[wrapped.length - 1];
  if (last.length <= maxLeft) {
    wrapped[wrapped.length - 1] =
      last + " ".repeat(width - last.length - right.length) + right;
  } else {
    wrapped.push(" ".repeat(width - right.length) + right);
  }
  return wrapped;
}

/** Kapasitas BYTE QR model 2 pada koreksi L, versi 1…25. */
const KAPASITAS_QR_L = [
  17, 32, 53, 78, 106, 134, 154, 192, 230, 271, 321, 367, 425, 458, 520, 586, 644, 718, 792, 858, 929, 1003, 1091, 1171, 1273,
];

/**
 * Ukuran modul QR (titik per kotak) terbesar yang masih muat di kertas.
 * Lebar cetak = kolom × 12 titik (font A): 32 kolom → 384 titik (58 mm),
 * 48 kolom → 576 titik (80 mm). Empat modul disisakan sebagai tepi sunyi.
 */
export function ukuranModulQr(panjangIsi: number, kolom: number): number {
  const versi = KAPASITAS_QR_L.findIndex((k) => k >= panjangIsi) + 1 || KAPASITAS_QR_L.length;
  const sisi = 17 + 4 * versi + 4;
  return Math.max(2, Math.min(8, Math.floor((kolom * 12) / sisi)));
}

/**
 * TEKS YANG DIGAMBAR — untuk aksara yang tak dimiliki printer thermal.
 *
 * Printer thermal murah hanya andal mencetak ASCII (lihat `sanitizeAscii`).
 * Huruf Arab butuh penyambungan antarhuruf dan arah kanan-ke-kiri; halaman
 * kode Arab (CP864/CP1256) berbeda nomor di tiap merek dan menuntut penyusunan
 * bentuk huruf di sisi kita. Yang berjalan di SEMUA printer ESC/POS adalah
 * gambar: barisnya dilukis dulu oleh perangkat (canvas di web, `dart:ui` di
 * ponsel — keduanya menyambung huruf dan membalik arah dengan benar), lalu
 * dikirim sebagai raster `GS v 0`.
 *
 * `data`: 1 bit per titik (1 = hitam), baris demi baris, bit tertinggi = titik
 * paling kiri, tiap baris dipad ke kelipatan 8 titik.
 */
export interface GambarCetak {
  lebar: number;
  tinggi: number;
  data: Uint8Array;
}

/** `null` = tak sanggup melukis; builder jatuh ke jalur ASCII. */
export type PelukisTeks = (p: PermintaanLukis) => GambarCetak | null;

const AKSARA_ARAB = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** Adakah huruf Arab di teks ini? Hanya baris seperti itu yang digambar. */
export function beraksaraArab(s: string): boolean {
  return AKSARA_ARAB.test(s);
}

/**
 * Lebar cetak dalam titik: kolom × 12 (font A), dibulatkan turun ke kelipatan
 * 8 karena raster dikirim per byte. 32 kolom → 384 (58 mm), 48 → 576 (80 mm).
 */
export function lebarTitikKertas(kolom: number): number {
  return Math.max(8, Math.floor((kolom * 12) / 8) * 8);
}

/**
 * Gambar yang sama tanpa kolom BYTE kosong di sisi kanan (minimal 1 byte).
 * Letak titik-titiknya tak bergeser — yang hilang hanya putih di kanan.
 */
export function pangkasKanan(g: GambarCetak): GambarCetak {
  const lebarByte = Math.ceil(g.lebar / 8);
  let terpakai = 1;
  for (let y = 0; y < g.tinggi && terpakai < lebarByte; y++) {
    for (let x = lebarByte - 1; x >= terpakai; x--) {
      if (g.data[y * lebarByte + x] !== 0) {
        terpakai = x + 1;
        break;
      }
    }
  }
  if (terpakai === lebarByte) return g;
  const data = new Uint8Array(terpakai * g.tinggi);
  for (let y = 0; y < g.tinggi; y++) {
    data.set(g.data.subarray(y * lebarByte, y * lebarByte + terpakai), y * terpakai);
  }
  return { lebar: terpakai * 8, tinggi: g.tinggi, data };
}

/** Rapikan teks untuk pelukis: spasi tak terputus & tab jadi spasi, kendali dibuang. */
function teksLukis(s: string): string {
  return s.replace(/[\u00A0\u202F\t]/g, " ").replace(/[\u0000-\u001F\u007F]/g, "");
}

export class EscPosBuilder {
  private bytes: number[] = [];
  // Gaya yang sedang berlaku — dicatat supaya baris yang digambar mengikuti
  // perataan/tebal/ukuran yang sama dengan baris teks di sekitarnya.
  private rata: PermintaanLukis["rata"] = "left";
  private tebal = false;
  private ukuran: PermintaanLukis["ukuran"] = "normal";

  /**
   * `pelukis` diisi hanya bila perangkatnya sanggup melukis teks DAN
   * perusahaannya memerlukannya (Arab Saudi). Tanpa pelukis, keluaran builder
   * ini persis seperti sebelum raster ada.
   */
  constructor(
    readonly width: number,
    private readonly pelukis: PelukisTeks | null = null,
  ) {}

  /** Bisakah kertas ini memuat huruf Arab? Penentu label dwibahasa. */
  get bisaArab(): boolean {
    return this.pelukis != null;
  }

  raw(b: readonly number[]): this {
    this.bytes.push(...b);
    return this;
  }

  init(): this {
    this.rata = "left";
    this.tebal = false;
    this.ukuran = "normal";
    return this.raw(ESCPOS.INIT).raw(ESCPOS.CODEPAGE_CP437);
  }

  align(a: "left" | "center" | "right"): this {
    this.rata = a;
    return this.raw(
      a === "center" ? ESCPOS.ALIGN_CENTER : a === "right" ? ESCPOS.ALIGN_RIGHT : ESCPOS.ALIGN_LEFT,
    );
  }

  bold(on: boolean): this {
    this.tebal = on;
    return this.raw(on ? ESCPOS.BOLD_ON : ESCPOS.BOLD_OFF);
  }

  size(s: "normal" | "tall" | "double"): this {
    this.ukuran = s;
    return this.raw(
      s === "double" ? ESCPOS.SIZE_DOUBLE : s === "tall" ? ESCPOS.SIZE_TALL : ESCPOS.SIZE_NORMAL,
    );
  }

  /** Tulis teks (disanitasi ASCII, dibungkus per lebar) + line feed per baris. */
  text(s: string): this {
    if (this.pelukis && beraksaraArab(s)) {
      // Per paragraf: hanya yang berhuruf Arab yang digambar.
      for (const paragraf of s.split("\n")) {
        if (beraksaraArab(paragraf) && this.lukis(paragraf, "")) continue;
        this.teksAscii(paragraf);
      }
      return this;
    }
    return this.teksAscii(s);
  }

  private teksAscii(s: string): this {
    for (const line of wrapText(sanitizeAscii(s), this.width)) {
      this.pushAscii(line);
      this.raw(ESCPOS.LF);
    }
    return this;
  }

  /**
   * Teks MENJOROK di bawah baris induknya: `awalan` di baris pertama, spasi
   * selebar awalan di baris lanjutan (hanging indent).
   *
   * `text()` tak bisa dipakai untuk ini: `wrapText` memecah per kata dan
   * membuang spasi di depan, jadi `"   + Extra mie"` tercetak rata kiri,
   * sejajar dengan nama menunya. Baris berhuruf Arab yang bisa dilukis tetap
   * lewat `text()` (pelukis yang membungkusnya); kertas yang terlalu sempit
   * untuk menjorok juga. Ponsel mencerminkannya di `_teksMenjorok`
   * (`receipt_builder.dart`).
   */
  menjorok(awalan: string, isi: string): this {
    const lebar = this.width - awalan.length;
    if ((this.pelukis && beraksaraArab(isi)) || lebar < 8) return this.text(`${awalan}${isi}`);
    const lanjut = " ".repeat(awalan.length);
    wrapText(sanitizeAscii(isi), lebar).forEach((baris, i) => {
      this.pushAscii(`${i === 0 ? awalan : lanjut}${baris}`);
      this.raw(ESCPOS.LF);
    });
    return this;
  }

  /** Baris dua kolom (kiri…kanan) dipad tepat selebar kertas. */
  line(left: string, right: string): this {
    if (this.pelukis && (beraksaraArab(left) || beraksaraArab(right)) && this.lukis(left, right)) {
      return this;
    }
    for (const line of padLine(sanitizeAscii(left), sanitizeAscii(right), this.width)) {
      this.pushAscii(line);
      this.raw(ESCPOS.LF);
    }
    return this;
  }

  divider(ch = "-"): this {
    this.pushAscii(ch.repeat(this.width));
    return this.raw(ESCPOS.LF);
  }

  feed(n: number): this {
    if (n > 0) this.raw([0x1b, 0x64, Math.min(n, 255)]);
    return this;
  }

  /**
   * Kode QR lewat perintah bawaan printer (`GS ( k`, model 2, koreksi L).
   *
   * Dipakai untuk QR faktur ZATCA: isinya base64 ~500–700 aksara, jadi
   * ukuran modulnya DIHITUNG dari panjang isi dan lebar kertas — QR yang
   * lebih lebar dari kertas tercetak terpotong dan tak terbaca, tanpa galat
   * apa pun dari printernya. `isi` harus ASCII.
   */
  qr(isi: string): this {
    const data: number[] = [];
    for (let i = 0; i < isi.length; i++) {
      const kode = isi.charCodeAt(i);
      if (kode < 0x20 || kode > 0x7e) throw new Error("Isi QR harus ASCII");
      data.push(kode);
    }
    if (!data.length || data.length > KAPASITAS_QR_L[KAPASITAS_QR_L.length - 1]) throw new Error("Isi QR kosong atau terlalu panjang");
    const modul = ukuranModulQr(data.length, this.width);
    const simpan = data.length + 3;
    return this.raw([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]) // model 2
      .raw([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, modul]) // ukuran modul (titik)
      .raw([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x30]) // koreksi galat L
      .raw([0x1d, 0x28, 0x6b, simpan & 0xff, simpan >> 8, 0x31, 0x50, 0x30, ...data]) // simpan isi
      .raw([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]) // cetak
      .raw(ESCPOS.LF);
  }

  /**
   * Gambar raster (`GS v 0`, mode normal). Dikirim per pita ≤ 255 baris:
   * penyangga printer murah kecil, dan pita pendek membuat tinggi gambar
   * selalu muat di satu byte.
   */
  raster(g: GambarCetak): this {
    const lebarByte = Math.ceil(g.lebar / 8);
    if (!(g.lebar > 0) || !(g.tinggi > 0) || lebarByte > 0xffff || g.data.length !== lebarByte * g.tinggi) {
      throw new Error("Gambar cetak tidak sah");
    }
    for (let y = 0; y < g.tinggi; y += 255) {
      const tinggi = Math.min(255, g.tinggi - y);
      this.raw([0x1d, 0x76, 0x30, 0x00, lebarByte & 0xff, lebarByte >> 8, tinggi, 0x00]);
      const pita = g.data.subarray(y * lebarByte, (y + tinggi) * lebarByte);
      for (let i = 0; i < pita.length; i++) this.bytes.push(pita[i]);
    }
    return this;
  }

  /** Lukis satu baris lewat pelukis. `false` = gagal; pemanggil jatuh ke ASCII. */
  private lukis(kiri: string, kanan: string): boolean {
    const lebarTitik = lebarTitikKertas(this.width);
    let g: GambarCetak | null = null;
    try {
      g = this.pelukis!({
        kiri: teksLukis(kiri),
        kanan: teksLukis(kanan),
        rata: this.rata,
        tebal: this.tebal,
        ukuran: this.ukuran,
        lebarTitik,
      });
    } catch {
      g = null;
    }
    // Gambar yang lebarnya bukan lebar kertas tercetak bergeser atau terpotong
    // tanpa galat apa pun dari printer — lebih baik baris ASCII yang utuh.
    if (!g || g.lebar !== lebarTitik || !(g.tinggi > 0) || g.data.length !== (lebarTitik / 8) * g.tinggi) {
      return false;
    }
    // Buang kolom kosong di kanan: tiap baris gambar dikirim utuh, jadi
    // lebar adalah biaya. Satu struk dwibahasa ±40 KB pada lebar penuh —
    // lewat Bluetooth (±5 KB/detik) itu 8 detik. Gambar yang dipangkas
    // HARUS dicetak rata kiri: sebagian printer meratakan gambar yang lebih
    // sempit dari kertas menurut `ESC a`, sebagian tidak — rata kiri sama di
    // keduanya, dan letak teksnya sudah ada di dalam gambar.
    const pangkas = pangkasKanan(g);
    if (this.rata !== "left") this.raw(ESCPOS.ALIGN_LEFT);
    this.raster(pangkas);
    if (this.rata !== "left") this.raw(this.rata === "center" ? ESCPOS.ALIGN_CENTER : ESCPOS.ALIGN_RIGHT);
    return true;
  }

  cut(): this {
    return this.raw(ESCPOS.CUT_PARTIAL);
  }

  drawerKick(): this {
    return this.raw(ESCPOS.DRAWER_KICK);
  }

  build(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }

  private pushAscii(s: string) {
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      this.bytes.push(code >= 0x20 && code <= 0x7e ? code : 0x20);
    }
  }
}

/**
 * KERTAS YANG DILUKIS DI TEMPAT LAIN.
 *
 * Bon tagihan di ponsel disusun SERVER (janji "berharga tapi bukan bukti
 * bayar" hanya dijaga di satu tempat), tetapi server tak punya mesin gambar
 * untuk huruf Arab. Maka server menyusun kertasnya dengan pelukis pengganti
 * yang memulangkan gambar kosong, lalu memotong byte-nya tepat di tiap gambar
 * itu. Ponsel melukis barisnya sendiri dan menyambungnya kembali
 * (`rakitKertasServer` di `lukis_teks.dart`) — hasilnya byte yang SAMA dengan
 * bila server memanggil pelukis ponsel secara langsung.
 *
 * `potongan.length === lukis.length + 1`: potongan[i], gambar lukis[i],
 * potongan[i+1], … `null` bila tak satu pun baris perlu dilukis, atau bila
 * pemotongannya tak bisa dibuktikan utuh (pemanggil mengirim kertas biasa).
 */
export interface KertasBerlukis {
  potongan: Uint8Array[];
  lukis: PermintaanLukis[];
}

export function rekamLukisan(bangun: (pelukis: PelukisTeks) => Uint8Array): KertasBerlukis | null {
  const lukis: PermintaanLukis[] = [];
  const bytes = bangun((p) => {
    lukis.push(p);
    // Selebar kertas, satu baris, tanpa tinta → `pangkasKanan` menyusutkannya
    // jadi satu byte, dan builder memancarkan raster yang selalu sama:
    // `1D 76 30 00 01 00 01 00 00`.
    return { lebar: p.lebarTitik, tinggi: 1, data: new Uint8Array(p.lebarTitik / 8) };
  });
  if (lukis.length === 0) return null;
  const penanda = [0x1d, 0x76, 0x30, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const potongan: Uint8Array[] = [];
  let awal = 0;
  for (let i = 0; i + penanda.length <= bytes.length; i++) {
    if (penanda.every((x, j) => bytes[i + j] === x)) {
      potongan.push(bytes.slice(awal, i));
      awal = i + penanda.length;
      i = awal - 1;
    }
  }
  potongan.push(bytes.slice(awal));
  // 0x1D hanya lahir dari perintah builder, dan `GS v 0` hanya dari raster —
  // tapi bukti lebih murah daripada keyakinan: jumlah potongan harus pas.
  return potongan.length === lukis.length + 1 ? { potongan, lukis } : null;
}
