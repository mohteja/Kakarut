import { useQuery } from "@tanstack/react-query";
import { useUlasanBuruk } from "../lib/ulasan-ringkas";
import type {
  BeliPerlengkapanDaftar,
  PengajuanRow,
  RingkasSelisihDto,
  StokMasukPage,
  StokRowDto,
} from "@kakarut/shared";
import {
  Armchair,
  ArrowLeftRight,
  Beef,
  BrushCleaning,
  Building,
  Building2,
  Calculator,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ChefHat,
  ClipboardCheck,
  ClipboardList,
  ClipboardPlus,
  Clock,
  ConciergeBell,
  Database,
  Factory,
  FileClock,
  HardDriveDownload,
  History,
  House,
  IdCard,
  Link2,
  ListChecks,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Menu,
  NotebookPen,
  Package,
  PackageCheck,
  Printer,
  ReceiptText,
  Receipt,
  Ruler,
  ShoppingBasket,
  ShoppingCart,
  Soup,
  Sparkles,
  Trash2,
  TriangleAlert,
  Truck,
  UserCheck,
  UserRound,
  Users,
  Utensils,
  Wallet,
  Warehouse,
  Wrench,
  X, FlaskConicalIcon, BellRing, VolumeX,
  KeyRound,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Ikon } from "./Ikon";
import { Logo } from "./Logo";
import { NavGrup } from "./NavGrup";
import { labelCabang, useBranch, useCabangData } from "../context/BranchContext";
import { api } from "../lib/api";
import { hariIniWIB } from "../lib/format";
import { useCompanyMode } from "../lib/useCompanyMode";
import { useBunyiPesananQr } from "../lib/bunyiPesananQr";

/** Urutan pemilih lokasi: Kantor (pusat) dulu, lalu Central Kitchen, lalu store. */
const URUTAN_TIPE = { kantor: 0, central_kitchen: 1, store: 2 } as const;

/**
 * Halaman yang boleh dibuka per divisi (manajemen mode Pro). Satu perusahaan,
 * beda divisi: cabang store = menu kasir; Central Kitchen = menu produksi;
 * Kantor = pusat, semua menu.
 */
const BOLEH_STORE = [
  "/dashboard",
  "/absen",
  "/kebersihan",
  "/profil",
  "/kasir",
  "/pesanan",
  "/menu/lihat",
  "/pengaturan/meja",
  "/stok",
  "/penerimaan",
  // pantauan kiriman masuk — cabang tidak bisa mengirim, hanya melihat
  "/transfer-stok",
  "/pengaturan/printer",
];
// CATATAN: setiap NavLink yang bisa muncul saat divisi = CK WAJIB ada di sini.
// Kalau tidak, tautannya tetap tampil tapi efek pengalih di bawah memantulkan
// balik ke /produksi begitu halaman dibuka — gejalanya "menu diklik tak terjadi
// apa-apa", bukan galat, jadi sulit dilacak. `/transfer-stok` pernah terlewat.
const BOLEH_CK = [
  // Beranda: dulu hilang di lokasi CK (laporan uji 31 Okt 2026)
  "/dashboard",
  "/absen",
  "/kebersihan",
  "/profil",
  "/stok",
  "/perlengkapan",
  "/perlengkapan/beli",
  "/penerimaan",
  "/produksi",
  "/pembelian",
  "/transfer-stok",
  "/bahan",
  "/resep",
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
    isActive ? "bg-orange-600 text-white" : "text-stone-300 hover:bg-stone-800 hover:text-white"
  }`;

export function Layout() {
  const { auth, logout } = useAuth();
  const { cabang, branchId, setBranchId, divisi } = useBranch();
  // Badge stok/penerimaan mengikuti "cabang data" (dari Kantor = cabang yang
  // sedang dikelola, sama dengan isi halaman Stok/Penerimaan).
  const { query: dataQuery, dariKantor } = useCabangData();
  const { isPro } = useCompanyMode();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const roleGuard = auth?.user.role;
  const manajemenGuard = roleGuard === "owner" || roleGuard === "admin";
  // HRD = personalia: server menolaknya di luar karyawan/absen/cuti/kebersihan
  // (`penjagaHrd`), jadi lencana stok/penerimaan/pesanan tak ditembakkan.
  const hrdGuard = roleGuard === "hrd";
  // Finance (keuangan, 2026-12-02): server membukakan beranda, laporan,
  // stok (baca), pembelian, perlengkapan beli, bahan — lencana di luar itu
  // (pesanan, meja, produksi, pengajuan, kebersihan) tak ditembakkan.
  const financeGuard = roleGuard === "finance";
  // Bunyi + spanduk pesanan QR meja (2026-12-14) — hanya kasir: server
  // menolak `GET /pesan-meja-staf` untuk peran lain.
  const pesananQr = useBunyiPesananQr(roleGuard === "cashier" && !auth?.user.is_super_admin, dataQuery);
  const [qrDitutup, setQrDitutup] = useState<ReadonlySet<string>>(new Set());
  const qrTerkunciSaatTekan = useRef(false);
  // Jendela antrean QR di Kasir sedang terbuka → kartunya tak perlu lagi.
  const jendelaQrTerbuka =
    location.pathname === "/kasir" && new URLSearchParams(location.search).get("qr") === "1";
  const qrTampil = pesananQr.menunggu.some((o) => !qrDitutup.has(o.id)) && !jendelaQrTerbuka;
  const qrDiciutkan = !qrTampil && pesananQr.menunggu.length > 0 && !jendelaQrTerbuka;
  // Divisi store/CK membatasi halaman: tautan lama/bookmark di luar divisi
  // dialihkan ke beranda divisinya (store → Beranda, CK → Produksi).
  useEffect(() => {
    if (!manajemenGuard || !divisi || divisi === "kantor") return;
    const daftar = divisi === "store" ? BOLEH_STORE : BOLEH_CK;
    const ok =
      daftar.some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`)) &&
      // perencanaan pengadaan (buat faktur produksi/beli) = urusan Kantor/CK,
      // meski path-nya berawalan /stok
      !(divisi === "store" && location.pathname === "/stok/tambah-dari-menu");
    if (!ok) navigate(divisi === "store" ? "/dashboard" : "/produksi", { replace: true });
  }, [divisi, manajemenGuard, location.pathname, navigate]);

  // Jumlah kiriman pembelian yang menunggu diterima → badge di nav "Penerimaan
  // Barang". Pakai ulang GET /penerimaan (key sama dgn PenerimaanPage → cache
  // dedup + auto-update saat kasir terima/tolak). Non-aktif utk super admin
  // (tanpa company). Segarkan berkala karena barang bisa datang kapan saja.
  const { data: pen, error: penGagal } = useQuery({
    queryKey: ["penerimaan", dataQuery],
    queryFn: () => api<{ rows: { status: string }[] }>(`/penerimaan${dataQuery}`),
    enabled: !!auth && !auth.user.is_super_admin && !hrdGuard,
    refetchInterval: 60_000,
  });
  const kirimanMenunggu = pen?.rows.filter((r) => r.status === "menunggu").length ?? 0;

  // Jumlah bahan menipis/habis → badge di nav "Stok". Pakai ulang GET /stok
  // (key sama dgn StokPage → cache dedup). Merah bila ada yang habis, kuning
  // bila hanya menipis.
  const { data: stok, error: stokGagal } = useQuery({
    queryKey: ["stok", dataQuery],
    queryFn: () => api<StokRowDto[]>(`/stok${dataQuery}`),
    enabled: !!auth && !auth.user.is_super_admin && !hrdGuard,
    refetchInterval: 120_000,
  });
  // lencana ulasan buruk (merah) di menu Laporan — lihat `badgeMerahUlasan`
  const ulasanBuruk = useUlasanBuruk();
  const stokKritis = stok?.filter((r) => r.status !== "aman").length ?? 0;
  const adaHabis = stok?.some((r) => r.status === "habis") ?? false;

  // Badge "belum selesai" utk pengadaan (beli & produksi) di nav Central Kitchen
  // — notifikasi bagi tim CK & manajemen: faktur yang masih rencana/dikerjakan/
  // menunggu (belum masuk stok). Aktif hanya bila menu pengadaan tampil.
  const lihatPengadaan =
    !!auth &&
    !auth.user.is_super_admin &&
    ((roleGuard === "tim" &&
      cabang.find((b) => b.id === auth.user.branch_id)?.tipe === "central_kitchen") ||
      roleGuard === "kitchen" ||
      roleGuard === "bar" ||
      (manajemenGuard && divisi !== "store"));
  /**
   * Badge BELI hanya untuk peran yang boleh membaca `/pembelian` di server
   * (owner/admin, tim CK). Kitchen & bar boleh `/produksi` (produksi lokal
   * divisinya) tapi BUKAN `/pembelian` — dan nav mereka memang tak punya
   * tautan Beli Bahan. Sampai 2026-09-02 `lihatPengadaan` menyalakan KEDUA
   * badge untuk mereka: tiap muat halaman + tiap 60 detik satu tembakan
   * `GET /pembelian` yang pasti 403 — 211 kali dalam 7 hari di log galat
   * production, semuanya akun kitchen/bar, untuk lencana yang tak pernah
   * dirender. Klien yang menembak pintu yang ia tahu tertutup adalah derau di
   * log yang menutupi galat sungguhan.
   */
  const lihatBeli =
    (lihatPengadaan && roleGuard !== "kitchen" && roleGuard !== "bar") ||
    (financeGuard && !!auth && !auth.user.is_super_admin);
  // Cakupan badge = cakupan HALAMAN pengadaan (TambahStokPage): dari Kantor =
  // SELURUH cabang (branch_id=all), selain itu cabang datanya. Sebelumnya badge
  // memakai slot data "store" (useCabangData tanpa fokus) — faktur di Central
  // Kitchen tak terhitung → notif "belum selesai" hilang walau sebenarnya ada.
  const scopePengadaan = dariKantor ? "?branch_id=all" : dataQuery;
  /*
   * `per_page=1` karena yang dibutuhkan hanya `ringkas` — persis alasan yang
   * sudah ditulis untuk lencana Beli Perlengkapan di bawah, dan yang berlaku
   * di sini sejak rute ini pun berhalaman.
   *
   * Bentuk sebelumnya meminta `per_page=500` lalu MENGHITUNG SENDIRI dari
   * `rows`, dan itu salah dua kali. Pertama, servernya MEMBATASI per_page di
   * 200 — terukur 2026-09-12: diminta 500, dilayani 200 — jadi permintaan
   * "jangan potong" itu ditolak diam-diam, dan `per_page` yang mengabarkannya
   * tak pernah ada bagi berkas ini karena tipenya ditulis tangan. Kedua,
   * hitungan dari halaman memang bergantung pada halaman: pada DB gerbang yang
   * sama lencananya berbunyi 36 saat `per_page=500`, 10 saat `per_page=10`,
   * dan 1 saat `per_page=1` — sementara `ringkas.harus_dikerjakan.faktur`
   * tetap 36. Perusahaan dengan lebih dari 200 faktur karena itu melihat
   * lencana yang diam-diam berhenti bertambah.
   */
  const qsPengadaan = `${scopePengadaan}${scopePengadaan ? "&" : "?"}per_page=1`;
  const { data: prodNav, error: prodGagal } = useQuery({
    queryKey: ["produksi-nav", scopePengadaan],
    queryFn: () => api<StokMasukPage>(`/produksi${qsPengadaan}`),
    enabled: lihatPengadaan,
    refetchInterval: 60_000,
  });
  const { data: beliNav, error: beliGagal } = useQuery({
    queryKey: ["pembelian-nav", scopePengadaan],
    queryFn: () => api<StokMasukPage>(`/pembelian${qsPengadaan}`),
    enabled: lihatBeli,
    refetchInterval: 60_000,
  });
  /*
    ANGKANYA DARI SERVER, dan aturannya tetap satu rumah.
    `ringkas.harus_dikerjakan.faktur` dihitung `COUNT(*) FILTER (WHERE
    bool_or(belum))` atas SELURUH populasi tersaring — definisi yang sama
    persis dengan `new Set(rows.filter(barisBelumSelesai).map(faktur_id)).size`
    yang dulu berdiri di sini, dan predikatnya kini dirakit dari
    `TAHAP_BELUM_SELESAI` alih-alih diketik ulang sebagai literal SQL.
    Bedanya cuma satu, dan itu yang penting: ia tak bergantung pada halaman.
  */
  const produksiBelum = prodNav?.ringkas.harus_dikerjakan.faktur ?? 0;
  const beliBelum = beliNav?.ringkas.harus_dikerjakan.faktur ?? 0;
  // Faktur BELI PERLENGKAPAN yang masih aktif (menunggu dibeli / diproses) →
  // badge di nav "Beli Perlengkapan" — notifikasi yang sama dgn Beli Bahan Baku.
  /*
   * ANGKANYA DARI SERVER (`ringkas.butuh_aksi`), bukan dijumlahkan di sini.
   *
   * Bentuk lamanya menarik daftar fakturnya lalu menyaring sendiri — dan itu
   * salah dua kali sejak rutenya berhalaman (2026-09-04). Pertama, balasannya
   * kini OBJEK: `(bpNav ?? []).filter` melempar, dan karena lencana ini hidup
   * di Layout, yang runtuh BUKAN halaman perlengkapan melainkan SETIAP
   * halaman aplikasi. Kedua — dan ini sudah salah sebelum putaran itu —
   * penyaringnya cuma melihat daftar yang dipotong 200 baris, jadi lencananya
   * diam-diam berhenti bertambah pada perusahaan yang riwayatnya panjang.
   *
   * `per_page=1` karena yang dibutuhkan hanya `ringkas`: satu faktur cukup
   * untuk membawanya, dan `ringkas` dihitung atas SELURUH populasi.
   */
  const { data: bpNav, error: bpGagal } = useQuery({
    queryKey: ["perlengkapan-beli", "lencana"],
    queryFn: () => api<BeliPerlengkapanDaftar>("/perlengkapan/beli?per_page=1"),
    enabled:
      !!auth && !auth.user.is_super_admin && (manajemenGuard || financeGuard) && divisi !== "store",
    refetchInterval: 60_000,
  });
  const perlengkapanBelum = bpNav?.ringkas.butuh_aksi ?? 0;
  // Pengajuan cuti/libur yang menunggu ACC → badge di nav "Rekap Absen".
  // Hanya manajemen yang memutuskan, jadi hanya mereka yang perlu di-query.
  const { data: pengajuanNav, error: pengajuanGagal } = useQuery({
    queryKey: ["pengajuan", "menunggu"],
    queryFn: () => api<PengajuanRow[]>("/pengajuan?status=menunggu"),
    enabled: !!auth && !auth.user.is_super_admin && (manajemenGuard || hrdGuard),
    refetchInterval: 60_000,
  });
  const pengajuanMenunggu = (pengajuanNav ?? []).length;

  // Ringkasan kebersihan hari ini — endpoint ringan khusus badge (bukan /rekap
  // yang memuat sebulan penuh), jadi aman di-poll tiap menit.
  const { data: kebersihanNav, error: kebersihanGagal } = useQuery({
    queryKey: ["kebersihan-ringkas"],
    queryFn: () => api<{ tanggal: string; total: number; kotor: number }>("/kebersihan/ringkas"),
    enabled: !!auth && !auth.user.is_super_admin && (manajemenGuard || hrdGuard),
    refetchInterval: 60_000,
  });
  const kebersihanKotor = kebersihanNav?.kotor ?? 0;

  // Pesanan yang masih dikerjakan → badge di nav "Pesanan Masuk". Kunci & URL
  // dibuat PERSIS sama dengan PesananPage supaya keduanya berbagi satu cache:
  // badge turun seketika saat dapur menandai selesai, tanpa permintaan kedua.
  const hariIniPesanan = hariIniWIB();
  const qsPesanan = `${dataQuery ? `${dataQuery}&` : "?"}tanggal=${hariIniPesanan}`;
  // Cakupan = cakupan tautannya: lantai toko saja, bukan Central Kitchen.
  const lihatPesanan =
    !!auth &&
    !auth.user.is_super_admin &&
    !hrdGuard &&
    !financeGuard &&
    divisi !== "central_kitchen" &&
    !(roleGuard === "tim" &&
      cabang.find((b) => b.id === auth.user.branch_id)?.tipe === "central_kitchen");
  const { data: pesananNav, error: pesananGagal } = useQuery({
    queryKey: ["pesanan", dataQuery, hariIniPesanan],
    queryFn: () => api<{ status: string }[]>(`/pesanan${qsPesanan}`),
    enabled: lihatPesanan,
    refetchInterval: 30_000,
  });
  const pesananDikerjakan = (pesananNav ?? []).filter((r) => r.status === "dikerjakan").length;

  // Meja yang sedang dipakai tamu → badge di nav "Meja". Kunci & URL sama
  // persis dengan halaman Meja + modal Pilih Meja kasir, jadi ketiganya berbagi
  // satu cache dan badge turun seketika begitu meja dibereskan.
  const { data: mejaNav, error: mejaGagal } = useQuery({
    queryKey: ["meja-status", dataQuery],
    queryFn: () => api<{ status: string }[]>(`/meja/status${dataQuery}`),
    enabled: lihatPesanan,
    refetchInterval: 30_000,
  });
  const mejaTerisi = (mejaNav ?? []).filter((r) => r.status === "isi").length;

  /**
   * Selisih kas yang menunggu keputusan — lencana "Operasional Cabang".
   *
   * Syaratnya SAMA PERSIS dengan syarat render tautannya di bawah
   * (`isManajemen && penuh`), dan itu bukan pengulangan yang bisa dibuang:
   * `74b9165` lahir dari lencana yang menembak pintu yang ia tahu tertutup —
   * 211 galat 403 dalam 7 hari untuk lencana yang tak pernah dirender. Nilainya
   * dihitung di sini, di atas `if (!auth) return null`, karena hook tak boleh
   * dipanggil sesudah return awal.
   *
   * `/shift/*` digerbang owner/admin/kasir di server; kasir tak pernah melihat
   * tautan ini, jadi tanpa `manajemenGuard` lencananya akan menembak untuk
   * peran yang tak punya layarnya.
   */
  const penuhGuard = !divisi || divisi === "kantor";
  const lihatSelisih = !!auth && !auth.user.is_super_admin && manajemenGuard && penuhGuard;
  const { data: selisihNav, error: selisihGagal } = useQuery({
    queryKey: ["shift-selisih", "ringkas"],
    queryFn: () => api<RingkasSelisihDto>("/shift/selisih/ringkas"),
    enabled: lihatSelisih,
    refetchInterval: 60_000,
  });

  if (!auth) return null;

  const role = auth.user.role;
  const isSuperAdmin = auth.user.is_super_admin;
  const isManajemen = role === "owner" || role === "admin";
  // Transaksi POS (Kasir + Tutup Kasir) HANYA peran kasir.
  const isKasir = role === "cashier";
  const adaKantor = cabang.some((b) => b.is_active && b.tipe === "kantor");
  // Satu perusahaan, beda divisi: menu sidebar mengikuti jenis lokasi terpilih.
  const dStore = divisi === "store";
  const dCk = divisi === "central_kitchen";
  const penuh = !divisi || divisi === "kantor";
  // Kantor di mode Pro tak berjualan: Meja dan Printer milik toko (laporan uji
  // 31 Okt 2026); Pesanan Masuk tetap tampil untuk dipantau owner/admin.
  // Mode Lite tetap menampilkannya — di sana
  // satu-satunya lokasi ADALAH tokonya.
  const kantorPro = isPro && divisi === "kantor";
  // Tim: cek stok, lihat menu, profil, penerimaan barang, riwayat transaksi.
  // Karyawan (tim) di CENTRAL KITCHEN menunya beda: profil, produksi bahan
  // baku, beli bahan baku, dan bahan baku.
  const isTim = role === "tim";
  const timDiCk =
    isTim &&
    cabang.find((b) => b.id === auth.user.branch_id)?.tipe === "central_kitchen";
  // Kitchen (dapur cabang store): menu tim-store + Produksi lokal.
  // Bar: persis kitchen, divisi produksi berbeda (resep divisi bar).
  const isKitchen = role === "kitchen";
  const isBar = role === "bar";
  const namaPerusahaan = auth.company?.nama ?? "Terakasir";
  const subJudul = isSuperAdmin
    ? "Platform Super Admin"
    : `${auth.user.nama} · ${
        role === "owner"
          ? "Owner"
          : role === "admin"
            ? "Admin"
            : role === "tim"
              ? "Tim"
              : role === "kitchen"
                ? "Kitchen"
                : role === "bar"
                  ? "Bar"
                  : role === "hrd"
                    ? "HRD"
                    : role === "finance"
                      ? "Finance"
                      : "Kasir"
      }`;
  // tutup drawer setelah navigasi/aksi di layar mobile
  const tutup = () => setMenuOpen(false);

  /**
   * Badge notifikasi oranye — dan tanda GAGAL yang bukan angka.
   *
   * `badgeOranye(n)` dulu merender `null` saat `n <= 0`, sementara tiap lencana
   * meruntuhkan kegagalan jadi nol (`(pengajuanNav ?? []).length`,
   * `kebersihanNav?.kotor ?? 0`, `hitungBelum(prodNav?.rows)`). Jadi permintaan
   * yang GAGAL terlihat persis seperti "tidak ada yang menunggu" — di komponen
   * yang tampil di SETIAP layar, dengan `refetchInterval` 30–60 detik.
   *
   * Terukur di peramban sungguhan (2026-08-27, satu pengajuan menunggu):
   *   jaringan sehat → lencana "1"
   *   `/pengajuan?status=menunggu` dibalas 500 → lencana LENYAP, dan tak ada
   *   satu pun kalimat di layar yang menyebutkan kegagalan itu.
   *
   * Yang dipasang SENGAJA bukan angka: "0" saat gagal justru memperkuat
   * kebohongan yang sedang diperbaiki. Tandanya abu-abu (bukan oranye) supaya
   * tak terbaca sebagai pekerjaan yang menunggu, dan judulnya menjelaskan.
   */
  const badgeOranye = (n: number, gagal?: unknown, uji?: string) => {
    if (gagal) {
      return (
        <span
          data-testid={uji}
          title="Gagal memuat — jumlahnya belum tentu nol"
          aria-label="gagal memuat"
          className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-stone-400 px-1 text-xs font-bold text-white"
        >
          !
        </span>
      );
    }
    return n > 0 ? (
      <span
        data-testid={uji}
        className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-orange-500 px-1 text-xs font-bold text-white"
      >
        {n}
      </span>
    ) : null;
  };
  // Tautan berlencana. `linkClass` sendiri sudah flex (ikon + teks); nama ini
  // dipertahankan sebagai penanda "tautan ini memuat lencana" (lihat uji lencana-selisih).
  const navFlex = linkClass;
  // Ulasan 1–2 bintang yang belum ditindaklanjuti → lencana MERAH di Laporan
  // (merah, bukan oranye: keluhan pelanggan, bukan pekerjaan rutin).
  const badgeMerahUlasan = ulasanBuruk.gagal ? badgeOranye(0, ulasanBuruk.gagal, "nav-lencana-ulasan") : ulasanBuruk.jumlah > 0 ? (
    <span
      data-testid="nav-lencana-ulasan"
      title="Ulasan buruk belum ditindaklanjuti"
      className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white"
    >
      {ulasanBuruk.jumlah}
    </span>
  ) : null;

  /**
   * Absen, laporan kebersihan, dan profil: urusan DIRI SENDIRI, sama untuk
   * semua peran. Dulu tiga tautan ini berdiri di tengah daftar, di antara
   * Laporan dan Pesanan Masuk. Letaknya ditentukan pemakainya: karyawan lantai
   * absen tiap hari (atas, terbuka); owner/admin jarang (bawah, terlipat).
   * Ketiga rutenya terdaftar di BOLEH_STORE & BOLEH_CK.
   */
  const grupSaya = (
    <NavGrup id="saya" judul="Absen & Profil" awalBuka={!isManajemen}>
      {/* Absen sendiri via tombol (swafoto + radius GPS); admin/kasir juga
          jadi stasiun pindai. */}
      <NavLink to="/absen" className={linkClass}>
        <Ikon i={UserCheck} />
        Absen
      </NavLink>
      <NavLink to="/kebersihan" className={linkClass}>
        <Ikon i={BrushCleaning} />
        Laporan Kebersihan
      </NavLink>
      <NavLink to="/profil" className={linkClass}>
        <Ikon i={UserRound} />
        Profil Saya
      </NavLink>
    </NavGrup>
  );

  // Konten adalah AREA SCROLL TERSENDIRI (terpisah dari sidebar) — tiap
  // pindah halaman, mulai lagi dari paling atas (klik menu bawah sidebar
  // tidak mewarisi posisi scroll halaman sebelumnya).
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    mainRef.current?.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-stone-100 md:flex-row print:h-auto print:overflow-visible">
      {/* Bilah atas — hanya mobile */}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-stone-200 bg-white px-4 py-3 md:hidden print:hidden">
        <button
          onClick={() => setMenuOpen(true)}
          aria-label="Buka menu"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-stone-700 hover:bg-stone-100"
        >
          <Ikon i={Menu} className="text-2xl" />
        </button>
        <Logo className="h-9 w-9 shrink-0" />
        <div className="min-w-0">
          <div className="truncate text-base font-bold text-stone-800">{namaPerusahaan}</div>
          <div className="truncate text-xs text-stone-500">{subJudul}</div>
        </div>
      </header>

      {/* Backdrop saat drawer terbuka (mobile) */}
      {menuOpen && (
        <div
          onClick={tutup}
          aria-hidden
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
        />
      )}

      {/* Sidebar: drawer di mobile (fixed + geser), statis di desktop.
          overflow-y-auto = scroll sidebar TERPISAH dari scroll konten. */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 max-w-[82%] transform flex-col overflow-y-auto bg-stone-900 p-4 transition-transform duration-200 ease-out md:static md:z-auto md:h-full md:w-56 md:max-w-none md:shrink-0 md:translate-x-0 md:transition-none print:hidden ${
          menuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="mb-6 flex items-start justify-between gap-2 px-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <Logo className="h-10 w-10 shrink-0" />
            <div className="min-w-0">
              <div className="truncate text-xl font-bold text-white">{namaPerusahaan}</div>
              <div className="truncate text-xs text-stone-400">{subJudul}</div>
            </div>
          </div>
          {/* Tombol tutup — hanya mobile */}
          <button
            onClick={tutup}
            aria-label="Tutup menu"
            className="-mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-800 hover:text-white md:hidden"
          >
            <Ikon i={X} className="text-xl" />
          </button>
        </div>

        {/* Pemilih lokasi = HANYA owner (bebas roaming). Admin terkunci di
            Kantor: hanya owner yang boleh mengganti lokasi ke cabang/CK. */}
        {!isSuperAdmin && role === "owner" && isPro && cabang.length > 0 && (
          <select
            value={branchId ?? ""}
            onChange={(e) => setBranchId(e.target.value)}
            className="mb-4 w-full rounded-lg border border-stone-700 bg-stone-800 px-2 py-1.5 text-sm text-white"
            aria-label="Pilih cabang"
          >
            {cabang
              .filter((b) => b.is_active)
              .sort((a, b) => URUTAN_TIPE[a.tipe] - URUTAN_TIPE[b.tipe])
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {labelCabang(b)}
                </option>
              ))}
          </select>
        )}
        {/* Admin di-pin ke Kantor (pusat) — tampilkan sebagai label statis. */}
        {!isSuperAdmin && (role === "admin" || role === "finance") && isPro && adaKantor && (
          <div className="mb-4 rounded-lg bg-stone-800 px-3 py-2 text-xs text-stone-300">
            Lokasi: <span className="font-semibold text-white">Kantor</span>
          </div>
        )}
        {!isSuperAdmin && (role === "cashier" || isTim || isKitchen || isBar) && auth.branch && (
          <div className="mb-4 rounded-lg bg-stone-800 px-3 py-2 text-xs text-stone-300">
            Cabang: <span className="font-semibold text-white">{auth.branch.nama}</span>
          </div>
        )}

        <nav className="flex flex-1 flex-col gap-1" onClick={tutup}>
          {isSuperAdmin ? (
            <>
              <NavLink to="/superadmin" end className={linkClass}>
                <Ikon i={Building2} />
                Tenant
              </NavLink>
              <NavLink to="/superadmin/sistem" className={linkClass}>
                <Ikon i={Database} />
                Sistem &amp; Migrasi
              </NavLink>
              <NavLink to="/superadmin/backup" className={linkClass}>
                <Ikon i={HardDriveDownload} />
                Backup Database
              </NavLink>
              <NavLink to="/superadmin/error-log" className={linkClass}>
                <Ikon i={TriangleAlert} />
                Log Galat
              </NavLink>
              <NavLink to="/superadmin/uat-login" className={linkClass}>
                <Ikon i={KeyRound} />
                Tautan Login UAT
              </NavLink>
              <NavLink to="/superadmin/email" end className={linkClass}>
                <Ikon i={Mail} />
                Pengaturan Email
              </NavLink>
              {/*
                SUB-ITEM pertama di sidebar ini. Riwayat kirim email dulu ada
                di halaman Sistem & Migrasi dan pemilik repo mencarinya di Log
                Galat — ia berurusan dengan email, jadi rumahnya di bawah
                Pengaturan Email. `end` di induknya supaya keduanya tak
                menyala bersamaan.
              */}
              <NavLink
                to="/superadmin/email/riwayat"
                className={({ isActive }) => `${linkClass({ isActive })} ml-4 text-sm`}
              >
                ↳ Riwayat kirim email
              </NavLink>
              <NavLink to="/superadmin/password" className={linkClass}>
                <Ikon i={Lock} />
                Ganti Password
              </NavLink>
            </>
          ) : role === "finance" ? (
            <>
              {/* FINANCE (keuangan, mode Pro; 2026-12-02): cermin daftar izin
                  `penjagaFinance` di server dan blok rute finance di App.tsx. */}
              <NavLink to="/dashboard" className={linkClass}>
                <Ikon i={House} />
                Beranda
              </NavLink>
              <NavLink to="/laporan" className={navFlex}>
                <Ikon i={ChartColumn} />
                <span>Laporan</span>
                {badgeMerahUlasan}
              </NavLink>
              <NavLink to="/profil" className={linkClass}>
                <Ikon i={UserRound} />
                Profil Saya
              </NavLink>
              <NavLink to="/kasir/riwayat" className={linkClass}>
                <Ikon i={History} />
                Riwayat Transaksi
              </NavLink>
              <NavLink to="/stok" className={navFlex}>
                <Ikon i={Package} />
                <span>Stok</span>
                {stokGagal
                  ? badgeOranye(0, stokGagal, "nav-lencana-stok")
                  : badgeOranye(stokKritis, null, "nav-lencana-stok")}
              </NavLink>
              <NavLink to="/pembelian" className={navFlex}>
                <Ikon i={ShoppingCart} />
                <span>Beli Bahan Baku</span>
                {badgeOranye(beliBelum, beliGagal, "nav-lencana-beli")}
              </NavLink>
              <NavLink to="/perlengkapan/beli" className={navFlex}>
                <Ikon i={ShoppingBasket} />
                <span>Beli Perlengkapan</span>
                {badgeOranye(perlengkapanBelum, bpGagal, "nav-lencana-perlengkapan")}
              </NavLink>
              <NavLink to="/bahan" className={linkClass}>
                <Ikon i={Beef} />
                Bahan Baku
              </NavLink>
            </>
          ) : role === "hrd" ? (
            <>
              {/* HRD (personalia): karyawan, absen, cuti, kebersihan — tanpa
                  omzet/stok/menu. Cermin daftar izin `penjagaHrd` di server. */}
              <NavLink to="/rekap-absen" className={navFlex}>
                <Ikon i={CalendarCheck} />
                <span>Rekap Absen &amp; Cuti</span>
                {badgeOranye(pengajuanMenunggu, pengajuanGagal, "nav-lencana-pengajuan")}
              </NavLink>
              <NavLink to="/jadwal-kerja" className={linkClass}>
                <Ikon i={CalendarDays} />
                Jadwal Kerja
              </NavLink>
              <NavLink to="/pengaturan/karyawan" className={linkClass}>
                <Ikon i={Users} />
                Karyawan
              </NavLink>
              <NavLink to="/gaji" className={linkClass}>
                <Ikon i={Wallet} />
                Penggajian
              </NavLink>
              <NavLink to="/rekap-kebersihan" className={navFlex}>
                <Ikon i={Sparkles} />
                <span>Rekap Kebersihan</span>
                {kebersihanGagal
                  ? badgeOranye(0, kebersihanGagal, "nav-lencana-kebersihan")
                  : badgeOranye(kebersihanKotor, null, "nav-lencana-kebersihan")}
              </NavLink>
              <NavLink to="/absen" className={linkClass}>
                <Ikon i={UserCheck} />
                Absen
              </NavLink>
              <NavLink to="/kebersihan" className={linkClass}>
                <Ikon i={BrushCleaning} />
                Laporan Kebersihan
              </NavLink>
              <NavLink to="/profil" className={linkClass}>
                <Ikon i={UserRound} />
                Profil Saya
              </NavLink>
            </>
          ) : (
            <>
              {isManajemen && (
                <NavLink to="/dashboard" className={linkClass}>
                  <Ikon i={House} />
                  Beranda
                </NavLink>
              )}
              {/* Di lokasi toko owner/admin melihat menu versi karyawan toko —
                  Laporan, Menu & HPP, dan Pengaturan ada di lokasi Kantor.
                  Dulu tanpa petunjuk apa pun, jadi menu itu terasa "hilang"
                  (laporan uji 31 Okt 2026). */}
              {isManajemen && dStore && adaKantor && (
                <div
                  className="mx-1 my-2 rounded-lg bg-stone-800 px-3 py-2 text-xs text-stone-300"
                  data-testid="petunjuk-kantor"
                >
                  Laporan, Menu &amp; HPP, dan Pengaturan ada di lokasi <b>Kantor</b> — ganti lokasi di
                  atas.
                </div>
              )}
              {/* Laporan tepat di bawah Beranda (manajemen di Kantor). */}
              {isManajemen && penuh && (
                <NavLink to="/laporan" className={navFlex}>
                  <Ikon i={ChartColumn} />
                  <span>Laporan</span>
                  {badgeMerahUlasan}
                </NavLink>
              )}
              {/* Beranda ringkas peran TIM/KITCHEN/BAR (CK & toko): notifikasi + tugas hari ini */}
              {(isTim || isKitchen || isBar) && (
                <NavLink to="/beranda" className={linkClass}>
                  <Ikon i={House} />
                  Beranda
                </NavLink>
              )}
              {/* Karyawan lantai absen tiap hari → kelompoknya di atas dan
                  terbuka. Owner/admin: di paling bawah, terlipat. */}
              {!isManajemen && grupSaya}

              <NavGrup id="penjualan" judul="Penjualan">
                {/* Kasir (jual) & Tutup Kasir: HANYA peran kasir */}
                {isKasir && !dCk && (
                  <NavLink to="/kasir" className={linkClass}>
                    <Ikon i={Receipt} />
                    Kasir
                  </NavLink>
                )}
                {/* Papan Pesanan Masuk — layar kerja lantai toko: dapur/bar/tim
                    melihat pesanan kasir (termasuk yang belum dibayar) dan
                    menandainya selesai. Bukan urusan Central Kitchen. Owner &
                    admin ikut MEMANTAU (lihat saja), juga dari lokasi Kantor —
                    papannya punya pemilih toko (permintaan pemilik 2026-11-03). */}
                {!timDiCk && !dCk && (
                  <NavLink to="/pesanan" className={navFlex}>
                    <Ikon i={ConciergeBell} />
                    <span>Pesanan Masuk</span>
                    {badgeOranye(pesananDikerjakan, pesananGagal, "nav-lencana-pesanan")}
                  </NavLink>
                )}
                {/* Riwayat Transaksi tetap bisa dipantau owner/admin (bukan tim CK) */}
                {!timDiCk && !dCk && (
                  <NavLink to="/kasir/riwayat" className={linkClass}>
                    <Ikon i={History} />
                    Riwayat Transaksi
                  </NavLink>
                )}
                {isKasir && !dCk && (
                  <NavLink to="/kasir/tutup" className={linkClass}>
                    <Ikon i={Calculator} />
                    Tutup Kasir
                  </NavLink>
                )}
                {isKasir && !dCk && (
                  <NavLink to="/piutang" className={linkClass}>
                    <Ikon i={NotebookPen} />
                    Piutang Member
                  </NavLink>
                )}
                {isKasir && !dCk && (
                  <NavLink to="/reservasi" className={linkClass}>
                    <Ikon i={CalendarClock} />
                    Reservasi
                  </NavLink>
                )}
                {!timDiCk && !dCk && (
                  <NavLink to="/menu/lihat" className={linkClass}>
                    <Ikon i={Utensils} />
                    Lihat Menu
                  </NavLink>
                )}
                {/* Meja: SELURUH peran cabang — waiter (tim), dapur, bar, dan
                    kasir sama-sama perlu tahu meja mana yang kosong. Syaratnya
                    disalin dari Papan Pesanan (`!timDiCk && !dCk`), BUKAN dari
                    syarat Meja yang lama: setiap cabang baru — termasuk Central
                    Kitchen — disemai meja bawaan, jadi tanpa `!timDiCk` tim CK
                    akan menata denah dapur yang tak pernah dilihat siapa pun. */}
                {!timDiCk && !dCk && !kantorPro && (
                  <NavLink to="/pengaturan/meja" className={navFlex}>
                    <Ikon i={Armchair} />
                    <span>Meja</span>
                    {badgeOranye(mejaTerisi, mejaGagal, "nav-lencana-meja")}
                  </NavLink>
                )}
                {!isTim && !isKitchen && !isBar && !dCk && !kantorPro && (
                  <NavLink to="/pengaturan/printer" className={linkClass}>
                    <Ikon i={Printer} />
                    Printer
                  </NavLink>
                )}
                {isManajemen && penuh && (
                  <NavLink to="/operasional" className={navFlex}>
                    <Ikon i={Clock} />
                    <span>Operasional Cabang</span>
                    {badgeOranye(selisihNav?.menunggu ?? 0, selisihGagal, "nav-lencana-selisih")}
                  </NavLink>
                )}
                {isManajemen && penuh && (
                  <NavLink to="/member" className={linkClass}>
                    <Ikon i={IdCard} />
                    Member
                  </NavLink>
                )}
                {isManajemen && penuh && (
                  <NavLink to="/piutang" className={linkClass}>
                    <Ikon i={NotebookPen} />
                    Piutang Member
                  </NavLink>
                )}
                {isManajemen && penuh && (
                  <NavLink to="/reservasi" className={linkClass}>
                    <Ikon i={CalendarClock} />
                    Reservasi
                  </NavLink>
                )}
              </NavGrup>

              <NavGrup
                id="stok"
                judul={isManajemen || timDiCk ? "Stok & Belanja" : isKitchen || isBar ? "Stok & Produksi" : "Stok"}
              >
                {/* Menu STOK hanya di KANTOR (owner/admin). Di cabang & CK, staf
                    langsung diberi tautan Stock Opname + Riwayat — tugas mereka
                    memang menghitung stok, bukan mengelola halaman Stok. */}
                {isManajemen && penuh ? (
                  <NavLink to="/stok" className={navFlex}>
                    <Ikon i={Package} />
                    <span>Stok</span>
                    {stokGagal
                      ? badgeOranye(0, stokGagal, "nav-lencana-stok")
                      : stokKritis > 0 && (
                          <span
                            data-testid="nav-lencana-stok"
                            className={`ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-xs font-bold text-white ${adaHabis ? "bg-red-600" : "bg-amber-500"}`}
                            title={adaHabis ? "Ada bahan habis" : "Ada bahan menipis"}
                          >
                            {stokKritis}
                          </span>
                        )}
                  </NavLink>
                ) : (
                  <>
                    {/* Cek harian (sesuai/tidak, tanpa jumlah) — dikerjakan saat
                        closing; opname jumlah di bawahnya mingguan. */}
                    <NavLink to="/stok/cek-harian" className={linkClass}>
                      <Ikon i={ListChecks} />
                      SO Harian (cek cepat)
                    </NavLink>
                    <NavLink to="/stok/opname" className={linkClass}>
                      <Ikon i={ClipboardList} />
                      SO Mingguan (hitung semua)
                    </NavLink>
                    <NavLink to="/stok/opname-perlengkapan" className={linkClass}>
                      <Ikon i={ClipboardCheck} />
                      SO Perlengkapan
                    </NavLink>
                    <NavLink to="/stok/opname/riwayat" className={linkClass}>
                      <Ikon i={FileClock} />
                      Riwayat SO
                    </NavLink>
                  </>
                )}
                {!timDiCk && (
                  <NavLink to="/penerimaan" className={navFlex}>
                    <Ikon i={PackageCheck} />
                    <span>Penerimaan Barang</span>
                    {penGagal ? (
                      badgeOranye(0, penGagal, "nav-lencana-penerimaan")
                    ) : kirimanMenunggu > 0 && (
                      <span
                        data-testid="nav-lencana-penerimaan"
                        className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white"
                      >
                        {kirimanMenunggu}
                      </span>
                    )}
                  </NavLink>
                )}
                {/* Produksi: tim Central Kitchen dan manajemen (Kantor/CK)
                    mengerjakan faktur produksi bahan baku; KITCHEN/BAR (divisi
                    produksi cabang store) produksi lokal — hasilnya masuk stok
                    cabangnya sendiri. */}
                {(timDiCk || isKitchen || isBar || (isManajemen && (penuh || dCk))) && (
                  <NavLink to="/produksi" className={navFlex}>
                    <Ikon i={Factory} />
                    <span>{isKitchen || isBar ? "Produksi" : "Produksi Bahan Baku"}</span>
                    {badgeOranye(produksiBelum, prodGagal, "nav-lencana-produksi")}
                  </NavLink>
                )}
                {(timDiCk || (isManajemen && (penuh || dCk))) && (
                  <NavLink to="/pembelian" className={navFlex}>
                    <Ikon i={ShoppingCart} />
                    <span>Beli Bahan Baku</span>
                    {badgeOranye(beliBelum, beliGagal, "nav-lencana-beli")}
                  </NavLink>
                )}
                {isManajemen && (penuh || dCk) && (
                  <NavLink to="/perlengkapan/beli" className={navFlex}>
                    <Ikon i={ShoppingBasket} />
                    <span>Beli Perlengkapan</span>
                    {badgeOranye(perlengkapanBelum, bpGagal, "nav-lencana-perlengkapan")}
                  </NavLink>
                )}
                {/* Transfer stok DI CABANG = pantauan saja: yang boleh mengirim
                    hanya Central Kitchen. Semua peran cabang (termasuk kasir dan
                    divisi kitchen/bar) tetap perlu melihatnya untuk tahu barang
                    apa yang sedang menuju ke sini. Dari Kantor/CK: pindahkan
                    stok READY antar lokasi. Mode Lite hanya satu lokasi — tak
                    ada tujuan transfer. */}
                {(timDiCk || (isPro && (isKasir || isTim || isKitchen || isBar || isManajemen))) && (
                  <NavLink to="/transfer-stok" className={linkClass}>
                    <Ikon i={ArrowLeftRight} />
                    Transfer Stok
                  </NavLink>
                )}
                {/* halaman "Tambah Stok dari Menu" diakses lewat tombol ➕ di
                    halaman Permintaan Stok (tidak lagi di sidebar).
                    Permintaan Stok = permintaan ke Central Kitchen: hanya Pro */}
                {isManajemen && penuh && isPro && (
                  <NavLink to="/permintaan-stok" className={linkClass}>
                    <Ikon i={ClipboardPlus} />
                    Permintaan Stok
                  </NavLink>
                )}
              </NavGrup>

              {/* Di Kantor daftarnya panjang → terlipat sampai dibutuhkan. Di
                  toko/CK isinya satu-tiga tautan kerja harian → terbuka. */}
              <NavGrup id="menu" judul="Menu & Bahan" awalBuka={!(isManajemen && penuh)}>
                {isManajemen && penuh && (
                  <NavLink to="/menu" className={linkClass}>
                    <Ikon i={Soup} />
                    Menu &amp; HPP
                  </NavLink>
                )}
                {(timDiCk || isKitchen || isBar || (isManajemen && (penuh || dCk))) && (
                  <NavLink to="/resep" className={linkClass}>
                    <Ikon i={ChefHat} />
                    Resep
                  </NavLink>
                )}
                {(timDiCk || (isManajemen && (penuh || dCk))) && (
                  <NavLink to="/bahan" className={linkClass}>
                    <Ikon i={Beef} />
                    Bahan Baku
                  </NavLink>
                )}
                {isManajemen && (penuh || dCk) && (
                  <NavLink to="/perlengkapan" className={linkClass}>
                    <Ikon i={Wrench} />
                    Perlengkapan
                  </NavLink>
                )}
              </NavGrup>

              {/* Semua isinya Kantor saja, jadi tak perlu didaftarkan di
                  BOLEH_STORE/BOLEH_CK. */}
              <NavGrup id="karyawan" judul="Karyawan" awalBuka={false}>
                {/* Rekap absen bulanan + ACC cuti/libur. */}
                {isManajemen && penuh && (
                  <NavLink to="/rekap-absen" className={navFlex}>
                    <Ikon i={CalendarCheck} />
                    <span>Rekap Absen</span>
                    {badgeOranye(pengajuanMenunggu, pengajuanGagal, "nav-lencana-pengajuan")}
                  </NavLink>
                )}
                {isManajemen && penuh && (
                  <NavLink to="/jadwal-kerja" className={linkClass}>
                    <Ikon i={CalendarDays} />
                    Jadwal Kerja
                  </NavLink>
                )}
                {/* Rekap kebersihan harian. Badge MERAH: laporan hari ini yang
                    memuat area belum bersih. */}
                {isManajemen && penuh && (
                  <NavLink to="/rekap-kebersihan" className={navFlex}>
                    <Ikon i={Sparkles} />
                    <span>Rekap Kebersihan</span>
                    {kebersihanGagal ? (
                      badgeOranye(0, kebersihanGagal, "nav-lencana-kebersihan")
                    ) : kebersihanKotor > 0 ? (
                      <span
                        data-testid="nav-lencana-kebersihan"
                        className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-500 px-1 text-xs font-bold text-white"
                      >
                        {kebersihanKotor}
                      </span>
                    ) : null}
                  </NavLink>
                )}
                {/* Penggajian — owner saja (admin tidak melihat angka gaji). */}
                {role === "owner" && penuh && (
                  <NavLink to="/gaji" className={linkClass}>
                    <Ikon i={Wallet} />
                    Penggajian
                  </NavLink>
                )}
                {isManajemen && penuh && (
                  <NavLink to="/pengaturan/karyawan" className={linkClass}>
                    <Ikon i={Users} />
                    Karyawan
                  </NavLink>
                )}
              </NavGrup>

              {/* Divisi store = menu kasir saja; Pengaturan hanya di Kantor (pusat). */}
              <NavGrup id="pengaturan" judul="Pengaturan" awalBuka={false}>
                {isManajemen && penuh && (
                  <>
                    <NavLink to="/pengaturan/perusahaan" className={linkClass}>
                      <Ikon i={Building} />
                      Perusahaan
                    </NavLink>
                    {/* Lite tetap butuh halaman ini: alamat & struk per cabang
                        (tambah cabang tetap khusus Pro) */}
                    <NavLink to="/pengaturan/cabang" className={linkClass}>
                      <Ikon i={MapPin} />
                      Cabang
                    </NavLink>
                    <NavLink to="/pengaturan/supplier" className={linkClass}>
                      <Ikon i={Truck} />
                      Supplier
                    </NavLink>
                    <NavLink to="/pengaturan/penyimpanan" className={linkClass}>
                      <Ikon i={Warehouse} />
                      Tempat Penyimpanan
                    </NavLink>
                    <NavLink to="/pengaturan/satuan" className={linkClass}>
                      <Ikon i={Ruler} />
                      Master Satuan
                    </NavLink>
                    <NavLink to="/sampah" className={linkClass}>
                      <Ikon i={Trash2} />
                      Tempat Sampah
                    </NavLink>
                  </>
                )}
                {role === "owner" && penuh && (
                  <NavLink to="/pengaturan/tera" className={linkClass}>
                    <Ikon i={Link2} />
                    Sambungan TeraKuntansi
                  </NavLink>
                )}
                {/* Faktur ZATCA: hanya perusahaan Arab Saudi, dan hanya pemilik
                    — sama dengan gerbang `/zatca/*` di server. */}
                {role === "owner" && penuh && auth.company?.negara === "SA" && (
                  <NavLink to="/pengaturan/zatca" className={linkClass}>
                    <Ikon i={ReceiptText} />
                    Faktur ZATCA
                  </NavLink>
                )}
              </NavGrup>

              {isManajemen && grupSaya}
            </>
          )}
        </nav>

        <button
          onClick={logout}
          className="mt-4 flex items-center justify-center gap-2 rounded-lg border border-stone-700 px-3 py-2 text-sm text-stone-300 hover:bg-stone-800"
        >
          <Ikon i={LogOut} />
          Keluar
        </button>
      </aside>

      <main
        ref={mainRef}
        className="min-w-0 flex-1 overflow-y-auto p-4 md:p-6 print:overflow-visible"
      >
        {auth?.user.is_tamu && (
          <div
            className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 print:hidden"
            data-testid="pita-tamu"
          >
            <Ikon i={FlaskConicalIcon} /> <b>Akun demo bersama</b> — silakan coba bebas. Data dikembalikan seperti semula setiap malam;
            undang karyawan, ganti password, dan pengaturan perusahaan tidak tersedia. PIN refund owner
            demo: <b>123456</b>.
          </div>
        )}
        {/* Kartu MELAYANG, bukan spanduk di alur halaman: layar Kasir membuka
            jendela "Pilih Meja" (z-50) yang menutupi apa pun di bawahnya, dan
            justru di layar itulah kasir paling lama berada. Bisa ditutup; muncul
            lagi begitu ada pesanan yang belum pernah ditutup. Konfirmasinya di
            layar Kasir (`?qr=1` membuka jendela antreannya), bukan di Pesanan
            Masuk — papan itu hanya memuat pesanan yang sudah diterima kasir. */}
        {/* Berkedip sampai pesanannya diterima/dibayar; klik di mana pun pada
            kartu = kasir sudah tahu → deringnya berhenti. */}
        {qrTampil && (
          <div
            role="alert"
            // Ketukan saat peramban belum mengizinkan suara hanya MEMBUKA
            // suaranya (dering baru terdengar sesudahnya) — belum "sudah tahu".
            onPointerDownCapture={() => {
              qrTerkunciSaatTekan.current = pesananQr.terkunci;
            }}
            onClick={() => {
              if (!qrTerkunciSaatTekan.current) pesananQr.akui();
            }}
            className="kedip-qr fixed inset-x-3 top-14 z-[70] flex flex-col gap-2 rounded-lg border-2 px-3 py-2 text-sm text-amber-900 shadow-lg md:left-auto md:right-4 md:w-96 print:hidden"
            data-testid="spanduk-pesanan-qr"
          >
            <div className="flex items-start justify-between gap-2">
              <b>
                <Ikon i={BellRing} />{" "}
                {pesananQr.menunggu.length === 1
                  ? `Pesanan QR baru · ${pesananQr.menunggu[0].meja}`
                  : `${pesananQr.menunggu.length} pesanan QR menunggu konfirmasi`}
              </b>
              <button
                type="button"
                aria-label="Tutup pemberitahuan pesanan QR"
                onClick={() => setQrDitutup(new Set(pesananQr.menunggu.map((o) => o.id)))}
                className="-m-1 p-1"
              >
                <Ikon i={X} />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {pesananQr.terkunci && (
                <button
                  type="button"
                  onClick={(e) => {
                    // Membuka suara BUKAN tanda kasir sudah tahu — deringnya
                    // justru baru terdengar sesudah ini.
                    e.stopPropagation();
                    pesananQr.bukaKunci();
                  }}
                  className="font-semibold underline"
                  data-testid="aktifkan-suara-qr"
                >
                  <Ikon i={VolumeX} /> Aktifkan suara
                </button>
              )}
              <NavLink to="/kasir?qr=1" className="font-semibold underline">
                Konfirmasi di Kasir
              </NavLink>
            </div>
          </div>
        )}
        {/* Kartu ditutup tapi pesanannya belum ditangani → tetap berkedip
            sebagai pil kecil, sampai diterima/dibayar/ditolak. */}
        {qrDiciutkan && (
          <NavLink
            to="/kasir?qr=1"
            onClick={pesananQr.akui}
            className="kedip-qr fixed right-3 top-14 z-[70] rounded-full border-2 px-3 py-1 text-sm font-semibold text-amber-900 shadow-lg print:hidden"
            data-testid="pil-pesanan-qr"
          >
            <Ikon i={BellRing} /> {pesananQr.menunggu.length} pesanan QR
          </NavLink>
        )}
        <Outlet />
      </main>
    </div>
  );
}
