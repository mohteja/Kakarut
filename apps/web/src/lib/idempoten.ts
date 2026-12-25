/**
 * KUNCI IDEMPOTENSI untuk perintah yang MEMINDAHKAN UANG.
 *
 * Masalahnya bukan klik ganda — tombolnya sudah dimatikan selama pending.
 * Masalahnya jaringan putus SESUDAH server menyimpan transaksi tapi SEBELUM
 * balasannya sampai ke browser: transaksi kedua terbuat untuk satu kali
 * pembayaran, dan omzet, stok, serta HPP semuanya terhitung dua kali.
 *
 * DAN ITU TIDAK SELALU BUTUH MANUSIA. Terukur di Chromium: saat server menutup
 * koneksi keep-alive yang sedang dipakai ulang, browser MENGULANG SENDIRI POST
 * itu tanpa aksi siapa pun. Jadi kuncinya bukan cuma pengaman dari kasir yang
 * menekan tombol dua kali — ia pengaman dari perilaku browser yang tak bisa
 * kita larang.
 *
 * Server sudah punya penangkalnya sejak lama (`cariHasilIdempoten`, diperiksa
 * paling awal di `POST /penjualan`) — tapi itu hanya bekerja kalau klien
 * mengirim `client_ref` YANG SAMA saat mencoba ulang. Klien Flutter
 * mengirimnya; web tidak, sampai sekarang.
 */

/**
 * UUID v4.
 *
 * `crypto.randomUUID` hanya ada di secure context (https / localhost). Toko
 * yang membuka aplikasinya lewat http di jaringan lokal tidak punya itu, dan
 * kalau kita memanggilnya buta, pembayaran akan gagal dengan TypeError —
 * mengubah pengaman transaksi jadi penghenti transaksi. Jadi ada cadangan.
 */
export function uuidV4(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === "function") return c.randomUUID();
  const b = new Uint8Array(16);
  if (typeof c?.getRandomValues === "function") c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; // versi 4
  b[8] = (b[8] & 0x3f) | 0x80; // varian RFC 4122
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Kunci satu pesanan, dan tanda isi apa saja yang pernah berangkat dengannya. */
export type KunciPesanan = { ref: string; tanda: string[] };

/**
 * KUNCI IKUT PESANANNYA, bukan umur layarnya (UAT 2026-12-24, temuan 6).
 *
 * Server memulangkan hasil PERTAMA untuk kunci yang sama, apa pun isi kiriman
 * keduanya. Dulu kuncinya hanya dilepas oleh pembayaran yang berhasil, jadi
 * keranjang yang dikosongkan sesudah jawabannya hilang mewariskannya ke tamu
 * berikutnya: terukur 25 Des 2026, "Tamu Baru" membayar es teh, yang keluar
 * struk "Tamu Lama", dan es tehnya tak pernah tercatat.
 *
 * Sekarang kuncinya dipakai lagi selama masih ada [tanda] yang pernah
 * berangkat bersamanya. Apa yang menjadi tanda ditentukan pemanggilnya.
 */
export function kunciPesanan(lama: KunciPesanan | null, tanda: string[]): KunciPesanan {
  if (!lama || !masihPesanan(lama, tanda)) return { ref: uuidV4(), tanda };
  return { ref: lama.ref, tanda: [...new Set([...lama.tanda, ...tanda])] };
}

/** Yang ber-[tanda] ini pernah berangkat dengan [kunci]? */
export function masihPesanan(kunci: KunciPesanan | null, tanda: string[]): boolean {
  return kunci !== null && tanda.some((t) => kunci.tanda.includes(t));
}

/**
 * Kirimannya berangkat, jawabannya tak pernah sampai: server mungkin sudah
 * mencatat, mungkin belum. Dibaca dari bentuk `ApiError`: 0 = putus atau bukan
 * jawaban aplikasi ini.
 */
export function jawabanHilang(e: unknown): boolean {
  const { status, data } = (e ?? {}) as { status?: unknown; data?: { sebab?: unknown } };
  return (
    status === 0 ||
    (typeof status === "number" && status >= 500) ||
    data?.sebab === "sedang_diproses"
  );
}
