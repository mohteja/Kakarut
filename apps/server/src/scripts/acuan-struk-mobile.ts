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
 *
 * Struknya sengaja TANPA `pos` dan tanpa tunai: di dua bagian itu ponsel
 * memang mencetak baris yang berbeda dari web (label service, "Tunai"), dan
 * itu bukan urusan fikstur ini. Yang diadu: kepala faktur pajak, mata uang,
 * nama pajak, label kartu, dan QR.
 */
import { EscPosBuilder, buildReceiptBytes, ukuranModulQr, type ReceiptData, type ReceiptOptions } from "@kakarut/shared";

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
];
for (const k of kasus) {
  keluar.push(JSON.stringify({ jenis: "struk", data: k.data, opsi: k.opsi, hex: hex(buildReceiptBytes(k.data, k.opsi)) }));
}

process.stdout.write(keluar.join("\n") + "\n");
