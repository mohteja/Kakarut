import { randomInt } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { Tx } from "../../db/client";
import { profilNegara, type JenisUsaha, type Negara, type ZonaWaktu } from "@kakarut/shared";
import { branches, companies, invitations, memberships, menuCategories } from "../../db/schema";
import { seedKategoriBahanPerusahaan } from "../kategori-bahan/service";
import { seedMejaDefault } from "../meja/defaults";
import { seedUnitsPerusahaan } from "../satuan/service";
import { resolveKodeKaryawan } from "../users/service";

/** Kasir, tim, kitchen & bar wajib punya cabang (mirror aturan Kelola Karyawan). */
const WAJIB_CABANG = new Set(["cashier", "tim", "kitchen", "bar"]);

function slugDasar(nama: string): string {
  return nama.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "usaha";
}

/** Slug unik: coba slug dasar, lalu tambah sufiks acak bila sudah dipakai. */
async function slugUnik(tx: Tx, nama: string): Promise<string> {
  const dasar = slugDasar(nama);
  for (let i = 0; i < 20; i += 1) {
    const kandidat = i === 0 ? dasar : `${dasar}-${randomInt(1000, 9999)}`;
    const [ada] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.slug, kandidat));
    if (!ada) return kandidat;
  }
  return `${dasar}-${randomInt(100000, 999999)}`;
}

/**
 * Buat perusahaan baru + cabang Pusat + seed bawaan (meja, satuan, kategori
 * bahan) dan jadikan user sebagai OWNER. Mirror alur admin-tenants tapi
 * self-service (slug auto-unik). Mengembalikan companyId.
 */
export async function buatPerusahaanUntuk(
  tx: Tx,
  opts: {
    nama: string;
    userId: string;
    jenis_usaha: JenisUsaha;
    alamat: string;
    telepon: string;
    timezone: ZonaWaktu;
    /** bawaan Indonesia; pemanggil lama (admin, seed) tak perlu mengirimnya */
    negara?: Negara;
  },
): Promise<string> {
  const slug = await slugUnik(tx, opts.nama);
  /*
   * Di luar Indonesia zona dan pajaknya DIPASANG dari negara, bukan dipilih:
   * Saudi satu zona (Asia/Riyadh) dan VAT-nya wajib, jadi perusahaan lahir
   * dengan pajak menyala di tarif negaranya. Pemilik tetap bisa mengubah
   * tarifnya di Pengaturan bila undang-undangnya berubah.
   */
  const profil = profilNegara(opts.negara);
  const luarNegeri = profil.negara !== "ID";
  // Zona waktu ditulis HANYA di sini — satu-satunya saat ia boleh dipilih.
  const [company] = await tx
    .insert(companies)
    .values({
      nama: opts.nama,
      slug,
      plan: "lite",
      jenisUsaha: opts.jenis_usaha,
      alamat: opts.alamat,
      telepon: opts.telepon,
      timezone: luarNegeri ? profil.zonaBawaan : opts.timezone,
      negara: profil.negara,
      ...(luarNegeri && { pb1Enabled: true, pb1Rate: profil.tarifPajakBawaan }),
    })
    .returning();
  // Cabang Pusat ikut membawa alamat & telepon usaha: di mode Lite cabang itu
  // ADALAH usahanya, dan layar cabang tak semestinya kosong di hari pertama.
  const [branch] = await tx
    .insert(branches)
    .values({ companyId: company.id, nama: "Pusat", alamat: opts.alamat, telepon: opts.telepon })
    .returning();
  await seedMejaDefault(tx, company.id, branch.id);
  await seedUnitsPerusahaan(tx, company.id);
  await seedKategoriBahanPerusahaan(tx, company.id, opts.jenis_usaha);
  // Kategori MENU bawaan: form menu mewajibkan kategori, dan akun baru dulu
  // buntu di menu pertamanya (laporan uji 31 Okt 2026). Bisa diubah/dihapus.
  await tx
    .insert(menuCategories)
    .values([
      { companyId: company.id, nama: "Makanan", sortOrder: 1 },
      { companyId: company.id, nama: "Minuman", sortOrder: 2, jenis: "minuman" },
    ])
    .onConflictDoNothing();
  // Owner langsung dapat KODE KARYAWAN (barcode/QR absen) — sama seperti
  // karyawan yang dibuat owner & undangan; tanpa ini kolom Kode kosong dan
  // absen owner tak bisa dipindai.
  const employeeCode = await resolveKodeKaryawan(tx, company.id);
  await tx
    .insert(memberships)
    .values({ userId: opts.userId, companyId: company.id, role: "owner", employeeCode });
  return company.id;
}

/**
 * Usaha aktif MILIK akun ini (peran owner), atau null. Dipakai mengenali kiriman
 * ulang "Buat Perusahaan" dari halaman welcome.
 *
 * Usaha tempat ia hanya bekerja tidak dihitung: karyawan boleh membuat usahanya
 * sendiri. Usaha yang ditangguhkan juga tidak: `buatSesi` tak bisa membukanya,
 * jadi pemiliknya akan berputar di halaman welcome.
 */
export async function usahaMilik(tx: Tx, userId: string): Promise<string | null> {
  const [milik] = await tx
    .select({ companyId: memberships.companyId })
    .from(memberships)
    .innerJoin(companies, eq(companies.id, memberships.companyId))
    .where(
      and(
        eq(memberships.userId, userId),
        eq(memberships.role, "owner"),
        isNull(memberships.archivedAt),
        eq(companies.isActive, true),
      ),
    )
    .orderBy(desc(memberships.createdAt), desc(memberships.id))
    .limit(1);
  return milik?.companyId ?? null;
}

/**
 * Terima satu undangan pending: buat membership utk user + tandai accepted.
 * Idempoten thd membership (bila sudah anggota → pulihkan bila terarsip lalu
 * tandai). Mengembalikan companyId (untuk mengarahkan sesi) atau null bila
 * undangan tak lagi valid.
 */
export async function terimaUndangan(
  tx: Tx,
  invId: string,
  userId: string,
): Promise<string | null> {
  /*
   * `FOR UPDATE` — penjaga `status !== "pending"` di bawah ini hanya menangkap
   * percobaan BERURUTAN tanpa kunci barisnya.
   *
   * Dua penerimaan undangan yang SAMA di saat bersamaan sama-sama membaca
   * `pending` (READ COMMITTED tak memperlihatkan tulisan yang belum di-commit),
   * sama-sama tak menemukan membership, lalu sama-sama menyisipkannya. Yang
   * kedua ditolak `memberships_user_company_uq` — jadi DATANYA selamat, indeks
   * itu yang menyelamatkan — tapi transaksinya rollback dan pemanggil menerima
   * 500, padahal jalur berurutan sudah lama membalas 400 berpesan.
   *
   * Mengunci barisnya membuat yang kedua MENUNGGU, lalu membaca status yang
   * sudah `accepted` dan memulangkan null — persis jalur "sudah tidak berlaku"
   * yang sudah ada.
   */
  const [inv] = await tx
    .select()
    .from(invitations)
    .where(eq(invitations.id, invId))
    .for("update");
  if (!inv || inv.status !== "pending") return null;
  const [existing] = await tx
    .select({ id: memberships.id, archivedAt: memberships.archivedAt })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.companyId, inv.companyId)));
  if (existing) {
    if (existing.archivedAt) {
      await tx.update(memberships).set({ archivedAt: null }).where(eq(memberships.id, existing.id));
    }
  } else {
    if (WAJIB_CABANG.has(inv.role) && !inv.branchId) {
      throw new HTTPException(400, {
        message: "Cabang undangan sudah tidak ada — minta owner mengundang ulang",
      });
    }
    const employeeCode = await resolveKodeKaryawan(tx, inv.companyId);
    await tx.insert(memberships).values({
      userId,
      companyId: inv.companyId,
      role: inv.role,
      branchId: inv.branchId ?? null,
      employeeCode,
    });
  }
  await tx
    .update(invitations)
    .set({ status: "accepted", acceptedUserId: userId, acceptedAt: new Date() })
    .where(eq(invitations.id, invId));
  return inv.companyId;
}

/**
 * Auto-terima SEMUA undangan pending yang ditujukan ke email user (dipanggil
 * saat daftar / login pertama). Mengembalikan companyId pertama yang diikuti
 * (untuk mengarahkan sesi), atau null bila tak ada undangan.
 */
export async function autoTerimaUndanganEmail(
  tx: Tx,
  userId: string,
  email: string,
): Promise<string | null> {
  const pending = await tx
    .select({ id: invitations.id })
    .from(invitations)
    .where(and(eq(invitations.email, email), eq(invitations.status, "pending")))
    /*
     * URUTAN KUNCI YANG PASTI. Perulangan di bawah mengunci undangannya satu
     * per satu dan menahannya sampai transaksi selesai. Tanpa urutan yang
     * tetap, dua login serentak milik orang yang sama bisa mengunci dua
     * undangan dalam urutan berlawanan dan saling menunggu — Postgres
     * memutusnya sebagai deadlock, yaitu galat BARU yang justru lahir dari
     * kunci yang baru dipasang. Mengurutkannya membuat keduanya mengantre.
     */
    .orderBy(invitations.id);
  let pertama: string | null = null;
  for (const p of pending) {
    const cid = await terimaUndangan(tx, p.id, userId);
    if (cid && !pertama) pertama = cid;
  }
  return pertama;
}
