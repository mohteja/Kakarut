/**
 * Hasilkan fikstur acuan STRUK WHATSAPP untuk uji cermin di `kakarut-mobile`.
 *
 * `teksStrukWa` (lib/features/kasir/struk_wa.dart) adalah salinan tangan
 * `teksStrukWa` di packages/shared/src/struk-wa.ts. Struk yang dikirim dari
 * HP dan dari web untuk nota yang sama harus berbunyi sama — pembeli bisa
 * menerima keduanya. Fikstur ini DIHASILKAN dari implementasi asli; uji Dart
 * mengadu jawabannya.
 *
 *     npm run --silent acuan:struk-wa-mobile -w @kakarut/server > \
 *       ../kakarut-mobile/test/fikstur/struk-wa-acuan.jsonl
 *
 * Satu baris = satu kasus JSON {masuk, teks, nomor_wa, tautan}.
 */
import { nomorWaInternasional, tautanWa, teksStrukWa, type StrukWa } from "@kakarut/shared";

const dasar: StrukWa = {
  usaha: "Basooopa",
  cabang: "Pusat",
  alamat: null,
  telepon: null,
  nomor: "INV-20261211-0007",
  waktu: "11/12 14.30",
  dine_in: true,
  meja: "Meja 3",
  pelanggan: "Sari",
  items: [
    { nama: "Bakso Urat", qty: 2, harga: 25000, total: 50000, tag: null, catatan: null, addons: [] },
    { nama: "Es Teh", qty: 1, harga: 5000, total: 5000, tag: null, catatan: "tanpa gula", addons: [] },
  ],
  subtotal: 55000,
  diskon: 0,
  diskon_persen: null,
  pos: null,
  pb1: 0,
  pb1_persen: null,
  total: 55000,
  refund: null,
  metode: "tunai",
  pembayaran: [{ metode: "tunai", nominal: 55000 }],
  uang_diterima: 100000,
  catatan: null,
  kasir: "Kasir Satu",
  footer: null,
};

const pos = {
  kanal: "toko" as const,
  promo_nama: null as string | null,
  promo: 0,
  service: 0,
  tebus: 0,
  poin_ditukar: 0,
  poin_diperoleh: 0,
};

const kasus: { masuk: StrukWa; wa: string | null }[] = [
  { masuk: dasar, wa: "081234567890" },
  // ULASAN: tautan "Beri ulasan" sesudah footer; spasi tepi dibuang
  {
    masuk: { ...dasar, ulasan_url: "  https://terakasir.com/ulasan#0b7e3a52-4c1d-4f7e-9a3b-2d5c6e7f8a9b  " },
    wa: null,
  },
  { masuk: { ...dasar, ulasan_url: "   " }, wa: null },
  { masuk: { ...dasar, pelanggan: null, meja: null, dine_in: false, kasir: null }, wa: null },
  {
    masuk: {
      ...dasar,
      alamat: "Jl. Mawar No. 1",
      telepon: "0211234",
      footer: "  Sampai jumpa lagi!  ",
      catatan: "bungkus *terpisah*",
      items: [
        {
          nama: "Mie Ayam",
          qty: 1,
          harga: 28000,
          total: 28000,
          tag: "TA",
          catatan: "pedas _sedang_",
          addons: [
            { nama: "Extra pangsit", jumlah: 2, harga: 3000 },
            { nama: "Sambal", jumlah: 1, harga: 0 },
          ],
        },
        { nama: "Kopi Susu", qty: 1.5, harga: 18000, total: 27000, tag: null, catatan: "  ", addons: null },
      ],
      subtotal: 55000,
      diskon: 5500,
      diskon_persen: 10,
      pb1: 4950,
      pb1_persen: 10,
      total: 54450,
    },
    wa: "+62 812-3456-7890",
  },
  {
    masuk: {
      ...dasar,
      subtotal: 100000,
      diskon: 30000,
      diskon_persen: null,
      pos: { ...pos, promo_nama: "Happy Hour", promo: 20000, tebus: 10000, poin_ditukar: 10, poin_diperoleh: 7, service: 5000 },
      pb1: 7500,
      pb1_persen: 10,
      total: 82500,
      metode: "campuran",
      pembayaran: [
        { metode: "qris", nominal: 32500 },
        { metode: "tunai", nominal: 50000 },
      ],
      uang_diterima: 50000,
      refund: 12500,
    },
    wa: "8123456789",
  },
  {
    masuk: {
      ...dasar,
      pos: { ...pos, kanal: "gofood" },
      metode: "qris",
      pembayaran: [{ metode: "qris", nominal: 55000 }],
      uang_diterima: null,
    },
    wa: "12345",
  },
  {
    masuk: { ...dasar, metode: "tunai", pembayaran: [], uang_diterima: 40000, pb1: 3333, pb1_persen: 6.06 },
    wa: "6281234567890123456",
  },
  { masuk: { ...dasar, metode: null, pembayaran: null, uang_diterima: null, usaha: "Warung *Bu* Sri" }, wa: "6281234567890" },
];

/** Isi fikstur persis — diekspor supaya uji server bisa menagih kesegarannya. */
export function barisAcuanStrukWa(): string {
  return kasus
    .map((k) => {
      const teks = teksStrukWa(k.masuk);
      const nomor_wa = nomorWaInternasional(k.wa);
      return `${JSON.stringify({ masuk: k.masuk, wa: k.wa, teks, nomor_wa, tautan: tautanWa(nomor_wa, teks) })}\n`;
    })
    .join("");
}

if (process.argv[1]?.endsWith("acuan-struk-wa-mobile.ts")) process.stdout.write(barisAcuanStrukWa());
