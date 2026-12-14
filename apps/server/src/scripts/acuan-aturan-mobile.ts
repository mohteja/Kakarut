/**
 * Hasilkan fikstur acuan PROMO / POIN / SERVICE untuk uji cermin di
 * `kakarut-mobile`.
 *
 * `hitungPosHP` (lib/features/kasir/aturan_kasir.dart) adalah salinan tangan
 * `hitungAturanKasir`. Server MENOLAK pembayaran bila `total_dilihat` HP
 * berbeda satu rupiah pun ("Tagihan berubah…"), jadi salinan yang meleset
 * bukan sekadar angka layar yang salah — kasirnya tak bisa menagih. Fikstur
 * ini DIHASILKAN dari implementasi asli; uji Dart mengadu jawabannya.
 *
 *     npm run --silent acuan:aturan-mobile -w @kakarut/server > \
 *       ../kakarut-mobile/test/fikstur/aturan-acuan-server.jsonl
 *
 * Satu baris = satu kasus JSON {masuk, keluar}. Kasusnya campuran batas yang
 * dipilih tangan (jam tepat di ujung happy hour, promo kembar, manual seri)
 * dan kombinasi acak ber-benih tetap supaya keluarannya stabil.
 */
import { hitungAturanKasir, type AturanKasir, type PromoKasir } from "@kakarut/shared";

type Masuk = Parameters<typeof hitungAturanKasir>[0];

let benih = 20261211;
const acak = () => {
  benih = (benih * 1103515245 + 12345) % 2147483648;
  return benih / 2147483648;
};
const pilih = <T,>(xs: readonly T[]): T => xs[Math.floor(acak() * xs.length)];

const MENU = ["a", "b", "c"] as const;
const JAM = ["00:00", "01:59", "02:00", "09:10", "09:11", "09:12", "09:13", "11:59", "12:00", "21:59", "22:00", "23:59"];

let nomor = 0;
function promo(p: Partial<PromoKasir> & Pick<PromoKasir, "jenis">): PromoKasir {
  nomor += 1;
  return {
    id: `00000000-0000-4000-8000-${String(nomor).padStart(12, "0")}`,
    nama: `Promo ${nomor}`,
    aktif: true,
    menu_id: null,
    branch_id: null,
    persen: 10,
    mulai: "00:00",
    selesai: "00:00",
    beli: 2,
    gratis: 1,
    kode: "",
    kuota: null,
    ...p,
  } as PromoKasir;
}

function aturan(p: PromoKasir[], extra: Partial<AturanKasir> = {}): AturanKasir {
  return {
    harga: {},
    komisi: {},
    service_persen: 0,
    service_kena_pb1: false,
    rupiah_per_poin: 0,
    nilai_poin: 0,
    promo: p,
    ...extra,
  };
}

const kasus: Masuk[] = [];
const dasar = (a: AturanKasir, over: Partial<Masuk> = {}): Masuk => ({
  aturan: a,
  kanal: "toko",
  items: [{ menu: "a", qty: 1, harga: 10000, dineIn: true }],
  branch: "pusat",
  jam: "12:00",
  tanggal: "2026-12-11", // Jumat
  voucher: "",
  diskonManual: 0,
  poin: 0,
  pb1Persen: 0,
  member: false,
  ...over,
});

// ── Batas yang dipilih tangan ───────────────────────────────────────────────
const hh = promo({ jenis: "happy_hour", nama: "Happy Hour", persen: 50, mulai: "09:11", selesai: "09:13" });
for (const jam of ["09:10", "09:11", "09:12", "09:13"]) kasus.push(dasar(aturan([hh]), { jam }));
const malam = promo({ jenis: "happy_hour", nama: "Malam", persen: 10, mulai: "22:00", selesai: "02:00" });
for (const jam of ["21:59", "22:00", "00:00", "01:59", "02:00"]) kasus.push(dasar(aturan([malam]), { jam }));
const sehari = promo({ jenis: "happy_hour", nama: "Sehari", persen: 5, mulai: "08:00", selesai: "08:00" });
kasus.push(dasar(aturan([sehari]), { jam: "03:00" }));
// promo kembar: yang pertama menang
const k1 = promo({ jenis: "happy_hour", nama: "Kembar 1", persen: 30 });
const k2 = promo({ jenis: "happy_hour", nama: "Kembar 2", persen: 30 });
kasus.push(dasar(aturan([promo({ jenis: "happy_hour", nama: "Dua puluh", persen: 20 }), k1, k2])));
// beli 2 gratis 1 hanya untuk menu a, dicampur menu b
const bg = promo({ jenis: "beli_gratis", nama: "B2G1", menu_id: "a" });
kasus.push(
  dasar(aturan([bg]), {
    items: [
      { menu: "a", qty: 3, harga: 10000, dineIn: true },
      { menu: "b", qty: 1, harga: 8000, dineIn: true },
    ],
  }),
);
// manual seri & manual menang
kasus.push(dasar(aturan([k1]), { diskonManual: 3000 }));
kasus.push(dasar(aturan([k1]), { diskonManual: 2999 }));
kasus.push(dasar(aturan([k1]), { diskonManual: 15000 }));
// voucher: huruf besar-kecil & spasi
// Bukan literal `kode: "…"` — `acuan-status-mobile` memindai pola itu sebagai kode galat server.
const KODE_VOUCHER = "REG20";
const v = promo({ jenis: "voucher", nama: "Voucher", kode: KODE_VOUCHER, persen: 20 });
for (const voucher of ["", "reg20", " REG20 ", "REG2"]) kasus.push(dasar(aturan([v]), { voucher }));
// cabang lain & nonaktif
kasus.push(dasar(aturan([promo({ jenis: "happy_hour", branch_id: "lain", persen: 40 })])));
kasus.push(dasar(aturan([promo({ jenis: "happy_hour", aktif: false, persen: 40 })])));

// jadwal hari & tanggal; Jumat 2026-12-11, Sabtu 2026-12-12
const jumatMalam = promo({ jenis: "happy_hour", nama: "Jumat malam", persen: 20, mulai: "22:00", selesai: "02:00", hari: [5] });
for (const [tanggal, jam] of [["2026-12-11", "22:00"], ["2026-12-12", "01:59"], ["2026-12-12", "22:00"], ["2026-12-11", "01:00"]])
  kasus.push(dasar(aturan([jumatMalam]), { tanggal, jam }));
const hariKerja = promo({ jenis: "happy_hour", nama: "Hari kerja", persen: 10, hari: [1, 2, 3, 4, 5] });
for (const tanggal of ["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"]) kasus.push(dasar(aturan([hariKerja]), { tanggal }));
const desember = promo({ jenis: "beli_gratis", nama: "Desember", tanggal_mulai: "2026-12-01", tanggal_selesai: "2026-12-31" });
for (const tanggal of ["2026-11-30", "2026-12-01", "2026-12-31", "2027-01-01"])
  kasus.push(dasar(aturan([desember]), { tanggal, items: [{ menu: "a", qty: 3, harga: 10000, dineIn: true }] }));
const tokoSaja = promo({ jenis: "happy_hour", nama: "Toko saja", persen: 15, kanal: ["toko"] });
for (const kanal of ["toko", "gofood", "grabfood"] as const) kasus.push(dasar(aturan([tokoSaja]), { kanal }));
// ── Sasaran member: level ke atas, semua member, ulang tahun ────────────────
// Urutan simpan sengaja TIDAK urut ambang, dan dua level berambang sama
// (seri diputus urutan simpan) — keduanya harus dibaca sama oleh HP.
const LEVEL = [
  { id: "00000000-0000-4000-9000-000000000003", nama: "Gold", min_belanja: 2000000 },
  { id: "00000000-0000-4000-9000-000000000001", nama: "Silver", min_belanja: 500000 },
  { id: "00000000-0000-4000-9000-000000000002", nama: "Perak", min_belanja: 500000 },
  { id: "00000000-0000-4000-9000-000000000004", nama: "Platinum", min_belanja: 10000000 },
];
const ID_LEVEL = [...LEVEL.map((l) => l.id), "00000000-0000-4000-9000-0000000000ff"];
{
  const gold = promo({ jenis: "happy_hour", nama: "Gold 20", persen: 20, sasaran: "level", level_id: LEVEL[0].id });
  const member = promo({ jenis: "happy_hour", nama: "Member 5", persen: 5, sasaran: "member" });
  const ultah = promo({ jenis: "happy_hour", nama: "Ultah 30", persen: 30, ulang_tahun: true });
  const a = aturan([gold, member, ultah], { level_member: LEVEL });
  for (const level of [null, ...ID_LEVEL]) {
    for (const ulangTahun of [false, true]) {
      kasus.push(dasar(a, { member: true, level, ulangTahun }));
    }
  }
  kasus.push(dasar(a, { member: false, level: LEVEL[3].id, ulangTahun: true }));
  // Promo menunjuk level yang sudah tak ada di aturan → tak pernah berlaku.
  kasus.push(dasar(aturan([promo({ jenis: "happy_hour", persen: 50, sasaran: "level", level_id: ID_LEVEL[4] })],
    { level_member: LEVEL }), { member: true, level: LEVEL[3].id }));
  // Perak (disimpan sesudah Silver, ambang sama) berperingkat di atas Silver.
  const perak = promo({ jenis: "happy_hour", nama: "Perak", persen: 15, sasaran: "level", level_id: LEVEL[2].id });
  for (const level of [LEVEL[1].id, LEVEL[2].id]) {
    kasus.push(dasar(aturan([perak], { level_member: LEVEL }), { member: true, level }));
  }
}

// ── Kombinasi acak ber-benih tetap ──────────────────────────────────────────
for (let n = 0; n < 400; n++) {
  const daftar: PromoKasir[] = [];
  const banyak = pilih([0, 1, 1, 2, 3]);
  for (let i = 0; i < banyak; i++) {
    const jenis = pilih(["happy_hour", "beli_gratis", "voucher"] as const);
    daftar.push(
      promo({
        jenis,
        aktif: acak() > 0.1,
        menu_id: pilih([null, null, "a", "b"]),
        branch_id: pilih([null, null, "pusat", "lain"]),
        persen: pilih([5, 10, 12.5, 20, 33, 50, 100]),
        mulai: pilih(JAM),
        selesai: pilih(JAM),
        beli: pilih([1, 2, 3]),
        gratis: pilih([1, 1, 2]),
        kode: jenis === "voucher" ? pilih(["HEMAT", "Reg20"]) : "",
        hari: pilih<number[] | null>([null, null, null, [], [5], [6, 7], [1, 2, 3, 4, 5]]),
        tanggal_mulai: pilih<string | null>([null, null, null, "2026-12-10", "2026-12-12"]),
        tanggal_selesai: pilih<string | null>([null, null, null, "2026-12-11", "2026-12-31"]),
        kanal: pilih<PromoKasir["kanal"]>([null, null, null, [], ["toko"], ["gofood", "grabfood"]]),
        sasaran: pilih(["semua", "semua", "member", "level"] as const),
        level_id: pilih(ID_LEVEL),
        ulang_tahun: acak() > 0.8,
      }),
    );
  }
  const items = Array.from({ length: pilih([1, 2, 3, 4]) }, () => ({
    menu: pilih(MENU),
    qty: pilih([1, 1, 2, 3, 4, 6, 1.5]),
    harga: pilih([1000, 8000, 9999, 10000, 12345, 25000, 33333]),
    dineIn: acak() > 0.4,
  }));
  kasus.push({
    aturan: aturan(daftar, {
      service_persen: pilih([0, 0, 5, 10, 7.5]),
      service_kena_pb1: acak() > 0.5,
      rupiah_per_poin: pilih([0, 10000, 3333]),
      nilai_poin: pilih([0, 1000, 500]),
      level_member: LEVEL,
    }),
    kanal: pilih(["toko", "toko", "gofood"] as const),
    items,
    branch: "pusat",
    jam: pilih(JAM),
    tanggal: pilih(["2026-12-11", "2026-12-12", "2026-12-13", "2027-01-01"]),
    voucher: pilih(["", "", "hemat", "REG20", "x"]),
    diskonManual: pilih([0, 0, 0, 1000, 5000, 12345, 50000]),
    poin: pilih([0, 0, 1, 3, 100]),
    pb1Persen: pilih([0, 10, 11, 12.34]),
    member: acak() > 0.5,
    level: pilih([null, ...ID_LEVEL]),
    ulangTahun: acak() > 0.5,
  });
}

/*
 * ── MATA UANG BERPECAHAN (riyal, pecahan 2) ─────────────────────────────────
 *
 * DITAMBAHKAN SESUDAH seluruh kasus rupiah, dari benih yang sama yang terus
 * berjalan: baris-baris rupiah di berkas keluaran tak bergeser satu pun.
 * Harga berpecahan dua desimal, tarif VAT 15%, dan `pecahan: 2` ikut tertulis
 * di `masuk` supaya uji Dart mengopernya ke `hitungPosHP`.
 */
const sar = (a: AturanKasir, over: Partial<Masuk> = {}): Masuk =>
  dasar(a, { items: [{ menu: "a", qty: 1, harga: 12.5, dineIn: true }], pb1Persen: 15, pecahan: 2, ...over });
// titik tengah: 12,50 × 15% = 1,875 → 1,88
kasus.push(sar(aturan([])));
// titik tengah yang TERGELINCIR di floating point: 1,50 × 15% = 0,225 → 0,23
// (`1.5 * 0.15` = 0,22499999999999998 → 0,22 bila dihitung dengan rumus rupiah)
kasus.push(sar(aturan([]), { items: [{ menu: "a", qty: 1, harga: 1.5, dineIn: true }] }));
// promo persen di atas harga berpecahan, lalu VAT atas sisanya
kasus.push(sar(aturan([promo({ jenis: "happy_hour", nama: "SAR 12,5%", persen: 12.5 })])));
// service 7,5% kena VAT & tidak
kasus.push(sar(aturan([], { service_persen: 7.5, service_kena_pb1: true })));
kasus.push(sar(aturan([], { service_persen: 7.5, service_kena_pb1: false })));
// diskon manual berhalalah mengalahkan promo
kasus.push(sar(aturan([promo({ jenis: "happy_hour", nama: "SAR 10%", persen: 10 })]), { diskonManual: 1.26 }));
kasus.push(sar(aturan([promo({ jenis: "happy_hour", nama: "SAR 10%", persen: 10 })]), { diskonManual: 1.24 }));
// poin bernilai pecahan riyal
kasus.push(sar(aturan([], { nilai_poin: 0.25, rupiah_per_poin: 10 }), { poin: 3, member: true }));

for (let n = 0; n < 300; n++) {
  const daftar: PromoKasir[] = [];
  const banyak = pilih([0, 1, 1, 2, 3]);
  for (let i = 0; i < banyak; i++) {
    const jenis = pilih(["happy_hour", "beli_gratis", "voucher"] as const);
    daftar.push(
      promo({
        jenis,
        aktif: acak() > 0.1,
        menu_id: pilih([null, null, "a", "b"]),
        branch_id: pilih([null, null, "pusat", "lain"]),
        persen: pilih([5, 10, 12.5, 15, 33, 50, 100]),
        mulai: pilih(JAM),
        selesai: pilih(JAM),
        beli: pilih([1, 2, 3]),
        gratis: pilih([1, 1, 2]),
        kode: jenis === "voucher" ? pilih(["HEMAT", "Reg20"]) : "",
      }),
    );
  }
  const items = Array.from({ length: pilih([1, 2, 3, 4]) }, () => ({
    menu: pilih(MENU),
    qty: pilih([1, 1, 2, 3, 4, 6, 1.5]),
    harga: pilih([0.5, 1.5, 3.75, 9.99, 12.35, 12.5, 17.25, 33.33, 125]),
    dineIn: acak() > 0.4,
  }));
  kasus.push({
    aturan: aturan(daftar, {
      service_persen: pilih([0, 0, 5, 10, 7.5]),
      service_kena_pb1: acak() > 0.5,
      rupiah_per_poin: pilih([0, 10, 3.33]),
      nilai_poin: pilih([0, 1, 0.25]),
    }),
    kanal: pilih(["toko", "toko", "gofood"] as const),
    items,
    branch: "pusat",
    jam: pilih(JAM),
    voucher: pilih(["", "", "hemat", "REG20", "x"]),
    diskonManual: pilih([0, 0, 0, 0.5, 1.25, 12.34, 500]),
    poin: pilih([0, 0, 1, 3, 100]),
    pb1Persen: pilih([0, 5, 15, 12.34]),
    member: acak() > 0.5,
    pecahan: 2,
    tanggal: "2026-12-01",
  });
}

const keluar = kasus.map((m) => {
  // Diskon manual selalu dipotong ke [0, subtotal] sebelum sampai ke sini
  // (`createSale`, layar bayar web & HP) — kasus di luarnya tak pernah terjadi.
  // Rupiah dibulatkan ke bilangan bulat seperti semula; riyal ke dua desimal.
  const subtotal = m.items.reduce((a, it) => a + Math.round(it.harga * it.qty * 100) / 100, 0);
  const batas = m.pecahan ? Math.round(subtotal * 100) / 100 : Math.round(subtotal);
  const masuk = { ...m, diskonManual: Math.min(m.diskonManual, batas) };
  const h = hitungAturanKasir(masuk);
  return JSON.stringify({
    masuk,
    keluar: {
      diskon: h.diskon,
      promo: h.promoNominal,
      promo_nama: h.promo?.nama ?? null,
      tebus: h.tebus,
      service: h.service,
      dasar_service: h.dasarService,
      pb1: h.pb1,
      total: h.total,
      poin_diperoleh: h.diperoleh,
    },
  });
});
process.stdout.write(keluar.join("\n") + "\n");
