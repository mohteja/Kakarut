import { tanggalDi, waktuDi } from "../../lib/time";
import { aturanUntukCabang, hitungAturanKasir, hargaKanal, keteranganDiskonBon } from "@kakarut/shared";
import { bacaAturan } from "../aturan-kasir/service";
import { zValidator } from "../../lib/validator";
import { BATAS_HARGA, BATAS_QTY_BARIS, keSkalaKolom, pastikanMuat, SKALA_UANG_KOLOM } from "../../lib/batas-angka";
import { and, desc, eq, inArray, isNull, ne, notInArray, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { OpenBillDetail, OpenBillRow, PilihanAddon } from "@kakarut/shared";
import { db, type Tx } from "../../db/client";
import { barisDitagih, dibatalkanDapur, hargaAddon, hitungPb1, labelMejaPesanan, porsiPesananBaru, profilNegara, sertakanSisaPorsi, tandaAddon, waktuKertas } from "@kakarut/shared";
import { ambilNomorAntreanHariIni } from "../meja/antrean";
import { opsiKertasDariQuery, responsBon, responsSlip } from "../print/kertas";
import { loadKatalog, type AddonSnapBaris, type KatalogMenu } from "../menu/service";
import {
  addonBarisDto,
  kelompokkanAddon,
  muatAddonBill,
  pastikanAddon,
  pastikanAddonSama,
  PilihanAddonBody,
  snapDariBaris,
} from "../menu/addon";
import { cadanganOpenBill, kebutuhanKeranjang, pesanStokKurang } from "../penjualan/stok-keranjang";
import { bahanKurang } from "../stok/service";
import {
  branches,
  companies,
  meja,
  menuBranches,
  menus,
  openBillItemAddons,
  openBillItems,
  openBills,
  pesananLogs,
} from "../../db/schema";
import {
  branchUntukTulis,
  cabangTerikat,
  syaratCabang,
  resolveBranchId,
  terikatCabang,
  type AppEnv,
} from "../../middleware/auth";
import { catatPembatalan, IzinBatalBody, periksaIzinBatal, ringkasBatal } from "../pesanan/pembatalan";
import { clientRefField, denganKlaimIdempoten } from "../sync/idempoten";
import { sidikBill } from "./sidik";

export const BATAS_BARIS_BILL = 500;

const BillBody = z.object({
  kanal: z.enum(["toko","gofood","grabfood","shopeefood"]).optional(),
  branch_id: z.string().uuid().optional(),
  meja_id: z.string().uuid().nullish(),
  customer_nama: z.string().nullish(),
  customer_wa: z.string().nullish(),
  catatan: z.string().nullish(),
  /**
   * Izin MENGURANGI porsi tersimpan (alasan + PIN owner/admin). Hanya dibaca
   * `PUT`; tanpa ini pengurangan porsi ditolak 400 `alasan_batal_wajib`.
   */
  izin_batal: IzinBatalBody.optional(),
  /**
   * Kunci kiriman, supaya yang diulang karena jawabannya hilang tidak
   * dikerjakan dua kali: `POST` akan membuat bill kedua, `PUT` akan menambah
   * porsinya sekali lagi atau ditolak (lihat klaimnya di depan `PUT`).
   */
  client_ref: clientRefField,
  /**
   * `sidik` yang dibawa `GET` saat layar ini memuat bill-nya. Hanya dibaca
   * `PUT`: bila isi bill sudah lain, simpanannya ditolak 409 `bill_berubah`
   * sebelum ada yang ditulis (lihat `sidikBill`).
   */
  sidik: z.string().trim().min(1).max(64).optional(),
  /**
   * Penanda PERCOBAAN di bawah satu `client_ref`, bebas isinya. Jawabannya
   * membawa `kiriman_tersimpan`: penanda percobaan yang benar-benar tersimpan
   * di bawah kunci itu.
   *
   * Untuk kasir yang jawabannya hilang lalu mengubah pesanannya sebelum
   * menekan lagi. Kunci yang sama menjamin hanya SATU dari kiriman-kirimannya
   * yang dikerjakan; penanda ini memberi tahu yang mana, tanpa klien harus
   * menebaknya dari isi bill.
   */
  kiriman: z.string().trim().min(1).max(40).optional(),
  items: z
    .array(
      z.object({
        /**
         * id baris yang SUDAH ada di bill (dari GET). Baris ber-id
         * mempertahankan harga terkuncinya; baris tanpa id = baris baru dan
         * memakai harga katalog hari ini.
         */
        id: z.string().uuid().optional(),
        /**
         * PISAH PORSI: baris ini adalah baris BARU, tapi harga terkunci &
         * status dapurnya diwarisi dari baris bill yang disebut di sini.
         *
         * Sengaja TERPISAH dari `id`: `id` adalah kunci PASANGAN (baris lama
         * mana yang diperbarui baris ini) dan hakikatnya satu-ke-satu — dikirim
         * dua kali ditolak 400. `pisah_dari` adalah kunci WARISAN dan memang
         * boleh berulang: 3 porsi bisa jadi 2 + 1 yang dua-duanya menunjuk
         * baris asal yang sama.
         *
         * Tanpa jalur ini, memecah porsi di `PUT` memaksa porsi pecahannya jadi
         * baris baru berharga HARI INI — pembeli ditagih lebih mahal hanya
         * karena kasir menekan "bungkus satu", dan porsi yang sudah matang
         * kembali ke antrean dapur.
         */
        pisah_dari: z.string().uuid().nullish(),
        menu_id: z.string().uuid(),
        qty: z.number().positive().max(BATAS_QTY_BARIS),
        dine_in_override: z.boolean().nullish(),
        catatan: z.string().nullish(),
        /**
         * Add-on per porsi — hanya menentukan baris BARU. Baris yang sudah
         * tersimpan (ber-`id`, pasangan per menu, atau `pisah_dari`) memakai
         * snapshot-nya; kiriman yang berbeda ditolak 400. Tak dikirim = klien
         * lama → snapshot dipertahankan.
         */
        addons: PilihanAddonBody.optional(),
      }),
    )
    .min(1)
    .max(BATAS_BARIS_BILL),
}).strict();

/**
 * Meja dine-in itu sudah punya bill berjalan. DILEMPAR, bukan dipulangkan:
 * hasil yang dipulangkan disimpan sebagai "berhasil" untuk kuncinya, dan
 * percobaan berikutnya mendapat penolakan ini selamanya.
 */
class MejaSudahAdaBill extends Error {
  constructor(readonly bill: { id: string; mejaLabel: string | null }) {
    super("meja_sudah_ada_bill");
  }
}

/** `PUT` yang dijawab penolakan: klaim kuncinya dilepas, jawabannya sudah ada. */
class TakTersimpan extends Error {}

/**
 * Isi bill sudah lain dari yang dimuat layar pengirimnya (lihat `sidikBill`).
 * Dipulangkan, bukan dilempar, dan selalu sebelum ada yang ditulis. Klien
 * membaca `kode`; kalimatnya untuk kasir yang kliennya belum mengenal kode itu.
 */
const billBerubah = (error = "Bill ini baru saja berubah di perangkat lain. Buka ulang bill-nya, lalu simpan lagi.") => ({
  error,
  kode: "bill_berubah" as const,
});

const kunciTerpakai = () =>
  new HTTPException(400, {
    message: "client_ref ini sudah dipakai untuk perintah lain — kirim dengan kunci baru",
  });

/**
 * Pastikan semua menu milik perusahaan pemanggil & tersedia di cabang bill,
 * lalu kembalikan harga + nama katalognya untuk di-snapshot ke baris bill.
 * Harga SELALU dari server — nilai kiriman klien tidak dipercaya karena ini
 * yang nanti ditagih ke pembeli.
 */
async function validateMenus(
  companyId: string,
  branchId: string,
  items: { menu_id: string }[],
): Promise<Map<string, { nama: string; hargaJual: number }>> {
  const ids = [...new Set(items.map((i) => i.menu_id))];
  const rows = await db
    .select({ id: menus.id, nama: menus.nama, hargaJual: menus.hargaJual })
    .from(menus)
    .where(and(eq(menus.companyId, companyId), inArray(menus.id, ids)));
  if (rows.length !== ids.length) {
    throw new HTTPException(400, { message: "Ada menu yang tidak valid" });
  }
  // Pembatasan lokasi: tanpa baris = semua cabang; ada baris = whitelist.
  const batasan = await db
    .select({ menuId: menuBranches.menuId, branchId: menuBranches.branchId })
    .from(menuBranches)
    .where(inArray(menuBranches.menuId, ids));
  const cabangByMenu = new Map<string, string[]>();
  for (const b of batasan) {
    const list = cabangByMenu.get(b.menuId) ?? [];
    list.push(b.branchId);
    cabangByMenu.set(b.menuId, list);
  }
  for (const r of rows) {
    const cabang = cabangByMenu.get(r.id);
    if (cabang && !cabang.includes(branchId)) {
      throw new HTTPException(400, { message: `Menu "${r.nama}" tidak tersedia di cabang ini` });
    }
  }
  return new Map(rows.map((r) => [r.id, { nama: r.nama, hargaJual: r.hargaJual }]));
}

/** Resolusi meja → label snapshot (validasi milik cabang). */
async function resolveMeja(companyId: string, branchId: string, mejaId?: string | null) {
  if (!mejaId) {
    return {
      mejaId: null as string | null,
      mejaLabel: null as string | null,
      tipe: null as "dine_in" | "takeaway" | null,
    };
  }
  const [m] = await db
    .select({ id: meja.id, nama: meja.nama, tipe: meja.tipe })
    .from(meja)
    .where(and(eq(meja.id, mejaId), eq(meja.companyId, companyId), eq(meja.branchId, branchId)));
  if (!m) throw new HTTPException(404, { message: "Meja tidak ditemukan" });
  return { mejaId: m.id, mejaLabel: m.nama, tipe: m.tipe };
}

/**
 * `kurung` = cabang yang MENGURUNG pemanggil (null bila owner/admin).
 *
 * Tanpa parameter ini `GET /open-bill/:id` membalas 200 berisi bill cabang
 * lain — terukur: kasir "Pusat" membaca nama pelanggan & item milik "Cabang
 * Uji 46". Kurungannya diletakkan di sini, bukan di tiap pemanggil, karena
 * keempat pemanggilnya (detail, slip, bon, dan balasan sesudah PUT) menuju
 * keadaan yang sama.
 */
async function loadDetail(
  companyId: string,
  id: string,
  kurung: string | null,
): Promise<OpenBillDetail | null> {
  const [bill] = await db.select().from(openBills).where(eq(openBills.id, id));
  // Bill yang sudah ditutup (dibayar atau dibatalkan) tak lagi bisa dilanjutkan
  // kasir — sama seperti ia tak muncul di daftar. Barisnya tetap ada untuk
  // papan pesanan & jejak audit, tapi jalur kasir memperlakukannya hilang.
  if (!bill || bill.companyId !== companyId || bill.closedAt) return null;
  if (kurung && bill.branchId !== kurung) return null;
  const items = await db
    .select()
    .from(openBillItems)
    .where(eq(openBillItems.billId, id))
    .orderBy(openBillItems.pesananMasukAt, openBillItems.urutan, openBillItems.id);
  const addonPerBaris = kelompokkanAddon(
    await muatAddonBill(
      db,
      companyId,
      items.map((it) => it.id),
    ),
    (a) => a.openBillItemId,
  );
  return {
    id: bill.id, kanal: bill.kanal,
    meja_id: bill.mejaId,
    meja_label: bill.mejaLabel,
    nomor_antrean: bill.nomorAntrean,
    customer_nama: bill.customerNama,
    customer_wa: bill.customerWa,
    catatan: bill.catatan,
    sidik: sidikBill(bill, items),
    items: items.map((it) => ({
      id: it.id,
      menu_id: it.menuId,
      menu_nama: it.menuNama,
      harga_satuan: it.hargaSatuan,
      qty: it.qty,
      dine_in_override: it.dineInOverride,
      catatan: it.catatan,
      // Baris yang dibatalkan dapur (bahan habis) tetap dikirim — ia wajib ada
      // saat PUT, dan kasir perlu melihatnya — tapi statusnya ikut supaya
      // klien tahu baris itu tidak boleh ditagih.
      pesanan_status: it.pesananStatus,
      addons: (addonPerBaris.get(it.id) ?? []).map(addonBarisDto),
    })),
  };
}

/**
 * Jawaban untuk kiriman yang sudah tersimpan. Isinya dibaca SEGAR: kiriman
 * ulang bisa datang sesudah bill-nya berubah lagi, dibayar, atau dibatalkan.
 */
async function jawabTersimpan(
  c: Context<AppEnv>,
  id: string,
  status: 200 | 201,
  [apa, sesudahBatal]: [string, string],
  /** Penanda percobaan yang tersimpan di bawah kuncinya (lihat `BillBody.kiriman`). */
  kiriman?: string | null,
) {
  const companyId = c.get("auth").company_id!;
  const detail = await loadDetail(companyId, id, cabangTerikat(c));
  if (detail) return c.json(denganKiriman(detail, kiriman), status);
  const [bill] = await db
    .select({ saleId: openBills.saleId })
    .from(openBills)
    .where(and(eq(openBills.companyId, companyId), eq(openBills.id, id)));
  const dibayar = bill?.saleId != null;
  return c.json(
    {
      error: dibayar
        ? `${apa} tadi sudah tersimpan, dan bill-nya sudah dibayar.`
        : `${apa} tadi sudah tersimpan, tapi bill-nya sudah dibatalkan. ${sesudahBatal}`,
      kode: "bill_sudah_ditutup",
      sudah_dibayar: dibayar,
    },
    409,
  );
}

/** Tanpa kunci tak ada "kiriman yang sama" untuk ditandai. */
function tolakPenandaTanpaKunci({ kiriman, client_ref }: z.infer<typeof BillBody>) {
  if (kiriman && !client_ref) throw new HTTPException(400, { message: "kiriman butuh client_ref" });
}

/** Bill jawabannya, berikut penanda percobaan yang tersimpan bila kliennya mengirim satu. */
const denganKiriman = (detail: OpenBillDetail, kiriman?: string | null): OpenBillDetail =>
  kiriman ? { ...detail, kiriman_tersimpan: kiriman } : detail;

type BillItemInput = z.infer<typeof BillBody>["items"][number];
type KatalogHarga = Map<string, { nama: string; hargaJual: number }>;

/**
 * Penanda penyajian awal untuk papan dapur, DITURUNKAN dari perkataan kasir.
 *
 * `dine_in_override === false` berarti kasir sudah bilang "porsi ini dibungkus".
 * Dapur harus melihatnya dari kartu, bukan menebak: dulu `sajian_takeaway`
 * dibiarkan default `false`, jadi papan menandai SEMUA baris "🍽 Di tempat"
 * meski kasir sudah menandai salah satunya take away. Barisnya baru jadi benar
 * setelah dibayar (`createSale` memakai aturan yang sama) — dan itu terlambat:
 * makanannya sudah keluar di piring.
 */
function sajianDariKasir(dineInOverride: boolean | null | undefined): boolean {
  return !(dineInOverride ?? true);
}

/**
 * GERBANG "TOLAK PESANAN MELEBIHI STOK" pada titik MEMESAN.
 *
 * Setelan `companies.blokir_jual_minus` (bawaan MATI). Diperiksa di sini —
 * saat baris masuk bill — dan BUKAN saat bill dibayar: begitu bill disimpan
 * ia tayang di papan dapur dan masakannya dikerjakan. Menolak di kasir
 * berarti tamu yang sudah makan tak bisa membayar; menolak di sini berarti
 * pesanannya tak pernah masuk dapur, dan itu yang bisa ditindaklanjuti.
 *
 * `dineIn` per baris memakai basis yang sama dengan `createSale`: penanda
 * take-away baris (bila ada) mengalahkan tipe transaksi, sebab kemasan hanya
 * terpakai pada porsi yang benar-benar dibungkus.
 */
export async function pastikanStokCukup(
  companyId: string,
  branchId: string,
  items: { menu_id: string; qty: number; dine_in_override?: boolean | null; addons?: PilihanAddon[] }[],
  billDineIn: boolean,
  /** katalog yang sudah dimuat pemanggil — dipakai ulang, tak dimuat dua kali */
  katalog: KatalogMenu,
  dbx: Tx,
): Promise<void> {
  if (items.length === 0) return;
  const [company] = await dbx
    .select({ blokir: companies.blokirJualMinus })
    .from(companies)
    .where(eq(companies.id, companyId));
  if (!company?.blokir) return;
  // Perakitan keranjang → bahan dan kalimat penolakannya PINDAH RUMAH
  // 2026-09-06 (`penjualan/stok-keranjang.ts`). Keduanya dulu diketik ulang di
  // sini, sama persis dengan versi di `createSale` — dan sejak `POST
  // /penjualan/cek-stok` memulangkan kalimat yang sama sebelum Bayar, tiga
  // salinan yang harus tetap seragam adalah dua salinan terlalu banyak.
  //
  // `dine_in_override` per baris mengalahkan tipe bill — persis dasar biaya
  // yang dipakai `createSale` saat bill ini kelak dibayar; `kebutuhanKeranjang`
  // membaca medan `is_dine_in`, jadi barisnya dipetakan, bukan diserahkan
  // begitu saja.
  const butuh = kebutuhanKeranjang(
    katalog,
    items.map((it) => ({
      menu_id: it.menu_id,
      qty: it.qty,
      is_dine_in: it.dine_in_override,
      addons: it.addons,
    })),
    billDineIn,
  );
  // Pesanan bill lain (dan baris lama bill INI saat diperbarui) sudah memesan
  // bahannya — yang dicek hanya sisa yang masih bebas. `butuh` sendiri hanya
  // memuat baris BARU, jadi baris lama tak terhitung dua kali.
  const cadangan = await cadanganOpenBill(dbx, companyId, branchId, katalog);
  const kurang = await bahanKurang(dbx, companyId, branchId, butuh, cadangan);
  if (kurang.length > 0) {
    throw new HTTPException(400, { message: pesanStokKurang(kurang) });
  }
}

/**
 * Baris BARU: nama + harga di-snapshot dari katalog saat ini — harga TERMASUK
 * add-on terpilih, karena yang terkunci adalah harga yang disepakati pembeli.
 */
export function barisBaru(
  billId: string,
  it: BillItemInput,
  katalog: KatalogHarga,
  addons: AddonSnapBaris[],
  /** tempatnya di pesanan yang sedang disimpan, lihat `open_bill_items.urutan` */
  urutan: number,
  /** harga terkunci yang DIWARISI (pisah porsi) — bukan harga hari ini */
  hargaWarisan?: number,
) {
  const m = katalog.get(it.menu_id)!;
  let hargaSatuan: number;
  if (hargaWarisan !== undefined) {
    // Harga warisan sudah tersimpan di kolom yang sama, jadi pasti muat —
    // menjaga harga hari ini di sini menolak pecahan karena angka yang tak
    // pernah ditulis.
    hargaSatuan = hargaWarisan;
  } else {
    hargaSatuan = keSkalaKolom(m.hargaJual + hargaAddon(addons), SKALA_UANG_KOLOM);
    pastikanMuat(hargaSatuan, BATAS_HARGA, `Harga satuan "${m.nama}"`);
  }
  return {
    billId,
    menuId: it.menu_id,
    menuNama: m.nama,
    hargaSatuan,
    qty: it.qty,
    dineInOverride: it.dine_in_override ?? null,
    sajianTakeaway: sajianDariKasir(it.dine_in_override),
    catatan: it.catatan?.trim() || null,
    urutan,
  };
}

/** Add-on baris baru, diadili ketat terhadap konfigurasi hari ini. */
function addonBaru(katalogMenu: KatalogMenu, katalog: KatalogHarga, it: BillItemInput): AddonSnapBaris[] {
  return pastikanAddon(katalogMenu, { id: it.menu_id, nama: katalog.get(it.menu_id)!.nama }, it.addons);
}

/** Sisipkan snapshot add-on untuk baris-baris yang baru disisipkan (indeks sejajar). */
export async function simpanAddonBaris(
  tx: Tx,
  companyId: string,
  barisIds: string[],
  addons: AddonSnapBaris[][],
) {
  const pasangan = barisIds.flatMap((openBillItemId, i) => addons[i].map((a) => ({ openBillItemId, a })));
  if (pasangan.length === 0) return;
  await tx.insert(openBillItemAddons).values(
    pasangan.map(({ openBillItemId, a }) => ({
      openBillItemId,
      companyId,
      addonId: a.addonId,
      grupNama: a.grupNama,
      nama: a.nama,
      harga: a.harga,
      jumlah: a.jumlah,
      ingredientId: a.ingredientId,
      qtyBahan: a.qtyBahan,
      sortOrder: a.sortOrder,
    })),
  );
}

/**
 * PASANGAN CADANGAN (klien yang tak mengirim `id`): baris lama pertama yang
 * belum terpakai dengan menu yang sama — dan, bila kiriman menyebut `addons`,
 * dengan TANDA add-on yang sama. "Mie ayam + Extra mie" dan "Mie ayam" polos
 * adalah dua baris berbeda; menukar pasangannya berarti menukar harga
 * terkuncinya. Kiriman tanpa `addons` (klien lama) cocok per menu seperti dulu.
 */
function cocokPerMenu(
  lama: readonly { id: string; menuId: string; tanda: string }[],
  terpakai: ReadonlySet<string>,
  it: { menu_id: string; addons?: PilihanAddon[] },
): string | undefined {
  const tanda = it.addons === undefined ? null : tandaAddon(it.addons);
  return lama.find(
    (r) => !terpakai.has(r.id) && r.menuId === it.menu_id && (tanda === null || r.tanda === tanda),
  )?.id;
}

/** Isian layar yang belum tahu porsinya dipisah dapur: lihat `sertakanSisaPorsi`. */
const kenaliSisa = (items: BillItemInput[], tersimpan: Parameters<typeof sertakanSisaPorsi>[1]) =>
  sertakanSisaPorsi(items, tersimpan, {
    asal: (it) => it.id ?? it.pisah_dari,
    utama: (it) => it.id !== undefined,
    // `id` hanya boleh dikirim sekali; selebihnya pecahannya.
    atasNama: (it, id, pertama) =>
      pertama ? { ...it, id, pisah_dari: undefined } : { ...it, id: undefined, pisah_dari: id },
  });

// Gerbang stok berlaku untuk seluruh cabang. Kunci baris yang juga dikunci
// createSale sebelum meja dan bill, sampai reservasi bahan tersimpan.
export async function kunciCabangBill(tx: Tx, companyId: string, branchId: string) {
  await tx.select({ id: branches.id }).from(branches)
    .where(and(eq(branches.companyId, companyId), eq(branches.id, branchId))).for("update");
}

export const openBillRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    const rows = await db
      .select({
        id: openBills.id,
        // `meja_id` DI SAMPING label: label itu snapshot saat bill dibuat, jadi
        // mencocokkan bill ke meja lewat label akan gagal begitu mejanya diganti
        // nama — dan gagalnya SUNYI (kasir cuma tak melihat peringatan bill
        // ganda). Klien mencocokkan lewat id.
        meja_id: openBills.mejaId,
        meja_label: openBills.mejaLabel,
        nomor_antrean: openBills.nomorAntrean,
        customer_nama: openBills.customerNama,
        waktu: openBills.updatedAt,
        jumlah_item: sql<number>`COUNT(${openBillItems.id})::int`,
      })
      .from(openBills)
      .leftJoin(openBillItems, eq(openBillItems.billId, openBills.id))
      .where(
        and(
          eq(openBills.companyId, auth.company_id!),
          eq(openBills.branchId, branchId),
          // bill yang sudah dibayar/dibatalkan tidak lagi bisa dilanjutkan
          isNull(openBills.closedAt),
        ),
      )
      .groupBy(openBills.id)
      .orderBy(desc(openBills.updatedAt));
    const dto: OpenBillRow[] = rows.map((r) => ({
      id: r.id,
      meja_id: r.meja_id,
      meja_label: r.meja_label,
      nomor_antrean: r.nomor_antrean,
      customer_nama: r.customer_nama,
      jumlah_item: r.jumlah_item,
      waktu: (r.waktu as Date).toISOString(),
    }));
    return c.json(dto);
  })
  .get("/:id", async (c) => {
    const auth = c.get("auth");
    const detail = await loadDetail(auth.company_id!, c.req.param("id"), cabangTerikat(c));
    if (!detail) throw new HTTPException(404, { message: "Bill tidak ditemukan" });
    return c.json(detail);
  })
  /**
   * SLIP PESANAN bill ini — menu & jumlah saja, TANPA HARGA.
   *
   * Untuk klien yang tak bisa memakai `@kakarut/shared` (mobile Flutter): byte
   * ESC/POS-nya dirender server dan dipulangkan base64, siap dikirim ke printer.
   * Web menyusunnya sendiri dari paket shared.
   *
   * Memakai `loadDetail` yang sama dengan `GET /:id` — termasuk aturan bahwa
   * bill yang sudah ditutup diperlakukan hilang. Bill yang sudah dibayar punya
   * nomor nota, dan slipnya diambil dari `GET /penjualan/:id/slip`.
   */
  .get("/:id/slip", async (c) => {
    const auth = c.get("auth");
    const detail = await loadDetail(auth.company_id!, c.req.param("id"), cabangTerikat(c));
    if (!detail) throw new HTTPException(404, { message: "Bill tidak ditemukan" });

    const [comp] = await db
      .select({ nama: companies.nama, timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const branchId = await resolveBranchId(c);
    const [branch] = await db
      .select({ nama: branches.nama })
      .from(branches)
      .where(eq(branches.id, branchId));
    // Dine-in ditentukan TIPE MEJANYA, sama seperti di layar kasir — bill tak
    // menyimpan penandanya sendiri.
    const [m] = detail.meja_id
      ? await db.select({ tipe: meja.tipe }).from(meja).where(eq(meja.id, detail.meja_id))
      : [undefined];
    const dineIn = m ? m.tipe === "dine_in" : true;

    return c.json(
      responsSlip(
        {
          companyNama: comp?.nama ?? "",
          branchNama: branch?.nama ?? "",
          // Open bill belum bernomor — mejanya yang jadi identitas antar.
          nomor: null,
          waktu: waktuKertas(new Date(), comp?.timezone ?? "Asia/Jakarta"),
          isDineIn: dineIn,
          mejaLabel: labelMejaPesanan(detail.meja_label, detail.nomor_antrean),
          customerNama: detail.customer_nama,
          /*
           * Baris yang DIBATALKAN dapur tidak ikut. Slip ini perintah memasak,
           * bukan daftar tagihan: mencetak ulang baris yang sudah dibatalkan
           * (bahan habis) menyuruh dapur membuatnya lagi — persis yang
           * pembatalannya hendak cegah.
           */
          items: barisDitagih(detail.items, (it) => it.pesanan_status).map((it) => ({
              nama: it.menu_nama,
              qty: it.qty,
              tag:
                it.dine_in_override !== null && it.dine_in_override !== dineIn
                  ? it.dine_in_override
                    ? "DI"
                    : "TA"
                  : null,
              catatan: it.catatan,
              addons: it.addons.map((a) => ({ nama: a.nama, jumlah: a.jumlah })),
            })),
          catatan: detail.catatan,
          kasir: null,
        },
        opsiKertasDariQuery(c),
      ),
    );
  })
  /**
   * BON TAGIHAN bill ini — berharga, tapi BUKAN bukti pembayaran.
   *
   * Kertas yang diminta tamu saat selesai makan, untuk memeriksa pesanannya dan
   * tahu berapa yang harus disiapkan. Sesudah membayar ia menerima STRUK.
   *
   * HANYA ADA DI OPEN BILL, dan itu disengaja. Penjualan yang sudah tercatat
   * berarti uangnya sudah diterima; "bon tagihan" untuknya adalah kertas yang
   * menagih sesuatu yang sudah lunas. Yang dibutuhkan di sana cetak ulang
   * struk, yang memang sudah ada.
   *
   * Cakupan & 404 mengikuti `GET /:id` lewat `loadDetail` yang sama — termasuk
   * aturan bahwa bill yang sudah ditutup diperlakukan hilang.
   */
  .get("/:id/bon", async (c) => {
    const auth = c.get("auth");
    const detail = await loadDetail(auth.company_id!, c.req.param("id"), cabangTerikat(c));
    if (!detail) throw new HTTPException(404, { message: "Bill tidak ditemukan" });

    const [comp] = await db
      .select({
        nama: companies.nama,
        timezone: companies.timezone,
        pb1Enabled: companies.pb1Enabled,
        pb1Rate: companies.pb1Rate,
        negara: companies.negara,
      })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const pecahan = profilNegara(comp?.negara).pecahan;
    const branchId = await resolveBranchId(c);
    const [branch] = await db
      .select({ nama: branches.nama })
      .from(branches)
      .where(eq(branches.id, branchId));
    // Dine-in ditentukan TIPE MEJANYA, sama seperti di layar kasir dan di slip.
    const [m] = detail.meja_id
      ? await db.select({ tipe: meja.tipe }).from(meja).where(eq(meja.id, detail.meja_id))
      : [undefined];
    const dineIn = m ? m.tipe === "dine_in" : true;

    /*
     * Baris yang DIBATALKAN dapur tidak ikut — dan di sini alasannya lebih
     * keras daripada di slip pesanan.
     *
     * Di slip, membawa baris batal berarti menyuruh dapur memasaknya lagi. Di
     * sini artinya MENAGIH TAMU untuk makanan yang tak pernah datang. Pembatalan
     * biasanya terjadi karena bahannya habis, jadi tamunya justru orang yang
     * sudah dikecewakan sekali.
     */
    const ditagih = barisDitagih(detail.items, (it) => it.pesanan_status);
    const items = ditagih.map((it) => ({
        nama: it.menu_nama,
        qty: it.qty,
        hargaSatuan: it.harga_satuan,
        lineTotal: it.harga_satuan * it.qty,
        tag:
          it.dine_in_override !== null && it.dine_in_override !== dineIn
            ? it.dine_in_override
              ? "DI"
              : "TA"
            : null,
        catatan: it.catatan,
        addons: it.addons.map((a) => ({ nama: a.nama, jumlah: a.jumlah, harga: a.harga })),
      }));

    /*
     * Uangnya dihitung dengan rumus yang SAMA dengan `createSale` — `hitungPb1`
     * dari paket shared, bukan perkalian yang ditulis ulang di sini. Bon yang
     * angkanya lahir dari rumus kedua akan berselisih dengan struknya beberapa
     * rupiah karena pembulatan, dan tamu yang membandingkan dua kertas itulah
     * yang menemukannya.
     *
     * DISKON sengaja tidak ada: potongan baru diputuskan saat pembayaran, jadi
     * bon ini memang angka sebelum diskon — dan kertasnya mengatakan itu
     * sendiri di kakinya.
     */
    const subtotal = items.reduce((a, it) => a + it.lineTotal, 0);
    const pb1Amount = comp?.pb1Enabled ? hitungPb1(subtotal, comp.pb1Rate, pecahan) : 0;

    const { aturan: tersimpan, versi } = await bacaAturan(db, auth.company_id!);
    const aturan = aturanUntukCabang(tersimpan, branchId);
    const kutipan = versi ? hitungAturanKasir({aturan, kanal:detail.kanal ?? "toko", branch:branchId,
      items:ditagih.map(it=>({menu:it.menu_id ?? "",qty:it.qty,harga:it.harga_satuan,dineIn:it.dine_in_override ?? dineIn})),
      voucher:"",poin:0,diskonManual:0,member:false,pecahan,pb1Persen:comp?.pb1Enabled ? comp.pb1Rate : 0,
      jam:waktuDi(comp?.timezone ?? "Asia/Jakarta"), tanggal:tanggalDi(comp?.timezone ?? "Asia/Jakarta")}) : null;
    return c.json(
      responsBon(
        {
          negara: comp?.negara,
          companyNama: comp?.nama ?? "",
          branchNama: branch?.nama ?? "",
          waktu: waktuKertas(new Date(), comp?.timezone ?? "Asia/Jakarta"),
          isDineIn: dineIn,
          mejaLabel: labelMejaPesanan(detail.meja_label, detail.nomor_antrean),
          customerNama: detail.customer_nama,
          items,
          subtotal,
          diskon:kutipan?.diskon, service:kutipan?.service,
          diskonKeterangan: kutipan ? keteranganDiskonBon(kutipan) : null,
          pb1Amount:kutipan?.pb1 ?? pb1Amount,
          pb1Rate: comp?.pb1Enabled ? comp.pb1Rate : null,
          total: kutipan?.total ?? subtotal + pb1Amount,
          catatan: detail.catatan,
          kasir: null,
        },
        opsiKertasDariQuery(c),
      ),
    );
  })
  .post("/", zValidator("json", BillBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    tolakPenandaTanpaKunci(body);
    /**
     * SATU PESANAN = SATU BILL, walau jawabannya hilang di jalan. Klaimnya
     * diambil PALING AWAL: pada kiriman ulang, bill yang sudah berjalan di meja
     * itu justru bill pesanan ini sendiri, dan pemeriksaan di bawah akan
     * menolaknya. Yang disimpan hanya id-nya; isinya dibaca segar.
     */
    const hasil = await denganKlaimIdempoten(
      {
        companyId: auth.company_id!,
        clientRef: body.client_ref,
        userId: auth.sub,
        tipe: "open_bill",
      },
      async () => {
        const branchId = await branchUntukTulis(
          c,
          body.branch_id,
          "Kasir hanya boleh bill di cabangnya",
        );
        if (body.items.some((i) => i.pisah_dari)) {
          // Bill baru belum punya baris apa pun untuk diwarisi — mengizinkannya
          // hanya akan diam-diam memakai harga hari ini, jadi lebih jujur ditolak.
          throw new HTTPException(400, { message: "pisah_dari hanya berlaku saat memperbarui bill" });
        }
        const katalog = await validateMenus(auth.company_id!, branchId, body.items);
        const kanal = body.kanal ?? "toko";
        const versi = await bacaAturan(db, auth.company_id!);
        const aturan = aturanUntukCabang(versi.aturan, branchId);
        for (const [id,m] of katalog) m.hargaJual = hargaKanal(aturan,kanal,id,m.hargaJual);
        const katalogMenu = await loadKatalog(db, auth.company_id!);
        const addonPerItem = body.items.map((it) => addonBaru(katalogMenu, katalog, it));
        const { mejaId, mejaLabel, tipe } = await resolveMeja(auth.company_id!, branchId, body.meja_id);
        // Sesudah `resolveMeja`: tipe meja yang menentukan dine-in bill, dan
        // dine-in menentukan apakah bahan kemasan ikut terpakai.
        /**
         * SATU MEJA DINE-IN = SATU BILL BERJALAN.
         *
         * Selama masih ada bill belum dibayar di meja itu, pesanan tambahan WAJIB
         * masuk ke bill itu lewat `PUT /open-bill/:id` — bukan jadi bill kedua.
         * Alasannya dari lapangan: dua bill di satu meja bikin salah satu
         * tertinggal tak tertagih saat tamu pulang, dan kasir tak punya cara tahu
         * sampai selisih muncul di tutup kasir.
         *
         * `bill_id` ikut dikirim supaya klien bisa langsung menawarkan
         * "tambahkan ke bill ini" tanpa mencari sendiri.
         *
         * DUA PENGECUALIAN, keduanya penting:
         *
         * 1. **Meja takeaway (Ruang Tunggu) DIKECUALIKAN.** Seluruh pesanan bawa
         *    pulang cabang menunjuk ke satu baris takeaway yang tak bisa dihapus.
         *    Kalau ia ikut dijaga, satu bill bawa pulang yang terparkir akan
         *    memblokir SEMUA pesanan bawa pulang berikutnya — jalur itu mati.
         * 2. **Bill tanpa meja** tak punya apa pun untuk bertabrakan.
         *
         * Baris mejanya di-LOCK (`FOR UPDATE`) di dalam transaksi: tanpa itu dua
         * perangkat yang menyimpan bill bersamaan sama-sama melihat "belum ada
         * bill" lalu keduanya menyisipkan, dan aturan ini bocor persis di kondisi
         * yang paling mungkin terjadi — jam ramai.
         */
        return db.transaction(async (tx) => {
          await kunciCabangBill(tx,auth.company_id!,branchId);
          await pastikanStokCukup(auth.company_id!, branchId, body.items, tipe === "dine_in", katalogMenu, tx);
          // Kunci + periksa + sisipkan dalam SATU transaksi. Kalau pemeriksaannya
          // di transaksi terpisah, kuncinya lepas begitu transaksi itu commit dan
          // celah balapannya terbuka lagi tepat sebelum penyisipan.
          if (mejaId && tipe === "dine_in") {
            await tx.execute(sql`SELECT 1 FROM meja WHERE id = ${mejaId} FOR UPDATE`);
            const [ada] = await tx
              .select({ id: openBills.id, mejaLabel: openBills.mejaLabel })
              .from(openBills)
              .where(
                and(
                  eq(openBills.companyId, auth.company_id!),
                  eq(openBills.branchId, branchId),
                  eq(openBills.mejaId, mejaId),
                  isNull(openBills.closedAt),
                ),
              )
              .limit(1);
            if (ada) throw new MejaSudahAdaBill(ada);
          }
          const [bill] = await tx
            .insert(openBills)
            .values({
              companyId: auth.company_id!,
              branchId,
              mejaId,
              mejaLabel,
              kanal, komisiPersen: kanal === "toko" ? 0 : aturan.komisi[kanal] ?? 0,
              // Take away: nomor antrean baru (TA-1, TA-2, …) — banyak bill bawa
              // pulang berjalan bersamaan di satu meja "Kasir & Take Away".
              nomorAntrean:
                tipe === "takeaway"
                  ? await ambilNomorAntreanHariIni(tx, auth.company_id!, branchId)
                  : null,
              customerNama: body.customer_nama?.trim() || null,
              customerWa: body.customer_wa?.trim() || null,
              catatan: body.catatan?.trim() || null,
              createdBy: auth.sub,
            })
            .returning({ id: openBills.id });
          const disisip = await tx
            .insert(openBillItems)
            .values(body.items.map((it, i) => barisBaru(bill.id, it, katalog, addonPerItem[i], i)))
            .returning({ id: openBillItems.id });
          await simpanAddonBaris(
            tx,
            auth.company_id!,
            disisip.map((r) => r.id),
            addonPerItem,
          );
          return { id: bill.id, kiriman: body.kiriman };
        });
      },
    ).catch((e: unknown) => {
      if (e instanceof MejaSudahAdaBill) return e;
      throw e;
    });
    if (hasil instanceof MejaSudahAdaBill) {
      // Badan galat BERKODE — klien membaca `kode`, bukan teks pesannya.
      return c.json(
        {
          error: `${hasil.bill.mejaLabel ?? "Meja ini"} masih punya bill yang belum dibayar — tambahkan pesanan ke bill itu`,
          kode: "meja_sudah_ada_bill",
          bill_id: hasil.bill.id,
        },
        409,
      );
    }
    if (!hasil.data.id) throw kunciTerpakai();
    return jawabTersimpan(
      c,
      hasil.data.id,
      hasil.baru ? 201 : 200,
      ["Pesanan ini", "Simpan lagi untuk membuat bill baru."],
      hasil.data.kiriman,
    );
  })
  .put("/:id", zValidator("json", BillBody), async (c, next) => {
    /**
     * PERUBAHAN YANG DIULANG KARENA JAWABANNYA HILANG (UAT 2026-12-24, temuan 6).
     *
     * Dulu mengirimnya dua kali tanpa akibat. Sejak porsi tambahan pada sajian
     * yang sudah ditutup dapur dipisah jadi baris sendiri, layar yang tak
     * menerima jawabannya belum mengenal baris itu: kiriman yang sama persis
     * ditolak, seakan-akan kasir menghapusnya.
     *
     * Klaimnya di depan handler, bukan di dalamnya, supaya semua jalan
     * keluarnya (404, 409, 400, galat yang dilempar) terbaca dari satu jawaban.
     */
    const auth = c.get("auth");
    const id = c.req.param("id");
    const { client_ref: kunciKiriman, kiriman } = c.req.valid("json");
    tolakPenandaTanpaKunci(c.req.valid("json"));
    const hasil = await denganKlaimIdempoten(
      {
        companyId: auth.company_id!,
        clientRef: kunciKiriman,
        userId: auth.sub,
        tipe: "open_bill_ubah",
      },
      async () => {
        await next();
        if (!c.res.ok) throw new TakTersimpan();
        return { ubah: id, kiriman };
      },
    ).catch((e: unknown) => {
      if (e instanceof TakTersimpan) return null;
      throw e;
    });
    if (!hasil || hasil.baru) return; // jawabannya sudah di `c.res`
    if (hasil.data.ubah !== id) throw kunciTerpakai();
    return jawabTersimpan(c, id, 200, ["Perubahan ini", "Buat bill baru untuk pesanan ini."], hasil.data.kiriman);
  }, async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    const id = c.req.param("id");
    const [existing] = await db.select().from(openBills).where(eq(openBills.id, id));
    const kurung = cabangTerikat(c);
    if (
      !existing ||
      existing.companyId !== auth.company_id! ||
      (kurung && existing.branchId !== kurung)
    ) {
      throw new HTTPException(404, { message: "Bill tidak ditemukan" });
    }
    /**
     * BILL YANG SUDAH DITUTUP TAK BISA DISUNTING LAGI.
     *
     * Setiap jalur lain sudah menjaganya: `GET /open-bill/:id` memulangkan 404
     * (`loadDetail` menyaring `closedAt`), `DELETE` menyaring `closedAt` di
     * WHERE-nya, dan `createSale` menolak menagih bill yang sudah tertutup.
     * Hanya `PUT` yang tak ikut — dan itu jalur yang PALING mungkin dilewati,
     * karena layar kasir bisa saja masih memegang bill yang baru saja dibayar
     * atau dibatalkan perangkat lain.
     *
     * Akibatnya dua-duanya sunyi:
     *
     *   - Bill sudah DIBAYAR: barisnya sudah disalin ke `sale_items`, jadi
     *     tambahan yang ditulis ke sini tak pernah ditagih dan tak pernah tampil
     *     di kartu penjualan. Pesanannya hilang, tanpa galat.
     *   - Bill sudah DIBATALKAN: seluruh barisnya bertanda `batal`, lalu baris
     *     baru masuk dengan status hidup ke bill yang tak akan ditagih siapa pun.
     *
     * Dan di kedua kasus `loadDetail` di akhir handler memulangkan `null` —
     * jadi klien menerima 200 berisi `null` untuk tipe `OpenBillDetail`, lalu
     * `onSuccess` mengosongkan keranjang. Kasir melihat "tersimpan"; yang
     * tersimpan tak ada.
     *
     * 409 berkode, bukan 404: bill-nya ADA di layar kasir, jadi "tidak
     * ditemukan" cuma membingungkan. Dengan galat ini keranjang tak
     * dikosongkan, sehingga pesanannya masih bisa disimpan sebagai bill baru.
     */
    if (existing.closedAt) {
      return c.json(
        {
          error: existing.saleId
            ? "Bill ini sudah dibayar — pesanan tambahan harus dibuat sebagai transaksi baru."
            : "Bill ini sudah dibatalkan — buat bill baru untuk pesanan ini.",
          kode: "bill_sudah_ditutup",
          sudah_dibayar: existing.saleId !== null,
        },
        409,
      );
    }
    const lamaBaris = await db
      .select({
        id: openBillItems.id,
        menuId: openBillItems.menuId,
        qty: openBillItems.qty,
        catatan: openBillItems.catatan,
        dineInOverride: openBillItems.dineInOverride,
        sisaDariId: openBillItems.sisaDariId,
      })
      .from(openBillItems)
      .where(eq(openBillItems.billId, id));
    /*
     * LAYAR YANG TERTINGGAL DITOLAK DI DEPAN (UAT 2026-12-24, lanjutan temuan 6).
     *
     * Dari layar yang dimuat sebelum perangkat lain mengubah bill ini, pesanan
     * perangkat itu tampak seperti baris yang dibuang dan porsi tambahannya
     * seperti porsi yang dikurangi. Kasirnya lalu membaca "tidak bisa dihapus",
     * atau diminta alasan dan PIN pembatalan, untuk sesuatu yang tak pernah ia
     * sentuh. Catatan sajian, nama tamu, dan meja yang baru diubah di sana
     * kembali ke isi lamanya tanpa pesan apa pun (terukur 2026-12-26).
     *
     * Diperiksa lagi di dalam transaksi, di bawah kunci bill.
     */
    if (body.sidik && body.sidik !== sidikBill(existing, lamaBaris)) return c.json(billBerubah(), 409);
    const katalog = await validateMenus(auth.company_id!, existing.branchId, body.items);
    const kanal = existing.kanal;
    const versi = await bacaAturan(db, auth.company_id!);
    const aturan = aturanUntukCabang(versi.aturan, existing.branchId);
    for (const [id,m] of katalog) m.hargaJual = hargaKanal(aturan,kanal,id,m.hargaJual);
    const katalogMenu = await loadKatalog(db, auth.company_id!);
    const { mejaId, mejaLabel, tipe } = await resolveMeja(
      auth.company_id!,
      existing.branchId,
      body.meja_id,
    );
    /**
     * PINDAH MEJA ikut dijaga aturan "satu meja dine-in = satu bill".
     *
     * Tanpa ini larangan di `POST` cuma menutup pintu depan: kasir tetap bisa
     * membuat bill di meja lain lalu MEMINDAHKANNYA ke meja yang sudah punya
     * bill, dan mendarat di keadaan yang justru dilarang. `ne(id)` mengecualikan
     * bill ini sendiri — menyimpan ulang bill di mejanya sendiri harus tetap
     * boleh, itu justru jalur "tambahkan pesanan ke bill yang ada".
     */
    /**
     * BARIS BILL TAK BISA DIHAPUS LEWAT `PUT` — diperiksa SEBELUM apa pun
     * ditulis. Mengembalikan galat di tengah transaksi TIDAK me-rollback apa
     * yang sudah di-`update`, jadi pemasangan barisnya dihitung dulu di sini,
     * di luar transaksi penulisan.
     *
     * Bill tayang di papan dapur begitu disimpan, jadi setiap barisnya sudah
     * dilihat — bisa jadi sudah dimasak. Dulu baris yang tak berpasangan
     * di-hard-delete: pekerjaan dapur lenyap dari papan tanpa jejak siapa pun.
     *
     * Membatalkan satu sajian jalurnya
     * `POST /pesanan/open_bill/:id/item/:itemId/status {status:"batal"}` —
     * barisnya tetap ada, lengkap dengan pelaku & waktunya. Membatalkan SELURUH
     * bill tetap lewat `DELETE /open-bill/:id`.
     */
    const dikenali = kenaliSisa(body.items, lamaBaris);
    const tandaLama = new Map(
      [
        ...kelompokkanAddon(
          await muatAddonBill(
            db,
            auth.company_id!,
            lamaBaris.map((r) => r.id),
          ),
          (a) => a.openBillItemId,
        ),
      ].map(([barisId, list]) => [barisId, tandaAddon(list.map((a) => ({ id: a.addonId, jumlah: a.jumlah })))]),
    );
    const lamaCek = lamaBaris.map((r) => ({ ...r, tanda: tandaLama.get(r.id) ?? "" }));
    const terpakaiCek = new Set<string>();
    for (const it of dikenali) {
      if (it.id && lamaCek.some((r) => r.id === it.id)) terpakaiCek.add(it.id);
    }
    // Baris kiriman yang akan jadi baris BARU — gerbang stok & add-on hanya
    // menimbang ini.
    const akanBaru: BillItemInput[] = [];
    /*
     * Klien yang mengirim `client_ref` atau `sidik` menyebut id semua baris yang
     * ia kenal, jadi barisnya yang tanpa id memang pesanan baru. Menebak
     * pasangannya bisa jatuh ke baris yang baru ditambahkan perangkat lain, dan
     * menimpanya.
     */
    const cariPasangan = body.client_ref || body.sidik ? () => undefined : cocokPerMenu;
    for (const it of dikenali) {
      if (it.id || it.pisah_dari) continue;
      const cocok = cariPasangan(lamaCek, terpakaiCek, it);
      if (cocok) terpakaiCek.add(cocok);
      else akanBaru.push(it);
    }
    /*
     * Gerbang stok pada PUT hanya menimbang baris yang BENAR-BENAR BARU.
     *
     * Baris ber-`id` adalah baris lama yang dipertahankan, dan `pisah_dari`
     * adalah porsi yang dipecah dari baris yang sudah ada — dua-duanya sudah
     * masuk dapur saat dipesan dulu. Menghitungnya ulang di sini akan menolak
     * penyimpanan ulang bill yang tak menambah pesanan apa pun, hanya karena
     * stoknya sudah menipis sejak tadi.
     */
    // Add-on baris baru diadili SEBELUM transaksi dibuka — galatnya
    // menyebut add-on/grupnya, bukan "stok tak cukup".
    for (const it of akanBaru) addonBaru(katalogMenu, katalog, it);
    // `akanBaru`, bukan "semua yang tanpa id": baris tanpa id yang
    // DIPASANGKAN ke baris lama (klien lama, atau pasangan per tanda add-on)
    // sudah masuk dapur — menghitungnya lagi menolak penyimpanan ulang yang
    // tak menambah pesanan apa pun.
    const akanTerhapus = lamaCek.filter((r) => !terpakaiCek.has(r.id));
    if (akanTerhapus.length > 0) {
      // Pesan ditulis untuk KASIR, bukan developer: klien menampilkan `error`
      // apa adanya di snackbar, jadi yang membacanya orang yang sedang berdiri
      // di depan pelanggan.
      return c.json(
        {
          error:
            "Pesanan yang sudah masuk dapur tidak bisa dihapus dari sini — batalkan per sajian di Papan Pesanan.",
          kode: "baris_bill_tak_bisa_dihapus",
          item_ids: akanTerhapus.map((r) => r.id),
        },
        400,
      );
    }
    const konflik = await db.transaction(async (tx) => {
      await kunciCabangBill(tx,auth.company_id!,existing.branchId);
      /*
       * PEMERIKSAAN ULANG DI DALAM TRANSAKSI, di bawah kunci baris.
       *
       * `existing` di atas dibaca TANPA kunci dan di LUAR transaksi ini, jadi
       * penjaga `closedAt` yang memakainya hanya menangkap bill yang sudah
       * tertutup SEBELUM permintaan ini masuk. Bill yang dibayar atau
       * dibatalkan di sela pemeriksaan dan penulisan lolos begitu saja — dan
       * `UPDATE … WHERE id = :id` di bawah tak menyaring `closed_at`, jadi
       * tulisannya benar-benar mendarat.
       *
       * Jendelanya bukan teori: di antara keduanya ada `validateMenus`,
       * `resolveMeja`, dan pemeriksaan baris-tak-boleh-dihapus — semuanya
       * query terpisah. Dan justru inilah jalur yang paling mungkin dilewati,
       * karena layar kasir bisa saja masih memegang bill yang baru dibayar
       * perangkat lain.
       *
       * `FOR UPDATE` menyerempak dengan `createSale`, yang mengunci bill yang
       * sama saat menagihnya. Yang kalah menunggu lalu membaca keadaan yang
       * benar: kalau pembayaran menang, PUT ini membalas 409; kalau PUT
       * menang, pembayarannya ikut menagih baris yang baru ditambahkan.
       */
      const [kini] = await tx
        .select({
          closedAt: openBills.closedAt,
          saleId: openBills.saleId,
          mejaId: openBills.mejaId,
          customerNama: openBills.customerNama,
          customerWa: openBills.customerWa,
          catatan: openBills.catatan,
        })
        .from(openBills)
        .where(eq(openBills.id, id))
        .for("update");
      // Kasir lain bisa menerima pesanan QR sejak pemeriksaan di luar transaksi.
      // Belum ada yang ditulis, jadi cukup dipulangkan: jawabannya kini berkode.
      const [tambahanQr] = await tx.select({ id: openBillItems.id }).from(openBillItems)
        .where(and(eq(openBillItems.billId, id), eq(openBillItems.dariQr, true),
          notInArray(openBillItems.id, lamaBaris.map(r => r.id)))).limit(1);
      if (tambahanQr) return billBerubah("Ada tambahan pesanan meja. Buka ulang bill.");
      if (!kini || kini.closedAt) {
        // Sebab & bentuk badan persis sama dengan penjaga di atas — klien
        // sudah menanganinya, dan sebab baru justru terbaca asing olehnya.
        return {
          error: kini?.saleId
            ? "Bill ini sudah dibayar — pesanan tambahan harus dibuat sebagai transaksi baru."
            : "Bill ini sudah dibatalkan — buat bill baru untuk pesanan ini.",
          kode: "bill_sudah_ditutup",
          sudah_dibayar: kini?.saleId != null,
        };
      }
      /*
       * Barisnya dibaca di bawah kunci bill, SEBELUM apa pun ditulis: sidiknya
       * diadili dari sini, dan jawaban yang dipulangkan di tengah transaksi
       * tidak membatalkan `UPDATE` yang sudah jalan. Perangkat lain bisa
       * mengubah bill-nya di sela pemeriksaan di depan dan kunci ini.
       */
      const lama = await tx
        .select({
          id: openBillItems.id,
          menuId: openBillItems.menuId,
          menuNama: openBillItems.menuNama,
          hargaSatuan: openBillItems.hargaSatuan,
          qty: openBillItems.qty,
          catatan: openBillItems.catatan,
          pesananStatus: openBillItems.pesananStatus,
          pesananStatusAt: openBillItems.pesananStatusAt,
          pesananStatusOleh: openBillItems.pesananStatusOleh,
          dineInOverride: openBillItems.dineInOverride,
          sisaDariId: openBillItems.sisaDariId,
        })
        .from(openBillItems)
        .where(eq(openBillItems.billId, id));
      if (body.sidik && body.sidik !== sidikBill(kini, lama)) return billBerubah();

      /**
       * PINDAH MEJA ikut dijaga aturan "satu meja dine-in = satu bill".
       *
       * Tanpa ini larangan di `POST` cuma menutup pintu depan: kasir tetap bisa
       * membuat bill di meja lain lalu MEMINDAHKANNYA ke meja yang sudah punya
       * bill, dan mendarat di keadaan yang justru dilarang. `ne(id)` mengecualikan
       * bill ini sendiri — menyimpan ulang bill di mejanya sendiri harus tetap
       * boleh, itu justru jalur "tambahkan pesanan ke bill yang ada".
       *
       * Diperiksa DI DALAM transaksi penulisan, bukan di transaksi tersendiri
       * seperti dulu: kunci meja yang diambil lalu dilepas sebelum menulis tak
       * menjaga apa pun di antara keduanya — bill lain bisa mendarat di meja
       * itu tepat di sela tersebut. Sekarang kuncinya bertahan sampai
       * tulisannya selesai.
       */
      if (mejaId && tipe === "dine_in") {
        await tx.execute(sql`SELECT 1 FROM meja WHERE id = ${mejaId} FOR UPDATE`);
        const [ada] = await tx
          .select({ id: openBills.id, mejaLabel: openBills.mejaLabel })
          .from(openBills)
          .where(
            and(
              eq(openBills.companyId, auth.company_id!),
              eq(openBills.branchId, existing.branchId),
              eq(openBills.mejaId, mejaId),
              isNull(openBills.closedAt),
              ne(openBills.id, id),
            ),
          )
          .limit(1);
        if (ada) {
          return {
            error: `${ada.mejaLabel ?? "Meja itu"} masih punya bill yang belum dibayar — gabungkan pesanannya ke bill itu`,
            kode: "meja_sudah_ada_bill",
            bill_id: ada.id,
          };
        }
      }

      /**
       * KUNCI YANG TAK DIKIRIM = JANGAN SENTUH.
       *
       * Dulu setiap kolom di atas ditimpa tanpa syarat, jadi `PUT` menghapus
       * apa pun yang tak ikut dikirim klien — walau klien itu tak tahu-menahu
       * soal kolomnya. Pola persis yang sudah dicabut dari `PUT /menu/:id`
       * (yang dulu menghapus resep, foto, dan arsip menu).
       *
       * Dua kerugiannya nyata dan sunyi:
       *
       *   - `catatan` BILL tayang di kartu papan dapur
       *     (`pesanan/routes.ts` mengambil `openBills.catatan`), tapi layar
       *     kasir web tak pernah mengirimnya. Jadi catatan seperti "tamu
       *     alergi udang" — yang boleh jadi ditulis dari aplikasi mobile —
       *     lenyap dari layar dapur begitu kasir menambah satu pesanan lagi.
       *   - `meja_id` yang dihilangkan melepas bill dari mejanya. Mejanya lalu
       *     terlihat kosong, orang membuka bill kedua di sana, dan aturan
       *     "satu meja dine-in = satu bill" — yang dijaga ketat sampai
       *     `SELECT … FOR UPDATE` di dua tempat — bocor lewat pintu belakang.
       *     Bill yang terlepas itu justru yang paling mungkin tertinggal tak
       *     tertagih saat tamunya pulang.
       *
       * `null` EKSPLISIT tetap berarti "kosongkan" — zod membedakan kunci yang
       * absen (undefined) dari yang bernilai null, dan JSON tak bisa
       * mengirimkan undefined. Jadi menghapus nama tamu tetap bisa; yang
       * hilang hanyalah penghapusan yang tak pernah diminta siapa pun.
       */
      // Pindah ke take away → nomor antrean baru bila belum punya; pindah ke
      // dine-in → nomornya dilepas (meja itulah identitasnya). Meja tak
      // dikirim → nomor tak disentuh.
      const antreanBaru =
        body.meja_id === undefined
          ? undefined
          : tipe === "takeaway"
            ? (existing.nomorAntrean ??
              (await ambilNomorAntreanHariIni(tx, auth.company_id!, existing.branchId)))
            : null;
      await tx
        .update(openBills)
        .set({
          ...(body.meja_id !== undefined && { mejaId, mejaLabel }),
          ...(antreanBaru !== undefined && { nomorAntrean: antreanBaru }),
          ...(body.customer_nama !== undefined && {
            customerNama: body.customer_nama?.trim() || null,
          }),
          ...(body.customer_wa !== undefined && {
            customerWa: body.customer_wa?.trim() || null,
          }),
          ...(body.catatan !== undefined && { catatan: body.catatan?.trim() || null }),
          updatedAt: new Date(),
        })
        // `isNull(closedAt)` sebagai sabuk kedua di samping kunci di atas:
        // kalau kelak ada yang memindahkan pemeriksaannya, WHERE ini tetap
        // menolak menulis ke bill yang sudah ditutup.
        .where(and(eq(openBills.id, id), isNull(openBills.closedAt)));

      // Dulu: hapus-semua lalu sisipkan ulang. Itu membuang harga yang sudah
      // dikunci setiap kali bill disunting — persis bug yang sedang diperbaiki.
      // Sekarang tiap baris kiriman DIPASANGKAN ke baris lama:
      //   1. `id` eksplisit (dikirim klien baru) — pasangan yang pasti;
      //   2. sisanya dicocokkan per menu, urut, dari baris lama yang belum
      //      terpakai. Ini menjaga klien LAMA (yang tak tahu soal `id`) tetap
      //      mempertahankan harga terkunci alih-alih diam-diam menagih ulang
      //      dengan harga hari ini.
      // Baris lama yang tak berpasangan dihapus; baris kiriman yang tak dapat
      // pasangan = tambahan baru → memakai harga katalog hari ini.
      const lamaById = new Map(lama.map((r) => [r.id, r]));
      // Dibaca lagi di bawah kunci: dapur bisa memisah porsinya sesudah
      // pemeriksaan di luar transaksi. Dari sini ke bawah hanya ini yang dipakai.
      const items = kenaliSisa(body.items, lama);
      // Snapshot add-on baris lama — dibaca ulang DI DALAM transaksi, di bawah
      // kunci bill, sama seperti barisnya.
      const snapLama = kelompokkanAddon(
        await muatAddonBill(
          tx,
          auth.company_id!,
          lama.map((r) => r.id),
        ),
        (a) => a.openBillItemId,
      );
      const snapDari = (barisId: string): AddonSnapBaris[] => (snapLama.get(barisId) ?? []).map(snapDariBaris);
      const lamaBertanda = lama.map((r) => ({
        id: r.id,
        menuId: r.menuId,
        tanda: tandaAddon(snapDari(r.id).map((a) => ({ id: a.addonId, jumlah: a.jumlah }))),
      }));
      const pasangan = new Map<number, string>(); // indeks item kiriman → id baris lama
      const terpakai = new Set<string>();

      for (const [i, it] of items.entries()) {
        if (it.id && it.pisah_dari) {
          throw new HTTPException(400, {
            message: "Baris tidak boleh sekaligus memperbarui baris lama dan pisah dari baris lain",
          });
        }
        if (!it.pisah_dari) continue;
        const asal = lamaById.get(it.pisah_dari);
        if (!asal) throw new HTTPException(400, { message: "Baris asal pisah porsi tidak ditemukan" });
        if (asal.menuId !== it.menu_id) {
          throw new HTTPException(400, { message: "Baris asal pisah porsi beda menu" });
        }
        // Porsi pecahan membawa add-on baris asalnya — mi ayam "Extra mie"
        // yang dibungkus satu tetap "Extra mie".
        pastikanAddonSama(asal.menuNama, snapDari(asal.id), it.addons);
        void i;
      }
      for (const [i, it] of items.entries()) {
        if (!it.id) continue;
        const row = lamaById.get(it.id);
        // id asing / milik bill lain → jangan diam-diam jadi baris baru
        if (!row) throw new HTTPException(400, { message: "Baris bill tidak ditemukan" });
        if (row.menuId !== it.menu_id) {
          throw new HTTPException(400, { message: "Baris bill tidak cocok dengan menunya" });
        }
        if (terpakai.has(it.id)) {
          throw new HTTPException(400, { message: "Baris bill dikirim lebih dari sekali" });
        }
        // Add-on baris tersimpan TERKUNCI bersama harganya.
        pastikanAddonSama(row.menuNama, snapDari(row.id), it.addons);
        terpakai.add(it.id);
        pasangan.set(i, it.id);
      }
      for (const [i, it] of items.entries()) {
        // Baris pisah porsi SELALU baris baru — kalau ia ikut pencocokan
        // per-menu, ia akan merebut baris lama yang seharusnya jadi pasangan
        // baris lain, dan hasilnya bill kehilangan satu baris tanpa sebab.
        if (it.id || it.pisah_dari) continue;
        const cocok = cariPasangan(lamaBertanda, terpakai, it);
        if (cocok) {
          terpakai.add(cocok);
          pasangan.set(i, cocok);
        }
      }

      /*
       * PORSI TAMBAHAN PADA SAJIAN YANG SUDAH DITUTUP DAPUR = PESANAN BARU
       * (UAT 2026-12-24, lanjutan temuan 6).
       *
       * Dapur bisa membatalkan atau menyelesaikannya selagi bill-nya terbuka di
       * layar kasir. Layar itu belum tahu, jadi "satu lagi" datang sebagai qty
       * yang naik di baris yang sama. Dulu porsi itu ikut batal (tak dimasak,
       * tak ditagih) atau ikut selesai (ditagih, tapi dapurnya tak tahu), dan
       * jawabannya tetap 200. Yang sudah ditutup tetap sebanyak yang dilihat
       * dapur; selebihnya baris baru, dengan harga dan add-on yang sedang
       * terbaca di layar kasirnya.
       */
      const asalBaris = (i: number) => lamaById.get(pasangan.get(i) ?? items[i].pisah_dari ?? "");
      // Baris pasangannya dulu, baru pecahannya, apa pun urutan kirimannya.
      const pecahan = [...items.keys()].filter((i) => items[i].pisah_dari);
      const lebih = porsiPesananBaru(
        lama.map((r) => ({ id: r.id, qty: Number(r.qty), status: r.pesananStatus })),
        [...pasangan.keys(), ...pecahan].map((i) => ({
          kunci: i,
          asal: asalBaris(i)!.id,
          qty: items[i].qty,
        })),
      );
      const porsiTambahan = [...lebih].map(([i, qty]) => ({ it: { ...items[i], qty }, asal: asalBaris(i)! }));

      // Baru di sini semua porsi yang benar-benar baru diketahui.
      await pastikanStokCukup(
        auth.company_id!,
        existing.branchId,
        [
          ...akanBaru,
          ...porsiTambahan.map(({ it, asal }) => ({
            ...it,
            addons: snapDari(asal.id).flatMap((a) => (a.addonId ? [{ id: a.addonId, jumlah: a.jumlah }] : [])),
          })),
        ],
        tipe === "dine_in",
        katalogMenu,
        tx,
      );

      /*
       * MENGURANGI PORSI = MEMBATALKAN (keputusan pemilik 2026-12-12).
       *
       * Baris bill tak bisa dibuang lewat PUT, tapi qty-nya bisa diturunkan
       * — 3 porsi yang sudah dimasak jadi 1, tanpa alasan, tanpa PIN, tanpa
       * baris di Laporan Void & Refund, dan stok bahannya tak terpotong.
       * Porsi tiap baris lama = qty baris pasangannya + semua pecahan
       * `pisah_dari`-nya; yang hilang dihitung seperti pembatalan sajian.
       */
      const porsiDikirim = new Map<string, number>();
      for (const [i, it] of items.entries()) {
        const asal = pasangan.get(i) ?? it.pisah_dari ?? null;
        if (asal) porsiDikirim.set(asal, (porsiDikirim.get(asal) ?? 0) + it.qty);
      }
      const berkurang = lama
        .filter((r) => !dibatalkanDapur(r.pesananStatus))
        .map((r) => ({ ...r, kurang: Number(r.qty) - (porsiDikirim.get(r.id) ?? 0) }))
        .filter((r) => r.kurang > 1e-9);
      if (berkurang.length > 0) {
        const ringkasKurang = ringkasBatal(
          berkurang.map((r) => ({
            menuNama: r.menuNama,
            hargaSatuan: r.hargaSatuan,
            qty: r.kurang,
            status: r.pesananStatus,
          })),
        );
        const izinKurang = await periksaIzinBatal(auth, body.izin_batal ?? {}, ringkasKurang.nilai);
        if (izinKurang) {
          await catatPembatalan(tx, {
            companyId: auth.company_id!,
            branchId: existing.branchId,
            openBillId: id,
            labelBill:
              existing.mejaLabel ??
              (existing.nomorAntrean != null ? `TA-${existing.nomorAntrean}` : null) ??
              existing.customerNama,
            item: ringkasKurang.item,
            nilai: ringkasKurang.nilai,
            cakupan: "sajian",
            kasirId: existing.createdBy,
            userId: auth.sub,
            izin: izinKurang,
          });
        }
      }

      for (const [i, it] of items.entries()) {
        const barisId = pasangan.get(i);
        if (!barisId) continue;
        // hargaSatuan & menuNama SENGAJA tidak ikut diperbarui — itulah kuncinya
        const baruOverride = it.dine_in_override ?? null;
        /*
         * Penanda penyajian hanya ikut BERUBAH bila kasir memang mengubah
         * `dine_in_override` baris ini. Kalau nilainya sama, jangan disentuh:
         * dapur boleh sudah menekan 🥡/🍽 sendiri di papan, dan menimpanya
         * dengan nilai kasir yang tak berubah akan membatalkan keputusan itu
         * setiap kali kasir menambah satu pesanan lain ke bill yang sama.
         */
        const overrideBerubah = (lamaById.get(barisId)?.dineInOverride ?? null) !== baruOverride;
        await tx
          .update(openBillItems)
          .set({
            qty: it.qty - (lebih.get(i) ?? 0),
            dineInOverride: baruOverride,
            catatan: it.catatan?.trim() || null,
            ...(overrideBerubah ? { sajianTakeaway: sajianDariKasir(baruOverride) } : {}),
          })
          .where(eq(openBillItems.id, barisId));
      }
      // Penjaga terakhir. Kasus ini sudah ditolak 400 di atas sebelum transaksi
      // dibuka; kalau sampai ke sini berarti perhitungan pasangan di kedua
      // tempat berbeda — lebih baik gagal terdengar daripada menghapus baris
      // yang mungkin sudah dimasak.
      const dibuang = lama.filter((r) => !terpakai.has(r.id)).map((r) => r.id);
      if (dibuang.length > 0) {
        throw new HTTPException(500, {
          message: "Perhitungan baris bill tidak konsisten — perubahan dibatalkan",
        });
      }
      const baru = [
        ...items.flatMap((it, i) => {
          const qty = it.qty - (lebih.get(i) ?? 0);
          if (pasangan.has(i) || qty < 1e-9) return [];
          return [{ it: { ...it, qty }, asal: asalBaris(i), warisStatus: true }];
        }),
        ...porsiTambahan.map((p) => ({ ...p, warisStatus: false })),
      ];
      if (baru.length > 0) {
        // Pisah porsi dan porsi tambahan membawa snapshot add-on asalnya; baris
        // baru biasa memakai konfigurasi hari ini.
        const addonBaruPerItem = baru.map(({ it, asal }) =>
          asal ? snapDari(asal.id) : addonBaru(katalogMenu, katalog, it),
        );
        const disisip = await tx.insert(openBillItems).values(
          baru.map(({ it, asal, warisStatus }, bi) => {
            const dasar = barisBaru(id, it, katalog, addonBaruPerItem[bi], bi, asal?.hargaSatuan);
            if (!asal) return dasar;
            // `sajianTakeaway` SENGAJA tidak diwarisi: memecah porsi justru
            // dilakukan supaya penyajiannya BERBEDA. Penandanya lahir dari
            // `dine_in_override` baris ini saat bill dibayar.
            return {
              ...dasar,
              menuNama: asal.menuNama,
              // Porsi tambahan belum dikerjakan siapa pun, apa pun nasib asalnya.
              ...(warisStatus && {
                pesananStatus: asal.pesananStatus,
                pesananStatusAt: asal.pesananStatusAt,
                pesananStatusOleh: asal.pesananStatusOleh,
              }),
            };
          }),
        ).returning({ id: openBillItems.id });
        await simpanAddonBaris(
          tx,
          auth.company_id!,
          disisip.map((r) => r.id),
          addonBaruPerItem,
        );
      }
      return null;
    });
    if (konflik) return c.json(konflik, 409);
    const detail = await loadDetail(auth.company_id!, id, cabangTerikat(c));
    return c.json(detail && denganKiriman(detail, body.kiriman));
  })
  /**
   * BATALKAN bill (bukan hapus keras lagi).
   *
   * Sejak papan pesanan menayangkan bill ke seluruh cabang, penghapusan keras
   * membuat kartu lenyap tanpa jejak siapa pun — kebalikan dari riwayat
   * perubahan status yang justru diminta. Bill ditandai `batal` + `closed_at`,
   * jadi hilang dari pemilih kasir persis seperti dulu, tapi papan masih bisa
   * menampilkannya di kolom Batal lengkap dengan pelakunya.
   */
  .delete("/:id", async (c) => {
    const auth = c.get("auth");
    const sekarang = new Date();
    /*
     * PEMBATALAN SEBELUM BAYAR (2026-12-03): bill yang pesanannya sudah masuk
     * dapur hanya bisa dihapus dengan alasan + PIN owner/admin. Badan DELETE
     * opsional — bill kosong (atau yang barisnya sudah batal semua) tetap
     * bisa dihapus tanpa apa pun.
     */
    const mentah = await c.req.json().catch(() => ({}));
    const dibaca = IzinBatalBody.safeParse(mentah ?? {});
    if (!dibaca.success) {
      throw new HTTPException(400, { message: dibaca.error.issues[0]?.message ?? "Badan tidak sah" });
    }
    const [billnya] = await db
      .select({
        id: openBills.id,
        meja: openBills.mejaLabel,
        antrean: openBills.nomorAntrean,
        customer: openBills.customerNama,
        kasirId: openBills.createdBy,
        branchId: openBills.branchId,
      })
      .from(openBills)
      .where(
        and(
          eq(openBills.id, c.req.param("id")),
          eq(openBills.companyId, auth.company_id!),
          syaratCabang(c, openBills.branchId),
          isNull(openBills.closedAt),
        ),
      );
    const ringkas = billnya
      ? ringkasBatal(
          await db
            .select({
              menuNama: openBillItems.menuNama,
              hargaSatuan: openBillItems.hargaSatuan,
              qty: openBillItems.qty,
              status: openBillItems.pesananStatus,
            })
            .from(openBillItems)
            .where(eq(openBillItems.billId, billnya.id)),
        )
      : { nilai: 0, item: "" };
    const izin = await periksaIzinBatal(auth, dibaca.data, ringkas.nilai);
    const row = await db.transaction(async (tx) => {
      // Cabangnya dulu, sama seperti yang menyimpan, membayar, dan menandainya
      // di dapur. Tanpa itu keduanya bisa saling menunggu.
      if (billnya) await kunciCabangBill(tx, auth.company_id!, billnya.branchId);
      const [bill] = await tx
        .update(openBills)
        .set({ closedAt: sekarang })
        .where(
          and(
            eq(openBills.id, c.req.param("id")),
            eq(openBills.companyId, auth.company_id!),
            syaratCabang(c, openBills.branchId),
            isNull(openBills.closedAt),
          ),
        )
        .returning({ id: openBills.id, branchId: openBills.branchId });
      if (!bill) return null;
      // Status pengerjaan hidup PER BARIS, jadi membatalkan bill berarti
      // membatalkan setiap barisnya — kalau tidak, papan akan menurunkan status
      // kartunya dari baris yang masih "dikerjakan" dan menyuruh dapur membuat
      // pesanan yang sudah tak akan ditagih.
      await tx
        .update(openBillItems)
        .set({
          pesananStatus: "batal",
          pesananStatusAt: sekarang,
          pesananStatusOleh: auth.sub,
        })
        .where(eq(openBillItems.billId, bill.id));
      await tx.insert(pesananLogs).values({
        companyId: auth.company_id!,
        branchId: bill.branchId,
        openBillId: bill.id,
        aksi: "Dibatalkan (semua baris)",
        statusBaru: "batal",
        userId: auth.sub,
      });
      if (izin && billnya) {
        await catatPembatalan(tx, {
          companyId: auth.company_id!,
          branchId: bill.branchId,
          openBillId: bill.id,
          labelBill:
            billnya.meja ?? (billnya.antrean != null ? `TA-${billnya.antrean}` : null) ?? billnya.customer,
          item: ringkas.item,
          nilai: ringkas.nilai,
          cakupan: "bill",
          kasirId: billnya.kasirId,
          userId: auth.sub,
          izin,
        });
      }
      return bill;
    });
    if (!row) throw new HTTPException(404, { message: "Bill tidak ditemukan" });
    return c.json({ ok: true });
  });
