// Jalankan hanya pada database lokal uji yang sudah dimigrasikan dan di-seed.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app";
import { provisionGuest } from "../src/seed/guest";
import { db, pool } from "../src/db/client";
import { pembayaranMeja, sales } from "../src/db/schema";
import { prosesTagihanJatuhTempo } from "../src/modules/qris/service";

const database = new URL(process.env.DATABASE_URL!);
assert(
  ["localhost", "127.0.0.1"].includes(database.hostname) &&
    database.pathname.startsWith("/midtrans_sandbox_uji_"),
);
const seed = readFileSync(
  new URL("../../../scripts/verify-api.sh", import.meta.url),
  "utf8",
);
const contoh = (k: string) =>
  seed.match(new RegExp(k + '="\\$\\{' + k + ":-([^}]+)"))![1];
const app = createApp();
const merchant = "M-UAT",
  key = "SB-Mid-server-" + randomBytes(16).toString("hex");
process.env.MIDTRANS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
const riwayat = new Map<
  string,
  { id: string; nominal: number; kondisi: string }
>();
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  assert.equal(url.origin, "https://api.sandbox.midtrans.com");
  assert.equal(
    new Headers(init?.headers).get("authorization"),
    "Basic " + Buffer.from(key + ":").toString("base64"),
  );
  let order = url.pathname.split("/")[2];
  if (url.pathname === "/v2/charge") {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.payment_type, "qris");
    order = body.transaction_details.order_id;
    assert(!riwayat.has(order));
    riwayat.set(order, {
      id: randomUUID(),
      nominal: body.transaction_details.gross_amount,
      kondisi: "pending",
    });
  }
  const t = riwayat.get(order);
  if (!t) return Response.json({ status_code: "404" });
  return Response.json({
    status_code: t.kondisi === "settlement" ? "200" : "201",
    merchant_id: merchant,
    order_id: order,
    currency: "IDR",
    gross_amount: t.nominal.toFixed(2),
    transaction_status: t.kondisi,
    transaction_id: t.id,
    payment_type: "qris",
    fraud_status: "accept",
  });
};
async function api(
  path: string,
  headers: Record<string, string> = {},
  method = "GET",
  body?: unknown,
  code = 200,
) {
  const res = await app.request("/api" + path, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = (await res.json()) as any;
  assert.equal(
    res.status,
    code,
    method + " " + path + " " + (result?.error ?? ""),
  );
  return result;
}
async function login(role: string) {
  const out = await api("/auth/login", {}, "POST", {
    email: contoh(role + "_EMAIL"),
    password: contoh(role + "_PASS"),
  });
  return { Authorization: "Bearer " + out.token };
}
try {
  const kasir = await login("KASIR"),
    owner = await login("OWNER");
  const me = await api("/auth/me", kasir),
    branch = me.user.branch_id;
  const setting = "/pesan-meja-staf/pengaturan/qris?branch_id=" + branch;
  await api(setting, kasir, "GET", undefined, 403);
  await api(setting, owner, "PUT", {
    merchant_id: merchant,
    server_key: key,
    aktif: true,
  });
  assert.deepEqual(await api(setting, owner), {
    aktif: true,
    merchant_id: merchant,
  });
  await provisionGuest();
  const lain = await api("/auth/guest", {}, "POST", { peran: "owner" });
  await api(
    setting,
    { Authorization: "Bearer " + lain.token },
    "GET",
    undefined,
    404,
  );
  if (!(await api("/shift/aktif", kasir))) {
    if (!(await api("/absensi/status", kasir)).hadir)
      await api(
        "/absensi/saya",
        kasir,
        "POST",
        { foto_url: "https://example.test/uat.jpg" },
        201,
      );
    await api("/shift/buka", kasir, "POST", { modal_awal: 100000 }, 201);
  }
  const nama = "UAT QRIS " + randomUUID().slice(0, 7);
  const meja = await api(
    "/meja",
    kasir,
    "POST",
    { nama, tipe: "dine_in" },
    201,
  );
  const qr = {
    "X-Meja-QR": (await api("/pesan-meja-staf/qr/" + meja.id, kasir, "POST"))
      .token,
  };
  const catalog = await api("/pesan-meja", qr);
  assert.equal(catalog.qris_sandbox, true);
  const item = catalog.menu.find(
    (x: any) => x.grup.length === 0 && Number.isInteger(x.harga) && x.harga > 0,
  );
  const pesan = (ref: string) => ({
    ref,
    bayar: "qris",
    items: [{ menu_id: item.id, qty: 2, harga_dilihat: item.harga }],
  });
  const ref = randomUUID(),
    body = pesan(ref);
  const { id } = await api("/pesan-meja", qr, "POST", body, 201);
  assert.equal((await api("/pesan-meja", qr, "POST", body)).id, id);
  const status = async () => await api("/pesan-meja/status/" + ref, qr);
  const antrean = async () => await api("/pesan-meja-staf", kasir);
  const aksi = (aksi: string, code = 200) =>
    api("/pesan-meja-staf/" + id, kasir, "POST", { aksi }, code);
  const papan = async () => JSON.stringify(await api("/pesanan", kasir));
  await aksi("terima", 409);
  await prosesTagihanJatuhTempo();
  assert.equal((await status()).pembayaran.status, "pending");
  assert(
    (await status()).pembayaran.qr_url.includes("api.sandbox.midtrans.com"),
  );
  assert(!(await antrean()).some((r: any) => r.id === id));
  assert(!(await papan()).includes(nama));
  const t = riwayat.get(id)!;
  const notif = {
    order_id: id,
    gross_amount: t.nominal.toFixed(2),
    status_code: "200",
    signature_key: "",
  };
  notif.signature_key = createHash("sha512")
    .update(id + "200" + notif.gross_amount + key)
    .digest("hex");
  const webhook = (body: unknown, code = 200) =>
    api("/pesan-meja/midtrans", {}, "POST", body, code);
  await webhook({ ...notif, signature_key: "0".repeat(128) }, 403);
  await webhook(notif);
  assert.equal((await status()).pembayaran.status, "pending");
  t.kondisi = "settlement";
  const benar = t.nominal;
  t.nominal++;
  await webhook(notif, 500);
  assert.equal((await status()).pembayaran.status, "pending");
  t.nominal = benar;
  await Promise.all([webhook(notif), webhook(notif)]);
  const paid = await status();
  assert.equal(paid.pembayaran.status, "lunas");
  assert.equal(paid.status, "menunggu");
  assert(!(await papan()).includes(nama));
  assert(
    (await antrean()).some((r: any) => r.id === id && r.pembayaran === "lunas"),
  );
  const nota = await db.select().from(sales).where(eq(sales.refBayar, t.id));
  assert.equal(nota.length, 1);
  assert.equal(nota[0].total, t.nominal);
  assert.equal(nota[0].metodeBayar, "qris");
  await aksi("tolak", 409);
  await Promise.all([aksi("terima"), aksi("terima")]);
  assert.equal((await status()).status, "diterima");
  assert((await papan()).includes(nama));
  const ref2 = randomUUID(),
    kedua = await api("/pesan-meja", qr, "POST", pesan(ref2), 201);
  await prosesTagihanJatuhTempo();
  riwayat.get(kedua.id)!.kondisi = "expire";
  await db
    .update(pembayaranMeja)
    .set({ cekLagi: new Date(0) })
    .where(eq(pembayaranMeja.id, kedua.id));
  await prosesTagihanJatuhTempo();
  assert.equal(
    (await api("/pesan-meja/status/" + ref2, qr)).pembayaran.status,
    "kedaluwarsa",
  );
  // Settlement tetap dipulihkan worker saat webhook sama sekali tidak datang.
  const ref3 = randomUUID(),
    ketiga = await api("/pesan-meja", qr, "POST", pesan(ref3), 201);
  await prosesTagihanJatuhTempo();
  riwayat.get(ketiga.id)!.kondisi = "settlement";
  await db
    .update(pembayaranMeja)
    .set({ cekLagi: new Date(0) })
    .where(eq(pembayaranMeja.id, ketiga.id));
  await prosesTagihanJatuhTempo();
  const pulih = await api("/pesan-meja/status/" + ref3, qr);
  assert.equal(pulih.pembayaran.status, "lunas");
  assert.equal(pulih.status, "menunggu");
  await api(setting, owner, "PUT", { aktif: false });
  assert.equal((await api("/pesan-meja", qr)).qris_sandbox, false);
  console.log(
    "LULUS: owner, perusahaan/cabang, QR sandbox, nominal, retry, notifikasi ganda, pembukuan, manual ke dapur, kedaluwarsa.",
  );
} finally {
  await pool.end();
}
