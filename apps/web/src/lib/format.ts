import { aturKaidahAngka, bulatUang, profilNegara, waktuKertas, type ProfilNegara } from "@kakarut/shared";
const rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

/**
 * NEGARA PERUSAHAAN yang sedang aktif — nilai modul seperti zona waktu di
 * bawah, dipasang `AuthContext` tiap sesi berganti.
 *
 * Menentukan tiga hal untuk SELURUH pemformat di berkas ini: mata uang yang
 * dicetak, berapa angka di belakang koma, dan kaidah pemisah (Indonesia
 * `1.234,5`; Saudi `1,234.50`). Bawaannya Indonesia, dan untuk Indonesia tak
 * satu pun keluaran berubah: jalur rupiah memakai pemformat yang sama dengan
 * sebelum negara kedua ada.
 */
let profilAktif: ProfilNegara = profilNegara("ID");
let uangAktif: Intl.NumberFormat = rupiah;

export function aturNegaraPerusahaan(negara: string | null | undefined): void {
  profilAktif = profilNegara(negara);
  aturKaidahAngka(profilAktif.lokalAngka);
  uangAktif =
    profilAktif.pecahan === 0
      ? rupiah
      : new Intl.NumberFormat(profilAktif.lokalAngka, {
          style: "currency",
          currency: profilAktif.mataUang,
          currencyDisplay: "code",
          minimumFractionDigits: profilAktif.pecahan,
          maximumFractionDigits: profilAktif.pecahan,
        });
}

/** Profil negara perusahaan aktif (mata uang, pecahan, jenis pajak). */
export function negaraPerusahaan(): ProfilNegara {
  return profilAktif;
}

/** Imbuhan mata uang untuk kotak isian & keterangan: "Rp" / "SAR". */
export function simbolUang(): string {
  return profilAktif.simbol;
}

/** Angka di belakang koma mata uang aktif: 0 (rupiah) atau 2 (riyal). */
export function pecahanUang(): number {
  return profilAktif.pecahan;
}

/**
 * Nominal RAPAT untuk angka besar di layar kasir: "Rp34.000" / "SAR 34.50".
 * Rupiah dicetak persis seperti sebelumnya (imbuhan menempel, tanpa pecahan
 * paksa); mata uang berpecahan memakai pemformat mata uangnya.
 */
export function formatUangRapat(n: number): string {
  return profilAktif.pecahan === 0 ? `Rp${formatAngka(n)}` : formatRupiah(n);
}

/** Nama metode non-tunai kedua: QRIS di Indonesia, kartu di Saudi. */
export function labelMetodeQris(): string {
  return profilAktif.negara === "SA" ? "Kartu" : "QRIS";
}

/** Nama pajak penjualan untuk layar & struk: "PB1" / "VAT". */
export function labelPajak(): string {
  return profilAktif.labelPajak;
}

/**
 * Angka yang bukan angka dicetak "—", bukan "NaN".
 *
 * `Intl.NumberFormat` mencetak NaN secara harfiah: layar menampilkan tulisan
 * "NaN" atau "Rp NaN" kepada kasir. Itu tak berarti apa-apa bagi pemakainya
 * dan tampak seperti aplikasi rusak. NaN sampai ke sini lewat jalur yang wajar
 * — isian yang belum/salah diketik — jadi menjaganya di satu tempat ini
 * menutup seluruh pemanggil sekaligus.
 *
 * "—" dipakai konsisten di aplikasi ini untuk "belum diketahui".
 */
const TAK_DIKETAHUI = "—";

/*
 * `null` masuk aturan yang SAMA dengan tak-hingga: "belum diketahui" → "—".
 *
 * Ia bukan aturan baru melainkan perluasan yang sudah berdiri di berkas ini,
 * dan sejak 2026-08-26 ia punya sumber kedua: server MENAHAN angka biaya untuk
 * peran non-manajemen (`bolehLihatBiaya`) dengan mengirim `null`, bukan 0.
 * Nol adalah angka — ia tercetak "Rp 0" dan dipercaya orang; "—" mengatakan
 * yang sebenarnya, yaitu bahwa nilainya tak diberikan.
 */
export function formatRupiah(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return TAK_DIKETAHUI;
  return uangAktif.format(bulatUang(n, profilAktif.pecahan));
}

const rupiahTagihan = new Intl.NumberFormat("id-ID", {
  style: "currency", currency: "IDR", minimumFractionDigits: 0, maximumFractionDigits: 2,
});

/** Nominal yang ditunjukkan kepada tamu dan kasir saat membayar pesanan meja. */
export function formatRupiahTagihan(n: number): string {
  return profilAktif.pecahan === 0 ? rupiahTagihan.format(n) : uangAktif.format(n);
}

/** Kode untuk mencocokkan pesanan QR di meja yang sama dengan layar pelanggan. */
export function kodePesananMeja(id: string): string {
  return id.split("-")[0].toUpperCase();
}

export function formatAngka(n: number | null | undefined, maxDecimals = 2): string {
  if (n == null || !Number.isFinite(n)) return TAK_DIKETAHUI;
  return new Intl.NumberFormat(profilAktif.lokalAngka, { maximumFractionDigits: maxDecimals }).format(n);
}

/**
 * ZONA WAKTU PERUSAHAAN yang sedang aktif — satu nilai modul, dipasang
 * `AuthContext` setiap kali sesi berganti (`aturZonaPerusahaan`).
 *
 * Server menghitung tanggal bisnis di `companies.timezone` (`tanggalDi(tz)`);
 * web harus bersuara sama, sebab perusahaan baru kini bisa memilih WITA/WIT
 * saat dibuat. Sebelum 2026-10-26 web mematok WIB di sini dan kolomnya
 * dikunci agar tak pernah berbeda (`zona-waktu-satu-suara.test.ts`); kini
 * kebalikannya — semua pemformat di berkas ini membaca zona perusahaan, dan
 * nilai bawaan `Asia/Jakarta` hanya berlaku sebelum ada sesi (halaman login).
 *
 * Nilai modul, bukan konteks React: pemformat ini fungsi biasa yang dipanggil
 * dari ratusan tempat, termasuk di luar komponen (cetak struk). Sesi berganti
 * = `setSession` = muat ulang data, jadi tak ada layar yang tertinggal memakai
 * zona lama.
 */
const ZONA_BAWAAN = "Asia/Jakarta";
let zonaAktif = ZONA_BAWAAN;

export function aturZonaPerusahaan(tz: string | null | undefined): void {
  zonaAktif = tz && tz.trim() ? tz : ZONA_BAWAAN;
}

export function zonaPerusahaan(): string {
  return zonaAktif;
}

/** "YYYY-MM-DD" hari ini di zona perusahaan (nama lama dipertahankan: 40+ pemanggil). */
export function hariIniWIB(timeZone = zonaPerusahaan()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
}

/**
 * Tanggal "YYYY-MM-DD" + jam "HH:MM" yang dibaca DI ZONA `tz` → ISO UTC.
 * Peramban pelanggan/staf bisa saja berzona lain dari usahanya; jam reservasi
 * selalu jam dinding usaha. Offset dihitung dua kali supaya benar di sekitar
 * pergantian DST (zona Indonesia tak ber-DST, tapi usaha di luar negeri bisa).
 */
export function isoDariJamZona(tanggal: string, jam: string, tz = zonaPerusahaan()): string | null {
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tanggal);
  const j = /^(\d{2}):(\d{2})$/.exec(jam);
  if (!t || !j) return null;
  const tebak = Date.UTC(+t[1], +t[2] - 1, +t[3], +j[1], +j[2]);
  const selisih = (ms: number) => {
    const bagian = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date(ms));
    const v = (k: string) => Number(bagian.find((p) => p.type === k)?.value);
    return Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute")) - ms;
  };
  let ms = tebak - selisih(tebak);
  ms = tebak - selisih(ms);
  return new Date(ms).toISOString();
}

/** "HH:MM" sebuah titik waktu di zona `tz`. */
export function jamDiZona(iso: string, tz = zonaPerusahaan()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

/** "YYYY-MM-DD" sebuah titik waktu di zona perusahaan. */
export function tanggalDiZona(d: Date | string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zonaPerusahaan() }).format(new Date(d));
}

/**
 * Waktu untuk KERTAS: "21/08 14.30" — tanggal & jam, zona perusahaan.
 *
 * Dipakai struk pembayaran DAN slip pesanan. Satu rumah, sebab keduanya kertas
 * yang beredar berdampingan di meja yang sama: dua rumusan yang menyimpang
 * sedikit saja membuat dua kertas untuk satu pesanan berbunyi jam berbeda, dan
 * yang membacanya tak punya cara tahu mana yang benar.
 */
export function waktuKertasWIB(d: Date): string {
  return waktuKertas(d, zonaPerusahaan());
}

export function formatTanggal(tanggal: string): string {
  // Tengah hari UTC: jatuh di tanggal yang sama di zona mana pun dari UTC−11
  // sampai UTC+11, jadi tanggal kalender tak bergeser oleh zona tampilan.
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "full",
    timeZone: zonaPerusahaan(),
  }).format(new Date(`${tanggal}T12:00:00Z`));
}

export function formatWaktu(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zonaPerusahaan(),
  }).format(new Date(iso));
}

/** Label tahap untuk badge/banner "sedang diproduksi". */
export function labelTahapProduksi(p: {
  rencana: number;
  dikerjakan: number;
  menunggu: number;
}): string {
  const aktif = [
    p.rencana > 0 && "direncanakan",
    p.dikerjakan > 0 && "dikerjakan",
    p.menunggu > 0 && "menunggu konfirmasi",
  ].filter(Boolean) as string[];
  return aktif.length === 1 ? `tahap ${aktif[0]}` : "beberapa tahap";
}

/** Label tahap dominan pembelian berjalan (RAB → diproses → dikirim). */
export function labelTahapPembelian(p: {
  rencana: number;
  dikerjakan: number;
  menunggu: number;
}): string {
  const aktif = [
    p.rencana > 0 && "RAB (rencana beli)",
    p.dikerjakan > 0 && "diproses",
    p.menunggu > 0 && "dikirim",
  ].filter(Boolean) as string[];
  return aktif.length === 1 ? `tahap ${aktif[0]}` : "beberapa tahap";
}

/** Tanggal ringkas dari timestamp ISO, mis. "11 Jul 2026" (zona perusahaan). */
export function formatTanggalRingkas(iso: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: zonaPerusahaan(),
  }).format(new Date(iso));
}

/**
 * Tanggal DAN jam, mis. "11 Jul 2026 · 14.30" — untuk stempel yang dibaca di
 * luar konteks harinya.
 *
 * `formatWaktu` memulangkan jam-menit saja, dan itu benar untuk daftar yang
 * memang sehari (riwayat kasir bertanggal, absensi hari ini, keadaan meja).
 * Di daftar yang membentang berhari-hari — riwayat opname, tempat sampah, buku
 * supplier, kartu faktur — ia membuat setiap baris dari setiap hari terbaca
 * sama ("14.32"), persis di halaman yang ada untuk menelusuri yang LAMA.
 *
 * Dirakit dari dua pemformat di atas, bukan `Intl` baru: bentuk tanggal dan
 * jam tetap satu sumber. Ratchet `waktu-tanpa-tanggal.test.ts` menagih tiap
 * berkas yang memakai `formatWaktu` tanpa pemformat tanggal untuk diputuskan.
 */
export function formatTanggalJam(iso: string): string {
  return `${formatTanggalRingkas(iso)} · ${formatWaktu(iso)}`;
}

/**
 * Lama pengerjaan yang enak dibaca orang dapur, bukan angka detik mentah.
 *
 * Ambangnya dipilih dari cara orang benar-benar menyebut waktu di outlet:
 * di bawah semenit disebut detik, di bawah sejam disebut menit (detiknya tak
 * menambah keputusan apa pun), sejam ke atas barulah jam. "4200 dtk" memaksa
 * pembacanya berhitung; "1j 10m" tidak.
 *
 * `null` → "—", bukan "0 dtk". Nol berarti "keluar seketika", dan pesanan yang
 * belum selesai atau tak pernah ditandai bukan pesanan yang seketika.
 */
export function formatDurasi(detik: number | null | undefined): string {
  if (detik == null) return "—";
  const d = Math.max(0, Math.round(detik));
  if (d < 60) return `${d} dtk`;
  const menit = Math.floor(d / 60);
  if (menit < 60) return `${menit} mnt`;
  const jam = Math.floor(menit / 60);
  const sisa = menit % 60;
  return sisa === 0 ? `${jam} jam` : `${jam}j ${sisa}m`;
}
