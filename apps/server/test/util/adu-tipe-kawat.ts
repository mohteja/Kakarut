import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { jelajah, uraikan, type Simpul } from "./ast";

/**
 * TIPE NILAI DI KAWAT DIADU DENGAN TIPE DI KONTRAK.
 *
 * Sembilan putaran memaku KUNCI balasan dua arah — `selisih296` di verify-api,
 * `medanInterface` di suite statis, fikstur ponsel. Tak satu pun dari semuanya
 * pernah menanyakan TIPE NILAINYA. `qty: "15000"` alih-alih `15000` lolos
 * setiap penjaga yang ada: kuncinya benar, jumlahnya benar, namanya benar.
 *
 * Dan itu bukan kekhawatiran teoretis. Baris `db.execute(sql\`…\`)` memulangkan
 * `Record<string, unknown>` — tak ada tipe sama sekali — jadi `satisfies` di
 * rutenya tak menjamin apa pun tentang isinya. Yang menjaga bahwa `numeric`
 * jadi `number` cuma SATU BARIS di `db/client.ts`:
 *
 *     pg.types.setTypeParser(1700, (v: string) => parseFloat(v));
 *
 * OID 20 (`int8`/`bigint`) TIDAK terdaftar, dan itu terukur: `count(*)` dari
 * SQL mentah memulangkan `"235"` — sebuah STRING. Repo ini lolos hari ini
 * karena tiap situsnya menulis `Number(...)` atau `::int` dengan tangan.
 * "Dengan tangan" persis keadaan yang gerbang ada untuk menggantikan.
 *
 * CARA KERJANYA — tanpa perlu peta rute→tipe, yang memang belum ada:
 * tiap objek di balasan disidik dari HIMPUNAN KUNCI-nya; bila sidik itu cocok
 * PERSIS satu (atau beberapa) interface di `types.ts`, tiap medannya diadu
 * dengan tipe yang dideklarasikan di sana. Objek yang tak cocok sidik mana pun
 * DILEWATI, dan itu batas yang disebut, bukan disembunyikan: ia justru
 * populasi vena "amplop tanpa kontrak".
 *
 * Kontraknya dibaca dari POHON SINTAKS (`./ast`), bukan regex — ledger ini
 * mencatat harga pengurai yang dikira-kira di lima tempat berbeda.
 */
const TIPE = fileURLToPath(new URL("../../../../packages/shared/src/types.ts", import.meta.url));

export interface Medan {
  nama: string;
  opsional: boolean;
  /** teks anotasi tipenya, apa adanya dari sumber */
  tipe: string;
}

/** interface di `types.ts` → medannya. */
export function kontrakTipe(sumber?: string): Map<string, Medan[]> {
  const isi = sumber ?? readFileSync(TIPE, "utf8");
  const akar = uraikan(TIPE, isi);
  const out = new Map<string, Medan[]>();
  jelajah(akar, (n) => {
    if (n.type !== "TSInterfaceDeclaration" || n.id?.type !== "Identifier") return;
    const medan: Medan[] = [];
    for (const m of (n.body?.body ?? []) as Simpul[]) {
      if (m.type !== "TSPropertySignature" || m.key?.type !== "Identifier") continue;
      const t = m.typeAnnotation?.typeAnnotation as Simpul | undefined;
      medan.push({
        nama: m.key.name as string,
        opsional: Boolean(m.optional),
        tipe: t ? isi.slice(t.start, t.end).replace(/\s+/g, " ") : "",
      });
    }
    if (medan.length) out.set(n.id.name as string, medan);
  });
  return out;
}

/**
 * Apakah nilai JSON `v` sah bagi anotasi tipe `t`?
 *
 * `undefined` = TAK BISA DINILAI (nama tipe lain — union bernama, interface
 * bersarang). Itu dipulangkan apa adanya alih-alih ditebak: penjaga yang
 * menebak akan menuduh kode yang benar, dan tuduhan palsu mengajari orang
 * mengabaikannya.
 */
export function sah(t: string, v: unknown): boolean | undefined {
  const bag = t.split("|").map((x) => x.trim()).filter(Boolean);
  if (bag.length === 0) return undefined;
  let adaYangTakTerbaca = false;
  for (const b of bag) {
    if (b === "null") {
      if (v === null) return true;
    } else if (b === "undefined") {
      if (v === undefined) return true;
    } else if (b === "string" || /^["'].*["']$/.test(b)) {
      if (typeof v === "string") return true;
    } else if (b === "number") {
      if (typeof v === "number") return true;
    } else if (b === "boolean" || b === "true" || b === "false") {
      if (typeof v === "boolean") return true;
    } else if (b.endsWith("[]") || b.startsWith("Array<")) {
      if (Array.isArray(v)) return true;
    } else if (b.startsWith("Record<") || b === "object") {
      if (v !== null && typeof v === "object" && !Array.isArray(v)) return true;
    } else {
      adaYangTakTerbaca = true;
    }
  }
  return adaYangTakTerbaca ? undefined : false;
}

export interface Selisih {
  rute: string;
  iface: string;
  medan: string;
  tipe: string;
  nilai: string;
}

/** sidik kunci → interface yang berbentuk sama. */
export function petaSidik(kontrak: Map<string, Medan[]>): Map<string, string[]> {
  const sidik = new Map<string, string[]>();
  for (const [nm, md] of kontrak) {
    const k = md.map((m) => m.nama).sort().join(",");
    sidik.set(k, [...(sidik.get(k) ?? []), nm]);
  }
  return sidik;
}

/**
 * STEMPEL WAKTU YANG BUKAN ISO-8601 — kelas yang lolos SELURUH penjaga lain.
 *
 * `waktu` bertipe `string` di kontrak dan `string` di kawat, jadi pembanding
 * tipe di atas diam; kuncinya benar, jadi `selisih296` diam; fikstur ponsel
 * cuma tahu NAMA kunci. Yang membedakannya cuma ISI-nya.
 *
 * Yang dituduh SEMPIT dan disengaja: teks yang benar-benar terurai jadi
 * tanggal DAN berbentuk khas `Date.prototype.toString`/`toLocale*` — "GMT",
 * "Thu Sep 10 2026", "9/10/2026". Teks biasa yang kebetulan `Date.parse`
 * terima (mis. "5") TIDAK dituduh; penjaga yang menebak menuduh kode yang
 * benar.
 */
const ISO_8601 = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const BENTUK_DATE_TOSTRING =
  /(GMT|UTC[+-]|^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \d{4}|^\d{1,2}\/\d{1,2}\/\d{4})/;

export function stempelBukanIso(nilai: unknown): boolean {
  if (typeof nilai !== "string" || nilai.length < 8) return false;
  if (ISO_8601.test(nilai)) return false;
  return BENTUK_DATE_TOSTRING.test(nilai) && Number.isFinite(Date.parse(nilai));
}

export interface Stempel {
  rute: string;
  jalur: string;
  nilai: string;
}

/** Telusuri SELURUH nilai (bukan cuma objek yang tersidik) mencari stempel salah bentuk. */
export function sapuStempel(
  rute: string,
  v: unknown,
  keluar: Stempel[] = [],
  jalur = "",
  dalam = 0,
): Stempel[] {
  if (dalam > 8 || v === null) return keluar;
  if (Array.isArray(v)) {
    v.slice(0, 60).forEach((x, i) => sapuStempel(rute, x, keluar, `${jalur}[]`, dalam + 1));
    return keluar;
  }
  if (typeof v === "object") {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      sapuStempel(rute, x, keluar, jalur ? `${jalur}.${k}` : k, dalam + 1);
    }
    return keluar;
  }
  if (stempelBukanIso(v)) keluar.push({ rute, jalur, nilai: String(v) });
  return keluar;
}

export interface Hasil {
  selisih: Selisih[];
  /** interface → berapa objek yang tersidik jadi dia */
  cocok: Map<string, number>;
}

/**
 * Telusuri seluruh balasan; adu tiap objek yang tersidik.
 *
 * Sidik yang cocok BEBERAPA interface (tiga di repo ini, mis.
 * `CustomerDetail` vs `ShiftDetail`) dinilai PERMISIF: sah bila sah menurut
 * salah satunya. Menuduh atas tebakan mana yang dimaksud adalah cara penjaga
 * ini melahirkan tuduhan palsu di hari pertamanya.
 */
export function adu(
  rute: string,
  balasan: unknown,
  kontrak: Map<string, Medan[]>,
  sidik: Map<string, string[]>,
  hasil: Hasil = { selisih: [], cocok: new Map() },
  dalam = 0,
): Hasil {
  if (dalam > 8 || balasan === null || typeof balasan !== "object") return hasil;
  if (Array.isArray(balasan)) {
    for (const x of balasan.slice(0, 60)) adu(rute, x, kontrak, sidik, hasil, dalam + 1);
    return hasil;
  }
  const o = balasan as Record<string, unknown>;
  const nama = sidik.get(Object.keys(o).sort().join(","));
  if (nama) {
    hasil.cocok.set(nama[0], (hasil.cocok.get(nama[0]) ?? 0) + 1);
    for (const m of kontrak.get(nama[0]) as Medan[]) {
      const putusan = nama.map((nm) => {
        const md = (kontrak.get(nm) as Medan[]).find((x) => x.nama === m.nama);
        return md ? sah(md.tipe, o[m.nama]) : undefined;
      });
      if (putusan.some((p) => p !== false)) continue;
      hasil.selisih.push({
        rute,
        iface: nama.join("|"),
        medan: m.nama,
        tipe: m.tipe,
        nilai: `${typeof o[m.nama]} ${JSON.stringify(o[m.nama])?.slice(0, 50)}`,
      });
    }
  }
  for (const x of Object.values(o)) adu(rute, x, kontrak, sidik, hasil, dalam + 1);
  return hasil;
}

/**
 * RUTE YANG DISAPU — daftarnya di sini, bukan di bash, supaya bisa ditinjau
 * dan dijaga uji. Tiap entri `peran jalur`; peran memilih tokennya.
 */
export const RUTE: { peran: "owner" | "sa" | "kasir"; jalur: string }[] = [
  ...[
    "/absensi/status", "/absensi", "/absensi/rekap", "/jadwal-kerja", "/jadwal-kerja/shift", "/jadwal-kerja/saya", "/auth/me", "/aturan-kasir", "/bahan",
    "/bahan/resep-ringkas", "/cabang", "/company", "/company/email-stok", "/member-cari", "/customer", "/piutang",
    "/kategori", "/kategori-bahan", "/kebersihan/area", "/kebersihan/rekap",
    "/kebersihan/ringkas", "/kebersihan", "/laporan", "/laporan/pembelian",
    "/laporan/menu-laris", "/laporan/durasi-pesanan", "/laporan/selisih-pemakaian", "/laporan/void-refund", "/laporan/diskon", "/laporan/nota", "/laporan/ulasan", "/laporan/ulasan/ringkas", "/laporan/tutup-toko", "/laporan/bep?biaya_tetap=10000000",
    "/laporan/laba-rugi", "/laporan/laba-rugi?branch_id=all", "/biaya?branch_id=all", "/biaya/rutin",
    "/meja", "/meja/status", "/meja/ruangan", "/menu/panduan-markup", "/menu", "/menu/ketersediaan",
    "/menu/analisis-harga", "/onboarding/status", "/penerimaan", "/penerimaan/riwayat",
    "/penerimaan/anomali", "/pengajuan", "/penjualan", "/penyimpanan", "/perlengkapan",
    "/perlengkapan/belanja", "/perlengkapan/master", "/perlengkapan/opname/riwayat",
    "/perlengkapan/kiriman", "/perlengkapan/beli", "/pesanan", "/produksi", "/pembelian",
    "/profil", "/profil/aktivitas", "/rekomendasi/beli", "/rekomendasi/permintaan",
    "/sampah", "/satuan", "/shift/pantau", "/shift", "/shift/selisih",
    "/shift/selisih/ringkas", "/stok", "/stok/nilai", "/stok/exp", "/stok/awal",
    "/stok/penyesuaian", "/stok/opname/riwayat", "/stok/opname", "/stok/cek-harian", "/supplier",
    "/transfer-stok/saldo", "/transfer-stok", "/karyawan", "/karyawan/undangan",
    "/gaji/setelan", "/gaji/karyawan", "/gaji/kasbon", "/gaji/periode", "/profil/slip-gaji",
    "/integrasi/tera", "/integrasi/tera/kejadian",
    "/zatca", "/zatca/dokumen",
  ].map((jalur) => ({ peran: "owner" as const, jalur })),
  ...["/admin/error-log", "/admin/sistem", "/admin/sistem/backup", "/admin/sistem/smtp", "/admin/tenants"].map(
    (jalur) => ({ peran: "sa" as const, jalur }),
  ),
  ...["/open-bill", "/shift/aktif", "/pesan-meja-staf", "/reservasi", "/aturan-kasir/status-member?wa=081234567890"].map(
    (jalur) => ({ peran: "kasir" as const, jalur }),
  ),
  { peran: "owner" as const, jalur: "/reservasi/tautan" },
];

/**
 * RUTE DETAIL (`:id`) — 38 dari 110 GET, dan sampai 2026-09-11 tak satu pun
 * pernah tersapu. Justru di sanalah bentuk terkaya tinggal: `OpenBillDetail`,
 * `SupplierKartu`, `RiwayatHargaDto`, `CustomerDetail`, `ShiftDetail`.
 *
 * IDNYA DIAMBIL DARI KAWAT, bukan dari fikstur. Itu syaratnya, bukan
 * kenyamanan: fikstur di dalam alat ukur adalah cara alat ukur mulai punya
 * pendapat sendiri tentang data yang benar. Tiap entri menyebut rute DAFTAR
 * yang memuat idnya dan jalan petiknya; `[]` berarti "baris PERTAMA yang
 * medannya berisi", sebab baris [0] `/produksi` ber-`faktur_id` null dan
 * versi pertama sapuan ini melaporkan "id tak ditemukan" untuk data yang
 * jelas ada.
 */
export interface RuteDetail {
  jalur: string;
  peran: "owner" | "sa" | "kasir";
  /** rute daftar tempat idnya dipetik, dan jalannya (mis. `rows[].faktur_id`) */
  dari: string;
  sel: string;
  /** nilai tetap untuk parameter kedua (mis. `:jenis` pada /pesanan) */
  tetap?: Record<string, string>;
}

/**
 * GET yang SENGAJA di luar sapuan, dengan alasannya. Daftar ini dibaca uji
 * cakupan: rute baru tak bisa lolos hanya karena tak ditulis di mana pun.
 */
export const KECUALI: Record<string, string> = {
  "/pesan-meja": "Memerlukan token QR meja aktif di header. Diuji melalui browser tamu dan verify-api.",
  "/pesan-meja/status/:ref": "Memerlukan QR meja dan referensi pesanan privat. Diperiksa dengan pesanan nyata di verify-api.",
  "/ulasan": "Memerlukan token ulasan nota di header X-Ulasan. Bentuk UlasanPublikDto diadu verify-api §350.",
  "/reservasi-publik": "Memerlukan token reservasi cabang di header X-Reservasi (bukan Bearer). Bentuk InfoReservasiPublik diadu verify-api §346.",
  "/gaji/slip/:id":
    "id slip tak ada di rute DAFTAR mana pun (hanya di dalam detail periode) — bentuk GajiSlipDetailDto diadu verify-api §326",
  "/profil/slip-gaji/:id":
    "owner tak digaji, jadi sapuan bertoken owner tak punya slip — bentuknya diadu verify-api §326 dengan token karyawan",
  "/admin/sistem/backup/:id/unduh":
    "aliran BERKAS cadangan (octet-stream), bukan JSON — tak ada bentuk untuk diadu",
  "/zatca/dokumen/:id/xml":
    "aliran BERKAS XML faktur bertanda (application/xml), bukan JSON — isinya diperiksa verify-api §347",
  "/admin/uat-login":
    "amplop `{aktif, links}` panel super admin tautan UAT; elemen `UatLoginLinkDto` SENGAJA lokal (pintu uji khusus web, bukan kontrak mobile `@kakarut/shared`) — bentuknya diadu verify-api §374",
};

export const DETAIL: RuteDetail[] = [
  { jalur: "/gaji/periode/:id", peran: "owner", dari: "/gaji/periode", sel: "[].id" },
  { jalur: "/admin/error-log/:sidik", peran: "sa", dari: "/admin/error-log", sel: "rows[].sidik" },
  { jalur: "/admin/tenants/:id", peran: "sa", dari: "/admin/tenants", sel: "[].id" },
  { jalur: "/bahan/:id/detail", peran: "owner", dari: "/bahan", sel: "[].id" },
  { jalur: "/bahan/:id/langkah", peran: "owner", dari: "/bahan", sel: "[].id" },
  { jalur: "/bahan/:id/pembelian", peran: "owner", dari: "/bahan", sel: "[].id" },
  { jalur: "/bahan/:id/resep", peran: "owner", dari: "/bahan", sel: "[].id" },
  { jalur: "/bahan/:id/riwayat-resep", peran: "owner", dari: "/bahan", sel: "[].id" },
  { jalur: "/bahan/:id/supplier", peran: "owner", dari: "/bahan", sel: "[].id" },
  { jalur: "/aturan-kasir/member/:id", peran: "owner", dari: "/customer", sel: "items[].id" },
  { jalur: "/customer/:id", peran: "owner", dari: "/customer", sel: "items[].id" },
  { jalur: "/piutang/member/:id", peran: "owner", dari: "/customer", sel: "items[].id" },
  { jalur: "/reservasi/:id", peran: "kasir", dari: "/reservasi", sel: "items[].id" },
  { jalur: "/kebersihan/:id", peran: "owner", dari: "/kebersihan", sel: "[].id" },
  { jalur: "/karyawan/:userId/aktivitas", peran: "owner", dari: "/karyawan", sel: "[].user_id" },
  { jalur: "/karyawan/:userId/tempat", peran: "owner", dari: "/karyawan", sel: "[].user_id" },
  { jalur: "/meja/:id/log", peran: "owner", dari: "/meja", sel: "[].id" },
  { jalur: "/menu/:id", peran: "owner", dari: "/menu", sel: "[].id" },
  { jalur: "/menu/:id/riwayat-harga", peran: "owner", dari: "/menu", sel: "[].id" },
  { jalur: "/open-bill/:id", peran: "kasir", dari: "/open-bill", sel: "[].id" },
  { jalur: "/open-bill/:id/bon", peran: "kasir", dari: "/open-bill", sel: "[].id" },
  { jalur: "/open-bill/:id/slip", peran: "kasir", dari: "/open-bill", sel: "[].id" },
  { jalur: "/pembelian/dana/:fakturId", peran: "owner", dari: "/pembelian", sel: "rows[].faktur_id" },
  { jalur: "/pembelian/faktur/:fakturId", peran: "owner", dari: "/pembelian", sel: "rows[].faktur_id" },
  { jalur: "/pembelian/log/:fakturId", peran: "owner", dari: "/pembelian", sel: "rows[].faktur_id" },
  { jalur: "/penjualan/:id", peran: "owner", dari: "/penjualan", sel: "[].id" },
  { jalur: "/penjualan/:id/slip", peran: "owner", dari: "/penjualan", sel: "[].id" },
  { jalur: "/penyimpanan/:id/bahan", peran: "owner", dari: "/penyimpanan", sel: "[].id" },
  { jalur: "/perlengkapan/:id/kartu", peran: "owner", dari: "/perlengkapan", sel: "[].id" },
  { jalur: "/perlengkapan/:id/pembelian", peran: "owner", dari: "/perlengkapan", sel: "[].id" },
  { jalur: "/perlengkapan/:id/supplier", peran: "owner", dari: "/perlengkapan", sel: "[].id" },
  { jalur: "/perlengkapan/opname/sesi/:sessionId", peran: "owner", dari: "/perlengkapan/opname/riwayat", sel: "[].session_id" },
  { jalur: "/pesanan/:jenis/:id/log", peran: "owner", dari: "/pesanan", sel: "[].id", tetap: { jenis: "penjualan" } },
  { jalur: "/produksi/dana/:fakturId", peran: "owner", dari: "/produksi", sel: "rows[].faktur_id" },
  { jalur: "/produksi/faktur/:fakturId", peran: "owner", dari: "/produksi", sel: "rows[].faktur_id" },
  { jalur: "/produksi/log/:fakturId", peran: "owner", dari: "/produksi", sel: "rows[].faktur_id" },
  { jalur: "/shift/:id/mutasi-kas", peran: "owner", dari: "/shift", sel: "[].id" },
  { jalur: "/shift/:id", peran: "owner", dari: "/shift", sel: "[].id" },
  { jalur: "/stok/fifo/:ingredientId", peran: "owner", dari: "/stok", sel: "[].ingredient_id" },
  { jalur: "/stok/kartu/:ingredientId", peran: "owner", dari: "/stok", sel: "[].ingredient_id" },
  { jalur: "/stok/opname/sesi/:sessionId", peran: "owner", dari: "/stok/opname/riwayat", sel: "[].session_id" },
  { jalur: "/supplier/:id/kartu", peran: "owner", dari: "/supplier", sel: "[].id" },
];

/**
 * Petik nilai teks pertama pada jalan `sel` (`rows[].faktur_id`, `[].id`, …).
 * `[]` memindai SELURUH lariknya sampai menemukan yang berisi.
 */
export function petik(v: unknown, sel: string): string | null {
  const seg = sel.split(".");
  const jalan = (cur: unknown, i: number): string | null => {
    if (cur === null || cur === undefined) return null;
    if (i >= seg.length) return typeof cur === "string" ? cur : null;
    const s = seg[i];
    if (s.endsWith("[]")) {
      const nm = s.slice(0, -2);
      const arr = nm ? (cur as Record<string, unknown>)[nm] : cur;
      if (!Array.isArray(arr)) return null;
      for (const x of arr) {
        const h = jalan(x, i + 1);
        if (h) return h;
      }
      return null;
    }
    return jalan((cur as Record<string, unknown>)[s], i + 1);
  };
  return jalan(v, 0);
}

/**
 * BACA REKAMAN BALASAN (`ADU_TIPE=` di server) dan adu seluruhnya.
 *
 * Ini jalur yang menjangkau rute TULIS: pembanding ini tak pernah bisa
 * mengetuk `POST /penjualan` sendiri tanpa berhenti jadi alat ukur, tapi
 * verify-api sudah mengetuknya — lengkap dengan prasyaratnya — 3.700 kali.
 */
export function aduRekaman(
  isi: string,
  kontrak: Map<string, Medan[]>,
  sidik: Map<string, string[]>,
): { hasil: Hasil; stempel: Stempel[]; pola: Set<string>; baris: number; lewat: number } {
  const hasil: Hasil = { selisih: [], cocok: new Map() };
  const stempel: Stempel[] = [];
  const pola = new Set<string>();
  let baris = 0;
  let lewat = 0;
  for (const l of isi.split("\n")) {
    if (!l.trim()) continue;
    baris += 1;
    let rec: { metode: string; pola: string; status: number; badan?: string; lewat?: string };
    try {
      rec = JSON.parse(l);
    } catch {
      continue;
    }
    if (rec.lewat !== undefined || rec.badan === undefined) {
      lewat += 1;
      continue;
    }
    // Badan GALAT (4xx/5xx) tak diadu: bentuknya `{error}`/`{kode}`, dipaku
    // dari sisi lain (kosakata `kode` diadu dua arah di uji status).
    if (rec.status >= 400) continue;
    let badan: unknown;
    try {
      badan = JSON.parse(rec.badan);
    } catch {
      continue;
    }
    const nama = `${rec.metode} ${rec.pola}`;
    pola.add(nama);
    adu(nama, badan, kontrak, sidik, hasil);
    sapuStempel(nama, badan, stempel);
  }
  return { hasil, stempel, pola, baris, lewat };
}

/**
 * SAPUAN KEBIJAKAN "ANGKA BIAYA HANYA UNTUK MANAJEMEN", DARI KAWAT.
 *
 * Aturannya punya rumah (`bolehLihatBiaya`) dan penjaga statis sejak
 * 2026-08-26. Yang tak pernah ada: pengukuran yang menagih KELENGKAPAN
 * POPULASINYA. Dua putaran berturut-turut menemukan medan yang lolos justru
 * karena daftarnya digambar sekali lalu tak diukur ulang — `/company`
 * (2026-09-11) dan `/perlengkapan` (hari yang sama, satu lapis lebih dekat:
 * modulnya SUDAH punya penyaring, yang terlewat rute daftarnya sendiri).
 *
 * Yang dilakukan di sini membalik arahnya: nama medan diambil dari daftar
 * kebijakan itu sendiri, lalu SETIAP rute yang boleh diketuk kasir disapu.
 * Medan berbunyi nama kebijakan yang datang BUKAN `null` = tuduhan.
 */
export const KECUALI_BIAYA: Record<string, string> = {
  /*
   * DUA DI BAWAH BUKAN UTANG — mereka BATAS DETEKTORNYA, dan pantas dibaca
   * begitu. Sapuan ini berkunci NAMA, dan nama yang sama bisa berarti hal yang
   * berbeda di tempat yang berbeda. `total_harga` masuk populasi kebijakan
   * karena `tanpaBiayaKartuPerlengkapan` menihilkannya DI KARTU PERLENGKAPAN —
   * di sana ia rekap belanja. Di penerimaan ia nilai baris kiriman yang
   * SEDANG DIPERIKSA orang yang menerimanya, dan kedua klien merendernya:
   * `PenerimaanPage.tsx:335` dan `penerimaan_page.dart` (yang bahkan
   * menjumlahkannya jadi "Total Rp …" di kartu). Menutupnya hari ini
   * memadamkan angka yang dipakai mencocokkan barang dengan suratnya.
   *
   * Repo ini sudah pernah digigit kelas ini: entri hantu `nominal` di ponsel
   * dicabut karena TABRAKAN NAMA, bukan karena utangnya lunas.
   *
   * KEPUTUSAN PEMILIK, tercatat di antrean: apakah penerima barang boleh
   * melihat nilai kirimannya. Sampai dijawab, keduanya SAH — dan sengaja
   * ditulis dua baris, bukan satu pola, supaya rute penerimaan ketiga tak ikut
   * lolos diam-diam.
   */
  "/penerimaan · total_harga":
    "BATAS DETEKTOR berkunci nama, bukan utang: di kartu perlengkapan " +
    "`total_harga` rekap belanja (dijaga), di sini nilai baris kiriman yang " +
    "sedang diperiksa penerimanya — dirender kedua klien. Keputusan pemilik.",
  "/penerimaan/riwayat · total_harga":
    "Sama dengan `/penerimaan` di atas: riwayat kiriman yang sudah diterima, " +
    "dan `penerimaan_page.dart` menjumlahkannya jadi 'Total Rp …' di kartunya. " +
    "Keputusan pemilik, tercatat di antrean.",
  "/stok · harga_per_unit":
    "UTANG BERSYARAT bertanggal, tertulis di `biaya-hanya-manajemen.test.ts`: " +
    "kartu 'Nilai stok' ponsel build 1.0.0+10 menghitung totalnya sendiri dari " +
    "medan ini, dan menahannya hari ini memadamkan kartu itu di lapangan. " +
    "Syarat pencabutannya sudah ditulis di sana.",
};

/** Nama medan yang daftar kebijakan `MEDAN_*` sudah nyatakan milik manajemen. */
export function medanKebijakan(sumberBiaya: string): Set<string> {
  const out = new Set<string>();
  for (const blok of sumberBiaya.matchAll(/export const (MEDAN_\w+) = \[([^\]]*)\]/g)) {
    for (const m of blok[2].matchAll(/"([^"]+)"/g)) out.add(m[1]);
  }
  /*
   * …plus medan yang PENYARINGNYA nihilkan tanpa tercantum di daftar mana pun.
   * Dua di antaranya bersarang di dalam `.map(…)` — `komponen[].harga_per_unit`
   * dan `mutasi[].total_harga` — jadi polanya TIDAK boleh menuntut awal baris:
   * versi pertama menuntutnya, dan `total_harga` lolos dari populasi kebijakan
   * yang justru dibangun untuk melihat medan yang lolos.
   */
  for (const m of sumberBiaya.matchAll(/(\w+): null[,\s)}]/g)) out.add(m[1]);
  return out;
}

export interface Bocor {
  rute: string;
  medan: string;
  nilai: unknown;
}

/** Telusuri satu balasan; catat medan kebijakan yang TIDAK null. */
export function bocorBiaya(
  rute: string,
  v: unknown,
  kebijakan: Set<string>,
  keluar: Map<string, Bocor> = new Map(),
  dalam = 0,
): Map<string, Bocor> {
  if (dalam > 8 || v === null || typeof v !== "object") return keluar;
  if (Array.isArray(v)) {
    for (const x of v.slice(0, 40)) bocorBiaya(rute, x, kebijakan, keluar, dalam + 1);
    return keluar;
  }
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (kebijakan.has(k) && x !== null && x !== undefined) {
      const kunci = `${rute} · ${k}`;
      if (!keluar.has(kunci)) keluar.set(kunci, { rute, medan: k, nilai: x });
    }
    bocorBiaya(rute, x, kebijakan, keluar, dalam + 1);
  }
  return keluar;
}

async function utama(): Promise<void> {
  const arg = (n: string): string | undefined => {
    const i = process.argv.indexOf(n);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const kontrak = kontrakTipe();
  const sidik = petaSidik(kontrak);

  if (process.argv.includes("--biaya")) {
    const basis = arg("--basis") ?? "http://127.0.0.1:3000/api";
    const kasir = arg("--kasir");
    if (!kasir) {
      process.stderr.write("--biaya menuntut --kasir <token>\n");
      process.exit(2);
    }
    const kebijakan = medanKebijakan(
      readFileSync(fileURLToPath(new URL("../../../../packages/shared/src/biaya.ts", import.meta.url)), "utf8"),
    );
    const bocor = new Map<string, Bocor>();
    let diketuk = 0;
    let ditolak = 0;
    const ambilKasir = async (jalur: string): Promise<unknown> => {
      const r = await fetch(basis + jalur, { headers: { Authorization: `Bearer ${kasir}` } });
      if (r.status === 403) {
        ditolak += 1;
        return undefined;
      }
      if (!r.ok) return undefined;
      try {
        return await r.json();
      } catch {
        return undefined;
      }
    };
    for (const r of RUTE) {
      const b = await ambilKasir(r.jalur);
      if (b === undefined) continue;
      diketuk += 1;
      bocorBiaya(r.jalur, b, kebijakan, bocor);
    }
    const cache = new Map<string, unknown>();
    for (const d of DETAIL) {
      if (!cache.has(d.dari)) cache.set(d.dari, await ambilKasir(d.dari));
      const id = petik(cache.get(d.dari), d.sel);
      if (!id) continue;
      let jalur = d.jalur;
      for (const [nm, nilai] of Object.entries(d.tetap ?? {})) jalur = jalur.replace(`:${nm}`, nilai);
      jalur = jalur.replace(/:[A-Za-z]+/, id);
      const b = await ambilKasir(jalur);
      if (b === undefined) continue;
      diketuk += 1;
      bocorBiaya(d.jalur, b, kebijakan, bocor);
    }
    const liar = [...bocor.keys()].filter((k) => !(k in KECUALI_BIAYA)).sort();
    for (const k of liar) process.stdout.write(`BOCOR ${k} = ${JSON.stringify(bocor.get(k)!.nilai)}\n`);
    // Pengecualian yang sudah TIDAK bocor = catatan basi; ratchet menuntutnya dicabut.
    const basi = Object.keys(KECUALI_BIAYA).filter((k) => !bocor.has(k)).sort();
    for (const k of basi) process.stdout.write(`BASI ${k}\n`);
    process.stderr.write(
      `kebijakan ${kebijakan.size} medan · rute diketuk sbg kasir ${diketuk} (403: ${ditolak})` +
        ` · bocor liar ${liar.length} · pengecualian basi ${basi.length}\n`,
    );
    process.stdout.write(`BIAYA ${kebijakan.size} ${diketuk} ${liar.length} ${basi.length}\n`);
    process.exit(liar.length === 0 && basi.length === 0 ? 0 : 1);
  }

  const berkas = arg("--berkas");
  if (berkas) {
    const r = aduRekaman(readFileSync(berkas, "utf8"), kontrak, sidik);
    for (const s of r.hasil.selisih) {
      process.stdout.write(`${s.iface}.${s.medan}: kontrak \`${s.tipe}\` · kawat ${s.nilai}  (${s.rute})\n`);
    }
    const uniq = new Map<string, Stempel>();
    for (const t of r.stempel) uniq.set(`${t.rute} ${t.jalur}`, t);
    for (const t of uniq.values()) {
      process.stdout.write(`STEMPEL ${t.rute} · ${t.jalur} = ${JSON.stringify(t.nilai)}\n`);
    }
    const objek = [...r.hasil.cocok.values()].reduce((a, b) => a + b, 0);
    process.stderr.write(
      `rekaman ${r.baris} baris (lewat ${r.lewat}) · pola rute ${r.pola.size} · interface ${r.hasil.cocok.size}` +
        ` · objek ${objek} · selisih ${r.hasil.selisih.length} · stempel salah bentuk ${uniq.size}\n`,
    );
    process.stdout.write(
      `REKAM ${r.baris} ${r.pola.size} ${r.hasil.cocok.size} ${objek} ${r.hasil.selisih.length} ${uniq.size}\n`,
    );
    process.exit(r.hasil.selisih.length === 0 && uniq.size === 0 ? 0 : 1);
  }

  if (process.argv.includes("--uji-diri")) {
    // PASANGAN dari kawat: contoh yang SENGAJA salah tipe harus tertuduh, dan
    // yang benar harus lolos. Tanpa ini, "0 selisih" tak membedakan penjaga
    // yang bekerja dari penjaga yang mati.
    const benar = { tanggal: "2026-09-11", items: [{ ingredient_id: "x", qty: 1, tanggal: "2026-09-11" }] };
    const salah = { tanggal: "2026-09-11", items: [{ ingredient_id: "x", qty: "1", tanggal: "2026-09-11" }] };
    const a = adu("uji", benar, kontrak, sidik).selisih.length;
    const b = adu("uji", salah, kontrak, sidik).selisih.length;
    // …dan pemindai stempelnya: ISO lolos, keluaran `Date.toString` tertuduh.
    const c = sapuStempel("uji", { waktu: "2026-09-10T14:37:32.000Z" }).length;
    const d = sapuStempel("uji", {
      waktu: "Thu Sep 10 2026 14:37:32 GMT+0000 (Coordinated Universal Time)",
    }).length;
    process.stdout.write(`${a} ${b} ${c} ${d}\n`);
    process.exit(0);
  }

  const basis = arg("--basis") ?? "http://127.0.0.1:3000/api";
  const token: Record<string, string | undefined> = {
    owner: arg("--owner"),
    sa: arg("--sa"),
    kasir: arg("--kasir"),
  };
  const hasil: Hasil = { selisih: [], cocok: new Map() };
  const stempel: Stempel[] = [];
  let terambil = 0;
  const gagal: string[] = [];
  for (const r of RUTE) {
    const t = token[r.peran];
    if (!t) continue;
    const res = await fetch(basis + r.jalur, { headers: { Authorization: `Bearer ${t}` } });
    if (!res.ok) {
      gagal.push(`${r.jalur} → ${res.status}`);
      continue;
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      gagal.push(`${r.jalur} → bukan JSON`);
      continue;
    }
    terambil += 1;
    adu(r.jalur, body, kontrak, sidik, hasil);
    sapuStempel(r.jalur, body, stempel);
  }
  // ── rute detail: idnya dipetik dari daftar yang baru saja diambil ──
  const daftarCache = new Map<string, unknown>();
  let detailAmbil = 0;
  const detailKosong: string[] = [];
  for (const d of DETAIL) {
    const t = token[d.peran];
    if (!t) continue;
    const kunciCache = `${d.peran}${d.dari}`;
    if (!daftarCache.has(kunciCache)) {
      const r = await fetch(basis + d.dari, { headers: { Authorization: `Bearer ${t}` } });
      daftarCache.set(kunciCache, r.ok ? await r.json().catch(() => null) : null);
    }
    const id = petik(daftarCache.get(kunciCache), d.sel);
    if (!id) {
      // DB gerbang tak punya barisnya — dilaporkan, bukan dilewati diam-diam.
      detailKosong.push(`${d.jalur} (daftar ${d.dari} kosong)`);
      continue;
    }
    let jalur = d.jalur;
    for (const [nm, nilai] of Object.entries(d.tetap ?? {})) jalur = jalur.replace(`:${nm}`, nilai);
    jalur = jalur.replace(/:[A-Za-z]+/, id);
    const res = await fetch(basis + jalur, { headers: { Authorization: `Bearer ${t}` } });
    if (!res.ok) {
      gagal.push(`${jalur} → ${res.status}`);
      continue;
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      gagal.push(`${jalur} → bukan JSON`);
      continue;
    }
    detailAmbil += 1;
    adu(d.jalur, body, kontrak, sidik, hasil);
    sapuStempel(d.jalur, body, stempel);
  }

  for (const s of hasil.selisih) {
    process.stdout.write(`${s.iface}.${s.medan}: kontrak \`${s.tipe}\` · kawat ${s.nilai}  (${s.rute})\n`);
  }
  const unikStempel = new Map<string, Stempel>();
  for (const t of stempel) unikStempel.set(`${t.rute} ${t.jalur}`, t);
  for (const t of unikStempel.values()) {
    process.stdout.write(`STEMPEL ${t.rute} · ${t.jalur} = ${JSON.stringify(t.nilai)}\n`);
  }
  const objek = [...hasil.cocok.values()].reduce((a, b) => a + b, 0);
  process.stderr.write(
    `rute terambil ${terambil}/${RUTE.length} · detail ${detailAmbil}/${DETAIL.length} (kosong ${detailKosong.length})` +
      ` · interface tersidik ${hasil.cocok.size} · objek ${objek} · selisih ${hasil.selisih.length}` +
      ` · stempel salah bentuk ${unikStempel.size}\n`,
  );
  if (detailKosong.length) process.stderr.write(`  detail tanpa data: ${detailKosong.join(", ")}\n`);
  if (gagal.length) process.stderr.write(`  tak terambil: ${gagal.join(", ")}\n`);
  if (process.argv.includes("--ringkas")) {
    process.stdout.write(
      `RINGKAS ${terambil} ${RUTE.length} ${hasil.cocok.size} ${objek} ${hasil.selisih.length}` +
        ` ${unikStempel.size} ${detailAmbil} ${DETAIL.length} ${detailKosong.length}\n`,
    );
  }
  process.exit(hasil.selisih.length === 0 && unikStempel.size === 0 ? 0 : 1);
}

/*
 * Jalan HANYA bila berkas ini yang dijalankan langsung.
 *
 * Versi pertama memeriksa `process.argv.some(a => a.includes("adu-tipe-kawat"))`
 * — dan `test/adu-tipe-kawat.test.ts` MENGANDUNG teks itu, jadi mengimpornya
 * dari uji akan menjalankan sapuan penuh (dan `process.exit`) di tengah
 * vitest. Yang diperiksa sekarang berkas ENTRI-nya, bukan sembarang argumen.
 */
const entri = process.argv[1] ?? "";
if (/adu-tipe-kawat\.ts$/.test(entri)) void utama();
