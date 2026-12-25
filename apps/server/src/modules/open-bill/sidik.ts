import { createHash } from "node:crypto";

/** Yang disidik dari bill-nya sendiri: persis yang ditimpa `PUT /open-bill/:id`. */
export interface KepalaSidik {
  mejaId: string | null;
  customerNama: string | null;
  customerWa: string | null;
  catatan: string | null;
}

/** Yang disidik dari tiap barisnya. */
export interface BarisSidik {
  id: string;
  qty: string | number;
  catatan: string | null;
  dineInOverride: boolean | null;
  sisaDariId: string | null;
}

/**
 * ISI YANG DISIDIK, sebelum diringkas. Dipisah supaya tesnya membaca isinya,
 * bukan menebak dari hash.
 *
 * Yang masuk hanya yang DITIMPA oleh simpanan dari layar kasir: meja, nama dan
 * WA tamu, catatan bill, lalu tiap baris dengan porsi, catatan, dan
 * penyajiannya. Status dapur tidak masuk: Selesai di papan tak boleh membuat
 * simpanan kasir ditolak.
 *
 * Barisnya dikelompokkan per baris ASAL. Selesai di papan memisah porsi yang
 * belum terlihat dapur menjadi baris sendiri (`sisaDariId`) dengan catatan dan
 * penyajian yang sama; layar kasir yang dibuka sebelum itu masih sah dan
 * dilipat `sertakanSisaPorsi`, jadi sidiknya pun tak boleh berubah karenanya.
 * Dalam satu kelompok, porsi yang catatan dan penyajiannya sama dijumlahkan:
 * tiga porsi tetap tiga porsi, berapa pun barisnya.
 */
export function isiSidikBill(bill: KepalaSidik, baris: readonly BarisSidik[]): string {
  const perId = new Map(baris.map((b) => [b.id, b]));
  const asal = (b: BarisSidik): string => {
    let kini = b;
    // Dibatasi jumlah barisnya: rantai yang melingkar tak boleh menggantung.
    for (let i = 0; i < baris.length; i++) {
      const induk = perId.get(kini.sisaDariId ?? "");
      if (!induk) break;
      kini = induk;
    }
    return kini.id;
  };
  const kelompok = new Map<string, Map<string, number>>();
  for (const b of baris) {
    const isi = kelompok.get(asal(b)) ?? new Map<string, number>();
    kelompok.set(asal(b), isi);
    const kunci = JSON.stringify([b.catatan ?? "", b.dineInOverride]);
    // Seperseribu porsi, bilangan bulat: 0,1 + 0,2 tak boleh jadi sidik lain.
    isi.set(kunci, (isi.get(kunci) ?? 0) + Math.round(Number(b.qty) * 1000));
  }
  // Urutan baris di database bukan janji; sidiknya tak boleh ikut berubah.
  function urut<T>(xs: Iterable<[string, T]>): [string, T][] {
    return [...xs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }
  return JSON.stringify([
    bill.mejaId ?? "",
    bill.customerNama ?? "",
    bill.customerWa ?? "",
    bill.catatan ?? "",
    urut(kelompok).map(([id, isi]) => [id, urut(isi)]),
  ]);
}

/**
 * SIDIK ISI BILL (UAT 2026-12-24, lanjutan temuan 6).
 *
 * `PUT /open-bill/:id` menulis ulang seluruh isi bill dari layar pengirimnya.
 * Layar yang dimuat sebelum perangkat lain menambah pesanan, mengubah catatan,
 * atau memindah mejanya ikut menulis ulang semua itu dengan isi lamanya, dan
 * jawabannya tetap 200. Sidik ini dibawa `GET`, lalu dikirim balik saat
 * menyimpan: bila sudah lain, simpanannya ditolak 409 `bill_berubah` sebelum
 * satu baris pun ditulis.
 *
 * Buram bagi klien: yang disidik boleh bertambah tanpa mengubah satu klien pun.
 */
export function sidikBill(bill: KepalaSidik, baris: readonly BarisSidik[]): string {
  return createHash("sha256").update(isiSidikBill(bill, baris)).digest("base64url").slice(0, 22);
}
