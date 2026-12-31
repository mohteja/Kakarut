import { aturanUntukCabang, ATURAN_AWAL, batasDiskonRupiah, diskonPerluPin, hargaKanal, hitungAturanKasir, promoUntukMember, type KanalJual, type PosNota } from "@kakarut/shared";
import { izinRefundKasir } from "../../lib/pin-refund";
import { rincianMutasiPoin } from "../aturan-kasir/poin";
import { bacaAturan, saldoPoin, statusMemberDariId } from "../aturan-kasir/service";
import { aturanKasir, mutasiDpReservasi, mutasiPiutang, mutasiPoin, pemakaianPromoUltah, pemakaianVoucher, reservasi } from "../../db/schema";
import { waktuDi } from "../../lib/time";
import { ambilNomorAntrean } from "../meja/antrean";
import { sidikBill } from "../open-bill/sidik";
import { and, eq, isNull, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import {
  bulatUang,
  dibatalkanDapur,
  hargaAddon,
  hitungPb1,
  penandaSajian,
  porsiPesananBaru,
  sertakanSisaPorsi,
  profilNegara,
  qtyEfektif,
  type SaleItemInput,
  type SebabPenjualanGagal,
} from "@kakarut/shared";
import { type JejakTahan, tahanKembar } from "./kembar";
import { cadanganOpenBill, gerbangBerlaku, pesanStokKurang } from "./stok-keranjang";
import { db, type Tx } from "../../db/client";
import {
  branches,
  companies,
  meja,
  openBillItems,
  openBills,
  saleConsumptions,
  saleItemAddons,
  saleItems,
  sales,
  salePayments,
  shifts,
} from "../../db/schema";
import {
  BATAS_HARGA,
  BATAS_HPP,
  BATAS_QTY_STOK,
  BATAS_UANG,
  keSkalaKolom,
  pastikanMuat,
  SKALA_HPP_KOLOM,
  SKALA_UANG_KOLOM,
} from "../../lib/batas-angka";
import { kodeCabang, tanggalDi } from "../../lib/time";
import { SKEW_MENIT } from "../../lib/waktu-kejadian";
import { upsertCustomer } from "../customer/service";
import { bagianPiutang, pastikanPiutangBoleh } from "../piutang/service";
import { bagianDp, kunciReservasi, pastikanDpBoleh, RESERVASI_AKTIF } from "../reservasi/service";
import {
  hppBaris,
  komponenEfektif,
  loadKatalog,
  tambahKebutuhanBaris,
  tampilDiCabang,
  type AddonSnapBaris,
} from "../menu/service";
import { kelompokkanAddon, muatAddonBill, pastikanAddon, pastikanAddonSama, snapDariBaris } from "../menu/addon";
import { bahanKurang } from "../stok/service";
import { catatKejadianTera, keadaan } from "../tera/antrean";
import { terbitkanFaktur } from "../zatca/terbit";

/**
 * Penolakan penjualan yang membawa SEBAB terstruktur, bukan cuma teks.
 *
 * Klien offline harus memutuskan nasib perintah di antreannya: dibuang (karena
 * transaksinya SUDAH tercatat) atau ditampilkan ke kasir (karena TIDAK). Teks
 * pesan tak boleh jadi dasar keputusan itu — ia berubah kapan saja dan tak
 * bisa diuji. `sebab` ikut ke badan respons lewat `app.onError` (jalur online)
 * maupun lewat item gagal `POST /api/sync` (jalur antrean).
 */
export class PenjualanGagal extends HTTPException {
  constructor(
    status: 409,
    message: string,
    readonly sebab: SebabPenjualanGagal,
  ) {
    super(status, { message });
  }
}

/** Diskon tanpa alasan / di atas batas tanpa PIN (2026-12-03). */
export class DiskonButuhIzin extends HTTPException {
  constructor(
    message: string,
    readonly sebab: "diskon_butuh_pin" | "alasan_diskon_wajib",
  ) {
    super(400, { message });
  }
}

export interface CreateSaleParams {
  kanal?: KanalJual;
  voucher?: string;
  tukarPoin?: number;
  totalDilihat?: number;
  versiAturan?: string | null;
  companyId: string;
  branchId: string;
  cashierUserId: string;
  isDineIn: boolean;
  /** meja terpilih — bila ada, tipe meja jadi sumber kebenaran dine-in transaksi */
  mejaId?: string | null;
  catatan?: string | null;
  /** diskon per transaksi: "persen" (nilai 0–100) atau "nominal" (Rp) */
  diskonTipe?: "persen" | "nominal";
  diskonNilai?: number;
  /**
   * ALASAN DISKON (2026-12-03) — kode `KATEGORI_DISKON`. Wajib bila ada diskon,
   * kecuali transaksi susulan (offline dari aplikasi lama): penjualannya sudah
   * terjadi, menolaknya hanya menghapus catatan uang.
   */
  diskonKategori?: string | null;
  diskonCatatan?: string | null;
  diskonPinOwner?: string | null;
  /** identitas konsumen/member (opsional) — WA jadi kunci member */
  customerNama?: string | null;
  customerWa?: string | null;
  /** pembayaran: metode + uang tunai diterima (untuk kembalian) */
  metodeBayar?: import("@kakarut/shared").MetodeBayar;
  pembayaran?: import("@kakarut/shared").BagianBayar[];
  uangDiterima?: number | null;
  /** no. referensi QRIS/transfer; diabaikan untuk tunai */
  refBayar?: string | null;
  /**
   * Waktu kejadian transaksi (sinkron offline). Bila diisi: dipakai sebagai
   * timestamp struk + tanggal bisnis (untuk nomor & rekap/shift). Bila kosong:
   * waktu server saat ini (jalur online biasa).
   */
  waktu?: Date;
  /**
   * Shift kasir tempat transaksi dibukukan. Jalur sinkron offline MENGISINYA
   * agar transaksi susulan tetap masuk rekap shift yang benar meski `waktu`-nya
   * jatuh setelah shift ditutup.
   *
   * Jika kosong, cari shift cabang saat transaksi disimpan.
   */
  shiftId?: string | null;
  /** Pembayaran online harus memiliki shift terbuka, termasuk saat berpapasan dengan tutup kasir. */
  wajibShiftTerbuka?: boolean;
  /**
   * Open bill yang sedang dibayar. Bila diisi, baris ber-`open_bill_item_id`
   * ditagih memakai harga yang dikunci di bill saat dipesan.
   */
  openBillId?: string | null;
  /**
   * Sidik bill itu seperti saat dimuat layar pembayarnya. Bila diisi dan isi
   * bill sudah lain, pembayarannya ditolak `bill_berubah`. Hanya jalur online
   * yang mengisinya.
   */
  openBillSidik?: string | null;
  /** reservasi yang DP-nya dipakai / tamunya datang (jalur online saja) */
  reservasiId?: string | null;
  /**
   * Transaksi SUSULAN — sudah terjadi di lapangan, baru sampai ke server
   * sekarang (sinkron offline). Gerbang "tolak melebihi stok" TIDAK berlaku
   * untuknya: makanannya sudah disajikan dan uangnya sudah diterima, jadi
   * menolaknya bukan mencegah apa pun — ia hanya menghapus penjualan
   * sungguhan dari pembukuan, permanen, karena antrean klien menandai
   * perintah yang ditolak server sebagai gagal dan tak pernah mengirimnya
   * lagi.
   */
  transaksiSusulan?: boolean;
  /**
   * Tahan dulu bila pesanan yang sama persis baru saja dibayar (`kembar.ts`).
   * `jejak` = penahanan sebelumnya untuk kiriman yang sama. Hanya jalur online
   * yang mengisinya.
   */
  tahanKembar?: { jejak: JejakTahan | null };
  items: SaleItemInput[];
}

/**
 * Buat transaksi penjualan — SATU transaksi database:
 * struk + item (snapshot harga & HPP) + konsumsi bahan (snapshot, dengan
 * aturan dine-in: kemasan tidak dikonsumsi, complement × 0.5).
 */
export async function createSale(params: CreateSaleParams) {
  return db.transaction(async (tx) => {
    const nota = await siapkanPenjualan(tx, params);
    if (params.tahanKembar) await tahanKembar(tx, nota, params.tahanKembar.jejak);
    return simpanPenjualan(tx, { companyId: params.companyId, openBillId: params.openBillId, pembayaran: params.pembayaran }, nota);
  });
}

// QRIS memakai perhitungan kasir yang sama. Simpan snapshot sebelum menghubungi gateway.
export async function siapkanPenjualan(tx: Tx, params: CreateSaleParams, untukQris = false) {
  if (params.items.length === 0) {
    throw new HTTPException(400, { message: "Transaksi tanpa item" });
  }

    // Lock baris cabang → nomor struk berurutan aman dari race
    const [branch] = await tx
      .select()
      .from(branches)
      .where(and(eq(branches.id, params.branchId), eq(branches.companyId, params.companyId)))
      .for("update");
    if (!branch) throw new HTTPException(404, { message: "Cabang tidak ditemukan" });

    const [company] = await tx
      .select()
      .from(companies)
      .where(eq(companies.id, params.companyId));
    if (!company) throw new HTTPException(404, { message: "Perusahaan tidak ditemukan" });

    /*
     * SHIFT PENANGGUNG transaksi ini.
     *
     * Jalur sinkron offline mengirimkannya sendiri (transaksi susulan harus
     * masuk shift yang benar walau waktunya jatuh setelah shift itu ditutup).
     * Jalur online dulu tidak mengirim apa pun — padahal ia BARU SAJA mencari
     * shift terbukanya untuk gerbang "Kasir belum dibuka", lalu membuang
     * hasilnya. Akibatnya `sales.shift_id` NULL di setiap transaksi online, dan
     * penautan ke shift jatuh seluruhnya ke jendela waktu. Kolom yang ada
     * justru untuk memperbaiki itu jadi tak pernah terisi di jalur yang paling
     * ramai.
     *
     * Dicari DI DALAM transaksi ini, bukan di pemanggil, karena dua alasan:
     * pemanggil berikutnya tak bisa lupa memakainya, dan `FOR SHARE` di sini
     * betul-betul menggigit — `POST /shift/tutup` menutup lewat UPDATE biasa,
     * yang menunggu kunci ini lepas. Tanpa itu shift bisa tertutup di sela
     * pencarian dan penyimpanan, dan transaksinya membukukan diri ke shift yang
     * sudah dihitung dan dicocokkan.
     */
    let shiftId = params.shiftId ?? null;
    /**
     * PENJUALAN INI MENDARAT DI SHIFT YANG SUDAH DITUTUP — dipulangkan ke
     * pemanggil supaya ia melaporkan TULISAN, bukan bacaannya sendiri.
     */
    let shiftSusulan = false;
    if (shiftId) {
      /*
       * KUNCINYA SAMA, DAN DI SINILAH IA PALING DIBUTUHKAN.
       *
       * Cabang di bawah (pemanggil TIDAK menyebut shift) sudah mengunci
       * barisnya sejak lama, lengkap dengan alasannya di komentar atas. Cabang
       * INI — pemanggil MENYEBUT shiftnya — melewatinya, dan yang melewatinya
       * justru satu-satunya jalur yang bisa menghasilkan transaksi susulan:
       * sinkron offline SELALU mengisi `shiftId`. Penjaganya ada, ditulis,
       * dikomentari, dan dipasang di pintu yang bukan pintu yang membutuhkannya.
       *
       * `FOR UPDATE`, bukan `FOR SHARE`, sebab baris ini mungkin KITA TULIS
       * beberapa baris di bawah: dua pemegang kunci berbagi yang sama-sama naik
       * ke tulis akan saling menunggu selamanya, dan deadlock di jalur ini
       * berarti perintahnya tercatat `gagal` — penjualannya hilang permanen.
       * Ongkos berurutannya nol: `branches` sudah dikunci `FOR UPDATE` di awal
       * transaksi ini, jadi penjualan satu cabang memang sudah berurutan.
       *
       * `closed_at` yang dibaca di bawah kunci ini adalah FAKTA SAAT
       * PENYIMPANAN, bukan tebakan dari bacaan pemanggil yang bisa sudah basi
       * beberapa puluh milidetik kemudian.
       */
      const [tujuan] = await tx
        .select({ id: shifts.id, closedAt: shifts.closedAt })
        .from(shifts)
        .where(and(eq(shifts.id, shiftId), eq(shifts.companyId, params.companyId)))
        .for("update");
      shiftSusulan = tujuan?.closedAt != null;
      if (shiftSusulan) {
        /*
         * Penandanya ditulis DI DALAM transaksi penjualan, jadi ia ikut batal
         * bila penjualannya batal. Ditulis di pemanggil — SEBELUM penjualannya
         * ada — ia bertahan walau `createSale` melempar, dan shift berbunyi
         * "ada transaksi susulan" tanpa satu pun transaksi susulan.
         */
        await tx
          .update(shifts)
          .set({ adaTransaksiSusulan: true })
          // `companyId` diulang walau baris ini BARU SAJA dibaca terkurung satu
          // pernyataan di atas: gerbang `kueri-terkurung-tenant` membaca tiap
          // situs di lingkupnya sendiri, dan pengurungan yang hanya bisa
          // dibaca dari kalimat tetangganya adalah pengurungan yang hilang
          // begitu tetangganya dipindah.
          .where(and(eq(shifts.id, shiftId), eq(shifts.companyId, params.companyId)));
      }
    } else {
      const [terbuka] = await tx
        .select({ id: shifts.id })
        .from(shifts)
        .where(
          and(
            eq(shifts.companyId, params.companyId),
            eq(shifts.branchId, branch.id),
            isNull(shifts.closedAt),
          ),
        )
        .for("share");
      if (!terbuka && params.wajibShiftTerbuka) {
        throw new PenjualanGagal(409, "Kasir belum dibuka — buka kasir dulu sebelum bertransaksi", "kasir_belum_dibuka");
      }
      shiftId = terbuka?.id ?? null;
    }

    // Meja terpilih menentukan mode transaksi: meja "takeaway" (Ruang Tunggu)
    // → seluruh pesanan bawa pulang; meja biasa → dine-in (tiap item masih bisa
    // di-override jadi bawa pulang). mejaLabel disnapshot agar struk/riwayat tetap
    // benar meski meja kelak diganti nama/dihapus.
    let isDineIn = params.isDineIn;
    let mejaId: string | null = null;
    let mejaLabel: string | null = null;
    if (params.mejaId) {
      const [m] = await tx
        .select()
        .from(meja)
        .where(
          and(
            eq(meja.id, params.mejaId),
            eq(meja.companyId, params.companyId),
            eq(meja.branchId, branch.id),
          ),
        );
      if (!m) throw new HTTPException(404, { message: "Meja tidak ditemukan" });
      mejaId = m.id;
      mejaLabel = m.nama;
      isDineIn = m.tipe === "dine_in";
    }

    const katalog = await loadKatalog(tx, params.companyId);
    const menuById = new Map(katalog.rows.map((r) => [r.id, r]));

    // HARGA TERKUNCI OPEN BILL: pembeli ditagih harga saat memesan, bukan harga
    // menu hari pembayaran. Baris bill dimuat di sini (dalam transaksi yang
    // sama) dan divalidasi milik bill, perusahaan, dan cabang yang benar —
    // tanpa itu kasir bisa menunjuk baris bill mana pun untuk menekan harga.
    const hargaBill = new Map<string, number>();
    /** nomor antrean take away bill yang dibayar — diwarisi transaksinya */
    let antreanBill: number | null = null;
    /** snapshot add-on baris bill — ikut terkunci bersama harganya */
    const addonBill = new Map<string, AddonSnapBaris[]>();
    /**
     * Status pengerjaan & penanda penyajian DIWARISI dari baris open bill,
     * PER BARIS. Dapur mungkin sudah menyelesaikan sebagian pesanan ini sebelum
     * pelanggan membayar; tanpa pewarisan, pembayaran memunculkannya lagi
     * sebagai pekerjaan yang belum tersentuh — dan yang paling merugikan,
     * pekerjaan yang SUDAH selesai ikut kembali ke antrean.
     */
    const warisBill = new Map<
      string,
      {
        pesananStatus: "dikerjakan" | "selesai" | "batal";
        pesananStatusAt: Date | null;
        pesananStatusOleh: string | null;
        pesananMasukAt: Date;
        sajianTakeaway: boolean;
      }
    >();
    /**
     * Porsi yang TIDAK mewarisinya (indeks `items` → porsi): lebihnya dari
     * baris yang sudah ditutup dapur selagi bill-nya terbuka di layar kasir.
     * Harganya tetap yang terkunci, sebab itu yang terbaca di layar itu. Tapi
     * dulu ia ikut tercatat selesai: tamunya ditagih, dapurnya tak pernah tahu
     * (UAT 2026-12-24, lanjutan temuan 6).
     */
    let porsiBaru = new Map<number, number>();
    /** Yang ditagih. Porsi yang dipisah dapur dikenali di blok bill di bawah. */
    let items = params.items;
    let kanal = params.kanal ?? "toko";
    let komisiBill: number | undefined;
    let versi = await bacaAturan(tx, params.companyId, params.waktu);
    // Kasir offline menagih sesuai versi yang tersimpan di perangkat. Verifikasi asal versi di server.
    if (params.transaksiSusulan && params.versiAturan == null) versi = {versi:null, aturan:ATURAN_AWAL};
    if (params.transaksiSusulan && params.versiAturan && versi.versi !== params.versiAturan) {
      const [lama] = await tx.select().from(aturanKasir).where(and(eq(aturanKasir.id,params.versiAturan),
        eq(aturanKasir.companyId,params.companyId)));
      // Versi yang lahir SESUDAH waktu nota mustahil dibawa perangkat — kecuali
      // jam perangkatnya tertinggal. Kasir HP baru mengoreksi jamnya bila
      // selisihnya ≥ 30 detik (header `Date` cuma sedetik presisinya), jadi
      // nota offline yang dibuat sesaat setelah owner menyimpan aturan bisa
      // bercap beberapa detik SEBELUM versinya. Toleransinya sama dengan
      // toleransi jam perangkat di pintu `/sync` (`SKEW_MENIT`); di luar itu
      // tetap ditolak.
      if (!lama || (params.waktu && lama.waktu.getTime() > params.waktu.getTime() + SKEW_MENIT * 60_000)) {
        throw new HTTPException(409,{message:"Versi aturan transaksi tidak sah"});
      }
      versi = {versi:lama.id, aturan:lama.aturan};
    }
    const aturan = aturanUntukCabang(versi.aturan, branch.id);
    if (params.openBillId) {
      const [bill] = await tx
        .select({
          id: openBills.id, kanal: openBills.kanal, komisi: openBills.komisiPersen,
          branchId: openBills.branchId,
          closedAt: openBills.closedAt,
          saleId: openBills.saleId,
          pernahJadiPenjualan: openBills.pernahJadiPenjualan,
          nomorAntrean: openBills.nomorAntrean,
          mejaId: openBills.mejaId,
          customerNama: openBills.customerNama,
          customerWa: openBills.customerWa,
          catatan: openBills.catatan,
        })
        .from(openBills)
        .where(
          and(
            eq(openBills.id, params.openBillId),
            eq(openBills.companyId, params.companyId),
            eq(openBills.branchId, branch.id),
          ),
        )
        /*
         * `FOR UPDATE` — alasannya sama persis dengan refund sajian, dan tanpa
         * ini penjaga `closedAt` di bawah cuma menangkap kasus BERURUTAN.
         *
         * Dua kasir menekan "bayar" pada bill yang sama di saat yang sama akan
         * sama-sama membaca `closed_at` masih kosong (READ COMMITTED tak
         * memperlihatkan tulisan yang belum di-commit), sama-sama lolos
         * penjaganya, dan sama-sama MENERBITKAN PENJUALAN. Yang kedua lalu
         * gagal mengunci bill-nya — tapi diam-diam, sebab `UPDATE … WHERE
         * closed_at IS NULL` yang tak cocok satu baris pun bukan galat.
         * Hasilnya: satu bill, dua transaksi, tamu tertagih dua kali.
         *
         * Mengunci barisnya membuat yang kedua MENUNGGU, lalu membaca
         * `closed_at` yang sudah terisi dan ditolak 409 dengan sebab yang benar
         * — jalur yang memang sudah disiapkan untuk klien offline.
         *
         * Idempotensi `client_ref` TIDAK menutup ini: dua kasir (atau dua
         * perangkat) mengirim `client_ref` yang berbeda untuk bill yang sama.
         */
        .for("update");
      if (!bill) throw new HTTPException(404, { message: "Open bill tidak ditemukan" });
      if (params.kanal && params.kanal !== bill.kanal) throw new HTTPException(409, {message:"Kanal berbeda dari open bill"});
      kanal = bill.kanal;
      komisiBill = bill.komisi;
      antreanBill = bill.nomorAntrean;
      // Bill yang sudah ditutup tak boleh dibayar lagi — tanpa penjaga ini satu
      // bill bisa jadi dua transaksi bila tombol bayar tertekan dua kali atau
      // antrean offline mengirim ulang.
      //
      // DUA SEBAB, ARTINYA BERLAWANAN, dan klien offline WAJIB bisa
      // membedakannya: `saleId` terisi = bill ini sudah jadi penjualan, jadi
      // kiriman ulangnya kembar dan aman dibuang dari antrean. `saleId` kosong
      // = bill DIBATALKAN tanpa pernah jadi penjualan, jadi membuang
      // perintahnya berarti kehilangan satu transaksi sungguhan.
      if (bill.closedAt) {
        // `pernahJadiPenjualan`, BUKAN `saleId`. Penjualan yang sudah dihapus
        // permanen menihilkan `saleId` (FK `ON DELETE SET NULL`) — dan sejak
        // itu bill yang DIBAYAR terbaca DIBATALKAN. Bedanya bukan kosmetik:
        // menurut catatan di bawah, `bill_dibatalkan` menyuruh klien offline
        // MENAHAN perintahnya, jadi ia menahan perintah yang tak akan pernah
        // berhasil. `saleId` tetap dilihat sebagai jaring pengaman untuk baris
        // lama yang belum sempat terisi ulang migrasi.
        throw bill.pernahJadiPenjualan || bill.saleId
          ? new PenjualanGagal(409, "Open bill ini sudah dibayar", "bill_sudah_dibayar")
          : new PenjualanGagal(409, "Open bill ini sudah dibatalkan", "bill_dibatalkan");
      }
      const barisBill = await tx
        .select({
          id: openBillItems.id,
          dariQr: openBillItems.dariQr,
          menuId: openBillItems.menuId,
          menuNama: openBillItems.menuNama,
          hargaSatuan: openBillItems.hargaSatuan,
          qty: openBillItems.qty,
          catatan: openBillItems.catatan,
          dineInOverride: openBillItems.dineInOverride,
          pesananStatus: openBillItems.pesananStatus,
          pesananStatusAt: openBillItems.pesananStatusAt,
          pesananStatusOleh: openBillItems.pesananStatusOleh,
          pesananMasukAt: openBillItems.pesananMasukAt,
          sajianTakeaway: openBillItems.sajianTakeaway,
          sisaDariId: openBillItems.sisaDariId,
        })
        .from(openBillItems)
        .where(eq(openBillItems.billId, bill.id));
      /*
       * LAYAR YANG TERTINGGAL DITAHAN JUGA DI PINTU BAYAR (UAT 2026-12-24,
       * lanjutan temuan 6).
       *
       * Pembayaran menagih keranjang layar pengirimnya, lalu menutup bill-nya
       * SELURUHNYA. Terukur 26 Des 2026: kasir lain menaikkan satu sajian dari
       * 1 ke 2 dan menyimpannya; layar yang dimuat sebelum itu menaikkannya
       * juga, lalu langsung membayar. Jawabannya 201, struknya 2 porsi, dapurnya
       * memasak 2, padahal yang dipesan 3. Penjaga porsi di bawah tak
       * menangkapnya (yang ditagih tak kurang dari isi bill), penjaga total pun
       * tidak (kedua layar menghitung total yang sama).
       *
       * Sidiknya sama dengan milik `PUT /open-bill/:id`, dan diadili di sini:
       * di bawah kunci bill, sebelum satu baris pun ditulis. Hanya jalur
       * online yang mengirimnya. Transaksi susulan `/sync` sudah terjadi di
       * lapangan, dan menolaknya tak mencegah apa pun.
       */
      if (params.openBillSidik && params.openBillSidik !== sidikBill(bill, barisBill)) {
        throw new PenjualanGagal(
          409,
          "Bill ini baru saja berubah di perangkat lain. Buka ulang bill-nya, lalu bayar lagi.",
          "bill_berubah",
        );
      }
      items = sertakanSisaPorsi(items, barisBill, {
        asal: (it) => it.open_bill_item_id,
        atasNama: (it, id) => ({ ...it, open_bill_item_id: id }),
      });
      const ditagih = new Set(items.map(i => i.open_bill_item_id));
      if (barisBill.some(b => b.dariQr && !dibatalkanDapur(b.pesananStatus) && !ditagih.has(b.id))) {
        throw new HTTPException(409, { message: "Ada pesanan meja yang belum ditagih. Buka ulang bill sebelum membayar." });
      }
      const byId = new Map(barisBill.map((b) => [b.id, b]));
      const snapPerBaris = kelompokkanAddon(
        await muatAddonBill(
          tx,
          params.companyId,
          barisBill.map((b) => b.id),
        ),
        (r) => r.openBillItemId,
      );
      for (const item of items) {
        if (!item.open_bill_item_id) continue;
        const baris = byId.get(item.open_bill_item_id);
        if (!baris || baris.menuId !== item.menu_id) {
          throw new HTTPException(400, {
            message: "Baris open bill tidak cocok dengan menu yang dibayar",
          });
        }
        /*
         * SAJIAN YANG DIBATALKAN DAPUR TIDAK BOLEH DITAGIH.
         *
         * Aturannya sudah ditulis panjang di `open-bill/routes.ts` dan
         * ditegakkan di EMPAT tempat — slip dapur, bon tagihan, keranjang
         * kasir web, keranjang ponsel. Pintu yang benar-benar MENGAMBIL
         * UANGNYA tak pernah memeriksanya.
         *
         * Terukur lewat HTTP sebelum penjaga ini ada, satu bill dua baris
         * yang salah satunya dibatalkan dapur:
         *
         *     bon sesudah pembatalan   Rp1.000
         *     penjualan yang terbit    Rp6.000   (201)
         *     sale_items               "Nasi Putih" Rp5.000 pesanan_status="batal"
         *     stok bahannya            50 → 49
         *
         * Baris yang sekaligus `batal` DAN ditagih, plus stok yang terpotong
         * untuk masakan yang tak pernah dibuat.
         *
         * DITOLAK, bukan dilewatkan diam-diam: kasir bisa terlanjur menerima
         * uang sebesar total lama, dan kembalian yang salah tanpa ada yang
         * tahu adalah bug yang lebih sunyi daripada yang sedang ditutup ini.
         * 409 (bukan 400) karena ini konflik KEADAAN — seseorang membatalkan
         * baris ini saat keranjangnya sudah terbuka — dan karena hanya galat
         * berkode yang membawa `sebab` yang dibaca antrean offline ponsel.
         *
         * BERLAKU JUGA DI `/sync`, dan itu keputusan sadar. Tetangganya —
         * "tolak melebihi stok" — sengaja TIDAK berlaku di sana, dengan alasan
         * yang ditulis di `sync/routes.ts`: menolaknya tak mencegah apa pun,
         * ia hanya menghapus penjualan yang sungguh terjadi. Yang ini berbeda
         * jenisnya. Stok minus adalah PERINGATAN TENTANG MASA DEPAN; baris
         * yang dibatalkan adalah FAKTA TENTANG YANG DISAJIKAN — tamunya tak
         * pernah menerima makanan itu. Memutar ulang tagihannya dari antrean
         * offline tetap salah, dan antreannya menandainya gagal dengan sebab
         * yang bisa dibaca kasir (daftar `_sebabSudahTercatat` di ponsel PUTIH,
         * jadi sebab baru otomatis terlihat, bukan diam-diam dibuang).
         */
        if (dibatalkanDapur(baris.pesananStatus)) {
          throw new PenjualanGagal(
            409,
            `"${baris.menuNama}" sudah dibatalkan dapur — muat ulang keranjang sebelum menagih`,
            "baris_dibatalkan",
          );
        }
        hargaBill.set(item.open_bill_item_id, baris.hargaSatuan);
        const snap = (snapPerBaris.get(baris.id) ?? []).map(snapDariBaris);
        // Add-on baris bill terkunci seperti harganya: kiriman yang berbeda
        // berarti keranjang kasir tak sama dengan yang dimasak dapur.
        pastikanAddonSama(baris.menuNama, snap, item.addons);
        addonBill.set(item.open_bill_item_id, snap);
        warisBill.set(item.open_bill_item_id, {
          pesananStatus: baris.pesananStatus,
          pesananStatusAt: baris.pesananStatusAt,
          pesananStatusOleh: baris.pesananStatusOleh,
          // Jam dapur ikut pindah. Tanpa ini `defaultNow()` menyetelnya ke
          // detik PEMBAYARAN, jadi baris yang sudah dimasak sejak sejam lalu
          // tercatat selesai sebelum ia masuk — durasinya negatif.
          pesananMasukAt: baris.pesananMasukAt,
          sajianTakeaway: baris.sajianTakeaway,
        });
      }
      porsiBaru = porsiPesananBaru(
        barisBill.map((b) => ({ id: b.id, qty: Number(b.qty), status: b.pesananStatus })),
        items.flatMap((i, kunci) =>
          i.open_bill_item_id ? [{ kunci, asal: i.open_bill_item_id, qty: i.qty }] : [],
        ),
      );
      /*
       * SEMUA PORSI BILL DITAGIH (keputusan pemilik 2026-12-12).
       *
       * Bill ditutup SELURUHNYA sesudah bayar, tapi yang ditagih hanya baris
       * yang dikirim kasir, dengan qty kiriman kasir. Tiga porsi yang sudah
       * dimasak bisa ditagih satu — tanpa PIN, tanpa catatan pembatalan, dan
       * stok bahan dua porsi lainnya tak pernah terpotong. Porsi yang memang
       * tak jadi dibeli dikurangi lewat bill dulu (PUT dengan alasan + PIN).
       *
       * Dihitung PER MENU, bukan per baris: klien lama (dan antrean offline
       * yang sudah tersimpan) membayar bill tanpa `open_bill_item_id` — baris
       * itu tetap terhitung asal menunya sama. Menagih LEBIH dari bill tetap
       * boleh (pesanan tambahan di kasir).
       */
      const porsiBill = new Map<string, { nama: string; qty: number }>();
      for (const b of barisBill) {
        if (dibatalkanDapur(b.pesananStatus)) continue;
        const x = porsiBill.get(b.menuId) ?? { nama: b.menuNama, qty: 0 };
        x.qty += Number(b.qty);
        porsiBill.set(b.menuId, x);
      }
      const porsiDitagih = new Map<string, number>();
      for (const i of items) {
        porsiDitagih.set(i.menu_id, (porsiDitagih.get(i.menu_id) ?? 0) + i.qty);
      }
      for (const [menuId, x] of porsiBill) {
        if ((porsiDitagih.get(menuId) ?? 0) < x.qty - 1e-9) {
          throw new PenjualanGagal(
            409,
            `"${x.nama}" di bill ${x.qty} porsi — tagih semua porsi, atau kurangi porsinya di bill dulu (alasan + PIN)`,
            "porsi_bill_tak_cocok",
          );
        }
      }
    } else if (items.some((i) => i.open_bill_item_id)) {
      throw new HTTPException(400, {
        message: "open_bill_item_id butuh open_bill_id transaksi",
      });
    }

    let subtotal = 0;
    let totalHpp = 0;
    const itemRows: Omit<typeof saleItems.$inferInsert, "saleId">[] = [];
    /** snapshot add-on per baris — indeksnya sejajar `itemRows` */
    const addonRows: AddonSnapBaris[][] = [];
    const konsumsi = new Map<string, number>(); // ingredientId -> qty

    const barisNota = items.flatMap((item, i) => {
      const waris = item.open_bill_item_id ? warisBill.get(item.open_bill_item_id) : undefined;
      const baru = porsiBaru.get(i);
      if (baru === undefined) return [{ item, waris }];
      const lama = item.qty - baru;
      return [
        ...(lama > 1e-9 ? [{ item: { ...item, qty: lama }, waris }] : []),
        { item: { ...item, qty: baru }, waris: undefined },
      ];
    });
    for (const { item, waris } of barisNota) {
      const menu = menuById.get(item.menu_id);
      if (!menu || !menu.isActive) {
        throw new HTTPException(400, { message: `Menu tidak ditemukan/nonaktif: ${item.menu_id}` });
      }
      // Pembatasan lokasi (mode Pro): menu yang dibatasi hanya boleh terjual
      // di cabang whitelist-nya — titik penegakan utama.
      if (!tampilDiCabang(katalog, menu.id, branch.id)) {
        throw new HTTPException(400, {
          message: `Menu "${menu.nama}" tidak tersedia di cabang ini`,
        });
      }
      if (item.qty <= 0) {
        throw new HTTPException(400, { message: `Qty tidak valid untuk ${menu.nama}` });
      }
      // FAKTA PEMBUKUAN: di mana pesanan ini dimakan. Menentukan pemisahan
      // omzet dine-in/bawa-pulang dan label meja pada struk — bukan biaya.
      const dineIn = item.is_dine_in ?? isDineIn;
      /**
       * Penanda penyajian. Aturannya tinggal di `@kakarut/shared` karena papan
       * pesanan menyimpulkan sesuatu DARI aturan ini (lihat
       * `sajianBedaDariNota`) — dua salinan yang berbeda melahirkan tuduhan
       * palsu di layar.
       */
      const sajianTakeaway = penandaSajian({
        warisTakeaway: waris?.sajianTakeaway,
        dineIn,
      });
      /**
       * BASIS BIAYA = penyajiannya, bukan pembukuannya.
       *
       * Kemasan take away benar-benar keluar dari rak begitu sebuah porsi
       * dibawa pulang — walau transaksinya dibukukan di meja dine-in karena
       * pembeli baru berubah pikiran setelah pesan. Sebelumnya biaya diambil
       * dari `dineIn`, sehingga penanda dapur "jadikan TA" sampai ke layar
       * tapi tidak pernah sampai ke HPP maupun ke `sale_consumptions`: dusnya
       * terpakai, laba-rugi tak tahu, stok kemasan tak berkurang.
       *
       * Hari ini nilainya identik dengan `dineIn` di jalur biasa (penanda
       * lahir dari `!dineIn`); ia baru berbeda tepat pada kasus "diubah
       * menjadi TA" — dan di situlah perbedaannya memang diinginkan.
       */
      const dasarDineIn = !sajianTakeaway;
      /*
       * ADD-ON: baris bill memakai snapshot bill (harganya sudah termasuk di
       * harga terkunci); baris langsung memakai konfigurasi hari ini. Jalur
       * susulan (offline) LENIEN — add-on yang sejak itu dinonaktifkan tak
       * boleh menghapus penjualan yang sudah terjadi.
       */
      const addons = item.open_bill_item_id
        ? addonBill.get(item.open_bill_item_id) ?? []
        : pastikanAddon(katalog, menu, item.addons, { lenien: params.transaksiSusulan === true });
      // HPP tetap dihitung SAAT INI — biaya bahan memang biaya saat disajikan;
      // yang dikunci open bill hanyalah harga jual yang disepakati pembeli.
      const hppSatuan = hppBaris(menu, katalog, dasarDineIn, addons);
      // Harga add-on DILEBUR ke harga satuan: refund, omzet, bon, dan struk
      // semuanya menghitung `harga_satuan × qty`.
      const hargaSatuan = item.open_bill_item_id
        ? hargaBill.get(item.open_bill_item_id) ?? menu.hargaJual
        : keSkalaKolom(hargaKanal(aturan, kanal, menu.id, menu.hargaJual) + hargaAddon(addons), SKALA_UANG_KOLOM);
      pastikanMuat(hargaSatuan, BATAS_HARGA, `Harga satuan "${menu.nama}"`);
      const lineTotal = keSkalaKolom(hargaSatuan * item.qty, SKALA_UANG_KOLOM);
      // Harga dan qty masing-masing SAH — `menus.harga_jual` sampai
      // 9.999.999.999 dan `sale_items.qty` sampai 99.999.999 — tapi hasil
      // kalinya sampai 1e18 sementara kolomnya `numeric(14,2)` (1e12).
      // Tanpa penjaga di sini, Postgres yang menolaknya, dan kasir menerima
      // 500 tanpa tahu baris mana yang salah.
      pastikanMuat(lineTotal, BATAS_UANG, `Total baris "${menu.nama}"`);
      // `hpp_satuan` punya kolomnya SENDIRI dan disimpan per baris. Pada qty
      // pecahan (0,5 porsi) jumlahnya bisa muat sementara satuannya tidak.
      pastikanMuat(hppSatuan, BATAS_HPP, `HPP satuan "${menu.nama}"`);

      /*
       * DIKEMBALIKAN KE SKALA KOLOM DI TIAP LANGKAH.
       *
       * `sales.subtotal`/`total` `numeric(14,2)` dan `sales.total_hpp`
       * `numeric(16,4)`: Postgres MEMBULATKAN saat menulis, JS tidak. Selama
       * angka JS-nya cuma disimpan, keduanya tak pernah bertengkar — balasan
       * rute pun dibaca ulang lewat `.returning()`. Yang bertengkar: angka JS
       * yang dipakai MENGADILI sesuatu sebelum ditulis.
       *
       * Terukur lewat HTTP (2026-08-25, menu Rp 0,01 × qty 0,4):
       *
       *   nota yang tersimpan & dibalas rute → subtotal 0, total 0
       *   bayar tunai Rp 0                   → 400 "Uang diterima kurang dari
       *                                        total belanja"
       *
       * Gerbangnya mengadili `total = 0.004` — angka yang tak pernah bisa
       * dilihat siapa pun, sebab yang tercetak dan tersimpan Rp 0,00. Kelas
       * yang sama dengan "stok yang PERSIS cukup ditolak", di jalur uang.
       */
      subtotal = keSkalaKolom(subtotal + lineTotal, SKALA_UANG_KOLOM);
      totalHpp = keSkalaKolom(totalHpp + hppSatuan * item.qty, SKALA_HPP_KOLOM);
      itemRows.push({
        menuId: menu.id,
        menuNama: menu.nama,
        hargaSatuan,
        hppSatuan,
        qty: item.qty,
        isDineIn: dineIn,
        catatan: item.catatan?.trim() || null,
        lineTotal,
        // Pekerjaan dapur pindah utuh dari baris bill ke baris penjualan —
        // termasuk siapa & kapan menandainya, supaya riwayatnya tidak putus
        // di titik pembayaran.
        pesananStatus: waris?.pesananStatus ?? "dikerjakan",
        pesananStatusAt: waris?.pesananStatusAt ?? null,
        pesananStatusOleh: waris?.pesananStatusOleh ?? null,
        // Jam masuk dapur ikut pindah. Penjualan langsung (tanpa bill) memulai
        // jamnya sekarang — itulah detik pesanannya benar-benar masuk.
        pesananMasukAt: waris?.pesananMasukAt ?? new Date(),
        sajianTakeaway,
      });
      addonRows.push(addons);

      // Aturan "resep → bahan yang dipotong" hidup di SATU tempat, dipakai
      // bersama gerbang kecukupan stok di Open Bill — supaya yang memeriksa
      // dan yang mencatat tak pernah berbeda pendapat.
      tambahKebutuhanBaris(konsumsi, katalog, menu, item.qty, dasarDineIn, addons);
    }

    /*
     * …dan yang menumpuk LINTAS BARIS. Tiap baris bisa muat di kolomnya dan
     * jumlahnya tetap tidak: tiga baris @ Rp 999.999.990.000 terukur 500
     * sebelum penjaga ini ada. `total_hpp` punya kolomnya sendiri
     * (`numeric(16,4)`), dan konsumsi bahan punya kolomnya sendiri lagi
     * (`numeric(16,6)`) — resep × qty bisa melewatinya walau keduanya sah.
     */
    pastikanMuat(subtotal, BATAS_UANG, "Subtotal");
    pastikanMuat(totalHpp, BATAS_HPP, "Total HPP");
    if (konsumsi.size > 0) {
      const namaBahan = new Map<string, string>();
      for (const komponen of katalog.komponenByMenu.values()) {
        for (const k of komponen) namaBahan.set(k.ingredient_id, k.nama);
      }
      for (const [id, b] of katalog.bahanAddon) if (!namaBahan.has(id)) namaBahan.set(id, b.nama);
      for (const [ingredientId, qty] of konsumsi) {
        pastikanMuat(qty, BATAS_QTY_STOK, `Pemakaian bahan "${namaBahan.get(ingredientId) ?? ingredientId}"`);
      }
    }

    /**
     * GERBANG "TOLAK PESANAN MELEBIHI STOK" (setelan perusahaan, bawaan MATI).
     *
     * Diperiksa di sini karena `konsumsi` baru lengkap sesudah seluruh baris
     * diuraikan jadi bahan — termasuk aturan dine-in (kemasan tak terpakai,
     * complement setengah) dan komponen menu dasar paket. Memeriksa "sisa
     * porsi menu" di layar tak setara: dua menu berbeda bisa memperebutkan
     * bahan yang sama dalam satu struk, dan hanya jumlah inilah yang tahu.
     *
     * DUA jalur sengaja DILEWATI, dan keduanya karena alasan yang sama —
     * pesanannya sudah terjadi, jadi menolaknya tak mencegah apa pun:
     *
     *   · `openBillId` — bill yang sedang DIBAYAR. Barangnya dipesan (dan
     *     dimasak) saat bill dibuat; gerbangnya berlaku di sana. Menolak di
     *     kasir berarti tamu yang sudah makan tak bisa membayar.
     *   · `transaksiSusulan` — sinkron offline. Menolaknya menghapus
     *     penjualan sungguhan dari pembukuan (lihat catatan di parameternya).
     *
     * Saldo dibaca dengan `tx`, bukan `db`: keputusan ini menentukan sebuah
     * penulisan, dan saldo dari luar transaksi adalah saldo dunia lain.
     */
    if (
      gerbangBerlaku({
        blokirJualMinus: company.blokirJualMinus,
        openBillId: params.openBillId,
        transaksiSusulan: params.transaksiSusulan,
      })
    ) {
      // Bahan yang sudah dipesan open bill berjalan tak boleh terjual ke
      // pesanan lain (permintaan pemilik 2026-11-08). Gerbang ini memang tak
      // berlaku saat membayar bill, jadi tak ada bill yang perlu dikecualikan.
      const cadangan = await cadanganOpenBill(tx, params.companyId, params.branchId, katalog);
      const kurang = await bahanKurang(tx, params.companyId, params.branchId, konsumsi, cadangan);
      if (kurang.length > 0) {
        // Ditulis untuk KASIR yang sedang berdiri di depan tamu: sebut
        // bahannya, sisanya, dan berapa yang kurang — bukan "stok tidak
        // cukup" yang tak bisa ditindaklanjuti siapa pun.
        //
        // Kalimatnya dirakit `pesanStokKurang`, bukan di sini: sejak
        // 2026-09-06 `POST /penjualan/cek-stok` memulangkan kalimat yang SAMA
        // sebelum Bayar ditekan, dan ramalan yang berbeda kata dari vonisnya
        // adalah ramalan yang tak bisa dipercaya kasir.
        throw new HTTPException(400, { message: pesanStokKurang(kurang) });
      }
    }

    // Pecahan mata uang perusahaan: 0 untuk rupiah (rumus lama, tak berubah),
    // 2 untuk riyal. Semua pembulatan uang di bawah memakainya.
    const pecahan = profilNegara(company.negara).pecahan;
    // Diskon per transaksi: clamp agar diskon ∈ [0, subtotal] (total tak pernah negatif).
    // PB1 dihitung atas nilai net (subtotal − diskon).
    let diskon = 0;
    let diskonPersen: number | null = null;
    const nilai = params.diskonNilai ?? 0;
    if (params.diskonTipe === "persen" && nilai > 0) {
      const pct = Math.min(100, Math.max(0, nilai));
      diskon = batasDiskonRupiah(subtotal, pct, pecahan);
      diskonPersen = pct;
    } else if (params.diskonTipe === "nominal" && nilai > 0) {
      diskon = Math.min(subtotal, Math.max(0, bulatUang(nilai, pecahan)));
    }
    const potonganManual = diskon;
    const persenManual = diskonPersen;
    const member = await upsertCustomer(tx, params.companyId, params.customerNama, params.customerWa);
    const poin = params.tukarPoin ?? 0;
    const voucher = params.voucher?.trim() ?? "";
    if (params.transaksiSusulan && (poin > 0 || voucher)) {
      throw new HTTPException(409,{message:"Penukaran poin dan voucher memerlukan koneksi"});
    }
    const subtotalNet = keSkalaKolom(subtotal - diskon, SKALA_UANG_KOLOM);
    let pb1Amount = company.pb1Enabled ? hitungPb1(subtotalNet, company.pb1Rate, pecahan) : 0;
    let total = keSkalaKolom(subtotalNet + pb1Amount, SKALA_UANG_KOLOM);
    let pos: PosNota | null = null;
    let jatahUltah: { memberId: string; tahun: number } | null = null;
    if (kanal !== "toko" || aturan.service_persen || aturan.promo.some(p => p.aktif) ||
        (member && aturan.rupiah_per_poin) || poin || voucher) {
      /*
       * PROMO BERSASARAN MEMBER (level, ulang tahun) butuh status member yang
       * hanya server tahu saat ini — sama seperti voucher dan poin, ia tak
       * berlaku untuk nota susulan offline. HP menolak menyimpan offline nota
       * yang memakainya, jadi kedua sisi menghitung tanpa status itu.
       */
      const status = member && !params.transaksiSusulan && aturan.promo.some(p => p.aktif && promoUntukMember(p))
        ? await statusMemberDariId(tx, params.companyId, member.id, aturan.level_member ?? [], company.timezone, params.waktu)
        : null;
      const hasil = hitungAturanKasir({aturan, kanal, items: itemRows.map(it=>({
        menu:it.menuId, harga:it.hargaSatuan, qty:it.qty, dineIn:it.isDineIn ?? isDineIn})),
        branch:branch.id, jam:waktuDi(company.timezone, params.waktu), tanggal:tanggalDi(company.timezone, params.waktu), voucher, diskonManual:diskon,
        poin, pb1Persen:company.pb1Enabled ? company.pb1Rate : 0, member:!!member, pecahan,
        level:status?.level?.id ?? null, ulangTahun:status?.ulangTahun ?? false});
      if (hasil.promo?.ulang_tahun && member && status) jatahUltah = {memberId: member.id, tahun: status.tahun};
      if (poin > 0 && (!member || !aturan.nilai_poin || poin * aturan.nilai_poin > hasil.tebus ||
          poin > await saldoPoin(tx,params.companyId,member.id))) {
        throw new HTTPException(409,{message:"Poin melebihi saldo atau nilai belanja"});
      }
      if (voucher && !aturan.promo.some(p => p.aktif && p.jenis==="voucher" && p.kode.toUpperCase()===voucher.toUpperCase())) {
        throw new HTTPException(400,{message:"Voucher tidak dikenali"});
      }
      if (hasil.promo?.jenis === "voucher") {
        const promo = hasil.promo;
        const pakai = await tx.insert(pemakaianVoucher).values({companyId:params.companyId,promoId:promo.id,jumlah:1})
          .onConflictDoUpdate({target:[pemakaianVoucher.companyId,pemakaianVoucher.promoId],
            set:{jumlah:sql`${pemakaianVoucher.jumlah} + 1`},setWhere:sql`${pemakaianVoucher.jumlah} < ${promo.kuota}`})
          .returning({jumlah:pemakaianVoucher.jumlah});
        if (!pakai.length) throw new HTTPException(409,{message:"Kuota voucher sudah habis"});
      }
      const komisi = komisiBill ?? hasil.tarifKomisi;
      pos = {kanal, versi:versi.versi, komisi_persen:komisi, dasar_komisi:hasil.dasar, dasar_service:hasil.dasarService,
        komisi:bulatUang(hasil.dasar * komisi / 100, pecahan), service_persen:aturan.service_persen,
        service_kena_pb1:aturan.service_kena_pb1, service:hasil.service, promo_id:hasil.promo?.id ?? null,
        promo_nama:hasil.promo?.nama ?? null, tebus:hasil.tebus, promo:hasil.promoNominal, poin_diperoleh:hasil.diperoleh,
        poin_ditukar:poin, rupiah_per_poin:aturan.rupiah_per_poin, nilai_poin:aturan.nilai_poin};
      hasil.baris.forEach((b,i)=>{itemRows[i].pos=b;});
      if (hasil.promo || poin) diskonPersen = null;
      diskon = hasil.diskon; pb1Amount = hasil.pb1; total = hasil.total;
    }
    const manualTerpakai = potonganManual > 0 && !pos?.promo_id;
    let diskonDisetujuiOleh: string | null = null;
    if (manualTerpakai) {
      if (diskonPerluPin(potonganManual, subtotal, company.diskonMaksPersen, persenManual, pecahan)) {
        if (!params.diskonPinOwner) {
          throw new DiskonButuhIzin(`Diskon di atas ${company.diskonMaksPersen}% butuh PIN owner/admin`, "diskon_butuh_pin");
        }
        diskonDisetujuiOleh = await izinRefundKasir(params.companyId, params.diskonPinOwner, params.cashierUserId, "Diskon", tx);
      }
      if (!params.diskonKategori && params.transaksiSusulan !== true) {
        throw new DiskonButuhIzin("Pilih alasan diskon", "alasan_diskon_wajib");
      }
      if (params.diskonKategori === "lainnya" && !params.diskonCatatan?.trim()) {
        throw new DiskonButuhIzin('Tulis catatan untuk alasan diskon "Lainnya"', "alasan_diskon_wajib");
      }
    }
    if (params.totalDilihat != null && Math.round(params.totalDilihat*100) !== Math.round(total*100)) {
      throw new HTTPException(409,{message:"Tagihan berubah. Periksa kembali harga dan aturan sebelum membayar."});
    }
    if (!untukQris && pos && params.totalDilihat == null && (pos.service || pos.promo || kanal !== "toko" || poin)) {
      throw new HTTPException(409,{message:"Perbarui aplikasi kasir untuk mengonfirmasi total dengan aturan penjualan."});
    }
    // PB1 ditambahkan DI ATAS subtotal yang sudah lolos batasnya, jadi total
    // bisa melewatinya justru karena pajaknya.
    pastikanMuat(total, BATAS_UANG, "Total");
    // Tanggal bisnis dihitung dari waktu kejadian (offline) bila diberikan.
    const saleDate = tanggalDi(company.timezone, params.waktu);

    // Pembayaran: metode + uang tunai diterima. Untuk tunai, uang (bila diisi)
    // wajib ≥ total; non-tunai → tanpa uang diterima (kembalian 0).
    const metodeBayar = params.metodeBayar ?? "tunai";
    const bagian = params.pembayaran ?? [];
    if (metodeBayar === "campuran") {
      if (bagian.length < 2 || new Set(bagian.map(b => b.metode)).size !== bagian.length ||
          bagian.reduce((s,b) => s + Math.round(b.nominal * 100), 0) !== Math.round(total * 100)) {
        throw new HTTPException(400, {message: "Rincian pembayaran harus memakai metode berbeda dan tepat sebesar total tagihan"});
      }
    } else if (bagian.length) throw new HTTPException(400, {message: "Pilih metode campuran untuk memakai rincian pembayaran"});
    // PIUTANG: hanya member, dalam batasnya, dan hanya saat online.
    await pastikanPiutangBoleh(tx, {
      companyId: params.companyId,
      member,
      piutang: bagianPiutang(metodeBayar, total, bagian),
      transaksiSusulan: params.transaksiSusulan,
    });
    // DP RESERVASI: saldo diperiksa di bawah kunci baris reservasinya.
    const dp = bagianDp(metodeBayar, total, bagian);
    await pastikanDpBoleh(tx, {
      companyId: params.companyId,
      branchId: branch.id,
      reservasiId: params.reservasiId,
      dp,
      transaksiSusulan: params.transaksiSusulan,
    });
    let reservasiId: string | null = null;
    if (params.reservasiId && !params.transaksiSusulan) {
      const r = await kunciReservasi(tx, params.companyId, params.reservasiId);
      if (r.branchId !== branch.id) throw new HTTPException(409, { message: "Reservasi ini untuk cabang lain" });
      if (!RESERVASI_AKTIF.includes(r.status)) {
        throw new HTTPException(409, { message: `Reservasi ${r.nomor} sudah selesai atau dibatalkan` });
      }
      reservasiId = r.id;
    }
    const tunai = metodeBayar === "tunai" ? total : bagian.find(b => b.metode === "tunai")?.nominal;
    let uangDiterima: number | null = null;
    if (tunai != null && params.uangDiterima != null) {
      uangDiterima = Math.round(params.uangDiterima);
      if (uangDiterima < tunai) {
        throw new HTTPException(400, { message: "Uang diterima kurang dari total belanja" });
      }
    }

    // Antrean take away: bill yang dibayar membawa nomornya sendiri (yang
    // sudah tercetak di slip dapur); penjualan langsung di meja take away
    // mengambil nomor baru. Dine-in tak bernomor.
    const nomorAntrean =
      mejaId && !isDineIn ? (antreanBill ?? (await ambilNomorAntrean(tx, branch.id, saleDate))) : null;

    // Member/pelanggan: bila WA diisi → cari-atau-buat member (dedup per WA) &
    // link ke sale. Nama disnapshot (juga saat tanpa WA) agar riwayat tetap benar.

    const customerNama = member?.nama ?? params.customerNama?.trim() ?? null;

    const nota = {
        companyId: params.companyId,
        branchId: branch.id,
        cashierUserId: params.cashierUserId,
        isDineIn,
        mejaId,
        mejaLabel,
        subtotal,
        diskon,
        diskonPersen,
        pos,
        diskonKategori: manualTerpakai
          ? (params.diskonKategori ?? null)
          : diskon > 0
            ? !pos?.promo_id && pos?.tebus
              ? "poin"
              : "promo"
            : null,
        diskonCatatan: [
          manualTerpakai ? params.diskonCatatan?.trim() : pos?.promo_nama,
          pos?.tebus ? `Penukaran ${pos.poin_ditukar} poin` : null,
        ].filter(Boolean).join(" · ") || null,
        diskonDisetujuiOleh,
        pb1Amount,
        total,
        totalHpp,
        catatan: params.catatan ?? null,
        customerId: member?.id ?? null,
        customerNama: customerNama || null,
        customerWa: member?.wa ?? null,
        metodeBayar,
        uangDiterima,
        refBayar: metodeBayar === "tunai" ? null : params.refBayar?.trim() || null,
        saleDate,
        shiftId,
        asalOpenBillId: params.openBillId ?? null,
        nomorAntrean,
        ...(params.waktu ? { waktu: params.waktu } : {}),
    } satisfies Omit<typeof sales.$inferInsert, "nomor">;
    return {
      nota, itemRows, addonRows, konsumsi: [...konsumsi], branch: { id: branch.id, nama: branch.nama }, shiftSusulan, reservasiId, jatahUltah,
      // Dibawa ke `simpanPenjualan` supaya perusahaan Indonesia tak membayar
      // satu bacaan pun untuk faktur ZATCA yang bukan urusannya.
      negara: company.negara,
    };
}

export type PersiapanNota = Awaited<ReturnType<typeof siapkanPenjualan>>;

export async function simpanPenjualan(
  tx: Tx,
  params: Pick<CreateSaleParams, "companyId" | "openBillId" | "pembayaran">,
  siap: PersiapanNota,
) {
    const { nota, itemRows, addonRows, konsumsi, branch, shiftSusulan, jatahUltah } = siap;
    const { saleDate, pos } = nota;
    const bagian = params.pembayaran ?? [];
    /*
     * Urutan diambil dari SEQ terbesar hari itu (bukan count, supaya void di
     * tengah hari tidak memakai ulang nomor bekas) — dan maksimumnya dihitung
     * NUMERIK atas 4 digit terakhir, BUKAN teks atas nomor utuh.
     *
     * Versi teks (`ORDER BY nomor DESC` lalu `slice(-4)`) mengandaikan prefiks
     * cabang tak pernah berubah. Ganti nama cabang mematahkannya, terukur
     * (2026-08-24): cabang "Pusat" (101 nota `PUSAT-…-0106`) berganti nama →
     * satu nota `CABANGG248-…-0107` lahir → max TEKSTUAL memilih `PUSAT-…`
     * ('P' > 'C'), seq berikutnya dihitung 0106+1 = 0107 → 23505 → 500 — dan
     * karena bacaannya deterministik, SETIAP penjualan berikutnya di cabang
     * itu 500 sampai ganti tanggal bisnis. Max numerik lintas prefiks memberi
     * seq yang lebih besar dari semua baris hari itu, prefiks apa pun.
     */
    // Semua pemanggil memegang kunci cabang yang sama. Validasi snapshot dan kunci pada titik terbit nomor juga.
    const [terkunci] = await tx.select({ id: branches.id }).from(branches)
      .where(and(eq(branches.companyId,params.companyId), eq(branches.id,branch.id))).for("update");
    if (!terkunci || nota.companyId !== params.companyId) throw new HTTPException(409,{message:"Cabang nota tidak cocok."});
    const [last] = await tx
      .select({ seq: sql<number>`COALESCE(MAX(RIGHT(${sales.nomor}, 4)::int), 0)::int` })
      .from(sales)
      // `company_id` ikut supaya indeks (company, branch, sale_date) terpakai —
      // tanpanya Postgres menelusuri SELURUH riwayat nota cabang tiap transaksi.
      .where(and(eq(sales.companyId, params.companyId), eq(sales.branchId, branch.id), eq(sales.saleDate, saleDate)))
      .limit(1);
    const seq = (last?.seq ?? 0) + 1;
    const nomor = `${kodeCabang(branch.nama)}-${saleDate.replaceAll("-", "")}-${String(seq).padStart(4, "0")}`;
    const [sale] = await tx.insert(sales).values({ ...nota, companyId: params.companyId, nomor }).returning();

    // Jatah promo ulang tahun: kunci primer (usaha, member, tahun) yang
    // memutuskan bila dua kasir memakainya serempak — yang kalah ditolak utuh.
    if (jatahUltah) {
      const [pakai] = await tx.insert(pemakaianPromoUltah)
        .values({ companyId: params.companyId, ...jatahUltah, saleId: sale.id })
        .onConflictDoNothing()
        .returning({ saleId: pemakaianPromoUltah.saleId });
      if (!pakai) throw new HTTPException(409, { message: "Promo ulang tahun member ini sudah dipakai tahun ini" });
    }
    if (nota.customerId && pos && (pos.poin_diperoleh || pos.poin_ditukar)) {
      const mutasi = rincianMutasiPoin("penjualan", pos.poin_diperoleh, pos.poin_ditukar);
      await tx.insert(mutasiPoin).values(mutasi.map(m => ({
        companyId: params.companyId, memberId: nota.customerId!, saleId: sale.id, nomor: sale.nomor, ...m,
      })));
    }
    if (bagian.length) await tx.insert(salePayments).values(bagian.map(b => ({ saleId: sale.id, ...b })));
    if (siap.reservasiId) {
      const dpNota = bagianDp(nota.metodeBayar, nota.total, bagian);
      const [r] = await tx.select({ nomor: reservasi.nomor, status: reservasi.status }).from(reservasi)
        .where(and(eq(reservasi.id, siap.reservasiId), eq(reservasi.companyId, params.companyId))).for("update");
      if (dpNota > 0) {
        await tx.insert(mutasiDpReservasi).values({
          companyId: params.companyId, reservasiId: siap.reservasiId, branchId: branch.id, saleId: sale.id,
          nomor: sale.nomor, perubahan: -dpNota, jenis: "pakai", waktu: sale.waktu,
        });
      }
      if (r && (r.status === "menunggu" || r.status === "dikonfirmasi")) {
        await tx.update(reservasi).set({ status: "datang", diubahPada: new Date() })
          .where(and(eq(reservasi.id, siap.reservasiId), eq(reservasi.companyId, params.companyId)));
      }
    }
    const piutang = bagianPiutang(nota.metodeBayar, nota.total, bagian);
    if (piutang > 0 && nota.customerId) {
      await tx.insert(mutasiPiutang).values({
        companyId: params.companyId, memberId: nota.customerId, branchId: branch.id, saleId: sale.id,
        nomor: sale.nomor, perubahan: piutang, jenis: "penjualan",
        waktu: sale.waktu,
      });
    }

    /**
     * TUTUP open bill di sini — di dalam transaksi yang sama dengan
     * pembuatan transaksinya.
     *
     * Dulu penutupan dikirim browser sebagai DELETE fire-and-forget setelah
     * bayar, dan jalur sinkron offline tak pernah mengirimnya sama sekali.
     * Akibatnya bill hantu menumpuk: pesanan yang sudah dibayar tetap
     * nongkrong di daftar bill selamanya. Begitu papan pesanan menayangkan
     * bill ke seluruh cabang, hantu itu jadi kartu ganda yang tak bisa
     * dihilangkan siapa pun.
     *
     * Barisnya tidak dihapus, hanya ditutup — jejak asal pesanan (termasuk
     * riwayat status sebelum dibayar) tetap bisa ditelusuri.
     */
    if (params.openBillId) {
      const kunci = await tx
        .update(openBills)
        .set({
          closedAt: new Date(),
          saleId: sale.id,
          // FAKTA, bukan penunjuk. `saleId` ber-`ON DELETE SET NULL`, jadi ia
          // hilang begitu penjualannya dihapus permanen — dan bersamanya arti
          // bill ini berubah dari "dibayar" jadi "dibatalkan".
          pernahJadiPenjualan: true,
        })
        .where(and(eq(openBills.id, params.openBillId), isNull(openBills.closedAt)))
        .returning({ id: openBills.id });
      /*
       * Kunci baris di atas sudah membuat keadaan ini mustahil. Diperiksa juga
       * di sini supaya kalau kuncinya suatu saat hilang, gagalnya BERSUARA —
       * bukan menerbitkan penjualan kedua tanpa jejak seperti sebelumnya.
       */
      if (kunci.length === 0) {
        throw new PenjualanGagal(409, "Open bill ini sudah dibayar", "bill_sudah_dibayar");
      }
    }

    const insertedItems = await tx
      .insert(saleItems)
      .values(itemRows.map((r, urutan) => ({ ...r, saleId: sale.id, urutan })))
      .returning();

    // `.returning()` memulangkan baris dalam urutan VALUES — sejajar itemRows.
    const addonPerItem = insertedItems.flatMap((it, i) => addonRows[i].map((a) => ({ saleItemId: it.id, a })));
    const addonTersimpan =
      addonPerItem.length === 0
        ? []
        : await tx
            .insert(saleItemAddons)
            .values(
              addonPerItem.map(({ saleItemId, a }) => ({
                saleItemId,
                companyId: params.companyId,
                addonId: a.addonId,
                grupNama: a.grupNama,
                nama: a.nama,
                harga: a.harga,
                jumlah: a.jumlah,
                ingredientId: a.ingredientId,
                qtyBahan: a.qtyBahan,
                sortOrder: a.sortOrder,
              })),
            )
            .returning();

    if (konsumsi.length > 0) {
      await tx.insert(saleConsumptions).values(
        [...konsumsi].map(([ingredientId, qty]) => ({
          saleId: sale.id,
          companyId: params.companyId,
          branchId: branch.id,
          ingredientId,
          qty,
          waktu: sale.waktu,
        })),
      );
    }

    // Antrean keluar ke TeraKuntansi — di transaksi yang sama dengan notanya.
    await catatKejadianTera(tx, {
      jenis: "jual",
      nota: sale,
      cabangNama: branch.nama,
      terjadi: sale.waktu,
      tanggalBisnis: sale.saleDate,
      sebelum: null,
      sesudah: keadaan(sale),
      pembayaran: bagian.length
        ? bagian
        : sale.metodeBayar === "campuran" ? [] : [{ metode: sale.metodeBayar, nominal: sale.total }],
      baris: insertedItems.map((it) => ({
        id: it.id,
        menu_id: it.menuId,
        nama: it.menuNama,
        qty: it.qty,
        harga_satuan: it.hargaSatuan,
        total: it.lineTotal,
      })),
    });

    // Faktur ZATCA (Arab Saudi, cabang berunit aktif) — di transaksi yang
    // sama: penjualan dan faktur bertandanya lahir bersama atau tidak sama sekali.
    // `siap` yang disimpan sebelum medan `negara` ada (nota QRIS yang menunggu
    // dibayar) tak membawanya — maka yang dilewati hanya yang TEGAS Indonesia.
    const fiskal = siap.negara === "ID" ? null : await terbitkanFaktur(tx, {
      companyId: params.companyId,
      nota: sale,
      baris: insertedItems.map((it) => ({ nama: it.menuNama, qty: it.qty, hargaSatuan: it.hargaSatuan, lineTotal: it.lineTotal })),
    });

    return {
      sale,
      pembayaran: bagian,
      items: insertedItems,
      addons: addonTersimpan,
      branch_nama: branch.nama,
      shift_susulan: shiftSusulan,
      fiskal,
    };
}
