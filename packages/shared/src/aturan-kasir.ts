import { qtyDitagih } from "./refund";
import { hitungPb1 } from "./hpp";
import { persenUang } from "./negara";
import type { AturanKasir, KanalJual, LevelMember, PosBaris, PromoKasir } from "./types";

export const KANAL_JUAL = ["toko", "gofood", "grabfood", "shopeefood"] as const;
export const ATURAN_AWAL: AturanKasir = {
  harga: {},
  komisi: {},
  service_persen: 0,
  service_kena_pb1: false,
  rupiah_per_poin: 0,
  nilai_poin: 0,
  promo: [],
};
export function aturanUntukCabang(aturan: AturanKasir, branchId: string): AturanKasir {
  return aturan.cabang_aktif && !aturan.cabang_aktif.includes(branchId) ? ATURAN_AWAL : aturan;
}

export const sen = (n: number) => Math.round(n * 100) / 100;
/**
 * `persen`% dari `nilai`, dibulatkan ke pecahan mata uang. Pecahan 0 memakai
 * rumus rupiah yang lama tanpa perubahan satu karakter pun.
 */
const persenBulat = (nilai: number, persen: number, pecahan: number) =>
  pecahan > 0 ? persenUang(nilai, persen, pecahan) : Math.round((nilai * persen) / 100);

export function batasDiskonRupiah(subtotal: number, persen: number, pecahan = 0) {
  return Math.min(subtotal, persenBulat(subtotal, persen, pecahan));
}

export function diskonPerluPin(
  manual: number,
  subtotal: number,
  maksPersen: number,
  persen: number | null,
  pecahan = 0,
) {
  return (
    manual > 0 &&
    (manual > batasDiskonRupiah(subtotal, maksPersen, pecahan) || (persen !== null && persen > maksPersen))
  );
}

export function hargaKanal(aturan: AturanKasir, kanal: KanalJual, menu: string, harga: number) {
  return kanal === "toko" ? harga : (aturan.harga[kanal]?.[menu] ?? harga);
}
interface Item {
  menu: string;
  qty: number;
  harga: number;
  dineIn: boolean;
}

/** Bagikan rupiah sampai sen terakhir dengan pembulatan kumulatif. */
function bagi(total: number, bobot: number[]) {
  const sum = bobot.reduce((a, b) => a + b, 0);
  let kumulatif = 0,
    lalu = 0;
  return bobot.map((n) => {
    kumulatif += n;
    const sampai = sum > 0 ? Math.round((total * 100 * kumulatif) / sum) : 0;
    const nilai = (sampai - lalu) / 100;
    lalu = sampai;
    return nilai;
  });
}

/** Hari ISO (1 = Senin … 7 = Minggu) dari tanggal "YYYY-MM-DD". */
export function hariIso(tanggal: string): number {
  const w = new Date(`${tanggal}T00:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
}
function geserTanggal(tanggal: string, hari: number): string {
  const d = new Date(`${tanggal}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + hari);
  return d.toISOString().slice(0, 10);
}
/**
 * Jadwal hari & tanggal. Bagian sesudah tengah malam dari happy hour lintas
 * malam (22:00–02:00, jam 01:00) dihitung milik tanggal MULAINYA — promo
 * "Jumat malam" tetap berlaku Sabtu 01:00, dan tidak berlaku Jumat 01:00.
 */
export function jadwalPromoBerlaku(p: PromoKasir, jam: string, tanggal: string): boolean {
  if (!p.hari?.length && !p.tanggal_mulai && !p.tanggal_selesai) return true;
  const lintas = p.jenis === "happy_hour" && p.mulai > p.selesai && jam < p.selesai;
  const t = lintas ? geserTanggal(tanggal, -1) : tanggal;
  if (p.hari?.length && !p.hari.includes(hariIso(t))) return false;
  if (p.tanggal_mulai && t < p.tanggal_mulai) return false;
  if (p.tanggal_selesai && t > p.tanggal_selesai) return false;
  return true;
}

/** Peringkat level: urut `min_belanja` naik, seri diputus urutan simpan. -1 = tak dikenal. */
function peringkat(levels: LevelMember[], id: string | null | undefined) {
  if (!id) return -1;
  const urut = levels.map((l, i) => ({ l, i })).sort((a, b) => a.l.min_belanja - b.l.min_belanja || a.i - b.i);
  return urut.findIndex((x) => x.l.id === id);
}

/** Level otomatis dari belanja 12 bulan: level tertinggi yang ambangnya terlampaui. */
export function levelDariBelanja(levels: LevelMember[], belanja: number): LevelMember | null {
  let hasil: LevelMember | null = null;
  for (const l of levels) {
    if (belanja >= l.min_belanja && (!hasil || peringkat(levels, l.id) > peringkat(levels, hasil.id))) hasil = l;
  }
  return hasil;
}

/** Promo yang hasilnya bergantung pada status member (wajib online). */
export function promoUntukMember(p: PromoKasir) {
  return (p.sasaran ?? "semua") !== "semua" || p.ulang_tahun === true;
}

export interface PelakuPromo {
  member: boolean;
  level: string | null;
  ulangTahun: boolean;
}

function sasaranCocok(p: PromoKasir, levels: LevelMember[], siapa: PelakuPromo) {
  const sasaran = p.sasaran ?? "semua";
  if (sasaran !== "semua" && !siapa.member) return false;
  if (sasaran === "level") {
    const minimal = peringkat(levels, p.level_id);
    const punya = peringkat(levels, siapa.level);
    if (minimal < 0 || punya < minimal) return false;
  }
  return !p.ulang_tahun || (siapa.member && siapa.ulangTahun);
}

function nilaiPromo(
  p: PromoKasir,
  items: Item[],
  branch: string,
  jam: string,
  voucher: string,
  tanggal: string,
  kanal: KanalJual,
  levels: LevelMember[],
  siapa: PelakuPromo,
  pecahan: number,
) {
  const kosong = items.map(() => 0);
  if (!p.aktif || (p.branch_id && p.branch_id !== branch)) return kosong;
  if (p.kanal?.length && !p.kanal.includes(kanal)) return kosong;
  if (!jadwalPromoBerlaku(p, jam, tanggal)) return kosong;
  if (!sasaranCocok(p, levels, siapa)) return kosong;
  if (p.jenis === "voucher" && p.kode.toUpperCase() !== voucher.trim().toUpperCase()) return kosong;
  if (p.jenis === "happy_hour") {
    const aktif = p.mulai < p.selesai ? jam >= p.mulai && jam < p.selesai : jam >= p.mulai || jam < p.selesai;
    if (!aktif) return kosong;
  }
  const bobot = items.map((it) => (!p.menu_id || it.menu === p.menu_id ? sen(it.harga * it.qty) : 0));
  if (p.jenis !== "beli_gratis") {
    return bagi(persenBulat(bobot.reduce((a, b) => a + b, 0), p.persen, pecahan), bobot).map((n, i) =>
      Math.min(n, bobot[i]),
    );
  }
  // Jumlah hadiah ditentukan per menu, termasuk jika add-on membagi menu ke beberapa baris.
  const menus = new Set(items.filter((_, i) => bobot[i] > 0).map((it) => it.menu));
  for (const menu of menus) {
    const baris = items
      .map((it, i) => ({ it, i }))
      .filter((x) => x.it.menu === menu)
      .sort((a, b) => a.it.harga - b.it.harga);
    const qty = baris.reduce((sum, x) => sum + x.it.qty, 0);
    let gratis = Math.floor(qty / (p.beli + p.gratis)) * p.gratis;
    for (const { it, i } of baris) {
      const ambil = Math.min(gratis, it.qty);
      kosong[i] = sen(ambil * it.harga);
      gratis -= ambil;
    }
  }
  return kosong;
}

export function hitungAturanKasir(opts: {
  aturan: AturanKasir;
  kanal: KanalJual;
  items: Item[];
  branch: string;
  jam: string;
  /** tanggal transaksi di zona perusahaan, "YYYY-MM-DD" — untuk jadwal hari/tanggal promo */
  tanggal: string;
  voucher: string;
  diskonManual: number;
  poin: number;
  pb1Persen: number;
  member: boolean;
  /** Level member saat ini (id `level_member`); tak ada = tanpa level. */
  level?: string | null;
  /** Member sedang di bulan lahirnya dan belum memakai promo ulang tahun tahun ini. */
  ulangTahun?: boolean;
  /** angka di belakang koma mata uang perusahaan (`profilNegara`); bawaan 0 = rupiah */
  pecahan?: number;
}) {
  const { aturan, items } = opts;
  const pecahan = opts.pecahan ?? 0;
  const kotor = items.map((it) => sen(it.harga * it.qty));
  const jumlah = (xs: number[]) => sen(xs.reduce((a, b) => a + b, 0));
  let terbaik: PromoKasir | undefined;
  let potongan = kotor.map(() => 0);
  for (const aturanPromo of aturan.promo) {
    const nominal = nilaiPromo(aturanPromo, items, opts.branch, opts.jam, opts.voucher, opts.tanggal, opts.kanal, aturan.level_member ?? [], {
      member: opts.member,
      level: opts.level ?? null,
      ulangTahun: opts.ulangTahun ?? false,
    }, pecahan);
    if (jumlah(nominal) > jumlah(potongan)) {
      terbaik = aturanPromo;
      potongan = nominal;
    }
  }
  // Diskon manual dan promo bersaing untuk satu potongan. Jika seri, pertahankan alasan diskon manual.
  if (opts.diskonManual >= jumlah(potongan)) {
    terbaik = undefined;
    potongan = bagi(opts.diskonManual, kotor);
  }
  const net = kotor.map((n, i) => sen(n - potongan[i]));
  const tebus = bagi(Math.min(jumlah(net), opts.poin * aturan.nilai_poin), net);
  const bersih = net.map((n, i) => sen(n - tebus[i]));
  const dasarService = bersih.map((n, i) => (items[i].dineIn ? n : 0));
  const service = bagi(persenBulat(jumlah(dasarService), aturan.service_persen, pecahan), dasarService);
  const dasarPb1 = bersih.map((n, i) => n + (aturan.service_kena_pb1 ? service[i] : 0));
  const pb1 = bagi(hitungPb1(jumlah(dasarPb1), opts.pb1Persen, pecahan), dasarPb1);
  const tarifKomisi = opts.kanal === "toko" ? 0 : (aturan.komisi[opts.kanal] ?? 0);
  const baris: PosBaris[] = kotor.map((_, i) => ({
    dasar_service: dasarService[i],
    diskon: sen(potongan[i] + tebus[i]),
    promo: terbaik ? potongan[i] : 0,
    tebus: tebus[i],
    service: service[i],
    pb1: pb1[i],
  }));
  const dasar = jumlah(bersih);
  return {
    baris,
    promo: terbaik,
    dasar,
    dasarService: jumlah(dasarService),
    diskon: sen(jumlah(potongan) + jumlah(tebus)),
    service: jumlah(service),
    pb1: jumlah(pb1),
    total: sen(dasar + jumlah(service) + jumlah(pb1)),
    komisi: persenBulat(dasar, tarifKomisi, pecahan),
    tarifKomisi,
    tebus: jumlah(tebus),
    promoNominal: terbaik ? jumlah(potongan) : 0,
    diperoleh: opts.member && aturan.rupiah_per_poin > 0 ? Math.floor(dasar / aturan.rupiah_per_poin) : 0,
  };
}

export function sisaPos(baris: { hargaSatuan: number; qty: number; qtyRefund: number; pos: PosBaris }[]) {
  let dasarService = 0,
    subtotal = 0,
    diskon = 0,
    service = 0,
    pb1 = 0,
    tebus = 0,
    promo = 0;
  for (const b of baris) {
    const qty = qtyDitagih(b);
    const sisa = (n: number) => sen((n * qty) / b.qty);
    subtotal += sen(b.hargaSatuan * qty);
    diskon += sisa(b.pos.diskon);
    service += sisa(b.pos.service);
    pb1 += sisa(b.pos.pb1);
    dasarService += sisa(b.pos.dasar_service ?? 0);
    tebus += sisa(b.pos.tebus);
    promo += sisa(b.pos.promo);
  }
  return {
    dasarService: sen(dasarService),
    dasar: sen(subtotal - diskon),
    subtotal: sen(subtotal),
    diskon: sen(diskon),
    service: sen(service),
    pb1: sen(pb1),
    tebus: sen(tebus),
    promo: sen(promo),
    total: sen(subtotal - diskon + service + pb1),
  };
}
