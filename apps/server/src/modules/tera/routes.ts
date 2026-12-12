/**
 * Setelan sambungan TeraKuntansi — KHUSUS PEMILIK.
 *
 * Kunci sambungan memberi hak menulis ke buku besar perusahaan di
 * TeraKuntansi. Hanya pemilik yang boleh memasang, mengganti, atau memutusnya;
 * dan kuncinya tidak pernah dikirim balik — layar hanya menerima `petunjuk`.
 */
import { and, count, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { KejadianTeraDto, PutusTeraDto, SambunganTeraDto } from "@kakarut/shared";
import { db } from "../../db/client";
import { antreanTera, sambunganTera } from "../../db/schema";
import { potongLarik } from "../../lib/potong";
import { zValidator } from "../../lib/validator";
import { type AppEnv, requireRole } from "../../middleware/auth";
import { masihDitahan } from "./kirim";
import { balasanSambungan, panggilTera, pesanGalat, petunjukKunci, POLA_KUNCI, segelKunci, teraTersedia } from "./klien";

const SambungBody = z.object({ kunci: z.string().trim().max(200) }).strict();
/** Langit-langit daftar kejadian di layar setelan; pemotongannya lewat header. */
const BATAS_DAFTAR = 100;
const DaftarQuery = z.object({ status: z.enum(["menunggu", "terkirim", "ditolak", "ditahan"]).optional() });

async function status(companyId: string): Promise<SambunganTeraDto> {
  const [s] = await db
    .select({
      petunjuk: sambunganTera.petunjuk,
      namaTera: sambunganTera.namaTera,
      disambungPada: sambunganTera.disambungPada,
      terakhirSukses: sambunganTera.terakhirSukses,
      galat: sambunganTera.galat,
    })
    .from(sambunganTera)
    .where(eq(sambunganTera.companyId, companyId));
  const hitung = await db
    .select({
      status: antreanTera.status,
      ditahan: sql<boolean>`COALESCE(${antreanTera.balasan}->>'status' = 'held', false)`,
      n: count(),
    })
    .from(antreanTera)
    .where(eq(antreanTera.companyId, companyId))
    .groupBy(antreanTera.status, sql`COALESCE(${antreanTera.balasan}->>'status' = 'held', false)`);
  const jumlah = (st: string, ditahan?: boolean) =>
    hitung.filter((h) => h.status === st && (ditahan === undefined || h.ditahan === ditahan)).reduce((n, h) => n + h.n, 0);
  return {
    tersedia: teraTersedia(),
    tersambung: !!s,
    petunjuk: s?.petunjuk ?? null,
    nama_tera: s?.namaTera ?? null,
    disambung_pada: s?.disambungPada.toISOString() ?? null,
    terakhir_sukses: s?.terakhirSukses?.toISOString() ?? null,
    galat: s?.galat ?? null,
    antrean: {
      menunggu: jumlah("menunggu"),
      dibukukan: jumlah("terkirim", false),
      ditahan: jumlah("terkirim", true),
      ditolak: jumlah("ditolak"),
    },
  };
}

export const teraRoutes = new Hono<AppEnv>()
  .use("*", requireRole("owner"))
  .get("/", async (c) => c.json(await status(c.get("auth").company_id!)))
  .put("/", zValidator("json", SambungBody), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    const { kunci } = c.req.valid("json");
    if (!teraTersedia()) {
      throw new HTTPException(503, { message: "Integrasi TeraKuntansi belum disiapkan di server ini." });
    }
    if (!POLA_KUNCI.test(kunci)) {
      throw new HTTPException(400, { message: "Kunci sambungan tidak dikenali. Salin ulang dari TeraKuntansi." });
    }
    // Kunci dibuktikan dulu ke TeraKuntansi — yang salah/dicabut tak tersimpan.
    let cek;
    try {
      cek = await panggilTera(kunci, "/api/kasir/v1/sambungan");
    } catch (e) {
      if (e instanceof HTTPException) throw e;
      throw new HTTPException(502, { message: "TeraKuntansi belum dapat dihubungi. Coba lagi sebentar." });
    }
    if (cek.status === 401 || cek.status === 403) {
      throw new HTTPException(400, { message: "Kunci sambungan ditolak TeraKuntansi. Buat kunci baru di sana." });
    }
    const info = balasanSambungan.safeParse(cek.isi);
    if (cek.status !== 200 || !info.success) {
      throw new HTTPException(502, {
        message: pesanGalat(cek.isi) || "TeraKuntansi membalas dengan bentuk yang tidak dikenal.",
      });
    }
    const nilai = {
      kunci: segelKunci(companyId, kunci),
      petunjuk: petunjukKunci(kunci),
      namaTera: info.data.company_name,
      disambungOleh: auth.sub,
      disambungPada: new Date(),
      terakhirSukses: null,
      galat: null,
      galatPada: null,
    };
    await db.transaction(async (tx) => {
      await tx
        .insert(sambunganTera)
        .values({ companyId, ...nilai })
        .onConflictDoUpdate({ target: sambunganTera.companyId, set: nilai });
      // Yang tertahan karena kunci lama boleh langsung dicoba dengan kunci baru.
      await tx
        .update(antreanTera)
        .set({ cobaLagi: new Date() })
        .where(and(eq(antreanTera.companyId, companyId), eq(antreanTera.status, "menunggu")));
    });
    const hasil: SambunganTeraDto = {
      ...(await status(companyId)),
      siap: info.data.ready,
      belum_dipetakan: info.data.missing,
    };
    return c.json(hasil);
  })
  .delete("/", async (c) => {
    const companyId = c.get("auth").company_id!;
    const dibuang = await db.transaction(async (tx) => {
      const [s] = await tx
        .delete(sambunganTera)
        .where(eq(sambunganTera.companyId, companyId))
        .returning({ companyId: sambunganTera.companyId });
      if (!s) return null;
      // Kejadian yang belum terkirim tak punya tujuan lagi. Riwayat yang sudah
      // terkirim/ditolak dibiarkan sebagai jejak.
      const hapus = await tx
        .delete(antreanTera)
        .where(and(eq(antreanTera.companyId, companyId), eq(antreanTera.status, "menunggu")))
        .returning({ id: antreanTera.id });
      return hapus.length;
    });
    if (dibuang === null) throw new HTTPException(404, { message: "Belum tersambung" });
    const hasil: PutusTeraDto = { ok: true, kejadian_dibuang: dibuang };
    return c.json(hasil);
  })
  .get("/kejadian", zValidator("query", DaftarQuery), async (c) => {
    const companyId = c.get("auth").company_id!;
    const { status: st } = c.req.valid("query");
    const ditahan = sql`COALESCE(${antreanTera.balasan}->>'status' = 'held', false)`;
    const saring =
      st === "ditahan" ? and(eq(antreanTera.status, "terkirim"), ditahan)
      : st ? eq(antreanTera.status, st)
      : undefined;
    const rows = await db
      .select({
        id: antreanTera.id,
        jenis: antreanTera.jenis,
        status: antreanTera.status,
        nomor: sql<string>`${antreanTera.isi}->>'receipt_number'`,
        total: sql<string>`${antreanTera.isi}->'delta'->>'total'`,
        galat: antreanTera.galat,
        balasan: antreanTera.balasan,
        percobaan: antreanTera.percobaan,
        dibuat: antreanTera.dibuat,
        terkirim: antreanTera.terkirim,
      })
      .from(antreanTera)
      .where(and(eq(antreanTera.companyId, companyId), saring))
      .orderBy(desc(antreanTera.dibuat), desc(antreanTera.urutan), desc(antreanTera.id))
      .limit(BATAS_DAFTAR + 1);
    return c.json(
      potongLarik(c, rows, BATAS_DAFTAR).map((r): KejadianTeraDto => ({
        id: r.id,
        jenis: r.jenis,
        status: r.status === "terkirim" && r.balasan?.status === "held" ? "ditahan" : r.status,
        nomor: r.nomor,
        total: Number(r.total),
        keterangan: r.galat ?? r.balasan?.alasan ?? null,
        jurnal: r.balasan?.jurnal ?? null,
        percobaan: r.percobaan,
        dibuat: r.dibuat.toISOString(),
        terkirim: r.terkirim?.toISOString() ?? null,
      })),
    );
  })
  // Pemilik baru saja membereskan penyebabnya di TeraKuntansi dan tak mau
  // menunggu pemeriksaan berkala: yang ditahan ditanyakan lagi sekarang.
  .post("/kejadian/periksa-ditahan", async (c) => {
    const companyId = c.get("auth").company_id!;
    const rows = await db
      .update(antreanTera)
      .set({ cobaLagi: new Date() })
      .where(and(eq(antreanTera.companyId, companyId), masihDitahan))
      .returning({ id: antreanTera.id });
    return c.json({ ok: true, diperiksa: rows.length });
  })
  // Kejadian yang ditolak dikirim ulang sesudah penyebabnya dibereskan di
  // TeraKuntansi. Id kejadiannya TETAP, jadi tak mungkin terbukukan dua kali.
  .post("/kejadian/:id/ulang", async (c) => {
    const companyId = c.get("auth").company_id!;
    const id = c.req.param("id");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HTTPException(404, { message: "Kejadian tidak ditemukan" });
    const [row] = await db
      .update(antreanTera)
      .set({ status: "menunggu", cobaLagi: new Date(), percobaan: 0, galat: null })
      .where(and(eq(antreanTera.id, id), eq(antreanTera.companyId, companyId), eq(antreanTera.status, "ditolak")))
      .returning({ id: antreanTera.id });
    if (!row) throw new HTTPException(404, { message: "Kejadian tidak ditemukan" });
    return c.json({ ok: true });
  });
