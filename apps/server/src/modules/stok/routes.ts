import { tanggalQuery, zTanggal } from "../../lib/tanggal-query";
import { SEPULUH_TAHUN, zTanggalKejadian } from "../../lib/waktu-kejadian";
import { toleransiBanding, SKALA_QTY_STOK_KOLOM } from "../../lib/batas-angka";
import { randomUUID } from "node:crypto";
import { BATAS_QTY_STOK } from "../../lib/batas-angka";
import { zValidator } from "../../lib/validator";
import { potongLarik } from "../../lib/potong";
import { alias } from "drizzle-orm/pg-core";
import { and, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import {
  clientRefField,
  denganKlaimIdempoten,
  deviceIdField,
} from "../sync/idempoten";
import { z } from "zod";
import { OPNAME_JUMLAH_TIAP_HARI } from "@kakarut/shared";
import type {
  CekHarianRiwayatRow,
  CekHarianPerluRow,
  CekHarianStatusDto,
  OpnameRingkasan,
  OpnameSimpanHasil,
  OpnameSesiStatus,
  StokAwalItem,
  StokAwalTersimpan,
} from "@kakarut/shared";
import { db } from "../../db/client";
import {
  cekStokHarian,
  companies,
  ingredients,
  memberships,
  stockOpnames,
  storageLocationPetugas,
  users,
} from "../../db/schema";
import {
  branchUntukTulis,
  syaratCabang,
  pastikanCabang,
  requireRole,
  resolveBranchId,
  terikatCabang,
  type AppEnv,
} from "../../middleware/auth";
import {
  bolehLihatBiaya,
  hargaPerUnit,
  nilaiBarisOpname,
  ringkasNilaiOpname,
  ringkasNilaiStok,
} from "@kakarut/shared";
import { awalHariDi, tanggalDi } from "../../lib/time";
import { nomorUntukRefs, terbitkanNomor } from "../dokumen/nomor";
import { fifoBahan, hitungSaldoCabang, kartuStok, qtyDiJalan } from "./service";

/**
 * Baris penyesuaian stok yang dikirim ke layar antrean putusan.
 */
const BATAS_PENYESUAIAN = 300;

/**
 * Tiga daftar lain di berkas ini yang dulu dipotong TANPA berkata apa-apa.
 * Angkanya tak berubah; yang berubah, ketiganya kini mengaku lewat header
 * `X-Kakarut-Terpotong` (lihat `lib/potong.ts` — bentuk larik telanjangnya
 * tak boleh berubah jadi objek).
 */
const BATAS_EXP = 300;
const BATAS_OPNAME_SESI = 200;
const BATAS_OPNAME_BARIS = 200;

/**
 * CEK STOK HARIAN (2026-11-11): tanpa jumlah — tiap bahan SESUAI / TIDAK
 * SESUAI dengan catatan sistem. Yang tidak sesuai WAJIB sudah dihitung lewat
 * `POST /stok/opname` (jalur selisih, bukti, & ACC yang sama), dan sesinya
 * dikirim di `opname_session_id`.
 */
const CekHarianBody = z.object({
  branch_id: z.string().uuid().optional(),
  /** dibuat perangkat — kirim ulang dengan sesi yang sama tak menggandakan */
  sesi_id: z.string().uuid(),
  opname_session_id: z.string().uuid().nullish(),
  items: z
    .array(z.object({ ingredient_id: z.string().uuid(), sesuai: z.boolean() }).strict())
    .min(1)
    .max(1000),
}).strict();

const OpnameBody = z.object({
  branch_id: z.string().uuid().optional(),
  catatan: z.string().nullish(),
  /**
   * Idempotensi satu SESI opname (UUID v4 dari perangkat), lewat ledger yang
   * sama dengan penjualan/refund/sync.
   *
   * Tanpa ini, jaringan yang putus SESUDAH server menyimpan tapi SEBELUM
   * balasannya sampai membuat petugas menekan Simpan lagi — dan sesi kedua
   * lahir dengan hitungan yang sama persis. Nilainya memang tak ikut salah
   * (opname adalah baseline MUTLAK, bukan selisih, jadi dua baseline identik
   * mendarat di angka yang sama), tapi riwayatnya jadi dua sesi kembar dan
   * owner harus meng-ACC dua kali untuk satu penghitungan.
   *
   * Sama seperti jalur lain: kosong/absen → diabaikan, jadi klien lama tak
   * berubah perilakunya.
   */
  client_ref: clientRefField,
  device_id: deviceIdField,
  items: z
    .array(
      z.object({
        ingredient_id: z.string().uuid(),
        qty: z.number().min(0).max(BATAS_QTY_STOK),
        /**
         * Bukti foto + alasan selisih dilampirkan LANGSUNG saat pengecekan
         * (bukan lewat langkah klarifikasi terpisah). Hanya dipakai untuk baris
         * yang berselisih; baris cocok mengabaikannya. Foto membuat baris
         * "sudah diklarifikasi" → siap di-ACC owner/admin. Opsional di API demi
         * kompatibilitas (mis. mobile lama); web mewajibkan foto tiap selisih.
         */
        foto_url: z.string().nullish(),
        alasan: z.string().nullish(),
      }),
    )
    .min(1)
    .max(1000),
}).strict();

// Stok Awal (saldo pembuka) = OpnameBody + tanggal berlaku. Berbeda dari opname
// fisik: stok awal itu SATU saldo pembuka per bahan yang terkunci pada tanggal
// tertentu (bukan tumpukan reset di banyak tanggal) — diganti (upsert), bukan
// ditambah. Ubah nilai / tanggal = simpan ulang di tanggal itu.
const StokAwalBody = OpnameBody.omit({ client_ref: true, device_id: true }).extend({
  /**
   * `client_ref`/`device_id` SENGAJA TIDAK diwarisi dari `OpnameBody`.
   *
   * Endpoint ini sudah idempoten SECARA KONSTRUKSI: penulisannya
   * hapus-lalu-sisip atas kunci `(company, branch, session_id IS NULL,
   * ingredient_id)`, jadi kiriman yang sama dua kali mendarat di baris yang
   * sama persis — tak ada sesi kembar yang bisa lahir (sessionId memang null di
   * sini, jadi ia bahkan tak muncul di Riwayat Opname).
   *
   * Mewarisi kuncinya akan membuat skema MENERIMA field yang rutenya abaikan:
   * klien yang mengirimkannya mengira dilindungi padahal tidak, dan diamnya
   * jauh lebih buruk daripada tidak menawarkannya sama sekali. Kalau suatu
   * saat penulisan di sini berubah jadi menambah (bukan mengganti), kuncinya
   * ditambahkan BERSAMA penanganannya — bukan mendahului.
   */
  /** tanggal berlaku saldo pembuka (YYYY-MM-DD, zona perusahaan). Default hari ini. */
  /*
   * Saldo pembuka boleh MUNDUR jauh — onboarding wajar mencatat "stok awal per
   * 1 Januari" — tapi tak boleh MAJU: hitungan stok tak pernah terjadi besok.
   * Dan itu yang terukur rusak: `tanggal: "2099-01-01"` diterima 201, layar
   * Stok melaporkan saldo 500 sementara kartu stok hari yang sama melaporkan
   * 0 — baseline dicari `opname_date < ${dari}` dan tahun 2099 tak pernah
   * cocok. Dua tampilan stok yang sama berselisih seluruh saldonya, diam-diam.
   *
   * Sisi LAMPAU-nya sengaja longgar (sepuluh tahun), dan itu bukan tebakan:
   * `verify-api` sendiri sudah lama menembak saldo pembuka bertanggal
   * **2020-01-01** sebagai jalur yang sah. Yang terukur rusak sisi masa
   * depannya; mengetatkan sisi yang tak rusak hanya akan memutus alur nyata.
   */
  tanggal: zTanggalKejadian(SEPULUH_TAHUN)
    .optional(),
});

/**
 * Status ACC sesi opname dari agregat baris: sesi menunggu ACC bila ada baris
 * berselisih yang masih 'menunggu'; disetujui bila selisih sudah diterapkan;
 * ditolak bila selisih dibuang; cocok bila tak ada selisih sama sekali.
 */
function statusSesi(r: {
  n_menunggu: number;
  n_disetujui: number;
  n_ditolak: number;
}): OpnameSesiStatus {
  if (r.n_menunggu > 0) return "menunggu";
  if (r.n_disetujui > 0) return "disetujui";
  if (r.n_ditolak > 0) return "ditolak";
  return "cocok";
}

/**
 * Harga per satuan kerja untuk menilai selisih opname; null = harga belum
 * diisi (harga beli / isi 0) — "tak diketahui", bukan Rp 0.
 */
function hargaSatuanOpname(hargaBeli: number | null, isi: number | null): number | null {
  const h = Number(hargaBeli ?? 0);
  const i = Number(isi ?? 0);
  return h > 0 && i > 0 ? hargaPerUnit(h, i) : null;
}

/**
 * Batasan petugas: peran terikat cabang (kasir/tim) hanya boleh opname — dan
 * cek harian — bahan di tempat yang terbuka (belum ada petugas) atau tempat
 * yang ditugaskan padanya. Bahan tanpa tempat boleh siapa saja. Owner/admin
 * selalu boleh. HANYA petugas yang masih ANGGOTA AKTIF yang dihitung —
 * penugasan basi tidak boleh mengunci rak diam-diam untuk semua orang.
 */
async function pastikanPetugasBahan(
  auth: { role: string | null; sub: string; company_id: string | null },
  ids: string[],
  infoById: Map<string, { tempat_id: string | null; tempat: string | null; nama: string }>,
): Promise<void> {
  if (terikatCabang(auth.role)) {
    const petugasRows = await db
      .select({
        locId: storageLocationPetugas.storageLocationId,
        userId: storageLocationPetugas.userId,
      })
      .from(storageLocationPetugas)
      .innerJoin(
        users,
        and(
          eq(storageLocationPetugas.userId, users.id),
          eq(users.isActive, true),
          isNull(users.deletedAt),
        ),
      )
      .innerJoin(
        memberships,
        and(
          eq(memberships.userId, users.id),
          eq(memberships.companyId, auth.company_id!),
          isNull(memberships.archivedAt),
        ),
      )
      .where(eq(storageLocationPetugas.companyId, auth.company_id!));
    const lockedSet = new Set(petugasRows.map((r) => r.locId));
    const mineSet = new Set(
      petugasRows.filter((r) => r.userId === auth.sub).map((r) => r.locId),
    );
    for (const ingredientId of ids) {
      const info = infoById.get(ingredientId);
      const tempatId = info?.tempat_id ?? null;
      if (tempatId && lockedSet.has(tempatId) && !mineSet.has(tempatId)) {
        throw new HTTPException(403, {
          message: `Anda bukan petugas opname tempat "${info?.tempat ?? "?"}" (bahan ${info?.nama ?? ""})`,
        });
      }
    }
  }
}

export const stokRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    return c.json(await hitungSaldoCabang(auth.company_id!, branchId));
  })
  /**
   * NILAI RUPIAH stok di rak — agregat, bukan harga per bahan.
   *
   * Terbuka semua peran, dan itu keputusan: kartu "Nilai stok" memang sengaja
   * ditampilkan ke siapa pun yang membuka layar Stok di KEDUA klien, dan ia
   * menjawab "modal saya yang mengendap di gudang berapa?" — bukan "bahan itu
   * dibeli berapa".
   *
   * Rumusnya `ringkasNilaiStok` dari `@kakarut/shared` — RUMAH YANG SUDAH ADA,
   * dipakai web `StokPage` dan dicerminkan Dart `nilai_stok.dart`. Menyusun
   * ulang di sini akan melahirkan rumus kedua yang bisa menyimpang diam-diam,
   * kelas yang sudah sekali menggigit repo ini pada PB1.
   *
   * KENAPA RUTE INI ADA. Sampai sekarang totalnya dihitung KLIEN dari
   * `harga_per_unit` tiap baris `GET /stok` — jadi selama kartunya hidup,
   * harga beli tiap bahan wajib ikut terkirim ke semua peran. Rute ini
   * memisahkan keduanya: totalnya boleh dilihat siapa pun, harga per bahannya
   * tidak.
   */
  .get("/nilai", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    const baris = await hitungSaldoCabang(auth.company_id!, branchId);
    return c.json(ringkasNilaiStok(baris));
  })
  /** Kartu stok: buku besar mutasi satu bahan (halaman terpisah di web). */
  .get("/kartu/:ingredientId", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);

    const [ing] = await db
      .select()
      .from(ingredients)
      .where(
        and(
          eq(ingredients.id, c.req.param("ingredientId")),
          eq(ingredients.companyId, auth.company_id!),
        ),
      );
    if (!ing) throw new HTTPException(404, { message: "Bahan tidak ditemukan" });
    if (!ing.trackStok) {
      throw new HTTPException(400, {
        message: `Stok "${ing.nama}" tidak dilacak — tidak ada kartu stok`,
      });
    }

    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const tz = company?.timezone ?? "Asia/Jakarta";
    const sampai = tanggalQuery(c, "sampai") ?? tanggalDi(tz);
    const dari =
      tanggalQuery(c, "dari") ??
      tanggalDi(tz, new Date(Date.now() - 29 * 24 * 3600 * 1000));

    return c.json(
      await kartuStok({
        branchId,
        ingredientId: ing.id,
        dari,
        sampai,
        bahan: { id: ing.id, nama: ing.nama, slug: ing.slug, satuan: ing.satuan },
      }),
    );
  })
  /**
   * KARTU FIFO satu bahan pada satu cabang: riwayat penggunaan barang dari lot
   * PALING AWAL masuk (First-In First-Out) — lot masuk + terpakai/sisa per lot
   * + rincian tiap pemakaian mengambil dari lot mana. Saldo akhir walk sama
   * dengan saldo ledger (sumber peristiwa identik dgn hitungSaldoCabang).
   */
  .get("/fifo/:ingredientId", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);

    const [ing] = await db
      .select()
      .from(ingredients)
      .where(
        and(
          eq(ingredients.id, c.req.param("ingredientId")),
          eq(ingredients.companyId, auth.company_id!),
        ),
      );
    if (!ing) throw new HTTPException(404, { message: "Bahan tidak ditemukan" });
    if (!ing.trackStok) {
      throw new HTTPException(400, {
        message: `Stok "${ing.nama}" tidak dilacak — tidak ada kartu FIFO`,
      });
    }

    const [company] = await db
      .select({ metodeHpp: companies.metodeHpp })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));

    return c.json(
      await fifoBahan({
        companyId: auth.company_id!,
        branchId,
        bahan: { id: ing.id, nama: ing.nama, satuan: ing.satuan },
        hargaAcuan: hargaPerUnit(ing.hargaBeli, ing.isi),
        metodeHpp: company?.metodeHpp ?? "average",
      }),
    );
  })
  /**
   * PERINGATAN EXP: lot (baris faktur masuk stok) yang hampir/lewat tanggal
   * kedaluwarsa dalam `hari` ke depan (default 7, clamp 0–60). APROKSIMASI:
   * ledger stok agregat tanpa FIFO — qty_masuk = qty saat lot masuk, BUKAN
   * sisa lot; saldo live bahan disandingkan agar user menilai sendiri.
   * Lot sebelum baseline opname terakhir bahan itu dikecualikan (predikat
   * HARUS identik dengan hitungSaldoCabang: waktu > baseline.created_at,
   * penyesuaian_status 'disetujui') — opname me-reset lot juga.
   */
  .get("/exp", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    const hariQ = Number(c.req.query("hari") ?? 7);
    const hari = Number.isFinite(hariQ) ? Math.min(60, Math.max(0, Math.trunc(hariQ))) : 7;

    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");

    const result = await db.execute(sql`
      SELECT
        pr.id            AS production_id,
        pr.ingredient_id AS ingredient_id,
        i.nama           AS nama,
        i.satuan         AS satuan,
        pr.qty           AS qty_masuk,
        pr.exp_date      AS exp_date,
        pr.prod_date     AS prod_date,
        pr.tipe          AS tipe,
        pr.faktur_id     AS faktur_id,
        dn.nomor_teks    AS nomor,
        slk.nama         AS tempat,
        (pr.exp_date - ${today}::date) AS sisa_hari
      FROM productions pr
      JOIN ingredients i ON i.id = pr.ingredient_id
        AND i.is_active AND i.track_stok
      LEFT JOIN storage_locations slk ON slk.id = pr.storage_location_id
      LEFT JOIN dokumen_nomor dn
        ON dn.company_id = pr.company_id AND dn.ref_id = pr.faktur_id
      LEFT JOIN LATERAL (
        SELECT so.created_at
        FROM stock_opnames so
        WHERE so.branch_id = pr.branch_id AND so.ingredient_id = pr.ingredient_id
          AND so.penyesuaian_status = 'disetujui'
        -- PEMUTUS SERI: baseline saldo (lihat catatan di stok/service.ts)
        ORDER BY so.created_at DESC, so.id DESC
        LIMIT 1
      ) b ON TRUE
      WHERE pr.company_id = ${auth.company_id!} AND pr.branch_id = ${branchId}
        AND pr.status = 'dikonfirmasi' AND pr.deleted_at IS NULL
        AND pr.exp_date IS NOT NULL
        AND pr.exp_date <= ${today}::date + ${hari}::int
        AND pr.waktu > COALESCE(b.created_at, '-infinity'::timestamptz)
      ORDER BY pr.exp_date ASC, i.nama ASC
      -- SATU BARIS LEBIH dari batasnya: itulah cara membedakan "pas 300" dari
      -- "300 dari sekian". potongLarik di bawah membuangnya lagi.
      LIMIT ${BATAS_EXP + 1}
    `);

    // saldo live per bahan (semua lot) — konteks menilai sisa
    const saldoRows = await hitungSaldoCabang(auth.company_id!, branchId);
    const saldoById = new Map(saldoRows.map((r) => [r.ingredient_id, r.saldo]));
    const items = result.rows.map((r) => {
      const row = r as Record<string, unknown>;
      return {
        production_id: String(row.production_id),
        ingredient_id: String(row.ingredient_id),
        nama: String(row.nama),
        satuan: String(row.satuan),
        qty_masuk: Number(row.qty_masuk),
        exp_date: String(row.exp_date),
        prod_date: String(row.prod_date),
        tipe: row.tipe as "beli" | "produksi",
        faktur_id: row.faktur_id ? String(row.faktur_id) : null,
        nomor: row.nomor ? String(row.nomor) : null,
        tempat: row.tempat ? String(row.tempat) : null,
        saldo: saldoById.get(String(row.ingredient_id)) ?? 0,
        sisa_hari: Number(row.sisa_hari),
      };
    });
    /*
     * Layar ini dipakai memutuskan apa yang harus dijual duluan. Daftar yang
     * dipotong diam-diam di sini berarti lot yang paling dekat kedaluwarsa
     * memang tampil (urutannya menaik), tapi pemakainya tak pernah tahu masih
     * ada ekor yang tak terkirim — dan yang menyaring di browser tak akan
     * pernah menemukan baris ke-301.
     */
    return c.json(potongLarik(c, items, BATAS_EXP));
  })
  /**
   * CATAT WASTE (mis. bahan kedaluwarsa): memotong stok lewat mekanisme
   * penyesuaian yang SUDAH ADA — satu baris stock_opnames (sesi tersendiri)
   * dengan qty fisik = saldo − qty waste, kategori 'waste_bahan', bukti foto
   * WAJIB, status 'menunggu' → efektif SETELAH di-ACC owner/admin di Riwayat
   * SO (stok tidak langsung berubah). Catatan: dua waste beruntun sebelum ACC
   * saling menimpa baseline (semantik opname "fisik terakhir menang") — UI
   * meng-invalidate agresif untuk meminimalkan.
   */
  .post(
    "/waste",
    requireRole("owner", "admin", "cashier", "tim", "kitchen", "bar"),
    zValidator(
      "json",
      z.object({
        branch_id: z.string().uuid().optional(),
        ingredient_id: z.string().uuid(),
        qty: z.number().positive().max(BATAS_QTY_STOK),
        foto_url: z.string().trim().min(1, "Bukti foto wajib dilampirkan"),
        catatan: z.string().trim().max(300).nullish(),
      }).strict(),
    ),
    async (c) => {
      const auth = c.get("auth");
      const body = c.req.valid("json");
      const branchId = await branchUntukTulis(
        c,
        body.branch_id,
        "Anda hanya boleh mencatat waste di cabang Anda",
      );

      const [ing] = await db
        .select({ id: ingredients.id, nama: ingredients.nama, trackStok: ingredients.trackStok })
        .from(ingredients)
        .where(
          and(eq(ingredients.id, body.ingredient_id), eq(ingredients.companyId, auth.company_id!)),
        );
      if (!ing || !ing.trackStok) {
        throw new HTTPException(400, { message: "Bahan tidak valid atau stoknya tidak dilacak" });
      }

      const saldoRows = await hitungSaldoCabang(auth.company_id!, branchId);
      const saldo = saldoRows.find((r) => r.ingredient_id === ing.id)?.saldo ?? 0;
      // Toleransi berbasis skala kolom + besaran — lihat `toleransiBanding`.
      if (body.qty > saldo + toleransiBanding(body.qty, SKALA_QTY_STOK_KOLOM)) {
        throw new HTTPException(400, {
          message: `Qty waste melebihi saldo (${saldo}) — periksa lagi jumlahnya`,
        });
      }

      const [company] = await db
        .select({ timezone: companies.timezone })
        .from(companies)
        .where(eq(companies.id, auth.company_id!));
      const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
      const sessionId = randomUUID();
      const nowTs = new Date();
      const { nomor } = await db.transaction(async (tx) => {
        await tx.insert(stockOpnames).values({
          companyId: auth.company_id!,
          branchId,
          ingredientId: ing.id,
          qty: saldo - body.qty,
          opnameDate: today,
          catatan: "Catat waste",
          sessionId,
          systemQty: saldo,
          selisih: -body.qty,
          klarifikasiStatus: "sudah",
          penyesuaianKategori: "waste_bahan",
          klarifikasiCatatan: body.catatan?.trim() || null,
          klarifikasiFotoUrl: body.foto_url.trim(),
          klarifikasiBy: auth.sub,
          klarifikasiAt: nowTs,
          penyesuaianStatus: "menunggu",
          userId: auth.sub,
        });
        const nomorTeks = await terbitkanNomor(tx, auth.company_id!, "opname", sessionId);
        return { nomor: nomorTeks };
      });
      return c.json({ ok: true, session_id: sessionId, nomor }, 201);
    },
  )
  /**
   * Stock opname: bandingkan fisik vs sistem. owner/admin + peran terikat
   * cabang (kasir & tim, terkunci cabangnya + hanya tempat yang ditugaskan).
   * Menyimpan snapshot saldo sistem + selisih per sesi, qty fisik jadi
   * baseline saldo baru. Persetujuan selisih tetap owner/admin.
   */
  .post("/opname", requireRole("owner", "admin", "cashier", "tim", "kitchen", "bar"), zValidator("json", OpnameBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    /*
     * KLAIM ATOMIK sebelum eksekusi — cabang belum di-resolve dan penjaga
     * petugas belum jalan di sini, dan itu disengaja: yang dijaga SELURUH
     * badan handler, termasuk pemeriksaan yang bisa melempar.
     */
    const { data } = await denganKlaimIdempoten(
      {
        companyId: auth.company_id!,
        clientRef: body.client_ref,
        userId: auth.sub,
        deviceId: body.device_id ?? null,
        tipe: "opname",
      },
      async () => {
        const branchId = await branchUntukTulis(
          c,
          body.branch_id,
          "Anda hanya boleh opname di cabang Anda",
        );

        // Gabungkan duplikat (entri terakhir menang)
        const qtyByIngredient = new Map<string, number>();
        // Bukti foto + alasan selisih per bahan (dilampirkan saat pengecekan)
        const fotoByIngredient = new Map<string, string | null>();
        const alasanByIngredient = new Map<string, string | null>();
        for (const item of body.items) {
          qtyByIngredient.set(item.ingredient_id, item.qty);
          fotoByIngredient.set(item.ingredient_id, item.foto_url?.trim() || null);
          alasanByIngredient.set(item.ingredient_id, item.alasan?.trim() || null);
        }

        const ids = [...qtyByIngredient.keys()];
        const valid = await db
          .select({ id: ingredients.id })
          .from(ingredients)
          .where(
            and(
              eq(ingredients.companyId, auth.company_id!),
              eq(ingredients.trackStok, true),
              inArray(ingredients.id, ids),
            ),
          );
        if (valid.length !== ids.length) {
          throw new HTTPException(400, {
            message: "Ada bahan yang tidak valid atau stoknya tidak dilacak",
          });
        }

        const [company] = await db
          .select({ timezone: companies.timezone })
          .from(companies)
          .where(eq(companies.id, auth.company_id!));
        const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");

        // Snapshot saldo sistem per bahan (sebelum opname mengubahnya)
        const saldoRows = await hitungSaldoCabang(auth.company_id!, branchId);
        /*
         * BARANG YANG SUDAH BERANGKAT BUKAN BARANG YANG SEHARUSNYA ADA DI RAK.
         *
         * `hitungSaldoCabang` sengaja masih memuat kiriman yang belum diterima —
         * pengurangannya baru terjadi saat statusnya `dikonfirmasi` (subquery
         * `kirim_keluar`). Itu benar untuk perencanaan dan agar barangnya tak
         * "hilang" dari pembukuan selagi di jalan. Tapi opname membandingkan buku
         * dengan APA YANG ADA DI RAK, dan barang yang sudah dimuat ke kendaraan
         * tak bisa dihitung petugas. Tanpa potongan ini, tiap kiriman yang sedang
         * berjalan muncul sebagai SELISIH KURANG: petugas menghitung benar, sistem
         * tetap melaporkan barang hilang, dan selisih hantu itu harus di-ACC owner
         * sebagai penyusutan — catatan yang menuduh kehilangan.
         *
         * YANG DIPOTONG HANYA `qtyDiJalan`, BUKAN `qtyDalamJalan`. Keduanya beda,
         * dan memakai yang salah justru merusak: `qtyDalamJalan` ikut menghitung
         * baris "siap dikirim" dan "selesai diproduksi", yang barangnya MASIH DI
         * RAK. Memotongnya membuat baseline opname mengecualikan barang yang
         * sebenarnya ada, lalu penerimaannya menguranginya sekali lagi — saldo CK
         * jatuh ke MINUS. Itu bukan dugaan; versi pertama perbaikan ini
         * melakukannya persis begitu dan verify-api menangkapnya di −10.
         *
         * Tak ada pengurangan ganda di sini: `kirim_keluar` menyaring
         * `pr.waktu > b.created_at`, sementara `waktu` tetap waktu baris dibuat
         * (mengirim hanya menyentuh `branch_id`/`updated_at`). Kiriman yang sudah
         * berangkat sebelum opname karena itu jatuh di luar jendela baseline.
         *
         * Cabang toko tak terpengaruh: penyaringnya `asal_branch_id = cabang ini`,
         * dan toko tak mengirim ke mana-mana.
         */
        const diJalanById = await qtyDiJalan(db, auth.company_id!, branchId);
        const saldoById = new Map(
          saldoRows.map((r) => [
            r.ingredient_id,
            Math.max(0, r.saldo - (diJalanById.get(r.ingredient_id) ?? 0)),
          ]),
        );
        const infoById = new Map(saldoRows.map((r) => [r.ingredient_id, r]));

        // Batasan petugas: peran terikat cabang (kasir/tim) hanya boleh opname
        // bahan di tempat yang terbuka (belum ada petugas) atau tempat yang
        // ditugaskan padanya. Bahan tanpa tempat boleh siapa saja. Owner/admin
        // selalu boleh. HANYA petugas yang masih ANGGOTA AKTIF yang dihitung —
        // penugasan basi (akun dihapus/nonaktif/diarsip/dibuat ulang) tidak boleh
        // mengunci rak diam-diam untuk semua orang.
        await pastikanPetugasBahan(auth, ids, infoById);

        const sessionId = randomUUID();
        const ringkasan: OpnameRingkasan = {
          dihitung: qtyByIngredient.size,
          cocok: 0,
          lebih: 0,
          kurang: 0,
          total_selisih: 0,
        };
        const nowTs = new Date();
        const values = [...qtyByIngredient].map(([ingredientId, fisik]) => {
          const sistem = saldoById.get(ingredientId) ?? 0;
          const selisih = fisik - sistem;
          const adaSelisih = Math.abs(selisih) > 1e-9;
          if (!adaSelisih) ringkasan.cocok++;
          else if (selisih > 0) ringkasan.lebih++;
          else ringkasan.kurang++;
          ringkasan.total_selisih += selisih;
          // Bukti foto + alasan hanya bermakna untuk baris berselisih. Bila foto
          // dilampirkan saat pengecekan → baris langsung "sudah" (siap di-ACC);
          // tanpa foto → "belum" (jalur klarifikasi terpisah, kompatibel lama).
          const foto = adaSelisih ? (fotoByIngredient.get(ingredientId) ?? null) : null;
          const alasan = adaSelisih ? (alasanByIngredient.get(ingredientId) ?? null) : null;
          return {
            companyId: auth.company_id!,
            branchId,
            ingredientId,
            qty: fisik,
            opnameDate: today,
            catatan: body.catatan ?? null,
            sessionId,
            systemQty: sistem,
            selisih,
            // selisih ≠ 0 → wajib diklarifikasi; foto inline menuntaskannya langsung.
            klarifikasiStatus: adaSelisih ? (foto ? ("sudah" as const) : ("belum" as const)) : null,
            klarifikasiCatatan: alasan,
            klarifikasiFotoUrl: foto,
            ...(foto ? { klarifikasiBy: auth.sub, klarifikasiAt: nowTs } : {}),
            // selisih ≠ 0 → menunggu persetujuan owner/admin sebelum jadi baseline
            // saldo (stok belum berubah); selisih = 0 langsung efektif (no-op).
            penyesuaianStatus: adaSelisih ? ("menunggu" as const) : ("disetujui" as const),
            userId: auth.sub,
          };
        });

        const { rows, nomor } = await db.transaction(async (tx) => {
          const inserted = await tx.insert(stockOpnames).values(values).returning();
          const nomorTeks = await terbitkanNomor(tx, auth.company_id!, "opname", sessionId);
          return { rows: inserted, nomor: nomorTeks };
        });
        const hasil = { ok: true, jumlah: rows.length, session_id: sessionId, nomor, ringkasan };
        hasil satisfies OpnameSimpanHasil;
        return hasil;
      },
    );
    return c.json(data, 201);
  })
  /**
   * CEK STOK HARIAN — simpan tanda sesuai/tidak sesuai per bahan. Tak
   * mengubah saldo. Peran sama dengan opname, batasan petugas tempat sama.
   */
  .post(
    "/cek-harian",
    requireRole("owner", "admin", "cashier", "tim", "kitchen", "bar"),
    zValidator("json", CekHarianBody),
    async (c) => {
      const auth = c.get("auth");
      const body = c.req.valid("json");
      const branchId = await branchUntukTulis(c, body.branch_id, "Anda hanya boleh cek stok di cabang Anda");
      const sesuaiById = new Map<string, boolean>();
      for (const it of body.items) sesuaiById.set(it.ingredient_id, it.sesuai);
      const ids = [...sesuaiById.keys()];
      const valid = await db
        .select({ id: ingredients.id })
        .from(ingredients)
        .where(
          and(
            eq(ingredients.companyId, auth.company_id!),
            eq(ingredients.trackStok, true),
            inArray(ingredients.id, ids),
          ),
        );
      if (valid.length !== ids.length) {
        throw new HTTPException(400, { message: "Ada bahan yang tidak valid atau stoknya tidak dilacak" });
      }
      const saldoRows = await hitungSaldoCabang(auth.company_id!, branchId);
      await pastikanPetugasBahan(auth, ids, new Map(saldoRows.map((r) => [r.ingredient_id, r])));

      // Yang TIDAK SESUAI harus sudah dihitung di sesi opname cabang ini.
      const tidakSesuai = ids.filter((id) => sesuaiById.get(id) === false);
      const jumlahSesuai = ids.filter((id) => sesuaiById.get(id) === true).length;
      /*
       * SO HARIAN = DAILY SPOT CHECK (permintaan pemilik 2026-12-02): "tidak
       * perlu input qty, cukup ada / tidak ada". Bahan yang ditandai TIDAK ADA
       * tak lagi wajib dihitung saat itu — ia dicatat sebagai tanda dan muncul
       * sebagai "perlu dihitung" di SO Mingguan (`perlu_dihitung` di GET).
       * Bila petugas TETAP menghitungnya (opsional), sesi opnamenya dikirim dan
       * divalidasi seperti dulu.
       */
      /** bahan yang BENAR-BENAR dihitung di sesi opname yang dikirim */
      const dihitungDiSesi = new Set<string>();
      if (tidakSesuai.length > 0 && body.opname_session_id) {
        const dihitung = await db
          .select({ ingredientId: stockOpnames.ingredientId })
          .from(stockOpnames)
          .where(
            and(
              eq(stockOpnames.companyId, auth.company_id!),
              eq(stockOpnames.branchId, branchId),
              eq(stockOpnames.sessionId, body.opname_session_id),
            ),
          );
        if (dihitung.length === 0) {
          throw new HTTPException(400, { message: "Sesi opname yang dikirim tidak ditemukan di cabang ini" });
        }
        for (const d of dihitung) dihitungDiSesi.add(d.ingredientId);
      }

      const [company] = await db
        .select({ timezone: companies.timezone })
        .from(companies)
        .where(eq(companies.id, auth.company_id!));
      const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
      await db
        .insert(cekStokHarian)
        .values(
          ids.map((ingredientId) => ({
            companyId: auth.company_id!,
            branchId,
            sesiId: body.sesi_id,
            tanggal: today,
            ingredientId,
            sesuai: sesuaiById.get(ingredientId) === true,
            // Hanya bahan yang ikut dihitung di sesi itu yang tertaut; yang
            // ditandai TIDAK ADA tanpa dihitung tetap "perlu dihitung".
            opnameSessionId: dihitungDiSesi.has(ingredientId) ? (body.opname_session_id ?? null) : null,
            userId: auth.sub,
          })),
        )
        .onConflictDoNothing();
      return c.json(
        {
          ok: true,
          sesi_id: body.sesi_id,
          sesuai: jumlahSesuai,
          tidak_sesuai: tidakSesuai.length,
        },
        201,
      );
    },
  )
  /**
   * Status cek harian cabang: sudah cek hari ini?, opname JUMLAH terakhir &
   * jatuh tempo mingguan, riwayat 14 cek terakhir.
   */
  .get("/cek-harian", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
    const riwayatRes = await db.execute(sql`
      SELECT ch.sesi_id,
             MIN(ch.created_at) AS waktu,
             MIN(u.nama) AS oleh,
             SUM(CASE WHEN ch.sesuai THEN 1 ELSE 0 END)::int AS sesuai,
             SUM(CASE WHEN ch.sesuai THEN 0 ELSE 1 END)::int AS tidak_sesuai,
             MIN(ch.opname_session_id::text) AS opname_session_id,
             MIN(ch.tanggal::text) AS tanggal
      FROM cek_stok_harian ch
      LEFT JOIN users u ON u.id = ch.user_id
      WHERE ch.company_id = ${auth.company_id!} AND ch.branch_id = ${branchId}
      GROUP BY ch.sesi_id
      ORDER BY MIN(ch.created_at) DESC, ch.sesi_id DESC
      LIMIT 14
    `);
    const riwayat: CekHarianRiwayatRow[] = riwayatRes.rows.map((r) => {
      const row = r as Record<string, unknown>;
      return {
        sesi_id: String(row.sesi_id),
        waktu: new Date(row.waktu as string).toISOString(),
        oleh: (row.oleh as string | null) ?? null,
        sesuai: Number(row.sesuai),
        tidak_sesuai: Number(row.tidak_sesuai),
        opname_session_id: (row.opname_session_id as string | null) ?? null,
      };
    });
    const sudah = riwayatRes.rows.some((r) => (r as Record<string, unknown>).tanggal === today);
    // Opname JUMLAH = sesi opname fisik yang BUKAN hitungan cek harian dan
    // bukan "Catat waste" (keduanya juga menulis baris stock_opnames).
    const [terakhir] = (
      await db.execute(sql`
        SELECT MAX(so.opname_date)::text AS tgl,
               (${today}::date - MAX(so.opname_date))::int AS hari
        FROM stock_opnames so
        WHERE so.company_id = ${auth.company_id!} AND so.branch_id = ${branchId}
          AND so.session_id IS NOT NULL
          AND so.catatan IS DISTINCT FROM 'Catat waste'
          AND NOT EXISTS (
            SELECT 1 FROM cek_stok_harian ch
            WHERE ch.company_id = so.company_id AND ch.opname_session_id = so.session_id
          )
      `)
    ).rows as { tgl: string | null; hari: number | null }[];
    /*
     * PERLU DIHITUNG: bahan yang di SO Harian terakhirnya ditandai TIDAK ADA
     * (tanpa dihitung) dan BELUM dihitung di opname mana pun sesudahnya.
     */
    const perluRes = await db.execute(sql`
      SELECT t.ingredient_id, t.nama, t.satuan, t.tanggal
      FROM (
        SELECT DISTINCT ON (ch.ingredient_id)
               ch.ingredient_id, i.nama, i.satuan, ch.tanggal::text AS tanggal,
               ch.sesuai, ch.opname_session_id, ch.created_at
        FROM cek_stok_harian ch
        JOIN ingredients i ON i.id = ch.ingredient_id
        WHERE ch.company_id = ${auth.company_id!} AND ch.branch_id = ${branchId}
        ORDER BY ch.ingredient_id, ch.created_at DESC
      ) t
      WHERE NOT t.sesuai AND t.opname_session_id IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM stock_opnames so
          WHERE so.company_id = ${auth.company_id!} AND so.branch_id = ${branchId}
            AND so.ingredient_id = t.ingredient_id
            AND so.session_id IS NOT NULL
            AND so.created_at > t.created_at
        )
      ORDER BY t.nama
    `);
    // Bahan yang SUDAH dicek hari ini — progres per tempat di SO Harian.
    const dicekRes = await db.execute(sql`
      SELECT DISTINCT ch.ingredient_id
      FROM cek_stok_harian ch
      WHERE ch.company_id = ${auth.company_id!} AND ch.branch_id = ${branchId}
        AND ch.tanggal = ${today}::date
    `);
    const dicekHariIni = (dicekRes.rows as Record<string, unknown>[]).map((r) => String(r.ingredient_id));
    const perlu: CekHarianPerluRow[] = (perluRes.rows as Record<string, unknown>[]).map((r) => ({
      ingredient_id: String(r.ingredient_id),
      nama: String(r.nama),
      satuan: String(r.satuan),
      tanggal: String(r.tanggal),
    }));
    // Selisih hari dihitung Postgres atas dua DATE — tanpa jembatan ke instant.
    const tgl = terakhir?.tgl ?? null;
    const hari = tgl ? Number(terakhir?.hari) : null;
    return c.json({
      tanggal: today,
      sudah_cek_hari_ini: sudah,
      opname_jumlah_terakhir: tgl,
      hari_sejak_opname_jumlah: hari,
      opname_jumlah_jatuh_tempo: hari === null || hari >= OPNAME_JUMLAH_TIAP_HARI,
      riwayat,
      perlu_dihitung: perlu,
      dicek_hari_ini: dicekHariIni,
    } satisfies CekHarianStatusDto);
  })
  /**
   * Nilai Stok Awal (saldo pembuka) yang tersimpan per bahan + tanggalnya —
   * untuk mengisi ulang form (edit), bukan saldo live. Satu entri per bahan
   * (session_id NULL = baris stok awal, bukan sesi opname fisik). Owner/admin.
   */
  .get("/awal", requireRole("owner", "admin"), async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const today = tanggalDi(company?.timezone ?? "Asia/Jakarta");
    const res = await db.execute(sql`
      SELECT DISTINCT ON (so.ingredient_id)
        so.ingredient_id, so.qty, so.opname_date
      FROM stock_opnames so
      WHERE so.company_id = ${auth.company_id!} AND so.branch_id = ${branchId}
        AND so.session_id IS NULL AND so.penyesuaian_status = 'disetujui'
      ORDER BY so.ingredient_id, so.created_at DESC
    `);
    const items = res.rows.map((r): StokAwalItem => {
      const row = r as Record<string, unknown>;
      return {
        ingredient_id: String(row.ingredient_id),
        qty: Number(row.qty),
        tanggal: String(row.opname_date),
      };
    });
    // Tanggal default form = tanggal saldo pembuka terkini (terkunci), atau hari ini
    const tanggal = items.length ? items.map((i) => i.tanggal).sort().at(-1)! : today;
    return c.json({ tanggal, items } satisfies StokAwalTersimpan);
  })
  /**
   * Stok Awal (saldo pembuka): SATU saldo pembuka per bahan, terkunci pada
   * tanggal tertentu. Ditulis sebagai baris opname langsung DISETUJUI (tanpa
   * selisih / persetujuan) → baseline saldo seketika via hitungSaldoCabang
   * (menetapkan, bukan menambah). Bersifat UPSERT: entri stok awal (session_id
   * NULL) lama bahan yang sama diganti, jadi tak menumpuk di banyak tanggal —
   * ubah nilai/tanggal = simpan ulang. Owner/admin.
   */
  .post("/awal", requireRole("owner", "admin"), zValidator("json", StokAwalBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    const branchId = body.branch_id
      ? await pastikanCabang(body.branch_id, auth.company_id!)
      : await resolveBranchId(c);

    // Gabungkan duplikat (entri terakhir menang)
    const qtyByIngredient = new Map<string, number>();
    for (const item of body.items) qtyByIngredient.set(item.ingredient_id, item.qty);

    const ids = [...qtyByIngredient.keys()];
    const valid = await db
      .select({ id: ingredients.id })
      .from(ingredients)
      .where(
        and(
          eq(ingredients.companyId, auth.company_id!),
          eq(ingredients.trackStok, true),
          inArray(ingredients.id, ids),
        ),
      );
    if (valid.length !== ids.length) {
      throw new HTTPException(400, {
        message: "Ada bahan yang tidak valid atau stoknya tidak dilacak",
      });
    }

    const [company] = await db
      .select({ timezone: companies.timezone })
      .from(companies)
      .where(eq(companies.id, auth.company_id!));
    const tz = company?.timezone ?? "Asia/Jakarta";
    const today = tanggalDi(tz);
    const tanggal = body.tanggal ?? today;
    // Waktu baris: saldo pembuka bertanggal LAMPAU dicatat pada AWAL hari itu
    // DI ZONA PERUSAHAAN, agar tampil di kartu stok pada tanggal itu &
    // aktivitas sesudahnya dihitung di atasnya. Tengah malam UTC hanya
    // TERLIHAT seperti awal hari: di WIB ia jam 07:00, sehingga mutasi antara
    // 00:00–07:00 pada tanggal itu jatuh SEBELUM baseline dan hilang dari
    // saldo — persis jam barang datang. Tanggal = hari ini (reset) → pakai
    // waktu kini agar mutasi yang sudah terjadi hari ini tetap dianggap
    // SETELAH baseline (perilaku reset saldo tak berubah).
    const createdAt = tanggal < today ? awalHariDi(tz, tanggal) : new Date();

    // Baris baseline: systemQty/selisih/klarifikasi DIBIARKAN null → bukan
    // penyesuaian; penyesuaian_status 'disetujui' → langsung efektif. sessionId
    // sengaja null agar TIDAK muncul di Riwayat Opname (bukan sesi hitung fisik;
    // tetap terekam di kartu stok bahan).
    const rows = await db.transaction(async (tx) => {
      // UPSERT: ganti entri stok awal (session_id NULL) lama bahan-bahan ini →
      // hanya ada SATU saldo pembuka per bahan (opname fisik/session_id NOT NULL
      // tak tersentuh).
      await tx.delete(stockOpnames).where(
        and(
          eq(stockOpnames.companyId, auth.company_id!),
          eq(stockOpnames.branchId, branchId),
          isNull(stockOpnames.sessionId),
          inArray(stockOpnames.ingredientId, ids),
        ),
      );
      const values = [...qtyByIngredient].map(([ingredientId, qty]) => ({
        companyId: auth.company_id!,
        branchId,
        ingredientId,
        qty,
        opnameDate: tanggal,
        catatan: body.catatan?.trim() || "Stok awal",
        penyesuaianStatus: "disetujui" as const,
        userId: auth.sub,
        createdAt,
      }));
      return tx.insert(stockOpnames).values(values).returning();
    });
    return c.json({ ok: true, jumlah: rows.length, tanggal }, 201);
  })
  /**
   * Daftar penyesuaian stok: baris opname dengan selisih ≠ 0 yang perlu
   * diklarifikasi karyawan (waste vs koreksi pencatatan).
   */
  .get("/penyesuaian", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    const status = c.req.query("status"); // 'belum' | 'menunggu_persetujuan' | undefined
    const inputUser = alias(users, "input_user");
    const klarUser = alias(users, "klar_user");
    const setujuUser = alias(users, "setuju_user");

    const conds = [
      eq(stockOpnames.companyId, auth.company_id!),
      eq(stockOpnames.branchId, branchId),
      isNotNull(stockOpnames.selisih),
      ne(stockOpnames.selisih, 0),
    ];
    if (status === "belum") {
      // perlu klarifikasi karyawan
      conds.push(eq(stockOpnames.klarifikasiStatus, "belum"));
    } else if (status === "menunggu_persetujuan") {
      // sudah diklarifikasi, menunggu owner/admin menyetujui
      conds.push(eq(stockOpnames.klarifikasiStatus, "sudah"));
      conds.push(eq(stockOpnames.penyesuaianStatus, "menunggu"));
    }

    const rows = await db
      .select({
        id: stockOpnames.id,
        waktu: stockOpnames.createdAt,
        bahan: ingredients.nama,
        satuan: ingredients.satuan,
        system_qty: stockOpnames.systemQty,
        qty_fisik: stockOpnames.qty,
        selisih: stockOpnames.selisih,
        klarifikasi_status: stockOpnames.klarifikasiStatus,
        penyesuaian_status: stockOpnames.penyesuaianStatus,
        kategori: stockOpnames.penyesuaianKategori,
        catatan: stockOpnames.klarifikasiCatatan,
        foto_url: stockOpnames.klarifikasiFotoUrl,
        tolak_alasan: stockOpnames.tolakAlasan,
        oleh: inputUser.nama,
        diklarifikasi_oleh: klarUser.nama,
        disetujui_oleh: setujuUser.nama,
      })
      .from(stockOpnames)
      .innerJoin(ingredients, eq(stockOpnames.ingredientId, ingredients.id))
      .leftJoin(inputUser, eq(stockOpnames.userId, inputUser.id))
      .leftJoin(klarUser, eq(stockOpnames.klarifikasiBy, klarUser.id))
      .leftJoin(setujuUser, eq(stockOpnames.disetujuiBy, setujuUser.id))
      .where(and(...conds))
      .orderBy(desc(stockOpnames.createdAt), desc(stockOpnames.id))
      // `+ 1`: pembeda "tepat sejumlah batas" dari "lebih dari batas".
      .limit(BATAS_PENYESUAIAN + 1);
    /**
     * ANTREAN PUTUSAN, sama seperti selisih kas: layar Penyesuaian Stok
     * menghitung berapa yang `siapDisetujui` dari daftar INI. Potongan yang
     * senyap membuat penghitung itu berkata "tinggal segini" atas antrean
     * yang sebenarnya lebih panjang — dan yang tak terkirim tak akan pernah
     * disetujui siapa pun. Larik telanjang, jadi penandanya lewat header.
     */
    return c.json(
      potongLarik(
        c,
        rows.map((r) => ({
          ...r,
          klarifikasi_status: r.klarifikasi_status ?? "belum",
        })),
        BATAS_PENYESUAIAN,
      ),
    );
  })
  /**
   * Klarifikasi satu penyesuaian: pilih kategori (waste/koreksi) + catatan.
   * HANYA owner/admin — kasir cukup melakukan opname; penilaian selisih
   * (waste vs koreksi) diputuskan manajemen.
   */
  .post(
    "/penyesuaian/:id/klarifikasi",
    requireRole("owner", "admin"),
    zValidator(
      "json",
      z.object({
        kategori: z.enum([
          "waste_bahan",
          "waste_matang",
          "waste_gagal",
          "koreksi_pencatatan",
          "lainnya",
        ]),
        catatan: z.string().nullish(),
        /** bukti foto WAJIB */
        foto_url: z.string().min(1, "Bukti foto wajib dilampirkan"),
      }).strict(),
    ),
    async (c) => {
      const auth = c.get("auth");
      const body = c.req.valid("json");

      const [row] = await db
        .select({
          branchId: stockOpnames.branchId,
          selisih: stockOpnames.selisih,
          penyesuaianStatus: stockOpnames.penyesuaianStatus,
        })
        .from(stockOpnames)
        .where(
          and(
            eq(stockOpnames.id, c.req.param("id")),
            eq(stockOpnames.companyId, auth.company_id!),
          ),
        );
      if (!row) throw new HTTPException(404, { message: "Penyesuaian tidak ditemukan" });
      if (!row.selisih || Math.abs(row.selisih) < 1e-9) {
        throw new HTTPException(400, { message: "Baris ini tidak punya selisih" });
      }
      if (row.penyesuaianStatus === "disetujui") {
        throw new HTTPException(400, {
          message: "Penyesuaian sudah disetujui — klarifikasi terkunci",
        });
      }

      /*
       * PAGARNYA DI SINI, BUKAN DI PRA-CEK DI ATAS.
       *
       * Pra-cek `SELECT` dan penulisan `UPDATE` adalah dua pernyataan;
       * persetujuan yang commit di antaranya tak terlihat oleh keputusan yang
       * sudah diambil. Yang tertimpa bukan angka stoknya melainkan BUKTINYA —
       * kategori, catatan, foto, dan siapa yang mengklarifikasi — pada baris
       * yang sudah disetujui. Penyetujunya menyetujui bukti A; catatannya
       * berakhir berbunyi B, tanpa jejak bahwa itu pernah berubah.
       *
       * `ne(…, "disetujui")` dan bukan `eq(…, "menunggu")`: baris yang DITOLAK
       * memang dimaksudkan untuk diklarifikasi ulang — itu sebabnya
       * `tolakAlasan` dibersihkan di bawah.
       *
       * Lima dari enam penulisan ke tabel ini sudah memagari dirinya di WHERE;
       * yang ini pintu yang terlewat. Dijaga `test/penyesuaian-terkunci.test.ts`.
       */
      const ubah = await db
        .update(stockOpnames)
        .set({
          klarifikasiStatus: "sudah",
          penyesuaianKategori: body.kategori,
          klarifikasiCatatan: body.catatan ?? null,
          klarifikasiFotoUrl: body.foto_url,
          klarifikasiBy: auth.sub,
          klarifikasiAt: new Date(),
          // klarifikasi baru → bersihkan alasan penolakan sebelumnya
          tolakAlasan: null,
        })
        .where(
          and(
            eq(stockOpnames.id, c.req.param("id")),
            eq(stockOpnames.companyId, auth.company_id!),
            ne(stockOpnames.penyesuaianStatus, "disetujui"),
          ),
        )
        .returning({ id: stockOpnames.id });
      if (ubah.length === 0) {
        // Kalah balapan dengan persetujuan. Pesannya SENGAJA sama dengan
        // pra-cek di atas — bagi pengirimnya kejadiannya memang satu hal yang
        // sama, dan sebab baru justru terbaca asing.
        throw new HTTPException(409, {
          message: "Penyesuaian sudah disetujui — klarifikasi terkunci",
        });
      }
      return c.json({ ok: true });
    },
  )
  /**
   * Setujui penyesuaian: owner/admin memeriksa selisih yang sudah diklarifikasi
   * lalu menyetujuinya — baru saat itu baris opname jadi baseline saldo (stok
   * disesuaikan ke fisik). Idempoten via predikat status 'menunggu'.
   */
  .post("/penyesuaian/:id/setujui", requireRole("owner", "admin"), async (c) => {
    const auth = c.get("auth");
    const [row] = await db
      .select({
        klarifikasiStatus: stockOpnames.klarifikasiStatus,
        selisih: stockOpnames.selisih,
      })
      .from(stockOpnames)
      .where(
        and(eq(stockOpnames.id, c.req.param("id")), eq(stockOpnames.companyId, auth.company_id!)),
      );
    if (!row) throw new HTTPException(404, { message: "Penyesuaian tidak ditemukan" });
    if (!row.selisih || Math.abs(row.selisih) < 1e-9) {
      throw new HTTPException(400, { message: "Baris ini tidak punya selisih" });
    }
    if (row.klarifikasiStatus !== "sudah") {
      throw new HTTPException(400, { message: "Harus diklarifikasi dulu sebelum disetujui" });
    }
    const done = await db
      .update(stockOpnames)
      .set({ penyesuaianStatus: "disetujui", disetujuiBy: auth.sub, disetujuiAt: new Date() })
      .where(
        and(
          eq(stockOpnames.id, c.req.param("id")),
          eq(stockOpnames.companyId, auth.company_id!),
          eq(stockOpnames.penyesuaianStatus, "menunggu"),
        ),
      )
      .returning({ id: stockOpnames.id });
    if (done.length === 0) {
      throw new HTTPException(404, { message: "Penyesuaian sudah disetujui atau tidak ditemukan" });
    }
    return c.json({ ok: true });
  })
  /**
   * Tolak penyesuaian: owner/admin mengembalikan ke karyawan untuk klarifikasi
   * ulang (stok tidak berubah). Wajib menyertakan alasan.
   */
  .post(
    "/penyesuaian/:id/tolak",
    requireRole("owner", "admin"),
    zValidator("json", z.object({ alasan: z.string().min(1, "Alasan penolakan wajib diisi") }).strict()),
    async (c) => {
      const auth = c.get("auth");
      const body = c.req.valid("json");
      const done = await db
        .update(stockOpnames)
        .set({ klarifikasiStatus: "belum", tolakAlasan: body.alasan })
        .where(
          and(
            eq(stockOpnames.id, c.req.param("id")),
            eq(stockOpnames.companyId, auth.company_id!),
            eq(stockOpnames.klarifikasiStatus, "sudah"),
            eq(stockOpnames.penyesuaianStatus, "menunggu"),
          ),
        )
        .returning({ id: stockOpnames.id });
      if (done.length === 0) {
        throw new HTTPException(404, {
          message: "Penyesuaian tidak menunggu persetujuan / tidak ditemukan",
        });
      }
      return c.json({ ok: true });
    },
  )
  /** Setujui semua penyesuaian yang sudah diklarifikasi pada satu cabang. */
  .post("/penyesuaian/setujui-massal", requireRole("owner", "admin"), async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    const done = await db
      .update(stockOpnames)
      .set({ penyesuaianStatus: "disetujui", disetujuiBy: auth.sub, disetujuiAt: new Date() })
      .where(
        and(
          eq(stockOpnames.companyId, auth.company_id!),
          eq(stockOpnames.branchId, branchId),
          eq(stockOpnames.klarifikasiStatus, "sudah"),
          eq(stockOpnames.penyesuaianStatus, "menunggu"),
        ),
      )
      .returning({ id: stockOpnames.id });
    return c.json({ ok: true, jumlah: done.length });
  })
  /** Riwayat sesi opname (digroup per session_id). */
  .get("/opname/riwayat", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    const rows = await db
      .select({
        session_id: stockOpnames.sessionId,
        waktu: sql<string>`max(${stockOpnames.createdAt})`,
        user_id: sql<string>`max(${stockOpnames.userId}::text)`,
        catatan: sql<string>`max(${stockOpnames.catatan})`,
        // nomor sesi (SO-0001) — lookup terpisah di bawah (grup per sesi)
        jumlah_item: sql<number>`count(*)::int`,
        jumlah_selisih: sql<number>`count(*) FILTER (WHERE abs(coalesce(${stockOpnames.selisih}, 0)) > 1e-9)::int`,
        // agregat status ACC per sesi (hanya baris berselisih yang butuh ACC)
        n_menunggu: sql<number>`count(*) FILTER (WHERE ${stockOpnames.penyesuaianStatus} = 'menunggu' AND abs(coalesce(${stockOpnames.selisih}, 0)) > 1e-9)::int`,
        n_disetujui: sql<number>`count(*) FILTER (WHERE ${stockOpnames.penyesuaianStatus} = 'disetujui' AND abs(coalesce(${stockOpnames.selisih}, 0)) > 1e-9)::int`,
        n_ditolak: sql<number>`count(*) FILTER (WHERE ${stockOpnames.penyesuaianStatus} = 'ditolak')::int`,
      })
      .from(stockOpnames)
      .where(
        and(
          eq(stockOpnames.companyId, auth.company_id!),
          eq(stockOpnames.branchId, branchId),
          isNotNull(stockOpnames.sessionId),
        ),
      )
      .groupBy(stockOpnames.sessionId)
      .orderBy(desc(sql`max(${stockOpnames.createdAt})`), stockOpnames.sessionId)
      // SATU baris lebih dari batasnya — lihat `potongLarik` di bawah.
      .limit(BATAS_OPNAME_SESI + 1);
    const dipakai = potongLarik(c, rows, BATAS_OPNAME_SESI);

    // resolusi nama user (opsional)
    const userIds = [...new Set(dipakai.map((r) => r.user_id).filter(Boolean))] as string[];
    const namaById = new Map<string, string>();
    if (userIds.length > 0) {
      const us = await db
        .select({ id: users.id, nama: users.nama })
        .from(users)
        .where(inArray(users.id, userIds));
      for (const u of us) namaById.set(u.id, u.nama);
    }

    const nomorBySesi = await nomorUntukRefs(
      db,
      auth.company_id!,
      dipakai.map((r) => r.session_id!).filter(Boolean),
    );

    // NILAI RUPIAH per sesi (2026-12-02) — hanya owner/admin (angka biaya).
    const lihatBiaya = bolehLihatBiaya(auth.role);
    const barisNilai = new Map<string, Parameters<typeof ringkasNilaiOpname>[0]>();
    const idSesi = dipakai.map((r) => r.session_id!).filter(Boolean);
    if (lihatBiaya && idSesi.length > 0) {
      const br = await db
        .select({
          session_id: stockOpnames.sessionId,
          selisih: stockOpnames.selisih,
          penyesuaian_status: stockOpnames.penyesuaianStatus,
          harga_beli: ingredients.hargaBeli,
          isi: ingredients.isi,
        })
        .from(stockOpnames)
        .innerJoin(ingredients, eq(stockOpnames.ingredientId, ingredients.id))
        .where(
          and(
            eq(stockOpnames.companyId, auth.company_id!),
            eq(stockOpnames.branchId, branchId),
            inArray(stockOpnames.sessionId, idSesi),
          ),
        );
      for (const b of br) {
        const arr = barisNilai.get(b.session_id!) ?? [];
        arr.push({
          selisih: b.selisih,
          penyesuaian_status: b.penyesuaian_status,
          harga_satuan: hargaSatuanOpname(b.harga_beli, b.isi),
        });
        barisNilai.set(b.session_id!, arr);
      }
    }

    return c.json(
      dipakai.map((r) => ({
        session_id: r.session_id,
        nomor: r.session_id ? (nomorBySesi.get(r.session_id) ?? null) : null,
        waktu: r.waktu,
        oleh: r.user_id ? (namaById.get(r.user_id) ?? null) : null,
        jumlah_item: r.jumlah_item,
        jumlah_selisih: r.jumlah_selisih,
        catatan: r.catatan,
        status: statusSesi(r),
        nilai: lihatBiaya ? ringkasNilaiOpname(barisNilai.get(r.session_id!) ?? []) : null,
      })),
    );
  })
  /** Detail satu sesi opname (fisik vs sistem vs selisih per bahan). */
  .get("/opname/sesi/:sessionId", async (c) => {
    const auth = c.get("auth");
    const rows = await db
      .select({
        id: stockOpnames.id,
        nama: ingredients.nama,
        satuan: ingredients.satuan,
        harga_beli: ingredients.hargaBeli,
        isi: ingredients.isi,
        system_qty: stockOpnames.systemQty,
        qty_fisik: stockOpnames.qty,
        selisih: stockOpnames.selisih,
        waktu: stockOpnames.createdAt,
        catatan: stockOpnames.catatan,
        user_id: stockOpnames.userId,
        penyesuaian_status: stockOpnames.penyesuaianStatus,
        disetujui_by: stockOpnames.disetujuiBy,
        foto_url: stockOpnames.klarifikasiFotoUrl,
        alasan: stockOpnames.klarifikasiCatatan,
        tolak_alasan: stockOpnames.tolakAlasan,
      })
      .from(stockOpnames)
      .innerJoin(ingredients, eq(stockOpnames.ingredientId, ingredients.id))
      .where(
        and(
          eq(stockOpnames.companyId, auth.company_id!),
          // Sesi opname MILIK satu cabang: tanpa syarat ini, kasir cabang lain
          // membaca selisih, catatan, dan pelakunya (terukur 200).
          syaratCabang(c, stockOpnames.branchId),
          eq(stockOpnames.sessionId, c.req.param("sessionId")),
        ),
      )
      .orderBy(desc(sql`abs(coalesce(${stockOpnames.selisih}, 0))`), ingredients.nama);
    if (rows.length === 0) throw new HTTPException(404, { message: "Sesi opname tidak ditemukan" });

    // agregat status dari baris (hanya baris berselisih yang butuh ACC)
    const agg = { n_menunggu: 0, n_disetujui: 0, n_ditolak: 0 };
    for (const r of rows) {
      const adaSelisih = Math.abs(r.selisih ?? 0) > 1e-9;
      if (r.penyesuaian_status === "menunggu" && adaSelisih) agg.n_menunggu++;
      else if (r.penyesuaian_status === "disetujui" && adaSelisih) agg.n_disetujui++;
      else if (r.penyesuaian_status === "ditolak") agg.n_ditolak++;
    }

    const reviewerId = rows.find((r) => r.disetujui_by)?.disetujui_by ?? null;
    const [oleh, ditinjau] = await Promise.all([
      rows[0].user_id
        ? db.select({ nama: users.nama }).from(users).where(eq(users.id, rows[0].user_id))
        : Promise.resolve([]),
      reviewerId
        ? db.select({ nama: users.nama }).from(users).where(eq(users.id, reviewerId))
        : Promise.resolve([]),
    ]);

    const nomorSesi = await nomorUntukRefs(db, auth.company_id!, [c.req.param("sessionId")]);
    // NILAI RUPIAH (2026-12-02) — hanya owner/admin (angka biaya).
    const lihatBiaya = bolehLihatBiaya(auth.role);
    const items = rows.map((r) => {
      const harga_satuan = lihatBiaya ? hargaSatuanOpname(r.harga_beli, r.isi) : null;
      return {
        id: r.id,
        nama: r.nama,
        satuan: r.satuan,
        system_qty: r.system_qty,
        qty_fisik: r.qty_fisik,
        selisih: r.selisih,
        penyesuaian_status: r.penyesuaian_status,
        foto_url: r.foto_url,
        alasan: r.alasan,
        tolak_alasan: r.tolak_alasan,
        harga_satuan,
        nilai_selisih: lihatBiaya
          ? nilaiBarisOpname({ selisih: r.selisih, penyesuaian_status: r.penyesuaian_status, harga_satuan })
          : null,
      };
    });
    return c.json({
      session_id: c.req.param("sessionId"),
      nomor: nomorSesi.get(c.req.param("sessionId")) ?? null,
      waktu: rows[0].waktu,
      oleh: oleh[0]?.nama ?? null,
      catatan: rows[0].catatan,
      status: statusSesi(agg),
      ditinjau_oleh: ditinjau[0]?.nama ?? null,
      nilai: lihatBiaya ? ringkasNilaiOpname(items) : null,
      items,
    });
  })
  /**
   * ACC (setujui) SATU sesi opname — HANYA owner/admin. Semua baris berselisih
   * yang masih 'menunggu' jadi 'disetujui' → selisih diterapkan ke stok
   * (baseline saldo). Tanpa langkah klarifikasi. Idempoten.
   */
  .post("/opname/sesi/:sessionId/acc", requireRole("owner", "admin"), async (c) => {
    const auth = c.get("auth");
    const sessionId = c.req.param("sessionId");
    // Body opsional { ids?: string[] }. Parse toleran: banyak pemanggil (verify,
    // tombol "ACC semua") POST tanpa body.
    const body = (await c.req.json().catch(() => ({}))) as { ids?: unknown };
    const ids = Array.isArray(body?.ids)
      ? body.ids.filter((x): x is string => typeof x === "string")
      : [];
    const [ada] = await db
      .select({ id: stockOpnames.id })
      .from(stockOpnames)
      .where(
        and(eq(stockOpnames.companyId, auth.company_id!), eq(stockOpnames.sessionId, sessionId)),
      )
      .limit(1);
    if (!ada) throw new HTTPException(404, { message: "Sesi opname tidak ditemukan" });
    // Per produk (ids diberikan): ACC baris itu saja, tanpa syarat status (boleh
    // membalik baris yang tadinya ditolak), dibatasi ke baris berselisih. Tanpa
    // ids: ACC semua baris berselisih yang masih 'menunggu' (perilaku lama).
    const filter =
      ids.length > 0
        ? and(
            eq(stockOpnames.companyId, auth.company_id!),
            eq(stockOpnames.sessionId, sessionId),
            inArray(stockOpnames.id, ids),
            sql`abs(coalesce(${stockOpnames.selisih}, 0)) > 1e-9`,
          )
        : and(
            eq(stockOpnames.companyId, auth.company_id!),
            eq(stockOpnames.sessionId, sessionId),
            eq(stockOpnames.penyesuaianStatus, "menunggu"),
          );
    const updated = await db
      .update(stockOpnames)
      .set({
        penyesuaianStatus: "disetujui",
        klarifikasiStatus: "sudah",
        disetujuiBy: auth.sub,
        disetujuiAt: new Date(),
        tolakAlasan: null,
      })
      .where(filter)
      .returning({ id: stockOpnames.id });
    return c.json({ ok: true, jumlah: updated.length });
  })
  /**
   * Tolak SATU sesi opname — HANYA owner/admin. Baris berselisih yang 'menunggu'
   * jadi 'ditolak' — stok TIDAK berubah (hitungan fisik dibuang). Idempoten.
   */
  .post(
    "/opname/sesi/:sessionId/tolak",
    requireRole("owner", "admin"),
    zValidator(
      "json",
      z.object({
        alasan: z.string().nullish(),
        ids: z.array(z.string().uuid()).max(500).optional(),
      }).strict(),
    ),
    async (c) => {
      const auth = c.get("auth");
      const sessionId = c.req.param("sessionId");
      const body = c.req.valid("json");
      const ids = body.ids ?? [];
      const [ada] = await db
        .select({ id: stockOpnames.id })
        .from(stockOpnames)
        .where(
          and(eq(stockOpnames.companyId, auth.company_id!), eq(stockOpnames.sessionId, sessionId)),
        )
        .limit(1);
      if (!ada) throw new HTTPException(404, { message: "Sesi opname tidak ditemukan" });
      // Per produk (ids diberikan): Tolak baris itu saja, tanpa syarat status
      // (boleh membalik baris yang tadinya disetujui), dibatasi ke baris
      // berselisih. Tanpa ids: Tolak semua baris berselisih yang masih 'menunggu'.
      const filter =
        ids.length > 0
          ? and(
              eq(stockOpnames.companyId, auth.company_id!),
              eq(stockOpnames.sessionId, sessionId),
              inArray(stockOpnames.id, ids),
              sql`abs(coalesce(${stockOpnames.selisih}, 0)) > 1e-9`,
            )
          : and(
              eq(stockOpnames.companyId, auth.company_id!),
              eq(stockOpnames.sessionId, sessionId),
              eq(stockOpnames.penyesuaianStatus, "menunggu"),
            );
      const updated = await db
        .update(stockOpnames)
        .set({
          penyesuaianStatus: "ditolak",
          klarifikasiStatus: "sudah",
          tolakAlasan: body.alasan ?? null,
          disetujuiBy: auth.sub,
          disetujuiAt: new Date(),
        })
        .where(filter)
        .returning({ id: stockOpnames.id });
      return c.json({ ok: true, jumlah: updated.length });
    },
  )
  /**
   * Hapus SATU sesi opname dari riwayat — HANYA owner/admin. Menghapus semua
   * baris sesi. Bila sesi sudah disetujui (jadi baseline saldo), menghapusnya
   * mengembalikan saldo seolah opname itu tak pernah ada (recompute otomatis).
   */
  .delete("/opname/sesi/:sessionId", requireRole("owner", "admin"), async (c) => {
    const auth = c.get("auth");
    const sessionId = c.req.param("sessionId");
    const deleted = await db
      .delete(stockOpnames)
      .where(
        and(
          eq(stockOpnames.companyId, auth.company_id!),
          eq(stockOpnames.sessionId, sessionId),
          isNotNull(stockOpnames.sessionId),
        ),
      )
      .returning({ id: stockOpnames.id });
    if (deleted.length === 0) {
      throw new HTTPException(404, { message: "Sesi opname tidak ditemukan" });
    }
    return c.json({ ok: true, jumlah: deleted.length });
  })
  .get("/opname", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    const rows = await db
      .select({
        id: stockOpnames.id,
        ingredient_id: stockOpnames.ingredientId,
        bahan: ingredients.nama,
        qty: stockOpnames.qty,
        opname_date: stockOpnames.opnameDate,
        catatan: stockOpnames.catatan,
        created_at: stockOpnames.createdAt,
      })
      .from(stockOpnames)
      .innerJoin(ingredients, eq(stockOpnames.ingredientId, ingredients.id))
      .where(
        and(eq(stockOpnames.companyId, auth.company_id!), eq(stockOpnames.branchId, branchId)),
      )
      .orderBy(desc(stockOpnames.createdAt), desc(stockOpnames.id))
      .limit(BATAS_OPNAME_BARIS + 1);
    /*
     * BATAS YANG DIAKUI, ditulis di sini supaya tak terbaca lebih baik dari
     * kenyataannya: rute ini TAK DIBACA klien mana pun hari ini — tak ada
     * layar web yang memanggilnya, dan `docs/API-CONTRACT.md` pun tak
     * menyebutnya (ia hanya diketuk verify-api). Headernya tetap dipasang
     * karena murah dan benar, tapi jangan salah baca ini sebagai "sudah
     * sampai ke mata orang". Terdaftar beralasan di `pemotongan-terungkap`.
     */
    return c.json(potongLarik(c, rows, BATAS_OPNAME_BARIS));
  });
