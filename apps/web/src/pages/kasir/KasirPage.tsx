import { Istilah } from "../../components/Istilah";
import { BatalSajianModal, type IzinBatalIsian } from "../pesanan/BatalSajianModal";
import { ATURAN_AWAL, KANAL_JUAL, batasDiskonRupiah, diskonPerluPin, hargaKanal, hitungAturanKasir, promoUntukMember, type SaldoPoinMember, type PiutangMemberDetail, type DaftarReservasiDto, type ReservasiRow, type KanalJual, type StatusMemberDto, type VersiAturanKasir } from "@kakarut/shared";
import { AlokasiBayar, rincian, sisaAlokasi, type IsianAlokasi } from "./AlokasiBayar";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type {
  AddonBarisDto,
  CabangDto,
  CekStokResult,
  CompanyRow,
  KategoriDto,
  MejaDto,
  MemberCariRow,
  MenuDto,
  MenuStokDto,
  MetodeBayar,
  OpenBillDetail,
  OpenBillRow,
  PesananStatus,
  SesiDto,
  Shift,
  StatusHadirDto,
} from "@kakarut/shared";
import { angkaDari, bisaDitambah, bulatUang, dibatalkanDapur, hargaAddon, hitungPb1, ringkasAddon } from "@kakarut/shared";
import { labelAntrean, labelMejaPesanan } from "@kakarut/shared";
import { KATEGORI_DISKON, keteranganDiskonBon, type KategoriDiskon } from "@kakarut/shared";
import {
  Card,
  ErrorText,
  Modal,
  Spinner,
  btnPrimary,
  btnSecondary,
  inputClass,
} from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { usePrinter } from "../../context/PrinterContext";
import { useCabangData } from "../../context/BranchContext";
import { CabangDataBar } from "../../components/CabangDataBar";
import { KartuMenuKasir, StokBadge } from "../../components/KartuMenuKasir";
import { api, ApiError } from "../../lib/api";
import { formatAngka, formatRupiah, formatUangRapat, labelMetodeQris, negaraPerusahaan, pecahanUang, simbolUang, waktuKertasWIB, zonaPerusahaan } from "../../lib/format";
import { pesanBillBerubah, susunUlangBill, terimaTersimpan } from "../../lib/bill-berubah";
import {
  catatPercobaan, cocokkanBill, percobaanTersimpan, pesananBaruDari, tandaPilihan,
  type KunciBill, type LayarBill,
} from "../../lib/bill-tersimpan";
import { jawabanHilang, kunciPesanan, masihPesanan, uuidV4, type KunciPesanan } from "../../lib/idempoten";
import { ambilTitipan, daftarkanTitipan } from "../../lib/keranjang-titipan";
import { bacaLokal, tulisLokal } from "../../lib/simpanan";
import { petunjukMember } from "../../lib/member-wa";
import { ReceiptModal, type SaleResult } from "./ReceiptModal";
import { AntreanQrKasir } from "./AntreanQrKasir";
import { AddonPickerModal, addonPesanLagi, butuhPemilihAddon } from "./AddonPicker";
import { BarisKategori } from "./BarisKategori";
import {
  KosongkanMejaModal,
  kelasStatus,
  labelStatus,
  useMejaStatus,
} from "../pengaturan/MejaStatusPanel";
import { Ikon } from "../../components/Ikon";
import { BanIcon, BanknoteIcon, CakeIcon, CalendarClockIcon, ClipboardListIcon, ClockIcon, HandIcon, ImageIcon, LandmarkIcon, LockIcon, LockOpenIcon, NotebookPenIcon, ReceiptIcon, SaveIcon, SettingsIcon, ShoppingBagIcon, SmartphoneIcon, StarIcon, Trash2Icon, TriangleAlertIcon, TypeIcon, UserRoundIcon, UtensilsIcon } from "lucide-react";

/**
 * Bukan kegagalan: bill-nya ternyata sudah tersimpan, atau berubah di perangkat
 * lain. Isinya sudah termuat di layar, dan kasir diminta memeriksanya dulu
 * sebelum menekan lagi.
 */
class PeriksaDulu extends Error {}

/**
 * `MenuDto` darurat dari snapshot baris bill — dipakai HANYA saat katalog tak
 * lagi punya menunya (diarsipkan, atau dibatasi ke cabang lain).
 *
 * `is_active: false` supaya UI bisa menandainya; angka turunan (hpp, saran
 * harga) diisi nol karena memang tak diketahui dari sisi klien — yang ditagih
 * tetap `harga_satuan` bill yang dibawa di `hargaKunci`.
 */
function menuDariBarisBill(it: OpenBillDetail["items"][number]): MenuDto {
  return {
    id: it.menu_id,
    nama: it.menu_nama,
    kode: null,
    deskripsi: null,
    tipe: "regular",
    category_id: "",
    kategori: "",
    mult: null,
    base_menu_id: null,
    base_menu_nama: null,
    base_mult: null,
    harga_jual: it.harga_satuan,
    image_url: null,
    target_durasi_detik: null,
    is_active: false,
    sort_order: 0,
    branch_ids: [],
    komponen: [],
    addon_groups: [],
    hpp: 0,
    hpp_dine_in: 0,
    harga_saran: 0,
    harga_jual_bulat: it.harga_satuan,
    food_cost_persen: 0,
  };
}

interface CartLine {
  /**
   * Identitas LOKAL baris. Dulu baris dikunci `menu.id` — dan itu cukup selama
   * satu menu = satu baris. Dengan add-on, "Mie ayam + Extra mie" dan "Mie
   * ayam" polos adalah dua baris menu yang sama; tiap tombol baris (qty,
   * catatan, dine-in) harus tahu baris yang mana.
   */
  key: string;
  menu: MenuDto;
  qty: number;
  /** add-on per porsi (snapshot); harganya ikut `hargaBaris` */
  addons: AddonBarisDto[];
  /** null = ikut pengaturan transaksi */
  dineInOverride: boolean | null;
  /** catatan personalisasi baris (mis. "tanpa gula") */
  catatan: string;
  /** id baris open bill asal (bila keranjang ini dimuat dari bill) */
  billItemId?: string;
  /**
   * harga yang DIKUNCI di open bill saat dipesan. Ada nilainya → inilah yang
   * ditagih, bukan `menu.harga_jual` yang bisa saja sudah berubah.
   */
  hargaKunci?: number;
  /** status dapur baris bill; `batal` = tak jadi dibuat, tak boleh ditagih */
  pesananStatus?: PesananStatus;
}

/**
 * Tombol uang cepat: pembulatan KE ATAS total ke pecahan uang kertas yang
 * lazim (5rb/10rb/20rb/50rb/100rb), unik, paling banyak tiga, tak ada yang
 * kurang dari total.
 */
export function pecahanCepat(total: number, pecahan = 0): number[] {
  // Riyal: uang kertas 5/10/50/100/500. Rupiah: daftar lama, tak berubah.
  const kertas = pecahan > 0 ? [5, 10, 50, 100, 500] : [5000, 10000, 20000, 50000, 100000];
  if (!(total > 0)) return pecahan > 0 ? [50, 100, 500] : [20000, 50000, 100000];
  const hasil = new Set<number>();
  for (const satuan of kertas) {
    hasil.add(Math.ceil(total / satuan) * satuan);
  }
  return [...hasil].filter((n) => n >= total).sort((a, b) => a - b).slice(0, 3);
}

/**
 * Harga yang benar-benar ditagih untuk satu baris keranjang — rumus server:
 * harga terkunci bill, atau harga menu + Σ harga add-on × jumlah.
 */
function hargaBaris(l: CartLine) {
  return l.hargaKunci ?? Math.round((l.menu.harga_jual + hargaAddon(l.addons)) * 100) / 100;
}

/** Pilihan add-on baris BARU untuk dikirim ke server (`[{id, jumlah}]`). */
function pilihanAddon(l: CartLine) {
  return l.addons.flatMap((a) => (a.addon_id ? [{ id: a.addon_id, jumlah: a.jumlah }] : []));
}

/**
 * Baris yang dibatalkan dapur — sajiannya TIDAK JADI DIBUAT (bahan habis).
 *
 * Ia tetap tinggal di keranjang karena `PUT /open-bill/:id` menolak pembaruan
 * yang menghilangkan baris (jejak siapa & kapan membatalkannya ada di baris
 * itu), tapi ia TIDAK ikut subtotal dan TIDAK ikut dikirim saat bayar.
 *
 * Aturannya sendiri tinggal di `@kakarut/shared` — pintu bayar di server
 * menegakkan yang SAMA (409 `baris_dibatalkan`), dan dua salinan yang tak
 * sepakat adalah kelas yang sudah berulang kali dibayar repo ini.
 */
function dibatalkan(l: CartLine) {
  return dibatalkanDapur(l.pesananStatus);
}

/** Dapur sudah selesai memasaknya: tetap ditagih, tapi "satu lagi" pesanan baru. */
function selesaiDimasak(l: CartLine) {
  return !bisaDitambah(l.pesananStatus) && !dibatalkan(l);
}

/** Gulung secukupnya sampai `el` utuh terlihat; dipakai juga sebagai `ref`. */
function perlihatkan(el: Element | null | undefined) {
  el?.scrollIntoView({ block: "nearest" });
}

/**
 * Badge sisa porsi untuk kasir. `porsi` null → menu tak terlacak stoknya →
 * tak menampilkan apa pun. 0 → "Habis" (merah) + bahan PEMBATAS yang kosong
 * (biar jelas KENAPA habis & apa yang perlu ditambah/dikirim ke cabang);
 * sedikit (≤5) → oranye; sisanya hijau. `size` mengatur kepadatan untuk tile
 * kode yang mungil.
 */

const LABEL_KANAL: Record<KanalJual, string> = {
  toko: "Toko",
  gofood: "GoFood",
  grabfood: "GrabFood",
  shopeefood: "ShopeeFood",
};

export function KasirPage() {
  const { auth } = useAuth();
  const { isThermal, printOrderSlip, printBon } = usePrinter();
  // Kasir butuh satu cabang konkret (menu, meja, shift, open bill) — dari
  // Kantor berjualan atas nama cabang yang dipilih di CabangDataBar.
  const { query: branchQuery, id: branchId } = useCabangData();
  const queryClient = useQueryClient();
  const isKasir = auth?.user.role === "cashier";

  // Menu per lokasi: kasir difilter otomatis oleh server; owner/admin
  // mengirim cabang aktif via branchQuery agar tampilan sesuai lokasi.
  const [kanal,setKanal] = useState<KanalJual>("toko");
  const [voucher,setVoucher] = useState("");
  const [poin,setPoin] = useState("");
  const aturanQuery = isKasir ? "" : branchQuery || "?mode=kasir";
  const { data: versi } = useQuery({
    queryKey: ["aturan-kasir", "kasir", branchId, auth?.user.branch_id],
    queryFn: () => api<VersiAturanKasir>(`/aturan-kasir${aturanQuery}`),
  });
  const aturan = versi?.aturan ?? ATURAN_AWAL;
  const { data: menuDasar, isLoading } = useQuery({
    queryKey: ["menu", branchQuery],
    queryFn: () => api<MenuDto[]>(`/menu${branchQuery}`),
  });
  const menus = useMemo(()=>menuDasar?.map(m=>({...m,harga_jual:hargaKanal(aturan,kanal,m.id,m.harga_jual)})),[menuDasar,kanal,aturan]);
  const { data: kategori = [] } = useQuery({
    queryKey: ["kategori"],
    queryFn: () => api<KategoriDto[]>("/kategori"),
  });
  const { data: mejaList = [], isLoading: mejaLoading, isSuccess: mejaSiap } = useQuery({
    queryKey: ["meja", branchQuery],
    queryFn: () => api<MejaDto[]>(`/meja${branchQuery}`),
  });
  // Setelan PB1 terbaru dari server (snapshot login bisa basi bila
  // pengaturan perusahaan diubah saat sesi kasir masih terbuka)
  // Nama perusahaan & cabang untuk kepala slip pesanan. Kunci query-nya SAMA
  // dengan yang dipakai ReceiptModal & PerusahaanPage, jadi tak ada permintaan
  // tambahan — react-query memakai cache yang sama.
  const { data: company } = useQuery({
    queryKey: ["company"],
    queryFn: () => api<CompanyRow>("/company"),
    staleTime: 60_000,
  });
  const { data: daftarCabangSlip } = useQuery({
    queryKey: ["cabang"],
    queryFn: () => api<CabangDto[]>("/cabang"),
    staleTime: 60_000,
  });
  const cabangIni = daftarCabangSlip?.find((b) => b.id === branchId) ?? null;

  const { data: me } = useQuery({
    queryKey: ["me"],
    // `SesiDto` UTUH, bukan tiga medan yang kebetulan dipakai hari ini: `/auth/me`
    // mengirim sembilan medan `company` (terukur), dan mengetik ulang sebagiannya
    // di sini membuat enam sisanya TAK ADA bagi typecheck — termasuk
    // `blokir_jual_minus`, yang dikirim persis untuk layar ini.
    queryFn: () => api<SesiDto>("/auth/me"),
  });
  const pb1Conf = me?.company ?? auth?.company;

  // Gerbang buka kasir: transaksi kasir hanya jalan bila ada shift TERBUKA di
  // cabang. `/shift/*` khusus peran kasir → hanya query saat isKasir.
  const { data: shiftAktif } = useQuery({
    queryKey: ["shift-aktif", branchQuery],
    queryFn: () => api<Shift | null>(`/shift/aktif${branchQuery}`),
    enabled: isKasir,
    refetchInterval: 30_000,
  });
  const kasirTutup = isKasir && shiftAktif === null;
  // Sudah absen masuk & belum absen pulang → boleh buka kasir. Cukup diambil
  // saat gerbang muncul.
  //
  // Ditanyakan ke `/absensi/status`, BUKAN disimpulkan dari daftar absensi
  // harian. Daftar itu dikurung satu tanggal kalender; sesi hadir tidak. Kasir
  // shift malam pada pukul 00:30 tak punya baris di daftar hari ini — cap
  // masuknya bertanggal kemarin — jadi menyimpulkannya dari sana melahirkan
  // "belum absen" untuk orang yang sedang berdiri di kasirnya, lalu menyodorkan
  // tombol yang mencatatkan cap KELUAR. Server punya jawabannya lewat aturan
  // yang sama dengan gerbangnya sendiri; tanyakan itu saja.
  //
  // Dan jawabannya harus dari KUNJUNGAN INI. Simpanan kueri segar 10 detik
  // (`main.tsx`), jadi kasir yang absen lalu kembali secepat itu masih dituduh
  // belum absen, menekan "Absen Sekarang" sekali lagi, dan tercatat pulang.
  // Ditanyakan ulang selagi gerbangnya terbuka: absennya bisa dicap dari HP.
  const {
    data: statusAbsen, error: gagalAbsensi, isFetchedAfterMount: absenTerjawab,
  } = useQuery({
    queryKey: ["absensi-status", branchQuery],
    queryFn: () => api<StatusHadirDto>(`/absensi/status${branchQuery}`),
    enabled: kasirTutup,
    staleTime: 0,
    refetchInterval: 30_000,
  });
  // Bacaan yang GAGAL tidak boleh terbaca "belum absen" — lihat gerbangnya di
  // bawah. Bandingkan dengan `shiftAktif === null` beberapa baris di atas: yang
  // itu sengaja ketat supaya bacaan gagal tak mengunci kasir; yang ini dulu
  // longgar, dan longgarnya mengarang tuduhan.
  const sudahAbsen = statusAbsen?.hadir === true;
  const [modalAwalGate, setModalAwalGate] = useState("");

  const [aktifKategori, setAktifKategori] = useState<string | null>(null);
  const [cariMenu, setCariMenu] = useState("");
  // Mode tampilan katalog: "foto" (kartu thumbnail) / "kode" (ringkas per kategori)
  const [tampilan, setTampilan] = useState<"foto" | "kode">(() =>
    bacaLokal("kakarut.kasirTampilan") === "kode" ? "kode" : "foto",
  );
  const [cart, setCart] = useState<CartLine[]>([]);
  const [mejaId, setMejaId] = useState<string | null>(null);
  // Modal pilih meja muncul lebih dulu tiap memulai transaksi (sebelum keranjang).
  // Otomatis untuk kasir; owner/admin membukanya lewat tombol "Pilih/Ganti".
  const [mejaModalOpen, setMejaModalOpen] = useState(isKasir);
  /**
   * Keranjang di layar HP (< md) = lembar penuh yang dibuka dari bilah bawah.
   *
   * Dulu keranjangnya dirender DI ATAS katalog: di HP kasir harus menggulung
   * melewati meja, konsumen, dan seluruh isi keranjang sebelum bertemu menu —
   * tiap kali menambah satu pesanan. Sekarang menunya yang tampil; bilah bawah
   * menunjukkan jumlah & subtotal dan membuka keranjangnya. Di layar ≥ md
   * nilai ini tak berpengaruh: keranjang selalu tampil di kanan.
   */
  const [keranjangBuka, setKeranjangBuka] = useState(false);
  const refIsiKeranjang = useRef<HTMLDivElement>(null);
  const refKonsumen = useRef<HTMLDivElement>(null);
  const refDaftarPesanan = useRef<HTMLDivElement>(null);
  /**
   * Yang harus terlihat sesudah keranjangnya berubah: baris yang baru diketuk,
   * "daftar" (bill dibuka), atau "lembar" (HP: nama tamu, lalu daftarnya).
   */
  const refSorot = useRef<"daftar" | "lembar" | ((l: CartLine) => boolean) | null>(null);
  const lepasSorot = () => { refSorot.current = null; };
  const [mejaCari, setMejaCari] = useState("");
  // meja yang sedang dikonfirmasi untuk dibereskan (dari modal Pilih Meja)
  const [kosongkanId, setKosongkanId] = useState<string | null>(null);
  const [konsumenNama, setKonsumenNama] = useState("");
  const [konsumenWa, setKonsumenWa] = useState("");
  // Autocomplete member: q pencarian + apakah dropdown terbuka
  const [cariMember, setCariMember] = useState("");
  const [memberOpen, setMemberOpen] = useState(false);
  const [diskonTipe, setDiskonTipe] = useState<"persen" | "nominal">("nominal");
  const [diskonNilai, setDiskonNilai] = useState("");
  // Alasan diskon (wajib) + PIN owner/admin bila di atas batas kasir — 2026-12-03.
  const [diskonKategori, setDiskonKategori] = useState<KategoriDiskon | null>(null);
  const [diskonCatatan, setDiskonCatatan] = useState("");
  const [diskonPin, setDiskonPin] = useState("");
  const [alokasi,setAlokasi] = useState<IsianAlokasi>({});
  const [metodeBayar, setMetodeBayar] = useState<MetodeBayar>("tunai");
  /**
   * DP RESERVASI yang dipotong dari tagihan ini. Bagian DP = min(saldo, total):
   * saldo cukup → metode "dp" penuh; kurang → campuran dengan baris DP tetap
   * dan sisanya dibayar metode lain. Server memeriksa ulang saldonya.
   */
  const [dpRsv, setDpRsv] = useState<ReservasiRow | null>(null);
  const [pilihDpOpen, setPilihDpOpen] = useState(false);
  // No. referensi QRIS/transfer — opsional, jejak untuk dicocokkan ke mutasi.
  const [refBayar, setRefBayar] = useState("");
  const [uangDiterima, setUangDiterima] = useState("");
  const [struk, setStruk] = useState<SaleResult | null>(null);
  // Modal "Resume Order" muncul saat tombol Lanjut ditekan
  const [resumeOpen, setResumeOpen] = useState(false);
  /**
   * DUA LANGKAH, bukan satu layar.
   *
   * Membaca ulang pesanan dan menerima uang adalah dua pekerjaan berbeda:
   * yang pertama dicocokkan dengan tamu ("betul, tiga porsi?"), yang kedua
   * dengan uang di tangan. Menggabungkannya membuat kasir memilih metode bayar
   * sambil masih mengoreksi pesanan — nominal "uang pas" ikut bergeser setiap
   * diskon diubah, dan tak ada satu titik pun di mana pesanan dinyatakan benar.
   *
   * Jadi: `resume` (pesanan + diskon + total) → `bayar` (metode + uang). Tombol
   * kembali tetap ada supaya pesanan masih bisa dikoreksi tanpa menutup modal.
   */
  const [konfirmasiBayar, setKonfirmasiBayar] = useState<{ total: number; perluUlang: boolean } | null>(null);
  // id open bill yang sedang dibuka/diedit (null = pesanan baru)
  const [billUntukBatal, setBillUntukBatal] = useState<OpenBillRow | null>(null);
  /**
   * PENGURANGAN PORSI = PEMBATALAN (keputusan pemilik 2026-12-12). Server
   * menolak `PUT /open-bill/:id` yang menurunkan porsi tersimpan tanpa alasan
   * + PIN (`alasan_batal_wajib`); layar lalu menanyakannya di modal yang sama
   * dengan "Batalkan seluruh bill" dan mengirim ulang simpanannya.
   */
  const [mintaIzinKurang, setMintaIzinKurang] = useState(false);
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  /**
   * Bill itu SEPERTI SAAT DIMUAT ke layar ini (UAT 2026-12-24, lanjutan
   * temuan 6). `sidik`-nya ikut tiap simpanan dan pembayaran: bila kasir lain
   * sudah mengubah bill-nya, server menahan kiriman dari sini alih-alih
   * membiarkannya menimpa perubahan itu. Isinya lalu menjadi pembanding saat
   * layarnya disusun ulang: yang berbeda darinya adalah ubahan kasir ini.
   */
  const [billDimuat, setBillDimuat] = useState<OpenBillDetail | null>(null);
  /**
   * "Meja ini sudah punya bill berjalan."
   *
   * SATU MEJA DINE-IN = SATU BILL. Server menolak bill kedua dengan 409
   * `meja_sudah_ada_bill`; layar ini mendahuluinya supaya kasir tak perlu
   * menabrak galat dulu. Jalan keluarnya cuma satu: tambahkan pesanan ke bill
   * yang sudah ada.
   */
  const [billGandaOpen, setBillGandaOpen] = useState(false);
  /** daftar pesanan take away berjalan (dibuka saat memilih Kasir & Take Away) */
  const [takeAwayOpen, setTakeAwayOpen] = useState(false);
  /** "TA-3 tersimpan" — nomor yang disebutkan ke pembeli sesudah bill disimpan */
  const [antreanBaru, setAntreanBaru] = useState<string | null>(null);
  useEffect(() => {
    if (!antreanBaru) return;
    const t = setTimeout(() => setAntreanBaru(null), 15_000);
    return () => clearTimeout(t);
  }, [antreanBaru]);
  /**
   * Meja SUDAH DIBAYAR tapi belum dibereskan, lalu dipilih lagi.
   *
   * Dua kejadian yang berbeda mendarat di sini dan tak bisa dibedakan server:
   * tamu yang sama memesan lagi setelah membayar, ATAU tamu baru duduk di meja
   * yang belum dibereskan. Keduanya sah, jadi kasir yang memutuskan.
   *
   * Kalau tak ditanya dan ternyata tamu baru, `sejak` tetap menunjuk transaksi
   * tamu SEBELUMNYA — papan bilang "sudah duduk 2 jam" untuk orang yang baru
   * lima menit duduk, dan salahnya bertahan sampai jendela okupansi 12 jam
   * meluruhkannya sendiri.
   */
  const [tamuMejaId, setTamuMejaId] = useState<string | null>(null);
  /**
   * Konfirmasi "yakin ganti meja?" saat keranjang sudah terisi.
   *
   * Menukar meja diam-diam itu berbahaya dua arah: pesanan yang sudah diketik
   * untuk meja lama bisa ikut terbawa ke meja baru tanpa disadari, atau justru
   * hilang karena kasir mengira ganti meja = mulai dari nol. Jadi kasir yang
   * memutuskan: bawa pesanannya, simpan dulu jadi Open Bill di meja lama, atau
   * buang.
   */
  const [gantiMejaOpen, setGantiMejaOpen] = useState(false);

  const { data: openBills = [] } = useQuery({
    queryKey: ["open-bill", branchQuery],
    queryFn: () => api<OpenBillRow[]>(`/open-bill${branchQuery}`),
  });

  /**
   * Sisa porsi tiap menu di cabang aktif (info "sisa 2 lagi" untuk kasir).
   *
   * Galatnya WAJIB diambil. Peringatan stok di layar ini semuanya berbentuk
   * "tampil kalau ada masalah": badge `Habis`/`Sisa N` di tiap menu, dan garis
   * merah "⚠ Stok habis — pesanan 3" di keranjang. Keduanya diam bila
   * `sisaByMenu` tak menemukan menunya — yang MEMANG benar untuk menu yang tak
   * melacak stok, tapi jadi bohong saat bacaannya sendiri yang gagal.
   *
   * Tanpa `gagalSisa`, satu permintaan gagal membuat SELURUH peringatan lenyap
   * dan layar kasir jadi tak terbedakan dari "semua aman" — tepat di detik
   * pesanan diterima. Ketersediaan di aplikasi ini memberi tahu, tidak
   * melarang; jadi yang ditambahkan cuma keterangan, bukan gerbang.
   */
  const { data: ketersediaan = [], error: gagalSisa } = useQuery({
    queryKey: ["menu-ketersediaan", branchQuery],
    queryFn: () => api<MenuStokDto[]>(`/menu/ketersediaan${branchQuery}`),
  });
  const sisaByMenu = useMemo(
    () => new Map(ketersediaan.map((k) => [k.menu_id, k])),
    [ketersediaan],
  );

  // Autocomplete member: cari nama/WA yang cocok saat mengetik salah satu field.
  // Ditenangkan 300 ms: tiap ketukan huruf dulu satu permintaan ke server.
  // Server menjawab kosong untuk < 2 karakter, jadi tak perlu ditanyakan.
  const [cariTenang, setCariTenang] = useState(cariMember.trim());
  useEffect(() => {
    const t = setTimeout(() => setCariTenang(cariMember.trim()), 300);
    return () => clearTimeout(t);
  }, [cariMember]);
  const { data: memberSaran = [] } = useQuery({
    queryKey: ["member-cari", cariTenang],
    queryFn: () => api<MemberCariRow[]>(`/member-cari?q=${encodeURIComponent(cariTenang)}`),
    enabled: memberOpen && cariTenang.length >= 2,
  });

  const [memberPoin, setMemberPoin] = useState<MemberCariRow | null>(null);
  const saldo = useQuery({queryKey:["poin-member", memberPoin?.id], queryFn:()=>api<SaldoPoinMember>(`/aturan-kasir/member/${memberPoin!.id}`),
    enabled: !!memberPoin && memberPoin.wa === konsumenWa && aturan.nilai_poin > 0});
  /**
   * PIUTANG (bayar nanti) hanya untuk member ber-WA. Batasnya diperiksa
   * server; sisa batas di sini sekadar petunjuk bila member dipilih dari daftar.
   */
  const bolehPiutang = !!konsumenWa.trim();
  const memberPiutang = useQuery({
    queryKey: ["piutang-member", memberPoin?.id],
    queryFn: () => api<PiutangMemberDetail>(`/piutang/member/${memberPoin!.id}`),
    enabled: !!memberPoin && memberPoin.wa === konsumenWa,
  });
  useEffect(() => {
    if (bolehPiutang) return;
    setMetodeBayar((m) => (m === "piutang" ? "tunai" : m));
    setAlokasi((a) => (a.piutang ? { ...a, piutang: undefined } : a));
  }, [bolehPiutang]);
  /*
   * Status member (level, ulang tahun) hanya dibaca bila ada promo aktif yang
   * memerlukannya — server menghitung ulang dengan status yang sama, jadi
   * angka di layar dan tagihan tetap satu.
   */
  const adaPromoMember = aturan.promo.some((p) => p.aktif && promoUntukMember(p));
  const waDigit = konsumenWa.replace(/\D/g, "");
  // Jeda ketik: tiap digit (≥ 9) membuat server menjumlah belanja 12 bulan.
  const [waTenang, setWaTenang] = useState(waDigit);
  useEffect(() => {
    const t = setTimeout(() => setWaTenang(waDigit), 400);
    return () => clearTimeout(t);
  }, [waDigit]);
  const statusMember = useQuery({
    queryKey: ["status-member", waTenang, aturanQuery],
    queryFn: () =>
      api<StatusMemberDto>(
        `/aturan-kasir/status-member${aturanQuery || "?"}${aturanQuery ? "&" : ""}wa=${encodeURIComponent(waTenang)}`,
      ),
    enabled: adaPromoMember && waTenang.length >= 9,
    staleTime: 30_000,
  });
  // Status milik nomor yang masih diketik ulang tak dipakai — level orang lain.
  // Bayar ditahan selama jeda ketik juga, bukan hanya selama fetch.
  const statusMenunggu = adaPromoMember && waDigit.length >= 9 && waTenang !== waDigit;
  const levelMember = waTenang === waDigit && statusMember.data?.terdaftar ? statusMember.data : null;
  // Pilih member dari dropdown → isi nama & WA sekaligus, tutup dropdown.
  function pilihMember(m: MemberCariRow) {
    setMemberPoin(m); setPoin("");
    setKonsumenNama(m.nama);
    setKonsumenWa(m.wa);
    setMemberOpen(false);
    setCariMember("");
  }

  // Status okupansi meja — MEMBERI TAHU, TIDAK MELARANG. `mejaAktif` di bawah
  // sengaja TIDAK disaring berdasarkan status: efek di bawahnya melepas
  // `mejaId` begitu meja hilang dari daftar aktif, sehingga menyembunyikan meja
  // terisi akan membatalkan pemasangan meja saat melanjutkan open bill (bill
  // sah jadi tak bisa ditagih) dan — lebih halus — membuat `dineIn` jatuh ke
  // nilai cadangan `true`, sehingga pesanan bawa pulang terbukukan sebagai
  // makan di tempat dengan HPP yang salah. Satu meja dua bill juga sah di sini.
  const { data: mejaStatus = [], error: mejaStatusGagal } = useMejaStatus(branchQuery, isKasir);
  const statusMeja = useMemo(
    () => new Map(mejaStatus.map((s) => [s.meja_id, s])),
    [mejaStatus],
  );
  // Bill yang masih berjalan di meja terpilih — dicocokkan lewat `meja_id`,
  // BUKAN `meja_label`: label itu snapshot saat bill dibuat, jadi mencocokkan
  // lewat nama akan gagal sunyi begitu mejanya diganti nama.
  const billDiMeja = useMemo(
    () => (mejaId ? openBills.filter((b) => b.meja_id === mejaId) : []),
    [openBills, mejaId],
  );
  /**
   * MEJA DULU, BARU MENU.
   *
   * Tanpa meja, transaksi ini memang tak bisa diselesaikan — kedua tombol di
   * kaki keranjang sudah mati sejak awal. Yang salah selama ini: kasir tetap
   * bisa mengisi keranjang lebih dulu, lalu baru menabrak tombol mati di ujung
   * dan harus mundur mencari meja sambil pembeli menunggu. Jadi katalognya
   * ditutup sampai mejanya dipilih — sama seperti aplikasi mobile.
   */
  const perluPilihMeja = !mejaId;
  // Nama saja tak pernah jadi member (identitasnya WA — `lib/member-wa.ts`).
  // Dihitung dari keadaan yang SAMA dengan yang nanti dikirim ke server.
  const petunjukKonsumen = petunjukMember(konsumenNama, konsumenWa);
  const mejaAktif = useMemo(() => mejaList.filter((m) => m.is_active), [mejaList]);
  const mejaTerpilih = mejaAktif.find((m) => m.id === mejaId) ?? null;
  /**
   * Bill yang sedang dibuka, menurut catatan SERVER (bukan pilihan di layar).
   * Dipakai memastikan perpindahan meja terlihat sebelum disimpan: kasir menekan
   * Ganti, mejanya berubah di layar, tapi kartu Open Bill masih menyebut meja
   * lama — karena itu memang belum tersimpan. Tanpa keterangan, itu terbaca
   * "ganti mejanya tidak berpengaruh".
   */
  const billDibuka = editingBillId ? openBills.find((b) => b.id === editingBillId) : undefined;
  const pindahMeja =
    billDibuka && mejaId && billDibuka.meja_id !== mejaId ? billDibuka : undefined;
  // Meja menentukan mode transaksi: meja bernomor = dine-in (default), meja
  // Kasir & Take Away = bawa pulang. Sebelum meja dipilih, tampilan default dine-in.
  const dineIn = mejaTerpilih ? mejaTerpilih.tipe === "dine_in" : true;
  const siapa = [
    dineIn ? mejaTerpilih?.nama : labelAntrean(billDibuka?.nomor_antrean) ?? "Bawa pulang",
    konsumenNama.trim(),
  ].filter(Boolean).join(" · ");
  // Pencarian meja: cocok sebagian (mis. ketik "8" → "Meja 8"), tak harus persis.
  const mejaCocok = useMemo(() => {
    const q = mejaCari.trim().toLowerCase();
    if (!q) return mejaAktif;
    return mejaAktif.filter((m) => m.nama.toLowerCase().includes(q));
  }, [mejaAktif, mejaCari]);

  // Bila meja terpilih dinonaktifkan/dihapus dari master, lepaskan pilihan.
  useEffect(() => {
    if (mejaId && !mejaAktif.some((m) => m.id === mejaId)) setMejaId(null);
  }, [mejaId, mejaAktif]);

  // Ganti cabang data di tengah sesi (dari Kantor) → keranjang, open bill,
  // dan data konsumen milik cabang sebelumnya tidak boleh terbawa: transaksi
  // akan terkirim dengan branch_id BARU sementara isinya dari katalog lama.
  const cabangSebelum = useRef(branchId);
  useEffect(() => {
    if (cabangSebelum.current === branchId) return;
    cabangSebelum.current = branchId;
    resetTransaksi();
  }, [branchId]);

  // Reset kotak pencarian tiap modal dibuka.
  useEffect(() => {
    if (mejaModalOpen) setMejaCari("");
  }, [mejaModalOpen]);

  // Simpan preferensi tampilan katalog (foto / kode) antar sesi.
  useEffect(() => {
    tulisLokal("kakarut.kasirTampilan", tampilan);
  }, [tampilan]);

  function pilihMeja(id: string) {
    // Meja lunas-tapi-belum-dibereskan: tanya dulu tamunya sama atau baru.
    const st = statusMeja.get(id);
    if (st?.lunas_masih_duduk) {
      setTamuMejaId(id);
      return;
    }
    setMejaId(id);
    setMejaModalOpen(false);
    setKeranjangBuka(false); // meja baru → kasir mau memilih menu

    /**
     * Meja dine-in yang masih punya bill BELUM DIBAYAR → tampilkan pesanannya.
     *
     * Sebelum ini memilih meja hanya menyetel `mejaId`. Kasir lalu melihat
     * keranjang kosong, mengira mejanya kosong, mengetik pesanan dari nol —
     * dan baru ditolak 409 di tombol Simpan, harus mundur lagi. Pesanan yang
     * sedang berjalan di meja itu memang yang paling ingin ia lihat.
     *
     * Kasir & Take Away DIKECUALIKAN: ia sengaja boleh menampung banyak bill bawa
     * pulang sekaligus (tak kena aturan satu-meja-satu-bill), jadi memuat
     * salah satunya justru menebak yang salah.
     */
    const m = mejaAktif.find((x) => x.id === id);
    /*
     * KASIR & TAKE AWAY menampung BANYAK pesanan sekaligus (permintaan
     * pemilik 2026-11-11), masing-masing bernomor antrean TA-n. Memilihnya
     * menawarkan daftar pesanan take away yang masih berjalan + pesanan baru —
     * bukan menebak salah satunya. Hanya saat memulai transaksi, bukan saat
     * memindahkan bill yang sedang dibuka.
     */
    if (m?.tipe === "takeaway") {
      if (!editingBillId && openBills.some((b) => b.meja_id === id)) setTakeAwayOpen(true);
      return;
    }
    if (m?.tipe !== "dine_in") return;
    const billDiSitu = openBills.filter((b) => b.meja_id === id);
    if (billDiSitu.length === 0) return;
    // Sudah membuka bill meja itu → tak ada yang perlu dimuat lagi.
    if (billDiSitu.some((b) => b.id === editingBillId)) return;
    // Keranjang kosong & cuma satu bill → muat langsung, tak ada yang hilang.
    if (billDiSitu.length === 1 && cart.length === 0) {
      void bukaBill(billDiSitu[0].id);
      return;
    }
    // Keranjang terisi (ada yang bisa hilang) atau lebih dari satu bill →
    // biarkan kasir memilih; modalnya sudah memperingatkan soal tertimpa.
    setBillGandaOpen(true);
  }

  /** "Tamu yang sama" — lanjut di meja itu, konsumennya dibawa supaya member tak terputus. */
  function lanjutTamuSama(id: string) {
    const st = statusMeja.get(id);
    setMejaId(id);
    if (st?.konsumen_nama) setKonsumenNama(st.konsumen_nama);
    if (st?.konsumen_wa) setKonsumenWa(st.konsumen_wa);
    setTamuMejaId(null);
    setMejaModalOpen(false);
    setKeranjangBuka(false);
  }

  const kategoriTampil = useMemo(() => {
    const adaMenu = new Set((menus ?? []).map((m) => m.category_id));
    return kategori.filter((k) => adaMenu.has(k.id));
  }, [kategori, menus]);

  const menuTampil = useMemo(() => {
    const q = cariMenu.trim().toLowerCase();
    const list = menus ?? [];
    // pencarian nama/kode menu berlaku lintas kategori; tanpa pencarian → filter kategori
    if (q)
      return list.filter(
        (m) => m.nama.toLowerCase().includes(q) || (m.kode?.toLowerCase().includes(q) ?? false),
      );
    if (!aktifKategori) return list;
    return list.filter((m) => m.category_id === aktifKategori);
  }, [menus, aktifKategori, cariMenu]);

  // Tampilan "kode": semua menu dikelompokkan per kategori (lintas kategori,
  // mengabaikan kategori aktif) — semua kategori tampil sekaligus. Pencarian
  // nama/kode tetap berlaku.
  const menuKodeGroups = useMemo(() => {
    const q = cariMenu.trim().toLowerCase();
    const list = (menus ?? []).filter(
      (m) => !q || m.nama.toLowerCase().includes(q) || (m.kode?.toLowerCase().includes(q) ?? false),
    );
    const byCat = new Map<string, MenuDto[]>();
    for (const m of list) {
      const arr = byCat.get(m.category_id) ?? [];
      arr.push(m);
      byCat.set(m.category_id, arr);
    }
    return kategoriTampil
      .map((k) => ({ kategori: k, items: byCat.get(k.id) ?? [] }))
      .filter((g) => g.items.length > 0);
  }, [menus, cariMenu, kategoriTampil]);

  /** menu ber-add-on yang sedang menunggu pilihan kasir */
  const [pilihAddonUntuk, setPilihAddonUntuk] = useState<MenuDto | null>(null);

  /** Ketukan menu: menu ber-add-on membuka pemilih, selebihnya langsung masuk. */
  function ketukMenu(menu: MenuDto) {
    if (butuhPemilihAddon(menu)) setPilihAddonUntuk(menu);
    else tambah(menu);
  }

  /** Satu porsi lagi di baris pertama yang [cocok], atau [baru] di bawah [asal] (kosong: paling bawah). */
  function masukkan(cocok: (l: CartLine) => boolean, baru: CartLine, asal?: CartLine) {
    refSorot.current = cocok;
    setCart((prev) => {
      const idx = prev.findIndex(cocok);
      if (idx >= 0) return prev.map((l, i) => (i === idx ? { ...l, qty: l.qty + 1 } : l));
      const di = asal ? prev.findIndex((l) => l.key === asal.key) + 1 : prev.length;
      return [...prev.slice(0, di), baru, ...prev.slice(di)];
    });
  }

  function tambah(menu: MenuDto, addons: AddonBarisDto[] = []) {
    const tanda = tandaPilihan(addons);
    // Digabung HANYA dengan baris menu yang sama DAN add-on yang sama persis,
    // dan tak pernah dengan yang sudah ditutup dapur: porsinya ikut batal atau
    // ikut selesai, dan tak pernah dimasak (UAT 2026-12-24, temuan 6).
    masukkan(
      (l) => bisaDitambah(l.pesananStatus) && l.menu.id === menu.id && tandaPilihan(l.addons) === tanda,
      { key: uuidV4(), menu, qty: 1, addons, dineInOverride: null, catatan: "" },
    );
  }

  /**
   * "+" pada sajian yang sudah selesai dimasak: satu porsi lagi yang seperti
   * itu, jadi catatan dan penyajiannya ikut. Barisnya sendiri, tepat di bawah
   * yang ditekan, dan harganya harga hari ini seperti pesanan baru lainnya.
   */
  function pesanLagi(asal: CartLine) {
    const menu = menus?.find((m) => m.id === asal.menu.id);
    if (!menu) return;
    const addons = addonPesanLagi(menu, asal.addons);
    if (!addons) return setPilihAddonUntuk(menu);
    const tanda = tandaPilihan(addons);
    masukkan(
      (l) =>
        !l.billItemId &&
        l.menu.id === menu.id &&
        tandaPilihan(l.addons) === tanda &&
        l.dineInOverride === asal.dineInOverride &&
        l.catatan.trim() === asal.catatan.trim(),
      { ...pesananBaruDari(asal, uuidV4(), 1), menu, addons },
      asal,
    );
  }

  function ubahCatatanLine(key: string, val: string) {
    setCart((prev) => prev.map((l) => (l.key === key ? { ...l, catatan: val } : l)));
  }

  function ubahQty(key: string, delta: number) {
    setCart((prev) =>
      prev
        .map((l) => {
          if (l.key !== key) return l;
          /**
           * Baris yang SUDAH masuk bill sudah tayang di papan dapur sejak bill
           * disimpan — bisa jadi sudah dimasak. Menghapusnya dari keranjang
           * membuat `PUT` membuangnya dari bill, dan barisnya lenyap dari papan
           * tanpa jejak siapa pun: dapur kehilangan pekerjaan yang sudah
           * dikerjakan tanpa ada yang bisa menjelaskan ke mana.
           *
           * Karena itu qty-nya TIDAK BOLEH TURUN SAMA SEKALI — bukan sekadar
           * ditahan di 1. Lantai 1 hanya menyelamatkan porsi terakhir: baris
           * qty 3 yang ketiga porsinya sudah dimasak masih bisa diturunkan ke
           * 1, dan dua porsi itu hilang dari tagihan persis dengan cara yang
           * hendak dicegah — tanpa baris `pesanan_logs`, tanpa pelaku, tanpa
           * waktu, dan tanpa ada yang membayar makanan yang terlanjur dibuat.
           *
           * Menambah tetap bebas selama dapurnya masih mengerjakan. Mengurangi
           * lewat Papan Pesanan, yang menyimpan pelaku & waktunya. Penjagaan
           * ditaruh DI SINI, bukan cuma di tombolnya, supaya tak ada jalur lain
           * yang melewatinya.
           */
          if (delta < 0 && l.billItemId) return l;
          // Yang sudah ditutup dapur (batal atau selesai) tak bertambah di
          // barisnya: porsinya ikut tertutup. Pesan lagi = baris baru.
          if (!bisaDitambah(l.pesananStatus)) return l;
          return { ...l, qty: Math.max(0, l.qty + delta) };
        })
        .filter((l) => l.qty > 0),
    );
  }

  function toggleLineDineIn(key: string) {
    setCart((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const efektif = l.dineInOverride ?? dineIn;
        return { ...l, dineInOverride: !efektif };
      }),
    );
  }

  // Baris yang dibatalkan dapur tak jadi dibuat → tak ikut dihitung & tak ikut
  // dibayar. Ia tetap ada di `cart` supaya `PUT` tidak kehilangan barisnya.
  const cartTagih = cart.filter((l) => !dibatalkan(l));
  const subtotal = cartTagih.reduce((a, l) => a + hargaBaris(l) * l.qty, 0);
  // Satu teks untuk kotak keranjang DAN bilah keranjang di HP — dua tempat
  // itu menampilkan angka yang sama, jadi diformat sekali, bukan dua kali.
  const subtotalTeks = formatRupiah(subtotal);

  /**
   * PRACEK STOK SELURUH KERANJANG — pertanyaan yang `sisaByMenu` di atas TAK
   * BISA jawab.
   *
   * Badge & garis merah di atas menilai TIAP BARIS terhadap sisa porsi MENUNYA
   * SENDIRI. Komentar gerbangnya di server sudah menyatakan itu tak setara:
   * "dua menu berbeda bisa memperebutkan bahan yang sama dalam satu struk, dan
   * hanya jumlah inilah yang tahu." Terukur lewat HTTP 2026-09-06: dari 57
   * menu, 38 berbagi bahan pembatas dengan menu lain — keranjang 20 "Premium
   * Basooopa B" (sisa 26) + 20 "Favorit Set 1" (sisa 40) membuat layar ini
   * DIAM SEPENUHNYA, lalu Bayar ditolak "Stok tidak cukup: Baso aci jando
   * (sisa 80 butir, butuh 100)".
   *
   * Kalimatnya datang dari server (`.pesan`) dan dipakai APA ADANYA: ia
   * dirakit perakit yang SAMA dengan pesan penolakan, jadi yang dibaca kasir
   * sekarang sama persis dengan yang akan ia terima bila tetap menekan Bayar.
   * Merakit ulang di sini akan melahirkan kalimat kedua yang menyimpang.
   *
   * TIDAK MELARANG. Tombol Bayar tetap hidup — keputusan pemilik 2026-09-06,
   * dan sejalan dengan aturan yang sudah berlaku di layar ini: ketersediaan
   * memberi tahu, tidak melarang. Data pracek bisa basi; server tetap
   * penghakim tunggal.
   */
  const cekBadan = useMemo(
    () =>
      cartTagih.length === 0
        ? null
        : {
            is_dine_in: dineIn,
            ...(editingBillId ? { open_bill_id: editingBillId } : {}),
            items: cartTagih.map((l) => ({
              menu_id: l.menu.id,
              qty: l.qty,
              ...(l.dineInOverride !== null ? { is_dine_in: l.dineInOverride } : {}),
              ...(l.addons.length > 0 ? { addons: pilihanAddon(l) } : {}),
            })),
          },
    [cartTagih, dineIn, editingBillId],
  );
  /*
   * DITENANGKAN 400 ms. Tiap ketukan "+" mengubah badan, dan tiap badan baru
   * dulu langsung menjadi satu `POST /penjualan/cek-stok` — yang menghitung
   * saldo bahan cabang. Kasir yang mengetuk "+" lima kali di tiga menu
   * mengirim lima belas hitungan untuk satu pesanan. Keranjang yang dikosongkan
   * tetap langsung (tak ada yang perlu ditanyakan).
   */
  const cekTeks = cekBadan === null ? null : JSON.stringify(cekBadan);
  const [cekTenang, setCekTenang] = useState<string | null>(cekTeks);
  useEffect(() => {
    if (cekTeks === null) {
      setCekTenang(null);
      return;
    }
    const t = setTimeout(() => setCekTenang(cekTeks), 400);
    return () => clearTimeout(t);
  }, [cekTeks]);
  const { data: cekStok, error: gagalCek } = useQuery({
    // Kuncinya BADANNYA, bukan penghitung perubahan: dua keranjang yang isinya
    // sama tak perlu ditanyakan dua kali, dan react-query menyimpan jawabannya.
    queryKey: ["cek-stok", branchQuery, cekTenang],
    // Jalurnya TANPA `branchQuery`, persis seperti `POST /penjualan` di bawah:
    // keduanya menyerahkan cabang ke `resolveBranchId` sisi server. Pracek yang
    // menanyakan cabang LAIN daripada yang akan ditulis adalah pracek yang
    // meramal transaksi yang bukan ini. `branchQuery` tetap di queryKey supaya
    // pindah cabang membatalkan jawaban lama.
    queryFn: () =>
      api<CekStokResult>("/penjualan/cek-stok", { method: "POST", body: JSON.parse(cekTenang!) }),
    enabled: cekTenang !== null,
    // Jawaban lama tetap ditampilkan sementara yang baru diambil — tanpa ini
    // peringatannya BERKEDIP hilang setiap kali qty diubah, dan yang paling
    // sering diubah justru qty yang sedang bermasalah.
    placeholderData: (lama) => lama,
  });

  /**
   * YANG BARU DIKETUK DIBAWA KE DEPAN MATA. Seluruh keranjang satu gulungan,
   * jadi di laptop kecil baris baru bisa jatuh di bawah batasnya. Diulang saat
   * peringatan stoknya datang (ia mengambil tempat dari bawah), sampai kasir
   * sendiri menyentuh atau menggulung keranjangnya: sesudah itu barisnya tak
   * boleh bergeser dari bawah jarinya.
   */
  useLayoutEffect(() => {
    // Pesanan berikutnya mulai dari atas: di sana nomor antrean disebutkan.
    if (cart.length === 0) refSorot.current = null;
    const sorot = refSorot.current;
    const daftar = refDaftarPesanan.current;
    if (typeof sorot === "function") return perlihatkan(daftar?.children[cart.findIndex(sorot)]);
    if (cart.length === 0 || sorot) refIsiKeranjang.current?.scrollTo(0, 0);
    if (sorot) perlihatkan(daftar);
    if (sorot === "lembar") perlihatkan(refKonsumen.current);
  }, [cart, keranjangBuka, cekStok, gagalCek]);

  // diskon per transaksi (cermin logika server: clamp ke [0, subtotal])
  // `angkaDari`, bukan `Number`: kotaknya melayani DUA mode sekaligus —
  // persen ("7,5") dan nominal rupiah ("10.000"). `Number` salah di keduanya:
  // komanya jadi NaN, titik ribuannya jadi 10. Satu pengurai menutup dua-duanya
  // tanpa perlu percabangan per mode.
  const diskonNilaiNum = angkaDari(diskonNilai) || 0;
  // Pecahan mata uang perusahaan (0 rupiah · 2 riyal) — dioper ke rumus yang
  // SAMA dengan server, supaya angka yang dijanjikan ke tamu tak berselisih.
  const pecahan = pecahanUang();
  const diskon =
    diskonNilaiNum <= 0
      ? 0
      : diskonTipe === "persen"
        ? batasDiskonRupiah(subtotal, Math.min(100, diskonNilaiNum), pecahan)
        : Math.min(subtotal, bulatUang(diskonNilaiNum, pecahan));
  // batas diskon utk KASIR (owner/admin bebas → 100%)
  const maksDiskonPersen = isKasir ? (pb1Conf?.diskon_maks_persen ?? 100) : 100;
  const subtotalNet = subtotal - diskon;
  // `hitungPb1`, bukan rumusnya ditulis ulang: angka ini DIJANJIKAN ke tamu
  // sebelum ia membayar, sementara yang benar-benar ditagih dihitung server
  // dengan fungsi yang sama. Selama keduanya satu fungsi, keduanya mustahil
  // berselisih. Menyalin rumusnya membuat selisih itu cuma menunggu seseorang
  // mengubah pembulatan di satu sisi — dan kasir baru tahu saat tamu protes.
  const pb1Biasa = pb1Conf?.pb1_enabled ? hitungPb1(subtotalNet, pb1Conf.pb1_rate, pecahan) : 0;
  function hitungTagihan(waktu: Date) {
    const jam = new Intl.DateTimeFormat("en-GB", {
      timeZone: zonaPerusahaan(), hour: "2-digit", minute: "2-digit",
    }).format(waktu);
    // en-CA = "YYYY-MM-DD" — tanggal di zona perusahaan untuk jadwal hari/tanggal promo.
    const tanggal = new Intl.DateTimeFormat("en-CA", {
      timeZone: zonaPerusahaan(), year: "numeric", month: "2-digit", day: "2-digit",
    }).format(waktu);
    const pos = hitungAturanKasir({
      aturan, kanal, jam, tanggal, voucher,
      items: cartTagih.map(l => ({
        menu: l.menu.id, qty: l.qty, harga: hargaBaris(l), dineIn: l.dineInOverride ?? dineIn,
      })),
      branch: branchId ?? auth?.user.branch_id ?? "",
      diskonManual: diskon, poin: Number(poin),
      pb1Persen: pb1Conf?.pb1_enabled ? pb1Conf.pb1_rate : 0, member: !!konsumenWa.trim(), pecahan,
      level: levelMember?.level_id ?? null, ulangTahun: levelMember?.ulang_tahun ?? false,
    });
    return { pos, total: versi?.versi || kanal !== "toko" ? pos.total : (pecahan > 0 ? bulatUang(subtotalNet + pb1Biasa, pecahan) : subtotalNet + pb1Biasa) };
  }
  const { pos: hitung, total } = hitungTagihan(new Date());
  const totalBerubah = konfirmasiBayar !== null && konfirmasiBayar.total !== total;
  const langkahBayar = konfirmasiBayar && !konfirmasiBayar.perluUlang && !totalBerubah ? "bayar" : "resume";
  const manualTerpakai = diskon > 0 && !hitung.promo;
  const diskonLewatBatas = isKasir && manualTerpakai &&
    diskonPerluPin(diskon, subtotal, maksDiskonPersen, diskonTipe === "persen" ? diskonNilaiNum : null, pecahan);
  const diskonBelumLengkap = manualTerpakai &&
    (diskonKategori === null || (diskonKategori === "lainnya" && !diskonCatatan.trim()) ||
      (diskonLewatBatas && diskonPin.length !== 6));
  const pb1 = versi?.versi ? hitung.pb1 : pb1Biasa;
  // pembayaran tunai: uang diterima → kembalian; kurang = uang < total
  const uangNum = Number(uangDiterima) || 0;
  const sambungCabang = branchQuery ? "&" + branchQuery.slice(1) : "";
  const { data: daftarDp, error: galatDp, isLoading: memuatDp } = useQuery({
    queryKey: ["reservasi-dp", branchQuery],
    queryFn: () => api<DaftarReservasiDto>(`/reservasi?dp_aktif=1${sambungCabang}`),
    enabled: pilihDpOpen,
  });
  useEffect(() => {
    if (!dpRsv) return;
    if (dpRsv.saldo_dp >= total) {
      setMetodeBayar("dp");
      setAlokasi({});
    } else {
      setMetodeBayar("campuran");
      setAlokasi((a) => (a.dp === String(dpRsv.saldo_dp) ? a : { ...a, dp: String(dpRsv.saldo_dp) }));
    }
  }, [dpRsv, total]);
  function lepasDp() {
    setDpRsv(null);
    setMetodeBayar("tunai");
    setAlokasi({});
  }
  const campuran = metodeBayar === "campuran";
  const tunai = campuran ? Number(alokasi.tunai || 0) : metodeBayar === "tunai" ? total : 0;
  const uangKurang = uangNum > 0 && uangNum < tunai;
  const alokasiKurang = campuran && (rincian(alokasi).length < 2 || sisaAlokasi(total,alokasi) !== 0);
  const kembalian = Math.max(0,uangNum-tunai);

  /**
   * KUNCI IDEMPOTENSI satu pembayaran, bertahan melintasi percobaan ulang.
   *
   * Dibuat sekali saat Bayar pertama kali ditekan dan BARU dilepas setelah
   * transaksinya benar-benar tercatat. Kalau ia dibuat ulang tiap percobaan,
   * pengaman ini tak ada gunanya: justru percobaan KEDUA-lah yang harus
   * membawa kunci yang sama, karena di situlah penjualan dobel lahir.
   *
   * Tandanya baris keranjang. Selama satu baris pun masih ada, ini masih
   * pesanan yang tadi; yang semua barisnya sudah lain mendapat kunci baru.
   */
  const refPembayaran = useRef<KunciPesanan | null>(null);
  const tandaPesanan = cart.map((l) => l.key);
  /**
   * Kunci yang sama untuk Open Bill dan Perbarui Bill. Server memulangkan bill
   * yang tadi tersimpan dengan isinya yang TADI; bedanya disusulkan `simpanBill`.
   */
  const refBill = useRef<KunciBill<CartLine> | null>(null);
  /**
   * Kiriman terakhir yang jawabannya hilang: mungkin tercatat, mungkin tidak.
   * Kasir diminta mengulanginya, selama yang di layar masih pesanan yang itu.
   */
  const [belumPasti, setBelumPasti] = useState<"bayar" | "bill" | null>(null);
  const catatGagal = (jalur: "bayar" | "bill", e: unknown) =>
    setBelumPasti((b) => (jawabanHilang(e) ? jalur : b === jalur ? null : b));
  const bayarMenggantung = belumPasti === "bayar" && masihPesanan(refPembayaran.current, tandaPesanan);

  const bayar = useMutation({
    mutationFn: () => {
      refPembayaran.current = kunciPesanan(refPembayaran.current, tandaPesanan);
      /*
       * Pembayaran menagih keranjang INI lalu menutup bill-nya seluruhnya.
       * Terukur 26 Des 2026: kasir lain menaikkan satu sajian dari 1 ke 2,
       * layar ini menaikkannya juga lalu langsung membayar; struknya 2 porsi,
       * padahal yang dipesan 3. Jadi sidik bill-nya ikut, seperti di
       * `simpanBill`, dan penolakannya diurus di bawah.
       */
      const sidik = billDimuat?.id === editingBillId ? billDimuat?.sidik : undefined;
      return api<SaleResult>("/penjualan", {
        method: "POST",
        body: {
          /*
           * Jaringan yang putus SESUDAH server menyimpan tapi SEBELUM
           * balasannya sampai membuat kasir melihat galat, lalu menekan Bayar
           * lagi — ia tak punya cara tahu transaksinya sudah tercatat. Tanpa
           * `client_ref`, tekanan kedua itu membuat penjualan KEDUA untuk satu
           * kali pembayaran: omzet, stok, dan HPP terhitung dua kali.
           *
           * Server sudah lama menyediakan penangkalnya — `cariHasilIdempoten`
           * diperiksa paling awal di `POST /penjualan` dan membalas penjualan
           * yang sudah ada — dan klien Flutter memakainya. Web tidak, sampai
           * sekarang.
           *
           * Catatan yang disengaja: bila kasir mengubah keranjang lalu menekan
           * Bayar lagi SESUDAH percobaan yang ternyata sudah tersimpan, server
           * membalas penjualan yang ASLI, bukan keranjang barunya. Itu memang
           * yang benar — uangnya sudah berpindah untuk transaksi yang itu.
           */
          client_ref: refPembayaran.current.ref,
          ...(versi && {kanal, versi_aturan:versi.versi, total_dilihat:total, voucher:voucher.trim(), tukar_poin:Number(poin)}),
          ...(!isKasir && branchId ? { branch_id: branchId } : {}),
          is_dine_in: dineIn,
          meja_id: mejaId ?? undefined,
          ...(konsumenNama.trim() ? { customer_nama: konsumenNama.trim() } : {}),
          ...(konsumenWa.trim() ? { customer_wa: konsumenWa.trim() } : {}),
          metode_bayar: metodeBayar,
          ...(dpRsv ? { reservasi_id: dpRsv.id } : {}),
          ...(campuran ? {pembayaran:rincian(alokasi)} : {}),
          ...(tunai > 0 && uangNum > 0 ? { uang_diterima: uangNum } : {}),
          ...(!campuran && metodeBayar !== "tunai" && metodeBayar !== "piutang" && metodeBayar !== "dp" && refBayar.trim() ? { ref_bayar: refBayar.trim() } : {}),
          ...(diskon > 0
            ? {
                diskon_tipe: diskonTipe,
                diskon_nilai: diskonNilaiNum,
                diskon_kategori: manualTerpakai ? diskonKategori : null,
                diskon_catatan: manualTerpakai ? diskonCatatan.trim() || null : null,
                ...(diskonLewatBatas ? { diskon_pin_owner: diskonPin } : {}),
              }
            : {}),
          // membayar open bill → server menagih harga yang dikunci di bill
          ...(editingBillId ? { open_bill_id: editingBillId, ...(sidik ? { open_bill_sidik: sidik } : {}) } : {}),
          // `cartTagih`, bukan `cart`: sajian yang dibatalkan dapur (bahan
          // habis) tak jadi dibuat, jadi tak masuk penjualan — tak ditagih,
          // tak memotong stok, tak menambah HPP. Servernya menerima ini:
          // `createSale` hanya memeriksa baris yang MEMBAWA `open_bill_item_id`
          // dan menutup bill lewat id-nya, bukan dengan mencocokkan barisnya.
          items: cartTagih.map((l) => ({
            menu_id: l.menu.id,
            qty: l.qty,
            ...(l.dineInOverride !== null ? { is_dine_in: l.dineInOverride } : {}),
            ...(l.catatan.trim() ? { catatan: l.catatan.trim() } : {}),
            ...(editingBillId && l.billItemId ? { open_bill_item_id: l.billItemId } : {}),
            // Baris bill memakai snapshot add-on bill di server; baris baru
            // membawa pilihannya sendiri.
            ...(!(editingBillId && l.billItemId) && l.addons.length > 0 ? { addons: pilihanAddon(l) } : {}),
          })),
        },
      }).catch(async (e: unknown) => {
        const berubah = await muatBillBerubah(e, editingBillId, billDimuat, "lanjutkan pembayarannya", true);
        if (!berubah) throw e;
        // Uang yang tadi disebut ke tamu bisa sudah bukan totalnya: kasir
        // membacakan pesanannya lagi sebelum menerima uang.
        setKonfirmasiBayar({ total, perluUlang: true });
        throw berubah;
      });
    },
    onError: (e) => catatGagal("bayar", e),
    onSuccess: (data) => {
      // Transaksi ini sudah punya rumah. Kunci berikutnya harus BARU — memakai
      // ulang kunci ini akan membuat server membalas struk yang lama untuk
      // transaksi berikutnya, dan penjualan yang sesungguhnya tak pernah
      // tercatat.
      setStruk(data);
      setResumeOpen(false);
      // bill ditutup SERVER di dalam transaksi createSale (open_bills.closed_at
      // + sale_id). Dulu dikirim dari sini sebagai DELETE fire-and-forget —
      // gagal diam-diam bila jaringan putus, dan jalur sinkron offline tak
      // pernah mengirimnya sama sekali, jadi bill hantu menumpuk.
      resetTransaksi();
      // modal pilih meja dibuka lagi saat struk ditutup (transaksi berikutnya)
      queryClient.invalidateQueries({ queryKey: ["stok"] });
      queryClient.invalidateQueries({ queryKey: ["laporan"] });
      // daftar Riwayat Transaksi — kuncinya "riwayat", BUKAN "penjualan"
      // (itu nama endpoint-nya, bukan kunci query-nya)
      queryClient.invalidateQueries({ queryKey: ["riwayat"] });
      queryClient.invalidateQueries({ queryKey: ["open-bill"] });
      queryClient.invalidateQueries({ queryKey: ["menu-ketersediaan"] });
      // papan pesanan dapur/bar: kartu berpindah dari "belum dibayar" ke
      // penjualan pada detik ini juga, jangan tunggu polling 15 dtk berikutnya
      queryClient.invalidateQueries({ queryKey: ["pesanan"] });
      // meja langsung tertandai terisi — transaksi lunas TIDAK mengosongkannya
      queryClient.invalidateQueries({ queryKey: ["meja-status"] });
    },
  });
  /**
   * Galatnya milik pesanan yang ditolak itu. "Pesanan yang sama persis sudah
   * dibayar" menyuruh kasir mengosongkan keranjangnya, dan tamu berikutnya tak
   * boleh disambut kalimat yang sama.
   */
  const galatBayar = masihPesanan(refPembayaran.current, tandaPesanan) ? bayar.error : null;

  // Kosongkan seluruh state transaksi (dipakai setelah bayar / simpan bill).
  function resetTransaksi() {
    refPembayaran.current = null;
    refBill.current = null;
    setBelumPasti(null);
    simpanBill.reset(); // galatnya milik pesanan yang ini, bukan yang berikutnya
    setMemberPoin(null);
    setCart([]);
    setKanal("toko"); setPoin(""); setVoucher("");
    setKonsumenNama("");
    setKonsumenWa("");
    setCariMember("");
    setMemberOpen(false);
    setDiskonNilai("");
    setDiskonKategori(null);
    setDiskonCatatan("");
    setDiskonPin("");
    setMetodeBayar("tunai");
    setDpRsv(null);
    setAlokasi({});
    setRefBayar("");
    setUangDiterima("");
    setKonfirmasiBayar(null);
    setMejaId(null);
    setEditingBillId(null);
    setBillDimuat(null);
  }

  /**
   * HALAMANNYA DIBUANG DI TENGAH PESANAN (sesi berakhir, atau dimuat ulang dari
   * aplikasi ini): isinya dititipkan saat itu, lalu dipasang lagi untuk orang
   * yang sama (`lib/keranjang-titipan.ts`).
   *
   * Kedua kuncinya ikut. Bila percobaan terakhir ternyata sudah tercatat di
   * server, tekanan berikutnya memulangkan struk atau bill itu, bukan membuat
   * yang kedua. PIN diskon sengaja TIDAK ikut: ia milik owner/admin yang
   * mengetiknya, bukan milik kasir ini.
   */
  const isiKeranjang = {
    cart, mejaId, editingBillId, billDimuat, kanal, voucher, poin, konsumenNama, konsumenWa, memberPoin,
    diskonTipe, diskonNilai, diskonKategori, diskonCatatan,
    metodeBayar, alokasi, dpRsv, refBayar, uangDiterima, belumPasti,
    kunciBayar: null as KunciPesanan | null,
    kunciBill: null as KunciBill<CartLine> | null,
  };
  useEffect(() =>
    daftarkanTitipan((kirimanTerputus) => {
      if (!auth || cart.length === 0) return null;
      const diJalan = bayar.isPending ? "bayar" : simpanBill.isPending ? "bill" : null;
      return {
        pemilik: auth.user,
        isi: {
          ...isiKeranjang,
          belumPasti: (kirimanTerputus && diJalan) || belumPasti,
          kunciBayar: refPembayaran.current,
          kunciBill: refBill.current,
        },
      };
    }),
  );
  useEffect(() => {
    // Menunggu daftar mejanya BERHASIL dibaca, bukan sekadar selesai dicoba:
    // sesudah muat ulang servernya bisa masih naik-turun, daftar yang gagal
    // terbaca kosong, dan efek di atas melepas meja yang tak ada di daftar.
    if (!auth || !mejaSiap) return;
    const titipan = ambilTitipan<Partial<typeof isiKeranjang>>(auth.user);
    if (!titipan) return;
    // "Perbarui sekarang": yang menitipkan versi lama, yang membacanya versi
    // baru. Isian yang belum dikenalnya memakai nilai awal.
    const t = { ...isiKeranjang, ...titipan };
    refPembayaran.current = t.kunciBayar;
    refBill.current = t.kunciBill;
    setBelumPasti(t.belumPasti);
    refSorot.current = "daftar";
    setCart(t.cart);
    setMejaId(t.mejaId);
    setEditingBillId(t.editingBillId);
    setBillDimuat(t.billDimuat);
    setKanal(t.kanal); setVoucher(t.voucher); setPoin(t.poin);
    setKonsumenNama(t.konsumenNama);
    setKonsumenWa(t.konsumenWa);
    setMemberPoin(t.memberPoin);
    setDiskonTipe(t.diskonTipe);
    setDiskonNilai(t.diskonNilai);
    setDiskonKategori(t.diskonKategori);
    setDiskonCatatan(t.diskonCatatan);
    setMetodeBayar(t.metodeBayar);
    setAlokasi(t.alokasi);
    setDpRsv(t.dpRsv);
    setRefBayar(t.refBayar);
    setUangDiterima(t.uangDiterima);
    setMejaModalOpen(false);
    setKeranjangBuka(true); // di HP: langsung tampilkan yang tadi terputus
  }, [mejaSiap]);

  /**
   * "Tamu baru" — bereskan meja dulu, lalu pakai untuk tamu berikutnya.
   *
   * Pengosongan HARUS lewat server, bukan sekadar tidak ditanya lagi: batasnya
   * ditulis ke `meja_kosong_logs`, dan itulah yang memotong hitungan "sudah
   * duduk berapa lama". Tanpa panggilan ini, `sejak` tetap menunjuk transaksi
   * tamu sebelumnya.
   *
   * Meja lunas tak punya tagihan berjalan, jadi tak perlu `paksa` — server
   * menjawab 200 langsung.
   */
  const bereskanLaluPakai = useMutation({
    mutationFn: (id: string) =>
      api(`/meja/${id}/kosongkan${branchQuery}`, { method: "POST", body: {} }),
    onSuccess: (_d, id) => {
      setMejaId(id);
      setKonsumenNama("");
      setKonsumenWa("");
      setTamuMejaId(null);
      setMejaModalOpen(false);
      setKeranjangBuka(false);
      queryClient.invalidateQueries({ queryKey: ["meja-status"] });
    },
  });

  // Simpan keranjang sebagai open bill (belum dibayar) — buat baru / perbarui.
  /**
   * SLIP PESANAN dari isi KERANJANG — menu & jumlah saja, tanpa harga.
   *
   * Dibangun dari keranjang, bukan dari bill yang tersimpan, dan itu disengaja:
   * `simpanBill` memanggil `resetTransaksi()` saat sukses, jadi sesudah disimpan
   * tak ada lagi yang bisa dicetak. Mencetak dari keranjang juga membuatnya
   * berguna SEBELUM disimpan — dapur biasanya menerima pesanan begitu dicatat,
   * bukan menunggu tamunya membayar.
   *
   * Tipenya `OrderSlipData` yang memang tak punya kolom harga, jadi ini bukan
   * struk yang harganya disembunyikan: tak ada angka rupiah yang bisa ikut.
   *
   * `cartTagih`, bukan `cart`: kertas ini perintah masak, dan yang dibatalkan
   * dapur di atasnya menyuruh dapur membuatnya lagi. Slip server sama.
   */
  const [slipError, setSlipError] = useState<string | null>(null);
  const [slipPending, setSlipPending] = useState(false);
  async function cetakSlipPesanan() {
    setSlipError(null);
    setSlipPending(true);
    try {
      await printOrderSlip({
        companyNama: company?.nama ?? "",
        branchNama: cabangIni?.nama ?? "",
        // Open Bill belum bernomor — mejanya yang jadi identitas antar.
        nomor: null,
        waktu: waktuKertasWIB(new Date()),
        isDineIn: dineIn,
        mejaLabel: labelMejaPesanan(mejaTerpilih?.nama ?? null, billDibuka?.nomor_antrean),
        customerNama: konsumenNama.trim() || null,
        items: cartTagih.map((l) => ({
          nama: l.menu.nama,
          qty: l.qty,
          // Penanda hanya saat sajian baris BEDA dari transaksinya — itu yang
          // mengubah cara menyajikan, dan cuma itu yang perlu dibaca dapur.
          tag:
            l.dineInOverride !== null && l.dineInOverride !== dineIn
              ? l.dineInOverride
                ? "DI"
                : "TA"
              : null,
          catatan: l.catatan.trim() || null,
          addons: l.addons.map((a) => ({ nama: a.nama, jumlah: a.jumlah })),
        })),
        kasir: auth?.user.nama ?? null,
      });
    } catch (e) {
      setSlipError(e instanceof Error ? e.message : String(e));
    } finally {
      setSlipPending(false);
    }
  }

  /**
   * BON TAGIHAN dari isi KERANJANG — berharga, tapi BUKAN bukti pembayaran.
   *
   * Kertas yang diminta tamu saat selesai makan: ia memeriksa pesanannya dan
   * tahu berapa yang harus disiapkan, lalu membayar. Yang diterimanya sesudah
   * membayar adalah STRUK.
   *
   * Angkanya diambil dari NILAI YANG SAMA dengan yang tampil di layar kasir —
   * `subtotal`, `diskon`, `pb1`, `total` — bukan dihitung ulang di sini. Kalau
   * dihitung ulang, kertas di tangan tamu dan angka di layar kasir bisa
   * berselisih beberapa rupiah karena pembulatan, dan yang menemukannya adalah
   * tamu yang sedang memegang uangnya.
   *
   * `cartTagih`, bukan `cart`: sajian yang dibatalkan dapur tak boleh ditagih.
   */
  const [bonError, setBonError] = useState<string | null>(null);
  const [bonPending, setBonPending] = useState(false);
  async function cetakBonTagihan() {
    setBonError(null);
    setBonPending(true);
    try {
      await printBon({
        negara: negaraPerusahaan().negara,
        companyNama: company?.nama ?? "",
        branchNama: cabangIni?.nama ?? "",
        waktu: waktuKertasWIB(new Date()),
        isDineIn: dineIn,
        mejaLabel: labelMejaPesanan(mejaTerpilih?.nama ?? null, billDibuka?.nomor_antrean),
        customerNama: konsumenNama.trim() || null,
        items: cartTagih.map((l) => ({
          nama: l.menu.nama,
          qty: l.qty,
          hargaSatuan: hargaBaris(l),
          lineTotal: hargaBaris(l) * l.qty,
          tag:
            l.dineInOverride !== null && l.dineInOverride !== dineIn
              ? l.dineInOverride
                ? "DI"
                : "TA"
              : null,
          catatan: l.catatan.trim() || null,
          addons: l.addons.map((a) => ({ nama: a.nama, jumlah: a.jumlah, harga: a.harga })),
        })),
        subtotal,
        diskon: hitung.diskon, service:hitung.service,
        diskonKeterangan: keteranganDiskonBon(hitung),
        diskonPersen: !hitung.promo && !hitung.tebus && diskonTipe === "persen" && diskon > 0 ? diskonNilaiNum : null,
        pb1Amount: pb1,
        pb1Rate: pb1Conf?.pb1_enabled ? pb1Conf.pb1_rate : null,
        total,
        // Layar kasir tak mengelola catatan bill (lihat `simpanBill`), jadi
        // tak ada yang bisa dikirim dari sini. `GET /open-bill/:id/bon` di
        // server memang membawanya — itu jalur mobile.
        kasir: auth?.user.nama ?? null,
      });
    } catch (e) {
      setBonError(e instanceof Error ? e.message : String(e));
    } finally {
      setBonPending(false);
    }
  }

  const isiBill = (layar: LayarBill<CartLine>) => ({
    ...(versi && {kanal}),
    ...(!isKasir && branchId ? { branch_id: branchId } : {}),
    meja_id: layar.mejaId ?? undefined,
    // Dikirim SELALU, termasuk saat kosong — sebagai `null`, bukan
    // dihilangkan. `PUT /open-bill/:id` kini memperlakukan kunci yang tak
    // dikirim sebagai "jangan sentuh", jadi menghilangkannya saat kasir
    // MENGHAPUS nama tamu justru membuat nama lama bertahan. Yang tidak
    // dikirim di sini hanya `catatan` bill — layar ini memang tak
    // mengelolanya, dan diamnya kini berarti membiarkannya utuh.
    customer_nama: layar.nama.trim() || null,
    customer_wa: layar.wa.trim() || null,
    items: layar.cart.map((l) => ({
      // baris lama dikirim ber-id agar harga terkuncinya dipertahankan;
      // baris tanpa id = tambahan baru → memakai harga hari ini
      ...(l.billItemId ? { id: l.billItemId } : {}),
      menu_id: l.menu.id,
      qty: l.qty,
      ...(l.dineInOverride !== null ? { dine_in_override: l.dineInOverride } : {}),
      ...(l.catatan.trim() ? { catatan: l.catatan.trim() } : {}),
      // Add-on baris tersimpan terkunci di server — hanya baris baru yang
      // membawa pilihannya.
      ...(!l.billItemId && l.addons.length > 0 ? { addons: pilihanAddon(l) } : {}),
    })),
  });
  const billMenggantung = belumPasti === "bill" && masihPesanan(refBill.current, tandaPesanan);
  /**
   * Selama itu pesanannya mungkin sudah tercatat dan bahannya sudah dipotong.
   * Peringatan stok keranjang menghitungnya sekali lagi, jadi ia diam dulu.
   */
  const menggantung = bayarMenggantung || billMenggantung;

  const layarIni = { billId: editingBillId, mejaId, nama: konsumenNama, wa: konsumenWa, cart };
  /** Isi layar yang TERAKHIR, untuk dibaca sesudah menunggu jawaban server. */
  const refLayar = useRef(layarIni);
  useLayoutEffect(() => {
    refLayar.current = layarIni;
  });
  const alatBill = { dariBill: barisDariBill, kunciBaru: uuidV4 };

  /**
   * Satu percobaan menyimpan [layar] ke bill [id], atau ke bill baru.
   *
   * `sidik` milik [dasar], bill-nya seperti saat dimuat ke layar ini: kalau
   * kasir lain sudah mengubahnya, server menahan kiriman ini (409
   * `bill_berubah`) alih-alih membiarkannya menulis ulang perubahan itu dengan
   * isi lama. `kiriman` nomor percobaannya: bila jawabannya hilang, tekanan
   * berikutnya diberi tahu percobaan mana yang tersimpan.
   */
  function kirimBill(
    id: string | null,
    layar: LayarBill<CartLine>,
    dasar: OpenBillDetail | null,
    izinKurang?: IzinBatalIsian,
  ) {
    const kunci = catatPercobaan(refBill.current, layar);
    refBill.current = kunci;
    const sidik = dasar?.id === id ? dasar?.sidik : undefined;
    return api<OpenBillDetail>(id ? `/open-bill/${id}` : "/open-bill", {
      method: id ? "PUT" : "POST",
      body: {
        ...(id && izinKurang ? { izin_batal: izinKurang } : {}),
        ...isiBill(layar),
        ...(sidik ? { sidik } : {}),
        client_ref: kunci.ref,
        kiriman: String(kunci.percobaan.length),
      },
    });
  }

  /** Jawaban yang memuat bill [bill] dibandingkan dengan layar sekarang. */
  const terimaBill = (bill: OpenBillDetail) =>
    terimaTersimpan(refLayar.current, percobaanTersimpan(refBill.current, bill), bill, alatBill);

  /**
   * Layar ini memegang bill [bill] dengan isi [layar]. Percobaan yang tadi
   * selesai urusannya, jadi simpanan berikutnya perintah baru; yang gagal
   * sesudah ini tetap menuju bill itu, juga kalau yang ditekan Bayar.
   */
  function pasangBill({ cart, mejaId, nama, wa }: LayarBill<CartLine>, bill: OpenBillDetail) {
    refBill.current = null;
    refLayar.current = { billId: bill.id, cart, mejaId, nama, wa };
    setBelumPasti((b) => (b === "bill" ? null : b));
    setEditingBillId(bill.id);
    setBillDimuat(bill);
    refSorot.current = "daftar";
    setCart(cart);
    setMejaId(mejaId);
    setKonsumenNama(nama);
    setKonsumenWa(wa);
  }

  const simpanBill = useMutation({
    mutationFn: (izinKurang?: IzinBatalIsian) => {
      const lalu = "tekan Perbarui Bill";
      const kirim = async (
        id: string | null,
        layar: LayarBill<CartLine>,
        dasar: OpenBillDetail | null,
      ): Promise<OpenBillDetail> => {
        const ulangan = masihPesanan(refBill.current, layar.cart.map((l) => l.key));
        const bill = await kirimBill(id, layar, dasar, izinKurang).catch(async (e: unknown) => {
          throw (await muatBillBerubah(e, id, dasar, lalu)) ?? e;
        });
        // Bill lain sudah dibuka selagi menunggu: tak ada lagi yang dibandingkan.
        if (!ulangan || refLayar.current.billId !== id) return bill;
        // Bisa jadi yang tersimpan percobaan yang TADI, dan sejak itu layarnya
        // atau bill-nya berubah lagi.
        const kini = terimaBill(bill);
        const beda = cocokkanBill(kini, bill);
        if (beda.sama && !kini.diubahDiSana && !kini.takDiLayar) return bill;
        pasangBill(kini, bill);
        queryClient.invalidateQueries({ queryKey: ["open-bill"] });
        const sebutan = [labelMejaPesanan(bill.meja_label, bill.nomor_antrean), bill.customer_nama]
          .filter(Boolean)
          .join(" · ");
        if (!id && (kini.takDiLayar || beda.perluDilihat)) {
          throw new PeriksaDulu(
            `Pesanan tadi ternyata sudah tersimpan (${sebutan}) dan sekarang ` +
              "terbuka di sini. Periksa isi dan nama tamunya, lalu tekan Perbarui Bill. " +
              "Kalau ini tamu lain, tekan Meja lalu Tinggalkan perubahan.",
          );
        }
        if (kini.takDiLayar) {
          throw new PeriksaDulu(
            pesanBillBerubah(
              kini.tertimpa,
              lalu,
              `Perubahan bill ini (${sebutan}) tadi ternyata sudah tersimpan, dan di sana ada pesanan yang ` +
                "tidak ada di layar. Semuanya sekarang terbuka di sini.",
            ),
          );
        }
        if (kini.diubahDiSana) throw new PeriksaDulu(pesanBillBerubah(kini.tertimpa, lalu));
        return kirim(bill.id, kini, bill);
      };
      return kirim(editingBillId, layarIni, billDimuat);
    },
    onError: (e) => {
      catatGagal("bill", e);
      // Yang perlu diperiksa ada di keranjang, di belakang kedua jendela ini.
      if (e instanceof PeriksaDulu) {
        setMintaIzinKurang(false);
        setGantiMejaOpen(false);
      }
      if (!(e instanceof ApiError)) return;
      if (e.data?.sebab === "alasan_batal_wajib") setMintaIzinKurang(true);
      // Yang tadi ternyata tersimpan, lalu ditutup orang lain. Kalau DIBATALKAN,
      // tekanan berikutnya memang bill baru. Kalau DIBAYAR, kuncinya tetap:
      // pesanan yang sama tak boleh ditagih dua kali.
      if (e.data?.kode === "bill_sudah_ditutup") {
        if (!e.data.sudah_dibayar) refBill.current = null;
        queryClient.invalidateQueries({ queryKey: ["open-bill"] });
      }
    },
    onSuccess: (bill) => {
      setMintaIzinKurang(false);
      resetTransaksi();
      const ta = labelAntrean(bill?.nomor_antrean);
      if (ta) setAntreanBaru(`${ta}${bill.customer_nama ? ` · ${bill.customer_nama}` : ""}`);
      queryClient.invalidateQueries({ queryKey: ["open-bill"] });
      // open bill = pesanan yang belum dibayar → langsung tampil di papan dapur
      queryClient.invalidateQueries({ queryKey: ["pesanan"] });
      queryClient.invalidateQueries({ queryKey: ["meja-status"] });
      // Bill memesan bahannya saat disimpan → sisa porsi menu ikut turun.
      queryClient.invalidateQueries({ queryKey: ["menu-ketersediaan"] });
    },
  });

  /**
   * Kasir sedang diminta memeriksa isi bill-nya. Peringatan stok di atas pesan
   * itu mendorong daftar pesanannya keluar layar, jadi ia diam dulu.
   */
  const stokDiam = menggantung || simpanBill.error instanceof PeriksaDulu;

  /** `kode` dari `PUT /open-bill/:id`, `sebab` dari `POST /penjualan`. */
  const billBerubah = (e: unknown) =>
    e instanceof ApiError && [e.data?.kode, e.data?.sebab].includes("bill_berubah");

  /**
   * BILL-NYA BERUBAH DI PERANGKAT LAIN (409 `bill_berubah`): belum ada yang
   * ditulis. Isi segarnya dimuat, pesanan baru kasir ini dipasang di atasnya
   * (`susunUlangBill`), dan pegangannya pindah ke isi segar itu, jadi tekanan
   * berikutnya membawa sidik yang baru.
   *
   * [membayar]: penyebabnya bisa layar ini sendiri, yaitu Perbarui Bill yang
   * jawabannya hilang lalu langsung Bayar. Nasibnya ditanyakan dulu dengan
   * mengulang simpanan itu. Sidiknya sudah pasti basi, jadi yang belum
   * tersimpan ditolak, bukan ditulis sekarang.
   *
   * Memulangkan galat untuk dilempar, dengan kalimat yang menyuruh kasirnya
   * memeriksa dulu. `null` bila [e] bukan penolakan itu, isi segarnya gagal
   * dimuat, atau bill lain sudah dibuka selagi menunggu: galat aslinya yang
   * terlihat, dan tekanan berikutnya mencoba lagi dari awal.
   */
  async function muatBillBerubah(
    e: unknown,
    id: string | null,
    dasar: OpenBillDetail | null,
    lalu: string,
    membayar = false,
  ) {
    if (!id || !billBerubah(e)) return null;
    queryClient.invalidateQueries({ queryKey: ["open-bill"] });
    try {
      const layar = refLayar.current;
      const tadi = membayar && masihPesanan(refBill.current, layar.cart.map((l) => l.key))
        ? await kirimBill(id, layar, dasar).catch((x: unknown) => {
            if (billBerubah(x)) return null;
            throw x;
          })
        : null;
      const segar = tadi ?? (await api<OpenBillDetail>(`/open-bill/${id}`));
      if (refLayar.current.billId !== id) return null;
      const kini = tadi
        ? terimaBill(tadi)
        : susunUlangBill(refLayar.current, dasar?.id === id ? dasar : null, segar, alatBill);
      pasangBill(kini, segar);
      const milikSendiri = "diubahDiSana" in kini && !kini.diubahDiSana;
      return new PeriksaDulu(
        pesanBillBerubah(
          kini.tertimpa,
          lalu,
          milikSendiri
            ? "Perubahan bill ini tadi ternyata sudah tersimpan, dan isinya sudah dimuat ulang."
            : undefined,
        ),
      );
    } catch {
      return null;
    }
  }

  const batalBill = useMutation({
    mutationFn: ({ id, izin }: { id: string; izin: IzinBatalIsian }) =>
      api(`/open-bill/${id}`, { method: "DELETE", body: izin }),
    onSuccess: (_, { id }) => {
      setBillUntukBatal(null);
      if (editingBillId === id) resetTransaksi();
      for (const key of ["open-bill", "pesanan", "meja-status", "menu-ketersediaan", "laporan-void-refund"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });

  // Buka kasir dari gerbang (butuh sudah absen masuk — divalidasi juga di
  // server). Sukses → shift-aktif ter-invalidate → gerbang tertutup.
  const bukaKasir = useMutation({
    mutationFn: () =>
      api<Shift>(`/shift/buka${branchQuery}`, {
        method: "POST",
        body: { modal_awal: Number(modalAwalGate) || 0 },
      }),
    onSuccess: () => {
      setModalAwalGate("");
      queryClient.invalidateQueries({ queryKey: ["shift-aktif"] });
      queryClient.invalidateQueries({ queryKey: ["shift-riwayat"] });
    },
  });

  /**
   * TIDAK BOLEH ada baris bill yang hilang di sini.
   *
   * `GET /menu` menyaring menu nonaktif (dan menu yang dibatasi ke cabang
   * lain), jadi baris bill yang menunya baru diarsipkan — "bakso habis" —
   * tak punya pasangan di katalog. Dulu baris itu dilewati: ia lenyap dari
   * keranjang tanpa ada yang menekan apa pun, lalu `PUT` menghapusnya dari
   * bill. Tamu sudah memakannya, tak ada galat, tak ada jejak.
   *
   * Jadi kalau katalog tak punya menunya, barisnya disusun dari SNAPSHOT
   * bill sendiri (`menu_nama` + `harga_satuan`) — cukup untuk ditampilkan,
   * ditagih, dan dikirim balik utuh.
   */
  function barisDariBill(it: OpenBillDetail["items"][number]): CartLine {
    return {
      key: it.id,
      menu: menus?.find((m) => m.id === it.menu_id) ?? menuDariBarisBill(it),
      qty: it.qty,
      addons: it.addons ?? [],
      dineInOverride: it.dine_in_override,
      catatan: it.catatan ?? "",
      // harga & id baris ikut dibawa: yang ditagih adalah harga saat dipesan,
      // dan id-nya dipakai agar PUT/bayar tidak kehilangan kunci harga itu
      billItemId: it.id,
      hargaKunci: it.harga_satuan,
      pesananStatus: it.pesanan_status,
    };
  }

  // Buka open bill → muat kembali item & data ke keranjang untuk dilanjut/bayar.
  async function bukaBill(id: string) {
    const bill = await api<OpenBillDetail>(`/open-bill/${id}`);
    if (editingBillId !== id) resetTransaksi();
    simpanBill.reset(); // galatnya milik isi layar yang tadi
    setKanal(bill.kanal ?? "toko");
    pasangBill(
      {
        mejaId: bill.meja_id, nama: bill.customer_nama ?? "", wa: bill.customer_wa ?? "",
        cart: bill.items.map(barisDariBill),
      },
      bill,
    );
    setMejaModalOpen(false);
    setKeranjangBuka(true); // bill dimuat → di HP langsung tampilkan isinya
  }

  if (isLoading) return <Spinner />;

  return (
    // `pb-24` di HP: ruang untuk bilah keranjang yang menempel di bawah layar.
    <div className="sentuh-hp flex flex-col gap-4 pb-24 setinggi-layar md:pb-0">
      <CabangDataBar />
      <AntreanQrKasir companyNama={company?.nama ?? ""} branchNama={cabangIni?.nama ?? ""} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 md:flex-row">
      {/* Katalog — layar utama pada mobile, kiri pada desktop */}
      <div className="flex min-w-0 flex-col md:flex-1">
        {/* Pencarian menu + pilihan tampilan, satu baris — di atas kategori */}
        <div className="mb-3 flex items-center gap-2">
        <input
          value={cariMenu}
          onChange={(e) => {
            setCariMenu(e.target.value);
            if (e.target.value) setAktifKategori(null);
          }}
          disabled={perluPilihMeja}
          placeholder={perluPilihMeja ? "Pilih meja dulu…" : "Cari menu / kode…"}
          className="min-w-0 flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-stone-400"
        />
        {/* Toggle tampilan: foto (thumbnail) / kode (ringkas per kategori) */}
        <div className={`flex shrink-0 items-center gap-2 ${perluPilihMeja ? "hidden" : ""}`}>
          <div className="flex overflow-hidden rounded-lg border border-stone-300 text-sm">
            <button
              type="button"
              onClick={() => setTampilan("foto")}
              className={`px-3 py-1.5 font-medium ${
                tampilan === "foto"
                  ? "bg-orange-600 text-white"
                  : "bg-white text-stone-600 hover:bg-stone-50"
              }`}
            >
              <Ikon i={ImageIcon} /> Foto
            </button>
            <button
              type="button"
              onClick={() => setTampilan("kode")}
              className={`px-3 py-1.5 font-medium ${
                tampilan === "kode"
                  ? "bg-orange-600 text-white"
                  : "bg-white text-stone-600 hover:bg-stone-50"
              }`}
            >
              <Ikon i={TypeIcon} /> Kode
            </button>
          </div>
        </div>
        </div>

        {/* Kategori — hanya pada tampilan foto; tampilan kode menampilkan semua kategori sekaligus */}
        {!perluPilihMeja && tampilan === "foto" && (
          <BarisKategori kunciAktif={cariMenu ? "" : (aktifKategori ?? "semua")}>
            <button
              data-aktif={aktifKategori === null && !cariMenu}
              onClick={() => {
                setAktifKategori(null);
                setCariMenu("");
              }}
              className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium ${
                aktifKategori === null && !cariMenu
                  ? "bg-orange-600 text-white"
                  : "bg-white text-stone-600 hover:bg-stone-50"
              }`}
            >
              Semua
            </button>
            {kategoriTampil.map((k) => (
              <button
                key={k.id}
                data-aktif={aktifKategori === k.id && !cariMenu}
                onClick={() => {
                  setAktifKategori(k.id);
                  setCariMenu("");
                }}
                className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium ${
                  aktifKategori === k.id && !cariMenu
                    ? "bg-orange-600 text-white"
                    : "bg-white text-stone-600 hover:bg-stone-50"
                }`}
              >
                {k.nama}
              </button>
            ))}
          </BarisKategori>
        )}

        {/* Tanpa ini, hilangnya badge Habis/Sisa terbaca sebagai "semua aman". */}
        {!perluPilihMeja && gagalSisa && (
          <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <Ikon i={TriangleAlertIcon} /> Sisa porsi tidak terbaca — badge <b>Habis</b> dan <b>Sisa N</b> tidak muncul di
            menu mana pun, dan peringatan pesanan melebihi stok tidak akan tampil. Menu yang
            bahannya sudah habis tetap terlihat normal; tanyakan dapur sebelum menerima pesanan.
          </div>
        )}

        {perluPilihMeja ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-stone-300 bg-stone-50 px-6 py-12 text-center md:flex-1">
            <div className="text-4xl"><Ikon i={UtensilsIcon} /></div>
            <div className="text-base font-bold text-stone-700">Pilih meja dulu</div>
            <p className="max-w-xs text-sm text-stone-500">
              Menu terbuka setelah mejanya dipilih. Untuk pesanan bawa pulang, pilih{" "}
              <b>Kasir &amp; Take Away</b>.
            </p>
            <button onClick={() => setMejaModalOpen(true)} className={`${btnPrimary} mt-1`}>
              <Ikon i={UtensilsIcon} /> Pilih meja
            </button>
          </div>
        ) : tampilan === "foto" ? (
          <div className="grid auto-rows-min grid-cols-2 gap-3 pb-4 md:flex-1 md:grid-cols-3 md:overflow-y-auto xl:grid-cols-4">
            {menuTampil.map((m) => (
              <KartuMenuKasir
                key={m.id}
                menu={m}
                stok={sisaByMenu.get(m.id)}
                onKlik={() => ketukMenu(m)}
              />
            ))}
            {menuTampil.length === 0 && (
              <div className="col-span-full py-10 text-center text-stone-400">
                {cariMenu ? `Menu "${cariMenu}" tidak ditemukan.` : "Tidak ada menu di kategori ini."}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4 pb-4 md:flex-1 md:overflow-y-auto">
            {menuKodeGroups.map((g) => (
              <div key={g.kategori.id}>
                <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-stone-400">
                  {g.kategori.nama}
                </div>
                <div className="grid grid-cols-4 gap-1 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8">
                  {g.items.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => ketukMenu(m)}
                      title={m.deskripsi ? `${m.nama} — ${m.deskripsi}` : m.nama}
                      className="flex flex-col items-center justify-center rounded-md border border-stone-200 bg-white px-1 py-1.5 text-center transition hover:border-orange-400 hover:shadow-sm"
                    >
                      <span className="max-w-full truncate font-mono text-xs font-bold leading-none text-stone-800">
                        {m.kode ?? "—"}
                      </span>
                      <span className="mt-0.5 text-[10px] font-medium text-orange-600">
                        {formatAngka(m.harga_jual, 0)}
                      </span>
                      {/* Sisa porsi di bawah kode + harga */}
                      <StokBadge stok={sisaByMenu.get(m.id)} size="sm" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {menuKodeGroups.length === 0 && (
              <div className="py-10 text-center text-stone-400">
                {cariMenu ? `Menu "${cariMenu}" tidak ditemukan.` : "Belum ada menu."}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Keranjang — kanan pada desktop; pada mobile lembar penuh yang dibuka
          dari bilah bawah (lihat `keranjangBuka`).

          SATU GULUNGAN, dan kaki yang tak ikut tergulung. Sampai 2026-12-25
          hanya daftar pesanannya yang boleh menyusut, jadi kotak lain yang
          bertambah tinggi menekannya sampai 0 px lalu mendorong tombol bayar
          keluar layar: di laptop 768 px cukup satu bill dan printer thermal,
          dengan delapan bill bawa pulang bahkan di 1440×900. Kotak baru
          tempatnya di dalam gulungan; di kaki hanya yang wajib selalu terlihat.
          (UAT 2026-12-24, temuan 6) */}
      <Card
        className={`flex w-full shrink-0 flex-col md:w-96 md:pt-3 ${
          keranjangBuka
            ? "max-md:fixed max-md:inset-0 max-md:z-40 max-md:rounded-none max-md:border-0"
            : "max-md:hidden"
        }`}
      >
        {/* Kembali ke katalog — hanya mobile, selalu terjangkau di atas lembar */}
        <div className="border-b border-stone-200 px-4 py-3 md:hidden">
          <button
            type="button"
            data-testid="keranjang-kembali"
            onClick={() => setKeranjangBuka(false)}
            className={`${btnSecondary} w-full py-2.5`}
          >
            ← Kembali ke menu
          </button>
        </div>
        <div
          ref={refIsiKeranjang}
          onPointerDown={lepasSorot}
          onWheel={lepasSorot}
          onKeyDown={lepasSorot}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 md:pt-1"
        >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-baseline gap-2 max-md:items-center">
            <h2 className="text-lg font-bold text-stone-800">Keranjang</h2>
            <Link
              to="/kasir/riwayat"
              className="text-xs font-medium text-orange-600 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center max-md:gap-1"
            >
              <Ikon i={ClockIcon} /> Riwayat
            </Link>
          </div>
          <Link
            to="/pengaturan/meja"
            className="text-xs font-medium text-stone-400 hover:text-orange-600 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center max-md:gap-1"
          >
            <Ikon i={SettingsIcon} /> Atur meja
          </Link>
        </div>

        {antreanBaru && (
          <div
            data-testid="antrean-tersimpan"
            className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800"
          >
            <span>
              <Ikon i={ShoppingBagIcon} /> Take away <b>{antreanBaru}</b> tersimpan — sebutkan nomor ini ke pembeli.
            </span>
            <button type="button" onClick={() => setAntreanBaru(null)} className="text-green-700" aria-label="Tutup">
              ✕
            </button>
          </div>
        )}
        {/* Pemilih Open Bill (di atas) — pesanan tersimpan yang belum dibayar */}
        {openBills.length > 0 && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-2">
            <div className="mb-1 px-1 text-xs font-semibold text-amber-800">
              <Ikon i={ClipboardListIcon} /> Open Bill ({openBills.length}) — ketuk untuk buka
            </div>
            {/* Bill bawa pulang tak dibatasi jumlahnya; isian pesanan di
                bawahnya harus tetap terjangkau. */}
            <div className="flex max-h-[30vh] flex-wrap gap-1.5 overflow-y-auto">
              {openBills.map((b) => (
                <button
                  key={b.id}
                  onClick={() => void bukaBill(b.id)}
                  className={`rounded-lg border px-2 py-1 text-left text-xs ${
                    editingBillId === b.id
                      ? "border-amber-500 bg-amber-500 text-white"
                      : "border-amber-300 bg-white text-amber-800 hover:bg-amber-100"
                  }`}
                >
                  <span className="font-semibold">
                    {b.nomor_antrean != null
                      ? <><Ikon i={ShoppingBagIcon} /> {labelAntrean(b.nomor_antrean)}{b.customer_nama ? ` · ${b.customer_nama}` : ""}</>
                      : b.meja_label || b.customer_nama || "Bill"}
                  </span>
                  <span className="ml-1 opacity-80">· {b.jumlah_item} item</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {isKasir && billDibuka && (
          <button type="button" className="mb-3 self-start text-sm font-medium text-red-700 underline"
            onClick={() => { batalBill.reset(); setBillUntukBatal(billDibuka); }}>
            Batalkan seluruh bill
          </button>
        )}
        {billUntukBatal && (
          <BatalSajianModal
            judul={`Batalkan seluruh bill ${labelMejaPesanan(billUntukBatal.meja_label, billUntukBatal.nomor_antrean) ?? billUntukBatal.customer_nama ?? ""}?`}
            keterangan={`Semua sajian tersimpan pada bill ini (${billUntukBatal.jumlah_item} item) akan dibatalkan. Alasan dan pemberi izin akan tercatat di Laporan Void & Refund.`}
            labelPin="PIN owner/admin batal bill"
            sibuk={batalBill.isPending}
            galat={batalBill.error}
            onTutup={() => { if (!batalBill.isPending) setBillUntukBatal(null); }}
            onKirim={(izin) => batalBill.mutate({ id: billUntukBatal.id, izin })}
          />
        )}

        {mintaIzinKurang && editingBillId && (
          <BatalSajianModal
            judul="Kurangi porsi yang sudah masuk dapur?"
            keterangan="Porsi yang dikurangi tercatat sebagai pembatalan — alasan dan pemberi izin masuk Laporan Void & Refund."
            labelPin="PIN owner/admin kurangi porsi"
            sibuk={simpanBill.isPending}
            galat={
              simpanBill.error instanceof ApiError && simpanBill.error.data?.sebab === "alasan_batal_wajib"
                ? null
                : simpanBill.error
            }
            onTutup={() => { if (!simpanBill.isPending) setMintaIzinKurang(false); }}
            onKirim={(izin) => simpanBill.mutate(izin)}
          />
        )}

        {/* Meja terpilih (dipilih lewat modal di awal transaksi) + tombol ganti */}
        <button
          onClick={() => {
            // Keranjang kosong = tak ada yang bisa hilang → langsung ke pemilih.
            if (cart.length > 0 && mejaId) setGantiMejaOpen(true);
            else setMejaModalOpen(true);
          }}
          className={`mb-3 flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left ${
            mejaTerpilih
              ? dineIn
                ? "border-blue-200 bg-blue-50"
                : "border-amber-200 bg-amber-50"
              : "border-dashed border-stone-300 bg-stone-50"
          }`}
        >
          <span className="min-w-0">
            <span className="block text-xs text-stone-500">Meja</span>
            {mejaTerpilih ? (
              <span className="font-semibold text-stone-800">
                {mejaTerpilih.tipe === "takeaway" ? <><Ikon i={ShoppingBagIcon} /> {mejaTerpilih.nama}</> : mejaTerpilih.nama}
                <span
                  className={`ml-2 text-xs font-medium ${dineIn ? "text-blue-600" : "text-amber-600"}`}
                >
                  {dineIn ? "Dine-in" : "Bawa pulang"}
                </span>
              </span>
            ) : (
              <span className="font-semibold text-stone-400">Belum dipilih</span>
            )}
          </span>
          <span className="shrink-0 text-sm font-medium text-orange-600">
            {mejaTerpilih ? "Ganti" : "Pilih"}
          </span>
        </button>

        {/* Kanal penjualan — bagian dari transaksinya (menentukan harga), jadi
            tempatnya di kotak keranjang, bukan satu baris penuh di atas
            katalog. Terkunci begitu keranjang berisi: harga barisnya sudah
            dihitung dengan kanal itu. */}
        {versi && (
          <label className="mb-3 flex items-center justify-between gap-3 text-sm text-stone-600">
            <span className="shrink-0">Kanal penjualan</span>
            <select
              className={`${inputClass} max-w-[11rem] py-1.5`}
              value={kanal}
              disabled={cart.length > 0 || !!editingBillId}
              title={cart.length > 0 || editingBillId ? "Kosongkan keranjang untuk mengganti kanal" : undefined}
              onChange={(e) => setKanal(e.target.value as KanalJual)}
            >
              {KANAL_JUAL.map((k) => (
                <option key={k} value={k}>
                  {LABEL_KANAL[k]}
                </option>
              ))}
            </select>
          </label>
        )}

        {/* Perpindahan meja belum tersimpan — katakan apa adanya, termasuk meja
            asalnya, supaya kasir tahu perubahannya tercatat dan tahu cara
            membatalkannya (pilih kembali meja asal). */}
        {pindahMeja && (
          <div className="-mt-1 mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-800">
            Bill ini masih tercatat di <b>{pindahMeja.meja_label ?? "tanpa meja"}</b>. Menekan{" "}
            <b>Perbarui Bill</b> akan <b>memindahkannya</b> ke{" "}
            <b>{mejaTerpilih?.nama ?? "meja ini"}</b>. Batal? Pilih kembali{" "}
            {pindahMeja.meja_label ?? "meja asalnya"}.
          </div>
        )}

        {/* Konsumen/member (opsional) — di bawah meja; ketik nama ATAU WA →
            dropdown member muncul, pilih untuk isi keduanya sekaligus. */}
        <div ref={refKonsumen} className="relative mb-3 scroll-mt-6">
          <div className="grid grid-cols-2 gap-2">
            <input
              value={konsumenNama}
              onChange={(e) => {
                setKonsumenNama(e.target.value);
                setCariMember(e.target.value);
                setMemberOpen(true);
              }}
              onFocus={() => {
                setCariMember(konsumenNama);
                setMemberOpen(true);
              }}
              onBlur={() => setTimeout(() => setMemberOpen(false), 150)}
              placeholder="Nama konsumen"
              autoComplete="off"
              className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
            />
            <input
              value={konsumenWa}
              onChange={(e) => {
                setMemberPoin(null); setPoin("");
                setKonsumenWa(e.target.value);
                setCariMember(e.target.value);
                setMemberOpen(true);
              }}
              onFocus={() => {
                setCariMember(konsumenWa);
                setMemberOpen(true);
              }}
              onBlur={() => setTimeout(() => setMemberOpen(false), 150)}
              inputMode="tel"
              placeholder="No. WhatsApp"
              autoComplete="off"
              className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
            />
          </div>
          {/* Dikatakan SAMBIL mengetik, bukan seminggu kemudian saat tamunya
              dicari di Member dan tak ada. `role=status`: dibacakan pelan oleh
              pembaca layar tanpa merebut fokus dari medan yang sedang diisi. */}
          {petunjukKonsumen && (
            <p role="status" className="mt-1 text-[11px] leading-snug text-amber-700">
              {petunjukKonsumen}
            </p>
          )}
          {memberOpen && memberSaran.length > 0 && (
            <ul
              ref={perlihatkan}
              className="absolute z-30 mt-1 max-h-[min(14rem,25vh)] w-full scroll-my-2 overflow-y-auto rounded-lg border border-stone-200 bg-white py-1 shadow-lg"
            >
              {memberSaran.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    // mouseDown mendahului blur → cegah dropdown tertutup sebelum klik
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pilihMember(m)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-orange-50"
                  >
                    <span className="truncate font-medium text-stone-800">{m.nama}</span>
                    <span className="shrink-0 font-mono text-xs text-stone-500">{m.wa}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Keterangan warna, sekali di atas daftar — menjawab "kenapa baris ini
            tak bisa dihapus" tanpa menempelkan peringatan di setiap baris. */}
        {editingBillId && cart.some((l) => l.billItemId) && (
          <div className="mb-2 rounded-lg border border-stone-200 bg-stone-50 px-2 py-1.5 text-[11px] leading-snug text-stone-600">
            <b className="text-emerald-800">✓ Sudah masuk pesanan</b> = sudah tayang di papan
            dapur, jadi tak bisa dihapus dari sini — batalkan lewat <b>Papan Pesanan</b> (<Ikon i={BanIcon} />{" "}
            Batalkan, dengan alasan &amp; PIN owner/admin) supaya ada jejaknya. <b className="text-orange-800">Baru</b> = tambahan yang belum
            disimpan.
            {cart.some(selesaiDimasak) && (
              <>
                {" "}
                <b className="text-emerald-800">✓ Siap disajikan</b> = sudah selesai dimasak; tombol + di sana
                membuat pesanan baru untuk dapur.
              </>
            )}
          </div>
        )}
        <div ref={refDaftarPesanan} className="scroll-my-2 space-y-2">
          {cart.length === 0 && (
            <div className="py-10 text-center text-sm text-stone-400">
              {/* Jangan menyuruh "ketuk menu" saat katalognya memang masih
                  tertutup — dua petunjuk yang bertabrakan justru bikin kasir
                  mencari-cari menu yang tak ada. */}
              {perluPilihMeja ? "Pilih meja dulu, menunya menyusul." : "Ketuk menu untuk menambahkan."}
            </div>
          )}
          {cart.map((l) => {
            const efektifDineIn = l.dineInOverride ?? dineIn;
            // Saat MEMPERBARUI bill: bedakan baris yang sudah tayang di papan
            // dapur dari baris yang baru diketik. Tanpa itu kasir tak tahu mana
            // yang sudah diproses, dan tak tahu kenapa satu baris tak bisa
            // dihapus sementara yang lain bisa. Pada transaksi baru semua baris
            // memang baru, jadi penandanya tak perlu muncul.
            const sudahKeDapur = editingBillId != null && l.billItemId != null;
            const barisBaru = editingBillId != null && l.billItemId == null;
            const batal = dibatalkan(l);
            const selesai = selesaiDimasak(l);
            return (
              <div
                key={l.key}
                className={`scroll-my-2 rounded-lg border p-2 ${
                  batal
                    ? "border-stone-200 bg-stone-100 opacity-70"
                    : sudahKeDapur
                      ? "border-emerald-200 bg-emerald-50/40"
                      : barisBaru
                        ? "border-orange-300 bg-orange-50/40"
                        : "border-stone-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-stone-800">
                      {l.menu.nama}
                    </div>
                    {l.addons.length > 0 && (
                      <div className="text-xs font-medium text-orange-700">+ {ringkasAddon(l.addons)}</div>
                    )}
                    <div className="text-xs text-stone-500">
                      {formatRupiah(hargaBaris(l))} ×{" "}
                      <span className="font-semibold">{l.qty}</span>
                    </div>
                    {/* Menu sudah diarsipkan setelah bill dibuat: barisnya tetap
                        ditagih di harga saat dipesan, tapi katakan apa adanya
                        supaya kasir tak mencarinya di katalog. */}
                    {l.billItemId && !l.menu.is_active && (
                      <div className="mt-0.5 inline-flex items-center rounded-full bg-stone-200 px-1.5 py-0.5 text-[11px] font-semibold text-stone-700">
                        menu sudah tak aktif — tetap ditagih
                      </div>
                    )}
                    {/* Dibatalkan dapur = tak jadi dibuat (bahan habis). Harus
                        terbaca jelas: kasir sedang menghadapi pembeli yang
                        menunggu penjelasan kenapa satu item tak ada di total. */}
                    {batal ? (
                      <div className="mt-0.5 inline-flex items-center rounded-full bg-stone-300 px-1.5 py-0.5 text-[11px] font-semibold text-stone-700">
                        ✕ Dibatalkan dapur — tidak ditagih
                      </div>
                    ) : sudahKeDapur ? (
                      <div className="mt-0.5 inline-flex items-center rounded-full bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                        ✓ {selesai ? "Siap disajikan" : "Sudah masuk pesanan"}
                      </div>
                    ) : null}
                    {barisBaru && (
                      <div className="mt-0.5 inline-flex items-center rounded-full bg-orange-100 px-1.5 py-0.5 text-[11px] font-semibold text-orange-800">
                        Baru — belum disimpan
                      </div>
                    )}
                    {/* Harga menu berubah setelah bill dibuat: pembeli tetap
                        ditagih harga saat memesan — katakan apa adanya. */}
                    {/* Dibanding harga katalog TERMASUK add-on: harga terkunci bill
                        sudah memuat add-on, jadi membandingkannya dengan harga
                        menu polos menyalakan tanda palsu tiap kali ada topping
                        (laporan uji 31 Okt 2026). Cermin `hargaBeda` ponsel. */}
                    {l.hargaKunci != null &&
                      Math.abs(l.hargaKunci - (l.menu.harga_jual + hargaAddon(l.addons))) > 0.005 && (
                      <div
                        className="text-[11px] text-amber-700"
                        title={`Harga menu sekarang ${formatRupiah(l.menu.harga_jual + hargaAddon(l.addons))}`}
                      >
                        <Ikon i={LockIcon} /> harga saat dipesan (kini {formatRupiah(l.menu.harga_jual + hargaAddon(l.addons))})
                      </div>
                    )}
                  </div>
                  <div className="text-sm font-bold text-stone-800">
                    {batal ? (
                      <span className="text-stone-400 line-through">
                        {formatRupiah(hargaBaris(l) * l.qty)}
                      </span>
                    ) : (
                      formatRupiah(hargaBaris(l) * l.qty)
                    )}
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <button
                    onClick={() => { if (!batal) toggleLineDineIn(l.key); }}
                    className={`rounded-full px-2 py-0.5 text-xs font-medium max-md:px-3.5 ${
                      efektifDineIn
                        ? "bg-blue-100 text-blue-700"
                        : "bg-stone-100 text-stone-600"
                    }`}
                    title="Ganti dine-in / bawa pulang untuk baris ini"
                  >
                    {efektifDineIn ? "Dine-in" : "Bawa pulang"}
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => ubahQty(l.key, -1)}
                      disabled={sudahKeDapur || batal}
                      title={
                        sudahKeDapur
                          ? "Sudah masuk pesanan — batalkan dari Papan Pesanan supaya ada jejaknya"
                          : "Kurangi jumlah"
                      }
                      aria-label="Kurangi jumlah"
                      className="h-7 w-7 rounded-lg border border-stone-300 text-stone-600 hover:bg-stone-50 disabled:cursor-not-allowed disabled:border-stone-200 disabled:text-stone-300 disabled:hover:bg-transparent"
                    >
                      −
                    </button>
                    <span className="w-6 text-center text-sm font-semibold">{l.qty}</span>
                    <button
                      onClick={() => (selesai ? pesanLagi(l) : ubahQty(l.key, 1))}
                      disabled={batal || (selesai && !menus?.some((m) => m.id === l.menu.id))}
                      title={selesai ? "Pesan satu lagi — baris baru untuk dapur" : "Tambah jumlah"}
                      aria-label="Tambah jumlah"
                      className="h-7 w-7 rounded-lg border border-stone-300 text-stone-600 hover:bg-stone-50 disabled:cursor-not-allowed disabled:border-stone-200 disabled:text-stone-300 disabled:hover:bg-transparent"
                    >
                      +
                    </button>
                  </div>
                </div>
                <input
                  value={l.catatan}
                  onChange={(e) => ubahCatatanLine(l.key, e.target.value)}
                  readOnly={batal}
                  placeholder="Catatan (mis. tanpa gula, tanpa mie)"
                  className="mt-2 w-full rounded-lg border border-stone-200 bg-stone-50 px-2 py-1 text-xs focus:border-orange-400 focus:bg-white focus:outline-none"
                />
                {/* Peringatan bila pesanan melebihi stok tersisa (mis. pesan 3, sisa 2) */}
                {!batal && (() => {
                  const sisa = sisaByMenu.get(l.menu.id)?.porsi;
                  if (sisa == null || l.qty <= sisa) return null;
                  return (
                    <div className="mt-1 rounded bg-red-50 px-2 py-1 text-xs font-semibold text-red-600">
                      <Ikon i={TriangleAlertIcon} className="text-amber-500" /> {sisa <= 0 ? "Stok habis" : `Stok hanya sisa ${sisa}`} — pesanan {l.qty}
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
        </div>

        <div className="space-y-2 border-t border-stone-200 px-4 pt-3 pb-4 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex items-baseline justify-between gap-2 text-base font-bold text-stone-800">
            <span>Subtotal</span>
            {/* Meja dan nama tamunya bisa sedang tergulung; bill siapa yang
                sedang dipegang harus tetap terbaca. */}
            {cart.length > 0 && siapa && (
              <span data-testid="pesanan-siapa" className="min-w-0 flex-1 truncate text-xs font-medium text-stone-500">
                {siapa}
              </span>
            )}
            <span>{subtotalTeks}</span>
          </div>
          {/* Panjang kalimatnya tak terbatas (menyebut tiap bahan yang kurang),
              jadi kotaknya yang dibatasi. Galat di atas peringatan stok, supaya
              yang baru terjadi tak terkubur di bawah yang sudah terbaca.
              Di HP lebih pendek: di layar 360×640 pesanan pertamanya harus tetap
              utuh walau huruf perangkatnya lebar dan tombol cetaknya jadi dua
              baris. Batasnya di kotak ini, bukan di peringatannya: kalau kotaknya
              masih bisa melar saat galat datang, pesanannya ikut terdorong. */}
          <div className="max-h-[20vh] space-y-2 overflow-y-auto empty:hidden max-md:max-h-[16vh]">
          {!menggantung && <ErrorText error={simpanBill.error} />}
          {slipError && (
            <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
              Gagal mencetak pesanan: {slipError}
            </div>
          )}
          {bonError && (
            <p className="text-xs text-red-600">Gagal mencetak bon: {bonError}</p>
          )}
          {cart.length > 0 && !mejaId && (
            <div className="text-center text-xs font-medium text-amber-600">
              Pilih meja dulu untuk melanjutkan.
            </div>
          )}
          {/*
            PERINGATAN SELURUH KERANJANG — di sini, tepat di atas tombolnya,
            sebab inilah detik terakhir sebelum kasir menekan Bayar. Peringatan
            per-baris di atas tetap ada dan tetap berguna (ia menunjuk BARIS
            mana); yang ini menjawab pertanyaan yang berbeda: muat atau tidak.

            Kalimatnya milik SERVER, ditampilkan apa adanya — ia dirakit perakit
            yang sama dengan pesan penolakan, jadi kasir membaca lebih dulu
            kalimat yang akan ia terima.
          */}
          {!stokDiam && cekStok && cekStok.kurang.length > 0 && (
            <div
              className={
                cekStok.akan_ditolak
                  ? "rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800"
                  : "rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800"
              }
            >
              {cekStok.akan_ditolak ? (
                <>
                  <b><Ikon i={TriangleAlertIcon} /> Pesanan ini akan DITOLAK saat Bayar.</b> {cekStok.pesan}
                  <div className="mt-1">
                    Kurangi jumlahnya, atau minta pemilik mematikan setelan “Tolak pesanan yang
                    melebihi stok”.
                  </div>
                </>
              ) : (
                <>
                  <Ikon i={TriangleAlertIcon} /> Keranjang ini membuat stok minus: {cekStok.pesan}
                  <div className="mt-1">
                    Pesanan tetap bisa diterima — setelan “Tolak pesanan yang melebihi stok”
                    sedang mati.
                  </div>
                </>
              )}
            </div>
          )}
          {/*
            Cermin `gagalSisa` di atas, untuk alasan yang sama persis: peringatan
            berbentuk "tampil kalau ada masalah" berubah jadi kebohongan begitu
            yang gagal adalah pembacaannya sendiri.
          */}
          {!stokDiam && gagalCek && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <Ikon i={TriangleAlertIcon} /> Kecukupan stok keranjang tidak terbaca — peringatan “pesanan ini akan ditolak”
              tidak akan muncul walau bahannya kurang. Tanyakan dapur sebelum menerima pesanan
              besar.
            </div>
          )}
          </div>
          <div className="grid auto-cols-fr grid-flow-col gap-2 empty:hidden">
          {/*
            SLIP PESANAN — menu & jumlah saja, tanpa harga. Sengaja di ATAS
            pasangan tombol Open Bill / Lanjut, sebab urutannya memang begitu di
            lapangan: pesanan dikirim ke dapur lebih dulu, disimpan atau dibayar
            belakangan. Tak memerlukan meja — pesanan bawa pulang pun dimasak.
            Hanya muncul saat printer thermal terpilih; "Cetak Browser" mencetak
            struk lengkap dan bukan itu yang diminta di sini.
          */}
          {isThermal && cartTagih.length > 0 && (
            <button
              onClick={() => void cetakSlipPesanan()}
              disabled={slipPending}
              className={`${btnSecondary} !px-1`}
              title="Menu & jumlah saja, tanpa harga — untuk dapur atau meja tamu"
            >
              {slipPending ? "Mencetak…" : <><Ikon i={UtensilsIcon} /> Cetak Pesanan <span className="block text-[11px] font-normal">(tanpa harga)</span></>}
            </button>
          )}
          {/*
            BON TAGIHAN — berharga, tapi BUKAN bukti pembayaran. Diserahkan ke
            tamu saat ia minta tagihannya, sebelum membayar.

            Di BAWAH slip pesanan dan di ATAS Open Bill/Lanjut, sebab itu urutan
            waktunya di lapangan: pesanan ke dapur dulu, bon saat tamu selesai
            makan, pembayaran terakhir.

            `cartTagih`, bukan `cart`: bila SEMUA sajian dibatalkan dapur tak ada
            yang bisa ditagih, dan bon bertotal nol cuma membingungkan. Syarat
            yang sama dipakai tombol Lanjut.
          */}
          {isThermal && cartTagih.length > 0 && (
            <button
              onClick={() => void cetakBonTagihan()}
              disabled={bonPending}
              className={`${btnSecondary} !px-1`}
              title="Tagihan berharga untuk diperiksa tamu — bukan bukti pembayaran"
            >
              {bonPending ? "Mencetak…" : <><Ikon i={ReceiptIcon} /> Cetak Bon Tagihan <span className="block text-[11px] font-normal">(belum dibayar)</span></>}
            </button>
          )}
          </div>
          {/* Setelah meja & menu: pilih simpan Open Bill atau Lanjut ke pembayaran. */}
          <div className="grid grid-cols-2 gap-2">
            {/* Jawabannya hilang di jalan, jadi layar ini tak tahu kirimannya
                tercatat atau tidak. Yang bisa dikatakannya: cara mengulang yang
                aman, menempel pada tombolnya dan tak ikut tergulung. */}
            {menggantung && (
              <div
                role="status"
                data-testid="kiriman-belum-pasti"
                className="col-span-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-800"
              >
                {bayarMenggantung ? (
                  <>
                    <b>Pembayaran ini belum pasti tercatat.</b> Ulangi lewat <b>Lanjut</b> tanpa
                    mengubah pesanannya. Kalau yang tadi sudah tercatat, struk yang sama yang keluar.
                  </>
                ) : (
                  <>
                    <b>{editingBillId ? "Perubahan bill" : "Open Bill"} ini belum pasti tersimpan.</b>{" "}
                    Tekan <b>{editingBillId ? "Perbarui Bill" : "Open Bill"}</b> sekali lagi. Kalau
                    yang tadi sudah tersimpan, bill-nya tetap satu.
                  </>
                )}
              </div>
            )}
            <button
              onClick={() => {
                // Bill BARU di meja dine-in yang sudah punya bill berjalan →
                // tanya dulu. Bawa pulang tidak: tiap pesanannya punya bill dan
                // nomor antrean sendiri. Sampai 2026-12-25 ia ikut tertahan, jadi
                // pesanan bawa pulang kedua tak bisa disimpan dari sini.
                //
                // Saat memperbarui bill (editingBillId terisi) tak ada yang
                // perlu ditanya: itu memang bill yang sama. Begitu juga kiriman
                // yang jawabannya hilang: bill di meja itu bisa jadi dirinya.
                if (!editingBillId && dineIn && billDiMeja.length > 0 && !billMenggantung) setBillGandaOpen(true);
                else simpanBill.mutate(undefined);
              }}
              disabled={cart.length === 0 || !mejaId || simpanBill.isPending}
              className={`${btnSecondary} py-3`}
            >
              {simpanBill.isPending ? "Menyimpan…" : editingBillId ? <><Ikon i={SaveIcon} /> Perbarui Bill</> : <><Ikon i={ClipboardListIcon} /> Open Bill</>}
            </button>
            <button
              onClick={() => {
                // selalu mulai dari baca-ulang pesanan, bukan dari layar uang
                if (bayar.error instanceof PeriksaDulu) bayar.reset();
                setKonfirmasiBayar(null);
                setResumeOpen(true);
              }}
              // `cartTagih`: bila SEMUA sajian dibatalkan dapur, tak ada yang
              // ditagih — jangan buka layar bayar bertotal nol.
              disabled={cartTagih.length === 0 || !mejaId}
              className={`${btnPrimary} py-3`}
            >
              Lanjut →
            </button>
          </div>
        </div>
      </Card>

      {/* Bilah keranjang — hanya mobile, menempel di bawah layar. Selalu
          tampil (juga saat kosong): dari sinilah kasir menjangkau meja,
          konsumen, kanal, dan bill tersimpan yang ada di lembar keranjang. */}
      {!keranjangBuka && (
        <button
          type="button"
          data-testid="bilah-keranjang"
          onClick={() => {
            refSorot.current = editingBillId ? "daftar" : "lembar";
            setKeranjangBuka(true);
          }}
          className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-stone-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-left shadow-[0_-4px_12px_rgba(0,0,0,0.08)] md:hidden print:hidden"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs text-stone-500">
              {mejaTerpilih
                ? mejaTerpilih.tipe === "takeaway"
                  ? <><Ikon i={ShoppingBagIcon} /> {mejaTerpilih.nama}</>
                  : mejaTerpilih.nama
                : "Meja belum dipilih"}
              {kanal !== "toko" && ` · ${LABEL_KANAL[kanal]}`}
              {cart.length === 0 && openBills.length > 0 && ` · ${openBills.length} bill tersimpan`}
            </span>
            <span className="block truncate text-base font-bold text-stone-800">
              {cart.length === 0
                ? "Keranjang kosong"
                : `${cartTagih.reduce((a, l) => a + l.qty, 0)} item · ${subtotalTeks}`}
            </span>
          </span>
          <span className="shrink-0 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white">
            Lihat keranjang
          </span>
        </button>
      )}

      {/* Modal dua langkah: (1) Resume Order — baca ulang pesanan + diskon,
          (2) Pembayaran — metode + uang diterima. Lihat catatan `langkahBayar`. */}
      {resumeOpen && !struk && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setResumeOpen(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-1 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-stone-800">
                  {langkahBayar === "resume" ? "Resume Order" : "Pembayaran"}
                </h2>
                <div className="text-xs font-medium text-stone-400">
                  {langkahBayar === "resume"
                    ? "Langkah 1 dari 2 · cocokkan pesanan dengan tamu"
                    : "Langkah 2 dari 2 · terima uang"}
                </div>
              </div>
              <button
                onClick={() => setResumeOpen(false)}
                className="text-stone-400 hover:text-stone-700"
                aria-label="Tutup"
              >
                ✕
              </button>
            </div>
            <div className="mb-3 text-sm text-stone-500">
              {mejaTerpilih
                ? mejaTerpilih.tipe === "takeaway"
                  ? <><Ikon i={ShoppingBagIcon} /> {mejaTerpilih.nama}</>
                  : mejaTerpilih.nama
                : "Tanpa meja"}
              {" · "}
              {dineIn ? "Dine-in" : "Bawa pulang"}
              {konsumenNama.trim() ? <> · <Ikon i={UserRoundIcon} /> {konsumenNama.trim()}</> : ""}
              {` · ${cartTagih.reduce((a, l) => a + l.qty, 0)} item`}
            </div>

            {/* Pembayarannya ditahan server karena bill-nya berubah di
                perangkat lain. Isi segarnya sudah termuat di bawah ini. */}
            {bayar.error instanceof PeriksaDulu && (
              <p
                role="status"
                data-testid="bill-berubah-bayar"
                className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm leading-snug text-amber-800"
              >
                {bayar.error.message}
              </p>
            )}
            {totalBerubah && (
              <p role="status" className="mb-3 text-sm text-amber-800">
                Total berubah dari Rp{formatAngka(konfirmasiBayar.total)} menjadi Rp{formatAngka(total)}. Konfirmasikan kembali dengan pembeli.
              </p>
            )}
            {/* Baca ulang pesanan — hanya di langkah resume. Di langkah bayar,
                yang dibutuhkan kasir cuma nominal; daftar panjang justru
                menutupi angka yang harus ia baca ke tamu. */}
            {langkahBayar === "resume" && (
            <div className="mb-3 divide-y divide-stone-100 rounded-lg border border-stone-200">
              {/* Baca-ulang untuk tamu: sebut hanya yang ditagih. Sajian yang
                  dibatalkan dapur tak boleh muncul di sini — kasir sedang
                  membacakan daftar yang harus cocok dengan totalnya. */}
              {cartTagih.map((l) => (
                <div
                  key={l.key}
                  className="flex items-start justify-between gap-2 px-3 py-2 text-sm"
                >
                  <span className="min-w-0">
                    <span className="font-semibold text-stone-800">{l.qty}×</span> {l.menu.nama}
                    {l.addons.length > 0 && (
                      <span className="block text-xs text-orange-700">+ {ringkasAddon(l.addons)}</span>
                    )}
                    {l.catatan.trim() && (
                      <span className="block text-xs text-stone-400">* {l.catatan.trim()}</span>
                    )}
                  </span>
                  <span className="shrink-0 font-medium text-stone-700">
                    {formatRupiah(hargaBaris(l) * l.qty)}
                  </span>
                </div>
              ))}
            </div>
            )}

            <div className="space-y-2">
              {langkahBayar === "resume" && (
              <div className="flex justify-between text-sm text-stone-600">
                <span>Subtotal</span>
                <span>{formatRupiah(subtotal)}</span>
              </div>
              )}
              {/* Diskon per transaksi: toggle %/Rp + input (dibatasi utk kasir).
                  Hanya di langkah resume — diskon adalah bagian dari "apakah
                  pesanan ini sudah benar", bukan bagian dari menerima uang.
                  Kalau bisa diubah di layar bayar, nominal "uang pas" yang sudah
                  diketik jadi basi tanpa kasir menyadarinya. */}
              {langkahBayar === "resume" && (
              <div>
                <div className="flex items-center justify-between gap-2 text-sm text-stone-600">
                  <div className="flex items-center gap-1.5">
                    <span>Diskon manual</span>
                    <div className="flex overflow-hidden rounded-md border border-stone-300 text-xs">
                      <button
                        type="button"
                        onClick={() => setDiskonTipe("nominal")}
                        className={`px-2 py-1 font-medium disabled:opacity-40 ${diskonTipe === "nominal" ? "bg-orange-600 text-white" : "bg-white text-stone-600"}`}
                      >
                        {simbolUang()}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiskonTipe("persen")}
                        className={`px-2 py-1 font-medium disabled:opacity-40 ${diskonTipe === "persen" ? "bg-orange-600 text-white" : "bg-white text-stone-600"}`}
                      >
                        %
                      </button>
                    </div>
                    <input
                      /* `type="text"` supaya yang diketik benar-benar sampai:
                         pada `type="number"` Chromium membuang koma ("7,5"→"75")
                         dan titik ribuan kedua ("1.500.000"→"1.500000"). */
                      type="text"
                      inputMode="decimal"
                      max={diskonTipe === "persen" ? (isKasir ? maksDiskonPersen : 100) : undefined}
                      
                      value={diskonNilai}
                      onChange={(e) => {
                        // Persen dibatasi 100 SAAT DIKETIK — dulu "150" tetap
                        // tertulis 150 walau dihitung 100% (laporan uji 31 Okt
                        // 2026). Nominal dibatasi subtotal di perhitungan.
                        const v = e.target.value;
                        if (diskonTipe === "persen" && (angkaDari(v) ?? 0) > 100) setDiskonNilai("100");
                        else setDiskonNilai(v);
                      }}
                      placeholder="0"
                      className="w-20 rounded-md border border-stone-300 px-2 py-1 text-right text-sm disabled:bg-stone-100"
                    />
                  </div>
                  <span className="text-red-600">
                    {manualTerpakai ? `−${formatRupiah(diskon)}` : "—"}
                  </span>
                </div>
                {isKasir && maksDiskonPersen < 100 && (
                  <div className="mt-0.5 text-right text-xs text-stone-400">
                    {maksDiskonPersen === 0
                      ? "Diskon butuh PIN owner/admin"
                      : `Tanpa PIN sampai ${maksDiskonPersen}%`}
                  </div>
                )}
                {manualTerpakai && (
                  <div className="mt-2 space-y-2 rounded-lg bg-orange-50 p-2" data-testid="alasan-diskon">
                    <div className="text-xs font-medium text-orange-900">Alasan diskon (wajib)</div>
                    <div className="flex flex-wrap gap-1">
                      {KATEGORI_DISKON.map((k) => (
                        <button
                          key={k.kode}
                          type="button"
                          data-testid={`diskon-kategori-${k.kode}`}
                          onClick={() => setDiskonKategori(k.kode)}
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                            diskonKategori === k.kode
                              ? "border-orange-600 bg-orange-600 text-white"
                              : "border-orange-300 bg-white text-orange-800"
                          }`}
                        >
                          {k.label}
                        </button>
                      ))}
                    </div>
                    <input
                      value={diskonCatatan}
                      onChange={(e) => setDiskonCatatan(e.target.value)}
                      maxLength={300}
                      placeholder={diskonKategori === "lainnya" ? "Catatan (wajib)" : "Catatan (opsional)"}
                      aria-label="Catatan diskon"
                      className="w-full rounded-md border border-orange-200 bg-white px-2 py-1 text-sm"
                    />
                    {diskonLewatBatas && (
                      <label className="block">
                        <span className="text-xs font-medium text-orange-900">
                          Di atas {maksDiskonPersen}% — PIN owner/admin
                        </span>
                        <input
                          value={diskonPin}
                          onChange={(e) => setDiskonPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          inputMode="numeric"
                          type="password"
                          autoComplete="off"
                          aria-label="PIN owner/admin diskon"
                          className="mt-1 w-full rounded-md border border-orange-200 bg-white px-2 py-1 text-sm tracking-widest"
                        />
                      </label>
                    )}
                  </div>
                )}
              </div>
              )}
              {langkahBayar === "resume" && versi && <div className="grid gap-2">
                {aturan.promo.some(p=>p.aktif && p.jenis==="voucher") && <label>Kode voucher<input className={inputClass} value={voucher} onChange={e=>setVoucher(e.target.value)}/></label>}
                {memberPoin?.wa === konsumenWa && saldo.data && <div>Saldo member · {saldo.data.saldo} poin</div>}
                {levelMember && (levelMember.level_nama || levelMember.ulang_tahun) && (
                  <div data-testid="status-member-kasir">
                    {levelMember.level_nama && <><Ikon i={StarIcon} /> Member {levelMember.level_nama}</>}
                    {levelMember.level_nama && levelMember.ulang_tahun && " · "}
                    {levelMember.ulang_tahun && <><Ikon i={CakeIcon} /> Bulan ulang tahun</>}
                  </div>
                )}
                {statusMember.isError && <div className="text-sm text-red-600">Status member gagal dimuat — promo member belum dihitung.</div>}
                {aturan.nilai_poin>0 && konsumenWa && <label>Tukar poin member<input className={inputClass} inputMode="numeric" value={poin} onChange={e=>setPoin(e.target.value.replace(/\D/g,""))}/></label>}
                {hitung.promo && <div>{hitung.promo.nama} · −{formatRupiah(hitung.promoNominal)}</div>}
                {Number(poin)>0 && <div>Penukaran {poin} poin · −{formatRupiah(hitung.tebus)}</div>}
                {hitung.diperoleh>0 && <div>Poin diperoleh {hitung.diperoleh}</div>}
                {hitung.service>0 && <div>Service dine-in ({aturan.service_persen}% × {formatRupiah(hitung.dasarService)}) · {formatRupiah(hitung.service)}</div>}
              </div>}
              {langkahBayar === "resume" && pb1 > 0 && (
                <div className="flex justify-between text-sm text-stone-600">
                  <span><Istilah k="pb1" /> ({pb1Conf?.pb1_rate}%)</span>
                  <span>{formatRupiah(pb1)}</span>
                </div>
              )}
              {/* Total: di langkah bayar ini angka yang dibacakan ke tamu, jadi
                  dijadikan kotak — bukan satu baris di antara baris lain. */}
              {langkahBayar === "resume" ? (
                <div className="flex justify-between text-xl font-bold text-stone-800">
                  <span>Total</span>
                  <span>{formatUangRapat(total)}</span>
                </div>
              ) : (
                <div className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-center">
                  <div className="text-xs font-medium tracking-wide text-stone-500 uppercase">
                    Total tagihan
                  </div>
                  <div className="text-3xl font-bold text-stone-800">{formatUangRapat(total)}</div>
                  {hitung.diskon > 0 && (
                    <div className="text-xs text-stone-500">
                      Total potongan {formatRupiah(hitung.diskon)}
                    </div>
                  )}
                </div>
              )}

              {/* Metode pembayaran — langkah 2 saja */}
              {langkahBayar === "bayar" && (
              <div className="grid grid-cols-3 gap-1.5 pt-1">
                {(["tunai", "qris", "transfer", "campuran", ...(bolehPiutang ? (["piutang"] as const) : [])] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={!!dpRsv}
                    onClick={() => setMetodeBayar(m)}
                    className={`rounded-lg border px-2 py-1.5 text-sm font-medium disabled:opacity-50 ${
                      metodeBayar === m
                        ? "border-orange-600 bg-orange-600 text-white"
                        : "border-stone-300 bg-white text-stone-600 hover:bg-stone-50"
                    }`}
                  >
                    {m === "tunai" ? <><Ikon i={BanknoteIcon} /> Tunai</> : m === "qris" ? <><Ikon i={SmartphoneIcon} /> {labelMetodeQris()}</> : m === "transfer" ? <><Ikon i={LandmarkIcon} /> Transfer</> : m === "piutang" ? <><Ikon i={NotebookPenIcon} /> Piutang</> : "Campuran"}
                  </button>
                ))}
              </div>
              )}
              {langkahBayar === "bayar" && (
                dpRsv ? (
                  <div data-testid="info-dp-reservasi" className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900">
                    <span>
                      <Ikon i={CalendarClockIcon} /> DP reservasi {dpRsv.nama} · saldo {formatRupiah(dpRsv.saldo_dp)}
                      {dpRsv.saldo_dp > total ? <> · dipakai sebesar tagihan, sisanya tetap tersimpan</> : <> · seluruhnya dipakai</>}
                    </span>
                    <button type="button" className="font-semibold underline" onClick={lepasDp}>Lepas</button>
                  </div>
                ) : (
                  <button type="button" data-testid="pakai-dp-reservasi" onClick={() => setPilihDpOpen(true)}
                    className="w-full rounded-lg border border-dashed border-emerald-400 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50">
                    <Ikon i={CalendarClockIcon} /> Pakai DP reservasi
                  </button>
                )
              )}
              {langkahBayar === "bayar" && campuran && <AlokasiBayar total={total} nilai={alokasi} ubah={setAlokasi} piutang={bolehPiutang ? "isian" : undefined} dpTetap={dpRsv && dpRsv.saldo_dp < total ? dpRsv.saldo_dp : undefined}/> }
              {langkahBayar === "bayar" && (metodeBayar === "piutang" || (campuran && Number(alokasi.piutang || 0) > 0)) && (
                <div data-testid="info-piutang" className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
                  Dicatat sebagai utang {konsumenNama.trim() || "member"}.
                  {memberPiutang.isError && <> Sisa batas tak termuat — server tetap memeriksanya saat menyimpan.</>}
                  {memberPiutang.data && (
                    <>{memberPiutang.data.deposit > 0
                        ? <> Deposit {formatRupiah(memberPiutang.data.deposit)} dipakai lebih dulu</>
                        : <> Utang sekarang {formatRupiah(memberPiutang.data.saldo)}</>}
                      {memberPiutang.data.batas > 0 || memberPiutang.data.deposit > 0
                        ? <> · sisa {formatRupiah(memberPiutang.data.sisa_batas)}</>
                        : <> · belum diberi batas piutang (owner/admin mengaturnya di halaman Piutang)</>}
                    </>
                  )}
                </div>
              )}
              {langkahBayar === "bayar" && !campuran && metodeBayar !== "tunai" && metodeBayar !== "piutang" && metodeBayar !== "dp" && (
                <input
                  value={refBayar}
                  onChange={(e) => setRefBayar(e.target.value.slice(0, 64))}
                  placeholder={metodeBayar === "qris" ? `No. referensi ${labelMetodeQris()} (opsional)` : "No. referensi transfer (opsional)"}
                  aria-label="No. referensi pembayaran"
                  className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
                />
              )}
              {langkahBayar === "bayar" && tunai > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    {/* nominal berformat: prefix Rp + pemisah ribuan (titik).
                        state uangDiterima disimpan sebagai angka mentah (digit). */}
                    <div className="relative w-full">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-stone-400">
                        {simbolUang()}
                      </span>
                      {/* Mata uang berpecahan (riyal): yang diketik ditampilkan
                          apa adanya — "12.5" tak boleh diformat ulang jadi "13"
                          di tengah ketikan — dan dibatasi dua angka desimal. */}
                      <input
                        type="text"
                        inputMode={pecahan > 0 ? "decimal" : "numeric"}
                        value={pecahan > 0 ? uangDiterima : uangDiterima ? formatAngka(Number(uangDiterima), 0) : ""}
                        onChange={(e) => {
                          if (pecahan === 0) return setUangDiterima(e.target.value.replace(/\D/g, ""));
                          const teks = e.target.value.replace(/,/g, "");
                          if (/^\d*(?:\.\d{0,2})?$/.test(teks)) setUangDiterima(teks);
                        }}
                        placeholder="Uang diterima"
                        className={`w-full rounded-lg border border-stone-300 py-1.5 ${pecahan > 0 ? "pl-12" : "pl-9"} pr-3 text-right text-sm focus:border-orange-500 focus:outline-none`}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setUangDiterima(pecahan > 0 ? String(tunai) : String(Math.ceil(tunai)))}
                      className="shrink-0 rounded-lg border border-stone-300 px-2 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50"
                    >
                      Uang pas
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {/* Pecahan uang yang masuk akal untuk TOTAL INI saja —
                        dulu tetap Rp 20.000 untuk tagihan Rp 50.000. */}
                    {pecahanCepat(tunai, pecahan).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setUangDiterima(String(n))}
                        className="rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-600 hover:bg-stone-50"
                      >
                        {formatRupiah(n)}
                      </button>
                    ))}
                  </div>
                  {uangNum > 0 && (
                    <div
                      className={`flex justify-between text-sm font-semibold ${uangKurang ? "text-red-600" : "text-green-600"}`}
                    >
                      <span>{uangKurang ? "Uang kurang" : "Kembalian"}</span>
                      <span>{formatRupiah(uangKurang ? tunai - uangNum : kembalian)}</span>
                    </div>
                  )}
                </div>
              )}

              {langkahBayar === "resume" ? (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button onClick={() => setResumeOpen(false)} className={`${btnSecondary} py-3`}>
                    ← Kembali
                  </button>
                  <button
                    onClick={() => {
                      // Kabarnya sudah dibaca dan pesanannya sudah dicocokkan
                      // lagi, jadi ia tak ikut ke layar uang.
                      if (bayar.error instanceof PeriksaDulu) bayar.reset();
                      setKonfirmasiBayar({ total, perluUlang: false });
                    }}
                    disabled={diskonBelumLengkap}
                    title={diskonBelumLengkap ? "Lengkapi alasan diskon (dan PIN bila di atas batas)" : undefined}
                    className={`${btnPrimary} py-3`}
                  >
                    Lanjut ke Pembayaran →
                  </button>
                </div>
              ) : (
                <>
                  <ErrorText error={galatBayar} />
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {/* Kembali ke resume, BUKAN menutup modal — pesanan masih
                        bisa dikoreksi tanpa kehilangan konteks pembayaran. */}
                    <button
                      onClick={() => setKonfirmasiBayar(null)}
                      className={`${btnSecondary} py-3`}
                    >
                      ← Ubah pesanan
                    </button>
                    <button
                      onClick={() => {
                        if (hitungTagihan(new Date()).total !== total) {
                          setKonfirmasiBayar({ total, perluUlang: true });
                          return;
                        }
                        bayar.mutate();
                      }}
                      disabled={alokasiKurang || uangKurang || bayar.isPending || statusMember.isFetching || statusMenunggu}
                      className={`${btnPrimary} py-3`}
                    >
                      {bayar.isPending ? "Menyimpan…" : <><Ikon i={SaveIcon} /> Simpan & Cetak</>}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Gerbang Buka Kasir — bila belum ada shift terbuka, transaksi diblokir.
          Overlay HANYA menutup area kasir (kanan sidebar), BUKAN sidebar/header:
          user tetap bisa Absen, SO, kelola shift, atau keluar tanpa buka kasir.
          Karena itu md:left-56 (lebar sidebar) + z-20 (di bawah header z-30 &
          drawer z-50 mobile, di atas konten kasir). */}
      {kasirTutup && !struk && (
        <div className="fixed inset-y-0 right-0 left-0 z-20 flex items-center justify-center bg-black/60 p-4 md:left-56">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-1 text-center text-4xl"><Ikon i={LockIcon} /></div>
            <h2 className="text-center text-lg font-bold text-stone-800">Kasir Belum Dibuka</h2>
            <p className="mt-1 mb-4 text-center text-sm text-stone-500">
              Transaksi belum bisa dilakukan. Buka kasir dulu untuk mulai berjualan.
            </p>

            {/* Syarat: kasir harus sudah absen masuk.
                EMPAT keadaan, bukan dua — dan yang lain bukan kemewahan.
                Kotak amber di bawah menyuruh menekan "Absen Sekarang",
                sedangkan cap absen BERGANTIAN (`absenTipeBerikutnya`: sesudah
                `masuk` yang berikutnya `keluar`). Kasir yang SUDAH absen lalu
                menurut akan mencap KELUAR — dan sejak itu `sedangHadir`
                benar-benar false, jadi `POST /shift/buka` menolaknya sungguhan
                dengan pesan yang tadi cuma karangan. Tuduhannya menciptakan
                syaratnya sendiri.

                Karena itu tuduhan ini hanya boleh muncul dari JAWABAN, bukan
                dari ketiadaan data. Dulu ia disimpulkan dari daftar absensi
                hari ini (`= []` → "belum absen"), yang keliru untuk dua sebab
                berbeda: bacaan yang ditolak, dan kasir shift malam yang cap
                masuknya bertanggal kemarin. Sekarang `/absensi/status` yang
                menjawab, memakai aturan yang sama dengan gerbangnya. */}
            {gagalAbsensi ? (
              <div className="mb-3 rounded-lg border border-stone-300 bg-stone-50 px-3 py-2.5">
                <div className="text-sm font-semibold text-stone-700">
                  Status absen tidak terbaca
                </div>
                <div className="mt-0.5 text-xs text-stone-600">
                  <b>Bukan</b> berarti Anda belum absen. Jangan mencap absen lagi untuk
                  berjaga-jaga — kalau tadi sudah masuk, cap berikutnya justru tercatat{" "}
                  <b>keluar</b>. Coba langsung Buka Kasir; server yang memutuskan.
                </div>
              </div>
            ) : !absenTerjawab ? (
              <div className="mb-3 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-600">
                Memeriksa status absen…
              </div>
            ) : sudahAbsen ? (
              <div className="mb-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-700">
                ✓ Sudah absen masuk hari ini
              </div>
            ) : (
              <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
                <div className="text-sm font-semibold text-amber-800">
                  Anda belum absen masuk
                </div>
                <div className="mt-0.5 text-xs text-amber-700">
                  Absen masuk dulu sebelum membuka kasir.
                </div>
                <Link
                  to="/absen"
                  className={`${btnPrimary} mt-2 flex w-full items-center justify-center gap-1.5 py-2.5`}
                >
                  <Ikon i={HandIcon} /> Absen Sekarang
                </Link>
              </div>
            )}

            <label className="mb-1 block text-sm font-medium text-stone-700">
              Modal awal (Rp)
            </label>
            <input
              /* Sama seperti "Uang diterima" di halaman ini: digit murni di
                 state, berkelompok di layar. */
              type="text"
              inputMode="numeric"
              value={modalAwalGate ? formatAngka(Number(modalAwalGate), 0) : ""}
              onChange={(e) => setModalAwalGate(e.target.value.replace(/\D/g, ""))}
              placeholder="mis. 200000"
              className={inputClass}
            />
            <p className="mt-1 text-xs text-stone-400">Uang tunai di laci saat mulai shift.</p>
            <ErrorText error={bukaKasir.error} />
            <button
              onClick={() => bukaKasir.mutate()}
              disabled={bukaKasir.isPending}
              className={`${btnPrimary} mt-3 w-full py-3`}
            >
              {bukaKasir.isPending ? "Membuka…" : <><Ikon i={LockOpenIcon} /> Buka Kasir</>}
            </button>
            <Link
              to="/kasir/tutup"
              className="mt-2 block text-center text-xs text-stone-400 hover:text-orange-600 hover:underline"
            >
              Kelola shift (tutup / riwayat) →
            </Link>
          </div>
        </div>
      )}

      {/* Modal pilih meja — muncul lebih dulu tiap memulai transaksi. TIDAK
          muncul saat kasir belum dibuka (gerbang Buka Kasir yang tampil), supaya
          sidebar tetap bebas diklik (Absen/SO/keluar tanpa buka kasir). */}
      {mejaModalOpen && !struk && !kasirTutup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setMejaModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-lg font-bold text-stone-800">Pilih Meja</h2>
              <button
                onClick={() => setMejaModalOpen(false)}
                className="text-stone-400 hover:text-stone-700"
                aria-label="Tutup"
              >
                ✕
              </button>
            </div>
            <p className="mb-4 text-sm text-stone-500">
              Pilih meja untuk memulai transaksi. Meja bernomor = dine-in; <b>Kasir &amp; Take Away</b> =
              bawa pulang (take away).
            </p>

            {mejaLoading ? (
              <div className="p-6 text-center text-sm text-stone-400">Memuat meja…</div>
            ) : mejaAktif.length === 0 ? (
              <div className="rounded-lg bg-stone-50 p-6 text-center text-sm text-stone-500">
                Belum ada meja aktif.{" "}
                <Link
                  to="/pengaturan/meja"
                  onClick={() => setMejaModalOpen(false)}
                  className="font-medium text-orange-600 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center"
                >
                  Atur meja dulu →
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Bacaan okupansi gagal → daftar di bawah TETAP terpakai (memilih
                    meja tak butuh statusnya), tapi warnanya, tombol Kosongkan, dan
                    pertanyaan "tamu yang sama?" semuanya hilang tanpa jejak. Tanpa
                    baris ini, meja yang menunggak bayar tampak sama persis dengan
                    meja kosong. */}
                {mejaStatusGagal && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <b>Status terisi/kosong belum termuat.</b> Meja tetap bisa dipilih, tapi
                    tanda merah/kuning tidak muncul — pastikan langsung ke mejanya.
                  </div>
                )}
                {/* Pencarian: ketik nomor/kata, cocok sebagian (mis. "8" → Meja 8) */}
                <input
                  autoFocus
                  value={mejaCari}
                  onChange={(e) => setMejaCari(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && mejaCocok.length === 1) pilihMeja(mejaCocok[0].id);
                  }}
                  placeholder="Cari meja… (mis. 8 atau ruang tunggu)"
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                />
                <div className="max-h-72 space-y-1.5 overflow-y-auto">
                  {mejaCocok.length === 0 && (
                    <div className="py-6 text-center text-sm text-stone-400">
                      Tidak ada meja cocok "{mejaCari}".
                    </div>
                  )}
                  {mejaCocok.map((m) => {
                    const takeaway = m.tipe === "takeaway";
                    const dipilih = mejaId === m.id;
                    const st = statusMeja.get(m.id);
                    return (
                      <div
                        key={m.id}
                        className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm font-semibold ${
                          dipilih
                            ? takeaway
                              ? "border-amber-500 bg-amber-500 text-white"
                              : "border-blue-600 bg-blue-600 text-white"
                            : takeaway
                              ? "border-amber-300 bg-amber-50 text-amber-800"
                              : st
                                ? kelasStatus(st)
                                : "border-stone-200 bg-white text-stone-700"
                        }`}
                      >
                        {/* Meja terisi TETAP bisa dipilih — melanjutkan bill di
                            meja itu justru wajib, dan penjualan langsung di meja
                            terisi juga sah. Yang ditolak server hanya bill KEDUA
                            (409 `meja_sudah_ada_bill`), bukan pemilihan mejanya. */}
                        {/* Nama di baris sendiri, status di bawahnya — dulu satu
                            baris dengan status + tombol Kosongkan, dan di layar
                            375 px nama meja terisi terpotong jadi "M…" sehingga
                            Meja 1 / Meja 2 / Meja 2 demo tak bisa dibedakan
                            (laporan uji 31 Okt 2026). Nama kini membungkus. */}
                        <button
                          onClick={() => pilihMeja(m.id)}
                          className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left"
                          data-testid="meja-pilih"
                        >
                          <span className="break-words [overflow-wrap:anywhere]">
                            {takeaway ? <><Ikon i={ShoppingBagIcon} /> {m.nama}</> : m.nama}
                          </span>
                          <span
                            className={`text-xs font-medium ${dipilih ? "text-white/80" : "opacity-80"}`}
                          >
                            {takeaway ? "Take away" : st ? labelStatus(st) : "Dine-in"}
                          </span>
                        </button>
                        {st?.status === "isi" && (
                          <button
                            onClick={() => setKosongkanId(m.id)}
                            className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold ${
                              dipilih
                                ? "bg-white/20 text-white hover:bg-white/30"
                                : "bg-green-600 text-white hover:bg-green-700"
                            }`}
                          >
                            ✓ Kosongkan
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <Link
                  to="/pengaturan/meja"
                  onClick={() => setMejaModalOpen(false)}
                  className="block text-center text-xs text-stone-400 hover:text-orange-600 hover:underline max-md:flex max-md:min-h-11 max-md:items-center max-md:justify-center max-md:gap-1"
                >
                  <Ikon i={SettingsIcon} /> Atur / tambah meja
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      <AddonPickerModal
        menu={pilihAddonUntuk}
        onClose={() => setPilihAddonUntuk(null)}
        onPilih={(m, addons) => {
          tambah(m, addons);
          setPilihAddonUntuk(null);
        }}
      />

      {struk && (
        <ReceiptModal
          data={struk}
          onClose={() => {
            setStruk(null);
            setKeranjangBuka(false);
            setMejaModalOpen(isKasir); // kasir: lanjut pilih meja transaksi berikutnya
          }}
        />
      )}

      {/* Bereskan meja langsung dari modal Pilih Meja — layar tempat kasir
          sudah berdiri puluhan kali sehari, jadi tak perlu bolak-balik ke
          halaman Meja hanya untuk satu ketukan. */}
      {pilihDpOpen && (
        <Modal open title="Pakai DP reservasi" onClose={() => setPilihDpOpen(false)}>
          <ErrorText error={galatDp} />
          {memuatDp ? (
            <Spinner />
          ) : galatDp ? null : !daftarDp || daftarDp.items.length === 0 ? (
            <div className="py-4 text-center text-sm text-stone-500">Tak ada reservasi dengan DP aktif.</div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {daftarDp.items.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    data-testid={`pilih-dp-${r.nomor}`}
                    className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm hover:bg-stone-50"
                    onClick={() => {
                      setDpRsv(r);
                      if (!konsumenNama.trim()) setKonsumenNama(r.nama);
                      setPilihDpOpen(false);
                    }}
                  >
                    <span>
                      <b>{r.nama}</b> · {r.meja_nama ?? "tanpa meja"}
                      <span className="block text-xs text-stone-500">{r.nomor} · {r.wa}</span>
                    </span>
                    <span className="font-semibold text-emerald-700">{formatRupiah(r.saldo_dp)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
      {kosongkanId && statusMeja.get(kosongkanId) && (
        <KosongkanMejaModal
          meja={statusMeja.get(kosongkanId)!}
          branchQuery={branchQuery}
          onClose={() => setKosongkanId(null)}
        />
      )}

      {/* "Yakin ganti meja?" — muncul HANYA bila keranjang terisi, karena hanya
          di situ ada yang bisa hilang. Tiga jalan keluar, semuanya menyebut
          akibatnya ke pesanan yang sudah diketik; tak ada yang menghapus tanpa
          diminta. */}
      {gantiMejaOpen && (
        <Modal open onClose={() => setGantiMejaOpen(false)} title="Yakin ganti meja?">
          <p className="text-sm text-stone-600">
            Ada <b>{cart.length} pesanan</b> di keranjang untuk{" "}
            <b>{mejaTerpilih?.nama ?? "meja ini"}</b>. Pesanannya mau diapakan?
          </p>
          <ErrorText error={simpanBill.error} />
          <div className="mt-3 space-y-2">
            <button
              onClick={() => {
                // Keranjang dibiarkan utuh — pilihan meja berikutnya yang
                // menentukan ke mana pesanan ini dibukukan.
                setGantiMejaOpen(false);
                setMejaModalOpen(true);
              }}
              disabled={simpanBill.isPending}
              className="w-full rounded-lg border border-blue-300 bg-blue-50 px-3 py-3 text-left hover:bg-blue-100 disabled:opacity-50"
            >
              <span className="block text-sm font-bold text-blue-900">
                <Ikon i={UtensilsIcon} /> Bawa pesanan ini ke meja baru
              </span>
              <span className="block text-xs text-blue-700">
                Salah pilih meja — keranjang ikut pindah, tak ada yang hilang.
              </span>
            </button>
            <button
              onClick={async () => {
                // Pesanan meja LAMA diamankan dulu jadi bill, baru pindah.
                //
                // Kegagalannya ditangkap lewat penanda lokal, BUKAN
                // `simpanBill.isError`. `useMutation` memulangkan objek hasil
                // BARU tiap render (`{...result, mutate, mutateAsync}`), jadi
                // yang tertangkap closure ini adalah potret sebelum mutasi
                // jalan — `isError` di sini selamanya `false`. Dulu modal ini
                // tetap tertutup dan pemilih meja tetap terbuka meski simpannya
                // gagal, padahal galatnya cuma tertulis DI DALAM modal yang
                // baru saja ditutup: kasir mengira pesanan meja lama sudah
                // aman, lalu membawanya ke meja baru.
                let gagal = false;
                await simpanBill.mutateAsync(undefined).catch(() => {
                  gagal = true;
                });
                if (gagal) return;
                setGantiMejaOpen(false);
                setMejaModalOpen(true);
              }}
              disabled={simpanBill.isPending}
              className="w-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-3 text-left hover:bg-amber-100 disabled:opacity-50"
            >
              <span className="block text-sm font-bold text-amber-900">
                {simpanBill.isPending
                  ? "Menyimpan…"
                  : editingBillId
                    ? <><Ikon i={SaveIcon} /> Simpan perubahan di {mejaTerpilih?.nama ?? "meja ini"} dulu</>
                    : <><Ikon i={SaveIcon} /> Simpan jadi Open Bill di {mejaTerpilih?.nama ?? "meja ini"}</>}
              </span>
              <span className="block text-xs text-amber-700">
                Pesanan ini tetap tertagih di meja lama, lalu keranjang bersih untuk meja baru.
              </span>
            </button>
            <button
              onClick={() => {
                // Baris yang SUDAH jadi bill tak dihapus dari sini — bill-nya
                // tetap utuh di server, yang dibuang hanya suntingan di layar.
                // Menghapus bill sungguhan harus lewat jalur yang berjejak.
                resetTransaksi();
                setGantiMejaOpen(false);
                setMejaModalOpen(true);
              }}
              disabled={simpanBill.isPending}
              className="w-full rounded-lg border border-red-300 bg-red-50 px-3 py-3 text-left hover:bg-red-100 disabled:opacity-50"
            >
              <span className="block text-sm font-bold text-red-900">
                {editingBillId ? "↩ Tinggalkan perubahan" : <><Ikon i={Trash2Icon} /> Hapus pesanan ini</>}
              </span>
              <span className="block text-xs text-red-700">
                {editingBillId
                  ? "Bill tetap seperti yang sudah tersimpan — hanya suntingan di layar yang dibuang."
                  : "Keranjang dikosongkan, tak ada yang tersimpan."}
              </span>
            </button>
          </div>
          <button
            onClick={() => setGantiMejaOpen(false)}
            disabled={simpanBill.isPending}
            className={`${btnSecondary} mt-3 w-full`}
          >
            Batal, tetap di {mejaTerpilih?.nama ?? "meja ini"}
          </button>
        </Modal>
      )}

      {/* Meja SUDAH DIBAYAR tapi belum dibereskan. Server tak bisa membedakan
          "tamu sama pesan lagi" dari "tamu baru duduk", jadi kasir memutuskan —
          dan pilihan "tamu baru" memanggil /kosongkan supaya hitungan lama
          duduk mulai dari nol. Tanpa langkah itu papan bilang "sudah 2 jam"
          untuk orang yang baru lima menit duduk. */}
      {tamuMejaId && statusMeja.get(tamuMejaId) && (
        <Modal
          open
          onClose={() => setTamuMejaId(null)}
          title={`${statusMeja.get(tamuMejaId)!.nama} — tamu yang sama atau tamu baru?`}
        >
          <p className="text-sm text-stone-600">
            Meja ini <b>sudah dibayar</b> tapi belum dibereskan (
            {labelStatus(statusMeja.get(tamuMejaId)!).replace("✓ Sudah bayar · ", "")}).
            {statusMeja.get(tamuMejaId)!.konsumen_nama && (
              <>
                {" "}
                Konsumen terakhir: <b>{statusMeja.get(tamuMejaId)!.konsumen_nama}</b>.
              </>
            )}
          </p>
          <ErrorText error={bereskanLaluPakai.error} />
          <div className="mt-3 space-y-2">
            <button
              onClick={() => lanjutTamuSama(tamuMejaId)}
              disabled={bereskanLaluPakai.isPending}
              className="w-full rounded-lg border border-blue-300 bg-blue-50 px-3 py-3 text-left hover:bg-blue-100 disabled:opacity-50"
            >
              <span className="block text-sm font-bold text-blue-900">
                <Ikon i={UtensilsIcon} /> Tamu yang sama — tambah pesanan
              </span>
              <span className="block text-xs text-blue-700">
                Meja tetap terisi sejak tamu datang
                {statusMeja.get(tamuMejaId)!.konsumen_nama
                  ? ", nama konsumen diisi otomatis"
                  : ""}
                .
              </span>
            </button>
            <button
              onClick={() => bereskanLaluPakai.mutate(tamuMejaId)}
              disabled={bereskanLaluPakai.isPending}
              className="w-full rounded-lg border border-green-300 bg-green-50 px-3 py-3 text-left hover:bg-green-100 disabled:opacity-50"
            >
              <span className="block text-sm font-bold text-green-900">
                {bereskanLaluPakai.isPending ? "Membereskan…" : "✓ Tamu baru — bereskan meja dulu"}
              </span>
              <span className="block text-xs text-green-700">
                Hitungan lama duduk mulai dari nol, konsumen dikosongkan.
              </span>
            </button>
          </div>
          <button
            onClick={() => setTamuMejaId(null)}
            className={`${btnSecondary} mt-3 w-full`}
          >
            Batal, pilih meja lain
          </button>
        </Modal>
      )}

      {/* SATU MEJA DINE-IN = SATU BILL. Pesanan tambahan wajib masuk ke bill
          yang sudah ada — dua bill di satu meja membuat salah satunya
          tertinggal tak tertagih saat tamu pulang, dan tak ada yang tahu sampai
          selisih muncul di tutup kasir. Server juga menolaknya (409
          `meja_sudah_ada_bill`); modal ini cuma mendahului supaya kasir tak
          perlu menabrak galat dulu. */}
      {takeAwayOpen && (
        <Modal open onClose={() => setTakeAwayOpen(false)} title="Kasir & Take Away">
          <p className="text-sm text-stone-600">
            Pesanan take away yang masih berjalan — pilih untuk menambah atau membayar, atau
            mulai pesanan take away baru (nomor antrean baru diberikan saat disimpan).
          </p>
          <button
            type="button"
            data-testid="take-away-baru"
            onClick={() => setTakeAwayOpen(false)}
            className={`${btnPrimary} mt-3 w-full`}
          >
            + Pesanan take away baru
          </button>
          <div className="mt-3 space-y-1.5" data-testid="daftar-take-away">
            {openBills
              .filter((b) => b.meja_id === mejaId)
              .sort((a, b) => (a.nomor_antrean ?? 0) - (b.nomor_antrean ?? 0))
              .map((b) => (
                <button
                  key={b.id}
                  onClick={() => {
                    setTakeAwayOpen(false);
                    void bukaBill(b.id);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left text-sm font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <span className="truncate">
                    <Ikon i={ShoppingBagIcon} /> {labelAntrean(b.nomor_antrean) ?? "Take away"}
                    {b.customer_nama ? ` · ${b.customer_nama}` : ""}
                    <span className="ml-1 font-normal opacity-70">· {b.jumlah_item} item</span>
                  </span>
                  <span className="shrink-0 text-xs font-medium">Buka →</span>
                </button>
              ))}
          </div>
          {cart.length > 0 && (
            <p className="mt-3 text-xs text-stone-500">
              Membuka pesanan yang ada akan <b>menimpa keranjang</b> yang sekarang.
            </p>
          )}
        </Modal>
      )}
      {billGandaOpen && (
        <Modal
          open
          onClose={() => setBillGandaOpen(false)}
          title={`${mejaTerpilih?.nama ?? "Meja ini"} sudah punya bill berjalan`}
        >
          <p className="text-sm text-stone-600">
            Selama bill itu belum dibayar, <b>pesanan tambahan masuk ke bill yang sama</b> —
            bukan bill baru. Buka bill-nya, tambahkan pesanan ini, lalu simpan.
          </p>
          <div className="mt-3 space-y-1.5">
            {billDiMeja.map((b) => (
              <button
                key={b.id}
                onClick={() => {
                  setBillGandaOpen(false);
                  void bukaBill(b.id);
                }}
                className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-left text-sm font-semibold text-amber-900 hover:bg-amber-100"
              >
                <span className="truncate">
                  <Ikon i={ClipboardListIcon} /> {b.customer_nama || b.meja_label || "Bill"}
                  <span className="ml-1 font-normal opacity-70">· {b.jumlah_item} item</span>
                </span>
                <span className="shrink-0 text-xs font-medium">Buka bill →</span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-stone-500">
            Membuka bill akan <b>menimpa keranjang</b> yang sekarang — catat dulu pesanan
            yang belum masuk, lalu tambahkan setelah bill terbuka.
          </p>
          <div className="mt-4">
            <button onClick={() => setBillGandaOpen(false)} className={`${btnSecondary} w-full`}>
              Tutup
            </button>
          </div>
        </Modal>
      )}
      </div>
    </div>
  );
}
