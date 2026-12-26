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
const mejaUji = async () => {
  const m = await api(
    "/meja",
    staf,
    "POST",
    { nama: "QR audit " + randomUUID().slice(0, 8), tipe: "dine_in" },
    201,
  );
  meja.push(m.id);
  return m.id;
};
try {
  for (let n = 0; n < 2; n++) await mejaUji();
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

  /*
   * PENGOSONGAN PAKSA HANYA MENGAKHIRI KUNJUNGAN DI MEJANYA SENDIRI.
   *
   * Sampai 2026-12-24 syaratnya tak terikat ke meja: satu pengosongan paksa di
   * meja mana pun (di usaha lain sekalipun) membalas 409 untuk semua meja yang
   * tagihannya dibuka lebih dulu. Tamunya tak bisa memesan, kasirnya tak bisa
   * menerima. Urutannya karena itu penting: tagihan `tetangga` lahir DULUAN.
   */
  assert.equal(catalog.bayar_dulu, false, "Skenario ini untuk pesanan yang masuk ke tagihan meja");
  const tetangga = await mejaUji(),
    paksa = await mejaUji();
  const qrTetangga = await qr(tetangga),
    qrPaksa = await qr(paksa);
  const pesan = (h, expected = 201) =>
    api("/pesan-meja", h, "POST", { ...body, ref: randomUUID() }, expected);
  const terima = (o) => api("/pesan-meja-staf/" + o.id, staf, "POST", { aksi: "terima" });
  const tagihan = async (id) => {
    const milikMeja = (await api("/open-bill", staf)).filter((b) => b.meja_id === id);
    assert.equal(milikMeja.length, 1, "Satu meja, satu tagihan berjalan");
    return api("/open-bill/" + milikMeja[0].id, staf);
  };
  const lunasi = async (bill) =>
    api(
      "/penjualan",
      staf,
      "POST",
      {
        metode_bayar: "tunai",
        open_bill_id: bill.id,
        items: bill.items.map((it) => ({
          menu_id: it.menu_id,
          qty: it.qty,
          open_bill_item_id: it.id,
        })),
      },
      201,
    );
  await terima(await pesan(qrTetangga));
  await terima(await pesan(qrPaksa));
  const menunggu = await pesan(qrTetangga);
  await api("/meja/" + paksa + "/kosongkan", staf, "POST", {}, 409);
  await api("/meja/" + paksa + "/kosongkan", staf, "POST", { paksa: true });

  // Meja tetangga tak terganggu: yang menunggu diterima, dan tamunya bisa menambah.
  await terima(menunggu);
  await terima(await pesan(qrTetangga));
  const billTetangga = await tagihan(tetangga);
  assert.equal(
    billTetangga.items.reduce((n, it) => n + it.qty, 0),
    3,
    "Ketiga pesanan masuk ke tagihan meja yang sama",
  );
  // Meja yang dikosongkan paksa tetap tertahan sampai tagihan lamanya dilunasi.
  await pesan(qrPaksa, 409);
  await lunasi(await tagihan(paksa));
  await api("/pesan-meja-staf/" + (await pesan(qrPaksa)).id, staf, "POST", { aksi: "tolak" });
  await lunasi(billTetangga);

  // Porsi yang ditambah KASIR pada pesanan QR, lalu dipisah dapur karena belum
  // tampil di papannya, bukan pesanan tamunya lagi. Kasir lain yang masih melihat
  // satu porsi ditolak karena porsinya kurang, bukan karena "ada pesanan meja".
  const tambah = await mejaUji();
  await terima(await pesan(await qr(tambah)));
  const billTambah = await tagihan(tambah),
    [asal] = billTambah.items;
  await api("/open-bill/" + billTambah.id, staf, "PUT", {
    items: [{ id: asal.id, menu_id: asal.menu_id, qty: 2 }],
  });
  const dapur = await api(
    "/pesanan/open_bill/" + billTambah.id + "/item/" + asal.id + "/status",
    staf,
    "POST",
    { status: "selesai", porsi_terlihat: 1 },
  );
  assert.deepEqual(dapur.porsi_baru.map((it) => it.qty), [1]);
  const kurang = await api(
    "/penjualan",
    staf,
    "POST",
    {
      metode_bayar: "tunai",
      open_bill_id: billTambah.id,
      items: [{ menu_id: asal.menu_id, qty: 1, open_bill_item_id: asal.id }],
    },
    409,
  );
  assert.equal(kurang.sebab, "porsi_bill_tak_cocok");
  await lunasi(await tagihan(tambah));

  // Sajiannya sampai di bill dan di papan dapur dalam urutan tamunya memesan
  // (§377 di verify-api.sh). Enam catatan tak berabjad: urutan acak hanya lolos
  // sekali dari 720.
  const berurut = await mejaUji(),
    catatan = [..."cafbed"];
  await terima(
    await api(
      "/pesan-meja",
      await qr(berurut),
      "POST",
      { ref: randomUUID(), items: catatan.map((c) => ({ ...body.items[0], catatan: c })) },
      201,
    ),
  );
  const billBerurut = await tagihan(berurut);
  assert.deepEqual(billBerurut.items.map((it) => it.catatan), catatan);
  const kartu = (await api("/pesanan", staf)).find((k) => k.id === billBerurut.id);
  assert.deepEqual(kartu.items.map((it) => it.catatan), catatan);
  await lunasi(billBerurut);
} finally {
  for (const id of meja) {
    // Mejanya dibebaskan dulu: menghapus meja terisi dibalas 409, dan galat dari
    // `finally` akan menutupi galat skenario yang sebenarnya.
    await api("/meja/" + id + "/kosongkan", staf, "POST", { paksa: true });
    await api("/meja/" + id, staf, "DELETE");
  }
}
