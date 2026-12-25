import { keSkalaKolom, SKALA_QTY_BARIS_KOLOM } from "./skala";
import type { JenisMenu, PesananItemRow, PesananRow, PesananStatus } from "./types";

/**
 * SATU-SATUNYA definisi "status ini adalah BATAL".
 *
 * Berlaku untuk status BARIS maupun status KARTU — keduanya `PesananStatus`,
 * dan keduanya menjawab pertanyaan yang sama.
 *
 * Aturannya sudah ditulis panjang di `open-bill/routes.ts`, tepat di atas
 * penyaring bon: *"Di slip, membawa baris batal berarti menyuruh dapur
 * memasaknya lagi. Di sini artinya MENAGIH TAMU untuk makanan yang tak pernah
 * datang. Pembatalan biasanya terjadi karena bahannya habis, jadi tamunya
 * justru orang yang sudah dikecewakan sekali."*
 *
 * Aturan itu lalu ditulis ULANG di empat tempat — slip dapur, bon tagihan,
 * keranjang kasir web, keranjang ponsel — dan TIDAK ditulis di pintu yang
 * benar-benar mengambil uangnya. Terukur lewat HTTP: bon Rp1.000, penjualan
 * yang terbit Rp6.000, dan stok bahan baris yang dibatalkan tetap terpotong.
 */
export function dibatalkanDapur(status: string | null | undefined): boolean {
  return status === "batal";
}

/**
 * Baris yang BOLEH ditagih. Bentuk barisnya berbeda-beda antar pemanggil
 * (`pesanan_status` di DTO server, `pesananStatus` di keranjang web), jadi
 * status diambil lewat pengakses — yang disatukan aturannya, bukan bentuknya.
 */
export function barisDitagih<T>(
  items: readonly T[],
  status: (item: T) => string | null | undefined,
): T[] {
  return items.filter((it) => !dibatalkanDapur(status(it)));
}

/**
 * Porsi berikutnya boleh menumpang di baris berstatus ini?
 *
 * Satu baris punya satu status. Yang menumpang di baris `selesai` ikut tercatat
 * selesai: tamunya ditagih, dapurnya tak pernah tahu harus membuatnya. Yang
 * menumpang di baris `batal` tak dimasak dan tak ditagih (UAT 2026-12-24,
 * temuan 6). Kosong = belum pernah sampai ke dapur.
 */
export function bisaDitambah(status: string | null | undefined): boolean {
  return status == null || status === "dikerjakan";
}

/**
 * Porsi dalam satu kiriman yang sebenarnya PESANAN BARU: lebihnya dari yang
 * tersimpan, pada baris yang sudah ditutup dapur. Kuncinya kunci pemanggil.
 *
 * Dihitung per baris tersimpan melintasi semua kirimannya, urut. Satu baris bisa
 * dipecah ke beberapa item ("satu dibungkus") tanpa ada porsi yang bertambah.
 */
export function porsiPesananBaru<K>(
  tersimpan: Iterable<{ id: string; qty: number; status: string | null | undefined }>,
  kiriman: Iterable<{ kunci: K; asal: string; qty: number }>,
): Map<K, number> {
  const sisa = new Map<string, number>();
  for (const b of tersimpan) if (!bisaDitambah(b.status)) sisa.set(b.id, b.qty);
  const baru = new Map<K, number>();
  for (const { kunci, asal, qty } of kiriman) {
    const jatah = sisa.get(asal);
    if (jatah === undefined) continue;
    sisa.set(asal, Math.max(0, jatah - qty));
    if (qty - jatah > 1e-9) baru.set(kunci, qty - jatah);
  }
  return baru;
}

/**
 * Kenali porsi yang dipisah dapur dalam kiriman layar yang belum mengetahuinya.
 *
 * Selesai di papan hanya menutup porsi yang tampil di sana; sisanya menjadi
 * baris sendiri (`sisaDariId`). Layar kasir yang dibuka sebelumnya masih
 * menyebut baris asalnya untuk semuanya, jadi sisa itu tampak seperti baris yang
 * dibuang. Porsinya diambilkan dari kiriman baris asal, dan hanya bila cukup:
 * yang kurang dibiarkan, supaya ditolak pemanggilnya seperti pengurangan biasa.
 */
export function sertakanSisaPorsi<T extends { qty: number }>(
  kiriman: readonly T[],
  tersimpan: readonly { id: string; qty: number; sisaDariId: string | null }[],
  cara: {
    /** Baris tersimpan yang disebut item ini. */
    asal: (item: T) => string | null | undefined;
    /** Item yang mewakili barisnya, bukan pecahannya: diambil paling akhir, jadi tak pernah habis. */
    utama?: (item: T) => boolean;
    /** Item ini, kini untuk baris `id`; `pertama` = yang pertama menyebutnya. */
    atasNama: (item: T, id: string, pertama: boolean) => T;
  },
): T[] {
  const disebut = new Set(kiriman.map(cara.asal));
  const baris = new Map(tersimpan.map((b) => [b.id, b]));
  const hasil = [...kiriman];
  for (const sisa of tersimpan) {
    if (disebut.has(sisa.id)) continue;
    // Dipisah lebih dari sekali: naik sampai baris yang dikenal layarnya.
    let asal = baris.get(sisa.sisaDariId ?? "");
    while (asal && !disebut.has(asal.id)) asal = baris.get(asal.sisaDariId ?? "");
    if (!asal) continue;
    const { id, qty } = asal;
    const milik = hasil.filter((it) => cara.asal(it) === id);
    if (milik.reduce((n, it) => n + it.qty, 0) - qty < sisa.qty - 1e-9) continue;
    const pecahan = milik.filter((it) => !cara.utama?.(it)).reverse();
    let kurang = sisa.qty;
    for (const it of [...pecahan, ...milik.filter((x) => cara.utama?.(x))]) {
      if (kurang < 1e-9) break;
      const ambil = Math.min(kurang, it.qty);
      const tinggal = keSkalaKolom(it.qty - ambil, SKALA_QTY_BARIS_KOLOM);
      hasil.splice(
        hasil.indexOf(it),
        1,
        ...(tinggal > 0 ? [{ ...it, qty: tinggal }] : []),
        cara.atasNama({ ...it, qty: ambil }, sisa.id, kurang === sisa.qty),
      );
      kurang = keSkalaKolom(kurang - ambil, SKALA_QTY_BARIS_KOLOM);
    }
  }
  return hasil;
}

/**
 * Status KARTU diturunkan dari baris-barisnya, tidak pernah disimpan.
 *
 * `batal` hanya bila SEMUA baris batal — satu porsi yang masih dimasak membuat
 * pesanan ini belum batal. `selesai` bila tak ada lagi yang `dikerjakan`, jadi
 * pesanan yang separuh batal separuh matang tetap lepas dari kolom dapur.
 */
export function turunkanStatusPesanan(
  items: { status: PesananStatus }[],
): PesananStatus {
  if (items.length === 0) return "dikerjakan";
  if (items.every((i) => dibatalkanDapur(i.status))) return "batal";
  if (items.every((i) => i.status !== "dikerjakan")) return "selesai";
  return "dikerjakan";
}

/**
 * Penanda penyajian sebuah baris penjualan SAAT DIBUAT.
 *
 * Dua sumber, dan yang menang adalah sinyal EKSPLISIT mana pun yang ada:
 * penanda 🥡 yang sudah ditekan dapur pada baris open bill asalnya, atau baris
 * yang memang dibukukan bukan dine-in. Karena itu OR, bukan salah satunya saja:
 * tanpa mewarisi tanda dapur, penanda pada bill yang belum dibayar hilang tepat
 * di titik pembayaran — dus yang sudah diambil dari rak tak pernah masuk HPP
 * maupun `sale_consumptions`.
 *
 * AKIBAT YANG MUDAH TERLEWAT, dan sudah pernah melahirkan bug: sebuah baris
 * BISA lahir dengan `sajian_takeaway === is_dine_in`. Dapur menandai 🥡 pada
 * bill di meja dine-in, kasir menagihnya tanpa `dine_in_override` → baris lahir
 * `is_dine_in: true` **dan** `sajian_takeaway: true`. Kesamaan itu karena itu
 * BUKAN bukti ada yang membaliknya sesudah transaksi ditutup — lihat
 * `sajianBedaDariNota`.
 */
export function penandaSajian(p: {
  /** `sajian_takeaway` baris open bill asalnya — hanya ada bila baris ini dari bill. */
  warisTakeaway?: boolean | null;
  /** `is_dine_in` baris ini: fakta pembukuan, bukan cara penyajiannya. */
  dineIn: boolean;
}): boolean {
  return (p.warisTakeaway ?? false) || !p.dineIn;
}

/**
 * Apakah ADA baris yang penyajiannya berbeda dari pembukuan barisnya sendiri?
 *
 * `is_dine_in` adalah fakta pembukuan (di mana pesanan ini dimakan — dasar
 * pemisahan omzet dan label meja pada nota). `sajian_takeaway` adalah cara ia
 * benar-benar disajikan, dan sejak tombol 🥡 memindahkan uang, ia juga BASIS
 * BIAYA. Baris yang keduanya SAMA berarti nota dan piring bercerita beda:
 * dine-in yang dibungkus, atau bawa pulang yang berakhir di piring.
 *
 * Dibatasi ke pesanan yang SUDAH DIBAYAR bukan karena bedanya baru muncul di
 * sana, tapi karena di sanalah bedanya sudah jadi angka — kemasannya sudah
 * masuk HPP dan sudah keluar dari stok.
 *
 * TIGA HAL yang gampang salah, dan ketiganya pernah salah di sini:
 *
 * 1. Jangan pakai `sajian_takeaway` KARTU. Itu `items.every(…)` — "semua baris
 *    bawa pulang" — jadi pesanan dine-in yang cuma SEBAGIAN dibungkus tetap
 *    beragregat false, `false === true` tak pernah cocok, dan kartunya diam
 *    meski uang sudah berpindah. Arah sebaliknya kebetulan tertangkap, dan
 *    ketimpangan itulah yang membuatnya terbaca benar sekilas.
 *
 * 2. Jangan bandingkan baris dengan `is_dine_in` KARTU. Kasir boleh menandai
 *    satu porsi dibungkus di meja yang makan di tempat (`dine_in_override`),
 *    dan baris itu memang lahir `is_dine_in` false di penjualan yang
 *    `is_dine_in`-nya true. Membandingkannya dengan penanda kartu menuduhnya
 *    berubah padahal kasir sendiri yang menetapkannya sebelum uang diterima.
 *
 * 3. JANGAN MENYEBUTNYA "DIUBAH SETELAH TRANSAKSI". Itu nama lama fungsi ini
 *    dan bunyi lama badge-nya, dan datanya tak pernah bisa membuktikannya:
 *    `penandaSajian` MEWARISI tanda 🥡 dapur dari baris open bill, jadi baris
 *    dine-in bisa LAHIR `sajian_takeaway: true` — persis alur yang paling
 *    sering dipakai. Papan lalu menuduh "diubah setelah transaksi" pada pesanan
 *    yang tak pernah disentuh sesudah dibayar, dan tuduhan yang salah sesering
 *    itu ikut menenggelamkan tuduhan yang benar.
 */
export function sajianBedaDariNota(
  p: Pick<PesananRow, "dibayar" | "items">,
): boolean {
  return (
    p.dibayar && p.items.some((it) => it.sajian_takeaway === it.is_dine_in)
  );
}

/**
 * Lama pengerjaan SATU baris, dalam detik — `null` bila belum ada hasilnya.
 *
 * `null`, bukan 0, untuk tiga keadaan yang berbeda tapi sama-sama "tak ada
 * angkanya": baris masih dikerjakan, baris dibatalkan (tak ada pekerjaan yang
 * rampung), dan baris yang statusnya `selesai` tapi tak berwaktu (data dari
 * sebelum fitur ini ada). Nol berarti "keluar seketika" dan akan menarik turun
 * setiap rata-rata yang menyentuhnya.
 *
 * Dijepit di bawah pada 0: jam server yang pernah mundur tak boleh melahirkan
 * durasi negatif di laporan.
 */
export function durasiPesananDetik(b: {
  status: PesananStatus;
  masuk_pada: string;
  status_pada: string | null;
}): number | null {
  if (b.status !== "selesai" || !b.status_pada) return null;
  const mulai = Date.parse(b.masuk_pada);
  const selesai = Date.parse(b.status_pada);
  if (!Number.isFinite(mulai) || !Number.isFinite(selesai)) return null;
  return Math.max(0, Math.round((selesai - mulai) / 1000));
}

/** Bagian `PesananRow` yang seluruhnya turunan `items`. */
export type RingkasanPesanan = Pick<
  PesananRow,
  | "status"
  | "sajian_takeaway"
  | "item_selesai"
  | "item_batal"
  | "status_oleh"
  | "status_pada"
  | "durasi_detik"
>;

/**
 * Ringkasan kartu dari baris-barisnya.
 *
 * DIPAKAI DUA SISI: server saat menyusun `GET /api/pesanan`, dan web saat
 * memperbarui kartu secara optimistis sebelum jawaban server datang. Kalau
 * keduanya punya salinan sendiri, papan akan menampilkan kolom/badge yang
 * berbeda dari yang akan dikirim server — dan bedanya baru terlihat 15 detik
 * kemudian saat polling menimpanya. Satu implementasi, satu perilaku.
 */
export function ringkasPesanan(items: PesananItemRow[]): RingkasanPesanan {
  /*
   * PERBANDINGAN TEKS DI SINI AMAN — DAN DI CERMINAN DART-NYA TIDAK.
   *
   * `Date.prototype.toISOString()` SELALU menulis tiga digit pecahan, jadi
   * urutan teks = urutan waktu untuk setiap stempel yang lahir di JavaScript.
   * Server maupun web hanya menghasilkan stempel begitu.
   *
   * `DateTime.toIso8601String()` di Dart menulis TIGA digit bila mikrodetiknya
   * nol dan ENAM bila tidak — dan di ponsel kedua sumber itu BERCAMPUR dalam
   * satu daftar (stempel server + stempel optimistis lokal). `'…239Z'` vs
   * `'…239001Z'` lalu dibandingkan terbalik, karena `'0'` (48) < `'Z'` (90).
   *
   * Karena itu cerminan Dart fungsi ini memakai `bandingStempel` alih-alih
   * `compareTo`, dan BEDA ITU DISENGAJA. Menyamakannya "supaya rapi" akan
   * mengembalikan bug yang sudah tiga kali menggigit: urutan batch sinkron
   * (terukur 400 vs 201), pemilihan penyentuh terakhir, dan urutan kartu papan.
   */
  // "Terakhir disentuh" = perubahan baris paling baru pada kartu ini.
  let statusOleh: string | null = null;
  let statusPada: string | null = null;
  for (const it of items) {
    if (it.status_pada && (!statusPada || it.status_pada > statusPada)) {
      statusPada = it.status_pada;
      statusOleh = it.status_oleh;
    }
  }
  return {
    status: turunkanStatusPesanan(items),
    // Kartu "bawa pulang" hanya bila SELURUH barisnya begitu — satu piring yang
    // tetap di tempat sudah cukup membuat pesanan ini bukan pesanan bawa pulang.
    sajian_takeaway: items.length > 0 && items.every((i) => i.sajian_takeaway),
    item_selesai: items.filter((i) => i.status === "selesai").length,
    item_batal: items.filter((i) => dibatalkanDapur(i.status)).length,
    status_oleh: statusOleh,
    status_pada: statusPada,
    durasi_detik: durasiKartu(items),
  };
}

/**
 * Lama SELURUH kartu rampung, dalam detik — `null` selama belum rampung.
 *
 * Diukur dari baris paling AWAL masuk sampai baris paling AKHIR selesai, jadi
 * ia menjawab "berapa lama tamu menunggu sampai semuanya keluar". Bukan jumlah
 * durasi tiap baris: dapur mengerjakan beberapa sajian sekaligus, dan
 * menjumlahkannya melaporkan penantian yang tak pernah terjadi.
 *
 * Baris `batal` diabaikan sepenuhnya — ia tak menahan kartu jadi rampung, dan
 * tak ikut menentukan kapan mulai atau selesai. Kartu yang SELURUH barisnya
 * batal bernilai `null`: tak ada yang pernah dikerjakan.
 */
function durasiKartu(items: PesananItemRow[]): number | null {
  const hidup = items.filter((i) => !dibatalkanDapur(i.status));
  if (hidup.length === 0) return null;
  if (!hidup.every((i) => i.status === "selesai" && i.status_pada)) return null;
  let mulai = Infinity;
  let selesai = -Infinity;
  for (const i of hidup) {
    const m = Date.parse(i.masuk_pada);
    const s = Date.parse(i.status_pada!);
    if (!Number.isFinite(m) || !Number.isFinite(s)) return null;
    if (m < mulai) mulai = m;
    if (s > selesai) selesai = s;
  }
  return Math.max(0, Math.round((selesai - mulai) / 1000));
}

/**
 * Kunci urut papan: **yang terakhir diubah selalu di atas**.
 *
 * Bukan waktu pesanan masuk. Dapur menandai sajian sepanjang shift, dan kartu
 * yang baru disentuh adalah kartu yang sedang dikerjakan orang — itu yang harus
 * ada di depan mata, bukan yang kebetulan masuk paling akhir. Kartu yang belum
 * pernah disentuh jatuh ke waktu masuknya, jadi pesanan baru tetap muncul di
 * atas dan tak ada yang tenggelam.
 */
export function kunciUrutPesanan(
  p: Pick<PesananRow, "waktu" | "status_pada">,
): string {
  // Perbandingan teks aman di sini; cerminan Dart-nya WAJIB `bandingStempel`.
  // Alasannya di `ringkasPesanan` beberapa baris di atas.
  return p.status_pada && p.status_pada > p.waktu ? p.status_pada : p.waktu;
}

/** Urutkan papan di tempat baru (tidak mengubah array masukan). */
export function urutkanPesanan<
  T extends Pick<PesananRow, "waktu" | "status_pada">,
>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) =>
    kunciUrutPesanan(b).localeCompare(kunciUrutPesanan(a)),
  );
}

/**
 * Apakah menu ini BIASANYA melewati targetnya.
 *
 * Dasarnya MEDIAN, bukan rata-rata, dan itu keputusan yang menentukan berguna
 * atau tidaknya seluruh bendera ini. Satu sajian yang lupa ditandai sampai
 * tutup toko menarik rata-rata naik berjam-jam; bendera berbasis rata-rata
 * akan menyala untuk menu yang sebenarnya baik-baik saja, dan bendera yang
 * sering salah dimatikan orang — lalu tak menjaga apa pun saat benar.
 *
 * Pembandingnya `>` dan bukan `>=`: sajian yang selesai TEPAT pada targetnya
 * memenuhi targetnya. Bendera yang menyala di angka yang persis dijanjikan
 * membuat target mana pun mustahil dipenuhi.
 *
 * Target null/0 = belum ditetapkan → tak pernah menyala. Menuduh terlambat
 * terhadap angka yang tak pernah dipilih siapa-siapa cuma melatih orang
 * mengabaikan laporannya.
 */
export function lewatTargetDurasi(medianDetik: number, targetDetik: number | null): boolean {
  if (targetDetik == null || targetDetik <= 0) return false;
  return medianDetik > targetDetik;
}

/**
 * Tebakan jenis dari NAMA kategori — dipakai saat kategori dibuat tanpa
 * menyebut jenisnya, dan oleh migrasi untuk kategori yang sudah ada. Pemilik
 * tinggal mengoreksi yang salah di pengaturan Kategori Menu. Ponsel tidak
 * menebak: ia membaca `jenis` dari server. (Migrasi 0114 memakai pola yang
 * sama dalam regex Postgres.)
 */
const POLA_MINUMAN =
  /\b(minum\w*|es|ice|iced|jus|juice|kopi|coffee|teh|tea|drink\w*|susu|milk|boba|soda|sirup|wedang|lemon\w*)\b/i;
export function tebakJenisKategori(nama: string): JenisMenu {
  return POLA_MINUMAN.test(nama) ? "minuman" : "makanan";
}

/** Porsi sudah dikirim (selesai) dari total porsi yang masih harus dibuat. */
export interface HitungKirim {
  dikirim: number;
  total: number;
}

/**
 * Isi kartu papan grid: berapa porsi MAKANAN dan MINUMAN yang sudah dikirim
 * dari total. Satuan porsi (`qty`), bukan baris — "2× Es Teh" itu dua gelas
 * yang diantar. Baris batal tak dihitung: tak ada yang perlu diantar.
 * Ponsel mencerminkannya di `pesanan_models.dart`.
 */
export function hitungKirimPerJenis(
  items: readonly Pick<PesananItemRow, "qty" | "status" | "jenis">[],
): Record<JenisMenu, HitungKirim> {
  const hasil: Record<JenisMenu, HitungKirim> = {
    makanan: { dikirim: 0, total: 0 },
    minuman: { dikirim: 0, total: 0 },
  };
  for (const it of items) {
    if (dibatalkanDapur(it.status)) continue;
    const h = hasil[it.jenis];
    h.total += it.qty;
    if (it.status === "selesai") h.dikirim += it.qty;
  }
  return hasil;
}

/**
 * TENGGAT PESANAN — permintaan pemilik (2026-11-11): tiap orderan harus
 * selesai dalam 10 menit; lewat dari itu kotaknya di papan berubah merah,
 * berkedip, dan berbunyi sampai diselesaikan.
 */
export const TENGGAT_PESANAN_MENIT = 10;

/**
 * Sudah berapa MENIT sajian tertua yang BELUM dikirim menunggu — dihitung dari
 * `masuk_pada` per baris, bukan waktu kartu: satu bill bisa menerima pesanan
 * tambahan berjam-jam kemudian, dan ronde baru tak boleh langsung terbaca
 * terlambat hanya karena bill-nya dibuka sejak sore. `null` = tak ada sajian
 * yang masih dikerjakan (pesanan selesai/batal → tak ada yang ditunggu).
 * Ponsel mencerminkannya di `pesanan_models.dart`.
 */
export function menitMenungguTertua(
  items: readonly Pick<PesananItemRow, "status" | "masuk_pada">[],
  sekarangMs: number,
): number | null {
  let tertua: number | null = null;
  for (const it of items) {
    if (it.status !== "dikerjakan") continue;
    const t = Date.parse(it.masuk_pada);
    if (!Number.isFinite(t)) continue;
    if (tertua === null || t < tertua) tertua = t;
  }
  return tertua === null ? null : Math.max(0, Math.floor((sekarangMs - tertua) / 60000));
}

/** Pesanan ini sudah melewati tenggat (ada sajian dikerjakan ≥ 10 menit). */
export function pesananTerlambat(
  items: readonly Pick<PesananItemRow, "status" | "masuk_pada">[],
  sekarangMs: number,
): boolean {
  const m = menitMenungguTertua(items, sekarangMs);
  return m !== null && m >= TENGGAT_PESANAN_MENIT;
}
