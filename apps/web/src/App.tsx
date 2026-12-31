import { PesanMejaPage } from "./pages/publik/PesanMejaPage";
import { UlasanPage } from "./pages/publik/UlasanPage";
import { PesanTempatPage } from "./pages/publik/PesanTempatPage";
import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Spinner } from "./components/ui";
import { judulDokumen } from "./lib/judul-halaman";
import { useAuth } from "./context/AuthContext";
import { BranchProvider } from "./context/BranchContext";
import { PrinterProvider } from "./context/PrinterContext";
// Halaman publik & auth = jalur kritis / kecil → tetap eager (tanpa spinner).
import { LandingPage } from "./pages/publik/LandingPage";
import { PrivasiPage } from "./pages/publik/PrivasiPage";
import { SyaratPage } from "./pages/publik/SyaratPage";
import { KontakPage } from "./pages/publik/KontakPage";
import { BantuanPage } from "./pages/publik/BantuanPage";
import { TidakDitemukanPage } from "./pages/publik/TidakDitemukanPage";
import { ruteWebDikenal } from "@kakarut/shared";
import { LoginPage } from "./pages/LoginPage";
import { SignupPage } from "./pages/SignupPage";
import { OnboardingPage } from "./pages/OnboardingPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { VerifikasiEmailPage } from "./pages/VerifikasiEmailPage";
import { UatLoginLanding } from "./pages/UatLoginLanding";

// Halaman aplikasi (setelah login) di-LAZY-load per rute → tiap halaman jadi
// chunk terpisah, sehingga bundle awal jauh lebih kecil (library berat seperti
// Leaflet/peta, pemindai QR, dan parser CSV ikut dipecah ke chunk halamannya).
const PrinterPage = lazy(() => import("./pages/pengaturan/PrinterPage").then((m) => ({ default: m.PrinterPage })));
const AbsenPage = lazy(() => import("./pages/absen/AbsenPage").then((m) => ({ default: m.AbsenPage })));
const RekapAbsenPage = lazy(() => import("./pages/absen/RekapAbsenPage").then((m) => ({ default: m.RekapAbsenPage })));
const JadwalKerjaPage = lazy(() => import("./pages/jadwal/JadwalKerjaPage").then((m) => ({ default: m.JadwalKerjaPage })));
const LaporanKebersihanPage = lazy(() => import("./pages/kebersihan/LaporanKebersihanPage").then((m) => ({ default: m.LaporanKebersihanPage })));
const RekapKebersihanPage = lazy(() => import("./pages/kebersihan/RekapKebersihanPage").then((m) => ({ default: m.RekapKebersihanPage })));
const ProfilPage = lazy(() => import("./pages/profil/ProfilPage").then((m) => ({ default: m.ProfilPage })));
const BahanPage = lazy(() => import("./pages/bahan/BahanPage").then((m) => ({ default: m.BahanPage })));
const DetailBahanPage = lazy(() => import("./pages/bahan/DetailBahanPage").then((m) => ({ default: m.DetailBahanPage })));
const TambahBahanBakuPage = lazy(() => import("./pages/bahan/TambahBahanBakuPage").then((m) => ({ default: m.TambahBahanBakuPage })));
const UbahBahanBakuPage = lazy(() => import("./pages/bahan/UbahBahanBakuPage").then((m) => ({ default: m.UbahBahanBakuPage })));
const KasirPage = lazy(() => import("./pages/kasir/KasirPage").then((m) => ({ default: m.KasirPage })));
const RiwayatPage = lazy(() => import("./pages/kasir/RiwayatPage").then((m) => ({ default: m.RiwayatPage })));
const PesananPage = lazy(() => import("./pages/pesanan/PesananPage").then((m) => ({ default: m.PesananPage })));
const ShiftPage = lazy(() => import("./pages/kasir/ShiftPage").then((m) => ({ default: m.ShiftPage })));
const LaporanPage = lazy(() => import("./pages/laporan/LaporanPage").then((m) => ({ default: m.LaporanPage })));
const LaporanMenuLarisPage = lazy(() => import("./pages/laporan/LaporanMenuLarisPage").then((m) => ({ default: m.LaporanMenuLarisPage })));
const LaporanDurasiPesananPage = lazy(() => import("./pages/laporan/LaporanDurasiPesananPage").then((m) => ({ default: m.LaporanDurasiPesananPage })));
const LaporanSelisihPage = lazy(() => import("./pages/laporan/LaporanSelisihPage").then((m) => ({ default: m.LaporanSelisihPage })));
const LaporanUlasanPage = lazy(() => import("./pages/laporan/LaporanUlasanPage").then((m) => ({ default: m.LaporanUlasanPage })));
const LaporanDiskonPage = lazy(() => import("./pages/laporan/LaporanDiskonPage").then((m) => ({ default: m.LaporanDiskonPage })));
const TutupTokoPage = lazy(() => import("./pages/laporan/TutupTokoPage").then((m) => ({ default: m.TutupTokoPage })));
const LaporanVoidRefundPage = lazy(() => import("./pages/laporan/LaporanVoidRefundPage").then((m) => ({ default: m.LaporanVoidRefundPage })));
const LaporanPembelianPage = lazy(() => import("./pages/laporan/LaporanPembelianPage").then((m) => ({ default: m.LaporanPembelianPage })));
const LaporanLabaRugiPage = lazy(() => import("./pages/laporan/LaporanLabaRugiPage").then((m) => ({ default: m.LaporanLabaRugiPage })));
const BiayaPage = lazy(() => import("./pages/laporan/BiayaPage").then((m) => ({ default: m.BiayaPage })));
const DashboardPage = lazy(() => import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const SmtpPage = lazy(() => import("./pages/superadmin/SmtpPage").then((m) => ({ default: m.SmtpPage })));
const RiwayatEmailPage = lazy(() =>
  import("./pages/superadmin/RiwayatEmailPage").then((m) => ({ default: m.RiwayatEmailPage })),
);
const OperasionalPage = lazy(() => import("./pages/operasional/OperasionalPage").then((m) => ({ default: m.OperasionalPage })));
const TimBerandaPage = lazy(() => import("./pages/TimBerandaPage").then((m) => ({ default: m.TimBerandaPage })));
const MemberPage = lazy(() => import("./pages/member/MemberPage").then((m) => ({ default: m.MemberPage })));
const PiutangPage = lazy(() => import("./pages/member/PiutangPage").then((m) => ({ default: m.PiutangPage })));
const ReservasiPage = lazy(() => import("./pages/member/ReservasiPage").then((m) => ({ default: m.ReservasiPage })));
const LihatMenuPage = lazy(() => import("./pages/menu/LihatMenuPage").then((m) => ({ default: m.LihatMenuPage })));
const MenuFormPage = lazy(() => import("./pages/menu/MenuFormPage").then((m) => ({ default: m.MenuFormPage })));
const MenuListPage = lazy(() => import("./pages/menu/MenuListPage").then((m) => ({ default: m.MenuListPage })));
const AnalisisHargaPage = lazy(() => import("./pages/menu/AnalisisHargaPage").then((m) => ({ default: m.AnalisisHargaPage })));
const FakturFormPage = lazy(() => import("./pages/produksi/FakturFormPage").then((m) => ({ default: m.FakturFormPage })));
const FakturDetailPage = lazy(() => import("./pages/produksi/FakturDetailPage").then((m) => ({ default: m.FakturDetailPage })));
const PembelianPage = lazy(() => import("./pages/produksi/PembelianPage").then((m) => ({ default: m.PembelianPage })));
const PenerimaanPage = lazy(() => import("./pages/produksi/PenerimaanPage").then((m) => ({ default: m.PenerimaanPage })));
const ProduksiPage = lazy(() => import("./pages/produksi/ProduksiPage").then((m) => ({ default: m.ProduksiPage })));
const RekomendasiBeliPage = lazy(() => import("./pages/produksi/RekomendasiBeliPage").then((m) => ({ default: m.RekomendasiBeliPage })));
const TahapPage = lazy(() => import("./pages/produksi/TahapPage").then((m) => ({ default: m.TahapPage })));
const ResepPage = lazy(() => import("./pages/resep/ResepPage").then((m) => ({ default: m.ResepPage })));
const CabangPage = lazy(() => import("./pages/pengaturan/CabangPage").then((m) => ({ default: m.CabangPage })));
const KaryawanPage = lazy(() => import("./pages/pengaturan/KaryawanPage").then((m) => ({ default: m.KaryawanPage })));
const MejaPage = lazy(() => import("./pages/pengaturan/MejaPage").then((m) => ({ default: m.MejaPage })));
const SatuanPage = lazy(() => import("./pages/pengaturan/SatuanPage").then((m) => ({ default: m.SatuanPage })));
const PenyimpananPage = lazy(() => import("./pages/pengaturan/PenyimpananPage").then((m) => ({ default: m.PenyimpananPage })));
const PerusahaanPage = lazy(() => import("./pages/pengaturan/PerusahaanPage").then((m) => ({ default: m.PerusahaanPage })));
const SupplierPage = lazy(() => import("./pages/pengaturan/SupplierPage").then((m) => ({ default: m.SupplierPage })));
const KartuSupplierPage = lazy(() => import("./pages/pengaturan/KartuSupplierPage").then((m) => ({ default: m.KartuSupplierPage })));
const KartuStokPage = lazy(() => import("./pages/stok/KartuStokPage").then((m) => ({ default: m.KartuStokPage })));
const PermintaanStokPage = lazy(() => import("./pages/stok/PermintaanStokPage").then((m) => ({ default: m.PermintaanStokPage })));
const StokAwalPage = lazy(() => import("./pages/stok/StokAwalPage").then((m) => ({ default: m.StokAwalPage })));
const TambahStokDariMenuPage = lazy(() => import("./pages/stok/TambahStokDariMenuPage").then((m) => ({ default: m.TambahStokDariMenuPage })));
const OpnamePage = lazy(() => import("./pages/stok/OpnamePage").then((m) => ({ default: m.OpnamePage })));
const TransferStokPage = lazy(() => import("./pages/stok/TransferStokPage").then((m) => ({ default: m.TransferStokPage })));
const OpnamePerlengkapanPage = lazy(() => import("./pages/stok/OpnamePerlengkapanPage").then((m) => ({ default: m.OpnamePerlengkapanPage })));
const OpnameRiwayatPage = lazy(() => import("./pages/stok/OpnameRiwayatPage").then((m) => ({ default: m.OpnameRiwayatPage })));
const StokPage = lazy(() => import("./pages/stok/StokPage").then((m) => ({ default: m.StokPage })));
const BeliPerlengkapanPage = lazy(() => import("./pages/perlengkapan/BeliPerlengkapanPage").then((m) => ({ default: m.BeliPerlengkapanPage })));
const PerlengkapanPage = lazy(() => import("./pages/perlengkapan/PerlengkapanPage").then((m) => ({ default: m.PerlengkapanPage })));
const SistemPage = lazy(() => import("./pages/superadmin/SistemPage").then((m) => ({ default: m.SistemPage })));
const BackupPage = lazy(() => import("./pages/superadmin/BackupPage").then((m) => ({ default: m.BackupPage })));
const ErrorLogPage = lazy(() => import("./pages/superadmin/ErrorLogPage").then((m) => ({ default: m.ErrorLogPage })));
const TenantsPage = lazy(() => import("./pages/superadmin/TenantsPage").then((m) => ({ default: m.TenantsPage })));
const UatLoginPage = lazy(() => import("./pages/superadmin/UatLoginPage").then((m) => ({ default: m.UatLoginPage })));
const GantiPasswordPage = lazy(() =>
  import("./pages/superadmin/GantiPasswordPage").then((m) => ({ default: m.GantiPasswordPage })),
);
const PeriodeGajiPage = lazy(() => import("./pages/gaji/PeriodeGajiPage").then((m) => ({ default: m.PeriodeGajiPage })));
const DetailPeriodeGajiPage = lazy(() =>
  import("./pages/gaji/DetailPeriodeGajiPage").then((m) => ({ default: m.DetailPeriodeGajiPage })),
);
const SetelanGajiPage = lazy(() => import("./pages/gaji/SetelanGajiPage").then((m) => ({ default: m.SetelanGajiPage })));
const KasbonPage = lazy(() => import("./pages/gaji/KasbonPage").then((m) => ({ default: m.KasbonPage })));
const CekHarianPage = lazy(() => import("./pages/stok/CekHarianPage").then((m) => ({ default: m.CekHarianPage })));
const TempatSampahPage = lazy(() => import("./pages/TempatSampahPage").then((m) => ({ default: m.TempatSampahPage })));
const SambunganTeraPage = lazy(() => import("./pages/pengaturan/SambunganTeraPage").then((m) => ({ default: m.SambunganTeraPage })));
const FakturZatcaPage = lazy(() => import("./pages/pengaturan/FakturZatcaPage").then((m) => ({ default: m.FakturZatcaPage })));

/** Fallback saat chunk halaman sedang dimuat (lazy). */
function PageLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-50">
      <Spinner />
    </div>
  );
}

export default function App() {
  const { auth } = useAuth();
  const { pathname } = useLocation();

  // Judul tab mengikuti halaman yang sedang dibuka ("Laporan | Basooopa"),
  // bukan nama aplikasi yang sama di semua tab. DI ATAS seluruh `return` awal
  // di bawah — halaman publik pun keluar lewat jalan pintasnya sendiri, dan
  // hook tak boleh dilewati secara bersyarat.
  useEffect(() => {
    document.title = judulDokumen(pathname, auth?.company?.nama);
  }, [pathname, auth?.company?.nama]);

  // Halaman publik (tanpa login) — dapat diakses siapa pun, termasuk reviewer
  // App Store/Play Store & pengunjung umum. Didahulukan sebelum gerbang auth.
  // Jalur yang bukan rute mana pun → "tidak ditemukan" (server menjawab 404).
  if (!ruteWebDikenal(pathname)) return <TidakDitemukanPage />;
  if (pathname === "/pesan-meja") return <PesanMejaPage />;
  if (pathname === "/ulasan") return <UlasanPage />;
  if (pathname === "/pesan-tempat") return <PesanTempatPage />;
  if (pathname === "/tentang") return <LandingPage />;
  if (pathname === "/privasi") return <PrivasiPage />;
  if (pathname === "/syarat") return <SyaratPage />;
  if (pathname === "/kontak") return <KontakPage />;
  if (pathname === "/bantuan") return <BantuanPage />;
  // Verifikasi email dari tautan — layar penuh, jalan baik saat login maupun tidak.
  if (pathname === "/verifikasi-email") return <VerifikasiEmailPage />;
  // Pintu masuk uji (UAT) — tukar token tautan dengan sesi, login/tidak sama saja.
  if (pathname === "/uat-login") return <UatLoginLanding />;
  // Root domain saat belum login → landing/marketing (situs utama).
  if (!auth && pathname === "/") return <LandingPage />;

  if (!auth) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/daftar" element={<SignupPage />} />
        <Route path="/lupa-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  // Login TAPI belum punya perusahaan (bukan super admin) → onboarding penuh
  // layar: buat perusahaan sendiri atau terima undangan.
  if (!auth.user.is_super_admin && !auth.user.company_id) {
    return (
      <Routes>
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="*" element={<Navigate to="/onboarding" replace />} />
      </Routes>
    );
  }

  const isSuperAdmin = auth.user.is_super_admin;
  const isManajemen = auth.user.role === "owner" || auth.user.role === "admin";
  // Tim: cek stok, lihat menu, profil, penerimaan barang, riwayat transaksi
  const isTim = auth.user.role === "tim";
  // Kitchen/Bar: seperti tim di cabang store + Produksi lokal divisinya
  // (hasil masuk stok cabang) — kitchen resep divisi kitchen, bar divisi bar.
  const isKitchen = auth.user.role === "kitchen";
  const isBar = auth.user.role === "bar";
  // Transaksi POS (Kasir + Tutup Kasir) HANYA peran kasir.
  const isKasir = auth.user.role === "cashier";

  // HRD (personalia): rutenya sendiri, cermin daftar izin `penjagaHrd` di
  // server — tak satu pun halaman omzet/stok/menu. Berandanya Rekap Absen;
  // jatuh ke "/kasir" seperti peran tak dikenal membuat pengalihan berputar.
  if (auth.user.role === "hrd") {
    return (
      <BranchProvider>
        <PrinterProvider>
          <Suspense fallback={<PageLoading />}>
            <Routes>
              <Route path="/login" element={<Navigate to="/rekap-absen" replace />} />
              <Route element={<Layout />}>
                <Route path="/rekap-absen" element={<RekapAbsenPage />} />
                <Route path="/jadwal-kerja" element={<JadwalKerjaPage />} />
                <Route path="/pengaturan/karyawan" element={<KaryawanPage />} />
                <Route path="/rekap-kebersihan" element={<RekapKebersihanPage />} />
                <Route path="/absen" element={<AbsenPage />} />
                <Route path="/kebersihan" element={<LaporanKebersihanPage />} />
                <Route path="/profil" element={<ProfilPage />} />
                <Route path="/gaji" element={<PeriodeGajiPage />} />
                <Route path="/gaji/periode/:id" element={<DetailPeriodeGajiPage />} />
                <Route path="/gaji/karyawan" element={<SetelanGajiPage />} />
                <Route path="/gaji/kasbon" element={<KasbonPage />} />
                <Route path="*" element={<Navigate to="/rekap-absen" replace />} />
              </Route>
            </Routes>
          </Suspense>
        </PrinterProvider>
      </BranchProvider>
    );
  }

  // FINANCE (keuangan, mode Pro; permintaan pemilik 2026-12-02): rutenya
  // sendiri, cermin daftar izin `penjagaFinance` di server — Beranda, Laporan,
  // Profil, Riwayat Transaksi, Stok, Beli Bahan Baku, Beli Perlengkapan, Bahan
  // Baku. Tanpa kasir, menu, karyawan, dan pengaturan.
  if (auth.user.role === "finance") {
    return (
      <BranchProvider>
        <PrinterProvider>
          <Suspense fallback={<PageLoading />}>
            <Routes>
              <Route path="/login" element={<Navigate to="/dashboard" replace />} />
              <Route path="/stok/opname/riwayat" element={<OpnameRiwayatPage />} />
              <Route element={<Layout />}>
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/laporan" element={<LaporanPage />} />
                <Route path="/laporan/pembelian" element={<LaporanPembelianPage />} />
                <Route path="/laporan/menu-laris" element={<LaporanMenuLarisPage />} />
                <Route path="/laporan/durasi-pesanan" element={<LaporanDurasiPesananPage />} />
                <Route path="/laporan/selisih-pemakaian" element={<LaporanSelisihPage />} />
                <Route path="/laporan/tutup-toko" element={<TutupTokoPage />} />
                <Route path="/laporan/void-refund" element={<LaporanVoidRefundPage />} />
                <Route path="/laporan/diskon" element={<LaporanDiskonPage />} />
                <Route path="/laporan/ulasan" element={<LaporanUlasanPage />} />
                <Route path="/laporan/laba-rugi" element={<LaporanLabaRugiPage />} />
                <Route path="/laporan/biaya" element={<BiayaPage />} />
                <Route path="/profil" element={<ProfilPage />} />
                <Route path="/kasir/riwayat" element={<RiwayatPage />} />
                <Route path="/stok" element={<StokPage />} />
                <Route path="/stok/kartu/:ingredientId" element={<KartuStokPage />} />
                <Route path="/pembelian" element={<PembelianPage />} />
                <Route path="/pembelian/baru" element={<FakturFormPage tipe="beli" />} />
                <Route path="/pembelian/tahap" element={<TahapPage />} />
                <Route path="/pembelian/:fakturId" element={<FakturDetailPage tipe="beli" />} />
                <Route path="/perlengkapan/beli" element={<BeliPerlengkapanPage />} />
                <Route path="/bahan" element={<BahanPage />} />
                <Route path="/bahan/baru" element={<TambahBahanBakuPage />} />
                <Route path="/bahan/ubah" element={<UbahBahanBakuPage />} />
                <Route path="/bahan/:id" element={<DetailBahanPage />} />
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Route>
            </Routes>
          </Suspense>
        </PrinterProvider>
      </BranchProvider>
    );
  }

  const beranda = isSuperAdmin
    ? "/superadmin"
    : isManajemen
      ? "/dashboard"
      : isTim || isKitchen || isBar
        ? "/beranda"
        : "/kasir";

  return (
    <BranchProvider>
      <PrinterProvider>
      {/* Satu batas Suspense: menampilkan spinner saat chunk halaman (lazy) dimuat. */}
      <Suspense fallback={<PageLoading />}>
      <Routes>
        <Route path="/login" element={<Navigate to={beranda} replace />} />
        {/* Opname = layar penuh tanpa sidebar (dipakai langsung di device) */}
        {!isSuperAdmin && (
          <>
            <Route path="/stok/opname" element={<OpnamePage />} />
            <Route path="/stok/opname-perlengkapan" element={<OpnamePerlengkapanPage />} />
            <Route path="/stok/opname/riwayat" element={<OpnameRiwayatPage />} />
          </>
        )}
        <Route element={<Layout />}>
          {isSuperAdmin && (
            <>
              <Route path="/superadmin" element={<TenantsPage />} />
              <Route path="/superadmin/sistem" element={<SistemPage />} />
              <Route path="/superadmin/uat-login" element={<UatLoginPage />} />
              <Route path="/superadmin/backup" element={<BackupPage />} />
              <Route path="/superadmin/error-log" element={<ErrorLogPage />} />
              <Route path="/superadmin/email" element={<SmtpPage />} />
              <Route path="/superadmin/email/riwayat" element={<RiwayatEmailPage />} />
              <Route path="/superadmin/password" element={<GantiPasswordPage />} />
            </>
          )}
          {!isSuperAdmin && (
            <>
              <Route path="/profil" element={<ProfilPage />} />
              <Route path="/kasir/riwayat" element={<RiwayatPage />} />
              {/* Papan pesanan masuk — semua peran cabang + manajemen, sama
                  persis dengan gerbang /pesanan/* di server. Dapur & bar butuh
                  ini justru karena mereka tak boleh membuka /open-bill. */}
              <Route path="/pesanan" element={<PesananPage />} />
              <Route path="/menu/lihat" element={<LihatMenuPage />} />
              <Route path="/stok" element={<StokPage />} />
              {/* Cek stok harian (sesuai/tidak sesuai) — semua peran cabang +
                  manajemen, sama dengan opname. */}
              <Route path="/stok/cek-harian" element={<CekHarianPage />} />
              <Route path="/penerimaan" element={<PenerimaanPage />} />
              <Route path="/stok/kartu/:ingredientId" element={<KartuStokPage />} />
              {/* Absen: semua peran (tim absen sendiri; admin/kasir + stasiun pindai) */}
              <Route path="/absen" element={<AbsenPage />} />
              {/* Laporan kebersihan: semua peran membuat laporannya sendiri */}
              <Route path="/kebersihan" element={<LaporanKebersihanPage />} />
              {/* Beranda ringkas peran TIM/KITCHEN (CK: beli/produksi belum selesai; toko: barang datang) */}
              {(isTim || isKitchen || isBar) && <Route path="/beranda" element={<TimBerandaPage />} />}
              {/* Transfer stok — DILIHAT semua peran (kasir termasuk: perlu tahu
                  barang yang sedang menuju cabangnya). Yang boleh MENGIRIM
                  hanya Central Kitchen; halaman menyembunyikan formulirnya di
                  luar CK dan server menolak asal non-CK dengan 403. */}
              <Route path="/transfer-stok" element={<TransferStokPage />} />
              {/* Pengaturan Printer — bukan peran tim/kitchen/bar. Halaman ini
                  bisa mengarahkan cetakan struk ke alamat jaringan mana pun,
                  jadi TETAP tertutup. Rute Meja SENGAJA dikeluarkan dari blok
                  ini alih-alih melonggarkan syaratnya: melonggarkan akan
                  diam-diam membuka Printer juga. */}
              {!isTim && !isKitchen && !isBar && (
                <Route path="/pengaturan/printer" element={<PrinterPage />} />
              )}
              {/* Meja: terbuka untuk SELURUH peran cabang — waiter perlu tahu
                  meja mana yang kosong. Yang boleh mengubah master meja tetap
                  owner/admin/kasir, ditegakkan di server dan di halamannya. */}
              <Route path="/pengaturan/meja" element={<MejaPage />} />
              {/* Transaksi POS (jual + tutup kasir) — HANYA peran kasir */}
              {isKasir && (
                <>
                  <Route path="/kasir" element={<KasirPage />} />
                  <Route path="/kasir/tutup" element={<ShiftPage />} />
                </>
              )}
              {/* Piutang member: kasir (terima pelunasan) + owner/admin (atur batas) */}
              {(isKasir || isManajemen) && <Route path="/piutang" element={<PiutangPage />} />}
              {(isKasir || isManajemen) && <Route path="/reservasi" element={<ReservasiPage />} />}
              {/* Produksi/beli/bahan: manajemen + karyawan Central Kitchen
                  (server menolak tim non-CK; menu hanya tampil utk tim CK) */}
              {(isManajemen || isTim) && (
                <>
                  <Route path="/produksi" element={<ProduksiPage />} />
                  <Route path="/produksi/baru" element={<FakturFormPage tipe="produksi" />} />
                  <Route path="/produksi/tahap" element={<TahapPage />} />
                  <Route path="/pembelian" element={<PembelianPage />} />
                  <Route path="/pembelian/baru" element={<FakturFormPage tipe="beli" />} />
                  <Route path="/pembelian/tahap" element={<TahapPage />} />
                  {/* Dokumen satu faktur — punya URL supaya bisa dikirim &
                      dicetak. Segmen statis di atas (`/baru`, `/tahap`) menang
                      atas `:fakturId`, aturan router yang sama dengan
                      `/bahan/:id` di bawah. */}
                  <Route path="/produksi/:fakturId" element={<FakturDetailPage tipe="produksi" />} />
                  <Route path="/pembelian/:fakturId" element={<FakturDetailPage tipe="beli" />} />
                  <Route path="/bahan" element={<BahanPage />} />
                  {/* Detail Produk per bahan — /bahan/baru & /bahan/ubah menang
                      (segmen statis diprioritaskan router di atas :id) */}
                  <Route path="/bahan/:id" element={<DetailBahanPage />} />
                  <Route path="/resep" element={<ResepPage />} />
                </>
              )}
              {/* Kitchen/Bar (divisi produksi cabang store): Produksi lokal
                  divisinya + Resep (BACA saja: cara masak & takaran) — tanpa
                  pembelian/bahan (server menggerbang juga). */}
              {(isKitchen || isBar) && (
                <>
                  <Route path="/produksi" element={<ProduksiPage />} />
                  <Route path="/produksi/baru" element={<FakturFormPage tipe="produksi" />} />
                  <Route path="/produksi/tahap" element={<TahapPage />} />
                  <Route path="/produksi/:fakturId" element={<FakturDetailPage tipe="produksi" />} />
                  <Route path="/resep" element={<ResepPage />} />
                </>
              )}
              {isManajemen && (
                <>
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/operasional" element={<OperasionalPage />} />
                  {/* master perlengkapan (nama/harga/aturan) — operasi stoknya
                      utk semua peran ada di halaman Stok → tab Perlengkapan */}
                  <Route path="/perlengkapan" element={<PerlengkapanPage />} />
                  <Route path="/perlengkapan/beli" element={<BeliPerlengkapanPage />} />
                  <Route path="/pembelian/rekomendasi" element={<RekomendasiBeliPage />} />
                  <Route path="/stok/tambah-dari-menu" element={<TambahStokDariMenuPage />} />
                  <Route path="/stok/awal" element={<StokAwalPage />} />
                  <Route path="/permintaan-stok" element={<PermintaanStokPage />} />
                  <Route path="/rekap-absen" element={<RekapAbsenPage />} />
                  <Route path="/jadwal-kerja" element={<JadwalKerjaPage />} />
                  <Route path="/rekap-kebersihan" element={<RekapKebersihanPage />} />
                  <Route path="/laporan" element={<LaporanPage />} />
                  <Route path="/laporan/pembelian" element={<LaporanPembelianPage />} />
                  <Route path="/laporan/menu-laris" element={<LaporanMenuLarisPage />} />
                  <Route path="/laporan/durasi-pesanan" element={<LaporanDurasiPesananPage />} />
                  <Route path="/laporan/selisih-pemakaian" element={<LaporanSelisihPage />} />
                <Route path="/laporan/tutup-toko" element={<TutupTokoPage />} />
                <Route path="/laporan/void-refund" element={<LaporanVoidRefundPage />} />
                <Route path="/laporan/diskon" element={<LaporanDiskonPage />} />
                <Route path="/laporan/ulasan" element={<LaporanUlasanPage />} />
                <Route path="/laporan/laba-rugi" element={<LaporanLabaRugiPage />} />
                <Route path="/laporan/biaya" element={<BiayaPage />} />
                  <Route path="/sampah" element={<TempatSampahPage />} />
                  <Route path="/member" element={<MemberPage />} />
                  <Route path="/menu" element={<MenuListPage />} />
                  <Route path="/menu/analisis" element={<AnalisisHargaPage />} />
                  <Route path="/menu/baru" element={<MenuFormPage />} />
                  <Route path="/menu/:id/edit" element={<MenuFormPage />} />
                  <Route path="/pengaturan/perusahaan" element={<PerusahaanPage />} />
                  <Route path="/pengaturan/cabang" element={<CabangPage />} />
                  <Route path="/pengaturan/karyawan" element={<KaryawanPage />} />
                  <Route path="/pengaturan/supplier" element={<SupplierPage />} />
                  <Route path="/pengaturan/supplier/:id" element={<KartuSupplierPage />} />
                  <Route path="/pengaturan/penyimpanan" element={<PenyimpananPage />} />
                  <Route path="/pengaturan/satuan" element={<SatuanPage />} />
                  <Route path="/bahan/baru" element={<TambahBahanBakuPage />} />
                  <Route path="/bahan/ubah" element={<UbahBahanBakuPage />} />
                </>
              )}
              {/* Penggajian: owner (dan HRD di blok sendiri) — admin TIDAK,
                  sama dengan gerbang `/gaji/*` di server. */}
              {auth.user.role === "owner" && (
                <>
                  <Route path="/gaji" element={<PeriodeGajiPage />} />
                  <Route path="/gaji/periode/:id" element={<DetailPeriodeGajiPage />} />
                  <Route path="/gaji/karyawan" element={<SetelanGajiPage />} />
                  <Route path="/gaji/kasbon" element={<KasbonPage />} />
                  {/* Sambungan TeraKuntansi: kuncinya memberi hak menulis ke buku
                      besar — pemilik saja, sama dengan gerbang `/integrasi/*`. */}
                  <Route path="/pengaturan/tera" element={<SambunganTeraPage />} />
                  {/* Faktur ZATCA (Arab Saudi): halamannya sendiri menolak
                      perusahaan non-Saudi; gerbang pemiliknya sama dengan server. */}
                  <Route path="/pengaturan/zatca" element={<FakturZatcaPage />} />
                </>
              )}
            </>
          )}
          <Route path="*" element={<Navigate to={beranda} replace />} />
        </Route>
      </Routes>
      </Suspense>
      </PrinterProvider>
    </BranchProvider>
  );
}
