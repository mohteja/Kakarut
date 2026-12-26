import type { AuthUser } from "@kakarut/shared";

/**
 * KERANJANG YANG DITITIPKAN SEBELUM HALAMANNYA DIBUANG (UAT 2026-12-24, temuan 6).
 *
 * Pesanan yang belum dibayar hanya hidup di memori React, jadi ia ikut hilang
 * tiap kali dokumennya dimuat ulang. Aplikasi ini sendiri melakukannya pada
 * dua saat, dan keduanya bisa jatuh di tengah pesanan:
 *
 *  - sesi 12 jam yang habis (`api.ts` memindahkannya ke /login);
 *  - "Muat ulang sekarang" dan "Perbarui sekarang" (`muat-ulang.ts`).
 *
 * Aturannya:
 *
 *  - DITULIS HANYA TEPAT SEBELUM ITU, bukan tiap ketukan. Layar kasir
 *    mendaftarkan cara mengambil isinya; yang membuang halamannya memanggilnya.
 *  - `sessionStorage`, bukan `localStorage`: nama & nomor WA tamu tak boleh
 *    tinggal di perangkat sesudah tabnya ditutup, dan dua tab memegang
 *    pesanannya masing-masing.
 *  - BERTUAN. Yang mendapatkannya kembali hanya orang yang sama dengan peran &
 *    cabang yang sama; di kasir bersama, orang berikutnya mulai dari kosong.
 *  - DIBACA SEKALI, lalu dihapus sebelum isinya dipakai. Titipan yang rusak
 *    (mis. ditulis versi aplikasi sebelumnya) tak bisa menjatuhkan layar kasir
 *    dua kali.
 *
 * Tanpa `lib.dom`, supaya bisa dijalankan dari paket server — lihat
 * `simpanan.ts`.
 */
const KUNCI = "kakarut.keranjang-titipan";

type Pemilik = Pick<AuthUser, "sub" | "company_id" | "role" | "branch_id">;
type Titipan = { pemilik: Pemilik; isi: unknown };
type Sumber = (kirimanTerputus: boolean) => Titipan | null;
type PenyimpananMinimal = {
  getItem(kunci: string): string | null;
  setItem(kunci: string, nilai: string): void;
  removeItem(kunci: string): void;
};

const tanda = (p: Pemilik) => [p.sub, p.company_id, p.role, p.branch_id].join("|");
let sumber: Sumber | null = null;

/** Penyimpanan yang diblokir atau penuh → keranjangnya hilang seperti dulu, bukan galat. */
function coba<T>(aksi: (p: PenyimpananMinimal) => T): T | null {
  try {
    const p = (globalThis as { sessionStorage?: PenyimpananMinimal }).sessionStorage;
    return p ? aksi(p) : null;
  } catch {
    return null;
  }
}

const baca = () =>
  coba((p) => JSON.parse(p.getItem(KUNCI) ?? "null") as { pemilik: string; isi: unknown } | null);
const hapus = () => coba((p) => p.removeItem(KUNCI));

/** Layar kasir: "inilah keranjang yang sedang terbuka". Memulangkan pencabutnya. */
export function daftarkanTitipan(ambil: Sumber): () => void {
  sumber = ambil;
  return () => {
    if (sumber === ambil) sumber = null;
  };
}

/**
 * Panggil SEBELUM layarnya dilepas. [kirimanTerputus]: yang membuangnya kita
 * sendiri, jadi jawaban untuk kiriman yang masih di jalan tak akan pernah
 * sampai. Sesi yang berakhir tidak begitu: kirimannya sudah dijawab 401.
 */
export function titipkanKeranjang(kirimanTerputus = false): void {
  const t = sumber?.(kirimanTerputus);
  if (t) coba((p) => p.setItem(KUNCI, JSON.stringify({ pemilik: tanda(t.pemilik), isi: t.isi })));
}

/** Ambil titipan milik [pemilik]. Milik siapa pun isinya, sesudah ini ia tak ada lagi. */
export function ambilTitipan<T>(pemilik: Pemilik): T | null {
  const t = baca();
  hapus();
  return t?.pemilik === tanda(pemilik) ? (t.isi as T) : null;
}

/** Orang lain yang masuk membuang titipan orang sebelumnya. */
export function buangTitipanOrangLain(pemilik: Pemilik): void {
  if (baca()?.pemilik !== tanda(pemilik)) hapus();
}
