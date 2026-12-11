import { useQuery } from "@tanstack/react-query";
import { LABEL_KANAL, bolehUrusKeuangan } from "@kakarut/shared";
import { useState } from "react";
import type { BepResult, JenisMenu, LaporanHarian } from "@kakarut/shared";
import { Card, ErrorText, PageTitle, Spinner, StatCard, btnPrimary, inputClass, tdClass, thClass } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useBranch } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { formatAngka, formatRupiah, formatTanggal } from "../../lib/format";
import { GrafikTransaksiPerJam } from "./GrafikTransaksiPerJam";
import { LaporanTabs } from "./LaporanTabs";
import { PilihPeriode, usePeriodeLaporan } from "./PilihPeriode";

const METODE_LABEL: Record<string, string> = {
  tunai: "💵 Tunai",
  qris: "📱 QRIS",
  transfer: "🏦 Transfer",
};

export function LaporanPage() {
  const { auth } = useAuth();
  const { cabang } = useBranch();
  // Finance (2026-12-02) memilih cabang seperti manajemen.
  const isManajemen = bolehUrusKeuangan(auth?.user.role);
  // Periode tinggal di URL — terbawa antar tab laporan (lihat usePeriodeLaporan).
  const periode = usePeriodeLaporan();
  const { dari, sampai } = periode;
  // "all" = semua cabang (gabungan); atau id cabang tertentu. Hanya owner/admin.
  const [cabangFilter, setCabangFilter] = useState("all");
  const [biayaTetap, setBiayaTetap] = useState("");
  const [bep, setBep] = useState<BepResult | null>(null);
  const [bepError, setBepError] = useState<unknown>(null);

  // Owner/admin memilih cabang lewat filter halaman; kasir dikunci server ke cabangnya.
  const branchParam = isManajemen ? `&branch_id=${cabangFilter}` : "";

  const { data: lap, isLoading, error } = useQuery({
    queryKey: ["laporan", dari, sampai, isManajemen ? cabangFilter : "self"],
    queryFn: () =>
      api<LaporanHarian>(`/laporan?dari=${dari}&sampai=${sampai}${branchParam}`),
  });

  /** Saringan tabel Item Terjual: semua / makanan / minuman. */
  const [saringJenis, setSaringJenis] = useState<"semua" | JenisMenu>("semua");
  const itemTampil = (lap?.item_terjual ?? []).filter(
    (it) => saringJenis === "semua" || it.jenis === saringJenis,
  );

  async function hitungBep() {
    setBepError(null);
    try {
      setBep(
        await api<BepResult>(`/laporan/bep?biaya_tetap=${Number(biayaTetap)}${branchParam}`),
      );
    } catch (e) {
      setBep(null);
      setBepError(e);
    }
  }

  return (
    <div>
      <PageTitle>Laporan</PageTitle>
      <LaporanTabs />
      <div className="mb-3 text-sm text-stone-500">
        {dari === sampai
          ? formatTanggal(dari)
          : `${formatTanggal(dari)} – ${formatTanggal(sampai)}`}
      </div>

      <Card className="mb-5 flex flex-wrap items-end gap-3 p-3">
        <PilihPeriode periode={periode} />
        {isManajemen && cabang.length > 0 && (
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-500">Cabang</label>
            <select
              value={cabangFilter}
              /*
               * HASIL BEP IKUT DIBUANG saat cabangnya berganti.
               *
               * `/laporan/bep` disaring `branchCondLaporan`, jadi jawabannya
               * BEDA per cabang. Tapi hasilnya tinggal di state biasa, bukan di
               * useQuery yang kuncinya memuat `cabangFilter` seperti laporan di
               * atasnya. Tanpa pembuangan ini, mengganti cabang menyegarkan
               * seluruh laporan sementara kartu BEP tetap memajang angka cabang
               * SEBELUMNYA — di bawah judul yang sekarang menyebut cabang lain,
               * tanpa satu pun tanda bahwa keduanya bukan sepasang.
               *
               * Yang dipertaruhkan bukan tampilan: BEP dipakai owner untuk
               * memutuskan harga jual, dan komentar pada kotak biaya tetap di
               * bawah menyebutnya sendiri — "salah di sini menyesatkan
               * keputusan". Kartu yang kosong dan menunggu ditekan "Hitung"
               * jauh lebih baik daripada angka yang benar untuk cabang yang
               * salah.
               *
               * Rentang tanggal SENGAJA tidak ikut membuang: `/laporan/bep`
               * tak menerima tanggal sama sekali — ia memakai jendela 30 harinya
               * sendiri di server — jadi mengganti tanggal tidak membuat
               * hasilnya basi.
               */
              onChange={(e) => {
                setCabangFilter(e.target.value);
                setBep(null);
                setBepError(null);
              }}
              className={inputClass}
            >
              <option value="all">Semua cabang</option>
              {cabang
                .filter((b) => b.is_active)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nama}
                  </option>
                ))}
            </select>
          </div>
        )}
      </Card>

      {/*
        MENUNGGU vs GAGAL. `isLoading || !lap` menyatukan keduanya, jadi
        permintaan yang ditolak membuat `lap` tetap `undefined` dan halaman
        berputar selamanya — TanStack sudah berhenti mencoba, layarnya tak
        pernah mengatakannya.
      */}
      {isLoading ? (
        <Spinner />
      ) : error || !lap ? (
        <Card className="p-4">
          <ErrorText error={error ?? new Error("Laporan tidak dapat dimuat")} />
          <div className="mt-2 text-sm text-stone-500">
            Angkanya tidak ditampilkan karena datanya gagal dimuat — <b>bukan</b> berarti nol.
          </div>
        </Card>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3">
            <StatCard label="Omzet" value={formatRupiah(lap.omzet)} warna="text-orange-600" />
            <StatCard label="Transaksi" value={String(lap.jumlah_transaksi)} />
            <StatCard
              label="Diskon Diberikan"
              value={formatRupiah(lap.total_diskon)}
              warna={lap.total_diskon > 0 ? "text-red-600" : "text-stone-800"}
            />
            <StatCard
              label="Refund"
              value={formatRupiah(lap.total_refund)}
              warna={lap.total_refund > 0 ? "text-red-600" : "text-stone-800"}
            />
            <StatCard label="HPP Terpakai" value={formatRupiah(lap.total_hpp)} />
            <StatCard
              label="Estimasi Profit"
              value={formatRupiah(lap.estimasi_profit)}
              warna={lap.estimasi_profit >= 0 ? "text-green-600" : "text-red-600"}
            />
            <StatCard label="PB1 Terkumpul" value={formatRupiah(lap.pb1_terkumpul)} />
            {lap.service_terkumpul > 0 && (
              <StatCard label="Service Terkumpul" value={formatRupiah(lap.service_terkumpul)} />
            )}
          </div>
          {/* Dari mana angka HPP ini datang — supaya tak dikira mengikuti setelan
              Metode HPP (yang hanya berlaku untuk kartu persediaan per bahan). */}
          <p className="-mt-4 mb-6 text-xs text-stone-500">
            <b>HPP Terpakai</b> dijumlahkan dari biaya yang dikunci di tiap transaksi saat
            pembayaran, dihitung dari <b>resep menu × harga acuan bahan</b> saat itu — bukan dari
            harga lot stok, dan tidak terpengaruh setelan Metode biaya persediaan.
          </p>
          {/* Refund dibukukan AKRUAL: ia milik periode transaksi aslinya, bukan
              periode saat uangnya keluar laci. Tanpa keterangan ini omzet periode
              lampau bisa terlihat mengecil sendiri — tak ada yang salah di layar,
              cuma angkanya beda dari yang diingat orang. */}
          {lap.total_refund > 0 && (
            <p className="-mt-4 mb-6 text-xs text-stone-500">
              <b>Refund</b> {formatRupiah(lap.total_refund)} dari {lap.jumlah_refund} kejadian
              adalah uang yang dikembalikan atas transaksi <b>periode ini</b>, kapan pun
              pengembaliannya dilakukan. <b>Omzet</b> di atas sudah bersih darinya — sebelum
              refund, omzetnya {formatRupiah(lap.omzet_sebelum_refund)}.
            </p>
          )}

          {/* PENDAPATAN MAKANAN vs MINUMAN (permintaan pemilik 2026-11-12). Jenis
              dari kategori menu (Kelola Kategori Menu → 🍛 Makanan / 🥤 Minuman). */}
          <div className="mb-6" data-testid="laporan-per-jenis">
            <h2 className="mb-2 text-lg font-semibold text-stone-700">Pendapatan Makanan &amp; Minuman</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {lap.per_jenis.map((j) => {
                const persen = j.persen;
                return (
                  <Card key={j.jenis} className="p-4">
                    <div className="flex items-center justify-between" data-testid={`jenis-${j.jenis}`}>
                      <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                        {j.jenis === "minuman" ? "🥤 Minuman" : "🍛 Makanan"}
                      </div>
                      <div className="text-xs font-semibold text-stone-500">{persen}%</div>
                    </div>
                    <div
                      className={`mt-1 text-2xl font-bold ${j.jenis === "minuman" ? "text-sky-700" : "text-orange-600"}`}
                      data-testid={`omzet-${j.jenis}`}
                    >
                      {formatRupiah(j.omzet)}
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-stone-100">
                      <div
                        className={`h-1.5 rounded-full ${j.jenis === "minuman" ? "bg-sky-500" : "bg-orange-500"}`}
                        style={{ width: `${persen}%` }}
                      />
                    </div>
                    <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <dt className="text-stone-400">Porsi</dt>
                        <dd className="font-semibold text-stone-700">{formatAngka(j.qty)}</dd>
                      </div>
                      <div>
                        <dt className="text-stone-400">HPP</dt>
                        <dd className="font-semibold text-stone-700">{formatRupiah(j.hpp)}</dd>
                      </div>
                      <div>
                        <dt className="text-stone-400">Laba kotor</dt>
                        <dd className={`font-semibold ${j.laba_kotor >= 0 ? "text-green-700" : "text-red-700"}`}>
                          {formatRupiah(j.laba_kotor)}
                        </dd>
                      </div>
                    </dl>
                  </Card>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-stone-500">
              Dihitung dari harga menu × porsi yang ditagih (sesudah refund), <b>sebelum</b> diskon
              per transaksi dan PB1. Jenis mengikuti kategori menunya — atur di{" "}
              <b>Kelola Kategori Menu</b>.
            </p>
          </div>

          <GrafikTransaksiPerJam data={lap.per_jam} />

          {lap.per_metode.length > 0 && (
            <div className="mb-6">
              <h2 className="mb-2 text-lg font-semibold text-stone-700">Metode Pembayaran</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {lap.per_metode.map((m) => (
                  <Card key={m.metode} className="p-4">
                    <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                      {METODE_LABEL[m.metode] ?? m.metode}
                    </div>
                    <div className="mt-1 text-xl font-bold text-stone-800">
                      {formatRupiah(m.total)}
                    </div>
                    <div className="text-xs text-stone-400">{m.jumlah} transaksi</div>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* Per kanal (2026-12-11) — hanya bila ada penjualan ojol. */}
          {(lap.per_kanal ?? []).some((k) => k.kanal !== "langsung") && (
            <div className="mb-6" data-testid="laporan-per-kanal">
              <h2 className="mb-2 text-lg font-semibold text-stone-700">Per Kanal</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                {lap.per_kanal.map((k) => (
                  <Card key={k.kanal} className="p-4">
                    <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                      {LABEL_KANAL[k.kanal]}
                    </div>
                    <div className="mt-1 text-xl font-bold text-stone-800">{formatRupiah(k.total)}</div>
                    <div className="text-xs text-stone-400">{k.jumlah} transaksi</div>
                    {k.komisi > 0 && (
                      <div className="mt-1 text-xs text-red-600">Komisi −{formatRupiah(k.komisi)}</div>
                    )}
                  </Card>
                ))}
              </div>
              <p className="mt-2 text-xs text-stone-500">
                Komisi aplikasi dihitung dari nilai bersih (setelah diskon) × persen komisi saat transaksi,
                dan sudah dikurangkan dari <b>Estimasi Profit</b>.
              </p>
            </div>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-stone-700">Item Terjual</h2>
                <div className="flex gap-1.5">
                  {(["semua", "makanan", "minuman"] as const).map((j) => (
                    <button
                      key={j}
                      type="button"
                      data-testid={`saring-item-${j}`}
                      onClick={() => setSaringJenis(j)}
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        saringJenis === j ? "bg-orange-600 text-white" : "bg-white text-stone-600 ring-1 ring-stone-200"
                      }`}
                    >
                      {j === "semua" ? "Semua" : j === "makanan" ? "🍛 Makanan" : "🥤 Minuman"}
                    </button>
                  ))}
                </div>
              </div>
              <Card className="overflow-x-auto">
                <table className="w-full">
                  <thead className="border-b border-stone-200 bg-stone-50">
                    <tr>
                      <th className={thClass}>Menu</th>
                      <th className={`${thClass} text-right`}>Qty</th>
                      <th className={`${thClass} text-right`}>Omzet</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {itemTampil.map((it) => (
                      <tr key={`${it.jenis}:${it.menu_nama}`}>
                        <td className={`${tdClass} font-medium`}>
                          {it.jenis === "minuman" ? "🥤" : "🍛"} {it.menu_nama}
                        </td>
                        <td className={`${tdClass} text-right`}>{formatAngka(it.qty)}</td>
                        <td className={`${tdClass} text-right`}>{formatRupiah(it.omzet)}</td>
                      </tr>
                    ))}
                    {itemTampil.length === 0 && (
                      <tr>
                        <td colSpan={3} className="py-8 text-center text-sm text-stone-400">
                          Belum ada penjualan.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </Card>
            </div>

            <div>
              <h2 className="mb-2 text-lg font-semibold text-stone-700">Konsumsi Bahan</h2>
              <Card className="max-h-96 overflow-y-auto">
                <table className="w-full">
                  <thead className="sticky top-0 border-b border-stone-200 bg-stone-50">
                    <tr>
                      <th className={thClass}>Bahan</th>
                      <th className={`${thClass} text-right`}>Terpakai</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {lap.konsumsi_bahan.map((k) => (
                      <tr key={k.slug}>
                        <td className={tdClass}>{k.nama}</td>
                        <td className={`${tdClass} text-right`}>{formatAngka(k.qty)}</td>
                      </tr>
                    ))}
                    {lap.konsumsi_bahan.length === 0 && (
                      <tr>
                        <td colSpan={2} className="py-8 text-center text-sm text-stone-400">
                          Belum ada konsumsi bahan.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </Card>
            </div>
          </div>

          <div className="mt-6">
            <h2 className="mb-2 text-lg font-semibold text-stone-700">
              Kalkulator BEP (Break-Even Point)
            </h2>
            <Card className="p-4">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="mb-1 block text-sm font-medium">
                    Biaya tetap per bulan (Rp)
                  </label>
                  <input
                    /* Rupiah, pola rumah: digit murni di state, berkelompok di
                       layar. BEP dipakai owner untuk memutuskan harga — salah
                       1000× di sini menyesatkan keputusan, bukan cuma tampilan. */
                    type="text"
                    inputMode="numeric"
                    value={biayaTetap ? formatAngka(Number(biayaTetap), 0) : ""}
                    onChange={(e) => setBiayaTetap(e.target.value.replace(/\D/g, ""))}
                    className={inputClass}
                    placeholder="mis. 15.000.000"
                  />
                </div>
                <button onClick={hitungBep} disabled={!biayaTetap} className={btnPrimary}>
                  Hitung
                </button>
                {/* Sebab kartunya bisa mendadak kosong — tanpa kalimat ini,
                    hilangnya angka sesudah ganti cabang terbaca seperti
                    kerusakan, bukan seperti penolakan menampilkan angka cabang
                    yang keliru. */}
                {isManajemen && (
                  <span className="text-xs text-stone-400">
                    Mengikuti filter <b>Cabang</b> di atas — ganti cabang, hitung ulang.
                  </span>
                )}
              </div>
              <ErrorText error={bepError} />
              {bep && (
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
                  <div>
                    <div className="text-stone-500">Rata-rata margin/porsi</div>
                    <div className="font-bold">{formatRupiah(bep.rata_margin_kontribusi)}</div>
                  </div>
                  <div>
                    <div className="text-stone-500">Porsi untuk BEP</div>
                    <div className="font-bold">{formatAngka(bep.porsi_untuk_bep)} porsi</div>
                  </div>
                  <div>
                    <div className="text-stone-500">Omzet untuk BEP</div>
                    <div className="font-bold">{formatRupiah(bep.omzet_untuk_bep)}</div>
                  </div>
                  <div>
                    <div className="text-stone-500">≈ Porsi per hari (30 hari)</div>
                    <div className="font-bold">{formatAngka(bep.porsi_per_hari_30)} porsi</div>
                  </div>
                  <div className="col-span-full text-xs text-stone-400">
                    Basis perhitungan: {bep.basis === "penjualan" ? "riwayat penjualan 30 hari" : "rata-rata katalog menu"}
                  </div>
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
