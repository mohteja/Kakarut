/**
 * Kunci penanda ZATCA: ECDSA di kurva secp256k1 (ketentuan Security Features
 * Implementation Standard). Semua lewat `node:crypto` (OpenSSL) — tidak ada
 * kriptografi buatan sendiri di jalur ini.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { GalatZatca } from "./galat";

const KURVA = "secp256k1";

export function buatKunciPrivatPem(): string {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: KURVA });
  return privateKey.export({ type: "pkcs8", format: "pem" }) as string;
}

export function kunciPrivat(pem: string): KeyObject {
  const kunci = createPrivateKey(pem);
  if (kunci.asymmetricKeyType !== "ec" || kunci.asymmetricKeyDetails?.namedCurve !== KURVA) {
    throw new GalatZatca("Kunci penanda harus EC secp256k1");
  }
  return kunci;
}

/** SubjectPublicKeyInfo (DER, 88 byte untuk secp256k1) — juga isi QR tag 8. */
export function spkiDari(kunci: KeyObject): Buffer {
  // Node menurunkan kunci publik dari KeyObject privat; tipe @types/node belum
  // mencantumkan bentuk itu, jadi lewat PEM (tetap di memori).
  const publik = kunci.type === "private" ? createPublicKey(kunci.export({ type: "pkcs8", format: "pem" })) : kunci;
  return publik.export({ type: "spki", format: "der" }) as Buffer;
}

/** ECDSA-SHA256, keluaran DER. */
export function tandaTangani(data: Uint8Array, kunci: KeyObject): Buffer {
  return sign("sha256", data, kunci);
}

export function tandaSah(data: Uint8Array, tanda: Uint8Array, spki: Uint8Array): boolean {
  try {
    return verify("sha256", data, createPublicKey({ key: Buffer.from(spki), format: "der", type: "spki" }), tanda);
  } catch {
    return false;
  }
}
