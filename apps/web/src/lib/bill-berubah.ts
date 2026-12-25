import { bisaDitambah, type OpenBillDetail, type OpenBillItemDto } from "@kakarut/shared";
import {
  cocokkanBill, pesananBaruDari, selisihPorsi, semenu, skalaPorsi,
  type BarisLayar, type LayarBill,
} from "./bill-tersimpan";

/** Sebutan isian kepala bill di dalam pesan untuk kasir. */
export const BAGIAN_KEPALA = { meja: "meja", nama: "nama tamu", wa: "nomor WhatsApp" } as const;

type Pihak = "saya" | "mereka" | "bentrok";

/**
 * Satu isian, tiga pihak: yang dimuat layar ini, yang di layar sekarang, dan
 * yang di server sekarang. `bentrok` = diubah di dua tempat, dan hasilnya lain.
 */
function tigaPihak<T>(dasar: T, saya: T, mereka: T): Pihak {
  if (saya === dasar || saya === mereka) return "mereka";
  return mereka === dasar ? "saya" : "bentrok";
}

const teks = (s: string | null | undefined) => (s ?? "").trim();

/** Yang dipinjam dari halaman kasir: baris keranjang dari baris bill, dan kunci baris baru. */
type Alat<B> = { dariBill: (b: OpenBillItemDto) => B; kunciBaru: () => string };

/**
 * BILL-NYA BERUBAH DI PERANGKAT LAIN SELAGI TERBUKA DI SINI
 * (UAT 2026-12-24, lanjutan temuan 6).
 *
 * `PUT /open-bill/:id` menulis ulang seluruh isi bill dari layar pengirimnya.
 * Terukur 26 Des 2026 dengan dua kasir web pada satu bill: masing-masing
 * menaikkan porsi sajian yang sama dari 1 ke 2, dua-duanya dijawab 200, dan
 * bill-nya berisi 2 padahal yang dipesan 3. Sekarang kiriman kedua ditolak
 * 409 `bill_berubah`, dan di sinilah layarnya disusun ulang di atas isi segar
 * bill itu. Tiga aturannya:
 *
 *  - PESANAN BARU KASIR INI TAK PERNAH HILANG. Baris yang belum tersimpan
 *    tetap di tempatnya. Porsi yang ia tambahkan pada baris tersimpan dipasang
 *    di atas porsi segarnya: 1 → 2 di sini dan 1 → 2 di sana menjadi 3. Kalau
 *    dapur sudah menutup baris itu, tambahannya menjadi baris baru, sebab yang
 *    menumpang di baris selesai tak pernah dimasak.
 *  - Catatan, penyajian, meja, nama, dan nomor tamu dipadukan per isian. Yang
 *    hanya diubah di sini dipertahankan, yang hanya diubah di sana diikuti.
 *    Yang diubah di dua tempat memakai isi di sana, dan namanya dipulangkan di
 *    `tertimpa` supaya kasirnya diberi tahu.
 *  - Sajian yang belum pernah terlihat di layar ini (tambahan perangkat lain,
 *    sisa porsi yang dipisah dapur) ikut tampil sesudah baris bill yang lain.
 *
 * Tanpa `dasar` (keranjang yang dititipkan versi lama) tak ada pembandingnya:
 * yang berbeda dianggap perubahan kasir ini. Layar seperti itu juga tak
 * mengirim sidik, jadi yang sampai ke sini hanya pesanan QR yang masuk di sela
 * simpanannya, dan pesanan QR hanya menambah baris.
 */
export function susunUlangBill<B extends BarisLayar>(
  layar: LayarBill<B>,
  dasar: OpenBillDetail | null,
  segar: OpenBillDetail,
  alat: Alat<B>,
): LayarBill<B> & { tertimpa: string[] } {
  const asal = dasar ?? segar;
  const diDasar = new Map(asal.items.map((b) => [b.id, b]));
  const diSegar = new Map(segar.items.map((b) => [b.id, b]));
  const tertimpa: string[] = [];
  const sebut = (apa: string) => {
    if (!tertimpa.includes(apa)) tertimpa.push(apa);
  };
  const namaBaris = (l: B) => l.menu.nama ?? "satu sajian";

  const terlihat = new Set<string>();
  const cart: B[] = [];
  /** Tempat baris bill yang baru terlihat: sesudah baris bill terakhir. */
  let sesudah = 0;
  for (const l of layar.cart) {
    if (!l.billItemId) {
      cart.push(l);
      continue;
    }
    const s = diSegar.get(l.billItemId);
    const lama = diDasar.get(l.billItemId);
    if (!s) {
      // Server tak pernah menghapus baris bill, jadi ini hanya terjadi bila
      // pegangan layarnya keliru. Pesanan barunya tetap diselamatkan.
      const lebih = lama ? selisihPorsi(l, lama) : 0;
      if (lebih > 0) cart.push(pesananBaruDari(l, alat.kunciBaru(), lebih));
      if (lama && (lebih < 0 || teks(l.catatan) !== teks(lama.catatan) || l.dineInOverride !== lama.dine_in_override)) {
        sebut(namaBaris(l));
      }
      continue;
    }
    terlihat.add(s.id);
    const d = lama ?? s;
    let kalah = false;
    const pilih = <T,>(siapa: Pihak, saya: T, mereka: T): T => {
      kalah ||= siapa === "bentrok";
      return siapa === "saya" ? saya : mereka;
    };
    const catatan = pilih(tigaPihak(teks(d.catatan), teks(l.catatan), teks(s.catatan)), l.catatan, s.catatan ?? "");
    const dineInOverride = pilih(
      tigaPihak(d.dine_in_override, l.dineInOverride, s.dine_in_override),
      l.dineInOverride,
      s.dine_in_override,
    );
    const tambahan = selisihPorsi(l, d);
    const menumpang = tambahan > 0 && bisaDitambah(s.pesanan_status);
    // Porsi yang DIKURANGI di sini (jarang: hanya sesudah jawaban simpanannya
    // hilang) dipadukan seperti isian lain. Yang DITAMBAH selalu ikut.
    const qty = tambahan < 0 ? pilih(tigaPihak(d.qty, l.qty, s.qty), l.qty, s.qty) : skalaPorsi(s.qty + (menumpang ? tambahan : 0));
    if (kalah) sebut(namaBaris(l));
    cart.push({
      ...l,
      qty,
      catatan,
      dineInOverride,
      billItemId: s.id,
      hargaKunci: s.harga_satuan,
      pesananStatus: s.pesanan_status,
    });
    // Dapur sudah menutup barisnya: tambahannya pesanan baru, tepat di bawahnya.
    if (tambahan > 0 && !menumpang) cart.push(pesananBaruDari(l, alat.kunciBaru(), tambahan));
    sesudah = cart.length;
  }
  cart.splice(sesudah, 0, ...segar.items.filter((b) => !terlihat.has(b.id)).map(alat.dariBill));

  const kepala = <T,>(siapa: Pihak, sebutan: string, saya: T, mereka: T): T => {
    if (siapa === "bentrok") sebut(sebutan);
    return siapa === "saya" ? saya : mereka;
  };
  return {
    cart,
    mejaId: kepala(tigaPihak(asal.meja_id, layar.mejaId, segar.meja_id), BAGIAN_KEPALA.meja, layar.mejaId, segar.meja_id),
    nama: kepala(
      tigaPihak(teks(asal.customer_nama), teks(layar.nama), teks(segar.customer_nama)),
      BAGIAN_KEPALA.nama,
      layar.nama,
      segar.customer_nama ?? "",
    ),
    wa: kepala(
      tigaPihak(teks(asal.customer_wa), teks(layar.wa), teks(segar.customer_wa)),
      BAGIAN_KEPALA.wa,
      layar.wa,
      segar.customer_wa ?? "",
    ),
    tertimpa,
  };
}

/**
 * PERCOBAAN MENYIMPAN YANG JAWABANNYA HILANG TERNYATA TERSIMPAN, dan sesudah
 * itu layarnya, bill-nya, atau dua-duanya berubah lagi.
 *
 * Membandingkan layar dengan bill saja tak bisa membedakan "tamuku menambah
 * satu lagi" dari "kasir lain menambah satu": terukur 26 Des 2026, jawaban
 * 1 → 2 hilang, kasir lain menaikkannya ke 3, kasir ini menambah satu juga,
 * layarnya 3, bill-nya 3, dan pesanan keempat hilang tanpa pesan. Jadi
 * pembandingnya isi layar yang TADI tersimpan ([terkirim]): bill yang berbeda
 * darinya diubah di sana, layar yang berbeda darinya diubah di sini.
 *
 * `diubahDiSana`: ada yang mengubah bill-nya sesudah percobaan itu.
 * `takDiLayar`: di bill ada sajian yang tidak ada di layar, tambahan dari sana
 * atau yang sudah dihapus kasir ini padahal telanjur tersimpan.
 *
 * Tanpa [terkirim] (keranjang yang dititipkan versi sebelum ini) semua
 * bedanya dianggap perubahan kasir ini, seperti dulu.
 */
export function terimaTersimpan<B extends BarisLayar>(
  layar: LayarBill<B>,
  terkirim: LayarBill<B> | undefined,
  segar: OpenBillDetail,
  alat: Alat<B>,
): LayarBill<B> & { tertimpa: string[]; diubahDiSana: boolean; takDiLayar: boolean } {
  if (!terkirim) {
    const c = cocokkanBill(layar, segar);
    return {
      ...layar,
      cart: [...c.cart, ...c.tertinggal.map(alat.dariBill)],
      tertimpa: [],
      diubahDiSana: false,
      takDiLayar: c.tertinggal.length > 0,
    };
  }
  const tadi = cocokkanBill(terkirim, segar);
  const lepas = [...tadi.tertinggal];
  /** Baris bill tepat sesudah percobaan itu tersimpan. */
  const dasar: OpenBillItemDto[] = [];
  const terpasang = new Map(
    terkirim.cart.map((asal, i) => {
      const potongan = tadi.potongan[i].map((p) => {
        // Semuanya tersimpan, jadi yang belum berpasangan pasti ada di bill:
        // catatannya saja yang sudah diganti di sana.
        const j = p.billItemId ? -1 : lepas.findIndex((x) => semenu(p, x));
        const b = p.billItemId ? segar.items.find((x) => x.id === p.billItemId) : lepas.splice(j, j < 0 ? 0 : 1)[0];
        if (!b) return p;
        dasar.push({ ...b, qty: p.qty, catatan: p.catatan, dine_in_override: p.dineInOverride });
        return { ...p, billItemId: b.id };
      });
      return [asal.key, { asal, potongan }];
    }),
  );
  const cart = layar.cart.flatMap((l) => {
    const t = terpasang.get(l.key);
    if (!t) return [l];
    // Yang ditambah atau dikurangi sesudah itu dikenakan dari potongan terakhir.
    let selisih = selisihPorsi(l, t.asal);
    return t.potongan.reduceRight<B[]>((sudah, p) => {
      const qty = Math.max(0, skalaPorsi(p.qty + selisih));
      selisih = skalaPorsi(selisih + p.qty - qty);
      return qty > 0 ? [{ ...p, qty, catatan: l.catatan, dineInOverride: l.dineInOverride }, ...sudah] : sudah;
    }, []);
  });
  const kepala = { meja_id: terkirim.mejaId, customer_nama: terkirim.nama, customer_wa: terkirim.wa };
  return {
    ...susunUlangBill({ ...layar, cart }, { ...segar, ...kepala, items: dasar }, segar, alat),
    diubahDiSana: !tadi.sama,
    takDiLayar: segar.items.some((b) => !cart.some((l) => l.billItemId === b.id)),
  };
}

const daftar = (xs: string[]) =>
  xs.length <= 2 ? xs.join(" dan ") : `${xs.slice(0, -1).join(", ")}, dan ${xs[xs.length - 1]}`;

/**
 * Kalimat untuk kasir sesudah layarnya disusun ulang. [lalu] = yang ia lakukan
 * sesudah memeriksanya, mis. "tekan Perbarui Bill". [awal] = yang terjadi.
 */
export function pesanBillBerubah(
  tertimpa: string[],
  lalu: string,
  awal = "Bill ini berubah di perangkat lain. Isinya sudah dimuat ulang dan pesanan baru Anda tetap ada.",
): string {
  if (tertimpa.length === 0) return `${awal} Periksa, lalu ${lalu} lagi.`;
  return (
    `${awal} Perubahan Anda pada ${daftar(tertimpa)} tidak dipakai karena bagian itu juga diubah di sana. ` +
    `Periksa lagi, lalu ${lalu}.`
  );
}
