// UAT lokal. Semua email ditangkap di memori; QR dan transaksi adalah data uji.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app";
import { db, pool } from "../src/db/client";
import {
  perubahanQrStatis,
  buktiQrStatis,
  pembayaranMeja,
  sales,
  rateLimits,
  branches,
  memberships,
  users,
} from "../src/db/schema";
import { provisionGuest } from "../src/seed/guest";
import { getSmtpRow, smtpLengkap } from "../src/modules/mail/service";
const database = new URL(process.env.DATABASE_URL!);
assert(
  ["localhost", "127.0.0.1"].includes(database.hostname) &&
    database.pathname.startsWith("/qr_statis_uji_"),
);
const seed = readFileSync(
  new URL("../../../scripts/verify-api.sh", import.meta.url),
  "utf8",
);
const contoh = (k: string) =>
  seed.match(new RegExp(k + '="\\$\\{' + k + ":-([^}]+)"))![1];
const app = createApp();

assert(!smtpLengkap(await getSmtpRow()), "UAT hanya memakai email di memori.");
process.env.QRIS_STATIC_ENCRYPTION_KEY = randomBytes(32).toString("base64");
let otp = "",
  kirimGagal = false;
globalThis.fetch = async (input, init) => {
  assert.equal(String(input), "https://api.resend.com/emails");
  const email = JSON.parse(String(init?.body));
  assert.deepEqual(email.to, [contoh("OWNER_EMAIL")]);
  otp = email.text.match(/Kode (\d{8})/)[1];
  return kirimGagal
    ? new Response("UAT", { status: 503 })
    : Response.json({ id: randomUUID() });
};
function qrUji(merchant: string) {
  const field = (id: string, v: string) =>
    id + String(v.length).padStart(2, "0") + v;
  const body =
    "000201010211" +
    field(
      "51",
      field("00", "ID.CO.QRIS.WWW") + field("02", "ID0000000000000"),
    ) +
    "5204581253033605802ID" +
    field("59", merchant) +
    field("60", "KOTA UJI") +
    "6304";
  let crc = 65535;
  for (const b of Buffer.from(body)) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++)
      crc = (crc & 32768 ? (crc << 1) ^ 4129 : crc << 1) & 65535;
  }
  return body + crc.toString(16).padStart(4, "0").toUpperCase();
}
const pikselUji = randomBytes(15);
function foto(warna: number) {
  const png = new PNG({ width: 12, height: 12 });
  png.data.fill(warna);
  pikselUji.copy(png.data);
  return PNG.sync.write(png).toString("base64");
}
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
  const ownerId = (await api("/auth/me", owner)).user.sub;

  const path = "/pesan-meja-staf/pengaturan/statis",
    cabang = "?branch_id=" + branch;
  const merchant = "CABANG " + randomUUID().slice(0, 8).toUpperCase(),
    password = contoh("OWNER_PASS"),
    payload = qrUji(merchant);
  const setting = (aksi: string, body: unknown, code = 200) =>
    api(path + "/" + aksi + cabang, owner, "POST", body, code);
  const cooldown = async () => {
    // Simulasikan jendela pengiriman baru di basis data UAT saja.
    await db
      .update(rateLimits)
      .set({ resetAt: new Date(0) })
      .where(eq(rateLimits.bucket, "qr-statis-owner:" + ownerId));
    await db
      .update(perubahanQrStatis)
      .set({ dibuat: new Date(Date.now() - 120_000) })
      .where(eq(perubahanQrStatis.branchId, branch));
  };
  await cooldown();
  await api(path + cabang, kasir, "GET", undefined, 403);
  await setting(
    "usul",
    { aksi: "pasang", password: "password-salah", payload },
    403,
  );
  await setting(
    "usul",
    { aksi: "pasang", password, payload: "tidak sah" },
    400,
  );
  await api(
    path + "/usul",
    owner,
    "POST",
    { aksi: "pasang", password, payload },
    400,
  );
  const [cabangB] = await db
    .insert(branches)
    .values({
      nama: "Cabang UAT " + randomUUID().slice(0, 8),
      companyId: me.user.company_id,
    })
    .returning({ id: branches.id });
  const proposal = await setting("usul", { aksi: "pasang", password, payload });
  await api(
    path + "/sahkan?branch_id=" + cabangB.id,
    owner,
    "POST",
    { id: proposal.id, kode: otp },
    403,
  );
  assert.deepEqual(Object.keys(proposal).sort(), ["id", "merchant", "sidik"]);
  const [versi] = await db
    .select()
    .from(perubahanQrStatis)
    .where(eq(perubahanQrStatis.id, proposal.id));
  assert(versi.otp !== otp && !versi.isi?.includes(payload));
  assert.notEqual((await api(path + cabang, owner)).merchant, merchant);
  await setting(
    "sahkan",
    { id: proposal.id, kode: otp === "00000000" ? "11111111" : "00000000" },
    403,
  );
  await setting("sahkan", { id: proposal.id, kode: otp });
  await setting("sahkan", { id: proposal.id, kode: otp }, 403);
  assert.equal((await api(path + cabang, owner)).merchant, merchant);
  await provisionGuest();
  const tenantLain = {
    Authorization:
      "Bearer " +
      (await api("/auth/guest", {}, "POST", { peran: "owner" })).token,
  };
  await api(path + cabang, tenantLain, "GET", undefined, 404);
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

  const mejaLain = await api(
    "/meja",
    kasir,
    "POST",
    { nama: nama + " B", tipe: "dine_in" },
    201,
  );
  const lain = {
    "X-Meja-QR": (
      await api("/pesan-meja-staf/qr/" + mejaLain.id, kasir, "POST")
    ).token,
  };
  const catalog = await api("/pesan-meja", qr);
  assert.equal(catalog.qris_statis, true);
  const item = catalog.menu.find(
    (m: any) => m.harga > 0 && Number.isInteger(m.harga) && !m.grup.length,
  );
  const pesan = async () => {
    const ref = randomUUID(),
      { id } = await api(
        "/pesan-meja",
        qr,
        "POST",
        {
          ref,
          bayar: "statis",
          items: [{ menu_id: item.id, qty: 1, harga_dilihat: item.harga }],
        },
        201,
      );
    return { id, ref };
  };
  const { id, ref } = await pesan();
  const gambar = (h: Record<string, string>, r: string, code = 200) =>
    api("/pesan-meja/statis/gambar", h, "POST", { ref: r }, code);
  const upload = (
    h: Record<string, string>,
    r: string,
    png: string,
    code = 200,
  ) => api("/pesan-meja/statis/bukti", h, "POST", { ref: r, png }, code);
  const lihat = (i: string, h = kasir, code = 200) =>
    api("/pesan-meja-staf/statis/lihat", h, "POST", { id: i }, code);
  const putus = (body: unknown, code = 200) =>
    api("/pesan-meja-staf/statis/putus", kasir, "POST", body, code);
  const status = () => api("/pesan-meja/status/" + ref, qr);
  const papan = async () => JSON.stringify(await api("/pesanan", kasir));
  const antrean = async () => await api("/pesan-meja-staf", kasir);
  await gambar(lain, ref, 404);
  await upload(lain, ref, foto(77), 404);
  assert.equal((await gambar(qr, ref)).payload, payload);
  await api("/pesan-meja-staf/" + id, kasir, "POST", { aksi: "terima" }, 409);
  assert(!(await papan()).includes(nama));
  await upload(qr, ref, "A".repeat(48), 400);
  await upload(qr, ref, foto(255));
  assert.equal((await status()).pembayaran.status, "verifikasi");
  assert(
    (await antrean()).some(
      (o: any) =>
        o.id === id && o.pembayaran === "verifikasi" && !o.tiket && !o.png,
    ),
  );
  assert(!(await papan()).includes(nama));
  await lihat(id, tenantLain, 403);
  const kasirLain = {
    Authorization:
      "Bearer " +
      (await api("/auth/guest", {}, "POST", { peran: "kasir" })).token,
  };
  await lihat(id, kasirLain, 404);
  assert.equal(
    (await api(path + "?branch_id=" + cabangB.id, owner)).merchant,
    null,
  );
  const [{ hash }] = await db
    .select({ hash: users.passwordHash })
    .from(users)
    .where(eq(users.id, me.user.sub));
  const email = "kasir-" + randomUUID() + "@example.test";
  const [petugas] = await db
    .insert(users)
    .values({
      nama: "Kasir UAT B",
      email,
      passwordHash: hash,
      emailVerifiedAt: new Date(),
    })
    .returning({ id: users.id });
  await db
    .insert(memberships)
    .values({
      companyId: me.user.company_id,
      userId: petugas.id,
      branchId: cabangB.id,
      role: "cashier",
    });
  const sesiB = await api("/auth/login", {}, "POST", {
    email,
    password: contoh("KASIR_PASS"),
  });
  await lihat(id, { Authorization: "Bearer " + sesiB.token }, 404);
  const cek = await lihat(id);
  assert(cek.png && cek.tiket && cek.merchant === merchant);
  const [stored] = await db
    .select()
    .from(buktiQrStatis)
    .where(eq(buktiQrStatis.id, id));
  assert(stored.isi && !stored.isi.includes(cek.png));
  const reference = "UAT" + randomUUID().replaceAll("-", "").toUpperCase();
  await putus({
    id,
    tiket: cek.tiket,
    aksi: "ulang",
    alasan: "Nominal belum cocok",
  });
  assert.equal((await gambar(qr, ref)).catatan, "Nominal belum cocok");
  assert(!(await papan()).includes(nama));
  await upload(qr, ref, foto(89));
  await putus(
    { id, tiket: cek.tiket, aksi: "terima", referensi: reference },
    403,
  );
  const fresh = await lihat(id);
  const accept = {
    id,
    tiket: fresh.tiket,
    aksi: "terima",
    referensi: reference,
  };
  await Promise.all([putus(accept), putus(accept)]);
  assert.equal((await status()).pembayaran.status, "lunas");
  assert.equal((await status()).status, "diterima");
  assert((await papan()).includes(nama));
  const nota = await db
    .select()
    .from(sales)
    .where(eq(sales.refBayar, reference));
  assert.equal(nota.length, 1);
  assert.equal(nota[0].total, fresh.nominal);
  assert.equal(nota[0].metodeBayar, "qris");
  assert.equal(
    (await db.select().from(buktiQrStatis).where(eq(buktiQrStatis.id, id)))[0]
      .isi,
    null,
  );
  const sama = await pesan();
  await upload(qr, sama.ref, foto(89));
  await putus(
    {
      ...accept,
      id: sama.id,
      tiket: (await lihat(sama.id)).tiket,
      referensi: "BEDA" + reference,
    },
    409,
  );
  const dua = await pesan();
  await upload(qr, dua.ref, foto(33));
  const cekDua = await lihat(dua.id);
  await putus({ ...accept, id: dua.id, tiket: cekDua.tiket }, 409);
  assert.equal(
    (
      await db
        .select()
        .from(pembayaranMeja)
        .where(eq(pembayaranMeja.id, dua.id))
    )[0].status,
    "verifikasi",
  );
  const lama = await pesan();
  await cooldown();
  const ganti = await setting("usul", {
    aksi: "pasang",
    password,
    payload: qrUji("PENERIMA BARU"),
  });
  assert.equal((await gambar(qr, lama.ref)).payload, payload);
  await setting("sahkan", { id: ganti.id, kode: otp });
  assert.equal((await gambar(qr, lama.ref)).payload, null);
  assert.equal(
    (await gambar(qr, (await pesan()).ref)).merchant,
    "PENERIMA BARU",
  );
  await cooldown();
  kirimGagal = true;
  await setting("usul", { aksi: "nonaktif", password }, 503);
  kirimGagal = false;
  assert.equal((await api(path + cabang, owner)).merchant, "PENERIMA BARU");
  await cooldown();
  const tebakan = await setting("usul", { aksi: "nonaktif", password });
  const salah = otp === "00000000" ? "11111111" : "00000000";
  for (let i = 0; i < 5; i++)
    await setting("sahkan", { id: tebakan.id, kode: salah }, 403);
  await setting("sahkan", { id: tebakan.id, kode: otp }, 403);
  await cooldown();
  const kadaluarsa = await setting("usul", { aksi: "nonaktif", password });
  await db
    .update(perubahanQrStatis)
    .set({ dibuat: new Date(Date.now() - 601_000) })
    .where(eq(perubahanQrStatis.id, kadaluarsa.id));
  await setting("sahkan", { id: kadaluarsa.id, kode: otp }, 403);
  const akhir = await setting("usul", { aksi: "nonaktif", password });
  await setting("sahkan", { id: akhir.id, kode: otp });
  assert.equal((await api("/pesan-meja", qr)).qris_statis, false);
  console.log(
    "LULUS QRIS statis: persetujuan owner, isolasi, unggah ulang, pembayaran, dapur, duplikasi, penggantian dan kegagalan email.",
  );
} finally {
  await pool.end();
}
