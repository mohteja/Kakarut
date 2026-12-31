import { keSkalaKolom, SKALA_QTY_BARIS_KOLOM, type SebabPenjualanGagal } from "@kakarut/shared";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import type { Tx } from "../../db/client";
import { companies, saleItems, sales, syncCommands } from "../../db/schema";
import { waktuDi } from "../../lib/time";
import { kelompokkanAddon, muatAddonPenjualan } from "../menu/addon";
import { DITAHAN, Ditahan } from "../sync/idempoten";
import type { PersiapanNota } from "./service";

/**
 * PEMBAYARAN KEMBAR DITAHAN DULU (laporan pemilik 2026-12-30).
 *
 * Satu pembelian tercatat tiga kali dalam satu menit: meja, tamu, dan isinya
 * sama. Di aplikasi HP sampai versi 1.0.1+12, `client_ref` milik LEMBAR
 * bayarnya, bukan pesanannya. Lembar yang tertutup selagi menunggu (satu ketukan
 * di sampingnya cukup) meninggalkan pesanannya di keranjang tanpa kabar apa pun,
 * padahal penjualannya tercatat. Kasir membayar lagi, kuncinya baru, dan bagi
 * idempotensi itu memang pembelian yang lain.
 *
 * Maka di sini yang dibandingkan ISINYA. Hanya kasir yang tahu apakah pembelian
 * yang sama persis itu pesanan yang tadi atau yang baru, jadi ia tidak ditolak:
 * ia diberi tahu nomor yang sudah tercatat, dan tekanan berikutnya diterima.
 *
 * Yang sengaja tidak ditahan:
 *
 *   · pembayaran open bill: barisnya sendiri yang menjaga (`bill_sudah_dibayar`);
 *   · susulan `/sync`: sudah terjadi di lapangan, dan aplikasi lama hanya bisa
 *     MENGHAPUS perintah yang ditolak dari antreannya;
 *   · kiriman tanpa `client_ref`: tekanan berikutnya tak bisa dikenali.
 */
export const JENDELA_KEMBAR_MENIT = 3;

/**
 * Tekanan yang datang secepat ini belum sempat membaca pesannya: ketukan ganda,
 * atau aplikasi yang mengulang sendiri kiriman yang jawabannya hilang.
 */
export const JEDA_PUTUSAN_MS = 2_000;

/**
 * Berapa KUNCI yang ditahan untuk satu penjualan sebelum kunci berikutnya
 * dibiarkan lewat. Aplikasi yang membuat kunci baru di tiap tekanan (HP sebelum
 * 18 Agustus 2026) tak pernah bisa menegaskan apa pun, dan kasirnya tak boleh
 * terkunci. Yang memegang kuncinya tak pernah sampai ke sini.
 */
export const BATAS_TAHAN = 3;

/** Pesanan sebanyak ini wajar dibeli berulang oleh orang yang berbeda. */
export const PORSI_WAJAR_BERULANG = 2;

/** Jauh di atas isi nota tiga menit satu kasir di satu meja. */
const BATAS_BARIS = 500;

/** Yang dititipkan di ledger selama sebuah `client_ref` ditahan. */
export interface JejakTahan {
  /** penjualan yang sudah disebutkan ke kasir */
  sale_id: string;
  /** kapan pertama kali disebutkan (ISO) */
  pada: string;
}

export function bacaJejak(titipan: unknown): JejakTahan | null {
  const t = titipan as Partial<JejakTahan> | null | undefined;
  return typeof t?.sale_id === "string" && typeof t.pada === "string" ? { sale_id: t.sale_id, pada: t.pada } : null;
}

/**
 * 400, bukan 409 seperti `PenjualanGagal`: aplikasi HP sebelum 4 Desember 2026
 * menutup lembar bayarnya pada setiap 409 yang TIDAK dikenalnya, dan sebab baru
 * pasti tidak dikenal. Kuncinya ikut hilang bersama pesannya, dan "tekan sekali
 * lagi" menjadi mustahil.
 */
export class PembayaranKembar extends Ditahan {
  constructor(kembar: { nomor: string; jam: string }, jejak: JejakTahan) {
    super(400, pesanKembar(kembar), "penjualan_kembar" satisfies SebabPenjualanGagal, jejak);
  }
}

/**
 * Tombolnya disebut persis seperti di layar, web maupun HP. "Tekan Bayar" akan
 * membawa kasir HP versi lama ke lembar bayar yang baru: kunci baru, dan ia
 * ditahan lagi.
 */
export function pesanKembar(kembar: { nomor: string; jam: string }): string {
  return (
    `Pesanan yang sama persis sudah dibayar pukul ${kembar.jam.replace(":", ".")} (${kembar.nomor}). ` +
    "Kalau ini pesanan yang tadi, kosongkan keranjangnya; struknya ada di Riwayat Transaksi. " +
    "Kalau ini pembelian baru, tekan Simpan & Cetak sekali lagi."
  );
}

const teks = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Sama, atau salah satunya kosong. Nama yang diketik di lembar bayar hilang
 * bersama lembarnya, jadi pembayaran keduanya bisa datang tanpa nama.
 */
export function takBerbeda(a: string | null | undefined, b: string | null | undefined): boolean {
  return !teks(a) || !teks(b) || teks(a) === teks(b);
}

export interface BarisPesanan {
  menuId: string;
  qty: number;
  isDineIn?: boolean | null;
  catatan?: string | null;
  addons: readonly { addonId: string | null; nama: string; jumlah: number }[];
}

/** Isi pesanan untuk dibandingkan. Urutan baris dan urutan add-on tak ikut. */
export function isiPesanan(baris: readonly BarisPesanan[]): string {
  return JSON.stringify(
    baris
      .map((b) =>
        JSON.stringify([
          b.menuId,
          // Yang belum tersimpan bisa berdesimal lebih banyak dari kolomnya.
          keSkalaKolom(b.qty, SKALA_QTY_BARIS_KOLOM),
          b.isDineIn ?? false,
          teks(b.catatan),
          b.addons.map((a) => JSON.stringify([a.addonId ?? a.nama, a.jumlah])).sort(),
        ]),
      )
      .sort(),
  );
}

interface Tamu {
  mejaId: string | null;
  customerNama: string | null;
  customerWa: string | null;
}

/**
 * Warung yang menjual segelas es teh tiap menit tak boleh menekan Bayar dua kali
 * untuk tiap gelas. Pesanan sekecil itu baru dianggap pesanan yang tadi bila
 * tamunya memang sama: meja makan, nama, atau WA-nya terisi di KEDUA nota.
 */
export function wajarBerulang(lama: Tamu, baru: Tamu & { isDineIn: boolean }, porsi: number): boolean {
  const sama = (a: string | null, b: string | null) => teks(a) !== "" && teks(a) === teks(b);
  const tamuSama =
    (baru.isDineIn && sama(lama.mejaId, baru.mejaId)) ||
    sama(lama.customerNama, baru.customerNama) ||
    sama(lama.customerWa, baru.customerWa);
  return !tamuSama && porsi <= PORSI_WAJAR_BERULANG;
}

/** Kasir sudah diberi tahu soal penjualan INI, dan sempat membacanya. */
export function sudahDitegaskan(jejak: JejakTahan | null, saleId: string, kini: number): boolean {
  return jejak?.sale_id === saleId && kini - Date.parse(jejak.pada) >= JEDA_PUTUSAN_MS;
}

/**
 * Lempar `PembayaranKembar` bila nota yang siap disimpan ini sama persis dengan
 * yang baru saja dibayar.
 *
 * Totalnya sengaja tak dibandingkan. Diskon, voucher, dan poin diketik di lembar
 * bayar juga, jadi pembayaran keduanya bisa datang dengan harga penuh.
 *
 * Dipanggil di dalam transaksi penjualannya, sesudah `siapkanPenjualan` mengunci
 * baris cabangnya: pembayaran pertama yang masih dikerjakan server ditunggu
 * dulu, jadi dua kiriman yang datang bersamaan pun tetap saling melihat.
 */
export async function tahanKembar(tx: Tx, siap: PersiapanNota, jejak: JejakTahan | null): Promise<void> {
  const { nota, itemRows, addonRows } = siap;
  const sejak = sql`now() - make_interval(mins => ${JENDELA_KEMBAR_MENIT})`;
  const baris = await tx
    .select({
      saleId: sales.id,
      nomor: sales.nomor,
      waktu: sales.waktu,
      mejaId: sales.mejaId,
      customerNama: sales.customerNama,
      customerWa: sales.customerWa,
      catatanNota: sales.catatan,
      pos: sales.pos,
      itemId: saleItems.id,
      menuId: saleItems.menuId,
      qty: saleItems.qty,
      isDineIn: saleItems.isDineIn,
      catatan: saleItems.catatan,
    })
    .from(sales)
    .innerJoin(saleItems, eq(saleItems.saleId, sales.id))
    .where(
      and(
        eq(sales.companyId, nota.companyId),
        eq(sales.branchId, nota.branchId),
        nota.mejaId ? eq(sales.mejaId, nota.mejaId) : isNull(sales.mejaId),
        gte(sales.waktu, sejak),
        eq(sales.cashierUserId, nota.cashierUserId),
        eq(sales.isDineIn, nota.isDineIn),
        // Nota yang sudah dikoreksi kasir tak menahan pembayaran penggantinya.
        eq(sales.refundTotal, 0),
        isNull(sales.dibatalkanAt),
        isNull(sales.deletedAt),
      ),
    )
    .orderBy(desc(sales.waktu), desc(sales.nomor), saleItems.id)
    .limit(BATAS_BARIS);

  const kanal = nota.pos?.kanal ?? "toko";
  const porsi = keSkalaKolom(itemRows.reduce((n, b) => n + b.qty, 0), SKALA_QTY_BARIS_KOLOM);
  const calon = baris.filter(
    (b) =>
      (b.pos?.kanal ?? "toko") === kanal &&
      !wajarBerulang(b, nota, porsi) &&
      takBerbeda(b.customerNama, nota.customerNama) &&
      takBerbeda(b.customerWa, nota.customerWa) &&
      takBerbeda(b.catatanNota, nota.catatan),
  );
  if (calon.length === 0) return;

  const addon = kelompokkanAddon(
    await muatAddonPenjualan(tx, nota.companyId, calon.map((b) => b.itemId)),
    (a) => a.saleItemId,
  );
  const ini = isiPesanan(itemRows.map((b, i) => ({ ...b, addons: addonRows[i] })));
  const perNota = new Map<string, typeof calon>();
  for (const b of calon) perNota.set(b.saleId, [...(perNota.get(b.saleId) ?? []), b]);
  const kembar = [...perNota.values()].find(
    (isi) => isiPesanan(isi.map((b) => ({ ...b, addons: addon.get(b.itemId) ?? [] }))) === ini,
  )?.[0];
  if (!kembar || sudahDitegaskan(jejak, kembar.saleId, Date.now())) return;

  const [tertahan] = await tx
    .select({ kunci: sql<number>`count(*)::int` })
    .from(syncCommands)
    .where(
      and(
        eq(syncCommands.companyId, nota.companyId),
        gte(syncCommands.createdAt, sejak),
        DITAHAN,
        sql`${syncCommands.hasilJson} -> 'tahan' ->> 'sale_id' = ${kembar.saleId}`,
      ),
    );
  if (tertahan.kunci >= BATAS_TAHAN) return;

  const [usaha] = await tx
    .select({ zona: companies.timezone })
    .from(companies)
    .where(eq(companies.id, nota.companyId));
  throw new PembayaranKembar(
    { nomor: kembar.nomor, jam: waktuDi(usaha.zona, kembar.waktu) },
    // Yang menekan terlalu cepat tetap dihitung dari kabar PERTAMANYA: kasir yang
    // mengetuk terus-menerus tak boleh mengundur jedanya sendiri tanpa akhir.
    jejak?.sale_id === kembar.saleId ? jejak : { sale_id: kembar.saleId, pada: new Date().toISOString() },
  );
}
