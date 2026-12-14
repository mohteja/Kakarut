import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * FAKTA YANG DISIMPAN SEBAGAI PENUNJUK HILANG SAAT YANG DITUNJUK DIHAPUS.
 *
 * `open_bills.sale_id` adalah FK ber-`ON DELETE SET NULL`. Ia dipakai bukan
 * sebagai penunjuk melainkan sebagai BUKTI SEBUAH PERISTIWA — "bill ini sudah
 * jadi penjualan". Begitu penjualannya dihapus permanen, Postgres menihilkan
 * penunjuknya, dan buktinya ikut hilang.
 *
 * TERUKUR ujung ke ujung lewat HTTP, dan pemicunya tindakan pemilik yang biasa
 * saja — mengosongkan Tempat Sampah:
 *
 *     bill dibayar          → sale_id terisi,  closed_at terisi
 *     penjualan dihapus     → sampah dikosongkan
 *     → sale_id = NULL,       closed_at TETAP terisi
 *
 *     GET /pesanan   → bill yang SUDAH DIBAYAR muncul lagi sebagai kartu
 *                      pesanan aktif di layar kasir/dapur
 *     bayar ulang    → {"sebab":"bill_dibatalkan"}, bukan "bill_sudah_dibayar"
 *
 * Yang kedua bukan salah kata. Catatan di `penjualan/service.ts` menulis
 * sendiri bedanya: `bill_sudah_dibayar` berarti kiriman ulangnya kembar dan
 * aman dibuang dari antrean; `bill_dibatalkan` berarti "membuang perintahnya
 * berarti kehilangan satu transaksi sungguhan". Jadi klien offline MENAHAN
 * perintah yang tak akan pernah berhasil.
 *
 * Perbaikannya memisahkan FAKTA dari PENUNJUK: `pernah_jadi_penjualan`.
 *
 * BATAS UJI INI: ia menjaga dua pemakai yang SUDAH diketahui, bukan menyapu
 * seluruh kode mencari pemakaian FK-nullable sebagai bukti peristiwa. Sapuan
 * begitu butuh tahu mana FK yang `SET NULL` — dan itu ada di katalog basis
 * data, bukan di kode. Yang bisa dijaga statis: daftar 18 FK `SET NULL` di
 * `schema.ts` tak bertambah diam-diam.
 */
const SRC = fileURLToPath(new URL("../src", import.meta.url));
const SCHEMA = readFileSync(join(SRC, "db/schema.ts"), "utf8");
const SERVICE = readFileSync(join(SRC, "modules/penjualan/service.ts"), "utf8");
const PESANAN = readFileSync(join(SRC, "modules/pesanan/routes.ts"), "utf8");

function berkasTs(dir: string): string[] {
  const keluar: string[] = [];
  for (const nama of readdirSync(dir)) {
    const p = join(dir, nama);
    if (statSync(p).isDirectory()) keluar.push(...berkasTs(p));
    else if (nama.endsWith(".ts")) keluar.push(p);
  }
  return keluar;
}

describe("bukti peristiwa tak boleh disimpan sebagai FK yang bisa dinihilkan", () => {
  it("premis: `open_bills.sale_id` memang FK ber-ON DELETE SET NULL", () => {
    // Kalau kebijakannya kelak berubah, seluruh alasan berkas ini berubah juga
    // — dan ia harus ditinjau ulang, bukan dibiarkan menjaga hantu.
    expect(SCHEMA).toMatch(/saleId:\s*uuid\("sale_id"\)[\s\S]{0,160}onDelete:\s*"set null"/);
  });

  it("kolom faktanya ada, notNull, dan berdefault", () => {
    // `notNull().default(false)` penting: tanpa default, baris lama jadi NULL
    // dan `eq(..., false)` tak pernah cocok — bill lama hilang dari layar.
    expect(SCHEMA).toMatch(
      /pernahJadiPenjualan:\s*boolean\("pernah_jadi_penjualan"\)\.notNull\(\)\.default\(false\)/,
    );
  });

  it("migrasinya MENGISI ULANG baris lama", () => {
    /*
     * Tanpa isi ulang, penerapan migrasinya SENDIRI yang memicu cacatnya: tiap
     * bill yang sudah dibayar berdiri dengan `false` dan sejak itu terbaca
     * "dibatalkan". Pemicunya bukan lagi penghapusan penjualan, melainkan
     * deploy-nya.
     */
    const dir = fileURLToPath(new URL("../drizzle", import.meta.url));
    const isi = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .join("\n");
    expect(isi, "kolom faktanya tak pernah dibuat migrasi").toContain("pernah_jadi_penjualan");
    expect(isi, "baris lama tak diisi ulang dari sale_id").toMatch(
      /UPDATE "open_bills" SET "pernah_jadi_penjualan" = true WHERE "sale_id" IS NOT NULL/,
    );
  });

  it("createSale MENANDAI faktanya saat menutup bill", () => {
    expect(SERVICE, "penutupan bill tak menandai pernahJadiPenjualan").toMatch(
      /closedAt: new Date\(\),[\s\S]{0,400}pernahJadiPenjualan: true/,
    );
  });

  it("alasan 409 diturunkan dari FAKTA, bukan dari penunjuknya saja", () => {
    // `bill.saleId` sendirian pernah jadi satu-satunya sumbernya — dan itu yang
    // membuat bill dibayar terbaca dibatalkan.
    expect(SERVICE).toMatch(/bill\.pernahJadiPenjualan \|\| bill\.saleId/);
    expect(SERVICE, "kolomnya harus ikut dibaca dari basis data").toMatch(
      /pernahJadiPenjualan: openBills\.pernahJadiPenjualan/,
    );
  });

  it("layar pesanan menyaring dengan FAKTA-nya juga", () => {
    expect(PESANAN, "filter pesanan masih bersandar pada saleId saja").toMatch(
      /eq\(openBills\.pernahJadiPenjualan, false\)/,
    );
    // …dan `isNull(saleId)` DIPERTAHANKAN: bill yang baru saja dibayar pada
    // deploy lama belum tentu sudah bertanda. Dua syarat, bukan penggantian.
    expect(PESANAN).toMatch(/isNull\(openBills\.saleId\)/);
  });

  it("daftar FK `SET NULL` tak bertambah tanpa ditinjau", () => {
    /*
     * 21 FK `ON DELETE SET NULL` di seluruh schema, dan tiap satu adalah medan
     * yang bisa berubah jadi null tanpa kode mana pun memintanya. Yang baru
     * wajib ditimbang: apakah ada yang membaca medan itu sebagai BUKTI, bukan
     * sekadar sebagai tautan?
     *
     * KE-19 (2026-09-04): `ingredient_logs.oleh_user_id`. DITIMBANG DAN AMAN,
     * dengan alasan yang bisa diperiksa: peristiwanya dibuktikan oleh BARISNYA
     * SENDIRI — `detail` (teks, tak bisa dinihilkan siapa pun) plus
     * `harga_lama/harga_baru/biaya_lama/biaya_baru`. `oleh_user_id` hanya
     * ATRIBUSI, dan satu-satunya pembacanya (`GET /bahan/:id/riwayat-resep`
     * → `RiwayatResepPanel`) merender nullnya dengan MENGHILANGKAN nama
     * pelakunya, bukan dengan mengubah arti barisnya. Karyawan yang dihapus
     * karena itu menghilangkan "siapa", tak pernah "apakah terjadi" — persis
     * pemisahan yang `pernah_jadi_penjualan` ada untuk menegakkan. Bentuknya
     * juga sama persis dengan `menu_price_logs.oleh_user_id` yang sudah
     * berdiri di daftar ini.
     *
     * KE-20 & KE-21 (2026-10-25): `sale_item_addons.addon_id` dan
     * `open_bill_item_addons.addon_id`. DITIMBANG DAN AMAN: snapshot add-on
     * membawa faktanya sendiri — `grup_nama`, `nama`, `harga`, `jumlah`,
     * `ingredient_id`, `qty_bahan` — dan itulah yang dibaca struk, papan,
     * bon, serta rekalkulasi. `addon_id` cuma tautan balik ke katalog (dan
     * kunci penanda baris, `tandaAddon`, yang memperlakukan null sebagai
     * "add-on yang sudah tak ada"). Add-on pun tak pernah dihapus keras.
     *
     * KE-22 (2026-11-08): `kasbon.dibuat_oleh_user_id` — siapa yang mencatat
     * pinjaman. DITIMBANG DAN AMAN: tak ada kode yang membacanya sebagai bukti
     * apa pun (sisa kasbon dihitung dari `kasbon_potongan`), bentuknya sama
     * dengan `menu_price_logs.oleh_user_id`.
     *
     * KE-23 (2026-11-11): `cek_stok_harian.user_id` — siapa yang mengecek.
     * DITIMBANG DAN AMAN: faktanya (`tanggal`, `sesuai`, `opname_session_id`)
     * ada di barisnya sendiri; `user_id` hanya nama di riwayat, null = nama
     * hilang, arti barisnya tetap.
     *
     * KE-24 (2026-11-11): `meja.ruangan_id` — ruangan denah tempat meja
     * berada. DITIMBANG DAN AMAN: ia TURUNAN posisi meja (dihitung ulang
     * tiap tata letak disimpan), bukan bukti peristiwa; ruangan dihapus →
     * meja cukup tampil di luar ruangan.
     *
     * KE-28..31 (2026-12-11): `mutasi_piutang.{branch_id, sale_id,
     * kas_shift_id, user_id}`. DITIMBANG DAN AMAN: faktanya — `perubahan`,
     * `jenis`, `metode`, `nomor`, `waktu` — tersimpan di barisnya sendiri,
     * dan saldo piutang dihitung HANYA dari `perubahan`. Keempat FK cuma
     * keterangan (di cabang mana, nota mana, kas shift mana, oleh siapa);
     * nota berpiutang pun tak bisa dihapus (`DELETE /penjualan/:id` → 409).
     *
     * KE-32..37 (2026-12-11): `reservasi.{meja_id, dibuat_oleh}` dan
     * `mutasi_dp_reservasi.{branch_id, sale_id, kas_shift_id, user_id}`.
     * DITIMBANG DAN AMAN: meja reservasi hanya rencana tempat duduk (meja
     * dihapus → reservasi tetap, tanpa meja); pembuatnya keterangan. Buku DP
     * sama dengan buku piutang: saldo dihitung HANYA dari `perubahan`, dan
     * `jenis`/`metode`/`nomor`/`waktu` tersimpan di barisnya sendiri; nota ber-DP
     * tak bisa dihapus (`DELETE /penjualan/:id` → 409).
     *
     * KE-38 & KE-39 (2026-12-11): `jadwal_kerja.shift_id` & `.diubah_oleh`.
     * DITIMBANG DAN AMAN: jam, nama shift, dan toleransinya DISALIN ke baris
     * jadwal — `shift_id` hanya penunjuk tampilan, rekap absen tak pernah
     * membacanya. `diubah_oleh` hanya nama penyusun terakhir.
     *
     * KE-40 & KE-41 (2026-12-14): `uat_login_links.{branch_id, created_by}`.
     * DITIMBANG DAN AMAN: tautan login UAT bukan bukti peristiwa — ia alat uji
     * sekali pakai. `branch_id` hanya menyetel cabang sesi uji (cabang hilang →
     * tautan tetap, dinilai ulang saat ditukar lewat `cabangSahUntuk`);
     * `created_by` hanya nama pembuat tautan. Tak ada kode yang membaca
     * keduanya sebagai catatan yang harus awet.
     */
    const jumlah = (SCHEMA.match(/onDelete:\s*"set null"/g) ?? []).length;
    expect(
      jumlah,
      "jumlah FK ON DELETE SET NULL berubah. Untuk yang baru: adakah kode yang " +
        "membacanya sebagai BUKTI sebuah peristiwa? Kalau ya, faktanya harus " +
        "disimpan terpisah — lihat `pernah_jadi_penjualan`",
    ).toBe(43); // uat_login_links: 2 FK keterangan (KE-40 & KE-41). jadwal_kerja: 2 FK keterangan (KE-38 & KE-39). biaya.rutin_id hanya penanda "rutin ini sudah dicatat bulan itu" — bila rutinnya hilang, catatan biayanya (nominal, kategori, bulan) tetap utuh. ulasan.ditindaklanjuti_oleh hanya nama penindak; waktunya disimpan sendiri (ditindaklanjuti_at). reservasi + mutasi_dp_reservasi: 6 FK keterangan (KE-32..37). mutasi_piutang: 4 FK keterangan (lihat KE-28..31). pesanan_meja_qr menyimpan keputusan diterima walau nota dihapus. pembayaran_meja mempertahankan status lunas, transaksi gateway dan nominal saat nota dihapus. mutasi_poin menyimpan nomor nota walau FK sale_id dilepas.
  });

  it("PASANGAN: pemindainya membaca berkas yang benar & tak hijau karena kosong", () => {
    expect(SCHEMA.length).toBeGreaterThan(10_000);
    expect(berkasTs(SRC).length).toBeGreaterThan(50);
    expect(SERVICE).toContain("createSale");
    expect(PESANAN).toContain("openBills");
  });
});
