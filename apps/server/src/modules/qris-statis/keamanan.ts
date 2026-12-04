import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { PNG } from "pngjs";
import { HTTPException } from "hono/http-exception";
import { bukaSegel, masterKey, segel } from "../qris/midtrans";

const namaKunci = "QRIS_STATIC_ENCRYPTION_KEY";
export const sembunyikan = (konteks: string, nilai: string) =>
  segel(konteks, nilai, namaKunci);
export const buka = (konteks: string, nilai: string) =>
  bukaSegel(konteks, nilai, namaKunci);
export const sidik = (nilai: Buffer | string) =>
  createHash("sha256").update(nilai).digest("hex");
export const tanda = (...bagian: string[]) =>
  createHmac("sha256", masterKey(namaKunci))
    .update(JSON.stringify(bagian))
    .digest("hex");
export function sama(a: string, b: string) {
  return (
    /^[a-f0-9]{64}$/.test(a) &&
    /^[a-f0-9]{64}$/.test(b) &&
    timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"))
  );
}

export function merchantStatis(payload: string) {
  const gagal = () =>
    new HTTPException(400, {
      message:
        "Gunakan QRIS statis Indonesia asli dari penyedia merchant, tanpa nominal.",
    });
  if (
    !/^[\x20-\x7e]{40,2048}$/.test(payload) ||
    !/6304[0-9a-fA-F]{4}$/.test(payload)
  )
    throw gagal();
  function kolom(data: string) {
    const fields = new Map<string, string>();
    for (let i = 0; i < data.length;) {
      const h = data.slice(i, i + 4);
      if (!/^\d{4}$/.test(h)) throw gagal();
      const id = h.slice(0, 2),
        n = Number(h.slice(2));
      if (!n || i + 4 + n > data.length || fields.has(id)) throw gagal();
      fields.set(id, data.slice(i + 4, i + 4 + n));
      i += 4 + n;
    }
    return fields;
  }
  let crc = 0xffff;
  for (const ch of Buffer.from(payload.slice(0, -4))) {
    crc ^= ch << 8;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  const f = kolom(payload),
    nama = f.get("59")?.trim();
  if (
    crc !== parseInt(payload.slice(-4), 16) ||
    f.get("00") !== "01" ||
    (f.has("01") && f.get("01") !== "11") ||
    f.get("53") !== "360" ||
    f.get("58") !== "ID" ||
    f.has("54") ||
    !nama ||
    nama.length > 25 ||
    !Array.from(f).some(
      ([id, v]) =>
        Number(id) >= 26 &&
        Number(id) <= 51 &&
        kolom(v).get("00") === "ID.CO.QRIS.WWW",
    )
  )
    throw gagal();
  return nama;
}

export function bersihkanBukti(teks: string) {
  const gagal = () =>
    new HTTPException(400, {
      message:
        "Gambar bukti tidak terbaca. Pilih foto atau tangkapan layar lain.",
    });
  const b = Buffer.from(teks, "base64");
  if (
    b.length < 33 ||
    b.length > 900_000 ||
    !b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    b.toString("ascii", 12, 16) !== "IHDR" ||
    b[24] !== 8 ||
    ![2, 6].includes(b[25]) ||
    b[28] !== 0
  )
    throw gagal();
  const w = b.readUInt32BE(16),
    h = b.readUInt32BE(20);
  if (!w || !h || w > 1600 || h > 1600 || w * h > 1_600_000) throw gagal();
  try {
    const gambar = PNG.sync.read(b, { checkCRC: true });
    return PNG.sync.write(gambar, { colorType: 2 }).toString("base64");
  } catch {
    throw gagal();
  }
}
