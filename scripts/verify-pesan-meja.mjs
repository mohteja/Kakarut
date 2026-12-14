import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Dipanggil verify-api pada database uji yang sama dengan skenario kasir.
const { BASE, KASIR_QR, TENANT_LAIN_QR } = process.env;
assert(BASE && KASIR_QR && TENANT_LAIN_QR, "Perlu URL serta dua sesi dari perusahaan berbeda");
const staf = { Authorization: "Bearer " + KASIR_QR };
const lain = { Authorization: "Bearer " + TENANT_LAIN_QR };
async function api(path, headers, method = "GET", body, expected = 200) {
  const res = await fetch(BASE + "/api" + path, {
    method,
    headers: { ...headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json();
  assert.equal(res.status, expected, method + " " + path + " " + (data.error ?? ""));
  return data;
}
await api("/pesan-meja-staf/pengaturan/qris", staf, "GET", undefined, 403);
await api("/pesan-meja-staf/pengaturan/qris", staf, "PUT", {aktif:true}, 403);
await api("/pesan-meja/midtrans", {}, "POST", {}, 400);
const settingStatis="/pesan-meja-staf/pengaturan/statis";
await api(settingStatis,staf,"GET",undefined,403);
for(const aksi of ["usul","sahkan"]) await api(settingStatis+"/"+aksi,staf,"POST",{},403);
await api("/pesan-meja-staf/statis/lihat",{},"POST",{id:randomUUID()},401);
await api("/pesan-meja-staf/statis/putus",{},"POST",{},401);
await api("/pesan-meja/statis/gambar",{}, "POST",{ref:randomUUID()},404);
await api("/pesan-meja/statis/bukti",{}, "POST",{ref:randomUUID(),png:"A".repeat(44)},404);
const meja = [];
try {
  for (let n = 0; n < 2; n++) {
    const m = await api(
      "/meja",
      staf,
      "POST",
      { nama: "QR audit " + randomUUID().slice(0, 8), tipe: "dine_in" },
      201,
    );
    meja.push(m.id);
  }
  const qr = async (id) => ({
    "X-Meja-QR": (await api("/pesan-meja-staf/qr/" + id, staf, "POST")).token,
  });
  const a = await qr(meja[0]),
    b = await qr(meja[1]);
  await api("/pesan-meja-staf/qr/" + meja[0], lain, "POST", undefined, 404);
  await api("/pesan-meja", staf, "GET", undefined, 404);
  const catalog = await api("/pesan-meja", a);
  const m = catalog.menu.find((m) => m.harga > 0 && m.grup.length === 0);
  assert(m && catalog.buka, "Skenario membutuhkan shift terbuka dan menu tanpa add-on wajib");
  const body = { ref: randomUUID(), items: [{ menu_id: m.id, qty: 1, harga_dilihat: m.harga }] };
  await api(
    "/pesan-meja",
    a,
    "POST",
    { ...body, items: [{ ...body.items[0], harga_dilihat: 0 }] },
    409,
  );
  await api(
    "/pesan-meja",
    a,
    "POST",
    { ...body, items: [{ ...body.items[0], menu_id: randomUUID() }] },
    400,
  );
  // Satu pesanan tanpa login dibatasi 100 porsi (rem pencadang stok).
  await api(
    "/pesan-meja",
    a,
    "POST",
    { ref: randomUUID(), items: [{ ...body.items[0], qty: 99 }, { ...body.items[0], qty: 2 }] },
    400,
  );
  const order = await api("/pesan-meja", a, "POST", body, 201);
  assert.deepEqual(await api("/pesan-meja", a, "POST", body), order);
  // Periksa juga dengan sesi kasir: kedua rute harus memeriksa tagihan atau bukti.
  await api("/pesan-meja-staf/statis/lihat", staf, "POST", { id: order.id }, 404);
  await api("/pesan-meja-staf/statis/putus", staf, "POST",
    { id: order.id, aksi: "terima", referensi: "REFUJI" }, 400);
  const path = "/pesan-meja/status/" + body.ref;
  assert.equal((await api(path, a)).status, "menunggu");
  await api(path, b, "GET", undefined, 404);
  const pending = await api("/pesan-meja-staf", staf);
  assert.equal(pending.filter((o) => o.id === order.id).length, 1);
  await api("/pesan-meja-staf/" + order.id, a, "POST", { aksi: "terima" }, 401);
  await api("/pesan-meja-staf/" + order.id, staf, "POST", { aksi: "tolak" });
  assert.equal((await api(path, a)).status, "ditolak");
  await api("/pesan-meja-staf/" + order.id, staf, "POST", { aksi: "terima" }, 409);
  await api("/pesan-meja-staf/qr/" + meja[0], staf, "DELETE");
  await api("/pesan-meja", a, "GET", undefined, 404);
} finally {
  for (const id of meja) await api("/meja/" + id, staf, "DELETE");
}
