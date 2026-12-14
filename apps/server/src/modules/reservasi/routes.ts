/**
 * Reservasi meja — staf (owner/admin/kasir) dan pelanggan lewat tautan publik.
 * Aturan bisnis di kepala tabel `reservasi` (schema.ts) & `service.ts`.
 *
 * Gerbang peran:
 *   · baca, buat, ubah, konfirmasi, terima DP, tandai datang, batalkan
 *     (tanpa sisa DP): owner, admin, kasir;
 *   · memutuskan sisa DP (kembalikan / hangus): owner & admin saja;
 *   · tautan reservasi online cabang: owner & admin.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type {
  StatusReservasi,
  DaftarReservasiDto,
  HasilDpReservasi,
  ReservasiDetail,
  ReservasiRow,
  TautanReservasiCabang,
} from "@kakarut/shared";
import { db, type Tx } from "../../db/client";
import { branches, companies, kasShift, meja, mutasiDpReservasi, reservasi, shifts, users } from "../../db/schema";
import { BATAS_UANG } from "../../lib/batas-angka";
import { zValidator } from "../../lib/validator";
import { zStempelRencana } from "../../lib/waktu-kejadian";
import { tanggalDi } from "../../lib/time";
import { tanggalQuery } from "../../lib/tanggal-query";
import {
  branchUntukTulis,
  cabangTerikat,
  requireRole,
  resolveBranchId,
  syaratCabang,
  type AppEnv,
} from "../../middleware/auth";
import { normalizeWa } from "../customer/service";
import { kunciReservasi, nomorReservasi, saldoDp } from "./service";

const BATAS_DAFTAR = 300;
const BATAS_RIWAYAT = 100;
/** Reservasi staf paling jauh 180 hari ke depan (online: lihat publik.ts). */
const HARI_DEPAN_STAF = 180;
/** Reservasi yang sudah berakhir — sisa DP-nya menunggu keputusan owner/admin. */
const SELESAI: StatusReservasi[] = ["batal", "tidak_datang", "datang"];
const JAM_MS = 3_600_000;

const saldo = sql<number>`coalesce((select sum(${mutasiDpReservasi.perubahan}) from ${mutasiDpReservasi}
  where ${mutasiDpReservasi.reservasiId} = ${reservasi.id}), 0)::float8`;

/**
 * Reservasi yang masih punya sisa DP — dihitung dari buku DP (kecil: hanya
 * reservasi ber-DP), bukan subkueri saldo per baris atas SELURUH riwayat
 * reservasi cabang di tiap permintaan daftar.
 */
const punyaSisaDp = (companyId: string) => sql`${reservasi.id} in (
  select ${mutasiDpReservasi.reservasiId} from ${mutasiDpReservasi}
  where ${mutasiDpReservasi.companyId} = ${companyId}
  group by ${mutasiDpReservasi.reservasiId} having sum(${mutasiDpReservasi.perubahan}) > 0)`;

const kolomBaris = {
  id: reservasi.id,
  nomor: reservasi.nomor,
  branch_id: reservasi.branchId,
  meja_id: reservasi.mejaId,
  meja_nama: meja.nama,
  nama: reservasi.nama,
  wa: reservasi.wa,
  jumlah_orang: reservasi.jumlahOrang,
  waktu: reservasi.waktu,
  catatan: reservasi.catatan,
  status: reservasi.status,
  sumber: reservasi.sumber,
  saldo_dp: saldo,
};
type BarisMentah = { waktu: Date } & Omit<ReservasiRow, "waktu">;
const keBaris = (r: BarisMentah): ReservasiRow => ({ ...r, waktu: r.waktu.toISOString(), saldo_dp: Number(r.saldo_dp) });

const Isian = z
  .object({
    nama: z.string().trim().min(1).max(80),
    wa: z.string().trim().min(1).max(30),
    jumlah_orang: z.number().int().min(1).max(1000),
    waktu: zStempelRencana(HARI_DEPAN_STAF),
    meja_id: z.uuid().nullish(),
    catatan: z.string().trim().max(300).nullish(),
  })
  .strict();

function waSah(wa: string) {
  const n = normalizeWa(wa);
  if (!n) throw new HTTPException(400, { message: "Nomor WhatsApp tidak valid" });
  return n;
}

/** Waktu reservasi tak boleh lebih dari 1 jam yang lalu (salah ketik tanggal). */
function waktuSah(iso: string) {
  const t = new Date(iso);
  if (t.getTime() < Date.now() - JAM_MS) throw new HTTPException(400, { message: "Waktu reservasi sudah lewat" });
  return t;
}

async function mejaSah(tx: Tx | typeof db, companyId: string, branchId: string, mejaId: string | null | undefined) {
  if (!mejaId) return null;
  const [m] = await tx
    .select({ id: meja.id })
    .from(meja)
    .where(and(eq(meja.id, mejaId), eq(meja.companyId, companyId), eq(meja.branchId, branchId), eq(meja.isActive, true)));
  if (!m) throw new HTTPException(400, { message: "Meja tidak ada di cabang ini" });
  return m.id;
}

async function baris(companyId: string, id: string, syarat?: ReturnType<typeof syaratCabang>) {
  const [r] = await db
    .select(kolomBaris)
    .from(reservasi)
    .leftJoin(meja, eq(meja.id, reservasi.mejaId))
    .where(and(eq(reservasi.companyId, companyId), eq(reservasi.id, id), syarat));
  if (!r) throw new HTTPException(404, { message: "Reservasi tidak ditemukan" });
  return keBaris(r);
}

/**
 * Pastikan peran terikat cabang hanya menulis reservasi cabangnya. Lewat
 * `cabangTerikat`: kasir TANPA cabang ditolak (403), tidak jatuh terbuka ke
 * semua cabang.
 */
function pastikanCabangSendiri(c: Context<AppEnv>, branchId: string) {
  const terikat = cabangTerikat(c);
  if (terikat && terikat !== branchId) {
    throw new HTTPException(404, { message: "Reservasi tidak ditemukan" });
  }
}

/**
 * Kunci shift terbuka cabang LEBIH DULU, baru reservasinya — urutan yang
 * sama dengan POST penjualan (shift FOR SHARE → reservasi FOR UPDATE).
 * Urutan terbalik membuat DP diterima bersamaan nota yang memakai DP itu
 * saling menunggu (deadlock → 500). Cabang reservasi dibaca tanpa kunci
 * dulu, lalu dicocokkan lagi sesudah reservasinya terkunci.
 */
async function kunciShiftLaluReservasi(tx: Tx, companyId: string, id: string) {
  const [awal] = await tx
    .select({ branchId: reservasi.branchId })
    .from(reservasi)
    .where(and(eq(reservasi.companyId, companyId), eq(reservasi.id, id)));
  if (!awal) throw new HTTPException(404, { message: "Reservasi tidak ditemukan" });
  const [shift] = await tx
    .select({ id: shifts.id, uangFisik: shifts.uangFisik })
    .from(shifts)
    .where(and(eq(shifts.companyId, companyId), eq(shifts.branchId, awal.branchId), sql`${shifts.closedAt} is null`))
    .for("update");
  const r = await kunciReservasi(tx, companyId, id);
  if (r.branchId !== awal.branchId) throw new HTTPException(409, { message: "Reservasi baru saja berubah — coba lagi" });
  return { r, shift: shift as { id: string; uangFisik: number | null } | undefined };
}

export const reservasiRoutes = new Hono<AppEnv>()
  .get("/", requireRole("owner", "admin", "cashier"), async (c) => {
    const companyId = c.get("auth").company_id!;
    const branchId = await resolveBranchId(c);
    const dpAktif = c.req.query("dp_aktif") === "1";
    const status = c.req.query("status");
    const [company] = await db.select({ tz: companies.timezone }).from(companies).where(eq(companies.id, companyId));
    const tz = company?.tz ?? "Asia/Jakarta";
    const tanggal = tanggalQuery(c, "tanggal") ?? tanggalDi(tz);
    // Rentang stempel, bukan `(waktu at time zone tz)::date = …`: bentuk
    // itu tak bisa memakai indeks (branch_id, waktu) dan memindai seluruh
    // riwayat cabang.
    const filter = dpAktif
      ? and(inArray(reservasi.status, ["dikonfirmasi", "datang"]), punyaSisaDp(companyId))
      : status === "menunggu"
        ? eq(reservasi.status, "menunggu")
        : status === "perlu_keputusan"
          ? and(inArray(reservasi.status, SELESAI), punyaSisaDp(companyId))
          : sql`${reservasi.waktu} >= (${tanggal}::date::timestamp at time zone ${tz})
              and ${reservasi.waktu} < ((${tanggal}::date + 1)::timestamp at time zone ${tz})`;
    const rows = await db
      .select(kolomBaris)
      .from(reservasi)
      .leftJoin(meja, eq(meja.id, reservasi.mejaId))
      .where(and(eq(reservasi.companyId, companyId), eq(reservasi.branchId, branchId), filter))
      .orderBy(asc(reservasi.waktu), asc(reservasi.id))
      .limit(BATAS_DAFTAR + 1);
    // Dua hitungan bersaring, masing-masing memakai indeksnya sendiri —
    // bukan satu count(*) FILTER atas seluruh riwayat cabang.
    const hitungHasil = await db.execute<{ menunggu: number; perlu: number }>(sql`select
      (select count(*)::int from ${reservasi} where ${and(
        eq(reservasi.companyId, companyId),
        eq(reservasi.branchId, branchId),
        eq(reservasi.status, "menunggu"),
      )}) as menunggu,
      (select count(*)::int from ${reservasi} where ${and(
        eq(reservasi.companyId, companyId),
        eq(reservasi.branchId, branchId),
        inArray(reservasi.status, SELESAI),
        punyaSisaDp(companyId),
      )}) as perlu`);
    const hitung = hitungHasil.rows[0];
    return c.json({
      items: rows.slice(0, BATAS_DAFTAR).map(keBaris),
      rows_terpotong: rows.length > BATAS_DAFTAR,
      menunggu: hitung?.menunggu ?? 0,
      perlu_keputusan: hitung?.perlu ?? 0,
    } satisfies DaftarReservasiDto);
  })
  .get("/tautan", requireRole("owner", "admin"), async (c) => {
    const rows = await db
      .select({ branch_id: branches.id, nama: branches.nama, token: branches.reservasiToken })
      .from(branches)
      .where(and(eq(branches.companyId, c.get("auth").company_id!), eq(branches.isActive, true)))
      .orderBy(asc(branches.nama));
    return c.json(rows satisfies TautanReservasiCabang[]);
  })
  .put(
    "/tautan",
    requireRole("owner", "admin"),
    zValidator("json", z.object({ branch_id: z.uuid(), aktif: z.boolean() }).strict()),
    async (c) => {
      const body = c.req.valid("json");
      const [row] = await db
        .update(branches)
        .set({ reservasiToken: body.aktif ? sql`gen_random_uuid()` : null })
        .where(and(eq(branches.id, body.branch_id), eq(branches.companyId, c.get("auth").company_id!)))
        .returning({ branch_id: branches.id, nama: branches.nama, token: branches.reservasiToken });
      if (!row) throw new HTTPException(404, { message: "Cabang tidak ditemukan" });
      return c.json(row satisfies TautanReservasiCabang);
    },
  )
  .get("/:id", requireRole("owner", "admin", "cashier"), async (c) => {
    const companyId = c.get("auth").company_id!;
    const id = c.req.param("id");
    if (!z.uuid().safeParse(id).success) throw new HTTPException(404, { message: "Reservasi tidak ditemukan" });
    const r = await baris(companyId, id, syaratCabang(c, reservasi.branchId));
    const riwayat = await db
      .select({
        jenis: mutasiDpReservasi.jenis,
        nomor: mutasiDpReservasi.nomor,
        perubahan: mutasiDpReservasi.perubahan,
        metode: mutasiDpReservasi.metode,
        waktu: mutasiDpReservasi.waktu,
        oleh: users.nama,
      })
      .from(mutasiDpReservasi)
      .leftJoin(users, eq(users.id, mutasiDpReservasi.userId))
      .where(and(eq(mutasiDpReservasi.companyId, companyId), eq(mutasiDpReservasi.reservasiId, id)))
      .orderBy(desc(mutasiDpReservasi.waktu), desc(mutasiDpReservasi.id))
      .limit(BATAS_RIWAYAT);
    return c.json({
      ...r,
      riwayat_dp: riwayat.map((x) => ({
        ...x,
        metode: x.metode === "campuran" ? null : x.metode,
        waktu: x.waktu.toISOString(),
      })),
    } satisfies ReservasiDetail);
  })
  .post(
    "/",
    requireRole("owner", "admin", "cashier"),
    zValidator("json", Isian.extend({ client_ref: z.uuid(), branch_id: z.uuid().optional() }).strict()),
    async (c) => {
      const auth = c.get("auth");
      const companyId = auth.company_id!;
      const body = c.req.valid("json");
      const branchId = await branchUntukTulis(c, body.branch_id, "Kasir hanya boleh mencatat reservasi di cabangnya");
      const wa = waSah(body.wa);
      const waktu = waktuSah(body.waktu);
      const mejaId = await mejaSah(db, companyId, branchId, body.meja_id);
      const [baru] = await db
        .insert(reservasi)
        .values({
          companyId,
          branchId,
          mejaId,
          nomor: nomorReservasi(body.client_ref),
          nama: body.nama,
          wa,
          jumlahOrang: body.jumlah_orang,
          waktu,
          catatan: body.catatan || null,
          status: "dikonfirmasi",
          sumber: "staf",
          clientRef: body.client_ref,
          dibuatOleh: auth.sub,
        })
        .onConflictDoNothing()
        .returning({ id: reservasi.id });
      const id = baru?.id ?? (
        await db.select({ id: reservasi.id }).from(reservasi)
          .where(and(eq(reservasi.companyId, companyId), eq(reservasi.clientRef, body.client_ref)))
      )[0]?.id;
      if (!id) throw new HTTPException(409, { message: "Reservasi gagal disimpan" });
      return c.json(await baris(companyId, id), baru ? 201 : 200);
    },
  )
  .put(
    "/:id",
    requireRole("owner", "admin", "cashier"),
    zValidator("json", Isian.partial()),
    async (c) => {
      const companyId = c.get("auth").company_id!;
      const body = c.req.valid("json");
      const id = c.req.param("id");
      await db.transaction(async (tx) => {
        const r = await kunciReservasi(tx, companyId, id);
        pastikanCabangSendiri(c, r.branchId);
        if (r.status !== "menunggu" && r.status !== "dikonfirmasi") {
          throw new HTTPException(409, { message: "Reservasi yang sudah selesai atau batal tak bisa diubah" });
        }
        await tx
          .update(reservasi)
          .set({
            ...(body.nama !== undefined && { nama: body.nama }),
            ...(body.wa !== undefined && { wa: waSah(body.wa) }),
            ...(body.jumlah_orang !== undefined && { jumlahOrang: body.jumlah_orang }),
            ...(body.waktu !== undefined && { waktu: waktuSah(body.waktu) }),
            ...(body.meja_id !== undefined && { mejaId: await mejaSah(tx, companyId, r.branchId, body.meja_id) }),
            ...(body.catatan !== undefined && { catatan: body.catatan || null }),
            diubahPada: new Date(),
          })
          .where(and(eq(reservasi.id, r.id), eq(reservasi.companyId, r.companyId)));
      });
      return c.json(await baris(companyId, id));
    },
  )
  .post(
    "/:id/konfirmasi",
    requireRole("owner", "admin", "cashier"),
    zValidator("json", z.object({ meja_id: z.uuid().nullish() }).strict()),
    async (c) => {
      const companyId = c.get("auth").company_id!;
      const id = c.req.param("id");
      const body = c.req.valid("json");
      await db.transaction(async (tx) => {
        const r = await kunciReservasi(tx, companyId, id);
        pastikanCabangSendiri(c, r.branchId);
        if (r.status !== "menunggu") throw new HTTPException(409, { message: "Reservasi ini tidak menunggu konfirmasi" });
        await tx
          .update(reservasi)
          .set({
            status: "dikonfirmasi",
            ...(body.meja_id !== undefined && { mejaId: await mejaSah(tx, companyId, r.branchId, body.meja_id) }),
            diubahPada: new Date(),
          })
          .where(and(eq(reservasi.id, r.id), eq(reservasi.companyId, r.companyId)));
      });
      return c.json(await baris(companyId, id));
    },
  )
  .post("/:id/datang", requireRole("owner", "admin", "cashier"), async (c) => {
    const companyId = c.get("auth").company_id!;
    const id = c.req.param("id");
    await db.transaction(async (tx) => {
      const r = await kunciReservasi(tx, companyId, id);
      pastikanCabangSendiri(c, r.branchId);
      if (r.status !== "menunggu" && r.status !== "dikonfirmasi") {
        throw new HTTPException(409, { message: "Reservasi ini tidak bisa ditandai datang" });
      }
      await tx.update(reservasi).set({ status: "datang", diubahPada: new Date() }).where(and(eq(reservasi.id, r.id), eq(reservasi.companyId, r.companyId)));
    });
    return c.json(await baris(companyId, id));
  })
  .post(
    "/:id/batal",
    requireRole("owner", "admin", "cashier"),
    zValidator("json", z.object({ status: z.enum(["batal", "tidak_datang"]) }).strict()),
    async (c) => {
      const companyId = c.get("auth").company_id!;
      const id = c.req.param("id");
      const body = c.req.valid("json");
      await db.transaction(async (tx) => {
        const r = await kunciReservasi(tx, companyId, id);
        pastikanCabangSendiri(c, r.branchId);
        if (r.status !== "menunggu" && r.status !== "dikonfirmasi") {
          throw new HTTPException(409, { message: "Reservasi ini sudah selesai atau dibatalkan" });
        }
        // Sisa DP TIDAK menghalangi pembatalan: tamu yang tak datang tetap
        // harus bisa ditandai. DP-nya tertahan sampai owner/admin memutuskan
        // (dikembalikan / hangus) lewat `tutup-dp` — daftar `perlu_keputusan`.
        await tx.update(reservasi).set({ status: body.status, diubahPada: new Date() }).where(and(eq(reservasi.id, r.id), eq(reservasi.companyId, r.companyId)));
      });
      return c.json(await baris(companyId, id));
    },
  )
  .post(
    "/:id/dp",
    requireRole("owner", "admin", "cashier"),
    zValidator(
      "json",
      z
        .object({
          client_ref: z.uuid(),
          metode: z.enum(["tunai", "qris", "transfer"]),
          nominal: z.number().int().positive().max(BATAS_UANG),
        })
        .strict(),
    ),
    async (c) => {
      const auth = c.get("auth");
      const companyId = auth.company_id!;
      const id = c.req.param("id");
      const body = c.req.valid("json");
      const hasil = await db.transaction(async (tx): Promise<HasilDpReservasi> => {
        const { r, shift } = await kunciShiftLaluReservasi(tx, companyId, id);
        pastikanCabangSendiri(c, r.branchId);
        const [lama] = await tx
          .select()
          .from(mutasiDpReservasi)
          .where(and(eq(mutasiDpReservasi.companyId, companyId), eq(mutasiDpReservasi.clientRef, body.client_ref)));
        if (lama) {
          if (lama.jenis !== "terima" || lama.reservasiId !== r.id || lama.perubahan !== body.nominal || lama.metode !== body.metode) {
            throw new HTTPException(409, { message: "Referensi DP sudah dipakai untuk pencatatan lain" });
          }
          return { id: lama.id, saldo_dp: await saldoDp(tx, companyId, r.id), masuk_kas_shift: lama.kasShiftId != null };
        }
        if (r.status !== "menunggu" && r.status !== "dikonfirmasi" && r.status !== "datang") {
          throw new HTTPException(409, { message: "Reservasi ini sudah selesai atau dibatalkan" });
        }
        if (!shift && auth.role === "cashier") {
          throw new HTTPException(409, { message: "Kasir belum dibuka — buka kasir dulu sebelum menerima DP" });
        }
        // DP tunai WAJIB masuk laci: pengembaliannya kelak keluar dari laci,
        // jadi DP tunai yang tak pernah masuk membuat laci tercatat kurang.
        if (body.metode === "tunai" && !shift) {
          throw new HTTPException(409, {
            message: "DP tunai masuk laci — buka kasir cabangnya dulu, atau catat sebagai QRIS/transfer",
          });
        }
        let kasShiftId: string | null = null;
        if (body.metode === "tunai" && shift) {
          if (shift.uangFisik != null) {
            throw new HTTPException(409, { message: "Hitungan shift sudah dikunci — DP tunai tak bisa masuk kas" });
          }
          const [kas] = await tx
            .insert(kasShift)
            .values({
              shiftId: shift.id,
              clientRef: body.client_ref,
              jenis: "masuk",
              nominal: body.nominal,
              alasan: `DP reservasi ${r.nama} (${r.nomor})`,
              userId: auth.sub,
            })
            .returning({ id: kasShift.id });
          kasShiftId = kas.id;
        }
        const [baru] = await tx
          .insert(mutasiDpReservasi)
          .values({
            companyId,
            reservasiId: r.id,
            branchId: r.branchId,
            nomor: r.nomor,
            perubahan: body.nominal,
            jenis: "terima",
            metode: body.metode,
            kasShiftId,
            userId: auth.sub,
            clientRef: body.client_ref,
          })
          .returning({ id: mutasiDpReservasi.id });
        // DP diterima = staf sudah berhubungan dengan tamu: reservasi online
        // yang masih menunggu otomatis terkonfirmasi.
        if (r.status === "menunggu") {
          await tx.update(reservasi).set({ status: "dikonfirmasi", diubahPada: new Date() }).where(and(eq(reservasi.id, r.id), eq(reservasi.companyId, r.companyId)));
        }
        return { id: baru.id, saldo_dp: await saldoDp(tx, companyId, r.id), masuk_kas_shift: kasShiftId != null };
      });
      return c.json(hasil);
    },
  )
  .post(
    "/:id/tutup-dp",
    requireRole("owner", "admin"),
    zValidator(
      "json",
      z
        .object({
          client_ref: z.uuid(),
          keputusan: z.enum(["kembalikan", "hangus"]),
          metode: z.enum(["tunai", "qris", "transfer"]).optional(),
        })
        .strict(),
    ),
    async (c) => {
      const auth = c.get("auth");
      const companyId = auth.company_id!;
      const id = c.req.param("id");
      const body = c.req.valid("json");
      if (body.keputusan === "kembalikan" && !body.metode) {
        throw new HTTPException(400, { message: "Pilih cara mengembalikan DP" });
      }
      const hasil = await db.transaction(async (tx): Promise<HasilDpReservasi> => {
        const { r, shift } = await kunciShiftLaluReservasi(tx, companyId, id);
        const [lama] = await tx
          .select()
          .from(mutasiDpReservasi)
          .where(and(eq(mutasiDpReservasi.companyId, companyId), eq(mutasiDpReservasi.clientRef, body.client_ref)));
        if (lama) {
          const jenis = body.keputusan === "kembalikan" ? "kembali" : "hangus";
          if (lama.jenis !== jenis || lama.reservasiId !== r.id) {
            throw new HTTPException(409, { message: "Referensi sudah dipakai untuk pencatatan lain" });
          }
          return { id: lama.id, saldo_dp: await saldoDp(tx, companyId, r.id), masuk_kas_shift: lama.kasShiftId != null };
        }
        const sisa = await saldoDp(tx, companyId, r.id);
        if (!(sisa > 0)) throw new HTTPException(409, { message: "Reservasi ini tak punya sisa DP" });
        if (r.status === "menunggu" || r.status === "dikonfirmasi") {
          throw new HTTPException(409, {
            message: "Tandai reservasi batal, tidak datang, atau datang lebih dulu sebelum memutuskan DP",
          });
        }
        let kasShiftId: string | null = null;
        if (body.keputusan === "kembalikan" && body.metode === "tunai") {
          if (!shift || shift.uangFisik != null) {
            throw new HTTPException(409, { message: "Pengembalian tunai keluar dari laci — buka kasir cabangnya dulu" });
          }
          const [kas] = await tx
            .insert(kasShift)
            .values({
              shiftId: shift.id,
              clientRef: body.client_ref,
              jenis: "keluar",
              nominal: sisa,
              alasan: `Pengembalian DP reservasi ${r.nama} (${r.nomor})`,
              userId: auth.sub,
            })
            .returning({ id: kasShift.id });
          kasShiftId = kas.id;
        }
        const [baru] = await tx
          .insert(mutasiDpReservasi)
          .values({
            companyId,
            reservasiId: r.id,
            branchId: r.branchId,
            nomor: r.nomor,
            perubahan: -sisa,
            jenis: body.keputusan === "kembalikan" ? "kembali" : "hangus",
            metode: body.keputusan === "kembalikan" ? body.metode : null,
            kasShiftId,
            userId: auth.sub,
            clientRef: body.client_ref,
          })
          .returning({ id: mutasiDpReservasi.id });
        return { id: baru.id, saldo_dp: 0, masuk_kas_shift: kasShiftId != null };
      });
      return c.json(hasil);
    },
  );
