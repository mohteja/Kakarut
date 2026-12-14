import { zValidator } from "../../lib/validator";
import { and, desc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type {
  CustomerDetail,
  CustomerDto,
  CustomerListDto,
  MemberCariRow,
} from "@kakarut/shared";
import { db } from "../../db/client";
import { KOLOM_CUSTOMER } from "../../db/kolom-publik";
import { tanpaBentrok } from "../../lib/pg-galat";
import { branches, companies, customers, mutasiPiutang, sales } from "../../db/schema";
import { bacaAturan, statusMember } from "../aturan-kasir/service";
import { requireRole, type AppEnv } from "../../middleware/auth";
import { cariCustomerSetara, normalizeWa } from "./service";
import { zTanggalKejadian } from "../../lib/waktu-kejadian";

/** 120 tahun dalam hari — batas belakang tanggal lahir. */
const UMUR_MAKS_HARI = 120 * 366;

/**
 * Pencarian member ringan untuk autocomplete di keranjang kasir — SEMUA peran
 * (tidak digerbang owner/admin seperti /customer). Hanya id/nama/wa (tanpa
 * agregasi belanja). Cocokkan nama ATAU nomor WA; tanpa q → member terbaru.
 */
/**
 * `%` dan `_` adalah wildcard LIKE. Tanpa di-escape, ketikan `_` mencocokkan
 * setiap member — kotak pencarian berubah jadi pintu pemanen daftar kontak.
 */
const polaMirip = (q: string) => `%${q.replace(/[\\%_]/g, (k) => `\\${k}`)}%`;

/**
 * Autocomplete member di layar kasir. Dibatasi ke peran yang memang menagih
 * (owner/admin/kasir/tim) — nama + nomor WA pelanggan adalah data pribadi, dan
 * dapur/HRD/finance tak punya alasan menelusurinya. Ketikan < 2 karakter
 * dijawab kosong: satu digit "0" mencocokkan hampir semua nomor.
 */
export const memberCariRoutes = new Hono<AppEnv>()
  .use(requireRole("owner", "admin", "cashier", "tim"))
  .get("/", async (c) => {
  const auth = c.get("auth");
  const q = (c.req.query("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return c.json([] satisfies MemberCariRow[]);
  const filter = and(
    eq(customers.companyId, auth.company_id!),
    or(ilike(customers.nama, polaMirip(q)), ilike(customers.wa, polaMirip(q))),
  );
  const rows = await db
    .select({ id: customers.id, nama: customers.nama, wa: customers.wa })
    .from(customers)
    .where(filter)
    .orderBy(desc(customers.updatedAt), desc(customers.id))
    .limit(8);
  return c.json(rows satisfies MemberCariRow[]);
});

/**
 * BALASAN YANG TUMBUH SEUMUR WARUNG.
 *
 * Kedua pintu di bawah dulu mengirim SEMUANYA. Terukur pada basis data
 * sungguhan: `GET /customer` dengan 10.002 member → **1,61 MB**; satu
 * `GET /customer/:id` atas member dengan 20.001 transaksi → **2,97 MB**.
 * Tak ada galat, tak ada peringatan — hanya balasan yang membesar setiap
 * bulan sampai halaman Member berhenti bisa dibuka.
 *
 * Yang membuat pemotongan tidak sesederhana menempelkan `.limit()`: kedua
 * pintu itu MENGHITUNG dari larik yang sama yang dikirimnya. `total_belanja`
 * dan `jumlah_transaksi` dulu dijumlahkan di JavaScript dari seluruh baris,
 * jadi `.limit(300)` yang polos akan menjawab "Total belanja Rp 3.000.000"
 * untuk member yang sebenarnya sudah belanja Rp 40.000.000 — angka salah yang
 * kelihatan wajar. Karena itu agregatnya dipindah ke SQL (tanpa batas) LEBIH
 * DULU, baru daftarnya dipotong.
 *
 * Sisi yang sama pentingnya: memotong daftar TANPA menyediakan pencarian di
 * server membuat member ke-301 tak bisa ditemukan sama sekali — halaman Member
 * menyaring di browser, jadi yang tak terkirim tak pernah ada baginya. Pintu
 * saudaranya di berkas ini, `memberCariRoutes`, sudah mencari di server sejak
 * awal; `GET /customer` sekarang memakai penyaring yang sama.
 */
const BATAS_MEMBER = 300;
const BATAS_TRANSAKSI_MEMBER = 300;

const CustomerBody = z.object({
  nama: z.string().trim().min(1),
  wa: z.string().trim().min(1),
  catatan: z.string().nullish(),
  // Tanggal lahir: tak boleh di masa depan, dan tak lebih dari 120 tahun lalu.
  tanggal_lahir: zTanggalKejadian(UMUR_MAKS_HARI).nullish(),
  level_kunci: z.uuid().nullish(),
}).strict();

/** Level yang dikunci wajib ada di aturan saat ini — id liar tak boleh tersimpan. */
async function pastikanLevelAda(companyId: string, id: string | null | undefined) {
  if (!id) return;
  const { aturan } = await bacaAturan(db, companyId);
  if (!(aturan.level_member ?? []).some((l) => l.id === id)) {
    throw new HTTPException(400, { message: "Level member tidak ditemukan di aturan penjualan" });
  }
}

export const customerRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const auth = c.get("auth");
    const q = (c.req.query("q") ?? "").trim();
    // Penyaring yang SAMA dengan `memberCariRoutes` di atas — nama ATAU nomor
    // WA. Disamakan dengan sengaja: dua kotak pencarian member yang menjawab
    // beda untuk ketikan yang sama adalah cacat tersendiri.
    const filter = q
      ? and(
          eq(customers.companyId, auth.company_id!),
          or(ilike(customers.nama, polaMirip(q)), ilike(customers.wa, polaMirip(q))),
        )
      : eq(customers.companyId, auth.company_id!);
    const [rows, [hitung]] = await Promise.all([
      db
        .select({
          id: customers.id,
          nama: customers.nama,
          wa: customers.wa,
          catatan: customers.catatan,
          jumlah_transaksi: sql<number>`COUNT(${sales.id})::int`,
          total_belanja: sql<number>`COALESCE(SUM(${sales.total}), 0)::float8`,
          terakhir: sql<string | null>`MAX(${sales.waktu})`,
        })
        .from(customers)
        .leftJoin(sales, and(eq(sales.customerId, customers.id), isNull(sales.deletedAt)))
        .where(filter)
        .groupBy(customers.id)
        .orderBy(sql`MAX(${sales.waktu}) DESC NULLS LAST`, customers.id)
        .limit(BATAS_MEMBER + 1),
      // Hitungan sebenarnya, TANPA batas — judul halaman menyebut "Member (N)"
      // dan N itu harus jumlah member yang cocok, bukan jumlah yang terkirim.
      db
        .select({ n: sql<number>`COUNT(*)::int` })
        .from(customers)
        .where(filter),
    ]);
    const terpotong = rows.length > BATAS_MEMBER;
    return c.json({
      items: (terpotong ? rows.slice(0, BATAS_MEMBER) : rows) satisfies CustomerDto[],
      terpotong,
      total: hitung?.n ?? 0,
    } satisfies CustomerListDto);
  })
  .get("/:id", async (c) => {
    const auth = c.get("auth");
    const [cust] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.id, c.req.param("id")), eq(customers.companyId, auth.company_id!)));
    if (!cust) throw new HTTPException(404, { message: "Member tidak ditemukan" });
    const milikMember = and(
      eq(sales.customerId, cust.id),
      eq(sales.companyId, auth.company_id!),
      isNull(sales.deletedAt),
    );
    // Agregat DULU, tanpa batas, dari basis data — bukan dari larik di bawah.
    // Ini yang membuat pemotongan daftar aman: seberapa pun daftarnya dipotong,
    // ketiga angka ini tetap menghitung seluruh transaksi member.
    const [ringkas, transaksi] = await Promise.all([
      db
        .select({
          jumlah_transaksi: sql<number>`COUNT(*)::int`,
          total_belanja: sql<number>`COALESCE(SUM(${sales.total}), 0)::float8`,
          terakhir: sql<string | null>`MAX(${sales.waktu})`,
        })
        .from(sales)
        .where(milikMember),
      db
        .select({
          id: sales.id,
          nomor: sales.nomor,
          waktu: sales.waktu,
          total: sales.total,
          cabang: branches.nama,
        })
        .from(sales)
        .leftJoin(branches, eq(sales.branchId, branches.id))
        .where(milikMember)
        .orderBy(desc(sales.waktu), desc(sales.id))
        .limit(BATAS_TRANSAKSI_MEMBER + 1),
    ]);
    const { aturan } = await bacaAturan(db, auth.company_id!);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const s = await statusMember(db, auth.company_id!, cust, aturan.level_member ?? [], company?.timezone ?? "Asia/Jakarta");
    const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : String(d));
    const terpotong = transaksi.length > BATAS_TRANSAKSI_MEMBER;
    const tampil = terpotong ? transaksi.slice(0, BATAS_TRANSAKSI_MEMBER) : transaksi;
    const detail: CustomerDetail = {
      id: cust.id,
      nama: cust.nama,
      wa: cust.wa,
      catatan: cust.catatan,
      jumlah_transaksi: ringkas[0]?.jumlah_transaksi ?? 0,
      total_belanja: ringkas[0]?.total_belanja ?? 0,
      terakhir: ringkas[0]?.terakhir ? iso(ringkas[0].terakhir) : null,
      transaksi: tampil.map((t) => ({
        id: t.id,
        nomor: t.nomor,
        waktu: iso(t.waktu),
        total: t.total,
        cabang: t.cabang ?? "",
      })),
      transaksi_terpotong: terpotong,
      tanggal_lahir: cust.tanggalLahir,
      level_kunci: cust.levelKunci,
      status: {
        terdaftar: true,
        member_id: cust.id,
        level_id: s.level?.id ?? null,
        level_nama: s.level?.nama ?? null,
        level_dikunci: s.levelDikunci,
        belanja_12_bulan: s.belanja,
        ulang_tahun: s.ulangTahun,
      },
    };
    return c.json(detail);
  })
  .post("/", zValidator("json", CustomerBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    const wa = normalizeWa(body.wa);
    if (!wa) throw new HTTPException(400, { message: "Nomor WhatsApp tidak valid" });
    await pastikanLevelAda(auth.company_id!, body.level_kunci);
    // Bentrok diperiksa lintas VARIAN, bukan cuma teks persis. Tanpa ini,
    // member yang tersimpan `0812…` tak terlihat saat orang mengetik
    // `+62812…`, dan halaman ini dengan tenang membuat orang kedua.
    const setara = await cariCustomerSetara(db, auth.company_id!, wa);
    if (setara) {
      throw new HTTPException(409, {
        message: `Nomor ini sudah terdaftar atas nama ${setara.nama} (tersimpan sebagai ${setara.wa})`,
      });
    }
    const [row] = await db
      .insert(customers)
      .values({
        companyId: auth.company_id!,
        nama: body.nama,
        wa,
        catatan: body.catatan ?? null,
        tanggalLahir: body.tanggal_lahir ?? null,
        levelKunci: body.level_kunci ?? null,
      })
      .onConflictDoNothing()
      .returning(KOLOM_CUSTOMER);
    if (!row) throw new HTTPException(409, { message: `Member dengan WA ${wa} sudah terdaftar` });
    return c.json(row, 201);
  })
  .put("/:id", zValidator("json", CustomerBody.partial()), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    const id = c.req.param("id");
    let waBaru: string | undefined;
    await pastikanLevelAda(auth.company_id!, body.level_kunci);
    if (body.wa !== undefined) {
      const wa = normalizeWa(body.wa);
      if (!wa) throw new HTTPException(400, { message: "Nomor WhatsApp tidak valid" });
      // Pastikan WA tak dipakai member lain — lintas VARIAN, sama seperti POST.
      const bentrok = await cariCustomerSetara(db, auth.company_id!, wa, id);
      if (bentrok) {
        throw new HTTPException(409, {
          message: `Nomor ini sudah dipakai member lain: ${bentrok.nama} (tersimpan sebagai ${bentrok.wa})`,
        });
      }
      waBaru = wa;
    }
    // Pra-cek `cariCustomerSetara` di atas menjaga jalur BERURUTAN (terukur:
    // 409 yang menyebut member pemiliknya). Jeda pra-cek→tulis tetap terbuka
    // untuk dua permintaan serentak — `customers_company_wa_uq` yang menjaga
    // keunikannya, dan tanpa terjemahan ini yang kalah menerima 23505 mentah.
    const [row] = await tanpaBentrok("Nomor ini sudah dipakai member lain", () =>
      db
        .update(customers)
        .set({
          ...(body.nama !== undefined && { nama: body.nama }),
          ...(waBaru !== undefined && { wa: waBaru }),
          ...(body.catatan !== undefined && { catatan: body.catatan ?? null }),
          ...(body.tanggal_lahir !== undefined && { tanggalLahir: body.tanggal_lahir ?? null }),
          ...(body.level_kunci !== undefined && { levelKunci: body.level_kunci ?? null }),
          updatedAt: new Date(),
        })
        .where(and(eq(customers.id, id), eq(customers.companyId, auth.company_id!)))
        .returning(KOLOM_CUSTOMER),
    );
    if (!row) throw new HTTPException(404, { message: "Member tidak ditemukan" });
    return c.json(row);
  })
  .delete("/:id", async (c) => {
    const auth = c.get("auth");
    // Buku piutang adalah catatan uang: member yang pernah berutang tak
    // dihapus (FK member_id NO ACTION menjaganya juga di level DB).
    const [adaPiutang] = await db
      .select({ id: mutasiPiutang.id })
      .from(mutasiPiutang)
      .where(and(eq(mutasiPiutang.companyId, auth.company_id!), eq(mutasiPiutang.memberId, c.req.param("id"))))
      .limit(1);
    if (adaPiutang)
      throw new HTTPException(409, {
        message: "Member ini punya riwayat piutang — tidak bisa dihapus agar buku piutangnya tetap utuh.",
      });
    const [row] = await db
      .delete(customers)
      .where(and(eq(customers.id, c.req.param("id")), eq(customers.companyId, auth.company_id!)))
      .returning();
    if (!row) throw new HTTPException(404, { message: "Member tidak ditemukan" });
    return c.json({ ok: true });
  });
