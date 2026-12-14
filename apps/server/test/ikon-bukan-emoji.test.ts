import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { butaKomentar } from "../src/scripts/buta-komentar";

/**
 * IKON ANTARMUKA ADALAH IKON GARIS, BUKAN EMOJI.
 *
 * Sampai 2026-12-12 halaman-halaman web memakai emoji sebagai ikon: "📦 Stok",
 * "⚙️ Setelan Gaji", "🚚 Kirim" — 600-an tempat. Emoji digambar PERANGKATNYA,
 * jadi tombol yang sama tampil tiga rupa di Android, iPhone, dan Windows,
 * berwarna-warni di sebelah teks satu warna, dan sebagian (🔳, 🗂) tampil
 * sebagai kotak kosong di ponsel lama. Semuanya diganti `<Ikon i={…Icon} />`
 * (`components/Ikon.tsx`, lucide) yang ikut warna dan ukuran teksnya.
 *
 * Uji ini menjaga supaya emoji tak merayap kembali lewat tombol baru. Ia
 * BUKAN larangan emoji: yang tersisa di bawah punya alasan masing-masing, dan
 * alasannya ditulis supaya orang berikutnya bisa menilai apakah kasusnya sama.
 *
 * YANG TIDAK DIJANJIKAN: uji ini membaca teks sumber. Emoji yang datang dari
 * DATA (nama kategori "🍛 Makanan" yang diketik pemilik) bukan urusannya, dan
 * memang tak boleh disentuh — itu tulisan pemakai, bukan ikon antarmuka.
 */
const AKAR = fileURLToPath(new URL("../../../", import.meta.url));
const WEB = "apps/web/src/";

function semuaSumber(dir: string): string[] {
  const hasil: string[] = [];
  for (const nama of readdirSync(dir)) {
    const p = dir + nama;
    if (statSync(p).isDirectory()) hasil.push(...semuaSumber(p + "/"));
    else if (nama.endsWith(".tsx") || nama.endsWith(".ts")) hasil.push(p);
  }
  return hasil;
}

/**
 * Emoji bergambar. Sengaja TIDAK memuat panah (→ ←) maupun lima glif teks
 * yang digambar fonnya sendiri dan tampil sama di semua perangkat:
 * ✓ ✕ ★ ☐ ☰.
 */
const EMOJI =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{2604}\u{2606}-\u{260F}\u{2611}-\u{262F}\u{2631}-\u{26FF}\u{2700}-\u{2712}\u{2714}\u{2716}-\u{27BF}\u{2B00}-\u{2BFF}\u{23E9}-\u{23FF}\u{231A}\u{231B}]/u;

/** Berkas yang MASIH memuat emoji bergambar — tiap-tiapnya dengan alasannya. */
const DIIZINKAN: Record<string, string> = {
  "components/KartuMenuKasir.tsx":
    "lambang 'foto menu belum ada' per kategori (🍜 ☕ 🥤 …): ia pengganti FOTO, " +
    "bukan ikon tombol — gambar berwarna justru yang diinginkan di kotak foto.",
  "components/MapPicker.tsx":
    "pin peta 📍 di dalam string HTML penanda Leaflet; komponen React tak bisa dirender di sana.",
  "context/BranchContext.tsx":
    "label cabang untuk <option> pemilih lokasi (🏪 🏭 🏢): <option> hanya menerima teks, " +
    "SVG di dalamnya dibuang peramban, dan lambangnya pembeda toko/dapur pusat/kantor.",
  "pages/DashboardPage.tsx": "sapaan 👋 dan medali 🥇🥈🥉 peringkat menu — hiasan, bukan ikon aksi.",
  "pages/TimBerandaPage.tsx": "sapaan 👋 di kepala beranda tim — hiasan ramah, bukan ikon tombol.",
  "pages/absen/AbsenPage.tsx": "sapaan 👋 sesudah absen berhasil — hiasan ramah, bukan ikon tombol.",
  "pages/kasir/ReceiptModal.tsx":
    "kaki struk bawaan 'Terima kasih! 🙏' — teks yang dicetak/dikirim, bukan antarmuka.",
  "pages/laporan/LaporanUlasanPage.tsx":
    "bintang penilaian ★☆ pelanggan (1–5) — glif teks yang ADALAH nilainya, bukan ikon tombol; ☆ pasangan ★ yang sudah dibebaskan.",
  "pages/laporan/LaporanMenuLarisPage.tsx":
    "medali 🥇🥈🥉 tiga menu terlaris — warnanya (emas/perak/perunggu) justru maknanya.",
  "pages/produksi/DokumenBelanjaModal.tsx":
    "dokumen belanja dirakit sebagai STRING HTML untuk dicetak/dibagikan; tak ada React di sana.",
  "pages/superadmin/SmtpPage.tsx":
    "isi email uji bawaan (string HTML yang dikirim lewat SMTP), bukan tampilan halaman.",
};

const berEmoji = semuaSumber(AKAR + WEB)
  .filter((p) => EMOJI.test(butaKomentar(readFileSync(p, "utf8"))))
  .map((p) => p.slice((AKAR + WEB).length))
  .sort();

describe("ikon antarmuka web: ikon garis, bukan emoji", () => {
  it("emoji bergambar hanya tersisa di berkas yang diizinkan", () => {
    // Gagal di sini? Tombol/label baru memakai emoji sebagai ikon. Pakai
    // `<Ikon i={NamaIcon} />` dari `components/Ikon.tsx`. Kalau emojinya
    // memang bukan ikon antarmuka (teks cetak, <option>, pengganti foto),
    // tambahkan berkasnya ke `DIIZINKAN` BESERTA alasannya.
    expect(berEmoji).toEqual(Object.keys(DIIZINKAN).sort());
  });

  it("tiap izin punya alasan yang bisa diperiksa", () => {
    for (const [berkas, alasan] of Object.entries(DIIZINKAN)) {
      expect(alasan.length, berkas).toBeGreaterThan(40);
    }
  });

  it("premis: polanya memang menangkap emoji yang dulu dipakai, dan melepas glif teks", () => {
    for (const e of ["📦", "⚙️", "🚚", "✅", "❌", "⚠", "🗂", "🔳", "✏️", "⏱", "⭐"]) {
      expect(EMOJI.test(e), e).toBe(true);
    }
    for (const g of ["✓", "✕", "★", "☐", "☰", "→", "←", "×", "—"]) {
      expect(EMOJI.test(g), g).toBe(false);
    }
  });

  it("rumah ikonnya satu, dan diam bagi pembaca layar kecuali diberi label", () => {
    const IKON = butaKomentar(readFileSync(AKAR + WEB + "components/Ikon.tsx", "utf8"));
    expect(IKON).toMatch(/export function Ikon\(/);
    expect(IKON).toContain('"aria-hidden": true');
    expect(IKON).toContain('role: "img", "aria-label": label');
  });
});

describe("sasaran sentuh layar kasir di HP", () => {
  const CSS = readFileSync(AKAR + WEB + "index.css", "utf8");
  const KASIR = butaKomentar(readFileSync(AKAR + WEB + "pages/kasir/KasirPage.tsx", "utf8"));

  it("aturannya ada, hanya di bawah titik henti md, dan 44px", () => {
    const i = CSS.indexOf("@media (width < 48rem)");
    expect(i, "blok media HP tak ditemukan").toBeGreaterThan(-1);
    const blok = CSS.slice(i);
    expect(blok).toContain(".sentuh-hp");
    expect(blok).toMatch(/min-height: 44px/);
    expect(blok).toMatch(/\.sentuh-hp button \{\s*min-width: 44px/);
  });

  it("layar kasir memakainya di pembungkus terluar", () => {
    // Pembungkus terluar, bukan panel keranjang saja: pemilih meja dan modal
    // pembayaran dirender di dalam pohon yang sama dan harus ikut terjaga.
    expect(KASIR).toContain('<div className="sentuh-hp flex flex-col gap-4');
  });
});
