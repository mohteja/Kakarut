/**
 * Permintaan sertifikat (CSR) unit penerbit faktur — bentuk yang diminta
 * ZATCA saat pendaftaran (onboarding):
 *
 *   subjek            : C=SA, OU=<cabang>, O=<nama wajib pajak>, CN=<nama unit>
 *   templat sertifikat: ekstensi 1.3.6.1.4.1.311.20.2
 *                       (ZATCA-Code-Signing / PREZATCA-… / TSTZATCA-…)
 *   subjectAltName    : dirName { SN = 1-<solusi>|2-<model>|3-<serial>,
 *                                 UID = nomor VAT, title = jenis faktur (TSCZ),
 *                                 registeredAddress = lokasi cabang,
 *                                 businessCategory = bidang usaha }
 *
 * Node tak punya pembuat CSR dan memanggil biner `openssl` berarti menulis
 * kunci privat ke berkas sementara. Di sini kunci tak pernah menyentuh disk.
 */
import { der, derKePem } from "./der";
import { kunciPrivat, spkiDari, tandaTangani } from "./kunci";
import { GalatZatca } from "./galat";

export type LingkunganZatca = "sandbox" | "simulation" | "production";

export const TEMPLAT_SERTIFIKAT: Record<LingkunganZatca, string> = {
  sandbox: "TSTZATCA-Code-Signing",
  simulation: "PREZATCA-Code-Signing",
  production: "ZATCA-Code-Signing",
};

const OID = {
  C: "2.5.4.6",
  OU: "2.5.4.11",
  O: "2.5.4.10",
  CN: "2.5.4.3",
  SN: "2.5.4.4",
  UID: "0.9.2342.19200300.100.1.1",
  title: "2.5.4.12",
  registeredAddress: "2.5.4.26",
  businessCategory: "2.5.4.15",
  extensionRequest: "1.2.840.113549.1.9.14",
  templatSertifikat: "1.3.6.1.4.1.311.20.2",
  subjectAltName: "2.5.29.17",
  ecdsaSha256: "1.2.840.10045.4.3.2",
} as const;

/** Nomor VAT Saudi: 15 angka, diawali dan diakhiri 3. */
export const POLA_VAT = /^3\d{13}3$/;

export interface IsiCsr {
  lingkungan: LingkunganZatca;
  /** nama bebas unit ini (CN) */
  namaUnit: string;
  /** nama cabang; untuk grup VAT: TIN 10 angka anggota grup */
  cabang: string;
  namaWajibPajak: string;
  nomorVat: string;
  /** `1-<solusi>|2-<model>|3-<serial>` */
  serial: string;
  /** TSCZ: "0100" = hanya faktur sederhana (B2C), "1100" = keduanya */
  jenisFaktur: "0100" | "1000" | "1100";
  lokasi: string;
  bidangUsaha: string;
}

export const serialUnit = (solusi: string, model: string, serial: string) => `1-${solusi}|2-${model}|3-${serial}`;

export function salahCsr(isi: IsiCsr): string[] {
  const salah: string[] = [];
  if (!POLA_VAT.test(isi.nomorVat)) salah.push("Nomor VAT harus 15 angka, diawali dan diakhiri 3");
  if (!/^1-[^|]+\|2-[^|]+\|3-[^|]+$/.test(isi.serial)) salah.push("Serial unit harus berbentuk 1-…|2-…|3-…");
  for (const [k, v] of Object.entries({
    "Nama unit": isi.namaUnit,
    "Nama cabang": isi.cabang,
    "Nama wajib pajak": isi.namaWajibPajak,
    Lokasi: isi.lokasi,
    "Bidang usaha": isi.bidangUsaha,
  })) {
    if (!v.trim()) salah.push(`${k} wajib diisi`);
  }
  // Angka ke-11 = 1 menandai GRUP VAT: OU wajib TIN anggota yang didaftarkan.
  if (isi.nomorVat[10] === "1" && !/^\d{10}$/.test(isi.cabang)) {
    salah.push("Nomor VAT grup: nama cabang harus TIN 10 angka anggota grup");
  }
  return salah;
}

const rdn = (oid: string, nilai: Buffer) => der.set(der.sequence(der.oid(oid), nilai));

export function buatCsr(isi: IsiCsr, kunciPrivatPem: string): { pem: string; der: Buffer; untukApi: string } {
  const salah = salahCsr(isi);
  if (salah.length) throw new GalatZatca(`CSR tidak sah: ${salah.join("; ")}`);
  const kunci = kunciPrivat(kunciPrivatPem);
  const subjek = der.sequence(
    rdn(OID.C, der.printable("SA")),
    rdn(OID.OU, der.utf8(isi.cabang)),
    rdn(OID.O, der.utf8(isi.namaWajibPajak)),
    rdn(OID.CN, der.utf8(isi.namaUnit)),
  );
  const dirName = der.sequence(
    rdn(OID.SN, der.utf8(isi.serial)),
    rdn(OID.UID, der.utf8(isi.nomorVat)),
    rdn(OID.title, der.utf8(isi.jenisFaktur)),
    rdn(OID.registeredAddress, der.utf8(isi.lokasi)),
    rdn(OID.businessCategory, der.utf8(isi.bidangUsaha)),
  );
  const ekstensi = der.sequence(
    der.sequence(der.oid(OID.templatSertifikat), der.octetString(der.utf8(TEMPLAT_SERTIFIKAT[isi.lingkungan]))),
    // GeneralNames { [4] EXPLICIT Name }
    der.sequence(der.oid(OID.subjectAltName), der.octetString(der.sequence(der.explicit(4, dirName)))),
  );
  const atribut = der.implicitTersusun(0, der.sequence(der.oid(OID.extensionRequest), der.set(ekstensi)));
  const info = der.sequence(der.integer(0), subjek, spkiDari(kunci), atribut);
  const tanda = tandaTangani(info, kunci);
  const utuh = der.sequence(info, der.sequence(der.oid(OID.ecdsaSha256)), der.bitString(tanda));
  const pem = derKePem(utuh, "CERTIFICATE REQUEST");
  // ZATCA menerima CSR sebagai base64 dari teks PEM-nya.
  return { pem, der: utuh, untukApi: Buffer.from(pem, "utf8").toString("base64") };
}
