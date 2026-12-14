/**
 * Hasilkan fikstur acuan STRUK THERMAL & QR untuk uji cermin di
 * `kakarut-mobile`.
 *
 * `EscPosBuilder.qr` dan `buildReceiptBytes` di ponsel
 * (lib/features/printer/) adalah port tangan dari `packages/shared`. Untuk
 * struk Arab Saudi taruhannya kertas yang dibawa pembeli: QR faktur ZATCA
 * yang byte-nya meleset satu saja tak terbaca, dan printer tak memberi galat
 * apa pun. Fikstur ini DIHASILKAN dari implementasi asli; uji Dart menuntut
 * byte yang sama.
 *
 *     npm run --silent acuan:struk-mobile -w @kakarut/server > \
 *       ../kakarut-mobile/test/fikstur/struk-acuan-server.jsonl
 *
 * Satu baris = satu kasus JSON:
 *   {jenis:"modul", panjang, kolom, hasil}   ukuran modul QR
 *   {jenis:"qr", kolom, isi, hex}            perintah `GS ( k` utuh
 *   {jenis:"struk", data, opsi, hex}         satu struk utuh
 *   {jenis:"struk", …, pelukis:"tiruan"}     sama, dengan PELUKIS TIRUAN
 *   {jenis:"tes", opsi, pelukis, hex}        halaman Cetak Tes
 *   {jenis:"label", tabel}                   tabel label kertas (id/en/ar)
 *   {jenis:"lebar", kolom, hasil}            lebar raster dalam titik
 *   {jenis:"pangkas", lebar, tinggi, data, hasil}   `pangkasKanan`
 *   {jenis:"bon", opsi, potongan, lukis, hex}  bon Saudi yang DIPOTONG server
 *       (`rekamLukisan`, balasan `GET /open-bill/:id/bon`); ponsel melukis
 *       `lukis` dengan pelukis tiruan, menyambungnya, dan harus mendapat `hex`
 *       = `buildBonBytes` dengan pelukis tiruan yang sama.
 *
 * PELUKIS TIRUAN: huruf Arab di kertas adalah GAMBAR yang dilukis perangkat
 * (canvas di web, `dart:ui` di ponsel) — pikselnya memang berbeda antar
 * perangkat dan tak bisa diadu. Yang HARUS sama adalah segala sesuatu di
 * sekelilingnya: baris mana yang digambar, dengan gaya apa, teks apa yang
 * diserahkan ke pelukis, pemangkasan, dan perintah rasternya. Maka kedua sisi
 * memakai pelukis tiruan yang sama — gambar 2 baris yang isinya diturunkan
 * dari permintaannya sendiri (lihat `pelukisTiruan`); uji Dart mengulang
 * rumus itu dan menuntut byte yang sama.
 *
 * Struknya sengaja TANPA `pos` dan tanpa tunai: di dua bagian itu ponsel
 * memang mencetak baris yang berbeda dari web (label service, "Tunai"), dan
 * itu bukan urusan fikstur ini. Yang diadu: kepala faktur pajak, mata uang,
 * nama pajak, label kartu, dan QR.
 */
import {
  EscPosBuilder,
  LABEL_KERTAS,
  buildBonBytes,
  buildReceiptBytes,
  buildTestPrintBytes,
  lebarTitikKertas,
  pangkasKanan,
  rekamLukisan,
  ukuranModulQr,
  type BonData,
  type GambarCetak,
  type PermintaanLukis,
  type ReceiptData,
  type ReceiptOptions,
} from "@kakarut/shared";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const keluar: string[] = [];

for (const kolom of [32, 48]) {
  for (const panjang of [1, 17, 18, 32, 33, 90, 271, 272, 425, 500, 586, 587, 700, 1273, 2000]) {
    keluar.push(JSON.stringify({ jenis: "modul", panjang, kolom, hasil: ukuranModulQr(panjang, kolom) }));
  }
}

// Isi QR: bentuk base64 TLV seperti keluaran mesin ZATCA (bukan faktur asli).
const QR_PENDEK = "AQhBbCBNYXRhbQIPMzEwMTIyMzkzNTAwMDAzAxQyMDI2LTEyLTEyVDEwOjAwOjAwWgQFMTQuMzgFBDEuODg=";
const QR_PANJANG = QR_PENDEK.replace(/=+$/, "").repeat(7).slice(0, 560);
for (const kolom of [32, 48]) {
  for (const isi of [QR_PENDEK, QR_PANJANG]) {
    keluar.push(JSON.stringify({ jenis: "qr", kolom, isi, hex: hex(new EscPosBuilder(kolom).qr(isi).build()) }));
  }
}

const opsi = (charsPerLine: number): ReceiptOptions => ({ charsPerLine, cut: true, drawerKick: false, feedLines: 3 });
const dasar: ReceiptData = {
  companyNama: "Al Matam",
  showAlamat: true,
  alamat: "King Fahd Rd, Riyadh",
  telepon: "+966 11 000 0000",
  branchNama: "Olaya",
  nomor: "TRX-20261212-0007",
  waktu: "12/12 10.00",
  isDineIn: true,
  mejaLabel: "Meja 3",
  customerNama: null,
  items: [
    { nama: "Kabsa", qty: 1, hargaSatuan: 12.5, lineTotal: 12.5 },
    { nama: "Shai", qty: 2, hargaSatuan: 1.5, lineTotal: 3, catatan: "tanpa gula" },
    { nama: "Mandi porsi besar", qty: 1.5, hargaSatuan: 1234.56, lineTotal: 1851.84, tag: "TA" },
  ],
  subtotal: 1867.34,
  diskon: 10,
  diskonPersen: null,
  pb1Amount: 278.6,
  pb1Rate: 15,
  total: 2135.94,
  metodeBayar: "qris",
  uangDiterima: null,
  catatan: null,
  kasir: "Ali",
  footer: "Shukran!",
};

const kasus: { data: ReceiptData; opsi: ReceiptOptions }[] = [
  // Saudi berfaktur: judul faktur pajak, VAT No, SAR dua desimal, "Kartu", QR
  { data: { ...dasar, negara: "SA", fiskal: { qr: QR_PANJANG, nomorVat: "310122393500003" } }, opsi: opsi(32) },
  { data: { ...dasar, negara: "SA", fiskal: { qr: QR_PANJANG, nomorVat: "310122393500003" } }, opsi: opsi(48) },
  // Saudi TANPA faktur (unit cabang belum aktif): struk biasa ber-SAR & VAT
  { data: { ...dasar, negara: "SA", metodeBayar: "transfer", fiskal: null }, opsi: opsi(32) },
  // Cetak ulang sesudah refund sebagian, bertanda salinan
  { data: { ...dasar, negara: "SA", refundTotal: 14.38, salinan: true, fiskal: { qr: QR_PENDEK, nomorVat: "310122393500003" } }, opsi: opsi(32) },
  // Indonesia: angka yang sama dicetak rupiah bulat, PB1, QRIS — pembanding
  // bahwa jalur lama tak bergeser.
  { data: { ...dasar, negara: "ID", fiskal: null }, opsi: opsi(32) },
  // Add-on & catatan panjang: baris MENJOROK (awalan + lanjutan berspasi).
  ...[32, 48].map((kolom) => ({
    data: {
      ...dasar,
      negara: "ID",
      fiskal: null,
      items: [
        {
          nama: "Mie Ayam",
          qty: 2,
          hargaSatuan: 21000,
          lineTotal: 54000,
          addons: [
            { nama: "Extra mie", jumlah: 2, harga: 3000 },
            { nama: "Tanpa sayur", jumlah: 1, harga: 0 },
          ],
          catatan: "pedas sekali, telurnya setengah matang ya, kuahnya dipisah",
        },
      ],
    },
    opsi: opsi(kolom),
  })),
];
for (const k of kasus) {
  keluar.push(JSON.stringify({ jenis: "struk", data: k.data, opsi: k.opsi, hex: hex(buildReceiptBytes(k.data, k.opsi)) }));
}

/**
 * Pelukis tiruan: gambar selebar kertas, 2 baris. Separuh KIRI tiap baris
 * diisi byte yang diturunkan dari permintaan (kode UTF-16 teks + gaya);
 * separuh kanan kosong, supaya `pangkasKanan` benar-benar bekerja. Rumusnya
 * diulang persis di `test/struk_cermin_server_test.dart`.
 */
function pelukisTiruan(p: PermintaanLukis): GambarCetak {
  const kunci = `${p.kiri}|${p.kanan}|${p.rata}|${p.tebal ? 1 : 0}|${p.ukuran}`;
  const lebarByte = p.lebarTitik / 8;
  const tinggi = 2;
  const data = new Uint8Array(lebarByte * tinggi);
  for (let i = 0; i < data.length; i++) {
    if (i % lebarByte < lebarByte / 2) data[i] = (kunci.charCodeAt(i % kunci.length) + i) & 0xff;
  }
  return { lebar: p.lebarTitik, tinggi, data };
}

// Nama menu, catatan, dan footer berhuruf Arab: baris-baris itu ikut digambar.
const arab: ReceiptData = {
  ...dasar,
  negara: "SA",
  companyNama: "مطعم الماتم",
  branchNama: "فرع العليا",
  customerNama: "Ahmad",
  items: [
    { nama: "كبسة لحم", qty: 1, hargaSatuan: 12.5, lineTotal: 12.5 },
    { nama: "Shai", qty: 2, hargaSatuan: 1.5, lineTotal: 3, catatan: "بدون سكر" },
  ],
  subtotal: 15.5,
  diskon: 1.55,
  diskonPersen: 10,
  pb1Amount: 2.09,
  total: 16.04,
  catatan: "NOT A TAX INVOICE / ليست فاتورة ضريبية",
  footer: null,
};
const kasusLukis: { data: ReceiptData; opsi: ReceiptOptions }[] = [
  { data: { ...dasar, negara: "SA", fiskal: { qr: QR_PENDEK, nomorVat: "310122393500003" } }, opsi: opsi(32) },
  { data: { ...dasar, negara: "SA", fiskal: { qr: QR_PENDEK, nomorVat: "310122393500003" } }, opsi: opsi(48) },
  { data: { ...arab, fiskal: { qr: QR_PENDEK, nomorVat: "310122393500003" } }, opsi: opsi(32) },
  { data: { ...arab, refundTotal: 1.5, salinan: true, fiskal: null }, opsi: opsi(48) },
  // Indonesia DENGAN pelukis: tak satu baris pun digambar selama teksnya Latin.
  { data: { ...dasar, negara: "ID", fiskal: null }, opsi: opsi(32) },
  // Add-on & catatan panjang: baris MENJOROK (awalan + lanjutan berspasi).
  ...[32, 48].map((kolom) => ({
    data: {
      ...dasar,
      negara: "ID",
      fiskal: null,
      items: [
        {
          nama: "Mie Ayam",
          qty: 2,
          hargaSatuan: 21000,
          lineTotal: 54000,
          addons: [
            { nama: "Extra mie", jumlah: 2, harga: 3000 },
            { nama: "Tanpa sayur", jumlah: 1, harga: 0 },
          ],
          catatan: "pedas sekali, telurnya setengah matang ya, kuahnya dipisah",
        },
      ],
    },
    opsi: opsi(kolom),
  })),
];
for (const k of kasusLukis) {
  const o = { ...k.opsi, pelukis: pelukisTiruan };
  keluar.push(JSON.stringify({ jenis: "struk", pelukis: "tiruan", data: k.data, opsi: k.opsi, hex: hex(buildReceiptBytes(k.data, o)) }));
}

// Halaman Cetak Tes: Indonesia (tanpa pelukis) dan Saudi (tanpa & dengan).
for (const kolom of [32, 48]) {
  const variasi: { negara: string; pelukis: "tiruan" | null }[] = [
    { negara: "ID", pelukis: null },
    { negara: "SA", pelukis: null },
    { negara: "SA", pelukis: "tiruan" },
  ];
  for (const v of variasi) {
    const o = v.pelukis ? { ...opsi(kolom), pelukis: pelukisTiruan } : opsi(kolom);
    keluar.push(JSON.stringify({ jenis: "tes", opsi: opsi(kolom), ...v, hex: hex(buildTestPrintBytes(o, v.negara)) }));
  }
}

keluar.push(JSON.stringify({ jenis: "label", tabel: LABEL_KERTAS }));
for (const kolom of [1, 20, 32, 33, 42, 48, 64]) {
  keluar.push(JSON.stringify({ jenis: "lebar", kolom, hasil: lebarTitikKertas(kolom) }));
}
const gambarUji: GambarCetak[] = [
  { lebar: 32, tinggi: 2, data: Uint8Array.from([1, 0, 0, 0, 0, 2, 0, 0]) },
  { lebar: 32, tinggi: 2, data: Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0]) },
  { lebar: 24, tinggi: 3, data: Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9]) },
  { lebar: 20, tinggi: 1, data: Uint8Array.from([0xff, 0, 0]) },
];
for (const g of gambarUji) {
  const h = pangkasKanan(g);
  keluar.push(JSON.stringify({ jenis: "pangkas", lebar: g.lebar, tinggi: g.tinggi, data: hex(g.data), hasil: { lebar: h.lebar, tinggi: h.tinggi, data: hex(h.data) } }));
}

// Bon tagihan Saudi: potongan + daftar lukisan, persis bentuk balasan server.
const bonSaudi: BonData = {
  companyNama: "مطعم الماتم",
  branchNama: "Olaya",
  waktu: "12/12, 10.00",
  isDineIn: true,
  mejaLabel: "T3",
  customerNama: "Ahmad",
  items: [
    { nama: "كبسة لحم", qty: 1, hargaSatuan: 12.5, lineTotal: 12.5, catatan: "بدون بصل" },
    { nama: "Shai", qty: 2, hargaSatuan: 1.5, lineTotal: 3, tag: "TA" },
  ],
  subtotal: 15.5,
  diskon: 1.55,
  diskonPersen: 10,
  service: 0.78,
  pb1Amount: 2.21,
  pb1Rate: 15,
  total: 16.94,
  kasir: "Ali",
  catatan: "Table by the window",
  negara: "SA",
};
for (const kolom of [32, 48]) {
  const k = rekamLukisan((pelukis) => buildBonBytes(bonSaudi, { ...opsi(kolom), pelukis }))!;
  keluar.push(
    JSON.stringify({
      jenis: "bon",
      opsi: opsi(kolom),
      potongan: k.potongan.map(hex),
      lukis: k.lukis,
      hex: hex(buildBonBytes(bonSaudi, { ...opsi(kolom), pelukis: pelukisTiruan })),
    }),
  );
}

process.stdout.write(keluar.join("\n") + "\n");
