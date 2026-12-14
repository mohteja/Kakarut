/**
 * TATA LETAK & BIT untuk pelukis teks — bagian yang MURNI (tanpa canvas,
 * tanpa DOM), dipisah dari `lukis-teks.ts` supaya bisa diuji di Node dan
 * diimpor tanpa pustaka DOM.
 *
 * Padanan ponselnya: `lib/features/printer/lukis_teks.dart`.
 */

export interface BarisLukis {
  kiri: string;
  kanan: string;
}

/** Bungkus per kata menurut lebar TERUKUR; kata yang kepanjangan dipotong paksa. */
export function bungkusTerukur(teks: string, lebar: number, ukur: (s: string) => number): string[] {
  const baris: string[] = [];
  let kini = "";
  for (const kata of teks.split(/\s+/).filter(Boolean)) {
    const calon = kini ? `${kini} ${kata}` : kata;
    if (ukur(calon) <= lebar) {
      kini = calon;
      continue;
    }
    if (kini) baris.push(kini);
    kini = "";
    let sisa = kata;
    // Kata lebih lebar dari kertas: potong per huruf. Minimal satu huruf per
    // baris supaya gelung ini selalu maju, selebar apa pun hurufnya.
    while (ukur(sisa) > lebar && sisa.length > 1) {
      let n = sisa.length - 1;
      while (n > 1 && ukur(sisa.slice(0, n)) > lebar) n--;
      baris.push(sisa.slice(0, n));
      sisa = sisa.slice(n);
    }
    kini = sisa;
  }
  if (kini || baris.length === 0) baris.push(kini);
  return baris;
}

/**
 * Tata letak "kiri … kanan" — aturan yang sama dengan `padLine` di struk
 * teks: kanan menempel di baris terakhir bila muat, kalau tidak turun ke
 * barisnya sendiri. Bedanya, lebarnya diukur (piksel), bukan dihitung huruf.
 */
export function susunBaris(
  kiri: string,
  kanan: string,
  lebar: number,
  ukur: (s: string) => number,
): BarisLukis[] {
  const k = kiri.replace(/^\s+$/, "");
  if (!kanan) return bungkusTerukur(k, lebar, ukur).map((b) => ({ kiri: b, kanan: "" }));
  const lebarKanan = ukur(kanan);
  const maksKiri = lebar - lebarKanan - ukur("  ");
  // Spasi di depan ("  1 x SAR 1.50") adalah indentasi — dipertahankan pada
  // baris tunggal; saat dibungkus ia hilang, seperti pada struk teks.
  if (ukur(k) <= maksKiri) return [{ kiri: k, kanan }];
  if (!k.trim()) return [{ kiri: "", kanan }];
  const baris = bungkusTerukur(k, lebar, ukur).map((b) => ({ kiri: b, kanan: "" }));
  const akhir = baris[baris.length - 1];
  if (ukur(akhir.kiri) <= maksKiri) akhir.kanan = kanan;
  else baris.push({ kiri: "", kanan });
  return baris;
}

/** RGBA → 1 bit per titik (1 = hitam), tiap baris dipad ke kelipatan 8. */
export function keBit(rgba: ArrayLike<number>, lebar: number, tinggi: number): Uint8Array {
  const lebarByte = Math.ceil(lebar / 8);
  const bit = new Uint8Array(lebarByte * tinggi);
  for (let y = 0; y < tinggi; y++) {
    for (let x = 0; x < lebar; x++) {
      const i = (y * lebar + x) * 4;
      // Luminans di atas latar putih. Ambang 160 (bukan 128) menebalkan garis
      // tipis hasil anti-alias — kepala thermal menghapus garis satu titik.
      const terang = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
      const alfa = rgba[i + 3] / 255;
      if (terang * alfa + 255 * (1 - alfa) < 160) bit[y * lebarByte + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return bit;
}

const HURUF_ARAB = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const HURUF_KUAT = /[A-Za-zÀ-ɏ؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

/** Arah dasar sebuah baris: mengikuti huruf "kuat" pertamanya. */
export function arahTeks(s: string): "rtl" | "ltr" {
  const kuat = HURUF_KUAT.exec(s);
  return kuat && HURUF_ARAB.test(kuat[0]) ? "rtl" : "ltr";
}
