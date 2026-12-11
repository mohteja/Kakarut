import { porsiBersih } from "../penjualan/porsi-bayar";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, sql, sum } from "drizzle-orm";
import { Hono } from "hono";
import { alias } from "drizzle-orm/pg-core";
import { HTTPException } from "hono/http-exception";
import {
  AMBANG_SELISIH_PERSEN,
  hargaPerUnit,
  KANAL_PENJUALAN,
  KATEGORI_WASTE,
  teksAlasanBatal,
  teksAlasanDiskon,
  lewatTargetDurasi,
  nilaiSelisihPemakaian,
  takaranSaran,
  urutMenuLaris,
} from "@kakarut/shared";
import type {
  BasisBep,
  BepResult,
  JenisMenu,
  LaporanDurasiPesanan,
  LaporanHarian,
  LaporanPembelian,
  LaporanPerJenisRow,
  LaporanPerKanalRow,
  LaporanSelisihPemakaian,
  SelisihPemakaianRow,
  MenuLaris,
  MenuLarisRow,
  AddonLarisRow,
} from "@kakarut/shared";
import type {
  DiskonRow,
  LaporanDiskon,
  LaporanTutupToko,
  LaporanVoidRefund,
  PerMetode,
  TutupTokoShiftRow,
  VoidRefundRow,
} from "@kakarut/shared";
import { kasSistem, rekapWindow, statusSelisih } from "../shift/routes";
import { db } from "../../db/client";
import { rapatkanJam } from "./per-jam";
import {
  companies,
  ingredients,
  menuCategories,
  menuComponents,
  menus,
  productions,
  saleConsumptions,
  saleItemAddons,
  saleItems,
  saleRefunds,
  sales,
  branches,
  shifts,
  suppliers,
  users,
} from "../../db/schema";
import type { Context } from "hono";
import { resolveBranchId, type AppEnv } from "../../middleware/auth";
import { tanggalQuery } from "../../lib/tanggal-query";
import { iso, tanggalDi } from "../../lib/time";

/**
 * Riwayat penyelesaian sajian yang dikirim ke layar Lama Pesanan.
 *
 * Angkanya tak berubah; yang berubah, daftarnya kini mengaku lewat
 * `riwayat_terpotong` di badan balasan. Bentuk objek, jadi idiomnya kunci
 * badan — bukan header (lihat `lib/potong.ts`).
 */
const BATAS_RIWAYAT_DURASI = 200;
import { omzetDitagihSql, sumQtyDitagihSql } from "../../lib/porsi-ditagih";
import { rataPerPorsi } from "../../lib/bep";
import { loadKatalog, toMenuDto } from "../menu/service";

/** Pengali paket untuk dibaca orang: 1 → "1", 1.5 → "1,5". */
const formatPengali = (n: number) => String(Number(n.toFixed(3))).replace(".", ",");

/** Terima hanya tanggal format YYYY-MM-DD; selain itu undefined. */
/*
 * DULU: `(s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined)` — bentuk saja.
 * `2026-02-30` lolos, masuk SQL, dan Postgres menolaknya: terukur
 * `GET /laporan?dari=2026-02-30` → **500 "Terjadi kesalahan pada server"**,
 * di SELURUH rute `/laporan/*`. Sekarang satu rumah, dan tanggal yang ADA
 * tapi tak sah dibalas 400 yang menyebut paramnya.
 */
const tglValid = (c: Context<AppEnv>, nama: string) => tanggalQuery(c, nama);

/**
 * Kondisi cabang untuk laporan: kasir selalu terkunci ke cabangnya; owner/admin
 * boleh memilih satu cabang via ?branch_id=<id>, atau "Semua cabang" via
 * ?branch_id=all (tanpa filter cabang → gabungan seluruh cabang perusahaan).
 */
/** Shift yang dibuka dalam SATU hari — langit-langit pengaman, bukan potongan. */
const BATAS_SHIFT_TUTUP_TOKO = 200;

/** Langit-langit daftar Laporan Void & Refund (kejadian per periode). */
const BATAS_VOID_REFUND = 2000;

async function branchCondLaporan(c: Context<AppEnv>) {
  const auth = c.get("auth");
  if (auth.role !== "cashier" && c.req.query("branch_id") === "all") return undefined;
  const branchId = await resolveBranchId(c);
  return eq(sales.branchId, branchId);
}

/** Sama seperti branchCondLaporan tetapi untuk tabel productions (jalur pembelian). */
async function branchCondPembelian(c: Context<AppEnv>) {
  const auth = c.get("auth");
  if (auth.role !== "cashier" && c.req.query("branch_id") === "all") return undefined;
  const branchId = await resolveBranchId(c);
  return eq(productions.branchId, branchId);
}

export const laporanRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const auth = c.get("auth");
    const branchCond = await branchCondLaporan(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
    const satuHari = tglValid(c, "tanggal"); // kompatibilitas ?tanggal=
    const sampai = tglValid(c, "sampai") ?? satuHari ?? today;
    const dari = tglValid(c, "dari") ?? satuHari ?? sampai;

    const saleFilter = and(
      eq(sales.companyId, auth.company_id!),
      branchCond,
      gte(sales.saleDate, dari),
      lte(sales.saleDate, sampai),
      isNull(sales.deletedAt),
    );

    const [agg] = await db
      .select({
        omzet: sum(sales.subtotal),
        /*
         * OMZET SEBELUM REFUND, dihitung di sini — bukan di layar.
         *
         * `LaporanPage` dulu menulis "sebelum refund, omzetnya {omzet +
         * total_refund}": menjumlahkan omzet KOTOR (Σ subtotal) dengan
         * nominal refund yang BERSIH (sudah dipotong diskon, ditambah PB1).
         * Terukur §286: omzet 48.000 + refund 46.200 = 94.200 di layar,
         * padahal Σ subtotal sebelum refund 92.000. `subtotal_asal` adalah
         * jangkar yang diisi sekali pada refund pertama (`refund.ts`), jadi
         * COALESCE-nya persis "subtotal seperti sebelum refund mana pun".
         */
        omzetSebelumRefund: sql<number>`COALESCE(SUM(COALESCE(${sales.subtotalAsal}, ${sales.subtotal})), 0)::float8`,
        diskon: sum(sales.diskon),
        pb1: sum(sales.pb1Amount),
        service: sum(sales.serviceAmount),
        totalHpp: sum(sales.totalHpp),
        jumlah: sql<number>`count(*)::int`,
      })
      .from(sales)
      .where(saleFilter);

    /*
     * REFUND, DIBUKUKAN AKRUAL: ditautkan ke tanggal PENJUALAN aslinya lewat
     * `saleFilter` (yang menyaring `sales.sale_date`), bukan ke tanggal uangnya
     * keluar laci. Refund hari ini atas nota bulan lalu karena itu muncul di
     * laporan BULAN LALU — periode yang omzetnya memang ikut menyusut.
     *
     * Angkanya PENJELAS, bukan potongan kedua: `agg.omzet` di atas sudah bersih
     * (`sales.subtotal` disusutkan tiap refund). Tanpa baris ini laporan periode
     * lampau bisa mengecil sendiri tanpa satu pun keterangan — dan itu persis
     * bentuk kesalahan yang paling sulit dilacak, sebab tak ada yang salah di
     * layar, cuma angkanya beda dari yang diingat orang.
     */
    const [aggRefund] = await db
      .select({
        nominal: sum(saleRefunds.nominal),
        jumlah: sql<number>`count(*)::int`,
      })
      .from(saleRefunds)
      .innerJoin(sales, eq(saleRefunds.saleId, sales.id))
      .where(saleFilter);

    // Porsi & omzet SESUDAH refund. Angka besar di atas (`agg`) datang dari
    // `sales`, yang memang disusutkan tiap refund; rincian per menu ini dulu
    // menjumlah `sale_items` mentah, jadi satu layar memuat dua angka yang
    // berselisih persis sebesar uang yang sudah dikembalikan.
    /*
     * JENIS MAKANAN/MINUMAN (permintaan pemilik 2026-11-12: "pemisahan laporan
     * pendapatan makanan dan minuman") — dari kategori menu SAAT INI, aturan
     * yang sama dengan papan pesanan: menu/kategori yang sudah tiada →
     * makanan. Terkurung perusahaan di kedua join.
     */
    const jenisExpr = sql<JenisMenu>`COALESCE(${menuCategories.jenis}, 'makanan')`;
    const itemTerjual = await db
      .select({
        menu_nama: saleItems.menuNama,
        jenis: jenisExpr,
        qty: sumQtyDitagihSql,
        omzet: omzetDitagihSql,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .leftJoin(menus, and(eq(menus.id, saleItems.menuId), eq(menus.companyId, auth.company_id!)))
      .leftJoin(
        menuCategories,
        and(eq(menuCategories.id, menus.categoryId), eq(menuCategories.companyId, auth.company_id!)),
      )
      .where(saleFilter)
      .groupBy(saleItems.menuNama, sql`2`)
      .orderBy(desc(omzetDitagihSql));

    const hppDitagihSql = sql<number>`COALESCE(SUM(${saleItems.hppSatuan} * GREATEST(${saleItems.qty} - ${saleItems.qtyRefund}, 0)), 0)::float8`;
    const perJenisRows = await db
      .select({
        jenis: jenisExpr,
        qty: sumQtyDitagihSql,
        omzet: omzetDitagihSql,
        hpp: hppDitagihSql,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .leftJoin(menus, and(eq(menus.id, saleItems.menuId), eq(menus.companyId, auth.company_id!)))
      .leftJoin(
        menuCategories,
        and(eq(menuCategories.id, menus.categoryId), eq(menuCategories.companyId, auth.company_id!)),
      )
      .where(saleFilter)
      .groupBy(sql`1`);
    // Kedua jenis SELALU ada (0 bila tak terjual) — "minuman: Rp0" adalah
    // jawaban, baris yang hilang bukan.
    const totalJenis = perJenisRows.reduce((t, r) => t + Number(r.omzet ?? 0), 0);
    const perJenis: LaporanPerJenisRow[] = (["makanan", "minuman"] as const).map((jenis) => {
      const r = perJenisRows.find((x) => x.jenis === jenis);
      const omzetJ = Number(r?.omzet ?? 0);
      const hppJ = Number(r?.hpp ?? 0);
      return {
        jenis,
        qty: Number(r?.qty ?? 0),
        omzet: omzetJ,
        hpp: hppJ,
        laba_kotor: omzetJ - hppJ,
        persen: totalJenis > 0 ? Math.round((omzetJ / totalJenis) * 100) : 0,
      };
    });

    const konsumsi = await db
      .select({
        nama: ingredients.nama,
        slug: ingredients.slug,
        qty: sum(saleConsumptions.qty),
      })
      .from(saleConsumptions)
      .innerJoin(sales, eq(saleConsumptions.saleId, sales.id))
      .innerJoin(ingredients, eq(saleConsumptions.ingredientId, ingredients.id))
      .where(saleFilter)
      .groupBy(ingredients.nama, ingredients.slug)
      .orderBy(desc(sum(saleConsumptions.qty)));

    // rekap uang masuk per metode bayar (total = nilai yang benar-benar dibayar)
    // Pembayaran campuran (2026-12-11): satu transaksi bisa menyumbang ke dua
    // metode — `jumlah` per metode menghitung transaksi yang porsinya > 0, dan
    // totalnya porsi bersih (lihat `porsiBersih`).
    const [pm] = await db
      .select({
        tunai: sql<number>`COALESCE(SUM(${porsiBersih("tunai")}), 0)::float8`,
        qris: sql<number>`COALESCE(SUM(${porsiBersih("qris")}), 0)::float8`,
        transfer: sql<number>`COALESCE(SUM(${porsiBersih("transfer")}), 0)::float8`,
        nTunai: sql<number>`count(*) FILTER (WHERE ${sales.bayarTunai} > 0)::int`,
        nQris: sql<number>`count(*) FILTER (WHERE ${sales.bayarQris} > 0)::int`,
        nTransfer: sql<number>`count(*) FILTER (WHERE ${sales.bayarTransfer} > 0)::int`,
      })
      .from(sales)
      .where(saleFilter);
    const perMetode = (
      [
        { metode: "tunai" as const, jumlah: Number(pm?.nTunai ?? 0), total: Number(pm?.tunai ?? 0) },
        { metode: "qris" as const, jumlah: Number(pm?.nQris ?? 0), total: Number(pm?.qris ?? 0) },
        { metode: "transfer" as const, jumlah: Number(pm?.nTransfer ?? 0), total: Number(pm?.transfer ?? 0) },
      ] as const
    )
      .filter((r) => r.jumlah > 0)
      // terbesar dulu
      .sort((a, b) => (a.total < b.total ? 1 : a.total > b.total ? -1 : 0));

    /*
     * SEBARAN PER JAM. Ember jamnya dihitung di ZONA PERUSAHAAN, bukan UTC:
     * server berjalan UTC, jadi `EXTRACT(HOUR FROM waktu)` akan menggeser
     * seluruh grafik tujuh jam di WIB — penjualan jam 19 tampil di jam 12, dan
     * "jam ramai" yang dibaca pemilik warung jadi jam yang salah.
     *
     * Disaring `saleFilter` yang sama dengan agregat di atas, jadi cacah di
     * grafik ini dijamin berjumlah sama dengan kartu "Transaksi".
     */
    const tzPerusahaan = company?.timezone ?? "Asia/Jakarta";
    const jamExpr = sql<number>`EXTRACT(HOUR FROM (${sales.waktu} AT TIME ZONE ${tzPerusahaan}))::int`;
    const perJamRows = await db
      .select({
        jam: jamExpr,
        jumlah: sql<number>`count(*)::int`,
        omzet: sql<number>`COALESCE(SUM(${sales.subtotal}), 0)::float8`,
      })
      .from(sales)
      .where(saleFilter)
      /*
       * `GROUP BY 1`, bukan mengulang ekspresinya.
       *
       * Drizzle merender kolom yang sama dengan cara BERBEDA di dua tempat:
       * di daftar SELECT ia keluar `"waktu"` (tanpa nama tabel), di GROUP BY
       * ia keluar `"sales"."waktu"`. Bagi Postgres itu dua ekspresi yang tak
       * sama, dan hasilnya 42803 — "column sales.waktu must appear in the
       * GROUP BY clause" — pada kueri yang JELAS sudah punya GROUP BY.
       *
       * Ordinal menunjuk kolom keluaran pertama apa pun bentuk renderannya,
       * jadi kedua sisi tak mungkin lagi berbeda. Ditemukan dengan membuka
       * halamannya, bukan dari typecheck: bentuknya sah di TypeScript.
       */
      .groupBy(sql`1`)
      .orderBy(sql`1`);

    // Perapatannya di `per-jam.ts` supaya bisa diuji tanpa Postgres.
    const perJam = rapatkanJam(
      perJamRows.map((r) => ({
        jam: Number(r.jam),
        jumlah: Number(r.jumlah ?? 0),
        omzet: Number(r.omzet ?? 0),
      })),
    );

    /*
     * PER KANAL (2026-12-11). Komisi dihitung dari baris penjualan sendiri:
     * bersih (subtotal − diskon, sudah menyusut oleh refund) × persen yang
     * DISALIN saat transaksi — mengubah setelan komisi hari ini tak menulis
     * ulang laporan bulan lalu. Paling banyak empat baris (satu per kanal).
     */
    const perKanalRows = await db
      .select({
        kanal: sales.kanal,
        jumlah: sql<number>`count(*)::int`,
        total: sql<number>`COALESCE(SUM(${sales.total}), 0)::float8`,
        komisi: sql<number>`COALESCE(SUM(ROUND((${sales.subtotal} - ${sales.diskon}) * ${sales.komisiPersen} / 100)), 0)::float8`,
      })
      .from(sales)
      .where(saleFilter)
      .groupBy(sql`1`);
    const perKanal: LaporanPerKanalRow[] = KANAL_PENJUALAN.flatMap((k) => {
      const r = perKanalRows.find((x) => x.kanal === k);
      return r ? [{ kanal: k, jumlah: Number(r.jumlah), total: Number(r.total), komisi: Number(r.komisi) }] : [];
    });
    const komisiKanal = perKanal.reduce((a, r) => a + r.komisi, 0);

    const omzet = Number(agg?.omzet ?? 0);
    const totalDiskon = Number(agg?.diskon ?? 0);
    const totalHpp = Number(agg?.totalHpp ?? 0);
    const laporan: LaporanHarian = {
      dari,
      sampai,
      omzet,
      jumlah_transaksi: agg?.jumlah ?? 0,
      per_metode: perMetode.map((r) => ({ metode: r.metode, jumlah: r.jumlah, total: r.total })),
      total_diskon: totalDiskon,
      total_refund: Number(aggRefund?.nominal ?? 0),
      jumlah_refund: aggRefund?.jumlah ?? 0,
      omzet_sebelum_refund: Number(agg?.omzetSebelumRefund ?? 0),
      pb1_terkumpul: Number(agg?.pb1 ?? 0),
      service_terkumpul: Number(agg?.service ?? 0),
      total_hpp: totalHpp,
      komisi_kanal: komisiKanal,
      // laba mundur oleh diskon yang diberikan dan komisi aplikasi ojol:
      // omzet(kotor) − diskon − HPP − komisi
      estimasi_profit: omzet - totalDiskon - totalHpp - komisiKanal,
      per_kanal: perKanal,
      per_jenis: perJenis,
      item_terjual: itemTerjual.map((r) => ({
        menu_nama: r.menu_nama,
        jenis: r.jenis,
        qty: Number(r.qty ?? 0),
        omzet: Number(r.omzet ?? 0),
      })),
      konsumsi_bahan: konsumsi.map((r) => ({
        nama: r.nama,
        slug: r.slug,
        qty: Number(r.qty ?? 0),
      })),
      per_jam: perJam,
    };
    return c.json(laporan);
  })
  /**
   * Laporan pembelian bahan baku: pengeluaran dari faktur beli TERKONFIRMASI
   * (barang benar-benar diterima) pada rentang tanggal, dipecah per supplier
   * dan per bahan. Difilter tanggal via prod_date (konsisten dgn buku besar
   * pembelian). Owner/admin bisa pilih cabang (?branch_id=<id>|all).
   */
  .get("/pembelian", async (c) => {
    const auth = c.get("auth");
    const branchCond = await branchCondPembelian(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
    const sampai = tglValid(c, "sampai") ?? today;
    const dari = tglValid(c, "dari") ?? sampai;

    const filter = and(
      eq(productions.companyId, auth.company_id!),
      eq(productions.tipe, "beli"),
      eq(productions.status, "dikonfirmasi"),
      isNull(productions.deletedAt),
      branchCond,
      gte(productions.prodDate, dari),
      lte(productions.prodDate, sampai),
    );
    // 1 faktur = beberapa baris ber-faktur_id sama (baris lama tanpa faktur = id-nya sendiri)
    const keyFaktur = sql<string>`COALESCE(${productions.fakturId}::text, ${productions.id}::text)`;
    const totalExpr = sql<number>`COALESCE(SUM(${productions.totalHarga}), 0)::float8`;

    const [agg] = await db
      .select({
        total: totalExpr,
        jumlah_faktur: sql<number>`COUNT(DISTINCT ${keyFaktur})::int`,
        jumlah_item: sql<number>`count(*)::int`,
      })
      .from(productions)
      .where(filter);

    const perSupplier = await db
      .select({
        supplier: suppliers.nama,
        jumlah_faktur: sql<number>`COUNT(DISTINCT ${keyFaktur})::int`,
        total: totalExpr,
      })
      .from(productions)
      .leftJoin(suppliers, eq(productions.supplierId, suppliers.id))
      .where(filter)
      .groupBy(suppliers.nama)
      .orderBy(desc(totalExpr));

    const perBahan = await db
      .select({
        nama: ingredients.nama,
        slug: ingredients.slug,
        satuan: ingredients.satuan,
        qty: sql<number>`COALESCE(SUM(${productions.qty}), 0)::float8`,
        total: totalExpr,
      })
      .from(productions)
      .innerJoin(ingredients, eq(productions.ingredientId, ingredients.id))
      .where(filter)
      .groupBy(ingredients.nama, ingredients.slug, ingredients.satuan)
      .orderBy(desc(totalExpr));

    const laporan: LaporanPembelian = {
      dari,
      sampai,
      total_pengeluaran: Number(agg?.total ?? 0),
      jumlah_faktur: agg?.jumlah_faktur ?? 0,
      jumlah_item: agg?.jumlah_item ?? 0,
      per_supplier: perSupplier.map((r) => ({
        supplier: r.supplier,
        jumlah_faktur: r.jumlah_faktur,
        total: Number(r.total ?? 0),
      })),
      per_bahan: perBahan.map((r) => ({
        nama: r.nama,
        slug: r.slug,
        qty: Number(r.qty ?? 0),
        satuan: r.satuan,
        total: Number(r.total ?? 0),
      })),
    };
    return c.json(laporan);
  })
  /**
   * Menu terlaris pada rentang tanggal: agregasi porsi terjual (qty) & omzet
   * per menu (dari snapshot sale_items), digabung info kategori/kode menu.
   * Diurut porsi terbanyak. Owner/admin bisa pilih cabang (?branch_id=<id>|all).
   */
  .get("/menu-laris", async (c) => {
    const auth = c.get("auth");
    const branchCond = await branchCondLaporan(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
    const sampai = tglValid(c, "sampai") ?? today;
    const dari = tglValid(c, "dari") ?? sampai;

    const saleFilter = and(
      eq(sales.companyId, auth.company_id!),
      branchCond,
      gte(sales.saleDate, dari),
      lte(sales.saleDate, sampai),
      isNull(sales.deletedAt),
    );

    const rows = await db
      .select({
        menu_id: saleItems.menuId,
        nama: menus.nama,
        kode: menus.kode,
        kategori: sql<string>`COALESCE(${menuCategories.nama}, '')`,
        // Porsi yang uangnya dikembalikan bukan porsi yang terjual — kalau ikut
        // dihitung, menu yang bahannya habis justru naik peringkat "terlaris".
        qty: sumQtyDitagihSql,
        omzet: omzetDitagihSql,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .innerJoin(menus, eq(saleItems.menuId, menus.id))
      .leftJoin(menuCategories, eq(menus.categoryId, menuCategories.id))
      .where(saleFilter)
      .groupBy(saleItems.menuId, menus.nama, menus.kode, menuCategories.nama)
      .orderBy(desc(sumQtyDitagihSql), desc(omzetDitagihSql));

    /*
     * ISI PAKET (permintaan pemilik 2026-12-01: menu terlaris "tidak benar"
     * karena paket & add-on tak terhitung). Paket = menu dasar × pengali +
     * bahan tambahan; porsi menu dasar yang keluar lewat paket dihitung di
     * `qty_paket` milik menu dasarnya. Susunan paket SAAT INI (tak ada
     * snapshot), satu tingkat.
     */
    const menuDasar = alias(menus, "menu_dasar");
    const kategoriDasar = alias(menuCategories, "kategori_dasar");
    const paketRows = await db
      .select({
        menu_id: menuDasar.id,
        nama: menuDasar.nama,
        kode: menuDasar.kode,
        kategori: sql<string>`COALESCE(${kategoriDasar.nama}, '')`,
        qty: sql<number>`COALESCE(SUM(GREATEST(${saleItems.qty} - ${saleItems.qtyRefund}, 0) * ${menus.baseMult}), 0)::float8`,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .innerJoin(menus, and(eq(saleItems.menuId, menus.id), eq(menus.tipe, "paket")))
      .innerJoin(menuDasar, eq(menus.baseMenuId, menuDasar.id))
      .leftJoin(kategoriDasar, eq(menuDasar.categoryId, kategoriDasar.id))
      .where(saleFilter)
      .groupBy(menuDasar.id, menuDasar.nama, menuDasar.kode, kategoriDasar.nama);

    // Nama menu dasar tiap paket yang terjual — untuk keterangan "isi".
    const isiPaket = await db
      .select({ id: menus.id, dasar: menuDasar.nama, mult: menus.baseMult })
      .from(menus)
      .innerJoin(menuDasar, eq(menus.baseMenuId, menuDasar.id))
      .where(and(eq(menus.companyId, auth.company_id!), eq(menus.tipe, "paket")));
    const isiById = new Map(isiPaket.map((r) => [r.id, `${r.dasar} ×${formatPengali(Number(r.mult ?? 1))}`]));
    const tipeRows = await db
      .select({ id: menus.id, tipe: menus.tipe })
      .from(menus)
      .where(eq(menus.companyId, auth.company_id!));
    const tipeById = new Map(tipeRows.map((r) => [r.id, r.tipe]));

    const perMenu = new Map<string, MenuLarisRow>();
    for (const r of rows) {
      perMenu.set(r.menu_id, {
        menu_id: r.menu_id,
        nama: r.nama,
        kode: r.kode,
        kategori: r.kategori,
        qty: Number(r.qty ?? 0),
        omzet: Number(r.omzet ?? 0),
        qty_paket: 0,
        qty_total: Number(r.qty ?? 0),
        tipe: tipeById.get(r.menu_id) ?? "regular",
        isi_paket: isiById.get(r.menu_id) ?? null,
      });
    }
    for (const p of paketRows) {
      const qp = Number(p.qty ?? 0);
      if (qp <= 0) continue;
      const ada = perMenu.get(p.menu_id);
      if (ada) {
        ada.qty_paket = qp;
        ada.qty_total = ada.qty + qp;
      } else {
        // Menu yang HANYA terjual lewat paket tetap masuk peringkat.
        perMenu.set(p.menu_id, {
          menu_id: p.menu_id,
          nama: p.nama,
          kode: p.kode,
          kategori: p.kategori,
          qty: 0,
          omzet: 0,
          qty_paket: qp,
          qty_total: qp,
          tipe: tipeById.get(p.menu_id) ?? "regular",
          isi_paket: isiById.get(p.menu_id) ?? null,
        });
      }
    }
    const items = urutMenuLaris([...perMenu.values()]);

    // ADD-ON terlaris: jumlah per porsi × porsi ditagih (porsi yang direfund
    // tak dihitung), digabung per (grup, nama) snapshot transaksi.
    const porsiSql = sql`GREATEST(${saleItems.qty} - ${saleItems.qtyRefund}, 0)`;
    const jumlahAddonSql = sql<number>`COALESCE(SUM(${saleItemAddons.jumlah} * ${porsiSql}), 0)::float8`;
    const addonRows = await db
      .select({
        grup: saleItemAddons.grupNama,
        nama: saleItemAddons.nama,
        jumlah: jumlahAddonSql,
        omzet: sql<number>`COALESCE(SUM(${saleItemAddons.harga} * ${saleItemAddons.jumlah} * ${porsiSql}), 0)::float8`,
      })
      .from(saleItemAddons)
      .innerJoin(saleItems, eq(saleItemAddons.saleItemId, saleItems.id))
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .where(saleFilter)
      .groupBy(saleItemAddons.grupNama, saleItemAddons.nama)
      .orderBy(desc(jumlahAddonSql), saleItemAddons.nama);
    const addons: AddonLarisRow[] = addonRows
      .map((r) => ({ grup: r.grup, nama: r.nama, jumlah: Number(r.jumlah ?? 0), omzet: Number(r.omzet ?? 0) }))
      .filter((r) => r.jumlah > 0);

    const laporan: MenuLaris = {
      dari,
      sampai,
      total_qty: items.reduce((a, r) => a + r.qty, 0),
      total_omzet: items.reduce((a, r) => a + r.omzet, 0),
      items,
      addons,
    };
    return c.json(laporan);
  })
  /**
   * LAMA PENGERJAAN PESANAN pada rentang — rata-rata per menu + riwayat
   * penyelesaiannya.
   *
   * Hanya baris yang BENAR-BENAR selesai yang dihitung: `pesanan_status =
   * 'selesai'` DAN berwaktu. Baris batal, baris yang masih dikerjakan, dan
   * baris lama yang tak pernah ditandai tidak ikut — menghitungnya sebagai 0
   * akan membuat dapur yang lalai mencatat terlihat paling cepat, yaitu arah
   * salah yang paling merugikan.
   *
   * Rentangnya menyaring `sales.sale_date` (tanggal NOTA), sama seperti seluruh
   * laporan lain di berkas ini, supaya satu layar tak mencampur dua definisi
   * periode.
   */
  /**
   * LAPORAN SELISIH PEMAKAIAN (permintaan pemilik 2026-12-01): pemakaian
   * bahan menurut RESEP vs NYATA (opname). "Kuah 150 ml di resep, nyatanya
   * lebih"; "seledri kadang tak dipakai, tapi stok aplikasi tetap berkurang".
   *
   * - pakai_resep  : Σ sale_consumptions penjualan pada rentang (sale_date)
   * - waste        : −Σ selisih opname berkategori waste_* (DISETUJUI)
   * - koreksi      : −Σ selisih berkategori koreksi_pencatatan (penjelas saja)
   * - selisih      : −Σ selisih opname lainnya (DISETUJUI) — pemakaian yang
   *                  tak tercatat resep; positif = dipakai lebih banyak
   * - pakai_nyata  : pakai_resep + selisih
   * Opname dihitung pada TANGGAL opname-nya. Bahan tanpa opname pada rentang
   * berstatus `belum_dihitung` — selisihnya tak diketahui, BUKAN nol.
   * Hanya bahan ber-"Lacak stok" (yang lain memang tak dihitung stoknya).
   */
  /**
   * LAPORAN VOID & REFUND (permintaan pemilik 2026-12-03) — tiap kejadian
   * pengembalian uang: siapa kasirnya, siapa yang melakukan, siapa yang
   * menyetujui (PIN), alasannya, nominal, dan lewat apa uangnya kembali.
   * Satu kejadian = satu baris (baris `sale_refunds` per sajian digabung).
   */
  .get("/void-refund", async (c) => {
    const auth = c.get("auth");
    const semua = auth.role !== "cashier" && c.req.query("branch_id") === "all";
    const branchId = semua ? null : await resolveBranchId(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const tz = company?.timezone ?? "Asia/Jakarta";
    const today = tanggalDi(tz);
    const sampai = tglValid(c, "sampai") ?? today;
    const dari = tglValid(c, "dari") ?? sampai;
    const condCabang = branchId ? sql`AND r.branch_id = ${branchId}` : sql``;
    // Satu KEJADIAN = (sale, waktu, jenis): baris per sajian dari satu
    // permintaan berbagi `created_at` (satu transaksi DB → `now()` sama), jadi
    // medan lainnya seragam di dalam grup — diambil lewat MAX.
    const res = await db.execute(sql`
      SELECT
        r.sale_id,
        MAX(s.nomor) AS nomor,
        MAX(b.nama) AS cabang,
        r.jenis::text AS jenis,
        r.created_at AS waktu,
        MAX(ks.nama) AS kasir,
        MAX(u.nama) AS oleh,
        MAX(a.nama) AS disetujui_oleh,
        MAX(r.alasan) AS alasan,
        MAX(COALESCE(r.metode_kembali, s.metode_bayar)::text) AS metode_kembali,
        SUM(r.nominal)::float8 AS nominal,
        string_agg(si.menu_nama || ' ×' || trim(to_char(r.qty, 'FM999999990.##')), ', ') AS item
      FROM sale_refunds r
      JOIN sales s ON s.id = r.sale_id
      JOIN sale_items si ON si.id = r.sale_item_id
      LEFT JOIN branches b ON b.id = r.branch_id
      LEFT JOIN users ks ON ks.id = s.cashier_user_id
      LEFT JOIN users u ON u.id = r.user_id
      LEFT JOIN users a ON a.id = r.disetujui_oleh
      WHERE r.company_id = ${auth.company_id!}
        AND s.deleted_at IS NULL
        AND (r.created_at AT TIME ZONE ${tz})::date BETWEEN ${dari}::date AND ${sampai}::date
        ${condCabang}
      GROUP BY r.sale_id, r.created_at, r.jenis
      ORDER BY r.created_at DESC, r.sale_id, r.jenis
      LIMIT ${BATAS_VOID_REFUND + 1}
    `);
    // Pembatalan SEBELUM BAYAR (open bill / sajian, 2026-12-03).
    const condCabangB = branchId ? sql`AND p.branch_id = ${branchId}` : sql``;
    const resB = await db.execute(sql`
      SELECT p.id, p.open_bill_id, p.label_bill, b.nama AS cabang, p.created_at AS waktu,
             ks.nama AS kasir, u.nama AS oleh, a.nama AS disetujui_oleh,
             p.kategori, p.catatan, p.nilai::float8 AS nilai, p.item, p.cakupan
      FROM pembatalan_pesanan p
      LEFT JOIN branches b ON b.id = p.branch_id
      LEFT JOIN users ks ON ks.id = p.kasir_id
      LEFT JOIN users u ON u.id = p.user_id
      LEFT JOIN users a ON a.id = p.disetujui_oleh
      WHERE p.company_id = ${auth.company_id!}
        AND (p.created_at AT TIME ZONE ${tz})::date BETWEEN ${dari}::date AND ${sampai}::date
        ${condCabangB}
      ORDER BY p.created_at DESC, p.id
      LIMIT ${BATAS_VOID_REFUND + 1}
    `);
    const barisBatal: VoidRefundRow[] = (resB.rows as Record<string, unknown>[]).map((r) => ({
      sale_id: String(r.open_bill_id ?? r.id),
      nomor: r.label_bill == null ? "Open bill" : `Bill ${String(r.label_bill)}`,
      cabang: r.cabang == null ? null : String(r.cabang),
      jenis: "batal_pesanan",
      waktu: iso(new Date(r.waktu as Date | string)),
      kasir: r.kasir == null ? null : String(r.kasir),
      oleh: r.oleh == null ? null : String(r.oleh),
      disetujui_oleh: r.disetujui_oleh == null ? null : String(r.disetujui_oleh),
      alasan: teksAlasanBatal(String(r.kategori), r.catatan == null ? null : String(r.catatan)),
      metode_kembali: null,
      nominal: Number(r.nilai),
      item: `${r.cakupan === "bill" ? "seluruh bill: " : ""}${String(r.item ?? "")}`,
    }));
    const semuaBarisUang: VoidRefundRow[] = (res.rows as Record<string, unknown>[]).map((r) => ({
      sale_id: String(r.sale_id),
      nomor: String(r.nomor),
      cabang: r.cabang == null ? null : String(r.cabang),
      jenis: r.jenis === "void" ? "void" : "refund",
      waktu: iso(new Date(r.waktu as Date | string)),
      kasir: r.kasir == null ? null : String(r.kasir),
      oleh: r.oleh == null ? null : String(r.oleh),
      disetujui_oleh: r.disetujui_oleh == null ? null : String(r.disetujui_oleh),
      alasan: r.alasan == null ? null : String(r.alasan),
      metode_kembali: String(r.metode_kembali) as NonNullable<VoidRefundRow["metode_kembali"]>,
      nominal: Number(r.nominal),
      item: r.item == null ? "" : String(r.item),
    }));
    const semuaBaris = [...semuaBarisUang, ...barisBatal].sort(
      (a, b) => b.waktu.localeCompare(a.waktu) || a.sale_id.localeCompare(b.sale_id) || a.jenis.localeCompare(b.jenis),
    );
    const terpotong = semuaBaris.length > BATAS_VOID_REFUND;
    const rows = terpotong ? semuaBaris.slice(0, BATAS_VOID_REFUND) : semuaBaris;
    const tot = (j: VoidRefundRow["jenis"]) => rows.filter((r) => r.jenis === j);
    const hasil: LaporanVoidRefund = {
      dari,
      sampai,
      rows,
      rows_terpotong: terpotong,
      jumlah_void: tot("void").length,
      total_void: tot("void").reduce((a, r) => a + r.nominal, 0),
      jumlah_refund: tot("refund").length,
      total_refund: tot("refund").reduce((a, r) => a + r.nominal, 0),
      jumlah_batal_pesanan: tot("batal_pesanan").length,
      total_batal_pesanan: tot("batal_pesanan").reduce((a, r) => a + r.nominal, 0),
    };
    return c.json(hasil);
  })
  /**
   * LAPORAN DISKON (permintaan pemilik 2026-12-03) — tiap transaksi berdiskon:
   * kasir, besar diskon, alasan, dan pemberi PIN bila di atas batas kasir.
   * Ringkasan dihitung atas SELURUH periode; barisnya maks 2000 terbaru.
   */
  .get("/diskon", async (c) => {
    const auth = c.get("auth");
    const semua = auth.role !== "cashier" && c.req.query("branch_id") === "all";
    const branchId = semua ? null : await resolveBranchId(c);
    const [company] = await db
      .select({ timezone: companies.timezone, batas: companies.diskonMaksPersen })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
    const sampai = tglValid(c, "sampai") ?? today;
    const dari = tglValid(c, "dari") ?? sampai;
    const condCabang = branchId ? sql`AND s.branch_id = ${branchId}` : sql``;
    const dasar = sql`
      FROM sales s
      WHERE s.company_id = ${auth.company_id!}
        AND s.deleted_at IS NULL
        AND COALESCE(s.diskon_asal, s.diskon) > 0
        AND s.sale_date BETWEEN ${dari}::date AND ${sampai}::date
        ${condCabang}
    `;
    const [agg] = (
      await db.execute(sql`
        SELECT count(*)::int AS jumlah,
               COALESCE(SUM(COALESCE(s.diskon_asal, s.diskon)), 0)::float8 AS total,
               count(*) FILTER (WHERE s.diskon_disetujui_oleh IS NOT NULL)::int AS dengan_pin,
               count(*) FILTER (WHERE s.diskon_kategori IS NULL)::int AS tanpa_alasan
        ${dasar}
      `)
    ).rows as Record<string, unknown>[];
    const res = await db.execute(sql`
      SELECT s.id, s.nomor, b.nama AS cabang, s.waktu, ks.nama AS kasir,
             COALESCE(s.subtotal_asal, s.subtotal)::float8 AS subtotal,
             COALESCE(s.diskon_asal, s.diskon)::float8 AS diskon,
             s.diskon_kategori, s.diskon_catatan, a.nama AS disetujui_oleh,
             s.dibatalkan_at IS NOT NULL AS dibatalkan
      FROM sales s
      LEFT JOIN branches b ON b.id = s.branch_id
      LEFT JOIN users ks ON ks.id = s.cashier_user_id
      LEFT JOIN users a ON a.id = s.diskon_disetujui_oleh
      WHERE s.company_id = ${auth.company_id!}
        AND s.deleted_at IS NULL
        AND COALESCE(s.diskon_asal, s.diskon) > 0
        AND s.sale_date BETWEEN ${dari}::date AND ${sampai}::date
        ${condCabang}
      ORDER BY s.waktu DESC, s.id
      LIMIT ${BATAS_VOID_REFUND + 1}
    `);
    const semuaBaris: DiskonRow[] = (res.rows as Record<string, unknown>[]).map((r) => {
      const subtotal = Number(r.subtotal);
      const diskon = Number(r.diskon);
      return {
        sale_id: String(r.id),
        nomor: String(r.nomor),
        cabang: r.cabang == null ? null : String(r.cabang),
        waktu: iso(new Date(r.waktu as Date | string)),
        kasir: r.kasir == null ? null : String(r.kasir),
        subtotal,
        diskon,
        persen: subtotal > 0 ? Math.round((diskon / subtotal) * 1000) / 10 : 0,
        alasan: teksAlasanDiskon(
          r.diskon_kategori == null ? null : String(r.diskon_kategori),
          r.diskon_catatan == null ? null : String(r.diskon_catatan),
        ),
        disetujui_oleh: r.disetujui_oleh == null ? null : String(r.disetujui_oleh),
        dibatalkan: r.dibatalkan === true,
      };
    });
    const terpotong = semuaBaris.length > BATAS_VOID_REFUND;
    const hasil: LaporanDiskon = {
      dari,
      sampai,
      batas_persen: Number(company?.batas ?? 100),
      rows: terpotong ? semuaBaris.slice(0, BATAS_VOID_REFUND) : semuaBaris,
      rows_terpotong: terpotong,
      jumlah: Number(agg?.jumlah ?? 0),
      total_diskon: Number(agg?.total ?? 0),
      jumlah_dengan_pin: Number(agg?.dengan_pin ?? 0),
      jumlah_tanpa_alasan: Number(agg?.tanpa_alasan ?? 0),
    };
    return c.json(hasil);
  })
  /**
   * LAPORAN TUTUP TOKO (permintaan pemilik 2026-12-10, poin 5 perbandingan
   * POS) — satu hari, semua shift digabung: penjualan per metode, diskon,
   * void/refund menurut jalur uang kembali, batal pesanan, kas masuk/keluar,
   * dan tiap shift dengan selisihnya. Angka shift memakai `rekapWindow` +
   * `kasSistem` — sama persis dengan Tutup Kasir.
   */
  .get("/tutup-toko", async (c) => {
    const auth = c.get("auth");
    const semua = auth.role !== "cashier" && c.req.query("branch_id") === "all";
    const branchId = semua ? null : await resolveBranchId(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const tz = company?.timezone ?? "Asia/Jakarta";
    const tanggal = tglValid(c, "tanggal") ?? tanggalDi(tz);
    const nol = (): PerMetode => ({ tunai: 0, qris: 0, transfer: 0 });
    const metode = (m: unknown): keyof PerMetode =>
      m === "qris" ? "qris" : m === "transfer" ? "transfer" : "tunai";
    const condSale = branchId ? sql`AND s.branch_id = ${branchId}` : sql``;

    // Penjualan hari itu — nilai DITAGIH saat transaksi (total + refund_total).
    const jual = (
      await db.execute(sql`
        SELECT COALESCE(SUM(s.bayar_tunai), 0)::float8 AS tunai,
               COALESCE(SUM(s.bayar_qris), 0)::float8 AS qris,
               COALESCE(SUM(s.bayar_transfer), 0)::float8 AS transfer,
               count(*)::int AS jumlah,
               COALESCE(SUM(COALESCE(s.diskon_asal, s.diskon)), 0)::float8 AS diskon,
               COALESCE(SUM(COALESCE(s.pb1_asal, s.pb1_amount)), 0)::float8 AS pb1,
               COALESCE(SUM(COALESCE(s.service_asal, s.service_amount)), 0)::float8 AS service
        FROM sales s
        WHERE s.company_id = ${auth.company_id!} AND s.deleted_at IS NULL
          AND s.sale_date = ${tanggal}::date ${condSale}
      `)
    ).rows as Record<string, unknown>[];
    const kotor = nol();
    let jumlahTransaksi = 0;
    let diskon = 0;
    let pb1 = 0;
    let service = 0;
    // Porsi per metode yang ditagih (pembayaran campuran, 2026-12-11).
    for (const r of jual) {
      kotor.tunai += Number(r.tunai);
      kotor.qris += Number(r.qris);
      kotor.transfer += Number(r.transfer);
      jumlahTransaksi += Number(r.jumlah);
      diskon += Number(r.diskon);
      pb1 += Number(r.pb1);
      service += Number(r.service);
    }

    // Uang kembali HARI ITU (waktu kejadian), menurut jalur uangnya.
    const condRefund = branchId ? sql`AND r.branch_id = ${branchId}` : sql``;
    const kembali = (
      await db.execute(sql`
        SELECT r.jenis::text AS jenis,
               COALESCE(r.metode_kembali, s.metode_bayar)::text AS metode,
               COALESCE(SUM(r.nominal), 0)::float8 AS nominal,
               count(DISTINCT (r.sale_id, r.created_at))::int AS kejadian
        FROM sale_refunds r JOIN sales s ON s.id = r.sale_id
        WHERE r.company_id = ${auth.company_id!} AND s.deleted_at IS NULL
          AND (r.created_at AT TIME ZONE ${tz})::date = ${tanggal}::date ${condRefund}
        GROUP BY 1, 2
        LIMIT 20 -- jenis (2) × metode (3): langit-langit enum
      `)
    ).rows as Record<string, unknown>[];
    const perMetodeKembali = nol();
    const peng = { void_jumlah: 0, void_total: 0, refund_jumlah: 0, refund_total: 0 };
    for (const r of kembali) {
      const n = Number(r.nominal);
      perMetodeKembali[metode(r.metode)] += n;
      if (r.jenis === "void") {
        peng.void_total += n;
        peng.void_jumlah += Number(r.kejadian);
      } else {
        peng.refund_total += n;
        peng.refund_jumlah += Number(r.kejadian);
      }
    }

    const condBatal = branchId ? sql`AND p.branch_id = ${branchId}` : sql``;
    const [batal] = (
      await db.execute(sql`
        SELECT count(*)::int AS jumlah, COALESCE(SUM(p.nilai), 0)::float8 AS nilai
        FROM pembatalan_pesanan p
        WHERE p.company_id = ${auth.company_id!}
          AND (p.created_at AT TIME ZONE ${tz})::date = ${tanggal}::date ${condBatal}
      `)
    ).rows as Record<string, unknown>[];

    // Shift yang DIBUKA hari itu (urut buka). Satu baris per shift.
    const pembuka = alias(users, "pembuka");
    const penutup = alias(users, "penutup");
    const baris = await db
      .select({
        id: shifts.id,
        companyId: shifts.companyId,
        branchId: shifts.branchId,
        branchNama: branches.nama,
        openedAt: shifts.openedAt,
        closedAt: shifts.closedAt,
        modalAwal: shifts.modalAwal,
        uangFisik: shifts.uangFisik,
        selisihStatus: shifts.selisihStatus,
        opener: pembuka.nama,
        closer: penutup.nama,
      })
      .from(shifts)
      .leftJoin(branches, eq(shifts.branchId, branches.id))
      .leftJoin(pembuka, eq(shifts.openedBy, pembuka.id))
      .leftJoin(penutup, eq(shifts.closedBy, penutup.id))
      .where(
        and(
          eq(shifts.companyId, auth.company_id!),
          branchId ? eq(shifts.branchId, branchId) : undefined,
          sql`(${shifts.openedAt} AT TIME ZONE ${tz})::date = ${tanggal}::date`,
        ),
      )
      .orderBy(shifts.openedAt, shifts.id)
      .limit(BATAS_SHIFT_TUTUP_TOKO + 1);
    // Lebih dari BATAS shift dalam sehari = penanda, bukan diam-diam dipotong.
    const shiftTerpotong = baris.length > BATAS_SHIFT_TUTUP_TOKO;
    if (shiftTerpotong) baris.length = BATAS_SHIFT_TUTUP_TOKO;
    const kas = { masuk: 0, keluar: 0 };
    let totalSelisih = 0;
    let masihTerbuka = 0;
    const shiftRows: TutupTokoShiftRow[] = [];
    for (const r of baris) {
      const rk = await rekapWindow(db, r.companyId, r.branchId, r.id, r.openedAt, r.closedAt);
      const sistem = kasSistem(r.modalAwal, rk);
      const selisih = r.uangFisik == null ? null : r.uangFisik - sistem;
      kas.masuk += rk.kas_masuk;
      kas.keluar += rk.kas_keluar;
      if (selisih !== null) totalSelisih += selisih;
      if (!r.closedAt) masihTerbuka += 1;
      shiftRows.push({
        id: r.id,
        branch_nama: r.branchNama ?? "",
        dibuka_oleh: r.opener ?? "",
        dibuka_pada: r.openedAt.toISOString(),
        ditutup_oleh: r.closer,
        ditutup_pada: r.closedAt ? r.closedAt.toISOString() : null,
        modal_awal: r.modalAwal,
        penjualan_tunai: rk.penjualan_tunai,
        kas_masuk: rk.kas_masuk,
        kas_keluar: rk.kas_keluar,
        kas_sistem: sistem,
        uang_fisik: r.uangFisik,
        selisih,
        status_selisih: statusSelisih(r.closedAt, r.selisihStatus, selisih ?? 0),
      });
    }
    const bersih: PerMetode = {
      tunai: kotor.tunai - perMetodeKembali.tunai,
      qris: kotor.qris - perMetodeKembali.qris,
      transfer: kotor.transfer - perMetodeKembali.transfer,
    };
    const hasil: LaporanTutupToko = {
      tanggal,
      branch_id: branchId,
      penjualan: {
        per_metode: kotor,
        total_kotor: kotor.tunai + kotor.qris + kotor.transfer,
        jumlah_transaksi: jumlahTransaksi,
        diskon,
        pb1,
        service,
      },
      pengembalian: { ...peng, per_metode: perMetodeKembali },
      batal_pesanan: { jumlah: Number(batal?.jumlah ?? 0), nilai: Number(batal?.nilai ?? 0) },
      kas,
      bersih,
      total_bersih: bersih.tunai + bersih.qris + bersih.transfer,
      shift: shiftRows,
      shift_terpotong: shiftTerpotong,
      total_selisih: totalSelisih,
      shift_masih_terbuka: masihTerbuka,
    };
    return c.json(hasil);
  })
  .get("/selisih-pemakaian", async (c) => {
    const auth = c.get("auth");
    const semua = auth.role !== "cashier" && c.req.query("branch_id") === "all";
    const branchId = semua ? null : await resolveBranchId(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
    const sampai = tglValid(c, "sampai") ?? today;
    const dari = tglValid(c, "dari") ?? sampai;
    const ambangMentah = c.req.query("ambang");
    const ambang = ambangMentah === undefined ? AMBANG_SELISIH_PERSEN : Number(ambangMentah);
    if (!Number.isFinite(ambang) || ambang < 0 || ambang > 100) {
      throw new HTTPException(400, { message: "ambang harus angka 0–100 (persen)" });
    }
    const condSale = branchId ? sql`AND s.branch_id = ${branchId}` : sql``;
    const condSo = branchId ? sql`AND o.branch_id = ${branchId}` : sql``;
    const waste = sql.raw(KATEGORI_WASTE.map((k) => `'${k}'`).join(","));
    const hasil = await db.execute(sql`
      WITH resep AS (
        SELECT sc.ingredient_id, SUM(sc.qty)::float8 AS qty
        FROM sale_consumptions sc
        JOIN sales s ON s.id = sc.sale_id
        WHERE s.company_id = ${auth.company_id!} AND s.deleted_at IS NULL
          AND s.sale_date BETWEEN ${dari}::date AND ${sampai}::date ${condSale}
        GROUP BY sc.ingredient_id
      ), so AS (
        SELECT o.ingredient_id,
          SUM(CASE WHEN o.penyesuaian_kategori IN (${waste}) THEN -o.selisih ELSE 0 END)::float8 AS waste,
          SUM(CASE WHEN o.penyesuaian_kategori = 'koreksi_pencatatan' THEN -o.selisih ELSE 0 END)::float8 AS koreksi,
          SUM(CASE WHEN o.penyesuaian_kategori IS NULL
                     OR o.penyesuaian_kategori NOT IN (${waste}, 'koreksi_pencatatan')
                   THEN -o.selisih ELSE 0 END)::float8 AS selisih,
          SUM(CASE WHEN o.penyesuaian_kategori IS NULL OR o.penyesuaian_kategori NOT IN (${waste})
                   THEN 1 ELSE 0 END)::int AS kali
        FROM stock_opnames o
        WHERE o.company_id = ${auth.company_id!} AND o.penyesuaian_status = 'disetujui'
          AND o.selisih IS NOT NULL
          AND o.opname_date BETWEEN ${dari}::date AND ${sampai}::date ${condSo}
        GROUP BY o.ingredient_id
      )
      SELECT i.id, i.nama, i.satuan, i.harga_beli::float8 AS harga_beli, i.isi::float8 AS isi,
        COALESCE(r.qty, 0)::float8 AS pakai_resep,
        COALESCE(so.waste, 0)::float8 AS waste,
        COALESCE(so.koreksi, 0)::float8 AS koreksi,
        COALESCE(so.selisih, 0)::float8 AS selisih,
        COALESCE(so.kali, 0)::int AS kali
      FROM ingredients i
      LEFT JOIN resep r ON r.ingredient_id = i.id
      LEFT JOIN so ON so.ingredient_id = i.id
      WHERE i.company_id = ${auth.company_id!} AND i.track_stok
        AND (r.ingredient_id IS NOT NULL OR so.ingredient_id IS NOT NULL)
    `);
    type Baris = {
      id: string; nama: string; satuan: string; harga_beli: number; isi: number;
      pakai_resep: number; waste: number; koreksi: number; selisih: number; kali: number;
    };
    const baris = hasil.rows as unknown as Baris[];
    const rows: SelisihPemakaianRow[] = baris.map((b) => {
      const pakaiResep = Number(b.pakai_resep);
      const kali = Number(b.kali);
      const selisihQty = kali > 0 ? Number(b.selisih) : 0;
      const hpu = hargaPerUnit(Number(b.harga_beli), Number(b.isi));
      const st = nilaiSelisihPemakaian({ kaliOpname: kali, pakaiResep, selisih: selisihQty, ambangPersen: ambang });
      return {
        ingredient_id: b.id,
        nama: b.nama,
        satuan: b.satuan,
        pakai_resep: pakaiResep,
        waste: Number(b.waste),
        koreksi: Number(b.koreksi),
        selisih: selisihQty,
        pakai_nyata: kali > 0 ? pakaiResep + selisihQty : null,
        persen: st.persen,
        nilai_selisih: Math.round(selisihQty * hpu),
        nilai_waste: Math.round(Number(b.waste) * hpu),
        kali_opname: kali,
        status: st.status,
        faktor: st.faktor === null ? null : Math.round(st.faktor * 1000) / 1000,
        saran: [],
      };
    });

    // Saran takaran: menu AKTIF yang resepnya memakai bahan lewat-ambang.
    const lewat = rows.filter((r) => (r.status === "lebih" || r.status === "kurang") && r.faktor !== null);
    if (lewat.length > 0) {
      const komponen = await db
        .select({
          ingredient_id: menuComponents.ingredientId,
          menu_id: menus.id,
          menu_nama: menus.nama,
          qty: menuComponents.qty,
        })
        .from(menuComponents)
        .innerJoin(menus, eq(menuComponents.menuId, menus.id))
        .where(
          and(
            eq(menus.companyId, auth.company_id!),
            eq(menus.isActive, true),
            inArray(menuComponents.ingredientId, lewat.map((r) => r.ingredient_id)),
          ),
        )
        .orderBy(menus.nama);
      for (const r of lewat) {
        r.saran = komponen
          .filter((k) => k.ingredient_id === r.ingredient_id)
          .map((k) => ({
            menu_id: k.menu_id,
            menu_nama: k.menu_nama,
            qty_resep: Number(k.qty),
            qty_saran: takaranSaran(Number(k.qty), r.faktor!),
          }));
      }
    }

    const urutStatus: Record<SelisihPemakaianRow["status"], number> = {
      lebih: 0, kurang: 1, tanpa_resep: 2, wajar: 3, belum_dihitung: 4,
    };
    rows.sort(
      (a, b) =>
        urutStatus[a.status] - urutStatus[b.status] ||
        Math.abs(b.nilai_selisih) - Math.abs(a.nilai_selisih) ||
        a.nama.localeCompare(b.nama),
    );
    const laporan: LaporanSelisihPemakaian = {
      dari,
      sampai,
      ambang_persen: ambang,
      total_nilai_selisih: rows.reduce((t, r) => t + r.nilai_selisih, 0),
      total_nilai_waste: rows.reduce((t, r) => t + r.nilai_waste, 0),
      jumlah_lewat_ambang: rows.filter((r) => r.status === "lebih" || r.status === "kurang").length,
      jumlah_belum_dihitung: rows.filter((r) => r.status === "belum_dihitung").length,
      rows,
    };
    return c.json(laporan);
  })
  .get("/durasi-pesanan", async (c) => {
    const auth = c.get("auth");
    const branchCond = await branchCondLaporan(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
    const sampai = tglValid(c, "sampai") ?? today;
    const dari = tglValid(c, "dari") ?? sampai;

    const filter = and(
      eq(sales.companyId, auth.company_id!),
      branchCond,
      gte(sales.saleDate, dari),
      lte(sales.saleDate, sampai),
      isNull(sales.deletedAt),
      eq(saleItems.pesananStatus, "selesai"),
      isNotNull(saleItems.pesananStatusAt),
    );
    /*
     * Dijepit di bawah pada 0: jam server yang pernah mundur, atau baris
     * warisan yang waktunya tak konsisten, tak boleh melahirkan durasi negatif
     * yang menarik turun rata-rata tanpa ada yang menyadarinya.
     */
    const detik = sql<number>`GREATEST(0, EXTRACT(EPOCH FROM (${saleItems.pesananStatusAt} - ${saleItems.pesananMasukAt})))`;

    /*
     * TARGET per menu diambil lewat `menu_id`, bukan dicocokkan dari nama.
     *
     * Pengelompokan laporan ini memakai `menu_nama` (snapshot per baris jual)
     * supaya angka historisnya tetap seperti saat transaksinya terjadi. Tapi
     * TARGET adalah setelan HARI INI, dan menu yang pernah diganti namanya
     * tak akan pernah cocok bila dicari dari nama snapshot itu — targetnya
     * diam-diam terbaca null, dan menu yang paling sering disetel justru yang
     * paling mungkin pernah diganti namanya.
     */
    const perMenu = await db
      .select({
        menu_nama: saleItems.menuNama,
        target: sql<number | null>`MAX(${menus.targetDurasiDetik})::int`,
        lewat: sql<number>`COUNT(*) FILTER (WHERE ${menus.targetDurasiDetik} IS NOT NULL AND ${detik} > ${menus.targetDurasiDetik})::int`,
        jumlah: sql<number>`COUNT(*)::int`,
        rata: sql<number>`ROUND(AVG(${detik}))::int`,
        // Median ikut dibawa karena rata-rata sendirian menyesatkan di dapur:
        // satu pesanan yang lupa ditandai sampai tutup toko menarik rata-rata
        // naik berjam-jam, sementara median tetap menggambarkan hari yang
        // sebenarnya. Keduanya berdampingan membuat pencilan itu TERLIHAT.
        median: sql<number>`ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ${detik}))::int`,
        tercepat: sql<number>`MIN(${detik})::int`,
        terlama: sql<number>`MAX(${detik})::int`,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      // LEFT: menu yang sudah dihapus dari katalog tetap punya riwayat durasi,
      // dan riwayat yang menghilangkan barisnya sendiri lebih buruk daripada
      // riwayat tanpa target.
      .leftJoin(menus, eq(saleItems.menuId, menus.id))
      .where(filter)
      .groupBy(saleItems.menuNama)
      .orderBy(desc(sql`AVG(${detik})`));

    const riwayat = await db
      .select({
        nomor: sales.nomor,
        menu_nama: saleItems.menuNama,
        oleh: users.nama,
        selesai_pada: saleItems.pesananStatusAt,
        durasi: sql<number>`${detik}::int`,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      // LEFT, bukan INNER: baris yang penyelesainya tak tercatat (data sebelum
      // fitur ini, atau akun yang sudah dihapus) tetap harus muncul dengan
      // `oleh: null`. INNER akan menghilangkannya diam-diam, dan riwayat yang
      // menghilangkan barisnya sendiri lebih buruk daripada riwayat tanpa nama.
      .leftJoin(users, eq(saleItems.pesananStatusOleh, users.id))
      .where(filter)
      /*
       * PEMUTUS SERI WAJIB, dan di sini serinya bukan kebetulan melainkan
       * BAWAAN: aksi "selesaikan semua" di papan pesanan menulis SATU timestamp
       * yang sama ke seluruh baris kartu dalam satu UPDATE. Tiap kali dipakai,
       * lahir sekelompok baris berwaktu identik.
       *
       * Tanpa pemutus, urutan di dalam kelompok itu tak ditentukan — dan karena
       * daftarnya dipotong di 200, baris MANA yang lolos berubah-ubah antar
       * muat. Layarnya terlihat "sering berubah sendiri" tanpa ada yang
       * mengubah apa pun, dan itu bentuk kesalahan yang paling sulit dilacak
       * karena tak pernah salah dengan cara yang sama dua kali.
       */
      .orderBy(desc(saleItems.pesananStatusAt), desc(saleItems.id))
      // SATU BARIS LEBIH dari batasnya — itulah cara tahu daftarnya terpotong.
      .limit(BATAS_RIWAYAT_DURASI + 1);
    const riwayatTerpotong = riwayat.length > BATAS_RIWAYAT_DURASI;
    const riwayatDipakai = riwayatTerpotong
      ? riwayat.slice(0, BATAS_RIWAYAT_DURASI)
      : riwayat;

    const per_menu = perMenu.map((r) => {
      const target = r.target == null ? null : Number(r.target);
      const median = Number(r.median ?? 0);
      return {
        menu_nama: r.menu_nama,
        jumlah: Number(r.jumlah ?? 0),
        rata_detik: Number(r.rata ?? 0),
        median_detik: median,
        tercepat_detik: Number(r.tercepat ?? 0),
        terlama_detik: Number(r.terlama ?? 0),
        target_detik: target,
        lewat_jumlah: Number(r.lewat ?? 0),
        // Aturannya di @kakarut/shared supaya bisa DIJALANKAN ujinya — dan
        // supaya kalau nanti layar dapur ikut menandai, ia memakai aturan yang
        // sama persis, bukan salinan yang bergeser sendiri.
        lewat_target: lewatTargetDurasi(median, target),
      };
    });
    const jumlah = per_menu.reduce((a, r) => a + r.jumlah, 0);
    const laporan: LaporanDurasiPesanan = {
      dari,
      sampai,
      jumlah,
      // Rata-rata SELURUH baris, bukan rata-rata dari rata-rata per menu:
      // menu yang terjual 200 porsi dan menu yang terjual 1 porsi tak boleh
      // sama beratnya.
      rata_detik: jumlah === 0 ? 0 : Math.round(per_menu.reduce((a, r) => a + r.rata_detik * r.jumlah, 0) / jumlah),
      bertarget: per_menu.filter((r) => r.target_detik != null).length,
      lewat_target: per_menu.filter((r) => r.lewat_target).length,
      per_menu,
      /*
       * PENANDANYA, dan alasan utang lamanya perlu DIRALAT.
       *
       * Entri vena ini dulu berbunyi "statistik lama-pengerjaan per menu
       * dihitung dari 200 baris sajian terakhir". Tidak: `per_menu` dan
       * `jumlah` lahir dari kueri agregat `GROUP BY` di atas yang TIDAK
       * dibatasi, jadi angkanya selalu atas seluruh rentang. Yang dipotong
       * cuma `riwayat` — dan itu tetap salah selama ia diam, sebab `jumlah`
       * tampil tepat di atasnya: "1.284 sajian" lalu daftar berisi 200,
       * tanpa satu kata pun menjelaskan selisihnya.
       */
      riwayat_terpotong: riwayatTerpotong,
      riwayat: riwayatDipakai.map((r) => ({
        nomor: r.nomor,
        menu_nama: r.menu_nama,
        oleh: r.oleh ?? null,
        selesai_pada: r.selesai_pada!.toISOString(),
        durasi_detik: Number(r.durasi ?? 0),
      })),
    };
    return c.json(laporan);
  })
  /**
   * Kalkulator BEP: biaya tetap ÷ margin kontribusi rata-rata.
   * Margin diambil dari snapshot penjualan pada rentang tanggal; bila belum
   * ada penjualan, memakai rata-rata katalog (harga jual − HPP live).
   */
  .get("/bep", async (c) => {
    const auth = c.get("auth");
    const biayaTetap = Number(c.req.query("biaya_tetap"));
    if (!Number.isFinite(biayaTetap) || biayaTetap <= 0) {
      throw new HTTPException(400, { message: "Parameter biaya_tetap wajib berupa angka > 0" });
    }
    const branchCond = await branchCondLaporan(c);
    // Dua hal yang di sini sempat berbeda sendiri dari tiga saudaranya di
    // berkas ini, dan dua-duanya menular ke angka yang keluar:
    //
    // 1. Zona waktu diambil dari perusahaan, bukan dipatok Asia/Jakarta.
    //    Untuk cabang WITA/WIT, "hari ini" versi Jakarta masih kemarin selama
    //    satu sampai dua jam sesudah tengah malam setempat — seluruh jendela
    //    30 hari bergeser sehari, termasuk penjualan yang baru saja terjadi.
    // 2. `tglValid` menyaring `dari`/`sampai`. Tanpa itu teks apa pun mendarat
    //    utuh di pembanding kolom `date` Postgres; yang salah ketik tak
    //    ditolak rapi, ia menjatuhkan permintaannya.
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const tz = company?.timezone ?? "Asia/Jakarta";
    const sampai = tglValid(c, "sampai") ?? tanggalDi(tz);
    const dari =
      tglValid(c, "dari") ??
      tanggalDi(tz, new Date(Date.now() - 30 * 24 * 3600 * 1000));

    const filterBep = and(
      eq(sales.companyId, auth.company_id!),
      branchCond,
      gte(sales.saleDate, dari),
      lte(sales.saleDate, sampai),
      isNull(sales.deletedAt),
    );
    const [agg] = await db
      .select({
        // BEP membagi omzet & margin dengan jumlah porsi. Memasukkan porsi yang
        // direfund menggelembungkan penyebut sekaligus pembilangnya, dan
        // "berapa porsi harus terjual" jadi angka yang tak pernah benar.
        qty: sumQtyDitagihSql,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .where(filterBep);
    /*
     * UANGNYA dari tingkat NOTA, PORSINYA dari tingkat BARIS — dan itu bukan
     * kelalaian.
     *
     * `sales.diskon` hanya ada di tingkat nota: ia potongan atas seluruh
     * transaksi, tak pernah dibagikan ke barisnya. Menghitung margin dari
     * `harga_satuan × porsi` (omzet KOTOR baris) berarti mengabaikan potongan
     * yang benar-benar diberikan — lihat `rataPerPorsi`. Jumlah porsi memang
     * tak ada di tingkat nota, jadi penyebutnya tetap dari baris.
     *
     * Ketiga kolom nota di bawah sudah menyusut sendiri saat refund, sama
     * seperti `sumQtyDitagihSql` di atas, jadi keduanya sepakat soal "yang
     * benar-benar ditagih".
     */
    const [uang] = await db
      .select({
        subtotal: sum(sales.subtotal),
        diskon: sum(sales.diskon),
        hpp: sum(sales.totalHpp),
        // Komisi kanal ojol (2026-12-11) — biaya variabel per nota, rumus sama
        // dengan `komisi_kanal` di GET /laporan supaya kedua layar sepakat.
        komisi: sql<number>`COALESCE(SUM(ROUND((${sales.subtotal} - ${sales.diskon}) * ${sales.komisiPersen} / 100)), 0)::float8`,
      })
      .from(sales)
      .where(filterBep);

    let totalQty = Number(agg?.qty ?? 0);
    let avgHarga: number;
    let avgMargin: number;
    let basis: BasisBep;

    const rata = rataPerPorsi({
      subtotal: Number(uang?.subtotal ?? 0),
      diskon: Number(uang?.diskon ?? 0),
      // HPP + komisi kanal: keduanya ikut tiap porsi yang terjual.
      hpp: Number(uang?.hpp ?? 0) + Number(uang?.komisi ?? 0),
      qty: totalQty,
    });
    if (rata) {
      avgHarga = rata.harga;
      avgMargin = rata.margin;
      basis = "penjualan";
    } else {
      const katalog = await loadKatalog(db, auth.company_id!);
      const dtos = katalog.rows.filter((r) => r.isActive).map((r) => toMenuDto(r, katalog));
      if (dtos.length === 0) {
        throw new HTTPException(400, { message: "Belum ada menu untuk dihitung" });
      }
      avgHarga = dtos.reduce((a, d) => a + d.harga_jual, 0) / dtos.length;
      avgMargin = dtos.reduce((a, d) => a + (d.harga_jual - d.hpp), 0) / dtos.length;
      basis = "katalog";
      totalQty = 0;
    }

    if (avgMargin <= 0) {
      throw new HTTPException(400, { message: "Margin kontribusi ≤ 0 — BEP tidak tercapai" });
    }

    const porsiBep = Math.ceil(biayaTetap / avgMargin);
    const hasil: BepResult = {
      biaya_tetap: biayaTetap,
      basis,
      periode: { dari, sampai },
      rata_harga_jual: avgHarga,
      rata_margin_kontribusi: avgMargin,
      porsi_untuk_bep: porsiBep,
      omzet_untuk_bep: porsiBep * avgHarga,
      porsi_per_hari_30: Math.ceil(porsiBep / 30),
    };
    return c.json(hasil);
  });
