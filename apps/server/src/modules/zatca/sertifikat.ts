/**
 * Pembaca sertifikat penanda (CSID) yang diterbitkan ZATCA.
 *
 * Yang dipakai faktur dari sertifikat ini:
 *   - badan base64-nya             → ds:X509Certificate + digest sertifikat
 *   - nama penerbit & nomor seri   → xades:IssuerSerial
 *   - kunci publik (SPKI DER)      → QR tag 8
 *   - byte tanda tangan sertifikat → QR tag 9
 */
import { X509Certificate } from "node:crypto";
import { bacaDer, pemKeDer, TAG } from "./der";
import { GalatZatca } from "./galat";

export interface SertifikatZatca {
  /** base64 DER satu baris — persis yang ditaruh di ds:X509Certificate */
  badan: string;
  der: Buffer;
  /** "CN=…, DC=…, …" — urutan RFC 2253 (dibalik dari urutan DER) */
  penerbit: string;
  /** nomor seri desimal */
  seri: string;
  spki: Buffer;
  tandaTangan: Buffer;
  berlakuSejak: Date;
  berlakuSampai: Date;
}

/**
 * Menerima PEM, base64 DER, atau `binarySecurityToken` ZATCA (base64 DARI
 * base64 DER — dua lapis).
 */
export function bacaSertifikat(masukan: string): SertifikatZatca {
  let derByte = pemKeDer(masukan.trim());
  if (derByte[0] !== TAG.SEQUENCE) derByte = pemKeDer(derByte.toString("ascii"));
  const akar = bacaDer(derByte);
  const [tbs, , nilaiTanda] = akar.anak;
  if (akar.tag !== TAG.SEQUENCE || !tbs || !nilaiTanda || nilaiTanda.tag !== TAG.BIT_STRING) {
    throw new GalatZatca("Bukan sertifikat X.509");
  }
  const x509 = new X509Certificate(derByte);
  if (x509.publicKey.asymmetricKeyType !== "ec" || x509.publicKey.asymmetricKeyDetails?.namedCurve !== "secp256k1") {
    throw new GalatZatca("Sertifikat penanda harus berkunci EC secp256k1");
  }
  return {
    badan: derByte.toString("base64"),
    der: derByte,
    penerbit: x509.issuer.split("\n").reverse().join(", "),
    seri: BigInt(`0x${x509.serialNumber}`).toString(10),
    spki: x509.publicKey.export({ type: "spki", format: "der" }) as Buffer,
    // byte pertama BIT STRING = jumlah bit sisa (selalu 0 di sini)
    tandaTangan: Buffer.from(nilaiTanda.isi.subarray(1)),
    berlakuSejak: new Date(x509.validFrom),
    berlakuSampai: new Date(x509.validTo),
  };
}
