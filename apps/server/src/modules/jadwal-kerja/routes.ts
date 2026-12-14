/**
 * JADWAL KERJA (2026-12-11) — template shift dan jadwal per tanggal.
 *
 *  - Menyusun (grid, isi sel, salin minggu, template shift): owner/admin/HRD.
 *  - `GET /saya`: setiap karyawan membaca jadwalnya sendiri.
 *
 * Yang membaca jadwal hanya REKAP ABSEN (`absensi/routes.ts` →
 * `nilaiHariRekap`). Gaji sengaja tidak — keputusan pemilik 2026-12-11.
 */
import {
  MAKS_HARI_JADWAL,
  MAKS_SEL_JADWAL,
  POLA_JAM,
  seninDari,
  tambahHari,
  type JadwalGridDto,
  type JadwalHari,
  type JadwalSayaDto,
  type JadwalSel,
  type SalinJadwalDto,
  type SimpanJadwalDto,
  type ShiftKerjaRow,
} from "@kakarut/shared";
import { and, asc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db } from "../../db/client";
import { branches, companies, jadwalKerja, memberships, shiftKerja, users } from "../../db/schema";
import { kunciAntrean } from "../../lib/kunci";
import { tanggalDi } from "../../lib/time";
import { tanggalQuery } from "../../lib/tanggal-query";
import { zTanggalRencana, SETAHUN } from "../../lib/waktu-kejadian";
import { zValidator } from "../../lib/validator";
import { cabangDariQuery, requireRole, type AppEnv } from "../../middleware/auth";
import { jumlahHari } from "../pengajuan/routes";

/** Baris per INSERT salin jadwal — jauh di bawah batas 65.535 parameter Postgres. */
const SALIN_PER_INSERT = 1000;

const PENYUSUN = ["owner", "admin", "hrd"] as const;

const zJam = z.string().regex(POLA_JAM, "Jam harus HH:MM");
/** Batas tanggal tujuan salin — sama dengan batas sel. */
const zTanggalJadwal = zTanggalRencana(SETAHUN, SETAHUN);

const kolomJadwal = {
  libur: jadwalKerja.libur,
  shift_id: jadwalKerja.shiftId,
  nama_shift: jadwalKerja.namaShift,
  jam_mulai: jadwalKerja.jamMulai,
  jam_selesai: jadwalKerja.jamSelesai,
  toleransi_telat_menit: jadwalKerja.toleransiTelatMenit,
};

/**
 * Jadwal karyawan-karyawan pada rentang, berkunci `user_id|tanggal` — dipakai
 * rekap absen. Tanggal tanpa kunci = belum dijadwalkan.
 */
export async function jadwalPadaRentang(
  companyId: string,
  dari: string,
  sampai: string,
  userIds: string[],
): Promise<Map<string, JadwalHari>> {
  const peta = new Map<string, JadwalHari>();
  if (userIds.length === 0) return peta;
  const rows = await db
    .select({
      user_id: jadwalKerja.userId,
      tanggal: jadwalKerja.tanggal,
      ...kolomJadwal,
    })
    .from(jadwalKerja)
    .where(
      and(
        eq(jadwalKerja.companyId, companyId),
        inArray(jadwalKerja.userId, userIds),
        gte(jadwalKerja.tanggal, dari),
        lte(jadwalKerja.tanggal, sampai),
      ),
    );
  for (const { user_id, tanggal, ...j } of rows) peta.set(`${user_id}|${tanggal}`, j);
  return peta;
}

async function hariIniPerusahaan(companyId: string): Promise<string> {
  const [comp] = await db
    .select({ tz: companies.timezone })
    .from(companies)
    .where(eq(companies.id, companyId));
  return tanggalDi(comp?.tz ?? "Asia/Jakarta");
}

/**
 * `?dari=&sampai=` — keduanya opsional; bawaannya dua minggu mulai Senin
 * minggu ini. Balasan selalu menyebut rentang yang DIPAKAI.
 */
async function rentangQuery(
  c: Context<AppEnv>,
  bawaanHari: number,
): Promise<{ dari: string; sampai: string }> {
  const dari = tanggalQuery(c, "dari") ?? seninDari(await hariIniPerusahaan(c.get("auth").company_id!));
  const sampai = tanggalQuery(c, "sampai") ?? tambahHari(dari, bawaanHari - 1);
  if (sampai < dari)
    throw new HTTPException(400, {
      message: "Tanggal akhir sebelum tanggal awal",
    });
  if (jumlahHari(dari, sampai) > MAKS_HARI_JADWAL) {
    throw new HTTPException(400, {
      message: `Rentang jadwal paling banyak ${MAKS_HARI_JADWAL} hari`,
    });
  }
  return { dari, sampai };
}

/** Karyawan yang bisa dijadwalkan: keanggotaan aktif, bukan owner. */
async function karyawanTerjadwal(companyId: string, branchId: string | null) {
  return db
    .select({
      user_id: users.id,
      nama: users.nama,
      employee_code: memberships.employeeCode,
      role: memberships.role,
      cabang: branches.nama,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .leftJoin(branches, eq(branches.id, memberships.branchId))
    .where(
      and(
        eq(memberships.companyId, companyId),
        isNull(memberships.archivedAt),
        ne(memberships.role, "owner"),
        branchId ? eq(memberships.branchId, branchId) : undefined,
      ),
    )
    .orderBy(asc(users.nama));
}

const ShiftDasar = z
  .object({
    nama: z.string().trim().min(1).max(40),
    jam_mulai: zJam,
    jam_selesai: zJam,
    toleransi_telat_menit: z.number().int().min(0).max(240).default(0),
  })
  .strict();
const jamBeda = (b: { jam_mulai: string; jam_selesai: string }) => b.jam_mulai !== b.jam_selesai;
const pesanJamBeda = {
  message: "Jam mulai dan selesai tidak boleh sama",
  path: ["jam_selesai"],
};
const IsiShift = ShiftDasar.refine(jamBeda, pesanJamBeda);
const UbahShift = ShiftDasar.extend({ aktif: z.boolean() }).strict().refine(jamBeda, pesanJamBeda);

const kolomShift = {
  id: shiftKerja.id,
  nama: shiftKerja.nama,
  jam_mulai: shiftKerja.jamMulai,
  jam_selesai: shiftKerja.jamSelesai,
  toleransi_telat_menit: shiftKerja.toleransiTelatMenit,
  aktif: shiftKerja.aktif,
};

const IsiSel = z
  .object({
    user_id: z.uuid(),
    /** jadwal adalah RENCANA: boleh ke depan, berlangit-langit setahun dua arah */
    tanggal: zTanggalRencana(SETAHUN, SETAHUN),
    /** `kosong` menghapus sel — tanggalnya kembali "belum dijadwalkan" */
    isi: z.enum(["shift", "libur", "kosong"]),
    shift_id: z.uuid().nullish(),
  })
  .strict()
  .refine((s) => (s.isi === "shift") === (s.shift_id != null), {
    message: "shift_id wajib untuk isi shift, dan hanya untuk itu",
    path: ["shift_id"],
  });

const IsiGrid = z.object({ sel: z.array(IsiSel).min(1).max(MAKS_SEL_JADWAL) }).strict();

const IsiSalin = z
  .object({
    dari: zTanggalRencana(SETAHUN, SETAHUN),
    ke: zTanggalRencana(SETAHUN, SETAHUN),
    jumlah_hari: z.number().int().min(1).max(MAKS_HARI_JADWAL).default(7),
    branch_id: z.uuid().nullish(),
    /** true = sel tujuan yang sudah terisi ditimpa; false = dilewati */
    timpa: z.boolean().default(false),
  })
  .strict();

export const jadwalKerjaRoutes = new Hono<AppEnv>()
  .get("/saya", async (c) => {
    const auth = c.get("auth");
    const { dari, sampai } = await rentangQuery(c, 14);
    const peta = await jadwalPadaRentang(auth.company_id!, dari, sampai, [auth.sub]);
    const hari: JadwalSayaDto["hari"] = [];
    for (let t = dari; t <= sampai; t = tambahHari(t, 1)) {
      hari.push({ tanggal: t, jadwal: peta.get(`${auth.sub}|${t}`) ?? null });
    }
    return c.json({ dari, sampai, hari } satisfies JadwalSayaDto);
  })
  .get("/shift", requireRole(...PENYUSUN), async (c) => {
    const rows = await db
      .select(kolomShift)
      .from(shiftKerja)
      .where(eq(shiftKerja.companyId, c.get("auth").company_id!))
      .orderBy(asc(shiftKerja.jamMulai), asc(shiftKerja.nama));
    return c.json(rows satisfies ShiftKerjaRow[]);
  })
  .post("/shift", requireRole(...PENYUSUN), zValidator("json", IsiShift), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    const [r] = await db
      .insert(shiftKerja)
      .values({
        companyId: auth.company_id!,
        nama: body.nama,
        jamMulai: body.jam_mulai,
        jamSelesai: body.jam_selesai,
        toleransiTelatMenit: body.toleransi_telat_menit,
      })
      .returning(kolomShift);
    return c.json(r satisfies ShiftKerjaRow, 201);
  })
  .put("/shift/:id", requireRole(...PENYUSUN), zValidator("json", UbahShift), async (c) => {
    const id = c.req.param("id");
    if (!z.uuid().safeParse(id).success) throw new HTTPException(404, { message: "Shift tidak ditemukan" });
    const body = c.req.valid("json");
    // Jadwal yang sudah tersusun TIDAK ikut berubah: jamnya disalin saat
    // dijadwalkan (lihat `jadwalKerja` di schema).
    const [r] = await db
      .update(shiftKerja)
      .set({
        nama: body.nama,
        jamMulai: body.jam_mulai,
        jamSelesai: body.jam_selesai,
        toleransiTelatMenit: body.toleransi_telat_menit,
        aktif: body.aktif,
      })
      .where(and(eq(shiftKerja.id, id), eq(shiftKerja.companyId, c.get("auth").company_id!)))
      .returning(kolomShift);
    if (!r) throw new HTTPException(404, { message: "Shift tidak ditemukan" });
    return c.json(r satisfies ShiftKerjaRow);
  })
  .get("/", requireRole(...PENYUSUN), async (c) => {
    const companyId = c.get("auth").company_id!;
    const { dari, sampai } = await rentangQuery(c, 7);
    const karyawan = await karyawanTerjadwal(companyId, await cabangDariQuery(c));
    const ids = karyawan.map((k) => k.user_id);
    const sel: JadwalSel[] =
      ids.length === 0
        ? []
        : await db
            .select({
              user_id: jadwalKerja.userId,
              tanggal: jadwalKerja.tanggal,
              ...kolomJadwal,
            })
            .from(jadwalKerja)
            .where(
              and(
                eq(jadwalKerja.companyId, companyId),
                inArray(jadwalKerja.userId, ids),
                gte(jadwalKerja.tanggal, dari),
                lte(jadwalKerja.tanggal, sampai),
              ),
            )
            .orderBy(asc(jadwalKerja.tanggal));
    return c.json({ dari, sampai, karyawan, sel } satisfies JadwalGridDto);
  })
  /**
   * Isi banyak sel sekaligus (satu ketukan "Simpan" di grid). Seluruhnya atau
   * tidak sama sekali: satu karyawan/shift yang tak sah menggagalkan semuanya.
   */
  .put("/", requireRole(...PENYUSUN), zValidator("json", IsiGrid), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    const { sel } = c.req.valid("json");

    const kunci = new Set<string>();
    for (const s of sel) {
      const k = `${s.user_id}|${s.tanggal}`;
      if (kunci.has(k))
        throw new HTTPException(400, {
          message: "Satu karyawan & tanggal disebut dua kali",
        });
      kunci.add(k);
    }

    const userIds = [...new Set(sel.map((s) => s.user_id))];
    const sah = await db
      .select({ id: memberships.userId })
      .from(memberships)
      .where(
        and(
          eq(memberships.companyId, companyId),
          inArray(memberships.userId, userIds),
          isNull(memberships.archivedAt),
          ne(memberships.role, "owner"),
        ),
      );
    if (sah.length !== userIds.length) throw new HTTPException(404, { message: "Karyawan tidak ditemukan" });

    const shiftIds = [...new Set(sel.flatMap((s) => (s.shift_id ? [s.shift_id] : [])))];
    const shifts =
      shiftIds.length === 0
        ? []
        : await db
            .select(kolomShift)
            .from(shiftKerja)
            .where(and(eq(shiftKerja.companyId, companyId), inArray(shiftKerja.id, shiftIds)));
    const petaShift = new Map(shifts.map((s) => [s.id, s]));
    for (const id of shiftIds) {
      const s = petaShift.get(id);
      if (!s) throw new HTTPException(404, { message: "Shift tidak ditemukan" });
      if (!s.aktif)
        throw new HTTPException(400, {
          message: `Shift "${s.nama}" sudah nonaktif`,
        });
    }

    const hapus = sel.filter((s) => s.isi === "kosong");
    const isi = sel.filter((s) => s.isi !== "kosong");
    await db.transaction(async (tx) => {
      // Dua penyusun menyimpan grid yang bertindih: diserialkan per perusahaan
      // supaya hasil akhirnya milik salah satu, bukan campuran sel keduanya.
      await kunciAntrean(tx, "jadwal-kerja", companyId);
      if (hapus.length > 0) {
        // Satu pernyataan untuk seluruh sel yang dikosongkan.
        await tx.delete(jadwalKerja).where(
          and(
            eq(jadwalKerja.companyId, companyId),
            sql`(${jadwalKerja.userId}, ${jadwalKerja.tanggal}) in (${sql.join(
              hapus.map((h) => sql`(${h.user_id}::uuid, ${h.tanggal}::date)`),
              sql`, `,
            )})`,
          ),
        );
      }
      if (isi.length > 0) {
        await tx
          .insert(jadwalKerja)
          .values(
            isi.map((s) => {
              const sh = s.shift_id ? petaShift.get(s.shift_id)! : null;
              return {
                companyId,
                userId: s.user_id,
                tanggal: s.tanggal,
                libur: s.isi === "libur",
                shiftId: sh?.id ?? null,
                namaShift: sh?.nama ?? null,
                jamMulai: sh?.jam_mulai ?? null,
                jamSelesai: sh?.jam_selesai ?? null,
                toleransiTelatMenit: sh?.toleransi_telat_menit ?? null,
                diubahOleh: auth.sub,
              };
            }),
          )
          .onConflictDoUpdate({
            target: [jadwalKerja.companyId, jadwalKerja.userId, jadwalKerja.tanggal],
            set: {
              libur: sql`excluded.libur`,
              shiftId: sql`excluded.shift_id`,
              namaShift: sql`excluded.nama_shift`,
              jamMulai: sql`excluded.jam_mulai`,
              jamSelesai: sql`excluded.jam_selesai`,
              toleransiTelatMenit: sql`excluded.toleransi_telat_menit`,
              diubahOleh: sql`excluded.diubah_oleh`,
              updatedAt: sql`now()`,
            },
          });
      }
    });
    return c.json({
      disimpan: isi.length,
      dihapus: hapus.length,
    } satisfies SimpanJadwalDto);
  })
  /**
   * SALIN JADWAL: `jumlah_hari` mulai `dari` → mulai `ke`, hari demi hari
   * (bawaan 7 = salin minggu). Yang disalin isi selnya apa adanya — termasuk
   * jamnya — bukan dibaca ulang dari template.
   */
  .post("/salin", requireRole(...PENYUSUN), zValidator("json", IsiSalin), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    const body = c.req.valid("json");
    // hari antara awal asal dan awal tujuan; negatif = menyalin ke belakang
    const selisih = jumlahHari(body.dari, body.ke) - 1;
    if (Math.abs(selisih) < body.jumlah_hari) {
      throw new HTTPException(400, {
        message: "Rentang asal dan tujuan bertumpuk",
      });
    }
    const akhirAsal = tambahHari(body.dari, body.jumlah_hari - 1);
    const akhirTujuan = tambahHari(body.ke, body.jumlah_hari - 1);
    if (!zTanggalJadwal.safeParse(akhirTujuan).success) {
      throw new HTTPException(400, {
        message: "Tanggal tujuan terlalu jauh",
      });
    }
    const branchId = body.branch_id ?? null;
    if (branchId) {
      const [b] = await db
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.id, branchId), eq(branches.companyId, companyId)));
      if (!b) throw new HTTPException(404, { message: "Cabang tidak ditemukan" });
    }
    const ids = (await karyawanTerjadwal(companyId, branchId)).map((k) => k.user_id);
    const hasil: SalinJadwalDto = { disalin: 0, dilewati: 0 };
    if (ids.length === 0) return c.json(hasil);

    await db.transaction(async (tx) => {
      await kunciAntrean(tx, "jadwal-kerja", companyId);
      const asal = await tx
        .select()
        .from(jadwalKerja)
        .where(
          and(
            eq(jadwalKerja.companyId, companyId),
            inArray(jadwalKerja.userId, ids),
            gte(jadwalKerja.tanggal, body.dari),
            lte(jadwalKerja.tanggal, akhirAsal),
          ),
        );
      if (asal.length === 0) return;
      const ada = new Set(
        (
          await tx
            .select({
              user_id: jadwalKerja.userId,
              tanggal: jadwalKerja.tanggal,
            })
            .from(jadwalKerja)
            .where(
              and(
                eq(jadwalKerja.companyId, companyId),
                inArray(jadwalKerja.userId, ids),
                gte(jadwalKerja.tanggal, body.ke),
                lte(jadwalKerja.tanggal, akhirTujuan),
              ),
            )
        ).map((r) => `${r.user_id}|${r.tanggal}`),
      );
      const semua = asal.map((r) => ({ r, tanggal: tambahHari(r.tanggal, selisih) }));
      const terisi = ({ r, tanggal }: (typeof semua)[number]) => ada.has(`${r.userId}|${tanggal}`);
      const salinan = body.timpa ? semua : semua.filter((x) => !terisi(x));
      hasil.dilewati = body.timpa ? 0 : semua.filter(terisi).length;
      hasil.disalin = salinan.length;
      // Dipecah per 1.000 baris: satu INSERT multi-VALUES membawa ±10
      // parameter per baris, dan Postgres menolak > 65.535 parameter — salin
      // 6 minggu untuk ±160 karyawan sudah melewatinya (500 tanpa pesan).
      for (let i = 0; i < salinan.length; i += SALIN_PER_INSERT) {
        await tx
          .insert(jadwalKerja)
          .values(
            salinan.slice(i, i + SALIN_PER_INSERT).map(({ r, tanggal }) => ({
              companyId,
              userId: r.userId,
              tanggal,
              libur: r.libur,
              shiftId: r.shiftId,
              namaShift: r.namaShift,
              jamMulai: r.jamMulai,
              jamSelesai: r.jamSelesai,
              toleransiTelatMenit: r.toleransiTelatMenit,
              diubahOleh: auth.sub,
            })),
          )
          .onConflictDoUpdate({
            target: [jadwalKerja.companyId, jadwalKerja.userId, jadwalKerja.tanggal],
            set: {
              libur: sql`excluded.libur`,
              shiftId: sql`excluded.shift_id`,
              namaShift: sql`excluded.nama_shift`,
              jamMulai: sql`excluded.jam_mulai`,
              jamSelesai: sql`excluded.jam_selesai`,
              toleransiTelatMenit: sql`excluded.toleransi_telat_menit`,
              diubahOleh: sql`excluded.diubah_oleh`,
              updatedAt: sql`now()`,
            },
          });
      }
    });
    return c.json(hasil);
  });
