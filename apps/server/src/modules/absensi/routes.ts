import { bulanQueryAtau, tanggalQuery } from "../../lib/tanggal-query";
import { zValidator } from "../../lib/validator";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import {
  capAbsenBerikutnya,
  jarakMeter,
  sesiHadirTerbuka,
  terlambatMenit,
  type AbsenResult,
  type JadwalHari,
  type CapAbsen,
  type AbsensiRow,
  type PengajuanKategori,
  type RekapAbsenDto,
  type StatusHadirDto,
  type RekapAbsenHari,
  type RekapAbsenRow,
} from "@kakarut/shared";
import { db } from "../../db/client";
import { kunciAntrean } from "../../lib/kunci";
import { attendances, branches, companies, jadwalKerja, memberships, users } from "../../db/schema";
import { tanggalDi } from "../../lib/time";
import { requireRole, resolveBranchId, type AppEnv, cabangDariQuery} from "../../middleware/auth";
import { menitLokal } from "../gaji/service";
import { jadwalPadaRentang } from "../jadwal-kerja/routes";
import {
  jumlahHari,
  pengajuanDisetujuiPadaRentang,
  tanggalDalamRentang,
} from "../pengajuan/routes";
import {
  clientRefField,
  denganKlaimIdempoten,
  deviceIdField,
} from "../sync/idempoten";

/** Koordinat perangkat — divalidasi terhadap radius titik cabang bila diatur. */
const KoordinatBody = {
  /** foto swafoto bukti absen (URL upload) — WAJIB (anti-titip absen) */
  foto_url: z.string().trim().min(1, "Foto absen wajib dilampirkan"),
  lat: z.number().min(-90).max(90).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
  /** idempotensi antarjalur (online ↔ /sync) — UUID v4 dari perangkat, opsional */
  client_ref: clientRefField,
  device_id: deviceIdField,
};
/** Absen operator (pindai QR / ketik kode karyawan). */
export const ClockBody = z.object({ kode: z.string().trim().min(1), ...KoordinatBody }).strict();
/** Absen SENDIRI (tombol absen di aplikasi) — tanpa kode, atas nama pemanggil. */
export const SelfBody = z.object(KoordinatBody).strict();

/** `db` atau transaksinya — sama seperti `produksi/log.ts` & `dokumen/nomor.ts`. */
type DbAtauTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

async function timezoneOf(companyId: string): Promise<string> {
  const [company] = await db
    .select({ timezone: companies.timezone })
    .from(companies)
    .where(eq(companies.id, companyId));
  return company?.timezone ?? "Asia/Jakarta";
}

/**
 * Radius absen: bila titik lokasi cabang diatur, absen HANYA diterima dalam
 * radius itu — perangkat wajib mengirim koordinat GPS. Mengembalikan nama
 * cabang + jarak (m) atau null bila cabang tanpa titik lokasi.
 */
export async function cekRadius(
  branchId: string,
  lat: number | null | undefined,
  lng: number | null | undefined,
): Promise<{ jarakM: number | null; namaCabang: string }> {
  const [lok] = await db
    .select({
      nama: branches.nama,
      latitude: branches.latitude,
      longitude: branches.longitude,
      radius: branches.radiusAbsenM,
    })
    .from(branches)
    .where(eq(branches.id, branchId));
  const namaCabang = lok?.nama ?? "";
  if (lok?.latitude != null && lok.longitude != null) {
    if (lat == null || lng == null) {
      throw new HTTPException(400, {
        message: `Absen di ${namaCabang} butuh lokasi — izinkan akses GPS lalu coba lagi`,
      });
    }
    const jarakM = Math.round(jarakMeter(lat, lng, lok.latitude, lok.longitude));
    if (jarakM > lok.radius) {
      throw new HTTPException(400, {
        message: `Di luar radius absen ${namaCabang}: jarak ${jarakM} m (maks ${lok.radius} m)`,
      });
    }
    return { jarakM, namaCabang };
  }
  return { jarakM: null, namaCabang };
}

/**
 * SHIFT YANG MELEWATI TENGAH MALAM.
 *
 * Alternasi masuk↔keluar dulu dicari HANYA di tanggal cap itu sendiri. Untuk
 * shift tutup — masuk 22:00, pulang 02:00 — cap pulangnya jatuh di tanggal
 * BERIKUTNYA, yang belum punya cap apa pun. Tak ada cap sebelumnya berarti
 * "masuk", jadi cap pulang itu tercatat sebagai MASUK KEDUA.
 *
 * Terukur pada server sungguhan, satu shift malam (22:00 → 02:00 WIB):
 *
 *   19 Agu · hadir · masuk 22:00 · keluar —
 *   20 Agu · hadir · masuk 02:00 · keluar —
 *   hadir = 2
 *
 * Satu shift jadi DUA hari hadir, dua-duanya tanpa cap pulang. Sisi sebaliknya
 * juga terukur: pada 00:30 — masih di tengah shift, belum pulang —
 * `sedangHadir` menjawab TIDAK (tanggal 20 Agu belum punya cap), jadi kasir
 * yang sedang berdiri di kasirnya ditolak membuka laci dengan "Absen masuk
 * dulu sebelum buka kasir".
 *
 * Keduanya satu sebab: alternasi dikurung di dalam satu tanggal kalender,
 * padahal sesi hadirnya tidak. `sesiHadirTerbuka` di @kakarut/shared yang kini
 * memutuskan — satu aturan, dipakai kedua jalur.
 *
 * Kedua kueri "cap terakhir di tanggal sebelumnya" dibatasi `lt(waktu, acuan)`:
 * karena cap pulang MEWARISI tanggal masuknya, sebuah cap bertanggal kemarin
 * bisa saja berwaktu sesudah saat yang sedang dinilai (mis. saat sinkron
 * susulan menilai ulang pukul 00:30).
 */

/**
 * Cap terakhir milik seorang karyawan di cabang ini pada TANGGAL SEBELUM
 * `tanggal`, dan sebelum waktu `acuan`. Dipakai kedua jalur di atas untuk
 * menemukan sesi yang dibuka di hari sebelumnya.
 */
async function capHariSebelumnya(
  /**
   * WAJIB transaksi yang sama dengan penulisnya. Bacaan ini ikut memutuskan
   * tipe cap berikutnya, jadi kalau ia terjadi di LUAR kunci, penahannya cuma
   * hiasan: dua permintaan tetap bisa memutuskan dari bacaan yang sama.
   */
  exec: DbAtauTx,
  companyId: string,
  branchId: string,
  userId: string,
  tanggal: string,
  acuan: Date,
): Promise<CapAbsen | null> {
  const [row] = await exec
    .select({
      tipe: attendances.tipe,
      waktu: attendances.waktu,
      attendDate: attendances.attendDate,
    })
    .from(attendances)
    .where(
      and(
        eq(attendances.companyId, companyId),
        eq(attendances.branchId, branchId),
        eq(attendances.userId, userId),
        lt(attendances.attendDate, tanggal),
        lt(attendances.waktu, acuan),
      ),
    )
    .orderBy(desc(attendances.waktu), desc(attendances.id))
    .limit(1);
  return row ? { tipe: row.tipe, waktu_ms: row.waktu.getTime(), tanggal: row.attendDate } : null;
}

/**
 * Catat cap masuk/keluar untuk seorang karyawan di cabang: tentukan tipe dari
 * cap terakhir HARI INI di cabang itu (branch-scoped, konsisten dgn ringkasan
 * GET), lalu sisipkan baris absensi. Mengembalikan AbsenResult.
 */
export async function catatAbsen(opts: {
  companyId: string;
  branchId: string;
  userId: string;
  employeeCode: string;
  nama: string;
  namaCabang: string;
  fotoUrl: string;
  jarakM: number | null;
  /** waktu kejadian (sinkron offline); bila kosong pakai waktu server */
  waktu?: Date;
}): Promise<AbsenResult> {
  const tz = await timezoneOf(opts.companyId);
  /*
   * BACA → PUTUSKAN → TULIS, DAN KETIGANYA DI DALAM SATU KUNCI.
   *
   * Tipe cap berikutnya adalah fungsi dari cap TERAKHIR — alternasi murni:
   * terakhir "masuk" → "keluar", selain itu → "masuk". Tanpa penahan, dua
   * permintaan bersamaan membaca cap terakhir yang SAMA, memutuskan tipe yang
   * SAMA, lalu menulis dua-duanya.
   *
   * TERUKUR lewat HTTP sebelum kunci ini ada — dua `POST /absensi/saya`
   * SERENTAK ber-`client_ref` berbeda, dari keadaan "belum absen", tiga kali
   * berturut-turut:
   *
   *     masuk -> masuk    ·  rekap `keluar`: null   (3 dari 3)
   *
   * Orangnya tercatat datang dan TIDAK PERNAH PULANG. Empat ketukan serentak
   * menghasilkan `masuk -> keluar -> keluar -> masuk`.
   *
   * KENAPA `denganKlaimIdempoten` TAK MENUTUPNYA. Kedua rute di bawah memang
   * berklaim `client_ref`, dan itu menutup pengiriman ULANG permintaan yang
   * sama. Ketukan ganda di kios bersama — atau ponsel yang menyinkronkan cap
   * offline saat orangnya menekan tombol kios — adalah dua permintaan yang
   * memang BERBEDA: dua `client_ref`, dua klaim, dua-duanya lolos.
   *
   * KENAPA BUKAN INDEKS UNIK. Alternasi tak bisa ditulis sebagai kesamaan
   * kolom — seseorang boleh punya banyak pasang masuk/keluar dalam sehari —
   * jadi tak ada tupel yang bisa dijadikan unik. Ini persis pembagian yang
   * sudah ditulis `lib/kunci.ts`: aturan yang melarang baris BARU harus
   * dikunci atas NAMA aturannya.
   *
   * KUNCINYA TANPA TANGGAL, dan itu disengaja: sesi hadir melintasi tengah
   * malam (`sesiHadirTerbuka` + `BATAS_LINTAS_HARI_JAM`), jadi lingkup
   * invariannya (perusahaan, cabang, orang) — bukan (…, tanggal). Cap pukul
   * 00:30 yang menutup sesi kemarin harus menunggu giliran yang sama dengan
   * cap yang membukanya.
   */
  const ins = await db.transaction(async (tx) => {
    await kunciAntrean(tx, "absen", opts.companyId, opts.branchId, opts.userId);
    /*
     * STEMPELNYA DIAMBIL DI DALAM KUNCI, dan itu bukan kerapian.
     *
     * Versi pertama perbaikan ini memasang kuncinya tapi membiarkan `waktu`
     * jatuh ke bawaan kolom, `now()` — yang di Postgres adalah waktu
     * TRANSAKSI DIMULAI, bukan waktu barisnya ditulis. Urutan transaksi
     * dimulai TIDAK sama dengan urutan kunci diberikan: empat permintaan bisa
     * memulai transaksinya pada t1<t2<t3<t4 lalu mendapat giliran kunci dalam
     * urutan lain. Keputusannya berselang-seling dengan benar — sebab tiap
     * pemegang kunci membaca cap terakhir yang sudah ter-commit — tapi
     * `waktu` yang tersimpan mengurutkannya kembali ke urutan MULAI. Dibaca
     * ulang menurut `waktu`, alternasinya patah lagi.
     *
     * TERUKUR sesudah kunci dipasang dan sebelum stempel ini dipindahkan:
     * **5 dari 25** putaran empat-ketukan-serentak melanggar alternasi
     * (mis. `masuk@41.340 → masuk@41.347 → keluar@41.348 → masuk@41.350`).
     * Kuncinya benar; yang salah jam yang dipakai menuliskannya.
     *
     * `new Date()` di sini dievaluasi SESUDAH kunci dipegang, jadi ia menaik
     * searah urutan giliran — dan baris yang ditulis selalu lebih baru
     * daripada baris yang baru saja dibacanya.
     */
    const acuan = opts.waktu ?? new Date();
    const tanggal = tanggalDi(tz, acuan);
    const [last] = await tx
      .select({ tipe: attendances.tipe, waktu: attendances.waktu })
      .from(attendances)
      .where(
        and(
          eq(attendances.companyId, opts.companyId),
          eq(attendances.branchId, opts.branchId),
          eq(attendances.userId, opts.userId),
          eq(attendances.attendDate, tanggal),
          // untuk cap susulan (offline), alternasi masuk/keluar dihitung dari cap
          // yang waktunya SEBELUM cap ini (bukan cap terbaru absolut)
          ...(opts.waktu ? [lt(attendances.waktu, opts.waktu)] : []),
        ),
      )
      .orderBy(desc(attendances.waktu), desc(attendances.id))
      .limit(1);
    const { tipe, tanggal_sesi } = capAbsenBerikutnya(
      last ? { tipe: last.tipe, waktu_ms: last.waktu.getTime(), tanggal } : null,
      last
        ? null
        : await capHariSebelumnya(tx, opts.companyId, opts.branchId, opts.userId, tanggal, acuan),
      acuan.getTime(),
    );
    const [baris] = await tx
      .insert(attendances)
      .values({
        companyId: opts.companyId,
        branchId: opts.branchId,
        userId: opts.userId,
        tipe,
        attendDate: tanggal_sesi ?? tanggal,
        fotoUrl: opts.fotoUrl,
        // SELALU disebut — bukan lagi jatuh ke bawaan `now()` kolomnya, yang
        // adalah waktu transaksi DIMULAI dan karena itu tak searah dengan
        // urutan giliran kunci. Untuk cap susulan (offline) nilainya sama
        // seperti sebelumnya: `opts.waktu`.
        waktu: acuan,
      })
      .returning({ waktu: attendances.waktu });
    return { ...baris, tipe };
  });
  const tipe = ins.tipe;
  return {
    user_id: opts.userId,
    nama: opts.nama,
    employee_code: opts.employeeCode,
    tipe,
    waktu: ins.waktu.toISOString(),
    branch_nama: opts.namaCabang,
    jarak_m: opts.jarakM,
    foto_url: opts.fotoUrl,
  };
}

/**
 * Apakah karyawan SEDANG HADIR (sudah absen masuk & belum absen keluar) di
 * cabang tsb — dipakai gerbang buka-shift kasir: kasir wajib absen dulu.
 * Cap absen terakhir = 'masuk' → hadir; 'keluar' atau belum ada → tidak.
 *
 * Sesi hadir tidak selalu duduk di satu tanggal kalender, jadi bila tanggal
 * `pada` belum punya cap sama sekali, cap terakhir kemarin ikut dilihat lewat
 * `sesiHadirTerbuka` — aturan yang sama persis dengan yang dipakai `catatAbsen`.
 * Tanpa itu kasir shift malam ditolak membuka laci sesudah lewat tengah malam,
 * padahal ia sudah absen masuk dan belum pulang.
 */
export async function sedangHadir(
  companyId: string,
  branchId: string,
  userId: string,
  /**
   * Waktu acuan — tanggal bisnisnya yang diperiksa. Default kini (jalur online).
   * Sinkron offline WAJIB mengisinya dengan `waktu` kejadian: shift yang dibuka
   * kemarin tapi baru disinkron hari ini harus dinilai dari absen KEMARIN.
   */
  pada: Date = new Date(),
): Promise<boolean> {
  const tanggal = tanggalDi(await timezoneOf(companyId), pada);
  const [last] = await db
    .select({ tipe: attendances.tipe, waktu: attendances.waktu })
    .from(attendances)
    .where(
      and(
        eq(attendances.companyId, companyId),
        eq(attendances.branchId, branchId),
        eq(attendances.userId, userId),
        eq(attendances.attendDate, tanggal),
      ),
    )
    .orderBy(desc(attendances.waktu), desc(attendances.id))
    .limit(1);
  const buka = sesiHadirTerbuka(
    last ? { tipe: last.tipe, waktu_ms: last.waktu.getTime(), tanggal } : null,
    // `db`, bukan transaksi: `sedangHadir` hanya MEMBACA — ia tak memutuskan
    // apa pun yang lalu ditulis, jadi tak ada balapan untuk ditahan di sini.
    last ? null : await capHariSebelumnya(db, companyId, branchId, userId, tanggal, pada),
    pada.getTime(),
  );
  return buka !== null;
}

/**
 * Nilai SATU tanggal pada rekap seorang karyawan.
 *
 * `jendela` adalah rentang yang boleh dihitung untuk orang itu: sejak ia
 * bergabung sampai ia keluar, dan tidak pernah melewati hari yang sudah lewat.
 * `akhir` null = bulannya belum dimulai sama sekali.
 *
 * JENDELA ITU BERLAKU UNTUK CUTI/LIBUR JUGA, bukan cuma alpa.
 *
 * Layar rekap sudah mencetak kontraknya untuk pembacanya: "Tanggal yang belum
 * lewat, sebelum karyawan bergabung, dan setelah ia keluar TIDAK PERNAH
 * DIHITUNG." Dulu hanya cabang `alpa` yang menurutinya; cabang izin dilewati
 * sebelum jendelanya sempat diperiksa, jadi janji itu dilanggar di ketiga
 * arahnya sekaligus.
 *
 * Terukur pada server sungguhan — bergabung 08-08, cuti 08-12..08-17 disetujui,
 * lalu KELUAR 08-14:
 *
 *   alpa = 4   → berhenti di hari kerja terakhirnya (benar)
 *   cuti = 6   → termasuk 08-15, 08-16, 08-17
 *
 * Tiga hari cuti berbayar untuk orang yang sudah tidak bekerja di sana, di baris
 * yang justru dibaca pemilik untuk menghitung gaji — dan barisnya memanjang
 * melewati tanggal keluarnya, jadi ia terlihat seperti masih karyawan. Sisi
 * sebaliknya sama: cuti yang di-ACC untuk tanggal SEBELUM ia bergabung ikut
 * terhitung.
 *
 * Cap absen sengaja TIDAK ikut dijendelai: ia fakta sejarah — kalau capnya ada,
 * orangnya memang di sana. Membuangnya akan menyembunyikan kehadiran yang
 * sungguh terjadi, bukan merapikan hitungan.
 */
export function nilaiHariRekap(
  tanggal: string,
  cap: { masuk: string | null; keluar: string | null; masuk_menit?: number | null } | undefined,
  izin: { jenis: "cuti" | "libur"; kategori: PengajuanKategori } | undefined,
  jendela: { mulai: string; akhir: string | null },
  /**
   * JADWAL KERJA (2026-12-11). null/undefined = belum dijadwalkan → aturan
   * lama persis (outlet buka tiap hari). Jadwal LIBUR tanpa cap → `libur`
   * berkategori null (bukan alpa); ada cap pada hari libur → tetap hadir,
   * ditandai `di_luar_jadwal`. Pengajuan yang disetujui tetap menang atas
   * jadwal, sama seperti sebelumnya ia menang atas alpa.
   */
  jadwal?: JadwalHari | null,
): RekapAbsenHari {
  const j = jadwal ?? null;
  const tambahan = { jadwal: j, terlambat_menit: null, di_luar_jadwal: false };
  if (cap) {
    return {
      tanggal,
      status: "hadir",
      kategori: null,
      masuk: cap.masuk,
      keluar: cap.keluar,
      jadwal: j,
      terlambat_menit: terlambatMenit(j, cap.masuk_menit ?? null),
      di_luar_jadwal: j?.libur === true,
    };
  }
  const dalamJendela =
    jendela.akhir !== null && tanggal >= jendela.mulai && tanggal <= jendela.akhir;
  if (!dalamJendela) {
    return { tanggal, status: "kosong", kategori: null, masuk: null, keluar: null, ...tambahan };
  }
  if (izin) {
    return { tanggal, status: izin.jenis, kategori: izin.kategori, masuk: null, keluar: null, ...tambahan };
  }
  if (j?.libur) {
    return { tanggal, status: "libur", kategori: null, masuk: null, keluar: null, ...tambahan };
  }
  return { tanggal, status: "alpa", kategori: null, masuk: null, keluar: null, ...tambahan };
}

/**
 * Absensi karyawan. Dua jalur:
 *  - POST /       : STASIUN pindai — admin/kasir memindai QR / ketik kode
 *    karyawan; baris dicatat atas nama pemilik kode, bukan operator.
 *  - POST /saya   : ABSEN SENDIRI — semua peran (termasuk TIM) menekan tombol
 *    absen di aplikasi; dicatat atas nama pemanggil sendiri (tak bisa titip).
 * Keduanya tunduk pada radius titik cabang + wajib foto swafoto.
 */
export const absensiRoutes = new Hono<AppEnv>()
  .post("/", requireRole("owner", "admin", "cashier"), zValidator("json", ClockBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    const { data, baru } = await denganKlaimIdempoten(
      {
        companyId: auth.company_id!,
        clientRef: body.client_ref,
        userId: auth.sub,
        deviceId: body.device_id ?? null,
        tipe: "absen_stasiun",
      },
      async () => {
        const branchId = await resolveBranchId(c);
        const { lat, lng, foto_url } = body;
        const kode = body.kode.trim();
        const { jarakM, namaCabang } = await cekRadius(branchId, lat, lng);

        // Resolusi karyawan lewat kode (case-insensitive) dalam perusahaan pemanggil.
        // Karyawan terarsip diperlakukan seperti tidak ditemukan (sudah keluar).
        const [m] = await db
          .select({
            userId: memberships.userId,
            kode: memberships.employeeCode,
            nama: users.nama,
            isActive: users.isActive,
          })
          .from(memberships)
          .innerJoin(users, eq(memberships.userId, users.id))
          .where(
            and(
              eq(memberships.companyId, auth.company_id!),
              sql`upper(${memberships.employeeCode}) = upper(${kode})`,
              isNull(memberships.archivedAt),
            ),
          );
        if (!m) throw new HTTPException(404, { message: `Kode karyawan "${kode}" tidak ditemukan` });
        if (!m.isActive) throw new HTTPException(400, { message: `${m.nama} berstatus nonaktif` });

        return await catatAbsen({
          companyId: auth.company_id!,
          branchId,
          userId: m.userId,
          employeeCode: m.kode ?? kode,
          nama: m.nama,
          namaCabang,
          fotoUrl: foto_url,
          jarakM,
        });
      },
    );
    return c.json(data, baru ? 201 : 200);
  })
  // Absen SENDIRI — atas nama pemanggil (auth.sub). Aman untuk peran tim: tak
  // ada kode yang bisa dititipkan; server memakai keanggotaan pemanggil.
  .post("/saya", zValidator("json", SelfBody), async (c) => {
    const auth = c.get("auth");
    const body = c.req.valid("json");
    const { data, baru } = await denganKlaimIdempoten(
      {
        companyId: auth.company_id!,
        clientRef: body.client_ref,
        userId: auth.sub,
        deviceId: body.device_id ?? null,
        tipe: "absen_saya",
      },
      async () => {
        const branchId = await resolveBranchId(c);
        const { lat, lng, foto_url } = body;
        const { jarakM, namaCabang } = await cekRadius(branchId, lat, lng);

        const [m] = await db
          .select({
            kode: memberships.employeeCode,
            nama: users.nama,
            isActive: users.isActive,
          })
          .from(memberships)
          .innerJoin(users, eq(memberships.userId, users.id))
          .where(
            and(
              eq(memberships.companyId, auth.company_id!),
              eq(memberships.userId, auth.sub),
              isNull(memberships.archivedAt),
            ),
          );
        if (!m) {
          throw new HTTPException(403, { message: "Akun Anda bukan karyawan aktif cabang ini" });
        }
        if (!m.kode) {
          throw new HTTPException(400, {
            message: "Kode karyawan Anda belum diatur — hubungi admin",
          });
        }
        if (!m.isActive) throw new HTTPException(400, { message: "Akun Anda berstatus nonaktif" });

        return await catatAbsen({
          companyId: auth.company_id!,
          branchId,
          userId: auth.sub,
          employeeCode: m.kode,
          nama: m.nama,
          namaCabang,
          fotoUrl: foto_url,
          jarakM,
        });
      },
    );
    return c.json(data, baru ? 201 : 200);
  })
  /**
   * STATUS HADIR SAYA di cabang ini — jawaban yang sama persis dengan yang
   * dipakai gerbang `POST /shift/buka` (`sedangHadir`).
   *
   * Ada karena `GET /absensi` dikurung satu tanggal kalender, sedangkan sesi
   * hadir tidak. Kasir shift malam pada pukul 00:30 tidak punya baris di daftar
   * HARI INI — cap masuknya bertanggal kemarin — jadi layar menyimpulkan "belum
   * absen" dan menyodorkan tombol Absen Sekarang. Menekannya justru mencatat
   * KELUAR (cap bergantian) dan MENUTUP sesi yang sedang berjalan; sejak itu
   * gerbangnya menolak sungguhan. Persis kelas cacat yang dicabut ronde
   * sebelumnya di berkas yang sama, lewat pintu lain.
   */
  .get("/status", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    const hadir = await sedangHadir(auth.company_id!, branchId, auth.sub);
    const dto: StatusHadirDto = { hadir };
    return c.json(dto);
  })
  // Ringkasan absensi hari ini (atau ?tanggal=YYYY-MM-DD) di cabang: jam masuk
  // pertama & jam keluar terakhir per karyawan.
  .get("/", async (c) => {
    const auth = c.get("auth");
    const branchId = await resolveBranchId(c);
    // Satu rumah dengan seluruh param tanggal lain (`lib/tanggal-query`).
    // Pemeriksaan lokal di sini sudah BENAR sejak awal — ia salah satu dari
    // dua situs (dari 36) yang menolak alih-alih diam; yang berubah cuma
    // rumahnya, supaya tak ada aturan kedua yang bisa menyimpang.
    const tanggal =
      tanggalQuery(c, "tanggal") ?? tanggalDi(await timezoneOf(auth.company_id!));
    const rows = await db
      .select({
        user_id: attendances.userId,
        nama: users.nama,
        employee_code: memberships.employeeCode,
        masuk: sql<string | null>`min(${attendances.waktu}) filter (where ${attendances.tipe} = 'masuk')`,
        keluar: sql<string | null>`max(${attendances.waktu}) filter (where ${attendances.tipe} = 'keluar')`,
        // foto pada cap masuk PERTAMA & keluar TERAKHIR (urut waktu)
        foto_masuk: sql<
          string | null
        >`(array_agg(${attendances.fotoUrl} order by ${attendances.waktu}) filter (where ${attendances.tipe} = 'masuk'))[1]`,
        foto_keluar: sql<
          string | null
        >`(array_agg(${attendances.fotoUrl} order by ${attendances.waktu} desc) filter (where ${attendances.tipe} = 'keluar'))[1]`,
      })
      .from(attendances)
      .innerJoin(users, eq(attendances.userId, users.id))
      .leftJoin(
        memberships,
        and(
          eq(memberships.userId, attendances.userId),
          eq(memberships.companyId, attendances.companyId),
        ),
      )
      .where(
        and(
          eq(attendances.companyId, auth.company_id!),
          eq(attendances.branchId, branchId),
          eq(attendances.attendDate, tanggal),
        ),
      )
      .groupBy(attendances.userId, users.nama, memberships.employeeCode)
      .orderBy(sql`min(${attendances.waktu})`);
    const dto: AbsensiRow[] = rows.map((r) => ({
      user_id: r.user_id,
      nama: r.nama,
      employee_code: r.employee_code ?? null,
      masuk: r.masuk ? new Date(r.masuk).toISOString() : null,
      keluar: r.keluar ? new Date(r.keluar).toISOString() : null,
      foto_masuk: r.foto_masuk ?? null,
      foto_keluar: r.foto_keluar ?? null,
    }));
    return c.json(dto);
  })
  /**
   * REKAP ABSEN SEBULAN — khusus owner/admin (gerbang INLINE: grup `/absensi/*`
   * sengaja terbuka untuk 6 peran karena semua orang absen sendiri, tapi rekap
   * lintas karyawan setara laporan manajemen).
   *
   * Query: `?bulan=YYYY-MM` (default bulan berjalan di zona waktu perusahaan),
   * `?branch_id=` (`all` = semua cabang), `?status=aktif|arsip|semua`
   * (bawaan `aktif` — karyawan yang sudah keluar tak ikut mengotori rekap).
   *
   * Aturan hitung (`nilaiHariRekap`):
   *   ada cap absen           → hadir (+ terlambat / di luar jadwal)
   *   pengajuan DISETUJUI     → cuti / libur
   *   jadwal kerja LIBUR      → libur (kategori null)
   *   selain itu (dan sudah lewat) → alpa — termasuk tanggal yang belum
   *     dijadwalkan: tanpa jadwal berlaku aturan lama "outlet buka tiap hari"
   *   di luar jendela hitung  → kosong (tak pernah dihitung)
   * Jendela hitung per karyawan dipotong tanggal bergabung & tanggal diarsipkan
   * supaya karyawan baru/keluar tak terlihat alpa sebulan penuh.
   */
  .get("/rekap", requireRole("owner", "admin", "hrd"), async (c) => {
    const auth = c.get("auth");
    const tz = await timezoneOf(auth.company_id!);
    const hariIni = tanggalDi(tz);

    // Bulan yang ADA tapi tak sah dibalas 400 bernama, bukan diam-diam
    // dijatuhkan ke bulan berjalan — terukur `?bulan=NGAWUR` memulangkan
    // jumlah baris yang SAMA dengan bulan yang benar, jadi tak ada satu pun
    // tanda bahwa pilihannya diabaikan.
    // Bawaan yang JUJUR: balasan rekap menyebut `bulan`/`dari`/`sampai` yang
    // benar-benar dipakai, jadi layar tak pernah memajang bulan yang tak
    // dipilih. Kontraknya dipaku verify-api sejak lama.
    const bulan = bulanQueryAtau(c, "bulan", hariIni.slice(0, 7));
    const [th, bl] = bulan.split("-").map(Number);
    const jumlahHariBulan = new Date(Date.UTC(th, bl, 0)).getUTCDate();
    const dari = `${bulan}-01`;
    const sampai = `${bulan}-${String(jumlahHariBulan).padStart(2, "0")}`;
    // Batas kanan jendela: hari ini bila bulan berjalan, akhir bulan bila sudah lewat.
    const batasHitung = hariIni < dari ? null : hariIni < sampai ? hariIni : sampai;

    const branchId = (await cabangDariQuery(c)) ?? undefined;

    // (1) Karyawan mana yang masuk daftar — `?status=`:
    //   aktif (bawaan) : keanggotaan belum diarsipkan — daftar kerja sehari-hari
    //   arsip          : sudah keluar, TAPI keluarnya pada/sesudah bulan ini.
    //                    Yang keluar tahun lalu tak punya satu pun hari kerja di
    //                    bulan ini — barisnya cuma titik-titik, jadi disembunyikan.
    //   semua          : gabungan keduanya.
    const statusQ = c.req.query("status");
    const status: "aktif" | "arsip" | "semua" =
      statusQ === "arsip" || statusQ === "semua" ? statusQ : "aktif";
    /**
     * Saringan KASAR di SQL: sudah keluar atau belum. Batas BULAN-nya sengaja
     * TIDAK dikerjakan di sini.
     *
     * Dulu batasnya `archived_at >= '<awal bulan>T00:00:00Z'` — tengah malam
     * UTC, padahal seluruh endpoint ini bekerja dalam zona perusahaan. Untuk
     * Asia/Jakarta (UTC+7) keduanya berselisih 7 jam, jadi karyawan yang
     * diarsipkan antara 00:00–07:00 waktu setempat pada tanggal 1 dianggap
     * "keluar bulan lalu" dan LENYAP dari rekap arsip bulan itu.
     */
    const saringStatus =
      status === "aktif"
        ? isNull(memberships.archivedAt)
        : status === "arsip"
          ? isNotNull(memberships.archivedAt)
          : undefined;

    const karyawanMentah = await db
      .select({
        user_id: users.id,
        nama: users.nama,
        employee_code: memberships.employeeCode,
        role: memberships.role,
        cabang: branches.nama,
        bergabung: memberships.createdAt,
        arsip: memberships.archivedAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .leftJoin(branches, eq(branches.id, memberships.branchId))
      .where(
        and(
          eq(memberships.companyId, auth.company_id!),
          branchId ? eq(memberships.branchId, branchId) : undefined,
          saringStatus,
          // Owner tak wajib absen: dulu ia terhitung "tidak hadir" tiap hari
          // sebulan penuh (laporan uji 31 Okt 2026). Absen owner yang memang
          // dicatat tetap terlihat di Absensi harian.
          ne(memberships.role, "owner"),
        ),
      )
      .orderBy(users.nama);

    // Yang baru bergabung SETELAH bulan ini berakhir tak punya hari kerja di
    // sini — tanpa ini barisnya muncul berisi titik-titik semua. Disaring di
    // memori (bukan SQL) agar konversi zona waktunya persis sama dengan
    // perhitungan `mulaiHitung` di bawah.
    //
    // Batas bulan untuk yang SUDAH KELUAR ikut di sini, alasannya sama persis:
    // dibandingkan sebagai TANGGAL SETEMPAT, bukan sebagai timestamp UTC. Yang
    // keluar sebelum bulan ini tak punya satu pun hari kerja di dalamnya, jadi
    // barisnya cuma titik-titik dan disembunyikan.
    const karyawan = karyawanMentah.filter(
      (k) =>
        tanggalDi(tz, k.bergabung) <= sampai &&
        (k.arsip == null || tanggalDi(tz, k.arsip) >= dari),
    );

    /**
     * (2) Absensi bulan itu, satu baris per (karyawan, tanggal).
     *
     * DISARING PER ORANG, BUKAN PER CABANG. Tiga tabel di rekap ini memakai
     * makna `branch_id` yang BERBEDA:
     *   - `memberships.branchId`  — penugasan BERJALAN, bisa diubah kapan saja
     *                               lewat `PATCH /users/:id` (pindah cabang)
     *   - `attendances.branchId`  — FAKTA SEJARAH: di mana cap itu terjadi
     *   - `leaveRequests.branchId`— POTRET saat pengajuan dikirim
     *
     * Daftar karyawannya sudah diambil dari yang pertama. Menyaring cap dengan
     * yang kedua membuat keduanya berselisih persis saat seseorang dipindah
     * cabang: cap dari sebelum pindah masih bercabang LAMA, jadi ia dibuang —
     * dan tanggal yang sebenarnya HADIR turun jadi ALPA di rekap cabang baru.
     * Di rekap cabang lama orangnya bahkan tak muncul sama sekali, jadi
     * riwayatnya tak bisa dilihat dari mana pun kecuali "Semua cabang".
     *
     * Menyaring dengan `idKaryawan` menegakkan sifat yang seharusnya: memilih
     * cabang hanya mengubah SIAPA yang terdaftar, tidak pernah mengubah angka
     * siapa pun yang terdaftar.
     */
    const idKaryawan = karyawan.map((k) => k.user_id);
    const cap =
      idKaryawan.length === 0
        ? []
        : await db
            .select({
              user_id: attendances.userId,
              tanggal: attendances.attendDate,
              masuk: sql<string | null>`min(${attendances.waktu}) filter (where ${attendances.tipe} = 'masuk')`,
              keluar: sql<string | null>`max(${attendances.waktu}) filter (where ${attendances.tipe} = 'keluar')`,
            })
            .from(attendances)
            .where(
              and(
                eq(attendances.companyId, auth.company_id!),
                inArray(attendances.userId, idKaryawan),
                gte(attendances.attendDate, dari),
                lte(attendances.attendDate, sampai),
              ),
            )
            .groupBy(attendances.userId, attendances.attendDate);

    const petaCap = new Map<
      string,
      { masuk: string | null; keluar: string | null; masuk_menit: number | null }
    >();
    for (const r of cap) {
      petaCap.set(`${r.user_id}|${r.tanggal}`, {
        masuk: r.masuk ? new Date(r.masuk).toISOString() : null,
        keluar: r.keluar ? new Date(r.keluar).toISOString() : null,
        masuk_menit: r.masuk ? menitLokal(tz, r.tanggal, new Date(r.masuk)) : null,
      });
    }
    const petaJadwal = await jadwalPadaRentang(auth.company_id!, dari, sampai, idKaryawan);

    // (3) Cuti/libur DISETUJUI yang bertindih bulan ini → tebar per tanggal.
    // Per ORANG, dengan alasan yang sama seperti (2): `leaveRequests.branchId`
    // adalah potret saat mengajukan, jadi cuti yang sudah di-ACC ikut lenyap —
    // dan jatuh jadi ALPA — begitu pemohonnya dipindah cabang.
    const izin = await pengajuanDisetujuiPadaRentang(
      auth.company_id!,
      dari,
      sampai,
      idKaryawan,
    );
    const petaIzin = new Map<string, { jenis: "cuti" | "libur"; kategori: PengajuanKategori }>();
    for (const p of izin) {
      const mulai = p.mulai < dari ? dari : p.mulai;
      const selesai = p.selesai > sampai ? sampai : p.selesai;
      for (const t of tanggalDalamRentang(mulai, selesai)) {
        petaIzin.set(`${p.userId}|${t}`, {
          jenis: p.jenis,
          kategori: p.kategori as PengajuanKategori,
        });
      }
    }

    const semuaTanggal = tanggalDalamRentang(dari, sampai);
    const rows: RekapAbsenRow[] = karyawan.map((k) => {
      // Jendela per karyawan: sejak bergabung sampai diarsipkan (atau batas bulan).
      const mulaiHitung = (() => {
        const gabung = tanggalDi(tz, k.bergabung);
        return gabung > dari ? gabung : dari;
      })();
      const akhirHitung = (() => {
        if (!batasHitung) return null;
        if (!k.arsip) return batasHitung;
        const keluar = tanggalDi(tz, k.arsip);
        return keluar < batasHitung ? keluar : batasHitung;
      })();

      let hadir = 0;
      let alpa = 0;
      let cuti = 0;
      let libur = 0;
      let terlambat = 0;
      let diLuarJadwal = 0;
      const harian: RekapAbsenHari[] = semuaTanggal.map((tanggal) => {
        const kunci = `${k.user_id}|${tanggal}`;
        const hari = nilaiHariRekap(
          tanggal,
          petaCap.get(kunci),
          petaIzin.get(kunci),
          { mulai: mulaiHitung, akhir: akhirHitung },
          petaJadwal.get(kunci),
        );
        if (hari.terlambat_menit != null) terlambat++;
        if (hari.di_luar_jadwal) diLuarJadwal++;
        if (hari.status === "hadir") hadir++;
        else if (hari.status === "cuti") cuti++;
        else if (hari.status === "libur") libur++;
        else if (hari.status === "alpa") alpa++;
        return hari;
      });

      return {
        user_id: k.user_id,
        nama: k.nama,
        employee_code: k.employee_code ?? null,
        role: k.role,
        cabang: k.cabang ?? null,
        arsip_pada: k.arsip ? k.arsip.toISOString() : null,
        hadir,
        tidak_hadir: alpa,
        cuti,
        libur,
        terlambat,
        di_luar_jadwal: diLuarJadwal,
        harian,
      };
    });

    const dto: RekapAbsenDto = {
      bulan,
      dari,
      sampai,
      hari: jumlahHariBulan,
      hari_terhitung: batasHitung ? jumlahHari(dari, batasHitung) : 0,
      rows,
    };
    return c.json(dto);
  });
