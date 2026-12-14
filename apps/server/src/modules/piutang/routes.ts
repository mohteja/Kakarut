/**
 * Halaman Piutang — daftar member berutang, buku piutang per member, batas
 * piutang, dan pelunasan. Aturan bisnisnya di `service.ts` (kepala berkas).
 *
 * Gerbang peran per rute:
 *   · baca & terima pelunasan: owner, admin, kasir;
 *   · ubah batas: owner & admin saja (kasir yang mengatur batasnya sendiri
 *     sama dengan tanpa batas).
 */
import { and, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type {
  DaftarPiutangDto,
  PelunasanPiutangHasil,
  PiutangMemberDetail,
  PiutangMemberRow,
} from "@kakarut/shared";
import { db } from "../../db/client";
import { branches, customers, kasShift, mutasiPiutang, sales, shifts, users } from "../../db/schema";
import { BATAS_UANG } from "../../lib/batas-angka";
import { POLA_PIN_REFUND, izinRefundKasir } from "../../lib/pin-refund";
import { zValidator } from "../../lib/validator";
import { branchUntukTulis, requireRole, type AppEnv } from "../../middleware/auth";
import { depositMember, kunciMember, saldoPiutang, sisaBatas } from "./service";

const BATAS_DAFTAR = 300;
const BATAS_RIWAYAT = 100;

/** Nomor tampil pelunasan — diturunkan dari `client_ref`, jadi kirim ulang tetap sama. */
const nomorPelunasan = (clientRef: string) => `LP-${clientRef.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

export const piutangRoutes = new Hono<AppEnv>()
  .get("/", requireRole("owner", "admin", "cashier"), async (c) => {
    const companyId = c.get("auth").company_id!;
    const q = (c.req.query("q") ?? "").trim();
    const agregat = db
      .select({
        memberId: mutasiPiutang.memberId,
        saldo: sql<number>`sum(${mutasiPiutang.perubahan})::float8`.as("saldo"),
        terakhir: sql<Date>`max(${mutasiPiutang.waktu})`.as("terakhir"),
      })
      .from(mutasiPiutang)
      .where(eq(mutasiPiutang.companyId, companyId))
      .groupBy(mutasiPiutang.memberId)
      .as("agregat");
    const saldo = sql<number>`coalesce(${agregat.saldo}, 0)::float8`;
    const rows = await db
      .select({
        id: customers.id,
        nama: customers.nama,
        wa: customers.wa,
        saldo,
        batas: customers.batasPiutang,
        terakhir: agregat.terakhir,
      })
      .from(customers)
      .leftJoin(agregat, eq(agregat.memberId, customers.id))
      .where(
        and(
          eq(customers.companyId, companyId),
          q
            ? or(ilike(customers.nama, `%${q}%`), ilike(customers.wa, `%${q}%`))
            : or(sql`${saldo} <> 0`, sql`${customers.batasPiutang} > 0`),
        ),
      )
      .orderBy(desc(saldo), customers.nama, customers.id)
      .limit(BATAS_DAFTAR + 1);
    // Utang dan deposit dijumlah TERPISAH per member — deposit satu member
    // tak boleh mengecilkan total utang member lain.
    const [total] = await db
      .select({
        utang: sql<number>`coalesce(sum(greatest(s.saldo, 0)), 0)::float8`,
        deposit: sql<number>`coalesce(sum(greatest(-s.saldo, 0)), 0)::float8`,
      })
      .from(
        db
          .select({ saldo: sql<number>`sum(${mutasiPiutang.perubahan})::float8`.as("saldo") })
          .from(mutasiPiutang)
          .where(eq(mutasiPiutang.companyId, companyId))
          .groupBy(mutasiPiutang.memberId)
          .as("s"),
      );
    const items: PiutangMemberRow[] = rows.slice(0, BATAS_DAFTAR).map((r) => ({
      id: r.id,
      nama: r.nama,
      wa: r.wa,
      saldo: Number(r.saldo),
      batas: r.batas,
      terakhir: r.terakhir ? new Date(r.terakhir).toISOString() : null,
    }));
    return c.json({
      items,
      total_piutang: total?.utang ?? 0,
      total_deposit: total?.deposit ?? 0,
      rows_terpotong: rows.length > BATAS_DAFTAR,
    } satisfies DaftarPiutangDto);
  })
  .get("/member/:id", requireRole("owner", "admin", "cashier"), async (c) => {
    const companyId = c.get("auth").company_id!;
    const id = c.req.param("id");
    const [member] = await db
      .select({ id: customers.id, nama: customers.nama, wa: customers.wa, batas: customers.batasPiutang })
      .from(customers)
      .where(and(eq(customers.companyId, companyId), eq(customers.id, id)));
    if (!member) throw new HTTPException(404, { message: "Member tidak ditemukan" });
    // Baris "penjualan" tak menyimpan pelakunya sendiri — kasirnya sudah
    // tercatat di `sales.cashier_user_id`, jadi dibaca dari sana.
    const kasirNota = alias(users, "kasir_nota");
    const penyetuju = alias(users, "penyetuju");
    const rows = await db
      .select({
        id: mutasiPiutang.id,
        waktu: mutasiPiutang.waktu,
        nomor: mutasiPiutang.nomor,
        jenis: mutasiPiutang.jenis,
        perubahan: mutasiPiutang.perubahan,
        metode: mutasiPiutang.metode,
        catatan: mutasiPiutang.catatan,
        oleh: sql<string | null>`coalesce(${users.nama}, ${kasirNota.nama})`,
        disetujui_oleh: penyetuju.nama,
        cabang: branches.nama,
      })
      .from(mutasiPiutang)
      .leftJoin(users, eq(users.id, mutasiPiutang.userId))
      .leftJoin(sales, eq(sales.id, mutasiPiutang.saleId))
      .leftJoin(kasirNota, eq(kasirNota.id, sales.cashierUserId))
      .leftJoin(penyetuju, eq(penyetuju.id, mutasiPiutang.disetujuiOleh))
      .leftJoin(branches, eq(branches.id, mutasiPiutang.branchId))
      .where(and(eq(mutasiPiutang.companyId, companyId), eq(mutasiPiutang.memberId, id)))
      .orderBy(desc(mutasiPiutang.waktu), desc(mutasiPiutang.id))
      .limit(BATAS_RIWAYAT + 1);
    const saldo = await saldoPiutang(db, companyId, id);
    return c.json({
      member: { id: member.id, nama: member.nama, wa: member.wa },
      saldo,
      batas: member.batas,
      sisa_batas: sisaBatas(member.batas, saldo),
      deposit: depositMember(saldo),
      riwayat: rows.slice(0, BATAS_RIWAYAT).map((r) => ({ ...r, waktu: r.waktu.toISOString() })),
      riwayat_terpotong: rows.length > BATAS_RIWAYAT,
    } satisfies PiutangMemberDetail);
  })
  .put(
    "/member/:id/batas",
    requireRole("owner", "admin"),
    zValidator("json", z.object({ batas_piutang: z.number().int().nonnegative().max(BATAS_UANG) }).strict()),
    async (c) => {
      const companyId = c.get("auth").company_id!;
      const { batas_piutang: batas } = c.req.valid("json");
      const [row] = await db
        .update(customers)
        .set({ batasPiutang: batas })
        .where(and(eq(customers.companyId, companyId), eq(customers.id, c.req.param("id"))))
        .returning({ id: customers.id, batas: customers.batasPiutang });
      if (!row) throw new HTTPException(404, { message: "Member tidak ditemukan" });
      return c.json(row);
    },
  )
  .post(
    "/pelunasan",
    requireRole("owner", "admin", "cashier"),
    zValidator(
      "json",
      z
        .object({
          client_ref: z.uuid(),
          member_id: z.uuid(),
          metode: z.enum(["tunai", "qris", "transfer"]),
          nominal: z.number().int().positive().max(BATAS_UANG),
          catatan: z.string().trim().max(300).optional(),
          branch_id: z.uuid().optional(),
          /** PIN owner/admin — wajib bila KASIR mencatat pelunasan QRIS/transfer */
          pin_owner: z.string().regex(POLA_PIN_REFUND, "PIN harus 6 angka").nullish(),
        })
        .strict(),
    ),
    async (c) => {
      const auth = c.get("auth");
      const companyId = auth.company_id!;
      const body = c.req.valid("json");
      const branchId = await branchUntukTulis(c, body.branch_id, "Kasir hanya boleh menerima pelunasan di cabangnya");
      const nomor = nomorPelunasan(body.client_ref);
      // Pelunasan non-tunai tak menyisakan uang fisik untuk dicocokkan di tutup
      // kasir: kasir sendirian bisa "melunasi" tanpa uang masuk. Sama dengan
      // refund, owner/admin yang hadir mengetikkan PIN-nya.
      const disetujuiOleh =
        auth.role === "cashier" && body.metode !== "tunai"
          ? await izinRefundKasir(companyId, body.pin_owner, auth.sub, "Pelunasan non-tunai")
          : null;
      const hasil = await db.transaction(async (tx): Promise<PelunasanPiutangHasil> => {
        // Kunci baris member: dua pelunasan serentak tak boleh sama-sama lolos
        // pemeriksaan "≤ saldo", dan pelunasan berurutan dengan nota piutang baru.
        const member = await kunciMember(tx, companyId, body.member_id);

        const [lama] = await tx
          .select()
          .from(mutasiPiutang)
          .where(and(eq(mutasiPiutang.companyId, companyId), eq(mutasiPiutang.clientRef, body.client_ref)));
        if (lama) {
          if (lama.jenis !== "pelunasan" || lama.memberId !== member.id ||
              lama.perubahan !== -body.nominal || lama.metode !== body.metode) {
            throw new HTTPException(409, { message: "Referensi pelunasan sudah dipakai untuk pencatatan lain" });
          }
          const sesudah = await saldoPiutang(tx, companyId, member.id);
          return {
            id: lama.id, nomor: lama.nomor, nominal: body.nominal, metode: body.metode,
            saldo_sebelum: sesudah + body.nominal, saldo_sesudah: sesudah,
            masuk_kas_shift: lama.kasShiftId != null,
          };
        }

        const sebelum = await saldoPiutang(tx, companyId, member.id);
        if (Math.round(body.nominal * 100) > Math.round(sebelum * 100)) {
          throw new HTTPException(409, {
            message: sebelum > 0
              ? `Pelunasan melebihi utang ${member.nama} (Rp${Math.round(sebelum).toLocaleString("id-ID")})`
              : sebelum < 0
                ? `${member.nama} tidak punya utang — ada deposit Rp${Math.round(-sebelum).toLocaleString("id-ID")}`
                : `${member.nama} tidak punya utang`,
          });
        }

        const [shift] = await tx
          .select({ id: shifts.id, uangFisik: shifts.uangFisik })
          .from(shifts)
          .where(and(eq(shifts.companyId, companyId), eq(shifts.branchId, branchId), isNull(shifts.closedAt)))
          .for("update");
        if (!shift && auth.role === "cashier") {
          throw new HTTPException(409, { message: "Kasir belum dibuka — buka kasir dulu sebelum menerima pelunasan" });
        }
        let kasShiftId: string | null = null;
        if (body.metode === "tunai" && shift) {
          if (shift.uangFisik != null) {
            throw new HTTPException(409, { message: "Hitungan shift sudah dikunci — pelunasan tunai tak bisa masuk kas" });
          }
          const [kas] = await tx
            .insert(kasShift)
            .values({
              shiftId: shift.id,
              clientRef: body.client_ref,
              jenis: "masuk",
              nominal: body.nominal,
              alasan: `Pelunasan piutang ${member.nama} (${nomor})`,
              userId: auth.sub,
            })
            .returning({ id: kasShift.id });
          kasShiftId = kas.id;
        }

        const [baru] = await tx
          .insert(mutasiPiutang)
          .values({
            companyId,
            memberId: member.id,
            branchId,
            nomor,
            perubahan: -body.nominal,
            jenis: "pelunasan",
            metode: body.metode,
            kasShiftId,
            userId: auth.sub,
            disetujuiOleh,
            clientRef: body.client_ref,
            catatan: body.catatan || null,
          })
          .returning({ id: mutasiPiutang.id });
        return {
          id: baru.id, nomor, nominal: body.nominal, metode: body.metode,
          saldo_sebelum: sebelum, saldo_sesudah: sebelum - body.nominal,
          masuk_kas_shift: kasShiftId != null,
        };
      });
      return c.json(hasil);
    },
  );
