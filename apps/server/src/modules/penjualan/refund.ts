/**
 * REFUND SEBAGIAN PER SAJIAN.
 *
 * Satu kasus nyata: pembeli sudah membayar, lalu ketahuan bahan salah satu
 * sajian habis sehingga sajian itu tak jadi dibuat. Uang untuk sajian itu — dan
 * hanya sajian itu — dikembalikan.
 *
 * Kasir boleh melakukannya sendiri, karena pembelinya sedang berdiri di depan
 * kasir dan memanggil owner berarti menahan antrean. Wewenang itu ditukar
 * dengan JEJAK: tiap refund menyimpan siapa, kapan, berapa, dan alasannya.
 *
 * Yang berubah saat refund:
 *   1. `sale_items.qty_refund` bertambah (KUMULATIF; `qty` tak disentuh —
 *      berapa yang dipesan dan berapa yang dikembalikan adalah dua fakta).
 *   2. `sales.subtotal/diskon/pb1_amount/total` disusutkan proporsional
 *      (`hitungUangSetelahRefund` di `@kakarut/shared`, teruji terpisah).
 *   3. `sales.*_asal` diisi SEKALI sebagai jangkar refund berikutnya.
 *   4. `uang_diterima` ikut turun sebanyak uang yang dikembalikan, supaya
 *      "kembalian" di struk tetap angka yang benar-benar terjadi.
 *   5. `hitungUlangBiayaPenjualan` menyusutkan HPP dan MENGEMBALIKAN STOK
 *      bahan — sajian yang tak dibuat tak memakai bahan.
 *   6. Satu baris `sale_refunds` sebagai riwayat.
 */
import { rincianMutasiPoin } from "../aturan-kasir/poin";
import { sen, sisaPos } from "@kakarut/shared";
import { customers, mutasiDpReservasi, mutasiPiutang, mutasiPoin } from "../../db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { SKALA_QTY_BARIS_KOLOM, toleransiBanding } from "../../lib/batas-angka";
import { bulatUang, hitungUangSetelahRefund, nominalRefund, profilNegara, qtyDitagih } from "@kakarut/shared";
import type { Tx } from "../../db/client";
import type { BagianBayar, MetodeBayar } from "@kakarut/shared";
import { companies, refundPayments, saleItems, saleRefunds, sales, shifts } from "../../db/schema";
import { hitungUlangBiayaPenjualan, TANPA_UBAH_BASIS } from "./rekalkulasi";
import { catatKejadianTera, keadaan } from "../tera/antrean";
import { terbitkanNotaKredit } from "../zatca/terbit";

export interface PermintaanRefund {
  saleItemId: string;
  qty: number;
}

export interface HasilRefund {
  nominal: number;
  /** lewat apa uangnya dikembalikan (bawaan: metode bayar penjualannya) */
  metodeKembali: MetodeBayar;
  totalLama: number;
  totalBaru: number;
}

export async function refundSajian(
  tx: Tx,
  params: {
    saleId: string;
    companyId: string;
    userId: string;
    /** owner/admin yang PIN-nya mengizinkan refund kasir; null = tak perlu */
    disetujuiOleh?: string | null;
    alasan?: string | null;
    /** lewat apa uang dikembalikan; null = sama dengan metode bayar penjualan */
    alokasiKembali?: BagianBayar[];
    metodeKembali?: "tunai" | "qris" | "transfer" | null;
    /** `void` = bagian dari pembatalan transaksi (2026-12-03) */
    jenis?: "refund" | "void";
    items: PermintaanRefund[];
  },
): Promise<HasilRefund> {
  /**
   * `FOR UPDATE` sama alasannya dengan hitung-ulang penyajian: dua orang
   * merefund dua sajian berbeda pada satu transaksi di saat yang sama akan
   * sama-sama menghitung dari snapshot masing-masing, dan yang belakangan
   * menimpa hasil yang pertama — uang yang dikembalikan jadi salah.
   */
  const [sale] = await tx
    .select({
      id: sales.id, nomor: sales.nomor, pos: sales.pos, memberId: sales.customerId,
      branchId: sales.branchId,
      subtotal: sales.subtotal,
      diskon: sales.diskon,
      pb1Amount: sales.pb1Amount,
      total: sales.total,
      subtotalAsal: sales.subtotalAsal,
      diskonAsal: sales.diskonAsal,
      pb1Asal: sales.pb1Asal,
      refundTotal: sales.refundTotal,
      uangDiterima: sales.uangDiterima,
      metodeBayar: sales.metodeBayar,
    })
    .from(sales)
    .where(and(eq(sales.id, params.saleId), eq(sales.companyId, params.companyId), isNull(sales.deletedAt)))
    .for("update");
  // Penjualan di Tempat Sampah sudah diabaikan seluruh laporan; merefundnya
  // tak punya arti dan hanya menghasilkan angka yang tak dibaca siapa pun.
  if (!sale) throw new HTTPException(404, { message: "Transaksi tidak ditemukan" });
  // Pecahan mata uang perusahaan — refund dibulatkan sama dengan penjualannya.
  const [perusahaan] = await tx
    .select({ negara: companies.negara, timezone: companies.timezone })
    .from(companies)
    .where(eq(companies.id, params.companyId));
  const pecahan = profilNegara(perusahaan?.negara).pecahan;

  const baris = await tx
    .select({
      id: saleItems.id, pos: saleItems.pos,
      menuNama: saleItems.menuNama,
      hargaSatuan: saleItems.hargaSatuan,
      qty: saleItems.qty,
      qtyRefund: saleItems.qtyRefund,
    })
    .from(saleItems)
    .where(eq(saleItems.saleId, params.saleId));
  const byId = new Map(baris.map((b) => [b.id, b]));

  // Validasi SELURUH permintaan dulu, baru menulis. Menolak di tengah akan
  // meninggalkan sebagian refund tertulis dengan uang yang tak pernah
  // diserahkan.
  const tambahan = new Map<string, number>();
  for (const it of params.items) {
    const b = byId.get(it.saleItemId);
    if (!b) throw new HTTPException(400, { message: "Sajian tidak ada di transaksi ini" });
    if (!(it.qty > 0)) {
      throw new HTTPException(400, { message: `Jumlah refund ${b.menuNama} harus lebih dari 0` });
    }
    const sudah = tambahan.get(it.saleItemId) ?? 0;
    const sisa = qtyDitagih(b) - sudah;
    /*
     * Toleransinya DITURUNKAN, bukan dirasa. `1e-9` di sini adalah situs
     * terakhir dari kelas yang vena B⁷ bayar: ia LEBIH KECIL daripada derau
     * float itu sendiri begitu besarannya ≥ 10⁷ (ULP 1,86e-9), dan
     * `BATAS_QTY_BARIS` = 99.999.999 menaruh besaran itu di dalam rentang yang
     * skema izinkan — jadi "kembalikan sisa yang PERSIS tersisa" bisa ditolak
     * pada baris berqty besar.
     */
    if (it.qty > sisa + toleransiBanding(sisa, SKALA_QTY_BARIS_KOLOM)) {
      throw new HTTPException(400, {
        message:
          sisa <= 0
            ? `${b.menuNama} sudah dikembalikan seluruhnya`
            : `${b.menuNama} hanya bisa dikembalikan ${sisa} porsi lagi`,
      });
    }
    tambahan.set(it.saleItemId, sudah + it.qty);
  }

  /**
   * JANGKAR. `subtotal_asal` diisi hanya sekali — nilai terkini pada penjualan
   * yang belum pernah direfund MEMANG nilai asalnya. Kalau ikut ditimpa tiap
   * refund, refund kedua akan menghitung diskon dari angka yang sudah
   * menyusut, dan potongannya tergerus dua kali.
   */
  const asal = {
    subtotal: sale.subtotalAsal ?? sale.subtotal,
    diskon: sale.diskonAsal ?? sale.diskon,
    pb1: sale.pb1Asal ?? sale.pb1Amount,
  };

  const barisBaru = baris.map((b) => ({
    pos: b.pos!,
    hargaSatuan: b.hargaSatuan,
    qty: b.qty,
    qtyRefund: b.qtyRefund + (tambahan.get(b.id) ?? 0),
  }));
  const sisa = sale.pos ? sisaPos(barisBaru) : null;
  const sesudah = sisa ?? hitungUangSetelahRefund(barisBaru, asal, pecahan);
  let pos = sale.pos;
  if (pos && sisa) {
    const dasar = sisa.dasar;
    const diperoleh = sale.memberId && pos.rupiah_per_poin ? Math.floor(dasar / pos.rupiah_per_poin) : 0;
    const ditukar = pos.nilai_poin ? Math.min(pos.poin_ditukar, Math.ceil(sisa.tebus / pos.nilai_poin)) : 0;
    const mutasi = rincianMutasiPoin("refund", pos.poin_diperoleh - diperoleh, pos.poin_ditukar - ditukar);
    const memberId = sale.memberId;
    if (memberId && mutasi.length) {
      await tx.select({id: customers.id}).from(customers).where(and(eq(customers.id, memberId),
        eq(customers.companyId, params.companyId))).for("update");
      await tx.insert(mutasiPoin).values(mutasi.map(m => ({
        memberId, companyId: params.companyId, saleId: sale.id, nomor: sale.nomor, ...m,
      })));
    }
    pos = {...pos, poin_diperoleh:diperoleh, poin_ditukar:ditukar, service:sisa.service, promo:sisa.promo, tebus:sisa.tebus,
      dasar_komisi:dasar, dasar_service:sisa.dasarService, komisi:bulatUang(dasar * pos.komisi_persen / 100, pecahan)};
  }
  const nominal = sen(nominalRefund({ ...asal, total: sale.total }, sesudah));

  /**
   * Shift yang MENANGGUNG refund ini — laci tempat uangnya keluar.
   *
   * Tanpa penautan ini, rekap mencocokkan refund ke shift MURNI lewat jendela
   * waktu, dan refund yang dibuat saat tak ada shift terbuka (owner/admin
   * meninjau di luar jam buka — jalur yang memang disengaja) jatuh di luar
   * jendela shift mana pun: uang tunai keluar laci tapi kas harapan tak pernah
   * turun, jadi selisihnya tak pernah terangkat di tutup kasir.
   *
   * NULL di sini berarti tegas "tak ada shift terbuka saat itu", dan rekap
   * menyapunya ke shift BERIKUTNYA yang dibuka di cabang ini.
   */
  const [shiftAktif] = await tx
    .select({ id: shifts.id })
    .from(shifts)
    .where(
      and(
        eq(shifts.companyId, params.companyId),
        eq(shifts.branchId, sale.branchId),
        isNull(shifts.closedAt),
      ),
    )
    .limit(1).for("share");

  const alokasi = params.alokasiKembali ?? [];
  /**
   * PIUTANG DIKURANGI LEBIH DULU. Sajian yang belum dibayar tak dikembalikan
   * sebagai uang: refund atas nota berpiutang memotong utang nota itu dulu,
   * baru sisanya (bila ada) dikembalikan lewat metode yang benar-benar dibayar.
   * Untuk nota campuran, alokasi klien WAJIB menyebut bagian piutang yang
   * persis itu — server tak menebak, supaya layar dan buku sama angkanya.
   */
  const [utangNota] = await tx
    .select({ sisa: sql<number>`coalesce(sum(${mutasiPiutang.perubahan}), 0)::float8` })
    .from(mutasiPiutang)
    .where(and(eq(mutasiPiutang.saleId, sale.id), eq(mutasiPiutang.companyId, params.companyId),
      sql`${mutasiPiutang.jenis} <> 'pelunasan'`));
  const potongPiutang = sen(Math.min(nominal, Math.max(0, utangNota?.sisa ?? 0)));
  if (sale.metodeBayar === "piutang") {
    if (params.metodeKembali || alokasi.length) {
      throw new HTTPException(400, { message: "Nota piutang dikembalikan dengan mengurangi piutangnya, bukan uang" });
    }
  } else if (sale.metodeBayar === "campuran") {
    const diAlokasi = alokasi.find((b) => b.metode === "piutang")?.nominal ?? 0;
    if (Math.round(diAlokasi * 100) !== Math.round(potongPiutang * 100)) {
      throw new HTTPException(400, {
        message: potongPiutang > 0
          ? `Bagian piutang refund harus Rp${Math.round(potongPiutang).toLocaleString("id-ID")} — utang nota ini dikurangi lebih dulu`
          : "Nota ini tak punya sisa piutang untuk dikurangi",
      });
    }
  }
  if (sale.metodeBayar === "campuran") {
    if (params.metodeKembali || new Set(alokasi.map(b => b.metode)).size !== alokasi.length ||
        alokasi.reduce((sum,b) => sum + Math.round(b.nominal * 100), 0) !== Math.round(nominal * 100)) {
      throw new HTTPException(400, {message: "Isi alokasi per metode sesuai total refund"});
    }
  } else if (alokasi.length) throw new HTTPException(400, {message: "Alokasi hanya untuk nota campuran"});
  let refundId: string | undefined;
  const metodeKembali = params.metodeKembali ?? sale.metodeBayar;
  /**
   * DP RESERVASI KEMBALI KE SALDONYA. Bagian nota yang dibayar DP bukan uang
   * baru di laci, jadi refund-nya tak keluar dari laci: ia kembali ke saldo DP
   * reservasinya, lalu owner/admin memutuskan dikembalikan atau hangus.
   * Batasnya DP yang benar-benar dipakai nota ini dikurangi yang sudah kembali.
   */
  const dpKembali = metodeKembali === "dp"
    ? nominal
    : sale.metodeBayar === "campuran" ? (alokasi.find((b) => b.metode === "dp")?.nominal ?? 0) : 0;
  let reservasiDp: string | null = null;
  if (dpKembali > 0) {
    const [pakai] = await tx
      .select({
        reservasiId: sql<string | null>`max(${mutasiDpReservasi.reservasiId}::text)`,
        terpakai: sql<number>`coalesce(-sum(${mutasiDpReservasi.perubahan}), 0)::float8`,
      })
      .from(mutasiDpReservasi)
      .where(and(eq(mutasiDpReservasi.saleId, sale.id), eq(mutasiDpReservasi.companyId, params.companyId),
        sql`${mutasiDpReservasi.jenis} in ('pakai','refund')`));
    if (!pakai?.reservasiId || Math.round(dpKembali * 100) > Math.round((pakai.terpakai ?? 0) * 100)) {
      throw new HTTPException(400, { message: "Bagian DP refund melebihi DP yang dipakai nota ini" });
    }
    reservasiDp = pakai.reservasiId;
  }
  for (const [saleItemId, qty] of tambahan) {
    await tx
      .update(saleItems)
      .set({ qtyRefund: sql`${saleItems.qtyRefund} + ${qty}` })
      .where(eq(saleItems.id, saleItemId));
    const [audit] = await tx.insert(saleRefunds).values({
      companyId: params.companyId,
      branchId: sale.branchId,
      saleId: params.saleId,
      saleItemId,
      qty,
      // Nominal per baris dibiarkan proporsional terhadap kontribusinya pada
      // total refund kejadian ini — jumlah seluruh barisnya = `nominal`.
      nominal: bagianNominal(nominal, tambahan, byId, saleItemId),
      alasan: params.alasan?.trim() || null,
      metodeKembali,
      userId: params.userId,
      shiftId: shiftAktif?.id ?? null,
      disetujuiOleh: params.disetujuiOleh ?? null,
      jenis: params.jenis ?? "refund",
    }).returning({id: saleRefunds.id});
    refundId ??= audit.id;
  }

  if (refundId && alokasi.length) {
    const id = refundId;
    await tx.insert(refundPayments).values(alokasi.map(b => ({ refundId: id, ...b })));
  }
  if (reservasiDp && dpKembali > 0) {
    await tx.insert(mutasiDpReservasi).values({
      companyId: params.companyId, reservasiId: reservasiDp, branchId: sale.branchId, saleId: sale.id,
      nomor: sale.nomor, perubahan: dpKembali, jenis: "refund", userId: params.userId,
    });
  }
  if (potongPiutang > 0 && sale.memberId) {
    await tx.insert(mutasiPiutang).values({
      companyId: params.companyId, memberId: sale.memberId, branchId: sale.branchId, saleId: sale.id,
      nomor: sale.nomor, perubahan: -potongPiutang, jenis: "refund", userId: params.userId,
    });
  }
  await tx
    .update(sales)
    .set({
      pos,
      subtotal: sesudah.subtotal,
      diskon: sesudah.diskon,
      pb1Amount: sesudah.pb1,
      total: sesudah.total,
      subtotalAsal: asal.subtotal,
      diskonAsal: asal.diskon,
      pb1Asal: asal.pb1,
      refundTotal: sale.refundTotal + nominal,
      // Uang tunai yang benar-benar tinggal di laci = yang diterima dikurangi
      // yang dikembalikan. Tanpa ini, "kembalian" di struk (uang_diterima −
      // total) membengkak sebesar refund — angka yang tak pernah diserahkan.
      ...(sale.metodeBayar === "tunai" && sale.uangDiterima != null
        ? { uangDiterima: Math.max(sesudah.total, sale.uangDiterima - nominal) }
        : {}),
    })
    .where(eq(sales.id, params.saleId));

  // HPP & stok menyusul kenyataan: sajian yang tak dibuat tak memakai bahan.
  // `TANPA_UBAH_BASIS`: refund tidak mengubah cara penyajian satu baris pun,
  // jadi harga pokok per porsi harus tetap angka historisnya — yang menyusut
  // cuma jumlah porsi yang ditagih. Tanpa ini, merefund satu porsi menulis
  // ulang HPP seluruh transaksi dengan harga bahan hari ini dan menggeser
  // laba-rugi periode yang sudah lewat.
  const biaya = await hitungUlangBiayaPenjualan(tx, params.saleId, params.companyId, TANPA_UBAH_BASIS);

  // Antrean keluar ke TeraKuntansi: selisih uang kejadian INI, bukan total nota.
  await catatKejadianTera(tx, {
    jenis: params.jenis === "void" ? "batal" : "refund",
    nota: { id: sale.id, companyId: params.companyId, branchId: sale.branchId, nomor: sale.nomor },
    terjadi: new Date(),
    sebelum: keadaan({ ...sale, totalHpp: biaya.hppLama }),
    sesudah: {
      subtotal: sesudah.subtotal,
      diskon: sesudah.diskon,
      service: pos?.service ?? 0,
      pajak: sesudah.pb1,
      total: sesudah.total,
      hpp: biaya.hppBaru,
    },
    pembayaran: alokasi.length
      ? alokasi.map((b) => ({ metode: b.metode, nominal: -b.nominal }))
      : metodeKembali === "campuran" || nominal === 0 ? [] : [{ metode: metodeKembali, nominal: -nominal }],
  });

  // Nota kredit ZATCA untuk kejadian INI (hanya bila notanya dulu difakturkan).
  if (perusahaan?.negara === "SA") {
    await terbitkanNotaKredit(tx, {
      companyId: params.companyId,
      branchId: sale.branchId,
      saleId: sale.id,
      zona: perusahaan.timezone,
      baris: [...tambahan].map(([id, qty]) => ({ nama: byId.get(id)!.menuNama, qty, hargaSatuan: byId.get(id)!.hargaSatuan })),
      selisih: {
        diskon: bulatUang(sale.diskon - sesudah.diskon, pecahan),
        service: bulatUang((sale.pos?.service ?? 0) - (pos?.service ?? 0), pecahan),
        pajak: bulatUang(sale.pb1Amount - sesudah.pb1, pecahan),
        total: nominal,
      },
      alasan: params.alasan ?? (params.jenis === "void" ? "Transaction cancelled" : "Refund"),
      metode: metodeKembali,
    });
  }

  return { nominal, metodeKembali, totalLama: sale.total, totalBaru: sesudah.total };
}

/**
 * Membagi nominal refund kejadian ini ke tiap baris, sebanding nilai kotornya.
 *
 * Dipakai HANYA untuk riwayat `sale_refunds` — angka penjualan yang sah tetap
 * datang dari `hitungUangSetelahRefund`. Baris terakhir menyerap sisa
 * pembulatan supaya jumlah seluruh barisnya persis sama dengan yang diserahkan
 * ke pembeli; kalau tidak, laporan refund akan meleset beberapa rupiah dari kas.
 */
function bagianNominal(
  nominal: number,
  tambahan: Map<string, number>,
  byId: Map<string, { hargaSatuan: number }>,
  saleItemId: string,
): number {
  const entri = [...tambahan];
  const kotor = (id: string, qty: number) => (byId.get(id)?.hargaSatuan ?? 0) * qty;
  const totalKotor = entri.reduce((a, [id, qty]) => a + kotor(id, qty), 0);
  if (totalKotor <= 0) return 0;
  const terakhir = entri[entri.length - 1][0];
  if (saleItemId !== terakhir) {
    return Math.round((nominal * kotor(saleItemId, tambahan.get(saleItemId)!)) / totalKotor);
  }
  const lain = entri
    .slice(0, -1)
    .reduce((a, [id, qty]) => a + Math.round((nominal * kotor(id, qty)) / totalKotor), 0);
  return nominal - lain;
}
