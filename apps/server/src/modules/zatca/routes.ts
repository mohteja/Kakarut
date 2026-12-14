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
 *
 * Pembaruan sertifikat unit yang SUDAH aktif (sertifikat hampir habis,
 * kedaluwarsa, atau kredensialnya ditolak ZATCA):
 *   3. POST /zatca/unit/:branchId/perbarui { otp }
 *        Kunci penanda BARU dibuat di server → pendaftaran penuh yang sama
 *        (OTP → kepatuhan → tiga contoh → produksi) atas kunci baru itu →
 *        kunci + sertifikat + rahasia unit ditukar SEKALIGUS. Sampai detik
 *        penukaran, unit tetap menerbitkan faktur dengan kunci lamanya; ICV dan
 *        rantai hash-nya berlanjut, arsipnya tak tersentuh.
 *      Ini BUKAN titik "renew" ZATCA (PATCH /production/csids): titik itu
 *      menuntut kredensial lama masih diterima, padahal yang paling perlu
 *      dipulihkan justru unit yang kredensialnya sudah ditolak.
 */
import { and, count, desc, eq, gt } from "drizzle-orm";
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
import { SEWA_MS } from "./lapor";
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
const OtpBody = z.object({ otp: z.string().trim().regex(/^\d{6}$/, "OTP harus 6 angka") }).strict();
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

function isiCsr(penjual: BarisUnit["penjual"], cabang: string, idUnit: string): IsiCsr {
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

type BarisUnit = typeof zatcaUnit.$inferSelect;

function wajibVat(perusahaan: { pb1Enabled: boolean; pb1Rate: number }) {
  if (!perusahaan.pb1Enabled || !(perusahaan.pb1Rate > 0)) {
    throw new HTTPException(409, { message: "Nyalakan VAT di Pengaturan sebelum mendaftarkan unit ke ZATCA." });
  }
}

/**
 * Pendaftaran SATU kunci ke ZATCA: OTP + CSR → sertifikat kepatuhan → TIGA
 * dokumen contoh bertanda kunci itu → sertifikat produksi. Dipakai aktivasi
 * (kunci unit draf) dan pembaruan sertifikat (kunci baru bagi unit aktif).
 *
 * Kunci dan sertifikat unit TIDAK disentuh di sini — pemanggilnya yang
 * memasang hasilnya, bersyarat. Yang ditulis hanya ujung rantai (ICV + hash):
 * tiap dokumen contoh memakai satu nomor urut unit.
 */
async function daftarkanKeZatca(p: {
  companyId: string;
  /** baris unit seperti dibaca pemanggil; berubah di tengah jalan = berhenti */
  unit: BarisUnit;
  perusahaan: { timezone: string; pb1Rate: number };
  otp: string;
  /** kunci yang didaftarkan dan CSR-nya */
  kunciPem: string;
  csrPem: string;
}): Promise<{ token: string; rahasia: string; berlakuSampai: Date }> {
  const { companyId, unit, perusahaan } = p;
  const gagal = async (pesan: string, kode: 400 | 502 = 400): Promise<never> => {
    // Hanya unit yang MASIH draf mencatat kegagalan pendaftarannya. Unit aktif
    // sedang berjualan dengan sertifikat lamanya dan `galat`-nya milik pelapor
    // (kredensial ditolak): percobaan pembaruan yang gagal tak boleh menimpanya.
    if (unit.status === "draf") {
      await db
        .update(zatcaUnit)
        .set({ galat: pesan, galatPada: new Date() })
        .where(and(eq(zatcaUnit.id, unit.id), eq(zatcaUnit.companyId, companyId), eq(zatcaUnit.status, "draf")));
    }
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
  const b1 = await panggil("/compliance", { csr: Buffer.from(p.csrPem, "utf8").toString("base64") }, { otp: p.otp });
  if (terganggu(b1)) return gagal(`ZATCA sedang terganggu (status ${b1.status}). Coba lagi dengan OTP baru.`, 502);
  const kepatuhan = bacaCsid(b1);
  if (!kepatuhan) return gagal(`ZATCA menolak pendaftaran: ${ringkasGalat(b1) || `status ${b1.status}`}`);
  let sertKepatuhan: ReturnType<typeof bacaSertifikat>;
  try {
    sertKepatuhan = bacaSertifikat(kepatuhan.token);
  } catch {
    return gagal("Sertifikat kepatuhan dari ZATCA tidak terbaca.", 502);
  }
  // Sertifikat harus atas kunci yang didaftarkan. Diperiksa di sini supaya
  // pesannya jelas — bukan muncul sebagai "dokumen contoh tak dapat disusun".
  if (!sertKepatuhan.spki.equals(spkiDari(kunciPrivat(p.kunciPem)))) {
    return gagal("Sertifikat kepatuhan dari ZATCA bukan untuk kunci unit ini.", 502);
  }
  const kredKepatuhan: KredZatca = { token: kepatuhan.token, rahasia: kepatuhan.rahasia };

  // 2. Tiga dokumen contoh, melanjutkan rantai unit (ICV tak pernah mundur).
  const kini = new Date();
  let nomorFaktur = "";
  for (const contoh of CONTOH) {
    // Nomor diambil dari rantai HIDUP dengan baris unit terkunci — kunci baris
    // yang sama dengan yang dipegang penerbit faktur (`terbit.ts`). Unit aktif
    // tetap berjualan selama sertifikatnya diperbarui: fakturnya dan dokumen
    // contoh ini bergiliran di satu rantai dan tak pernah berbagi nomor.
    // Nomor itu TERPAKAI begitu dokumennya ditandatangani — disimpan sebelum
    // dikirim, supaya percobaan yang gagal di tengah tak mengulang ICV.
    const maju = await db.transaction(async (tx) => {
      const [ujung] = await tx
        .select({ icv: zatcaUnit.icv, hashTerakhir: zatcaUnit.hashTerakhir })
        .from(zatcaUnit)
        .where(
          and(
            eq(zatcaUnit.id, unit.id),
            eq(zatcaUnit.companyId, companyId),
            eq(zatcaUnit.status, unit.status),
            eq(zatcaUnit.kunci, unit.kunci),
          ),
        )
        .for("update");
      if (!ujung) return "berubah" as const;
      const icv = ujung.icv + 1;
      const nomor = `${contoh.awalan}-${icv}`;
      const isi: IsiDokumen = {
        jenis: contoh.jenis,
        nomor,
        uuid: randomUUID(),
        tanggal: tanggalDi(perusahaan.timezone, kini),
        jam: jamDi(perusahaan.timezone, kini),
        icv,
        pih: ujung.hashTerakhir,
        penjual: penjualDari(unit.penjual),
        baris: [{ nama: "Sample item", qty: 2, hargaSatuan: 10, jumlah: 20 }],
        potongan: 0,
        biaya: 0,
        tarifVat: perusahaan.pb1Rate,
        kodeBayar: "10",
        acuan: contoh.jenis === "faktur" ? undefined : { nomor: nomorFaktur || nomor, alasan: "Compliance sample" },
      };
      let bertanda: ReturnType<typeof tandaTanganiDokumen>;
      try {
        bertanda = tandaTanganiDokumen(
          susunDokumen(isi),
          { namaPenjual: isi.penjual.nama, nomorVat: isi.penjual.nomorVat, tanggal: isi.tanggal, jam: isi.jam },
          { kunciPrivatPem: p.kunciPem, sertifikat: sertKepatuhan },
          kini,
        );
      } catch (e) {
        // `gagal` menulis ke baris unit yang sedang dikunci transaksi ini —
        // sebabnya dibawa keluar dulu, baru dicatat sesudah kuncinya lepas.
        return { galat: alasanZatca(e) };
      }
      await tx
        .update(zatcaUnit)
        .set({ icv, hashTerakhir: bertanda.hash })
        .where(and(eq(zatcaUnit.id, unit.id), eq(zatcaUnit.companyId, companyId)));
      return { isi, bertanda };
    });
    if (maju === "berubah") {
      throw new HTTPException(409, { message: "Unit ini berubah selama pendaftaran ke ZATCA. Muat ulang halaman ini, lalu ulangi dengan OTP baru." });
    }
    if ("galat" in maju) return gagal(`Dokumen contoh tidak dapat disusun: ${maju.galat}`);
    if (contoh.jenis === "faktur") nomorFaktur = maju.isi.nomor;
    const b2 = await panggil(
      "/compliance/invoices",
      { invoiceHash: maju.bertanda.hash, uuid: maju.isi.uuid, invoice: Buffer.from(maju.bertanda.xml, "utf8").toString("base64") },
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
  let sertProduksi: ReturnType<typeof bacaSertifikat>;
  try {
    sertProduksi = bacaSertifikat(produksi.token);
  } catch {
    return gagal("Sertifikat produksi dari ZATCA tidak terbaca.", 502);
  }
  // Sertifikat harus untuk kunci yang didaftarkan — kalau tidak, tiap faktur akan gagal ditandatangani.
  if (!sertProduksi.spki.equals(sertKepatuhan.spki)) return gagal("Sertifikat produksi bukan untuk kunci unit ini.", 502);
  return { token: produksi.token, rahasia: produksi.rahasia, berlakuSampai: sertProduksi.berlakuSampai };
}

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

  .post("/unit/:branchId/aktifkan", zValidator("json", OtpBody), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    wajibTersedia();
    const perusahaan = await perusahaanSaudi(companyId);
    const cabang = await cabangMilik(companyId, c.req.param("branchId"));
    const { otp } = c.req.valid("json");
    wajibVat(perusahaan);
    const [unit] = await db
      .select()
      .from(zatcaUnit)
      .where(and(eq(zatcaUnit.branchId, cabang.id), eq(zatcaUnit.companyId, companyId)));
    if (!unit) throw new HTTPException(404, { message: "Isi data penjual cabang ini dulu." });
    if (unit.status === "aktif") throw new HTTPException(409, { message: "Unit cabang ini sudah aktif." });

    const produksi = await daftarkanKeZatca({
      companyId,
      unit,
      perusahaan,
      otp,
      kunciPem: bukaZatca(companyId, cabang.id, "kunci", unit.kunci),
      csrPem: unit.csr,
    });

    // Sertifikat ini untuk kunci yang dibaca di AWAL aktivasi. Bila data
    // penjual (dan kuncinya) diganti selagi aktivasi berjalan, sertifikatnya
    // tak boleh ditempelkan ke kunci yang baru — unitnya tetap draf.
    const [jadi] = await db
      .update(zatcaUnit)
      .set({
        status: "aktif",
        sertifikat: produksi.token,
        rahasia: segelZatca(companyId, cabang.id, "rahasia", produksi.rahasia),
        sertifikatSampai: produksi.berlakuSampai,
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

  // Sertifikat baru bagi unit yang SUDAH aktif. Kunci penandanya ikut baru:
  // kunci lama tak pernah didaftarkan dua kali, dan sertifikat yang dicabut
  // ZATCA tak meninggalkan kunci yang masih dipakai.
  .post("/unit/:branchId/perbarui", zValidator("json", OtpBody), async (c) => {
    const auth = c.get("auth");
    const companyId = auth.company_id!;
    wajibTersedia();
    const perusahaan = await perusahaanSaudi(companyId);
    const cabang = await cabangMilik(companyId, c.req.param("branchId"));
    const { otp } = c.req.valid("json");
    wajibVat(perusahaan);
    const [unit] = await db
      .select()
      .from(zatcaUnit)
      .where(and(eq(zatcaUnit.branchId, cabang.id), eq(zatcaUnit.companyId, companyId)));
    if (unit?.status !== "aktif") {
      throw new HTTPException(409, { message: "Unit cabang ini belum aktif. Aktifkan dulu dengan OTP." });
    }
    // Data penjualnya TETAP (terikat pada arsip yang sudah terbit) dan serial
    // unitnya sama: bagi ZATCA ini unit yang sama dengan kunci baru.
    const isi = isiCsr(unit.penjual, cabang.nama, unit.id);
    const salah = salahCsr(isi);
    if (salah.length) throw new HTTPException(409, { message: `Permintaan sertifikat tidak dapat disusun: ${salah.join("; ")}` });
    const kunci = buatKunciPrivatPem();
    const csr = buatCsr(isi, kunci).pem;

    const produksi = await daftarkanKeZatca({ companyId, unit, perusahaan, otp, kunciPem: kunci, csrPem: csr });

    // Kunci, sertifikat, dan rahasia ditukar dalam SATU pernyataan: penerbit
    // faktur membaca ketiganya di bawah kunci baris yang sama, jadi tak ada
    // faktur yang ditandatangani kunci baru dengan sertifikat lama atau
    // sebaliknya. Syarat `kunci` = yang dibaca di awal: dua pembaruan serentak
    // tak bisa saling menimpa — yang kalah berhenti dan sertifikatnya dibuang.
    const jadi = await db.transaction(async (tx) => {
      const [ditukar] = await tx
        .update(zatcaUnit)
        .set({
          lingkungan: env.ZATCA_LINGKUNGAN,
          kunci: segelZatca(companyId, cabang.id, "kunci", kunci),
          csr,
          sertifikat: produksi.token,
          rahasia: segelZatca(companyId, cabang.id, "rahasia", produksi.rahasia),
          sertifikatSampai: produksi.berlakuSampai,
          galat: null,
          galatPada: null,
        })
        .where(
          and(
            eq(zatcaUnit.id, unit.id),
            eq(zatcaUnit.companyId, companyId),
            eq(zatcaUnit.status, "aktif"),
            eq(zatcaUnit.kunci, unit.kunci),
          ),
        )
        .returning({ id: zatcaUnit.id });
      if (!ditukar) return false;
      // Antrean yang ditahan karena kredensial lama ditolak dilepas sekarang —
      // tak perlu menunggu masa tahannya habis. Dokumen yang sedang dipegang
      // pelapor (sewa ≤ SEWA_MS) dibiarkan: mengambilnya berarti kirim ganda.
      await tx
        .update(zatcaDokumen)
        .set({ cobaLagi: new Date() })
        .where(
          and(
            eq(zatcaDokumen.unitId, unit.id),
            eq(zatcaDokumen.companyId, companyId),
            eq(zatcaDokumen.status, "menunggu"),
            gt(zatcaDokumen.cobaLagi, new Date(Date.now() + SEWA_MS)),
          ),
        );
      return true;
    });
    if (!jadi) {
      throw new HTTPException(409, { message: "Sertifikat unit ini baru saja diperbarui di tempat lain. Muat ulang halaman ini." });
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
