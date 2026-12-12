/**
 * Penerbit sertifikat TIRUAN — hanya untuk uji dan server ZATCA palsu.
 * Menerbitkan sertifikat X.509 atas kunci publik sebuah CSR, ditandatangani
 * kunci "CA uji" secp256k1. Bentuk nama penerbitnya meniru sandbox ZATCA
 * supaya jalur X509IssuerName ikut teruji.
 */
import { randomBytes } from "node:crypto";
import { bacaDer, der, pemKeDer } from "./der";
import { kunciPrivat, tandaTangani } from "./kunci";
import { GalatZatca } from "./galat";

const OID = { CN: "2.5.4.3", DC: "0.9.2342.19200300.100.1.25", ecdsaSha256: "1.2.840.10045.4.3.2" };
const rdn = (oid: string, nilai: Buffer) => der.set(der.sequence(der.oid(oid), nilai));

/** Ambil subjek dan kunci publik dari sebuah CSR (PEM). */
export function bacaCsr(pem: string): { subjek: Buffer; spki: Buffer } {
  const info = bacaDer(pemKeDer(pem)).anak[0];
  const [, subjek, spki] = info?.anak ?? [];
  if (!subjek || !spki) throw new GalatZatca("CSR tidak terbaca");
  return { subjek: Buffer.from(subjek.utuh), spki: Buffer.from(spki.utuh) };
}

export function terbitkanSertifikatUji(p: {
  csrPem: string;
  kunciPenerbitPem: string;
  sejak?: Date;
  sampai?: Date;
}): { der: Buffer; badan: string; token: string } {
  const { subjek, spki } = bacaCsr(p.csrPem);
  const penerbit = der.sequence(
    rdn(OID.DC, der.ia5("local")),
    rdn(OID.DC, der.ia5("gov")),
    rdn(OID.DC, der.ia5("extgazt")),
    rdn(OID.CN, der.utf8("TSZEINVOICE-SubCA-1")),
  );
  const algoritma = der.sequence(der.oid(OID.ecdsaSha256));
  const seri = randomBytes(16);
  seri[0] &= 0x7f;
  const tbs = der.sequence(
    der.explicit(0, der.integer(2)),
    der.integer(seri),
    algoritma,
    penerbit,
    der.sequence(der.utcTime(p.sejak ?? new Date(Date.now() - 60_000)), der.utcTime(p.sampai ?? new Date(Date.now() + 365 * 86_400_000))),
    subjek,
    spki,
  );
  const utuh = der.sequence(tbs, algoritma, der.bitString(tandaTangani(tbs, kunciPrivat(p.kunciPenerbitPem))));
  const badan = utuh.toString("base64");
  // ZATCA mengirim sertifikat sebagai base64 DARI base64 DER-nya.
  return { der: utuh, badan, token: Buffer.from(badan, "ascii").toString("base64") };
}
