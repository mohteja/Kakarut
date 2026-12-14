import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import type { SelisihKasRow, Shift, ShiftPantauRow } from "@kakarut/shared";
import {
  Card,
  ErrorText,
  Modal,
  PageTitle,
  SpinnerAtauGalat,
  btnPrimary,
  btnSecondary,
  inputClass,
} from "../../components/ui";
import { ShiftDetailModal } from "../../components/ShiftDetailModal";
import { api, bacaTerpotong } from "../../lib/api";
import { formatRupiah, formatTanggalJam, formatTanggalRingkas, formatWaktu } from "../../lib/format";
import { Ikon } from "../../components/Ikon";
import { ClockIcon, HistoryIcon, HourglassIcon, LockIcon, LockOpenIcon, MapPinIcon, NotebookPenIcon, TriangleAlertIcon } from "lucide-react";

/** Label + warna selisih kas (fisik − seharusnya). */
function selisihInfo(selisih: number | null) {
  if (selisih == null) return { label: "—", warna: "text-stone-500" };
  if (Math.abs(selisih) < 0.005) return { label: "Pas", warna: "text-green-600" };
  if (selisih < 0) return { label: `Kurang ${formatRupiah(-selisih)}`, warna: "text-red-600" };
  return { label: `Lebih ${formatRupiah(selisih)}`, warna: "text-amber-600" };
}

/**
 * Selisih kas yang menunggu keputusan owner, DARI SEMUA CABANG.
 *
 * Sengaja dipisah dari kartu per-cabang di bawahnya: selisih yang belum
 * diputuskan bisa berasal dari shift kemarin di cabang yang hari ini belum
 * buka — kalau hanya muncul di riwayat per cabang, ia harus dicari, dan yang
 * harus dicari tidak akan ketemu.
 */
function PerluAccPanel({ onDetail }: { onDetail: (id: string) => void }) {
  const [terpotong, setTerpotong] = useState<number | null>(null);
  const { data = [], error: gagal } = useQuery({
    queryKey: ["shift-selisih", "menunggu"],
    queryFn: () =>
      api<SelisihKasRow[]>("/shift/selisih?status=menunggu", {
        bacaHeader: bacaTerpotong(setTerpotong),
      }),
    refetchInterval: 60_000,
  });
  /*
    KOSONG ≠ TAK TERBACA, dan di panel ini bedanya paling mahal.
    Panel ini ada PERSIS supaya selisih yang menunggu tak perlu dicari.
    Dulu bacaan yang gagal berakhir `data = []` → `return null` → panelnya
    lenyap tanpa jejak, dan halamannya terlihat bersih. Owner menyimpulkan
    tak ada yang perlu diputuskan — kesimpulan yang persis dibuat mustahil
    oleh alasan panel ini dibuat.
  */
  if (gagal) {
    return (
      <Card className="mb-4 border-amber-300 bg-amber-50 p-4">
        <div className="text-sm font-bold text-amber-900">
          <Ikon i={TriangleAlertIcon} /> Daftar selisih kas yang menunggu keputusan <b>tidak terbaca</b>
        </div>
        <ErrorText error={gagal} />
        <div className="mt-1 text-sm text-amber-900">
          Ini <b>bukan</b> berarti tak ada yang perlu diputuskan. Muat ulang halaman; selama
          daftarnya belum terbaca, selisih dari shift kemarin bisa saja sedang menunggu tanpa
          terlihat di sini.
        </div>
      </Card>
    );
  }
  if (data.length === 0) return null;
  return (
    <Card className="mb-4 border-amber-300 bg-amber-50/60 p-4">
      <div className="mb-2 text-sm font-bold text-amber-900">
        <Ikon i={HourglassIcon} /> Selisih kas menunggu keputusan Anda ({data.length}
        {terpotong !== null ? "+" : ""})
      </div>
      {/*
        Angka di judul panel ini adalah PANJANG DAFTAR, bukan jumlah yang
        menunggu. Selama server memotong, keduanya beda — dan "(50)" yang
        terbaca sebagai "tinggal 50" pada antrean yang sebenarnya lebih
        panjang persis kebohongan yang panel ini dibuat untuk mencegah.
      */}
      {terpotong !== null && (
        <div className="mb-2 rounded-lg border border-amber-300 bg-white p-2 text-xs text-amber-900">
          Menampilkan <b>{terpotong} terbaru</b>. Masih ada selisih yang <b>lebih lama</b> menunggu
          keputusan — dan yang paling lama menunggu justru yang paling mudah terlupakan.
        </div>
      )}
      <div className="space-y-2">
        {data.map((s) => {
          const info = selisihInfo(s.selisih);
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onDetail(s.id)}
              className="block w-full rounded-lg border border-amber-200 bg-white p-3 text-left transition hover:border-amber-400"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-stone-800"><Ikon i={MapPinIcon} /> {s.branch_nama}</div>
                  <div className="text-xs text-stone-500">
                    <Ikon i={LockIcon} /> {s.ditutup_oleh || "—"}
                    {s.ditutup_pada
                      ? ` · ${formatTanggalRingkas(s.ditutup_pada)} ${formatWaktu(s.ditutup_pada)}`
                      : ""}
                  </div>
                  {s.catatan && <div className="mt-0.5 text-xs text-stone-500"><Ikon i={NotebookPenIcon} /> {s.catatan}</div>}
                </div>
                <div className="shrink-0 text-right">
                  <div className={`text-sm font-bold ${info.warna}`}>{info.label}</div>
                  <div className="text-xs text-stone-400">
                    fisik {formatRupiah(s.uang_fisik)} · sistem {formatRupiah(s.kas_sistem)}
                  </div>
                  <div className="mt-0.5 text-xs font-medium text-orange-600">Putuskan ›</div>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

function Stat({
  label,
  value,
  warna = "text-stone-800",
  catatan,
}: {
  label: string;
  value: string;
  warna?: string;
  /** keterangan kecil di bawah angka — dipakai saat angkanya perlu dijelaskan */
  catatan?: ReactNode;
}) {
  return (
    <div className="rounded-lg bg-stone-50 p-2.5">
      <div className="text-xs text-stone-500">{label}</div>
      <div className={`mt-0.5 text-sm font-bold ${warna}`}>{value}</div>
      {catatan && <div className="mt-0.5 text-[11px] leading-tight text-stone-500">{catatan}</div>}
    </div>
  );
}

/** Satu kartu cabang: status kasir + rekap hari ini + jam operasional (editable). */
function KartuCabang({
  row,
  onRiwayat,
}: {
  row: ShiftPantauRow;
  onRiwayat: () => void;
}) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState(false);
  /**
   * Nilai awal ini SEKALI PAKAI — `useState` hanya memakainya saat komponen
   * pertama dipasang, dan kartu ini tak pernah dipasang ulang: kuncinya
   * `branch_id` yang tetap, sementara halamannya menarik `/shift/pantau` tiap
   * 60 detik. Jadi isinya membeku pada keadaan saat halaman dibuka, bisa
   * berjam-jam lalu. Karena itu editor di bawah MENYEMAI ULANG saat dibuka.
   */
  const [jamBuka, setJamBuka] = useState(row.jam_buka ?? "");
  const [jamTutup, setJamTutup] = useState(row.jam_tutup ?? "");

  const simpan = useMutation({
    mutationFn: () =>
      api(`/cabang/${row.branch_id}`, {
        method: "PATCH",
        body: { jam_buka: jamBuka || null, jam_tutup: jamTutup || null },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shift-pantau"] });
      qc.invalidateQueries({ queryKey: ["cabang"] });
      setEdit(false);
    },
  });

  const buka = row.shift_id != null;

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-bold text-stone-800"><Ikon i={MapPinIcon} /> {row.branch_nama}</div>
          <div className="mt-0.5 text-xs text-stone-500">
            Jam operasional:{" "}
            {row.jam_buka || row.jam_tutup ? (
              <b className="text-stone-700">
                {row.jam_buka ?? "—"}–{row.jam_tutup ?? "—"}
              </b>
            ) : (
              <span className="text-stone-400">belum diatur</span>
            )}
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
            buka ? "bg-green-100 text-green-700" : "bg-stone-200 text-stone-600"
          }`}
        >
          {buka ? "Kasir Buka" : "Kasir Tutup"}
        </span>
      </div>

      {/* Tanda peringatan operasional */}
      {(row.telat_buka || row.lupa_tutup || row.terbuka_lama) && (
        <div className="mt-2 space-y-1">
          {row.telat_buka && (
            <div className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700">
              <Ikon i={TriangleAlertIcon} /> Telat buka — sudah lewat jam buka tapi kasir belum dibuka hari ini
            </div>
          )}
          {row.lupa_tutup && (
            <div className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">
              <Ikon i={TriangleAlertIcon} /> Lupa tutup — kasir masih terbuka padahal sudah lewat jam tutup
            </div>
          )}
          {row.terbuka_lama && (
            <div className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700">
              <Ikon i={TriangleAlertIcon} /> Shift terbuka lebih dari 24 jam — tutup kasir lalu buka shift baru
            </div>
          )}
        </div>
      )}

      {/* Siapa buka (bila terbuka) */}
      {buka && (
        <div className="mt-2 text-xs text-stone-500">
          <Ikon i={LockOpenIcon} /> Dibuka oleh <b className="text-stone-700">{row.dibuka_oleh}</b>
          {/* Tanggal + jam: shift bisa berumur lebih dari sehari. */}
          {row.dibuka_pada ? ` · ${formatTanggalJam(row.dibuka_pada)}` : ""}
        </div>
      )}

      {/* Rekap hari ini */}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Transaksi hari ini" value={`${row.jumlah_transaksi}×`} />
        <Stat label="Penjualan tunai" value={formatRupiah(row.penjualan_tunai)} />
        <Stat label="Non-tunai" value={formatRupiah(row.penjualan_nontunai)} />
        {/*
          DUA JENDELA DI SATU KARTU. Tiga angka di kiri berjendela HARI INI;
          kas laci hanya milik shift yang sedang berjalan. Pada cabang bershift
          dua keduanya memang berbeda — uang shift pagi sudah dihitung dan
          diangkat saat tutup kasir — dan tanpa keterangan ini selisihnya
          terbaca sebagai salah hitung, di layar yang justru dipakai memantau
          kejujuran kas.
        */}
        <Stat
          label="Kas seharusnya"
          value={buka ? formatRupiah(row.kas_sistem) : "—"}
          catatan={
            buka && row.penjualan_tunai_shift != null && row.modal_awal != null ? (
              /* Kas seharusnya = modal awal + tunai shift ini. Dulu ditulis
                 "sisanya dari shift yang sudah ditutup" padahal belum ada shift
                 yang ditutup — selisih itu modal awal (laporan uji 31 Okt 2026). */
              <>
                modal awal {formatRupiah(row.modal_awal)} + tunai shift ini{" "}
                {formatRupiah(row.penjualan_tunai_shift)} + mutasi bersih{" "}
                {formatRupiah(row.kas_sistem - row.modal_awal - row.penjualan_tunai_shift)}
              </>
            ) : undefined
          }
        />
      </div>

      {/* Aksi */}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onRiwayat} className={btnSecondary}>
          <Ikon i={HistoryIcon} /> Riwayat shift
        </button>
        {!edit && (
          /*
            SEMAI ULANG SAAT DIBUKA — bukan sekadar `setEdit(true)`.
            Baris "Jam operasional" di atas dibaca dari `row`, jadi ia ikut
            hasil penarikan terbaru; isian di bawah tidak. Tanpa penyemaian
            ini keduanya bisa berbeda di layar yang sama: kartunya menampilkan
            08:00 yang baru diatur admin lain, editornya terbuka kosong.
            Menekan Simpan lalu mengirim yang kosong itu — dan kosong berarti
            `jam_buka` null, yang MEMATIKAN peringatan "telat buka"/"lupa
            tutup" cabang tersebut (`telat_buka` disyaratkan `Boolean(jam_buka)`).
            Tombol Batal di bawah memang sudah menyemai ulang; membukanya pun
            harus.
          */
          <button
            type="button"
            onClick={() => {
              setJamBuka(row.jam_buka ?? "");
              setJamTutup(row.jam_tutup ?? "");
              setEdit(true);
            }}
            className={btnSecondary}
          >
            <Ikon i={ClockIcon} /> Atur jam operasional
          </button>
        )}
      </div>

      {/* Editor jam operasional */}
      {edit && (
        <div className="mt-3 rounded-lg border border-stone-200 bg-stone-50 p-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-600">Jam buka</label>
              <input
                type="time"
                value={jamBuka}
                onChange={(e) => setJamBuka(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-600">Jam tutup</label>
              <input
                type="time"
                value={jamTutup}
                onChange={(e) => setJamTutup(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
          <ErrorText error={simpan.error} />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => simpan.mutate()}
              disabled={simpan.isPending}
              className={btnPrimary}
            >
              {simpan.isPending ? "Menyimpan…" : "Simpan"}
            </button>
            <button
              type="button"
              onClick={() => {
                setJamBuka(row.jam_buka ?? "");
                setJamTutup(row.jam_tutup ?? "");
                setEdit(false);
              }}
              className={btnSecondary}
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => {
                setJamBuka("");
                setJamTutup("");
              }}
              className="ml-auto text-xs text-stone-500 hover:underline"
            >
              Kosongkan
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}

/** Modal daftar riwayat shift satu cabang → klik untuk detail. */
function RiwayatCabangModal({
  branch,
  onClose,
  onDetail,
}: {
  branch: { id: string; nama: string } | null;
  onClose: () => void;
  onDetail: (id: string) => void;
}) {
  /*
   * PENANDA PEMOTONGAN, dan di modal inilah ia paling berarti: ini riwayat
   * UANG. Server memotong di 50 shift terakhir; tanpa penanda, owner yang
   * menggulir sampai bawah membaca daftar yang habis sebagai "cabang ini
   * memang belum pernah menutup shift sebelum itu".
   *
   * Terukur lewat rutenya sendiri sebelum diperbaiki: 51 shift tertutup di
   * satu cabang → balasannya 50 baris, tanpa header, tanpa medan.
   */
  const [terpotong, setTerpotong] = useState<number | null>(null);
  const { data, error: gagal } = useQuery({
    queryKey: ["shift-riwayat", branch?.id],
    queryFn: () =>
      api<Shift[]>(`/shift?branch_id=${branch!.id}`, {
        bacaHeader: bacaTerpotong(setTerpotong),
      }),
    enabled: !!branch,
  });
  return (
    <Modal open={!!branch} onClose={onClose} title={`Riwayat Shift — ${branch?.nama ?? ""}`} lebar="max-w-xl">
      {/* `isLoading` sengaja tidak dipakai: bacaan yang GAGAL berakhir
          `isLoading === false` DAN `data === undefined`, jadi syarat lama
          jatuh ke cabang "kosong" dan menyatakan cabang ini tak pernah
          menutup shift — padahal daftarnya cuma tak terbaca. */}
      {!data ? (
        <SpinnerAtauGalat error={gagal} apa="Riwayat shift cabang" />
      ) : data.length === 0 ? (
        <div className="p-4 text-center text-sm text-stone-400">Belum ada shift ditutup di cabang ini.</div>
      ) : (
        <div className="space-y-2">
          {terpotong !== null && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              Menampilkan <b>{terpotong} shift terakhir</b>. Cabang ini punya shift yang{" "}
              <b>lebih lama</b> dan tidak ikut ditampilkan di sini.
            </div>
          )}
          {data.map((s) => {
            const info = selisihInfo(s.selisih);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onDetail(s.id)}
                className="block w-full rounded-lg border border-stone-200 p-3 text-left transition hover:border-orange-300 hover:bg-orange-50/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-stone-800">
                      {formatTanggalRingkas(s.dibuka_pada)} · {formatWaktu(s.dibuka_pada)} –{" "}
                      {s.ditutup_pada ? formatWaktu(s.ditutup_pada) : "—"}
                    </div>
                    <div className="text-xs text-stone-500">
                      <Ikon i={LockOpenIcon} /> {s.dibuka_oleh || "—"} · <Ikon i={LockIcon} /> {s.ditutup_oleh || "—"}
                    </div>
                    <div className="text-xs text-stone-400">
                      {s.jumlah_transaksi}× · tunai {formatRupiah(s.penjualan_tunai ?? 0)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className={`text-sm font-bold ${info.warna}`}>{info.label}</div>
                    {/* selisih yang belum diputuskan owner — biar tak terlewat */}
                    {s.status_selisih === "menunggu" && (
                      <div className="mt-0.5 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                        <Ikon i={HourglassIcon} /> Perlu ACC
                      </div>
                    )}
                    <div className="mt-0.5 text-xs font-medium text-orange-600">Detail ›</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

/**
 * Operasional Cabang (owner/admin): pantau status kasir tiap cabang store,
 * penjualan hari ini, jam operasional (dengan tanda telat buka / lupa tutup),
 * plus riwayat shift & detail per shift. Read-only atas shift — buka/tutup
 * tetap dilakukan kasir di cabang.
 */
export function OperasionalPage() {
  const { data, error: gagalPantau } = useQuery({
    queryKey: ["shift-pantau"],
    queryFn: () => api<ShiftPantauRow[]>("/shift/pantau"),
    refetchInterval: 60_000,
  });
  const [riwayatBranch, setRiwayatBranch] = useState<{ id: string; nama: string } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  return (
    <div className="max-w-4xl">
      <PageTitle><Ikon i={ClockIcon} /> Operasional Cabang</PageTitle>
      <p className="mb-4 text-sm text-stone-500">
        Pantau status kasir tiap cabang, penjualan hari ini, dan jam operasional. Sistem menandai
        cabang yang <b>telat buka</b> atau <b>lupa tutup</b> kasir. Buka/tutup kasir tetap dilakukan
        oleh kasir di cabang.
      </p>

      <PerluAccPanel onDetail={setDetailId} />

      {/* `isLoading` sengaja tidak dipakai: bacaan yang GAGAL berakhir
          `isLoading === false` DAN `data === undefined`. Dengan `data = []`,
          syarat lama jatuh ke cabang kosong dan menyuruh owner "Tambahkan
          cabang di Pengaturan → Cabang" — menyatakan perusahaannya tak punya
          cabang sama sekali, lalu menyuruh membuat yang sudah ada. */}
      {!data ? (
        <SpinnerAtauGalat error={gagalPantau} apa="Pantauan operasional cabang" />
      ) : data.length === 0 ? (
        <Card className="p-8 text-center text-sm text-stone-400">
          Belum ada cabang store. Tambahkan cabang di Pengaturan → Cabang.
        </Card>
      ) : (
        <div className="space-y-3">
          {data.map((row) => (
            <KartuCabang
              key={row.branch_id}
              row={row}
              onRiwayat={() => setRiwayatBranch({ id: row.branch_id, nama: row.branch_nama })}
            />
          ))}
        </div>
      )}

      <RiwayatCabangModal
        branch={riwayatBranch}
        onClose={() => setRiwayatBranch(null)}
        onDetail={(id) => setDetailId(id)}
      />
      <ShiftDetailModal shiftId={detailId} onClose={() => setDetailId(null)} />
    </div>
  );
}
