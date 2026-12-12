import { NavLink, useLocation } from "react-router-dom";
import { searchPeriode } from "../../lib/periode";
import { Ikon } from "../../components/Ikon";
import { ChartColumnIcon, FlameIcon, ScaleIcon, ShoppingCartIcon, TagIcon, TimerIcon, XIcon } from "lucide-react";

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
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b border-stone-200">
      <NavLink end to={{ pathname: "/laporan", search }} className={tab}>
        <Ikon i={ChartColumnIcon} /> Penjualan
      </NavLink>
      <NavLink to={{ pathname: "/laporan/pembelian", search }} className={tab}>
        <Ikon i={ShoppingCartIcon} /> Pembelian
      </NavLink>
      <NavLink to={{ pathname: "/laporan/menu-laris", search }} className={tab}>
        <Ikon i={FlameIcon} /> Menu Terlaris
      </NavLink>
      <NavLink to={{ pathname: "/laporan/durasi-pesanan", search }} className={tab}>
        <Ikon i={TimerIcon} /> Lama Pesanan
      </NavLink>
      <NavLink to={{ pathname: "/laporan/selisih-pemakaian", search }} className={tab}>
        <Ikon i={ScaleIcon} /> Selisih Pemakaian
      </NavLink>
      <NavLink to={{ pathname: "/laporan/void-refund", search }} className={tab}>
        <Ikon i={XIcon} /> Void &amp; Refund
      </NavLink>
      <NavLink to={{ pathname: "/laporan/tutup-toko", search }} className={tab}>Tutup toko</NavLink>
      <NavLink to={{ pathname: "/laporan/diskon", search }} className={tab}>
        <Ikon i={TagIcon} /> Diskon
      </NavLink>
    </div>
  );
}
