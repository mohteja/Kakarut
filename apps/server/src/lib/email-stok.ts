import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import {
  BATAS_BAHAN_EMAIL_STOK,
  JAM_EMAIL_STOK,
  jumlahBahanStok,
  lolosAtribut,
  lolosHtml,
  type BahanStokEmail,
  type CabangStokEmail,
} from "@kakarut/shared";
import { db } from "../db/client";
import { branches, companies, memberships, peringatanTerkirim, users } from "../db/schema";
import { env } from "../config/env";
import { kirimEmailDiam } from "../modules/mail/service";
import { hitungSaldoCabang } from "../modules/stok/service";
import { awalHariDi, tanggalDi, waktuDi } from "./time";

/**
 * EMAIL STOK HARIAN (2026-12) — layar Stok sudah tahu bahan mana yang menipis
 * atau habis, tapi hanya orang yang membukanya yang ikut tahu. Berkas ini
 * mendatangi owner & admin: tiap pagi pukul `JAM_EMAIL_STOK` (zona waktu
 * usaha), SATU email berisi bahan menipis/habis per cabang — dan tak ada
 * email sama sekali bila semuanya aman.
 *
 * Status dihitung `hitungSaldoCabang`, rumah yang SAMA dengan layar Stok dan
 * lencana menu, jadi email tak mungkin berkata lain dari layar.
 */

const kunciPeringatan = (companyId: string) => `email-stok:${companyId}`;

/** Bahan menipis/habis per cabang (toko & dapur pusat; kantor tak menyimpan stok). */
export async function isiEmailStok(companyId: string): Promise<CabangStokEmail[]> {
  const daftar = await db
    .select({ id: branches.id, nama: branches.nama })
    .from(branches)
    .where(and(eq(branches.companyId, companyId), eq(branches.isActive, true), ne(branches.tipe, "kantor")))
    .orderBy(asc(branches.nama), asc(branches.id));
  const keluar: CabangStokEmail[] = [];
  for (const b of daftar) {
    const baris = (await hitungSaldoCabang(companyId, b.id)).filter((r) => r.status !== "aman");
    if (!baris.length) continue;
    const urut = baris.sort(
      (x, y) =>
        (x.status === "habis" ? 0 : 1) - (y.status === "habis" ? 0 : 1) || x.nama.localeCompare(y.nama, "id"),
    );
    const bahan: BahanStokEmail[] = urut.slice(0, BATAS_BAHAN_EMAIL_STOK).map((r) => ({
      nama: r.nama,
      saldo: r.saldo,
      satuan: r.satuan,
      stok_minimum: r.stok_minimum,
      status: r.status === "habis" ? "habis" : "menipis",
    }));
    keluar.push({
      branch_id: b.id,
      nama: b.nama,
      habis: baris.filter((r) => r.status === "habis").length,
      menipis: baris.filter((r) => r.status === "menipis").length,
      bahan,
      terpotong: baris.length > BATAS_BAHAN_EMAIL_STOK,
    });
  }
  return keluar;
}

/** Owner & admin AKTIF perusahaan ini — penerima email stok. */
export async function penerimaEmailStok(companyId: string): Promise<{ email: string; nama: string }[]> {
  return db
    .select({ email: users.email, nama: users.nama })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(memberships.companyId, companyId),
        inArray(memberships.role, ["owner", "admin"]),
        isNull(memberships.archivedAt),
        eq(users.isActive, true),
        isNull(users.deletedAt),
      ),
    )
    .orderBy(asc(users.email));
}

/** Kapan email stok perusahaan ini terakhir diproses (null = belum pernah). */
export async function emailStokTerakhir(companyId: string): Promise<Date | null> {
  const [r] = await db
    .select({ waktu: peringatanTerkirim.terakhirAt })
    .from(peringatanTerkirim)
    .where(eq(peringatanTerkirim.key, kunciPeringatan(companyId)));
  return r?.waktu ?? null;
}

const angka = (n: number) => new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(n);

/** Isi email — fungsi murni, diuji tanpa SMTP. */
export function suratStok(o: {
  usaha: string;
  tanggal: string;
  cabang: CabangStokEmail[];
  tautan: string | null;
}): { subject: string; html: string; text: string } {
  const habis = o.cabang.reduce((n, c) => n + c.habis, 0);
  const menipis = o.cabang.reduce((n, c) => n + c.menipis, 0);
  const ringkas = [habis ? `${habis} habis` : "", menipis ? `${menipis} menipis` : ""]
    .filter(Boolean)
    .join(", ");
  const barisBahan = (b: BahanStokEmail) =>
    `${b.status === "habis" ? "HABIS" : "menipis"} — ${b.nama}: sisa ${angka(b.saldo)} ${b.satuan}` +
    (b.stok_minimum > 0 ? ` (minimum ${angka(b.stok_minimum)})` : "");
  const sisa = (c: CabangStokEmail) => jumlahBahanStok(c) - c.bahan.length;
  const text = [
    `Stok ${o.usaha} pagi ini (${o.tanggal}): ${ringkas}.`,
    "",
    ...o.cabang.flatMap((c) => [
      `${c.nama}:`,
      ...c.bahan.map((b) => `  - ${barisBahan(b)}`),
      ...(c.terpotong ? [`  … dan ${sisa(c)} bahan lainnya`] : []),
      "",
    ]),
    o.tautan ? `Buka halaman Stok: ${o.tautan}` : "Buka menu Stok di aplikasi.",
    "Email ini dikirim karena email stok harian dinyalakan pemilik usaha (Pengaturan → Perusahaan).",
  ].join("\n");
  const html =
    `<p><b>Stok ${lolosHtml(o.usaha)} pagi ini</b> (${lolosHtml(o.tanggal)}): ${lolosHtml(ringkas)}.</p>` +
    o.cabang
      .map(
        (c) =>
          `<h3 style="margin:16px 0 4px">${lolosHtml(c.nama)}</h3><ul style="margin:0">` +
          c.bahan
            .map(
              (b) =>
                (b.status === "habis" ? '<li style="color:#b91c1c">' : "<li>") +
                `${lolosHtml(barisBahan(b))}</li>`,
            )
            .join("") +
          (c.terpotong ? `<li>… dan ${lolosHtml(sisa(c))} bahan lainnya</li>` : "") +
          "</ul>",
      )
      .join("") +
    (o.tautan ? `<p><a href="${lolosAtribut(o.tautan)}">Buka halaman Stok</a></p>` : "") +
    `<p style="color:#78716c;font-size:12px">Email ini dikirim karena email stok harian dinyalakan pemilik usaha (Pengaturan → Perusahaan).</p>`;
  return { subject: `Stok ${o.usaha}: ${ringkas}`, html, text };
}

/** Sudah lewat jam kirim di zona usaha? (jam "HH:MM" dibanding leksikografis) */
export function sudahWaktunya(zona: string, sekarang: Date): boolean {
  return waktuDi(zona, sekarang) >= `${String(JAM_EMAIL_STOK).padStart(2, "0")}:00`;
}

/**
 * Klaim hak kirim HARI INI secara atomik — satu email per perusahaan per hari
 * walau beberapa instance server memeriksa bersamaan (pola `klaimKirim` di
 * `backup-peringatan.ts`).
 */
async function klaimHariIni(companyId: string, awalHari: Date, sekarang: Date): Promise<boolean> {
  const res = await db.execute<{ key: string }>(sql`
    INSERT INTO peringatan_terkirim ("key", terakhir_at)
    VALUES (${kunciPeringatan(companyId)}, ${sekarang})
    ON CONFLICT ("key") DO UPDATE SET terakhir_at = ${sekarang}
    WHERE peringatan_terkirim.terakhir_at < ${awalHari}
    RETURNING "key"
  `);
  return (res.rows?.length ?? 0) > 0;
}

/** Satu putaran penjaga: kirim untuk tiap perusahaan yang sudah waktunya. Tak pernah melempar. */
export async function periksaEmailStok(sekarang = new Date()): Promise<number> {
  const daftar = await db
    .select({ id: companies.id, nama: companies.nama, zona: companies.timezone })
    .from(companies)
    .where(and(eq(companies.emailStokAktif, true), eq(companies.isActive, true)))
    .orderBy(asc(companies.id));
  let terkirim = 0;
  for (const co of daftar) {
    try {
      if (!sudahWaktunya(co.zona, sekarang)) continue;
      const tanggal = tanggalDi(co.zona, sekarang);
      if (!(await klaimHariIni(co.id, awalHariDi(co.zona, tanggal), sekarang))) continue;
      const cabang = await isiEmailStok(co.id);
      if (!cabang.length) continue; // semua aman → tak ada email
      const surat = suratStok({
        usaha: co.nama,
        tanggal,
        cabang,
        tautan: env.APP_BASE_URL ? `${env.APP_BASE_URL.replace(/\/$/, "")}/stok` : null,
      });
      for (const p of await penerimaEmailStok(co.id)) {
        if (await kirimEmailDiam({ to: p.email, ...surat }, "email-stok")) terkirim++;
      }
    } catch (e) {
      console.warn(`Email stok ${co.id}:`, e instanceof Error ? e.message : String(e));
    }
  }
  return terkirim;
}

/**
 * Penjaga berkala: cek pertama 3 menit sesudah boot, lalu tiap 10 menit.
 * Putaran tak boleh menumpuk: pagi pertama banyak tenant bisa memakan lebih
 * dari 10 menit (saldo dihitung per cabang); tick yang jatuh saat putaran
 * sebelumnya masih jalan dilewati — klaim harian sudah mencegah email dobel,
 * ini mencegah beban dobel.
 */
export function jadwalkanEmailStok(): void {
  let sedangJalan = false;
  const jalan = () => {
    if (sedangJalan) return;
    sedangJalan = true;
    void periksaEmailStok()
      .catch((e) => console.warn("Penjaga email stok:", e instanceof Error ? e.message : String(e)))
      .finally(() => {
        sedangJalan = false;
      });
  };
  setTimeout(jalan, 3 * 60_000).unref();
  setInterval(jalan, 10 * 60_000).unref();
}
