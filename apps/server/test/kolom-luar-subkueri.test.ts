/**
 * KOLOM LUAR YANG TERTANGKAP SUBKUERINYA SENDIRI.
 *
 * Di daftar kolom `select({...})` dan `returning({...})` atas SATU tabel,
 * drizzle merender kolom terinterpolasi TANPA nama tabelnya. Di dalam subkueri,
 * nama telanjang itu lebih dulu teresolusi ke tabel subkuerinya:
 *
 *   (SELECT count(*) FROM branches b WHERE b.company_id = ${companies.id})
 *                                    … WHERE b.company_id = "id"  → b.id
 *
 * Tak ada galat, tak ada keluhan tipe; angkanya saja yang salah. Sudah EMPAT
 * kali: ringkasan permintaan (`supBelum`, 2026-09), lalu tiga sekaligus di UAT
 * 2026-12-24 — pesanan QR terkunci oleh meja lain, tunai Operasional Cabang yang
 * tak pernah dikurangi refund nota campuran, dan daftar penyewa yang selalu
 * berbunyi 0 cabang 0 pengguna.
 *
 * YANG DIPERIKSA SYARAT SALAHNYA, bukan bentuknya: kolom luar itu bernama sama
 * dengan kolom sebuah tabel di dalam subkuerinya. Karena itu `rekapWindow` tak
 * dituduh — `sale_payments` tak punya `id` — dan hari seseorang menambahkannya,
 * penjaga ini merah tanpa perlu diubah.
 *
 * CARA MEMBETULKAN: tulis nama tabelnya, `companies.id`, bukan `${companies.id}`.
 *
 * BATAS: hanya potongan `sql` yang ditulis di berkas yang sama dengan kuerinya,
 * dan `FROM a, b` hanya terbaca tabel pertamanya.
 */
import { getTableColumns, getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import * as skema from "../src/db/schema";
import {
  barisDi,
  deklarasiTerlihat,
  jelajah,
  namaProperti,
  petaInduk,
  petaLingkup,
  uraikan,
  type Simpul,
} from "./util/ast";
import { sumberServer } from "./util/sql-mentah";

/** nama ekspor skema → nama tabel & kolomnya di database */
const TABEL = new Map<string, { nama: string; kolom: Map<string, string> }>();
/** nama tabel di database → nama kolom di database */
const KOLOM = new Map<string, Set<string>>();
for (const [ekspor, t] of Object.entries(skema)) {
  if (!is(t, PgTable)) continue;
  const kolom = new Map(Object.entries(getTableColumns(t)).map(([k, c]) => [k, c.name]));
  TABEL.set(ekspor, { nama: getTableName(t), kolom });
  KOLOM.set(getTableName(t), new Set(kolom.values()));
}

const PEMILIH = new Set(["select", "selectDistinct", "selectDistinctOn", "returning"]);
/** Kata yang boleh mengikuti nama tabel tanpa berarti alias. */
const BUKAN_ALIAS = /^(where|join|inner|left|right|full|cross|on|group|order|having|limit|union|for)$/i;

function templatSql(n: Simpul): boolean {
  if (n.type !== "TaggedTemplateExpression") return false;
  const tag = n.tag?.type === "TSInstantiationExpression" ? n.tag.expression : n.tag;
  return tag?.type === "Identifier" && tag.name === "sql";
}

/** Subkueri yang memuat posisi `p`, isi kurung terdalamnya dikosongkan. */
function subkueriDi(teks: string, p: number): string[] {
  const buka: number[] = [];
  for (let i = 0; i < p; i += 1) {
    if (teks[i] === "(") buka.push(i);
    else if (teks[i] === ")") buka.pop();
  }
  return buka
    .map((awal) => {
      let dalam = 0;
      let isi = "";
      for (let i = awal + 1; i < teks.length; i += 1) {
        if (teks[i] === ")" && dalam === 0) break;
        if (teks[i] === ")") dalam -= 1;
        isi += dalam > 0 ? " " : teks[i];
        if (teks[i] === "(") dalam += 1;
      }
      return isi;
    })
    .filter((isi) => /^\s*select\b/i.test(isi));
}

interface Temuan {
  tempat: string;
  kolom: string;
  oleh: string;
}

/** Kolom luar yang tertangkap, di satu templat `sql`. */
function periksaTemplat(n: Simpul, tempat: string): Temuan[] {
  const isian = n.quasi.expressions as Simpul[];
  const potong = (n.quasi.quasis as Simpul[]).map((q) => q.value.raw as string);
  const letak: number[] = [];
  let teks = potong[0] ?? "";
  isian.forEach((_, i) => {
    letak.push(teks.length);
    teks += `⟦${i}⟧${potong[i + 1] ?? ""}`;
  });
  return isian.flatMap((x, i): Temuan[] => {
    const milik = x.type === "MemberExpression" ? TABEL.get(x.object?.name) : undefined;
    const kolom = milik?.kolom.get(namaProperti(x) ?? "");
    if (!milik || !kolom) return [];
    for (const sub of subkueriDi(teks, letak[i]!)) {
      for (const m of sub.matchAll(/\b(?:from|join)\s+(?:⟦(\d+)⟧|"?(\w+)"?)(?:\s+(?:as\s+)?(\w+))?/gi)) {
        const nama = m[1] ? TABEL.get(isian[Number(m[1])]?.name)?.nama : m[2];
        const beralias = m[3] !== undefined && !BUKAN_ALIAS.test(m[3]);
        // Kolom milik tabel subkuerinya sendiri: memang itu yang dimaksud.
        if (nama === milik.nama && !beralias) return [];
        // Tabel yang tak dikenali dituduh juga: lebih baik ditanya daripada lolos.
        const punya = nama ? KOLOM.get(nama) : undefined;
        if (!punya || punya.has(kolom)) {
          return [{ tempat, kolom: `${x.object.name}.${namaProperti(x)}`, oleh: nama ?? "tabel tak dikenali" }];
        }
      }
    }
    return [];
  });
}

/** Seluruh kolom luar yang tertangkap di satu berkas, beserta jumlah templat yang diperiksa. */
function kolomTertangkap(nama: string, isi: string): { temuan: Temuan[]; diperiksa: number } {
  const akar = uraikan(nama, isi);
  const induk = petaInduk(akar);
  const lingkup = petaLingkup(akar, induk);
  const templat = new Set<Simpul>();

  // Hanya potongan TERLUAR: isian `sql` di dalam `sql` tetap bernama tabel.
  const kumpulkan = (n: Simpul | undefined, sudah: Set<Simpul>): void => {
    if (!n || sudah.has(n)) return;
    sudah.add(n);
    if (templatSql(n)) {
      templat.add(n);
      return;
    }
    if (n.type === "Identifier") {
      kumpulkan(deklarasiTerlihat(n, n.name, induk, lingkup)?.nilai, sudah);
      return;
    }
    if (n.type === "MemberExpression") {
      kumpulkan(n.object, sudah);
      return;
    }
    for (const [k, v] of Object.entries(n)) {
      if (k === "key" || k === "params" || k === "typeArguments") continue;
      for (const x of Array.isArray(v) ? v : [v]) {
        if (x && typeof x === "object" && typeof x.type === "string") kumpulkan(x, sudah);
      }
    }
  };

  jelajah(akar, (n) => {
    if (n.type !== "CallExpression" || !PEMILIH.has(namaProperti(n.callee) ?? "")) return;
    for (let k: Simpul = n, atas = induk.get(n); atas; k = atas, atas = induk.get(atas)) {
      const rantai = (atas.type === "MemberExpression" && atas.object === k) ||
        (atas.type === "CallExpression" && atas.callee === k);
      if (!rantai) break;
      // Begitu ada join, drizzle menulis nama tabelnya lengkap.
      if (namaProperti(atas)?.endsWith("Join")) return;
    }
    for (const a of n.arguments as Simpul[]) kumpulkan(a, new Set());
  });

  const bersarang = [...templat].filter((t) => /\bselect\b/i.test(isi.slice(t.start, t.end)));
  return {
    temuan: bersarang.flatMap((t) => periksaTemplat(t, `${nama}:${barisDi(isi, t.start)}`)),
    diperiksa: bersarang.length,
  };
}

describe("kolom luar di dalam subkueri tak tertangkap tabel subkuerinya", () => {
  it("premis: drizzle memang membuang nama tabelnya di select satu tabel", () => {
    const kueri = db.select({ x: sql`${skema.companies.id}` }).from(skema.companies).toSQL().sql;
    expect(kueri).toBe('select "id" from "companies"');
  });

  it("tak ada satu pun di seluruh server", () => {
    const hasil = sumberServer().map((b) => kolomTertangkap(b.nama, b.isi));
    // Kalau nol, penyisirnya yang buta, bukan kodenya yang bersih.
    expect(hasil.reduce((n, h) => n + h.diperiksa, 0)).toBeGreaterThan(5);
    expect(hasil.flatMap((h) => h.temuan)).toEqual([]);
  });

  describe("alatnya melihat", () => {
    const tertangkap = (kode: string) => kolomTertangkap("contoh.ts", kode).temuan.map((t) => `${t.kolom} oleh ${t.oleh}`);
    const daftar = (isi: string, ekor = "") => `db.select({ n: sql<number>\`${isi}\` }).from(companies)${ekor};`;
    const CABANG = "(SELECT count(*) FROM branches b WHERE b.company_id = ${companies.id})";

    it("kolom luar yang tertangkap", () => {
      expect(tertangkap(daftar(CABANG))).toEqual(["companies.id oleh branches"]);
    });

    it("tabel yang ditulis sebagai isian, dan yang masuk lewat JOIN", () => {
      expect(tertangkap(daftar("(select 1 from ${branches} b where b.company_id = ${companies.id})"))).toHaveLength(1);
      expect(
        tertangkap(
          "db.select({ n: sql`coalesce((select sum(p.nominal) from refund_payments p join sale_refunds r on r.id=p.refund_id where r.sale_id=${sales.id}),0)` }).from(sales);",
        ),
      ).toEqual(["sales.id oleh sale_refunds"]);
    });

    it("potongan yang disimpan di variabel, juga di `returning`", () => {
      const v = `const jumlah = sql<number>\`${CABANG}\`;`;
      expect(tertangkap(`${v} db.select({ n: jumlah.as("n") }).from(companies);`)).toHaveLength(1);
      expect(tertangkap(`${v} db.update(companies).set({ nama }).returning({ n: jumlah });`)).toHaveLength(1);
    });

    it("yang benar tak dituduh", () => {
      // nama tabelnya ditulis
      expect(tertangkap(daftar("(SELECT count(*) FROM branches b WHERE b.company_id = companies.id)"))).toEqual([]);
      // ada join
      expect(tertangkap(daftar(CABANG, ".innerJoin(users, eq(users.id, companies.ownerId))"))).toEqual([]);
      // tabel subkuerinya tak punya kolom bernama itu
      expect(
        tertangkap("db.select({ n: sql`(SELECT nominal FROM sale_payments WHERE sale_id = ${sales.id})` }).from(sales);"),
      ).toEqual([]);
      // kolom milik subkuerinya sendiri
      expect(tertangkap(daftar("(select max(${branches.id}) from ${branches} where company_id = companies.id)"))).toEqual([]);
      // di luar daftar kolom, nama tabelnya tetap ditulis drizzle
      expect(tertangkap(`db.select().from(companies).where(sql\`exists ${CABANG}\`);`)).toEqual([]);
    });
  });
});
