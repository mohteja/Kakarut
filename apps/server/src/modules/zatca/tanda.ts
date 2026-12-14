/**
 * Penanda tangan dokumen ZATCA: hash, tanda tangan ECDSA, properti XAdES,
 * QR (TLV 9 tag), lalu merakit XML akhirnya.
 *
 * Bentuk-bentuk di bawah ini (apa yang di-hash, lapisan base64, tata letak
 * SignedProperties) mengikuti Security Features Implementation Standard dan
 * perilaku validator ZATCA sebagaimana tercermin di dua implementasi terbuka
 * yang dipakai di lapangan. BELUM diuji terhadap sandbox resmi dari server
 * ini — langkah "compliance check" saat pendaftaran unit adalah ujian
 * sebenarnya, dan sengaja dijadikan syarat sebelum unit boleh aktif.
 */
import { createHash } from "node:crypto";
import { NS, duaDesimal, type DokumenBelumTanda } from "./dokumen";
import { kunciPrivat, spkiDari, tandaTangani } from "./kunci";
import type { SertifikatZatca } from "./sertifikat";
import { GalatZatca } from "./galat";
import { lolosTeksXml } from "./xml";

export interface DokumenBertanda {
  /** XML utuh siap kirim/simpan */
  xml: string;
  /** hash faktur (base64 SHA-256) — menjadi PIH dokumen berikutnya */
  hash: string;
  /** isi QR (base64 TLV) untuk dicetak di struk */
  qr: string;
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest();
/** Kebiasaan ZATCA: base64 dari teks HEKSA sebuah SHA-256 (bukan dari byte-nya). */
const base64Heksa = (data: string) => Buffer.from(sha256(data).toString("hex"), "utf8").toString("base64");

export const hashBadan = (badan: string) => sha256(Buffer.from(badan, "utf8"));
export const digestSertifikat = (badanSertifikat: string) => base64Heksa(badanSertifikat);

const i = (n: number) => " ".repeat(n);
const lolos = lolosTeksXml;

/** Teks SignedProperties PERSIS seperti yang ditaruh di dokumen (spasi termasuk). */
export function teksPropertiTanda(p: { waktu: string; digestSertifikat: string; penerbit: string; seri: string }): string {
  return [
    `<xades:SignedProperties Id="xadesSignedProperties">`,
    `${i(36)}<xades:SignedSignatureProperties>`,
    `${i(40)}<xades:SigningTime>${p.waktu}</xades:SigningTime>`,
    `${i(40)}<xades:SigningCertificate>`,
    `${i(44)}<xades:Cert>`,
    `${i(48)}<xades:CertDigest>`,
    `${i(52)}<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>`,
    `${i(52)}<ds:DigestValue>${p.digestSertifikat}</ds:DigestValue>`,
    `${i(48)}</xades:CertDigest>`,
    `${i(48)}<xades:IssuerSerial>`,
    `${i(52)}<ds:X509IssuerName>${lolos(p.penerbit)}</ds:X509IssuerName>`,
    `${i(52)}<ds:X509SerialNumber>${p.seri}</ds:X509SerialNumber>`,
    `${i(48)}</xades:IssuerSerial>`,
    `${i(44)}</xades:Cert>`,
    `${i(40)}</xades:SigningCertificate>`,
    `${i(36)}</xades:SignedSignatureProperties>`,
    `${i(32)}</xades:SignedProperties>`,
  ].join("\n");
}

/**
 * Digest SignedProperties. Validator ZATCA menserialkan simpul itu berdiri
 * sendiri, sehingga deklarasi namespace muncul di tempat pertama dibutuhkan:
 * `xmlns:xades` di akar dan `xmlns:ds` di tiap elemen `ds:`.
 */
export function digestPropertiTanda(teks: string): string {
  const masukan = teks
    .replace(/\r\n?/g, "\n")
    .replace(/^<xades:SignedProperties(?![^>]*xmlns:xades=)/, `<xades:SignedProperties xmlns:xades="${NS.xades}"`)
    .replace(/<ds:([A-Za-z0-9]+)(?![^>]*xmlns:ds=)/g, `<ds:$1 xmlns:ds="${NS.ds}"`);
  return base64Heksa(masukan);
}

function blokEkstensi(p: { hash: string; digestProperti: string; tanda: string; sertifikat: string; properti: string }): string {
  return [
    `<ext:UBLExtensions>`,
    `${i(4)}<ext:UBLExtension>`,
    `${i(8)}<ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI>`,
    `${i(8)}<ext:ExtensionContent>`,
    `${i(12)}<sig:UBLDocumentSignatures xmlns:sig="${NS.sig}" xmlns:sac="${NS.sac}" xmlns:sbc="${NS.sbc}">`,
    `${i(16)}<sac:SignatureInformation>`,
    `${i(20)}<cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID>`,
    `${i(20)}<sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID>`,
    `${i(20)}<ds:Signature xmlns:ds="${NS.ds}" Id="signature">`,
    `${i(24)}<ds:SignedInfo>`,
    `${i(28)}<ds:CanonicalizationMethod Algorithm="http://www.w3.org/2006/12/xml-c14n11"/>`,
    `${i(28)}<ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/>`,
    `${i(28)}<ds:Reference Id="invoiceSignedData" URI="">`,
    `${i(32)}<ds:Transforms>`,
    `${i(36)}<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">`,
    `${i(40)}<ds:XPath>not(//ancestor-or-self::ext:UBLExtensions)</ds:XPath>`,
    `${i(36)}</ds:Transform>`,
    `${i(36)}<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">`,
    `${i(40)}<ds:XPath>not(//ancestor-or-self::cac:Signature)</ds:XPath>`,
    `${i(36)}</ds:Transform>`,
    `${i(36)}<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116">`,
    `${i(40)}<ds:XPath>not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])</ds:XPath>`,
    `${i(36)}</ds:Transform>`,
    `${i(36)}<ds:Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"/>`,
    `${i(32)}</ds:Transforms>`,
    `${i(32)}<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>`,
    `${i(32)}<ds:DigestValue>${p.hash}</ds:DigestValue>`,
    `${i(28)}</ds:Reference>`,
    `${i(28)}<ds:Reference Type="http://www.w3.org/2000/09/xmldsig#SignatureProperties" URI="#xadesSignedProperties">`,
    `${i(32)}<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>`,
    `${i(32)}<ds:DigestValue>${p.digestProperti}</ds:DigestValue>`,
    `${i(28)}</ds:Reference>`,
    `${i(24)}</ds:SignedInfo>`,
    `${i(24)}<ds:SignatureValue>${p.tanda}</ds:SignatureValue>`,
    `${i(24)}<ds:KeyInfo>`,
    `${i(28)}<ds:X509Data>`,
    `${i(32)}<ds:X509Certificate>${p.sertifikat}</ds:X509Certificate>`,
    `${i(28)}</ds:X509Data>`,
    `${i(24)}</ds:KeyInfo>`,
    `${i(24)}<ds:Object>`,
    `${i(28)}<xades:QualifyingProperties xmlns:xades="${NS.xades}" Target="signature">`,
    `${i(32)}${p.properti}`,
    `${i(28)}</xades:QualifyingProperties>`,
    `${i(24)}</ds:Object>`,
    `${i(20)}</ds:Signature>`,
    `${i(16)}</sac:SignatureInformation>`,
    `${i(12)}</sig:UBLDocumentSignatures>`,
    `${i(8)}</ext:ExtensionContent>`,
    `${i(4)}</ext:UBLExtension>`,
    `</ext:UBLExtensions>`,
  ].join("\n");
}

const blokQrDanTanda = (qr: string) =>
  [
    `<cac:AdditionalDocumentReference>`,
    `        <cbc:ID>QR</cbc:ID>`,
    `        <cac:Attachment>`,
    `            <cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${qr}</cbc:EmbeddedDocumentBinaryObject>`,
    `        </cac:Attachment>`,
    `    </cac:AdditionalDocumentReference><cac:Signature>`,
    `        <cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice</cbc:ID>`,
    `        <cbc:SignatureMethod>urn:oasis:names:specification:ubl:dsig:enveloped:xades</cbc:SignatureMethod>`,
    `    </cac:Signature>`,
  ].join("\n");

/** QR ZATCA: deret Tag(1 byte) · Panjang(1 byte) · Nilai. */
export function susunQr(nilai: (string | Uint8Array)[]): string {
  return Buffer.concat(
    nilai.map((v, n) => {
      const isi = typeof v === "string" ? Buffer.from(v, "utf8") : Buffer.from(v);
      if (isi.length > 255) throw new GalatZatca(`Nilai QR tag ${n + 1} melebihi 255 byte`);
      return Buffer.concat([Buffer.from([n + 1, isi.length]), isi]);
    }),
  ).toString("base64");
}

export function uraiQr(base64: string): Map<number, Buffer> {
  const buf = Buffer.from(base64, "base64");
  const tag = new Map<number, Buffer>();
  for (let p = 0; p < buf.length; ) {
    if (p + 2 > buf.length || p + 2 + buf[p + 1] > buf.length) throw new GalatZatca("QR terpotong");
    tag.set(buf[p], buf.subarray(p + 2, p + 2 + buf[p + 1]));
    p += 2 + buf[p + 1];
  }
  return tag;
}

export function tandaTanganiDokumen(
  dok: DokumenBelumTanda,
  kepala: { namaPenjual: string; nomorVat: string; tanggal: string; jam: string },
  kred: { kunciPrivatPem: string; sertifikat: SertifikatZatca },
  waktuTanda: Date,
): DokumenBertanda {
  const kunci = kunciPrivat(kred.kunciPrivatPem);
  if (!spkiDari(kunci).equals(kred.sertifikat.spki)) {
    throw new GalatZatca("Kunci privat unit tidak cocok dengan sertifikatnya");
  }
  const byteHash = hashBadan(dok.badan);
  const hash = byteHash.toString("base64");
  const tanda = tandaTangani(byteHash, kunci).toString("base64");
  const properti = teksPropertiTanda({
    waktu: `${waktuTanda.toISOString().slice(0, 19)}Z`,
    digestSertifikat: digestSertifikat(kred.sertifikat.badan),
    penerbit: kred.sertifikat.penerbit,
    seri: kred.sertifikat.seri,
  });
  const qr = susunQr([
    kepala.namaPenjual,
    kepala.nomorVat,
    `${kepala.tanggal}T${kepala.jam}`,
    duaDesimal(dok.total.total),
    duaDesimal(dok.total.vat),
    hash,
    tanda,
    kred.sertifikat.spki,
    kred.sertifikat.tandaTangan,
  ]);

  // Dua sisipan, keduanya TANPA menambah spasi di luar blok yang dikecualikan
  // dari hash — jadi bentuk kanonik dokumen bertanda (sesudah tiga blok itu
  // disingkirkan) tetap byte-per-byte sama dengan `dok.badan`.
  const akhirAkar = dok.badan.indexOf(">") + 1;
  const diPenjual = dok.badan.indexOf("<cac:AccountingSupplierParty>");
  if (akhirAkar <= 0 || diPenjual < 0) throw new GalatZatca("Badan dokumen tidak dikenali");
  const badan =
    dok.badan.slice(0, akhirAkar) +
    blokEkstensi({ hash, digestProperti: digestPropertiTanda(properti), tanda, sertifikat: kred.sertifikat.badan, properti }) +
    dok.badan.slice(akhirAkar, diPenjual) +
    blokQrDanTanda(qr) +
    dok.badan.slice(diPenjual);
  return { xml: `<?xml version="1.0" encoding="UTF-8"?>\n${badan}\n`, hash, qr };
}
