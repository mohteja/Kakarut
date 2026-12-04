import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";

const sandbox = "https://api.sandbox.midtrans.com";
export const DURASI_QR = 15 * 60_000;

type NamaKunci = "MIDTRANS_ENCRYPTION_KEY" | "QRIS_STATIC_ENCRYPTION_KEY";
export function masterKey(nama: NamaKunci = "MIDTRANS_ENCRYPTION_KEY") {
  const key = Buffer.from((nama==="MIDTRANS_ENCRYPTION_KEY" ? process.env.MIDTRANS_ENCRYPTION_KEY : process.env.QRIS_STATIC_ENCRYPTION_KEY) ?? "", "base64");
  if (key.length !== 32)
    throw new HTTPException(503, {
      message: "Pengelola server perlu menyiapkan " + nama + ".",
    });
  return key;
}

export function segel(company: string, key: string, nama?: NamaKunci) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(nama), iv);
  cipher.setAAD(Buffer.from(company));
  const data = Buffer.concat([cipher.update(key, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data]
    .map((v) => v.toString("base64"))
    .join(".");
}

export function bukaSegel(company: string, box: string, nama?: NamaKunci) {
  const [iv, tag, data] = box.split(".").map((v) => Buffer.from(v, "base64"));
  const cipher = createDecipheriv("aes-256-gcm", masterKey(nama), iv);
  cipher.setAAD(Buffer.from(company));
  cipher.setAuthTag(tag);
  return Buffer.concat([cipher.update(data), cipher.final()]).toString("utf8");
}

export const notifikasiBody = z.object({
  order_id: z.uuid(),
  gross_amount: z.string().max(30),
  status_code: z.string().regex(/^\d{3}$/),
  signature_key: z.string().regex(/^[\da-f]{128}$/i),
});
export function tandaSah(n: z.infer<typeof notifikasiBody>, key: string) {
  const hash = createHash("sha512")
    .update(n.order_id + n.status_code + n.gross_amount + key)
    .digest();
  return timingSafeEqual(hash, Buffer.from(n.signature_key, "hex"));
}

const balasan = z.object({
  status_code: z.string(),
  order_id: z.string().optional(),
  merchant_id: z.string().optional(),
  payment_type: z.string().optional(),
  currency: z.string().optional(),
  gross_amount: z.string().optional(),
  transaction_status: z.string().optional(),
  transaction_id: z.uuid().optional(),
  fraud_status: z.string().optional(),
  settlement_time: z.string().optional(),
  actions: z
    .array(z.object({ name: z.string(), url: z.string() }))
    .max(12)
    .optional(),
});
export type BalasanMidtrans = z.infer<typeof balasan>;

async function gateway(key: string, path: string, body?: unknown) {
  const res = await fetch(sandbox + "/v2/" + path, {
    method: body ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: "Basic " + Buffer.from(key + ":").toString("base64"),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return balasan.parse(await res.json());
}

export const statusGateway = (key: string, id: string) =>
  gateway(key, id + "/status");
export function buatTagihan(
  key: string,
  id: string,
  nominal: number,
  sampai: Date,
) {
  const dibuat = new Date(sampai.getTime() - DURASI_QR)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
  return gateway(key, "charge", {
    payment_type: "qris",
    qris: { acquirer: "gopay" },
    transaction_details: { order_id: id, gross_amount: nominal },
    custom_expiry: {
      order_time: dibuat + " +0000",
      expiry_duration: 15,
      unit: "minute",
    },
  });
}

export function cocok(
  r: BalasanMidtrans,
  id: string,
  merchant: string,
  nominal: number,
) {
  return (
    r.order_id === id &&
    r.merchant_id === merchant &&
    r.payment_type === "qris" &&
    r.currency === "IDR" &&
    /^\d+(?:\.0{1,2})?$/.test(r.gross_amount ?? "") &&
    Number(r.gross_amount) === nominal &&
    !!r.transaction_id
  );
}

export function gambarQr(r: BalasanMidtrans) {
  const action = r.actions?.find((a) => a.name === "generate-qr-code");
  if (action) {
    const url = new URL(action.url);
    if (url.origin === sandbox && !url.username && !url.password)
      return url.href;
  }
  return sandbox + "/v2/qris/" + r.transaction_id + "/qr-code";
}
