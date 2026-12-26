import type { AuthUser } from "@kakarut/shared";
import { jawabanHilang, uuidV4 } from "./idempoten";
import { bacaLokal, hapusLokal, tulisLokal } from "./simpanan";

/**
 * SATU NIAT ABSEN, SATU CAP (UAT 2026-12-24, temuan 6).
 *
 * Cap absen BERGANTIAN: sesudah `masuk`, cap berikutnya selalu `keluar`. Dulu
 * jawaban server yang hilang di jalan dilaporkan "Absen Anda gagal" padahal
 * masuknya tercatat; orang menekan lagi dan tercatat PULANG, lalu "Buka Kasir"
 * ditolak. Sekarang tekanan berikutnya membawa penanda (`client_ref`) yang
 * sama, dan server menjawab dengan cap yang sudah ada.
 *
 *  - DITULIS SEBELUM BERANGKAT dan disimpan di perangkat: layar "Server sedang
 *    diperbarui" menawarkan "Muat ulang sekarang", yang membuang seluruh memori
 *    halaman persis pada saat penandanya dibutuhkan.
 *  - DILEPAS HANYA OLEH KEBERHASILAN. Penolakan (di luar radius, terlalu sering)
 *    bicara tentang tekanan yang ITU, bukan tentang yang sebelumnya.
 *  - BERBATAS DUA JAM sejak tekanan terakhir yang tak terjawab. HP cukup
 *    sepuluh menit karena ia punya antrean yang mengirim sendiri; web tidak,
 *    jadi orangnya yang mengulang begitu internet kembali. Lebih lama dari itu,
 *    tekanan berikutnya lebih mungkin memang pulang.
 *
 * Tanpa `lib.dom`, supaya bisa dijalankan dari paket server. Lihat `simpanan.ts`.
 */
const KUNCI = "kakarut.absen-sekali";
export const UMUR_PENANDA_MS = 2 * 60 * 60 * 1000;

type Penanda = { ref: string; pada: number };

/** Lingkupnya sama dengan antrean cap di server: perusahaan, cabang, dan orangnya. */
export function niatAbsen(
  petugas: Pick<AuthUser, "sub" | "company_id">,
  cabangId: string | null | undefined,
  kode: string | null,
): string {
  // Yang dipindai adalah orang LAIN: penandanya tak ikut siapa yang memindai.
  const orang = kode ? `kode:${kode.trim().toUpperCase()}` : petugas.sub;
  return [petugas.company_id, cabangId ?? "", orang].join("|");
}

/** Penanda yang masih berlaku. Yang basi (milik siapa pun) hilang di sini. */
function baca(kini: number): Record<string, Penanda> {
  try {
    const isi = JSON.parse(bacaLokal(KUNCI) ?? "{}") as Record<string, Penanda | null>;
    return Object.fromEntries(
      Object.entries(isi).filter((e): e is [string, Penanda] => {
        const p = e[1];
        // Selisih MUTLAK: jam yang dibetulkan mundur tak boleh memperpanjangnya.
        return typeof p?.ref === "string" && Math.abs(kini - p.pada) <= UMUR_PENANDA_MS;
      }),
    );
  } catch {
    return {};
  }
}

function tulis(semua: Record<string, Penanda>): void {
  if (Object.keys(semua).length === 0) hapusLokal(KUNCI);
  else tulisLokal(KUNCI, JSON.stringify(semua));
}

/** Server mungkin sudah mencatat, mungkin belum: yang jelas jawabannya tak sampai. */
export class AbsenBelumPasti extends Error {
  constructor(readonly sebab: unknown) {
    super(
      "Jawaban server belum diterima. Ulangi saja: kalau yang tadi sudah tercatat, " +
        "absennya tidak dicatat dua kali.",
    );
  }
}

/**
 * Jalankan satu absen. `ambilRef` dipanggil `jalankan` TEPAT SEBELUM absennya
 * berangkat: sebelum itu (mengunggah foto, menunggu GPS) belum ada apa pun yang
 * bisa tercatat, jadi kegagalannya memang gagal.
 *
 * `jam` = jam server (`waktuServerKira`). Jam perangkat bisa melompat begitu
 * internetnya kembali, dan penandanya ikut dianggap basi.
 */
export async function absenSekali<T>(
  niat: string,
  jam: () => number,
  jalankan: (ambilRef: () => string) => Promise<T>,
): Promise<T> {
  try {
    const hasil = await jalankan(() => {
      const semua = baca(jam());
      const ref = semua[niat]?.ref ?? uuidV4();
      tulis({ ...semua, [niat]: { ref, pada: jam() } });
      return ref;
    });
    const { [niat]: _, ...sisa } = baca(jam());
    tulis(sisa);
    return hasil;
  } catch (e) {
    throw jawabanHilang(e) && baca(jam())[niat] ? new AbsenBelumPasti(e) : e;
  }
}
