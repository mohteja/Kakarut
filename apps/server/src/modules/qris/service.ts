import { kedaluwarsakanStatis } from "../qris-statis/berakhir";
import { and, asc, eq, inArray, lte, sql, isNotNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { ItemPesanMeja } from "@kakarut/shared";
import { db, type Db, type Tx } from "../../db/client";
import {
  akunQris,
  cabangQris,
  companies,
  pembayaranMeja,
  pesananMejaQr,
  shifts,
} from "../../db/schema";
import { qrAktif } from "../qris-statis/pengaturan";
import { tanggalDi } from "../../lib/time";
import { kunciCabangBill } from "../open-bill/routes";
import {
  siapkanPenjualan,
  simpanPenjualan,
  type PersiapanNota,
} from "../penjualan/service";
import {
  bukaSegel,
  buatTagihan,
  cocok,
  DURASI_QR,
  gambarQr,
  statusGateway,
  tandaSah,
  type BalasanMidtrans,
  type notifikasiBody,
} from "./midtrans";
import type { z } from "zod";

export function setelanCabang(
  exec: Tx | Db,
  companyId: string,
  branchId: string,
) {
  return exec
    .select({ akunId: cabangQris.akunId, aktif: cabangQris.aktif })
    .from(cabangQris)
    .where(
      and(
        eq(cabangQris.companyId, companyId),
        eq(cabangQris.branchId, branchId),
      ),
    );
}

export async function siapkanQris(
  tx: Tx,
  m: { companyId: string; branch: string; id: string },
  shift: { id: string; openedBy: string },
  order: { id: string; items: ItemPesanMeja[] },
  statis = false,
) {
  const versi = statis ? await qrAktif(tx, m.companyId, m.branch) : null;
  const [cfg] = statis ? [] : await setelanCabang(tx, m.companyId, m.branch);
  if (statis ? !versi : !cfg?.aktif)
    throw new HTTPException(409, {
      message: "QRIS pilihan belum aktif untuk cabang ini.",
    });
  const snapshot = await siapkanPenjualan(
    tx,
    {
      companyId: m.companyId,
      branchId: m.branch,
      cashierUserId: shift.openedBy,
      isDineIn: true,
      mejaId: m.id,
      shiftId: shift.id,
      metodeBayar: "qris",
      refBayar: order.id,
      items: order.items,
    },
    true,
  );
  if (snapshot.itemRows.some((r, i) => r.hargaSatuan !== order.items[i].harga))
    throw new HTTPException(409, {
      message: "Harga menu berubah. Periksa pesanan kembali.",
    });
  const nominal = snapshot.nota.total;
  if (!Number.isSafeInteger(nominal) || nominal <= 0)
    throw new HTTPException(409, {
      message:
        "Nominal QRIS harus berupa rupiah bulat positif. Pilih bayar di kasir.",
    });
  await tx.insert(pembayaranMeja).values({
    id: order.id,
    companyId: m.companyId,
    branchId: m.branch,
    akunId: cfg?.akunId,
    versiStatisId: versi?.id,
    status: statis ? "pending" : "baru",
    nominal,
    snapshot,
    cadangan: snapshot.konsumsi,
    berakhir: new Date(Date.now() + (statis ? 30 * 60_000 : DURASI_QR)),
  });
}

type Tagihan = typeof pembayaranMeja.$inferSelect;
export function statusPublik(tagihan: Tagihan) {
  return {
    status: tagihan.status,
    ...(tagihan.versiStatisId && { statis: true }),
    nominal: tagihan.nominal,
    berakhir: tagihan.berakhir.toISOString(),
    qr_url: tagihan.status === "pending" ? tagihan.qrUrl : null,
  };
}
async function tagihanDenganAkun(id: string) {
  const [row] = await db
    .select({ t: pembayaranMeja, akun: akunQris })
    .from(pembayaranMeja)
    .innerJoin(
      akunQris,
      and(
        eq(akunQris.id, pembayaranMeja.akunId),
        eq(akunQris.companyId, pembayaranMeja.companyId),
      ),
    )
    .where(eq(pembayaranMeja.id, id));
  return row;
}

export async function bukukanQris(
  tx: Tx,
  companyId: string,
  lama: Tagihan,
  referensi: string,
  waktu: Date,
  kasir?: string,
) {
  if (lama.companyId !== companyId)
    throw new Error("Perusahaan tagihan berbeda");
  const siap = lama.snapshot as PersiapanNota;
  const [usaha] = await tx
    .select({ tz: companies.timezone })
    .from(companies)
    .where(eq(companies.id, lama.companyId));
  if (!Number.isFinite(waktu.getTime()))
    throw new Error("Waktu settlement Midtrans tidak sah");
  if (kasir) siap.nota.cashierUserId = kasir;
  siap.nota.waktu = waktu;
  siap.nota.refBayar = referensi;
  siap.nota.saleDate = tanggalDi(usaha.tz, waktu);
  siap.itemRows = siap.itemRows.map((it) => ({
    ...it,
    pesananMasukAt: waktu,
  }));
  const [shift] = await tx
    .select({
      id: shifts.id,
      closedAt: shifts.closedAt,
      hitunganDikunciAt: shifts.hitunganDikunciAt,
    })
    .from(shifts)
    .where(
      and(
        eq(shifts.companyId, lama.companyId),
        eq(shifts.id, siap.nota.shiftId!),
      ),
    )
    .for("update");
  if (!shift) throw new Error("Shift tagihan tidak ditemukan");
  if (shift.closedAt || shift.hitunganDikunciAt) {
    const [ditandai] = await tx
      .update(shifts)
      .set({ adaTransaksiSusulan: true })
      .where(
        and(
          eq(shifts.companyId, lama.companyId),
          eq(shifts.id, siap.nota.shiftId!),
        ),
      )
      .returning({ id: shifts.id });
    if (!ditandai) throw new Error("Shift tagihan tidak ditemukan");
  }
  const hasil = await simpanPenjualan(tx, { companyId }, siap);
  return hasil.sale.id;
}

async function perbarui(
  t: Tagihan,
  status: "lunas" | "pending" | "kedaluwarsa" | "gagal",
  r?: BalasanMidtrans,
) {
  await db.transaction(async (tx) => {
    await kunciCabangBill(tx, t.companyId, t.branchId);
    const [lama] = await tx
      .select()
      .from(pembayaranMeja)
      .where(
        and(
          eq(pembayaranMeja.companyId, t.companyId),
          eq(pembayaranMeja.id, t.id),
        ),
      )
      .for("update");
    if (!lama || lama.status === "lunas") return;
    if (
      lama.status !== "baru" &&
      lama.status !== "pending" &&
      status !== "lunas"
    )
      return;
    if (
      lama.transaksi &&
      r?.transaction_id &&
      lama.transaksi !== r.transaction_id
    )
      throw new Error("Identitas transaksi Midtrans berbeda");
    let saleId = lama.saleId;
    if (status === "lunas") {
      const waktu = r?.settlement_time
        ? new Date(r.settlement_time.replace(" ", "T") + "+07:00")
        : new Date();
      saleId = await bukukanQris(
        tx,
        t.companyId,
        lama,
        r!.transaction_id!,
        waktu,
      );
    }
    await tx
      .update(pembayaranMeja)
      .set({
        status,
        saleId,
        transaksi: r?.transaction_id ?? lama.transaksi,
        qrUrl: status === "pending" && r ? (lama.qrUrl ?? gambarQr(r)) : null,
        cekLagi: new Date(Date.now() + 15_000),
      })
      .where(
        and(
          eq(pembayaranMeja.companyId, t.companyId),
          eq(pembayaranMeja.id, t.id),
        ),
      );
    if (status !== "pending") {
      await tx
        .update(pesananMejaQr)
        .set({ status: status === "lunas" ? "menunggu" : "ditolak" })
        .where(eq(pesananMejaQr.id, t.id));
    }
  });
}

async function selaraskan(
  id: string,
  notifikasi?: z.infer<typeof notifikasiBody>,
) {
  const row = await tagihanDenganAkun(id);
  if (!row) {
    if (notifikasi)
      throw new HTTPException(404, { message: "Tagihan tidak ditemukan." });
    return;
  }
  const t = row.t,
    akun = row.akun;
  const key = bukaSegel(t.companyId, akun.kunci);
  if (notifikasi && !tandaSah(notifikasi, key))
    throw new HTTPException(403, { message: "Notifikasi tidak sah." });
  if (t.status === "lunas") return;
  let r = await statusGateway(key, id);
  if (r.status_code === "404" && t.status === "baru" && !notifikasi) {
    if (Date.now() >= t.berakhir.getTime()) {
      // Beri waktu untuk charge sebelumnya yang responsnya terputus.
      if (Date.now() > t.berakhir.getTime() + 60_000)
        await perbarui(t, "kedaluwarsa");
      return;
    }
    r = await buatTagihan(key, id, t.nominal, t.berakhir);
    if (r.status_code === "406") r = await statusGateway(key, id);
    if (["400", "401", "402", "403"].includes(r.status_code)) {
      await perbarui(t, "gagal");
      return;
    }
  }
  if (!cocok(r, id, akun.merchant, t.nominal)) {
    if (
      t.status === "baru" &&
      !t.qrUrl &&
      r.order_id === id &&
      r.transaction_status === "pending" &&
      r.merchant_id &&
      r.merchant_id !== akun.merchant
    ) {
      // QR tidak pernah ditampilkan; merchant yang dimasukkan owner tidak cocok dengan kunci sandbox.
      await perbarui(t, "gagal");
      return;
    }
    throw new Error(
      "Midtrans belum mengonfirmasi identitas dan nominal tagihan",
    );
  }
  switch (r.transaction_status) {
    case "settlement":
      if (
        r.status_code !== "200" ||
        (r.fraud_status && r.fraud_status !== "accept")
      )
        throw new Error("Settlement Midtrans memerlukan pemeriksaan");
      await perbarui(t, "lunas", r);
      break;
    case "pending":
      await perbarui(t, "pending", r);
      break;
    case "expire":
      await perbarui(t, "kedaluwarsa", r);
      break;
    case "deny":
    case "cancel":
    case "failure":
      await perbarui(t, "gagal", r);
      break;
    default:
      throw new Error("Status QRIS belum final");
  }
}

export async function prosesNotifikasi(n: z.infer<typeof notifikasiBody>) {
  await selaraskan(n.order_id, n);
}

export async function prosesTagihanJatuhTempo() {
  await kedaluwarsakanStatis();
  const ids = await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: pembayaranMeja.id })
      .from(pembayaranMeja)
      .where(
        and(
          isNotNull(pembayaranMeja.akunId),
          inArray(pembayaranMeja.status, ["baru", "pending"]),
          lte(pembayaranMeja.cekLagi, new Date()),
        ),
      )
      .orderBy(asc(pembayaranMeja.cekLagi), asc(pembayaranMeja.id))
      .limit(12)
      .for("update", { skipLocked: true });
    if (!rows.length) return [];
    const diklaim = await tx
      .update(pembayaranMeja)
      .set({ cekLagi: new Date(Date.now() + 30_000) })
      .where(
        and(
          inArray(
            pembayaranMeja.id,
            rows.map((r) => r.id),
          ),
          lte(pembayaranMeja.cekLagi, new Date()),
        ),
      )
      .returning({ id: pembayaranMeja.id });
    if (!diklaim.length) return [];
    return diklaim;
  });
  await Promise.all(
    ids.map(async ({ id }) => {
      try {
        await selaraskan(id);
      } catch {
        console.warn("Rekonsiliasi QRIS sandbox akan diulang", id);
      }
    }),
  );
}
export function jadwalkanQris() {
  let berjalan = false;
  setInterval(async () => {
    if (berjalan) return;
    berjalan = true;
    try {
      await prosesTagihanJatuhTempo();
    } catch {
      console.warn("Antrean QRIS sandbox belum dapat diperiksa");
    } finally {
      berjalan = false;
    }
  }, 3000).unref();
}
