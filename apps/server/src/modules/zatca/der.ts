/**
 * DER (ASN.1) seperlunya untuk ZATCA: menyusun CSR dan membaca sertifikat.
 *
 * Node tidak punya API pembuat CSR, dan pustaka X.509-nya tidak membuka
 * BYTE TANDA TANGAN sertifikat (QR tag 9 membutuhkannya). Daripada menarik
 * pustaka ASN.1 pihak ketiga ke jalur fiskal, yang dibutuhkan ditulis di sini:
 * tujuh penyusun dan satu pembaca, tanpa fitur yang tak dipakai.
 */
import { GalatZatca } from "./galat";

export const TAG = {
  INTEGER: 0x02,
  BIT_STRING: 0x03,
  OCTET_STRING: 0x04,
  OID: 0x06,
  UTF8: 0x0c,
  PRINTABLE: 0x13,
  IA5: 0x16,
  UTC_TIME: 0x17,
  SEQUENCE: 0x30,
  SET: 0x31,
} as const;

function panjang(n: number): Buffer {
  if (n < 0x80) return Buffer.from([n]);
  const b: number[] = [];
  for (let v = n; v > 0; v >>>= 8) b.unshift(v & 0xff);
  return Buffer.from([0x80 | b.length, ...b]);
}

export function tlv(tag: number, isi: Uint8Array): Buffer {
  return Buffer.concat([Buffer.from([tag]), panjang(isi.length), isi]);
}

function oidKeByte(oid: string): Buffer {
  const bagian = oid.split(".").map((s) => {
    if (!/^\d+$/.test(s)) throw new GalatZatca(`OID tidak sah: ${oid}`);
    return BigInt(s);
  });
  if (bagian.length < 2) throw new GalatZatca(`OID tidak sah: ${oid}`);
  const out: number[] = [];
  const dorong = (nilai: bigint) => {
    const b = [Number(nilai & 0x7fn)];
    for (let v = nilai >> 7n; v > 0n; v >>= 7n) b.unshift(Number(v & 0x7fn) | 0x80);
    out.push(...b);
  };
  dorong(bagian[0] * 40n + bagian[1]);
  for (const b of bagian.slice(2)) dorong(b);
  return Buffer.from(out);
}

export const der = {
  sequence: (...anak: Uint8Array[]) => tlv(TAG.SEQUENCE, Buffer.concat(anak)),
  set: (...anak: Uint8Array[]) => tlv(TAG.SET, Buffer.concat(anak)),
  oid: (oid: string) => tlv(TAG.OID, oidKeByte(oid)),
  utf8: (teks: string) => tlv(TAG.UTF8, Buffer.from(teks, "utf8")),
  printable: (teks: string) => {
    if (!/^[A-Za-z0-9 '()+,\-./:=?]*$/.test(teks)) throw new GalatZatca("Bukan PrintableString");
    return tlv(TAG.PRINTABLE, Buffer.from(teks, "ascii"));
  },
  ia5: (teks: string) => {
    if (!/^[\x00-\x7f]*$/.test(teks)) throw new GalatZatca("Bukan IA5String");
    return tlv(TAG.IA5, Buffer.from(teks, "ascii"));
  },
  octetString: (isi: Uint8Array) => tlv(TAG.OCTET_STRING, isi),
  /** BIT STRING tanpa bit sisa (semua pemakaian di sini berbatas byte). */
  bitString: (isi: Uint8Array) => tlv(TAG.BIT_STRING, Buffer.concat([Buffer.from([0]), isi])),
  /** INTEGER tak negatif dari bilangan atau byte big-endian. */
  integer: (nilai: number | bigint | Uint8Array) => {
    let b: Buffer;
    if (typeof nilai === "number" || typeof nilai === "bigint") {
      let v = BigInt(nilai);
      if (v < 0n) throw new GalatZatca("INTEGER negatif tidak didukung");
      const byte: number[] = [];
      do {
        byte.unshift(Number(v & 0xffn));
        v >>= 8n;
      } while (v > 0n);
      b = Buffer.from(byte);
    } else {
      b = Buffer.from(nilai);
      while (b.length > 1 && b[0] === 0) b = b.subarray(1);
    }
    return tlv(TAG.INTEGER, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b);
  },
  /** `[n] EXPLICIT` */
  explicit: (n: number, isi: Uint8Array) => tlv(0xa0 | n, isi),
  /** `[n] IMPLICIT` atas isi yang tersusun (constructed) */
  implicitTersusun: (n: number, ...anak: Uint8Array[]) => tlv(0xa0 | n, Buffer.concat(anak)),
  utcTime: (d: Date) => {
    const p = (n: number) => String(n).padStart(2, "0");
    const teks =
      p(d.getUTCFullYear() % 100) + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) +
      p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds()) + "Z";
    return tlv(TAG.UTC_TIME, Buffer.from(teks, "ascii"));
  },
};

export interface SimpulDer {
  tag: number;
  /** isi tanpa kepala */
  isi: Buffer;
  /** seluruh simpul termasuk kepala */
  utuh: Buffer;
  anak: SimpulDer[];
}

/**
 * Pembaca DER yang KETAT: panjang harus pas, tidak ada sisa byte, kedalaman
 * dibatasi. Masukan datang dari luar (sertifikat balasan ZATCA), jadi yang
 * janggal ditolak, bukan ditebak.
 */
export function bacaDer(byte: Uint8Array): SimpulDer {
  const buf = Buffer.from(byte);
  const { simpul, akhir } = bacaDi(buf, 0, 0);
  if (akhir !== buf.length) throw new GalatZatca("DER: ada byte sisa");
  return simpul;
}

function bacaDi(buf: Buffer, awal: number, dalam: number): { simpul: SimpulDer; akhir: number } {
  if (dalam > 32) throw new GalatZatca("DER: terlalu dalam");
  if (awal + 2 > buf.length) throw new GalatZatca("DER: terpotong");
  const tag = buf[awal];
  if ((tag & 0x1f) === 0x1f) throw new GalatZatca("DER: tag panjang tidak didukung");
  let pos = awal + 1;
  let len = buf[pos++];
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4 || pos + n > buf.length) throw new GalatZatca("DER: panjang tidak sah");
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[pos++];
  }
  const akhir = pos + len;
  if (akhir > buf.length) throw new GalatZatca("DER: isi melewati batas");
  const isi = buf.subarray(pos, akhir);
  const anak: SimpulDer[] = [];
  if (tag & 0x20) {
    let p = pos;
    while (p < akhir) {
      const hasil = bacaDi(buf, p, dalam + 1);
      anak.push(hasil.simpul);
      p = hasil.akhir;
    }
  }
  return { simpul: { tag, isi, utuh: buf.subarray(awal, akhir), anak }, akhir };
}

export function oidDari(isi: Uint8Array): string {
  const bagian: bigint[] = [];
  let v = 0n;
  for (const b of isi) {
    v = (v << 7n) | BigInt(b & 0x7f);
    if (!(b & 0x80)) {
      bagian.push(v);
      v = 0n;
    }
  }
  if (!bagian.length) throw new GalatZatca("OID kosong");
  const pertama = bagian[0] < 80n ? bagian[0] / 40n : 2n;
  return [pertama, bagian[0] - pertama * 40n, ...bagian.slice(1)].join(".");
}

export function pemKeDer(pem: string): Buffer {
  const badan = pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+=*$/.test(badan)) throw new GalatZatca("PEM tidak sah");
  return Buffer.from(badan, "base64");
}

export function derKePem(byte: Uint8Array, label: string): string {
  const b64 = Buffer.from(byte).toString("base64");
  return `-----BEGIN ${label}-----\n${b64.match(/.{1,64}/g)!.join("\n")}\n-----END ${label}-----`;
}
