import { tanggalQuery } from "../../lib/tanggal-query";
import { zValidator } from "../../lib/validator";
import { BATAS_QTY_BARIS, BATAS_UANG } from "../../lib/batas-angka";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../../db/client";
import { KOLOM_SALE } from "../../db/kolom-publik";
import { branches, companies, mutasiDpReservasi, mutasiPiutang, saleItems, salePayments, sales, shifts, users } from "../../db/schema";
import { catatKejadianTera, keadaan, uangBersihNota } from "../tera/antrean";
import {
  bolehLihatBiaya,
  catatanBatalWajib,
  KODE_KATEGORI_BATAL,
  KODE_KATEGORI_DISKON,
  qtyDitagih,
  teksAlasanBatal,
  waktuKertas,
} from "@kakarut/shared";
import type { CekStokResult } from "@kakarut/shared";
import { opsiKertasDariQuery, responsSlip } from "../print/kertas";
import {
  branchUntukTulis,
  requireRole,
  resolveBranchId,
  terikatCabang,
  type AppEnv,
} from "../../middleware/auth";
import { tanggalDi } from "../../lib/time";
import {
  clientRefField,
  denganKlaimIdempoten,
  deviceIdField,
} from "../sync/idempoten";
import { bacaJejak } from "./kembar";
import { refundSajian } from "./refund";
import { izinRefundKasir, POLA_PIN_REFUND } from "../../lib/pin-refund";
import { strukPenjualan } from "./struk";
import { fiskalNota, notaSudahDifakturkan } from "../zatca/terbit";
import { cadanganOpenBill, gerbangBerlaku, kebutuhanKeranjang, pesanStokKurang } from "./stok-keranjang";
import { loadKatalog } from "../menu/service";
import { kelompokkanAddon, muatAddonPenjualan, PilihanAddonBody } from "../menu/addon";
import { bahanKurang } from "../stok/service";
import { createSale } from "./service";

const alokasiBody = z.array(z.object({
  metode: z.enum(["tunai", "qris", "transfer", "piutang", "dp"]),
  nominal: z.number().positive().max(BATAS_UANG).multipleOf(0.01),
}).strict()).max(5);

export const SaleBody = z.object({
  branch_id: z.string().uuid().optional(),
  is_dine_in: z.boolean().default(false),
  meja_id: z.string().uuid().optional(),
  catatan: z.string().nullish(),
  /** diskon per transaksi (opsional) */
  diskon_tipe: z.enum(["persen", "nominal"]).optional(),
  diskon_nilai: z.number().nonnegative().max(BATAS_UANG).optional(),
  /** alasan diskon (wajib bila ada diskon) + PIN owner/admin bila di atas batas — 2026-12-03 */
  diskon_kategori: z.enum(KODE_KATEGORI_DISKON).nullish(),
  diskon_catatan: z.string().trim().max(300).nullish(),
  diskon_pin_owner: z.string().regex(POLA_PIN_REFUND, "PIN harus 6 angka").nullish(),
  /** identitas konsumen/member (opsional) */
  customer_nama: z.string().nullish(),
  customer_wa: z.string().nullish(),
  kanal: z.enum(["toko","gofood","grabfood","shopeefood"]).optional(),
  voucher: z.string().trim().max(50).optional(),
  tukar_poin: z.number().int().nonnegative().max(999999999).optional(),
  total_dilihat: z.number().nonnegative().max(BATAS_UANG).optional(),
  versi_aturan: z.uuid().nullable().optional(),
  /** pembayaran */
  metode_bayar: z.enum(["tunai", "qris", "transfer", "campuran", "piutang", "dp"]).optional(),
  /** reservasi yang DP-nya dipakai (wajib bila ada bagian `dp`) atau yang tamunya datang */
  reservasi_id: z.uuid().optional(),
  pembayaran: alokasiBody.min(2).optional(),
  uang_diterima: z.number().nonnegative().max(BATAS_UANG).optional(),
  /** no. referensi QRIS/transfer (opsional; diabaikan untuk tunai) */
  ref_bayar: z.string().trim().max(64).nullish(),
  /** idempotensi antarjalur (online ↔ /sync) — UUID v4 dari perangkat, opsional */
  client_ref: clientRefField,
  device_id: deviceIdField,
  /**
   * Open bill yang sedang dibayar. Bila diisi, baris ber-`open_bill_item_id`
   * ditagih dengan harga yang DIKUNCI di bill saat dipesan — bukan harga menu
   * hari ini.
   */
  open_bill_id: z.string().uuid().optional(),
  /**
   * `sidik` bill itu seperti saat dimuat layar pembayarnya (`GET
   * /open-bill/:id`). Bila isi bill sudah lain, pembayarannya ditolak 409
   * `bill_berubah` sebelum ada yang ditulis (lihat `siapkanPenjualan`). Tanpa
   * ini perilakunya seperti dulu.
   */
  open_bill_sidik: z.string().trim().min(1).max(64).optional(),
  items: z
    .array(
      z.object({
        menu_id: z.string().uuid(),
        qty: z.number().positive().max(BATAS_QTY_BARIS),
        is_dine_in: z.boolean().optional(),
        catatan: z.string().nullish(),
        /** baris asal di open bill — pembawa harga terkunci */
        open_bill_item_id: z.string().uuid().nullish(),
        /** add-on per porsi; baris bill memakai snapshot bill */
        addons: PilihanAddonBody.optional(),
      }),
    )
    .min(1)
    .max(500),
}).strict();

/**
 * Badan pracek — IRISAN SEMPIT `SaleBody`, sengaja bukan `SaleBody` sendiri.
 *
 * Yang dibutuhkan aritmetika stok hanya menu, jumlah, dan basis dine-in;
 * memaksa klien mengirim `metode_bayar`/`uang_diterima`/`client_ref` untuk
 * sekadar BERTANYA akan membuat pracek dipanggil terlambat — atau tidak sama
 * sekali. `open_bill_id` ikut karena ia MENGUBAH JAWABAN (gerbangnya lewat di
 * jalur itu), bukan karena perhitungannya butuh.
 */
const CekStokBody = z.object({
  branch_id: z.string().uuid().optional(),
  is_dine_in: z.boolean().default(false),
  open_bill_id: z.string().uuid().optional(),
  items: z
    .array(
      z.object({
        menu_id: z.string().uuid(),
        qty: z.number().positive().max(BATAS_QTY_BARIS),
        is_dine_in: z.boolean().optional(),
        addons: PilihanAddonBody.optional(),
      }),
    )
    .min(1)
    .max(500),
}).strict();

export const penjualanRoutes = new Hono<AppEnv>()
  // Transaksi POS HANYA peran kasir (owner/admin/tim tak boleh menjual —
  // manajemen memantau lewat Riwayat/Laporan, tak meng-input transaksi).
  /**
   * PRACEK STOK SELURUH KERANJANG — menjawab pertanyaan yang benar-benar
   * dihadapi kasir sebelum menekan Bayar: "keranjang INI muat atau tidak?"
   *
   * `GET /menu/ketersediaan` menjawab pertanyaan yang MIRIP tapi bukan itu —
   * "menu ini bisa dibuat berapa porsi lagi" — dan keduanya berbeda persis
   * saat dua baris memperebutkan satu bahan. Komentar gerbangnya di
   * `service.ts` sudah menyatakannya sejak lama; yang belum ada sampai
   * 2026-09-06 adalah pintu untuk MENANYAKANNYA. Terukur pada DB gerbang:
   * 38 dari 57 menu berbagi bahan pembatas dengan menu lain (12 kelompok), dan
   * keranjang 20 PBB + 20 FS1 membuat kedua klien diam sebelum ditolak.
   *
   * TIDAK MENULIS APA PUN, dan sengaja TIDAK memakai transaksi: ia RAMALAN,
   * bukan janji. Gerbang yang sesungguhnya tetap di dalam `db.transaction`
   * milik `createSale` dengan `tx` — saldo yang dibaca di luar transaksi
   * penulisan adalah saldo dunia lain, dan itu tak berubah oleh rute ini.
   *
   * Peran `cashier` sama dengan `POST /penjualan`: pracek tak boleh lebih
   * longgar daripada pintu yang diramalnya.
   */
  .post("/cek-stok", requireRole("cashier"), zValidator("json", CekStokBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    const branchId = await branchUntukTulis(
      c,
      body.branch_id,
      "Kasir hanya boleh transaksi di cabangnya",
    );
    const [company] = await db
      .select({ blokirJualMinus: companies.blokirJualMinus })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    if (!company) throw new HTTPException(404, { message: "Perusahaan tidak ditemukan" });

    const katalog = await loadKatalog(db, auth.company_id!);
    const butuh = kebutuhanKeranjang(katalog, body.items, body.is_dine_in);
    // `db`, bukan `tx` — dan itu KONSEKUEN dengan sifatnya sebagai ramalan.
    // `bahanKurang` memakai `hitungSaldoCabang`, aturan saldo yang sama dengan
    // layar Stok dan dengan gerbangnya; yang berbeda hanya waktunya.
    // Bahan yang sudah dipesan open bill lain tak boleh dijanjikan lagi; bill
    // yang SEDANG dibayar dikecualikan — bahannya memang untuk dirinya.
    const cadangan = await cadanganOpenBill(db, auth.company_id!, branchId, katalog, body.open_bill_id);
    const kurang = await bahanKurang(db, auth.company_id!, branchId, butuh, cadangan);
    const akanDitolak =
      gerbangBerlaku({
        blokirJualMinus: company.blokirJualMinus,
        openBillId: body.open_bill_id,
      }) && kurang.length > 0;
    return c.json({
      blokir_jual_minus: company.blokirJualMinus,
      akan_ditolak: akanDitolak,
      // Kekurangannya dihitung SEKALIPUN setelannya mati: kasir tetap berhak
      // tahu bahwa keranjang ini akan membuat saldo minus. Yang berubah oleh
      // setelan adalah `akan_ditolak`, bukan angkanya.
      kurang: kurang.map((k) => ({
        ingredient_id: k.ingredient_id,
        nama: k.nama,
        satuan: k.satuan,
        saldo: k.saldo,
        butuh: k.butuh,
      })),
      pesan: kurang.length > 0 ? pesanStokKurang(kurang) : null,
    } satisfies CekStokResult);
  })
  .post("/", requireRole("cashier"), zValidator("json", SaleBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    // Idempotensi lintas jalur: bila client_ref ini SUDAH sukses (online sebelumnya
    // atau via /sync), balas sale yang ada — JANGAN buat ulang. Klaimnya diambil
    // PALING AWAL supaya retry (mis. setelah receiveTimeout) tak gagal hanya karena
    // shift sudah ditutup / validasi lain berubah — DAN supaya dua permintaan
    // ber-ref sama yang datang bersamaan tak sama-sama menerbitkan penjualan.
    const { data, baru } = await denganKlaimIdempoten(
      {
        companyId: auth.company_id!,
        clientRef: body.client_ref,
        userId: auth.sub,
        deviceId: body.device_id ?? null,
        tipe: "penjualan",
      },
      async (titipan) => {
        const branchId = await branchUntukTulis(
          c,
          body.branch_id,
          "Kasir hanya boleh transaksi di cabangnya",
        );
        // `shift_susulan` hanya berarti bagi jalur SINKRON (yang menyebut
        // shiftnya sendiri); di jalur online ia selalu false. Tidak ikut
        // dibalas supaya bentuk respons `POST /penjualan` tak berubah.
        const { shift_susulan: _susulan, ...result } = await createSale({
          wajibShiftTerbuka: true,
          companyId: auth.company_id!,
          branchId,
          cashierUserId: auth.sub,
          isDineIn: body.is_dine_in,
          mejaId: body.meja_id,
          catatan: body.catatan,
          diskonTipe: body.diskon_tipe,
          diskonNilai: body.diskon_nilai,
          diskonKategori: body.diskon_kategori ?? null,
          diskonCatatan: body.diskon_catatan ?? null,
          diskonPinOwner: body.diskon_pin_owner,
          customerNama: body.customer_nama,
          customerWa: body.customer_wa,
          kanal: body.kanal, voucher: body.voucher, tukarPoin: body.tukar_poin,
          totalDilihat: body.total_dilihat, versiAturan: body.versi_aturan,
          pembayaran: body.pembayaran,
          metodeBayar: body.metode_bayar,
          uangDiterima: body.uang_diterima,
          refBayar: body.ref_bayar,
          openBillId: body.open_bill_id,
          openBillSidik: body.open_bill_sidik,
          reservasiId: body.reservasi_id,
          tahanKembar: body.client_ref && !body.open_bill_id ? { jejak: bacaJejak(titipan) } : undefined,
          items: body.items,
        });
        /*
         * Bentuknya DITULIS, bukan disebar. `createSale` memulangkan baris
         * Drizzle mentah, dan `{ ...result }` mengirim seluruh kolomnya —
         * termasuk `totalHpp` & `items[].hppSatuan` ke rute yang
         * `requireRole("cashier")`. Terukur 2026-09-05: kasir membaca 4000 &
         * 2000 di sini, sementara `GET /:id` untuk transaksi yang sama
         * memulangkan null kepadanya. Satu penulis, satu gerbang.
         */
        return strukPenjualan(
          result.sale,
          result.items,
          result.addons,
          result.branch_nama,
          auth.nama,
          bolehLihatBiaya(auth.role),
          result.pembayaran,
          result.fiskal,
        );
      },
    );
    return c.json(data, baru ? 201 : 200);
  })
  .get("/", async (c) => {
    const auth = c.get("auth");
    // Kantor = pusat data penjualan: owner/admin boleh "?branch_id=all" untuk
    // melihat transaksi SEMUA cabang sekaligus (kasir/tim tetap terkunci).
    const semuaCabang = !terikatCabang(auth.role) && c.req.query("branch_id") === "all";
    const branchId = semuaCabang ? null : await resolveBranchId(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    // Satu-satunya situs (dari 36) yang sudah MENOLAK sejak awal — tapi
    // regex-saja, jadi `2026-02-30` tetap lolos ke SQL. Rumahnya disatukan.
    const tanggal =
      tanggalQuery(c, "tanggal") ?? tanggalDi(company?.timezone ?? "Asia/Jakarta");
    // Riwayat transaksi untuk kasir: cek pesanan / cetak ulang struk.
    const rows = await db
      .select({
        id: sales.id,
        nomor: sales.nomor,
        waktu: sales.waktu,
        total: sales.total,
        is_dine_in: sales.isDineIn,
        // Penanda penyajian hidup PER BARIS sejak papan pesanan jadi per-baris.
        // Riwayat cuma butuh satu badge, jadi diturunkan: "bawa pulang" hanya
        // bila SEMUA barisnya begitu — satu piring yang tetap di tempat sudah
        // cukup membuat pesanan ini bukan pesanan bawa pulang.
        sajian_takeaway: sql<boolean>`COALESCE((SELECT bool_and(si.sajian_takeaway) FROM sale_items si WHERE si.sale_id = ${sales.id}), false)`,
        // Cacah per cara penyajian: `bool_and` di atas tak bisa membedakan
        // "semuanya di piring" dari "sebagian dibungkus" — keduanya false.
        item_takeaway: sql<number>`(SELECT COUNT(*)::int FROM sale_items si WHERE si.sale_id = ${sales.id} AND si.sajian_takeaway)`,
        item_dine_in: sql<number>`(SELECT COUNT(*)::int FROM sale_items si WHERE si.sale_id = ${sales.id} AND NOT si.sajian_takeaway)`,
        meja: sales.mejaLabel,
        kasir: users.nama,
        konsumen: sales.customerNama,
        metode: sales.metodeBayar,
        dibatalkan_at: sales.dibatalkanAt,
        batal_kategori: sales.batalKategori,
        batal_catatan: sales.batalCatatan,
        cabang: branches.nama,
        jumlah_item: sql<number>`(SELECT COUNT(*)::int FROM sale_items si WHERE si.sale_id = ${sales.id})`,
        /*
         * LAMA PESANAN RAMPUNG — "berapa lama tamu menunggu sampai semuanya
         * keluar", bukan jumlah waktu tiap sajian. Dapur mengerjakan beberapa
         * sajian sekaligus; menjumlahkannya melaporkan penantian yang tak
         * pernah terjadi.
         *
         * `FILTER (WHERE ... <> 'batal')` di kedua sisi: baris batal tak
         * menahan pesanan jadi rampung dan tak ikut menentukan kapan mulai atau
         * selesai. `NULL` bila masih ada yang dikerjakan, bila seluruh barisnya
         * batal, atau bila dapur tak pernah menandai apa pun — dan NULL itu
         * disengaja. Nol berarti "keluar seketika", yang justru membuat
         * transaksi lama yang tak pernah dicatat terlihat paling cepat.
         *
         * `GREATEST(..., 0)` menjaga jam server yang pernah mundur tak
         * melahirkan durasi negatif.
         */
        pesanan_durasi_detik: sql<number | null>`(
          SELECT GREATEST(0, EXTRACT(EPOCH FROM (
                   MAX(si.pesanan_status_at) - MIN(si.pesanan_masuk_at)))::int)
          FROM sale_items si
          WHERE si.sale_id = ${sales.id} AND si.pesanan_status <> 'batal'
          HAVING COUNT(*) > 0
             AND COUNT(*) FILTER (WHERE si.pesanan_status <> 'selesai') = 0
             AND COUNT(*) FILTER (WHERE si.pesanan_status_at IS NULL) = 0
        )`,
        pesanan_selesai_pada: sql<string | null>`(
          SELECT MAX(si.pesanan_status_at)
          FROM sale_items si
          WHERE si.sale_id = ${sales.id} AND si.pesanan_status <> 'batal'
          HAVING COUNT(*) > 0
             AND COUNT(*) FILTER (WHERE si.pesanan_status <> 'selesai') = 0
             AND COUNT(*) FILTER (WHERE si.pesanan_status_at IS NULL) = 0
        )`,
      })
      .from(sales)
      .leftJoin(users, eq(sales.cashierUserId, users.id))
      .leftJoin(branches, eq(sales.branchId, branches.id))
      .where(
        and(
          eq(sales.companyId, auth.company_id!),
          ...(branchId ? [eq(sales.branchId, branchId)] : []),
          eq(sales.saleDate, tanggal),
          isNull(sales.deletedAt),
        ),
      )
      .orderBy(desc(sales.waktu));
    return c.json(
      rows.map(({ dibatalkan_at, batal_kategori, batal_catatan, ...r }) => ({
        ...r,
        dibatalkan: dibatalkan_at !== null,
        batal_alasan: teksAlasanBatal(batal_kategori, batal_catatan),
        /*
         * Dinormalkan ke ISO. Kolom Drizzle (`waktu` di baris yang sama) sudah
         * berupa `Date` dan ikut jadi ISO sendiri, tapi medan ini lahir dari
         * `sql<...>` mentah sehingga driver memulangkannya apa adanya:
         * "2026-08-18 23:59:59.467+00" — spasi, bukan "T". `Date.parse` di
         * Safari menolak bentuk itu, jadi satu baris riwayat bisa tampil
         * "Invalid Date" hanya di sebagian perangkat.
         */
        pesanan_selesai_pada: r.pesanan_selesai_pada
          ? new Date(r.pesanan_selesai_pada).toISOString()
          : null,
        // Driver memulangkan agregat numerik sebagai string pada sebagian tipe;
        // DTO-nya menjanjikan number.
        pesanan_durasi_detik:
          r.pesanan_durasi_detik == null ? null : Number(r.pesanan_durasi_detik),
      })),
    );
  })
  .get("/:id", async (c) => {
    const auth = c.get("auth");
    const [sale] = await db
      .select(KOLOM_SALE)
      .from(sales)
      .where(
        and(
          eq(sales.id, c.req.param("id")),
          eq(sales.companyId, auth.company_id!),
          isNull(sales.deletedAt),
        ),
      );
    if (!sale) throw new HTTPException(404, { message: "Transaksi tidak ditemukan" });
    // Kasir hanya boleh melihat transaksi di cabangnya.
    if (terikatCabang(auth.role) && sale.branchId !== auth.branch_id) {
      throw new HTTPException(403, { message: "Kasir hanya boleh melihat transaksi cabangnya" });
    }
    const items = await db
      .select()
      .from(saleItems)
      .where(eq(saleItems.saleId, sale.id))
      .orderBy(saleItems.pesananMasukAt, saleItems.urutan, saleItems.id);
    const addons = await muatAddonPenjualan(
      db,
      auth.company_id!,
      items.map((i) => i.id),
    );
    const [branch] = await db
      .select({ nama: branches.nama })
      .from(branches)
      .where(eq(branches.id, sale.branchId));
    const [kasirUser] = await db
      .select({ nama: users.nama })
      .from(users)
      .where(eq(users.id, sale.cashierUserId));
    /*
     * BIAYA hanya untuk manajemen. Balasan ini membawa `sale.totalHpp` dan
     * `items[].hppSatuan` — terukur 2026-08-26 dengan token `bar` dan
     * `cashier`: keduanya membaca 5662,0314, angka yang sama persis dengan
     * owner. Barisnya sendiri (`hppSatuan`) ikut dinihilkan; menutup totalnya
     * saja adalah pagar yang bisa dilangkahi dari balasan yang sama.
     *
     * Papan pesanan TIDAK tersentuh: SnackBar "HPP transaksi dihitung ulang"
     * di ponsel membaca `total_hpp` dari balasan POST
     * `/pesanan/:jenis/:id/item/:itemId/sajian`, bukan dari sini.
     */
    // Faktur ZATCA nota ini (bila ada) — supaya struk yang dibuka ulang tetap ber-QR.
    const fiskal = await fiskalNota(db, auth.company_id!, sale.id);
    return c.json(
      strukPenjualan(
        sale,
        items,
        addons,
        branch?.nama ?? "",
        kasirUser?.nama ?? null,
        bolehLihatBiaya(auth.role),
        sale.metodeBayar === "campuran" ? (await db
            .select().from(salePayments).where(eq(salePayments.saleId, sale.id)))
            .flatMap(b => b.metode === "campuran" ? [] : [{ metode: b.metode, nominal: b.nominal }]) : [],
        fiskal,
      ),
    );
  })
  /**
   * SLIP PESANAN penjualan ini — menu & jumlah saja, TANPA HARGA.
   *
   * Untuk klien yang tak bisa memakai `@kakarut/shared` (mobile Flutter): byte
   * ESC/POS-nya dirender server dan dipulangkan base64, siap dikirim ke printer.
   * Web menyusunnya sendiri dari paket shared.
   *
   * Memakai pemuat & gerbang yang SAMA dengan `GET /:id` di atas — termasuk
   * kunci cabang bagi kasir. Endpoint yang memuat datanya sendiri akan jadi
   * salinan kedua dari aturan "boleh melihat transaksi mana".
   */
  .get("/:id/slip", async (c) => {
    const auth = c.get("auth");
    const [sale] = await db
      .select(KOLOM_SALE)
      .from(sales)
      .where(
        and(
          eq(sales.id, c.req.param("id")),
          eq(sales.companyId, auth.company_id!),
          isNull(sales.deletedAt),
        ),
      );
    if (!sale) throw new HTTPException(404, { message: "Transaksi tidak ditemukan" });
    if (terikatCabang(auth.role) && sale.branchId !== auth.branch_id) {
      throw new HTTPException(403, { message: "Kasir hanya boleh melihat transaksi cabangnya" });
    }
    const items = await db
      .select()
      .from(saleItems)
      .where(eq(saleItems.saleId, sale.id))
      .orderBy(saleItems.pesananMasukAt, saleItems.urutan, saleItems.id);
    const addonPerBaris = kelompokkanAddon(
      await muatAddonPenjualan(
        db,
        auth.company_id!,
        items.map((i) => i.id),
      ),
      (a) => a.saleItemId,
    );
    const [branch] = await db
      .select({ nama: branches.nama })
      .from(branches)
      .where(eq(branches.id, sale.branchId));
    const [comp] = await db
      .select({ nama: companies.nama, timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const [kasirUser] = await db
      .select({ nama: users.nama })
      .from(users)
      .where(eq(users.id, sale.cashierUserId));

    return c.json(
      responsSlip(
        {
          companyNama: comp?.nama ?? "",
          branchNama: branch?.nama ?? "",
          nomor: sale.nomor,
          waktu: waktuKertas(sale.waktu, comp?.timezone ?? "Asia/Jakarta"),
          isDineIn: sale.isDineIn,
          mejaLabel: sale.mejaLabel,
          customerNama: sale.customerNama,
          items: items.map((it) => ({
            nama: it.menuNama,
            // Porsi yang DITAGIH: sajian yang sudah dikembalikan tak perlu
            // dimasak lagi, dan slip ini dibaca dapur.
            qty: qtyDitagih(it),
            tag: it.isDineIn !== sale.isDineIn ? (it.isDineIn ? "DI" : "TA") : null,
            catatan: it.catatan,
            // nama & jumlah saja — slip dapur tak membawa harga
            addons: (addonPerBaris.get(it.id) ?? []).map((a) => ({ nama: a.nama, jumlah: a.jumlah })),
          })),
          catatan: sale.catatan,
          kasir: kasirUser?.nama ?? null,
        },
        opsiKertasDariQuery(c),
      ),
    );
  })
  .delete(
    "/:id",
    requireRole("owner", "admin"),
    async (c) => {
      const auth = c.get("auth");
      /*
       * SHIFT YANG SUDAH DITUTUP DIKUNCI (2026-12-03). Kas harapan tutup kasir
       * dihitung ulang setiap kali dibaca dan mengecualikan transaksi yang
       * dihapus — jadi menghapus transaksi shift lama diam-diam mengubah
       * angka closing yang sudah ditandatangani (pas jadi minus/plus).
       * Transaksi seperti itu dibatalkan (void): uangnya keluar di shift
       * yang sedang buka, closing lama tetap.
       */
      const [shiftnya] = await db
        .select({ closedAt: shifts.closedAt, pos:sales.pos })
        .from(sales)
        .innerJoin(shifts, eq(sales.shiftId, shifts.id))
        .where(and(eq(sales.id, c.req.param("id")), eq(sales.companyId, auth.company_id!)));
      if (shiftnya?.closedAt) {
        throw new HTTPException(409, {
          message:
            "Shift transaksi ini sudah ditutup — hapus akan mengubah tutup kasir. Gunakan Batalkan transaksi.",
        });
      }
      if (shiftnya?.pos && (shiftnya.pos.poin_diperoleh || shiftnya.pos.poin_ditukar || shiftnya.pos.promo_id)) {
        throw new HTTPException(409, {message:"Gunakan Batalkan transaksi agar promo dan poin nota ini ikut dikoreksi."});
      }
      // Nota berpiutang: menghapusnya akan meninggalkan utang member tanpa
      // nota. Pembatalan (void) mengurangi piutangnya lewat buku yang sama.
      const [berutang] = await db.select({ id: mutasiPiutang.id }).from(mutasiPiutang)
        .where(and(eq(mutasiPiutang.saleId, c.req.param("id")), eq(mutasiPiutang.companyId, auth.company_id!)))
        .limit(1);
      if (berutang) {
        throw new HTTPException(409, { message: "Nota ini memuat piutang member — gunakan Batalkan transaksi agar piutangnya ikut dikoreksi." });
      }
      // Nota yang memakai DP reservasi: menghapusnya membuat DP itu "terpakai"
      // tanpa nota. Pembatalan (void) mengembalikannya ke saldo DP.
      const [ber_dp] = await db.select({ id: mutasiDpReservasi.id }).from(mutasiDpReservasi)
        .where(and(eq(mutasiDpReservasi.saleId, c.req.param("id")), eq(mutasiDpReservasi.companyId, auth.company_id!)))
        .limit(1);
      if (ber_dp) {
        throw new HTTPException(409, { message: "Nota ini memakai DP reservasi — gunakan Batalkan transaksi agar DP-nya kembali." });
      }
      // Cukup konfirmasi (tanpa password): SOFT-DELETE → Tempat Sampah,
      // bisa dipulihkan. Baris & item/konsumsi tetap ada (audit),
      // saldo stok pulih karena semua agregasi memfilter deleted_at IS NULL.
      // Satu transaksi: nota masuk Sampah dan pembaliknya masuk antrean
      // TeraKuntansi bersama-sama, atau tidak sama sekali.
      const row = await db.transaction(async (tx) => {
        // ZATCA melarang faktur yang sudah terbit dihapus: koreksinya nota kredit.
        if (await notaSudahDifakturkan(tx, auth.company_id!, c.req.param("id"))) {
          throw new HTTPException(409, {
            message: "Nota ini sudah difakturkan ke ZATCA dan tidak boleh dihapus. Gunakan Batalkan transaksi agar terbit nota kredit.",
          });
        }
        const [baris] = await tx
          .update(sales)
          .set({ deletedAt: new Date(), deletedBy: auth.sub })
          .where(
            and(
              eq(sales.id, c.req.param("id")),
              eq(sales.companyId, auth.company_id!),
              isNull(sales.deletedAt),
            ),
          )
          .returning();
        if (!baris) return null;
        await catatKejadianTera(tx, {
          jenis: "hapus",
          nota: baris,
          terjadi: baris.deletedAt ?? new Date(),
          sebelum: keadaan(baris),
          sesudah: null,
          pembayaran: (await uangBersihNota(tx, baris)).map((b) => ({ ...b, nominal: -b.nominal })),
        });
        return baris;
      });
      if (!row) throw new HTTPException(404, { message: "Transaksi tidak ditemukan" });
      return c.json({ ok: true, nomor: row.nomor });
  })
  /**
   * REFUND SEBAGIAN — sajian yang tak jadi dibuat karena bahannya habis.
   *
   * KASIR BOLEH, dan itu disengaja: pembelinya sedang berdiri di depan kasir,
   * memanggil owner berarti menahan antrean. Wewenangnya ditukar dengan jejak —
   * `sale_refunds` menyimpan siapa, kapan, berapa, dan alasannya, dan owner
   * memeriksanya belakangan.
   *
   * Peran terikat cabang otomatis terkunci ke cabangnya sendiri lewat
   * `resolveBranchId`; owner/admin bisa merefund transaksi cabang mana pun.
   */
  .post(
    "/:id/refund",
    requireRole("owner", "admin", "cashier"),
    zValidator(
      "json",
      z.object({
        alasan: z.string().nullish(),
        client_ref: clientRefField,
        device_id: deviceIdField,
        /** PIN owner/admin yang hadir — WAJIB bila yang merefund kasir */
        pin_owner: z.string().regex(POLA_PIN_REFUND, "PIN harus 6 angka").nullish(),
        /**
         * Lewat apa uang refund DIKEMBALIKAN ke konsumen. Absen = sama dengan
         * metode bayar penjualannya (perilaku lama). `tunai` pada penjualan
         * QRIS = diambil dari laci → mengurangi kas harapan tutup kasir.
         */
        alokasi_kembali: alokasiBody.optional(),
          metode_kembali: z.enum(["tunai", "qris", "transfer"]).optional(),
        items: z
          .array(
            z.object({
              sale_item_id: z.string().uuid(),
              qty: z.number().positive().max(BATAS_QTY_BARIS),
            }),
          )
          .min(1)
          .max(500),
      }).strict(),
    ),
    async (c) => {
      const auth = c.get("auth");
      const body = c.req.valid("json");
      const saleId = c.req.param("id");
      /**
       * IDEMPOTENSI — sama pentingnya di sini seperti di `POST /penjualan`,
       * dan akibat salahnya justru lebih buruk: refund yang terkirim dua kali
       * MENGEMBALIKAN UANG DUA KALI. Validasi "melebihi sisa porsi" tak
       * menolongnya — selama masih ada porsi tersisa, permintaan kedua sah
       * secara aturan dan langsung dieksekusi.
       *
       * Kejadiannya sama persis: jaringan putus sesudah server menyimpan tapi
       * sebelum balasannya sampai. Dan itu TIDAK SELALU BUTUH MANUSIA — terukur
       * di Chromium, browser mengulang sendiri POST yang soketnya ditutup pada
       * koneksi keep-alive yang dipakai ulang. Klien tanpa `client_ref` bisa
       * merefund dua kali walau kasirnya menekan tombol sekali.
       */
      /*
       * Klaimnya diambil SEBELUM eksekusi, bukan sekadar diperiksa. Memeriksa
       * saja tak menutup apa pun di sini: `refundSajian` mengunci barisnya
       * dengan `FOR UPDATE`, jadi permintaan kedua yang ber-ref sama tidak
       * ditolak — ia MENUNGGU yang pertama selesai, lalu membaca sisa porsi
       * yang memang masih ada, lalu mengembalikan uang untuk kedua kalinya.
       * Penguncian barisnya justru yang membuat urutannya rapi dan salah.
       *
       * Bila `refundSajian` melempar, klaimnya DILEPAS (lihat kontraknya di
       * `denganKlaimIdempoten`) — persis niat yang sudah ditulis di sini
       * sebelumnya: ledger tak boleh menyimpan apa pun untuk refund yang tak
       * pernah terjadi, supaya percobaan ulang benar-benar dijalankan.
       */
      const { data } = await denganKlaimIdempoten(
        {
          companyId: auth.company_id!,
          clientRef: body.client_ref,
          userId: auth.sub,
          deviceId: body.device_id ?? null,
          tipe: "refund",
        },
        async () => {
          // Kasir hanya boleh menyentuh transaksi CABANGNYA. Tanpa ini, id
          // transaksi cabang lain yang bocor ke tangan kasir cukup untuk
          // mengembalikan uang di pembukuan yang bukan urusannya.
          if (terikatCabang(auth.role)) {
            const [milik] = await db
              .select({ branchId: sales.branchId })
              .from(sales)
              .where(and(eq(sales.id, saleId), eq(sales.companyId, auth.company_id!)));
            if (!milik || milik.branchId !== auth.branch_id) {
              throw new HTTPException(404, { message: "Transaksi tidak ditemukan" });
            }
          }
          // Kasir butuh izin owner/admin di tempat (laporan uji 31 Okt 2026).
          const disetujuiOleh =
            auth.role === "cashier" ? await izinRefundKasir(auth.company_id!, body.pin_owner, auth.sub) : null;
          const hasil = await db.transaction((tx) =>
            refundSajian(tx, {
              saleId,
              companyId: auth.company_id!,
              userId: auth.sub,
              disetujuiOleh,
              alasan: body.alasan,
              alokasiKembali: body.alokasi_kembali,
              metodeKembali: body.metode_kembali ?? null,
              items: body.items.map((i) => ({ saleItemId: i.sale_item_id, qty: i.qty })),
            }),
          );
          return {
            ok: true,
            nominal: hasil.nominal,
            total_lama: hasil.totalLama,
            total_baru: hasil.totalBaru,
            metode_kembali: hasil.metodeKembali,
          };
        },
      );
      return c.json(data);
    },
  )
  /**
   * BATALKAN TRANSAKSI (VOID) — permintaan pemilik 2026-12-03.
   *
   * Mengikuti praktik POS lain: transaksinya TIDAK dihapus. Sisa porsinya
   * dikembalikan lewat mesin refund (`refundSajian`, jenis `void`), jadi:
   *   - uangnya keluar di shift yang SEDANG buka — closing lama tak berubah;
   *   - stok bahannya kembali (konsumsi disusun ulang dari porsi ditagih);
   *   - PB1 & diskon ikut menyusut proporsional.
   * Alasan wajib (kategori, + catatan untuk "Lainnya"); kasir butuh PIN
   * owner/admin seperti refund.
   */
  .post(
    "/:id/batal",
    requireRole("owner", "admin", "cashier"),
    zValidator(
      "json",
      z
        .object({
          kategori: z.enum(KODE_KATEGORI_BATAL),
          catatan: z.string().trim().max(300).nullish(),
          client_ref: clientRefField,
          device_id: deviceIdField,
          pin_owner: z.string().regex(POLA_PIN_REFUND, "PIN harus 6 angka").nullish(),
          alokasi_kembali: alokasiBody.optional(),
          metode_kembali: z.enum(["tunai", "qris", "transfer"]).optional(),
        })
        .strict(),
    ),
    async (c) => {
      const auth = c.get("auth");
      const body = c.req.valid("json");
      const saleId = c.req.param("id");
      const catatan = body.catatan?.trim() || null;
      if (catatanBatalWajib(body.kategori) && !catatan) {
        throw new HTTPException(400, { message: "Tulis catatan untuk alasan \"Lainnya\"" });
      }
      const { data } = await denganKlaimIdempoten(
        {
          companyId: auth.company_id!,
          clientRef: body.client_ref,
          userId: auth.sub,
          deviceId: body.device_id ?? null,
          tipe: "batal",
        },
        async () => {
          if (terikatCabang(auth.role)) {
            const [milik] = await db
              .select({ branchId: sales.branchId })
              .from(sales)
              .where(and(eq(sales.id, saleId), eq(sales.companyId, auth.company_id!)));
            if (!milik || milik.branchId !== auth.branch_id) {
              throw new HTTPException(404, { message: "Transaksi tidak ditemukan" });
            }
          }
          const disetujuiOleh =
            auth.role === "cashier" ? await izinRefundKasir(auth.company_id!, body.pin_owner, auth.sub) : null;
          const hasil = await db.transaction(async (tx) => {
            const [sale] = await tx
              .select({ id: sales.id, dibatalkanAt: sales.dibatalkanAt })
              .from(sales)
              .where(and(eq(sales.id, saleId), eq(sales.companyId, auth.company_id!), isNull(sales.deletedAt)))
              .for("update");
            if (!sale) throw new HTTPException(404, { message: "Transaksi tidak ditemukan" });
            if (sale.dibatalkanAt) throw new HTTPException(409, { message: "Transaksi ini sudah dibatalkan" });
            const sisa = (
              await tx
                .select({ id: saleItems.id, qty: saleItems.qty, qtyRefund: saleItems.qtyRefund })
                .from(saleItems)
                .where(eq(saleItems.saleId, saleId))
            )
              .map((b) => ({ saleItemId: b.id, qty: qtyDitagih(b) }))
              .filter((b) => b.qty > 0);
            const alasan = teksAlasanBatal(body.kategori, catatan);
            // Seluruh porsi sudah dikembalikan lewat refund: tak ada uang yang
            // tersisa untuk dikembalikan — cukup ditandai dibatalkan.
            const r =
              sisa.length > 0
                ? await refundSajian(tx, {
                    saleId,
                    companyId: auth.company_id!,
                    userId: auth.sub,
                    disetujuiOleh,
                    alasan,
                    alokasiKembali: body.alokasi_kembali,
                    metodeKembali: body.metode_kembali ?? null,
                    jenis: "void",
                    items: sisa,
                  })
                : null;
            // KLAIM bersyarat: dua pembatalan serentak tak boleh sama-sama
            // menang (yang kalah ikut membatalkan refund-nya lewat rollback).
            const kena = await tx
              .update(sales)
              .set({
                dibatalkanAt: new Date(),
                dibatalkanOleh: auth.sub,
                batalKategori: body.kategori,
                batalCatatan: catatan,
                batalDisetujuiOleh: disetujuiOleh,
              })
              .where(and(eq(sales.id, saleId), isNull(sales.dibatalkanAt)))
              .returning({ id: sales.id });
            if (kena.length === 0) throw new HTTPException(409, { message: "Transaksi ini sudah dibatalkan" });
            return r;
          });
          return {
            ok: true,
            nominal: hasil?.nominal ?? 0,
            metode_kembali: hasil?.metodeKembali ?? null,
            alasan: teksAlasanBatal(body.kategori, catatan),
          };
        },
      );
      return c.json(data);
    },
  );
