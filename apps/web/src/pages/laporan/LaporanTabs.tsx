import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { searchPeriode } from "../../lib/periode";
import { useUlasanBuruk } from "../../lib/ulasan-ringkas";

const tab = ({ isActive }: { isActive: boolean }) =>
  `-mb-px shrink-0 whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
    isActive
      ? "border-orange-600 text-orange-600"
      : "border-transparent text-stone-500 hover:text-stone-700"
  }`;

/**
 * Tab pindah antara keempat laporan — dan periodenya IKUT pindah.
 *
 * Tanpa membawa kunci periode, memilih "Bulan lalu" di Penjualan lalu membuka
 * Menu Terlaris menampilkan HARI INI: dua angka dari dua periode berbeda,
 * berdampingan di bawah judul yang sama, dan orang membandingkannya.
 * Hanya kunci periode yang dibawa (`searchPeriode`), bukan seluruh query.
 */
export function LaporanTabs() {
  const search = searchPeriode(useLocation().search);
  const { jumlah: buruk } = useUlasanBuruk();
  const { auth } = useAuth();
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200">
      <NavLink end to={{ pathname: "/laporan", search }} className={tab}>
        📊 Penjualan
      </NavLink>
      <NavLink to={{ pathname: "/laporan/pembelian", search }} className={tab}>
        🛒 Pembelian
      </NavLink>
      <NavLink to={{ pathname: "/laporan/menu-laris", search }} className={tab}>
        🔥 Menu Terlaris
      </NavLink>
      <NavLink to={{ pathname: "/laporan/durasi-pesanan", search }} className={tab}>
        ⏱ Lama Pesanan
      </NavLink>
      <NavLink to={{ pathname: "/laporan/selisih-pemakaian", search }} className={tab}>
        ⚖️ Selisih Pemakaian
      </NavLink>
      <NavLink to={{ pathname: "/laporan/void-refund", search }} className={tab}>
        ✖ Void &amp; Refund
      </NavLink>
      <NavLink to={{ pathname: "/laporan/tutup-toko", search }} className={tab}>Tutup toko</NavLink>
      <NavLink to={{ pathname: "/laporan/diskon", search }} className={tab}>
        🏷 Diskon
      </NavLink>
      <NavLink to={{ pathname: "/laporan/ulasan", search }} className={tab}>
        ⭐ Ulasan
        {buruk > 0 && (
          <span
            className="ml-1 rounded-full bg-red-600 px-1.5 text-xs font-bold text-white"
            data-testid="tab-lencana-ulasan"
          >
            {buruk}
          </span>
        )}
      </NavLink>
      {/* Memuat gaji — admin tak boleh melihat gaji (server menolaknya juga). */}
      {auth?.user.role !== "admin" && (
        <NavLink to={{ pathname: "/laporan/laba-rugi" }} className={tab}>
          💰 Laba Rugi
        </NavLink>
      )}
      <NavLink to={{ pathname: "/laporan/biaya" }} className={tab}>
        🧾 Biaya
      </NavLink>
    </div>
  );
}
