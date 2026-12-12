/**
 * Setelan faktur ZATCA — KHUSUS PEMILIK, hanya perusahaan Arab Saudi.
 *
 * Alur pendaftaran satu cabang:
 *   1. PUT  /zatca/unit/:branchId        data hukum penjual → kunci penanda
 *                                         dibuat DI SERVER (tak pernah keluar),
 *                                         CSR disusun. Status: draf.
 *   2. POST /zatca/unit/:branchId/aktifkan { otp }
 *        OTP dari portal Fatoora → sertifikat kepatuhan → TIGA dokumen contoh
 *        (faktur, nota kredit, nota debit) ditandatangani dan diuji ZATCA →
 *        sertifikat produksi. Baru sesudah SEMUA lolos unit jadi aktif.
 *
 * Uji kepatuhan itu sengaja jadi syarat: mesin penanda di server ini baru
 * boleh menerbitkan faktur sungguhan sesudah ZATCA sendiri menerima hasilnya.
 */
import { and, count, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { DokumenZatcaDto, StatusZatcaDto, UnitZatcaDto } from "@kakarut/shared";
import { env } from "../../config/env";
import { db } from "../../db/client";
import { branches, companies, zatcaDokumen, zatcaUnit } from "../../db/schema";
import { potongLarik } from "../../lib/potong";
import { tanggalDi } from "../../lib/time";
import { zValidator } from "../../lib/validator";
import { type AppEnv, requireRole } from "../../middleware/auth";
import { buatCsr, POLA_VAT, salahCsr, serialUnit, type IsiCsr } from "./csr";
import { PIH_AWAL, susunDokumen, type IsiDokumen, type JenisDokumen } from "./dokumen";
import { alasanZatca } from "./galat";
import { bacaCsid, bacaHasilDokumen, bukaZatca, panggilZatca, ringkasGalat, segelZatca, zatcaTersedia, type KredZatca } from "./klien";
import { buatKunciPrivatPem, kunciPrivat, spkiDari } from "./kunci";
import { bacaSertifikat } from "./sertifikat";
import { tandaTanganiDokumen } from "./tanda";
import { jamDi, penjualDari } from "./terbit";

const teks = (maks: number) => z.string().trim().min(1).max(maks);
const PenjualBody = z
  .object({
    nama: teks(200),
    nomorVat: z.string().trim().regex(POLA_VAT, "Nomor VAT harus 15 angka, diawali dan diakhiri 3"),
    crn: z.string().trim().regex(/^[A-Za-z0-9]{1,30}$/, "Nomor registrasi dagang hanya huruf dan angka"),
    bidangUsaha: teks(100),
    jalan: teks(200),
    noBangunan: z.string().trim().regex(/^\d{4}$/, "Nomor bangunan harus 4 angka"),
    distrik: teks(100),
    kota: teks(100),
    kodePos: z.string().trim().regex(/^\d{5}$/, "Kode pos harus 5 angka"),
    noTambahan: z.string().trim().regex(/^\d{4}$/, "Nomor tambahan harus 4 angka").optional(),
  })
  .strict();
const AktifkanBody = z.object({ otp: z.string().trim().regex(/^\d{6}$/, "OTP harus 6 angka") }).strict();
const DaftarQuery = z.object({
  status: z.enum(["menunggu", "dilaporkan", "ditolak"]).optional(),
  branch_id: z.string().uuid().optional(),
});
const BATAS_DAFTAR = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function perusahaanSaudi(companyId: string) {
  const [c] = await db
    .select({ negara: companies.negara, timezone: companies.timezone, pb1Enabled: companies.pb1Enabled, pb1Rate: companies.pb1Rate })
    .from(companies)
    .where(eq(companies.id, companyId));
  if (c?.negara !== "SA") throw new HTTPException(409, { message: "Faktur ZATCA hanya untuk perusahaan Arab Saudi." });
  return c;
}

async function cabangMilik(companyId: string, branchId: string) {
  if (!UUID.test(branchId)) throw new HTTPException(404, { message: "Cabang tidak ditemukan" });
  const [b] = await db
    .select({ id: branches.id, nama: branches.nama })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.companyId, companyId)));
  if (!b) throw new HTTPException(404, { message: "Cabang tidak ditemukan" });
  return b;
}

function wajibTersedia() {
  if (!zatcaTersedia()) throw new HTTPException(503, { message: "Faktur ZATCA belum disiapkan di server ini." });
}

async function status(companyId: string): Promise<StatusZatcaDto> {
  const [c] = await db.select({ negara: companies.negara }).from(companies).where(eq(companies.id, companyId));
  const cabang = await db
    .select({ id: branches.id, nama: branches.nama })
    .from(branches)
    .where(eq(branches.companyId, companyId))
    .orderBy(branches.nama, branches.id);
  const unit = await db
    .select({
      branchId: zatcaUnit.branchId,
      status: zatcaUnit.status,
      penjual: zatcaUnit.penjual,
      icv: zatcaUnit.icv,
      sertifikatSampai: zatcaUnit.sertifikatSampai,
      galat: zatcaUnit.galat,
    })
    .from(zatcaUnit)
    .where(eq(zatcaUnit.companyId, companyId));
  const hitung = await db
    .select({ branchId: zatcaDokumen.branchId, status: zatcaDokumen.status, n: count() })
    .from(zatcaDokumen)
    .where(eq(zatcaDokumen.companyId, companyId))
    .groupBy(zatcaDokumen.branchId, zatcaDokumen.status);
  const jumlah = (branchId: string, st: string) => hitung.find((h) => h.branchId === branchId && h.status === st)?.n ?? 0;
  return {
    tersedia: zatcaTersedia(),
    lingkungan: env.ZATCA_LINGKUNGAN,
    berlaku: c?.negara === "SA",
    unit: cabang.map((b): UnitZatcaDto => {
      const u = unit.find((x) => x.branchId === b.id);
      return {
        branch_id: b.id,
        cabang: b.nama,
        status: u?.status ?? null,
        penjual: u?.penjual ?? null,
        icv: u?.icv ?? 0,
        sertifikat_sampai: u?.sertifikatSampai?.toISOString() ?? null,
        galat: u?.galat ?? null,
        dokumen: { menunggu: jumlah(b.id, "menunggu"), dilaporkan: jumlah(b.id, "dilaporkan"), ditolak: jumlah(b.id, "ditolak") },
      };
    }),
  };
}

function isiCsr(penjual: z.infer<typeof PenjualBody>, cabang: string, idUnit: string): IsiCsr {
  return {
    lingkungan: env.ZATCA_LINGKUNGAN,
    namaUnit: `TeraKasir-${idUnit.slice(0, 8)}`,
    cabang,
    namaWajibPajak: penjual.nama,
    nomorVat: penjual.nomorVat,
    serial: serialUnit("TeraKasir", "1", idUnit),
    // Kasir hanya menerbitkan faktur SEDERHANA (B2C) beserta notanya.
    jenisFaktur: "0100",
    lokasi: `${penjual.noBangunan} ${penjual.jalan}, ${penjual.kota}`,
    bidangUsaha: penjual.bidangUsaha,
  };
}

/** 5xx / 429 = gangguan di sisi ZATCA, bukan penolakan atas isian pemilik. */
const terganggu = (b: { status: number }) => b.status >= 500 || b.status === 429;

const CONTOH: { jenis: JenisDokumen; awalan: string }[] = [
  { jenis: "faktur", awalan: "UJI-F" },
  { jenis: "nota_kredit", awalan: "UJI-K" },
  { jenis: "nota_debit", awalan: "UJI-D" },
];

export const zatcaRoutes = new Hono<AppEnv>()
  .use("*", requireRole("owner"))
  .get("/", async (c) => c.json(await status(c.get("auth").company_id!)))

  // Data penjual → kunci baru + CSR. Unit yang SUDAH aktif tidak bisa diubah
  // begini: sertifikatnya terikat pada data ini.
  .put("/unit/:branchId", zValidator("json", PenjualBody), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    wajibTersedia();
    await perusahaanSaudi(companyId);
    const cabang = await cabangMilik(companyId, c.req.param("branchId"));
    const penjual = c.req.valid("json");
    const [lama] = await db
      .select({ id: zatcaUnit.id, status: zatcaUnit.status })
      .from(zatcaUnit)
      .where(and(eq(zatcaUnit.branchId, cabang.id), eq(zatcaUnit.companyId, companyId)));
    if (lama?.status === "aktif") {
      throw new HTTPException(409, { message: "Unit cabang ini sudah aktif. Data penjualnya terikat pada sertifikat ZATCA." });
    }
    const id = lama?.id ?? randomUUID();
    const isi = isiCsr(penjual, cabang.nama, id);
    const salah = salahCsr(isi);
    if (salah.length) throw new HTTPException(400, { message: salah.join("; ") });
    const kunci = buatKunciPrivatPem();
    const nilai = {
      lingkungan: env.ZATCA_LINGKUNGAN,
      penjual,
      kunci: segelZatca(companyId, cabang.id, "kunci", kunci),
      csr: buatCsr(isi, kunci).pem,
      galat: null,
      galatPada: null,
    };
    // Kunci hanya boleh diganti selama unitnya MASIH draf saat ditulis — bukan
    // saat dibaca di atas. Tanpa syarat ini, aktivasi yang selesai di antara
    // keduanya meninggalkan unit aktif yang sertifikatnya untuk kunci lama:
    // tiap faktur gagal ditandatangani dan kasir cabang itu berhenti.
    const tersimpan = lama
      ? await db
          .update(zatcaUnit)
          .set(nilai)
          .where(and(eq(zatcaUnit.id, lama.id), eq(zatcaUnit.companyId, companyId), eq(zatcaUnit.status, "draf")))
          .returning({ id: zatcaUnit.id })
      : await db
          .insert(zatcaUnit)
          .values({ id, companyId, branchId: cabang.id, hashTerakhir: PIH_AWAL, ...nilai })
          .onConflictDoNothing({ target: zatcaUnit.branchId })
          .returning({ id: zatcaUnit.id });
    if (!tersimpan.length) {
      throw new HTTPException(409, { message: "Unit cabang ini baru saja diubah atau diaktifkan di tempat lain. Muat ulang halaman ini." });
    }
    return c.json(await status(companyId));
  })

  .delete("/unit/:branchId", async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    const cabang = await cabangMilik(companyId, c.req.param("branchId"));
    // Hanya draf: unit aktif memegang rantai dan arsip fiskal yang tak boleh hilang.
    const [row] = await db
      .delete(zatcaUnit)
      .where(and(eq(zatcaUnit.branchId, cabang.id), eq(zatcaUnit.companyId, companyId), eq(zatcaUnit.status, "draf")))
      .returning({ id: zatcaUnit.id });
    if (!row) throw new HTTPException(404, { message: "Tidak ada unit draf di cabang ini" });
    return c.json({ ok: true });
  })

  .post("/unit/:branchId/aktifkan", zValidator("json", AktifkanBody), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    wajibTersedia();
    const perusahaan = await perusahaanSaudi(companyId);
    const cabang = await cabangMilik(companyId, c.req.param("branchId"));
    const { otp } = c.req.valid("json");
    if (!perusahaan.pb1Enabled || !(perusahaan.pb1Rate > 0)) {
      throw new HTTPException(409, { message: "Nyalakan VAT di Pengaturan sebelum mengaktifkan faktur ZATCA." });
    }
    const [unit] = await db
      .select()
      .from(zatcaUnit)
      .where(and(eq(zatcaUnit.branchId, cabang.id), eq(zatcaUnit.companyId, companyId)));
    if (!unit) throw new HTTPException(404, { message: "Isi data penjual cabang ini dulu." });
    if (unit.status === "aktif") throw new HTTPException(409, { message: "Unit cabang ini sudah aktif." });

    const gagal = async (pesan: string, kode: 400 | 502 = 400): Promise<never> => {
      await db
        .update(zatcaUnit)
        .set({ galat: pesan, galatPada: new Date() })
        .where(and(eq(zatcaUnit.id, unit.id), eq(zatcaUnit.companyId, companyId)));
      throw new HTTPException(kode, { message: pesan });
    };
    const panggil = async (...a: Parameters<typeof panggilZatca>) => {
      try {
        return await panggilZatca(...a);
      } catch (e) {
        if (e instanceof HTTPException) throw e;
        return gagal("ZATCA belum dapat dihubungi. Coba lagi dengan OTP baru.", 502);
      }
    };

    // 1. OTP + CSR → sertifikat kepatuhan.
    const b1 = await panggil("/compliance", { csr: Buffer.from(unit.csr, "utf8").toString("base64") }, { otp });
    if (terganggu(b1)) return gagal(`ZATCA sedang terganggu (status ${b1.status}). Coba lagi dengan OTP baru.`, 502);
    const kepatuhan = bacaCsid(b1);
    if (!kepatuhan) return gagal(`ZATCA menolak pendaftaran: ${ringkasGalat(b1) || `status ${b1.status}`}`);
    const kunciPem = bukaZatca(companyId, cabang.id, "kunci", unit.kunci);
    let sertKepatuhan;
    try {
      sertKepatuhan = bacaSertifikat(kepatuhan.token);
    } catch {
      return gagal("Sertifikat kepatuhan dari ZATCA tidak terbaca.", 502);
    }
    // Sertifikat harus atas kunci unit INI. Diperiksa di sini supaya pesannya
    // jelas — bukan muncul sebagai "dokumen contoh tak dapat disusun".
    if (!sertKepatuhan.spki.equals(spkiDari(kunciPrivat(kunciPem)))) {
      return gagal("Sertifikat kepatuhan dari ZATCA bukan untuk kunci unit ini.", 502);
    }
    const kredKepatuhan: KredZatca = { token: kepatuhan.token, rahasia: kepatuhan.rahasia };

    // 2. Tiga dokumen contoh, melanjutkan rantai unit (ICV tak pernah mundur).
    let icv = unit.icv;
    let pih = unit.hashTerakhir;
    const kini = new Date();
    for (const contoh of CONTOH) {
      icv += 1;
      const isi: IsiDokumen = {
        jenis: contoh.jenis,
        nomor: `${contoh.awalan}-${icv}`,
        uuid: randomUUID(),
        tanggal: tanggalDi(perusahaan.timezone, kini),
        jam: jamDi(perusahaan.timezone, kini),
        icv,
        pih,
        penjual: penjualDari(unit.penjual),
        baris: [{ nama: "Sample item", qty: 2, hargaSatuan: 10, jumlah: 20 }],
        potongan: 0,
        biaya: 0,
        tarifVat: perusahaan.pb1Rate,
        kodeBayar: "10",
        acuan: contoh.jenis === "faktur" ? undefined : { nomor: `UJI-F-${unit.icv + 1}`, alasan: "Compliance sample" },
      };
      let bertanda;
      try {
        bertanda = tandaTanganiDokumen(
          susunDokumen(isi),
          { namaPenjual: isi.penjual.nama, nomorVat: isi.penjual.nomorVat, tanggal: isi.tanggal, jam: isi.jam },
          { kunciPrivatPem: kunciPem, sertifikat: sertKepatuhan },
          kini,
        );
      } catch (e) {
        return gagal(`Dokumen contoh tidak dapat disusun: ${alasanZatca(e)}`);
      }
      // Nomor ini TERPAKAI begitu dokumennya ditandatangani — dicatat sebelum
      // dikirim, supaya aktivasi yang gagal di tengah tak mengulang ICV yang
      // sama pada percobaan berikutnya.
      pih = bertanda.hash;
      // `icv = icv − 1` di syaratnya: dua aktivasi serentak tak bisa memakai
      // nomor yang sama — yang kalah berhenti di sini.
      const [maju] = await db
        .update(zatcaUnit)
        .set({ icv, hashTerakhir: pih })
        .where(and(eq(zatcaUnit.id, unit.id), eq(zatcaUnit.companyId, companyId), eq(zatcaUnit.status, "draf"), eq(zatcaUnit.icv, icv - 1)))
        .returning({ id: zatcaUnit.id });
      if (!maju) throw new HTTPException(409, { message: "Aktivasi unit ini sedang berjalan di tempat lain. Tunggu sebentar lalu muat ulang." });
      const b2 = await panggil(
        "/compliance/invoices",
        { invoiceHash: bertanda.hash, uuid: isi.uuid, invoice: Buffer.from(bertanda.xml, "utf8").toString("base64") },
        { kred: kredKepatuhan },
      );
      if (terganggu(b2)) return gagal(`ZATCA sedang terganggu (status ${b2.status}). Coba lagi dengan OTP baru.`, 502);
      if (!bacaHasilDokumen(b2).diterima) {
        return gagal(`Uji kepatuhan ZATCA gagal (${contoh.jenis.replace("_", " ")}): ${ringkasGalat(b2) || `status ${b2.status}`}`);
      }
    }

    // 3. Sertifikat produksi.
    const b3 = await panggil("/production/csids", { compliance_request_id: kepatuhan.idPermintaan }, { kred: kredKepatuhan });
    if (terganggu(b3)) return gagal(`ZATCA sedang terganggu (status ${b3.status}). Coba lagi dengan OTP baru.`, 502);
    const produksi = bacaCsid(b3);
    if (!produksi) return gagal(`ZATCA belum menerbitkan sertifikat produksi: ${ringkasGalat(b3) || `status ${b3.status}`}`);
    let sertProduksi;
    try {
      sertProduksi = bacaSertifikat(produksi.token);
    } catch {
      return gagal("Sertifikat produksi dari ZATCA tidak terbaca.", 502);
    }
    // Sertifikat harus untuk kunci unit INI — kalau tidak, tiap faktur akan gagal ditandatangani.
    if (!sertProduksi.spki.equals(sertKepatuhan.spki)) return gagal("Sertifikat produksi bukan untuk kunci unit ini.", 502);

    // Sertifikat ini untuk kunci yang dibaca di AWAL aktivasi. Bila data
    // penjual (dan kuncinya) diganti selagi aktivasi berjalan, sertifikatnya
    // tak boleh ditempelkan ke kunci yang baru — unitnya tetap draf.
    const [jadi] = await db
      .update(zatcaUnit)
      .set({
        status: "aktif",
        sertifikat: produksi.token,
        rahasia: segelZatca(companyId, cabang.id, "rahasia", produksi.rahasia),
        sertifikatSampai: sertProduksi.berlakuSampai,
        galat: null,
        galatPada: null,
        diaktifkanPada: new Date(),
      })
      .where(
        and(
          eq(zatcaUnit.id, unit.id),
          eq(zatcaUnit.companyId, companyId),
          eq(zatcaUnit.status, "draf"),
          eq(zatcaUnit.kunci, unit.kunci),
        ),
      )
      .returning({ id: zatcaUnit.id });
    if (!jadi) {
      throw new HTTPException(409, { message: "Data unit ini berubah selama aktivasi. Periksa datanya, lalu ulangi dengan OTP baru." });
    }
    return c.json(await status(companyId));
  })

  .get("/dokumen", zValidator("query", DaftarQuery), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    const q = c.req.valid("query");
    const rows = await db
      .select({
        id: zatcaDokumen.id,
        branchId: zatcaDokumen.branchId,
        jenis: zatcaDokumen.jenis,
        nomor: zatcaDokumen.nomor,
        icv: zatcaDokumen.icv,
        total: zatcaDokumen.total,
        vat: zatcaDokumen.vat,
        status: zatcaDokumen.status,
        galat: zatcaDokumen.galat,
        catatan: zatcaDokumen.catatan,
        percobaan: zatcaDokumen.percobaan,
        terbit: zatcaDokumen.terbit,
        dilaporkan: zatcaDokumen.dilaporkan,
      })
      .from(zatcaDokumen)
      .where(
        and(
          eq(zatcaDokumen.companyId, companyId),
          q.status ? eq(zatcaDokumen.status, q.status) : undefined,
          q.branch_id ? eq(zatcaDokumen.branchId, q.branch_id) : undefined,
        ),
      )
      .orderBy(desc(zatcaDokumen.terbit), desc(zatcaDokumen.icv), desc(zatcaDokumen.id))
      .limit(BATAS_DAFTAR + 1);
    return c.json(
      potongLarik(c, rows, BATAS_DAFTAR).map((r): DokumenZatcaDto => ({
        id: r.id,
        branch_id: r.branchId,
        jenis: r.jenis,
        nomor: r.nomor,
        icv: r.icv,
        total: r.total,
        vat: r.vat,
        status: r.status,
        keterangan: r.galat,
        catatan: r.catatan ?? [],
        percobaan: r.percobaan,
        terbit: r.terbit.toISOString(),
        dilaporkan: r.dilaporkan?.toISOString() ?? null,
      })),
    );
  })

  // XML bertanda sebuah dokumen — arsip yang wajib bisa ditunjukkan saat diperiksa.
  .get("/dokumen/:id/xml", async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    const id = c.req.param("id");
    if (!UUID.test(id)) throw new HTTPException(404, { message: "Dokumen tidak ditemukan" });
    const [row] = await db
      .select({ xml: zatcaDokumen.xml, nomor: zatcaDokumen.nomor })
      .from(zatcaDokumen)
      .where(and(eq(zatcaDokumen.id, id), eq(zatcaDokumen.companyId, companyId)));
    if (!row) throw new HTTPException(404, { message: "Dokumen tidak ditemukan" });
    return c.body(row.xml, 200, {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${row.nomor.replace(/[^A-Za-z0-9._-]/g, "_")}.xml"`,
      "Cache-Control": "no-store",
    });
  })

  // Dokumen yang ditolak dikirim ulang apa adanya (isinya tak bisa diubah):
  // berguna bila penolakannya berasal dari gangguan di sisi ZATCA.
  .post("/dokumen/:id/ulang", async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    const id = c.req.param("id");
    if (!UUID.test(id)) throw new HTTPException(404, { message: "Dokumen tidak ditemukan" });
    const [row] = await db
      .update(zatcaDokumen)
      .set({ status: "menunggu", cobaLagi: new Date(), percobaan: 0, galat: null })
      .where(and(eq(zatcaDokumen.id, id), eq(zatcaDokumen.companyId, companyId), eq(zatcaDokumen.status, "ditolak")))
      .returning({ id: zatcaDokumen.id });
    if (!row) throw new HTTPException(404, { message: "Dokumen tidak ditemukan" });
    return c.json({ ok: true });
  });
