import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  seninDari,
  tambahHari,
  type JadwalGridDto,
  type JadwalSel,
  type SalinJadwalDto,
  type ShiftKerjaRow,
  type SimpanJadwalDto,
} from "@kakarut/shared";
import { Card, ErrorText, PageTitle, Spinner, btnPrimary, btnSecondary, inputClass } from "../../components/ui";
import { useBranch } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { hariIniWIB } from "../../lib/format";
import { Ikon } from "../../components/Ikon";
import { CopyIcon } from "lucide-react";

/**
 * JADWAL KERJA (owner/admin/HRD, 2026-12-11). Grid satu minggu: karyawan ×
 * Senin–Minggu. Tiap sel: belum dijadwalkan, Libur, atau salah satu shift.
 * Perubahan ditampung dulu di layar, lalu disimpan sekaligus.
 *
 * Yang memakai jadwal hanya Rekap Absen (terlambat, libur, di luar jadwal).
 * Penggajian tidak — itu keputusan pemilik.
 */

const NAMA_HARI = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
/** Nilai select: "" = belum, "libur", atau id shift. */
type IsiSel = string;

const isiDari = (s: JadwalSel | undefined): IsiSel => (!s ? "" : s.libur ? "libur" : (s.shift_id ?? "?"));

export function JadwalKerjaPage() {
  const qc = useQueryClient();
  const { cabang } = useBranch();
  const [senin, setSenin] = useState(() => seninDari(hariIniWIB()));
  const [cabangFilter, setCabangFilter] = useState("all");
  /** draf perubahan: `user_id|tanggal` → isi baru */
  const [draf, setDraf] = useState<Record<string, IsiSel>>({});
  const [pesan, setPesan] = useState<string | null>(null);

  const minggu = useMemo(() => Array.from({ length: 7 }, (_, i) => tambahHari(senin, i)), [senin]);
  const akhir = minggu[6];

  const { data: grid, isLoading, error } = useQuery({
    queryKey: ["jadwal-kerja", senin, cabangFilter],
    queryFn: () => api<JadwalGridDto>(`/jadwal-kerja?dari=${senin}&sampai=${akhir}&branch_id=${cabangFilter}`),
  });
  const { data: shifts = [], error: gagalShift } = useQuery({
    queryKey: ["jadwal-shift"],
    queryFn: () => api<ShiftKerjaRow[]>("/jadwal-kerja/shift"),
  });
  const shiftAktif = shifts.filter((s) => s.aktif);

  const petaSel = useMemo(() => {
    const m = new Map<string, JadwalSel>();
    for (const s of grid?.sel ?? []) m.set(`${s.user_id}|${s.tanggal}`, s);
    return m;
  }, [grid]);

  const segarkan = () => {
    qc.invalidateQueries({ queryKey: ["jadwal-kerja"] });
    qc.invalidateQueries({ queryKey: ["rekap-absen"] });
  };

  const simpan = useMutation({
    mutationFn: () =>
      api<SimpanJadwalDto>("/jadwal-kerja", {
        method: "PUT",
        body: {
          sel: Object.entries(draf).map(([k, isi]) => {
            const [user_id, tanggal] = k.split("|");
            return isi === ""
              ? { user_id, tanggal, isi: "kosong" }
              : isi === "libur"
                ? { user_id, tanggal, isi: "libur" }
                : { user_id, tanggal, isi: "shift", shift_id: isi };
          }),
        },
      }),
    onSuccess: (r) => {
      setDraf({});
      setPesan(`Tersimpan: ${r.disimpan} sel diisi, ${r.dihapus} dikosongkan.`);
      segarkan();
    },
  });

  const salin = useMutation({
    mutationFn: () =>
      api<SalinJadwalDto>("/jadwal-kerja/salin", {
        method: "POST",
        body: {
          dari: tambahHari(senin, -7),
          ke: senin,
          jumlah_hari: 7,
          branch_id: cabangFilter === "all" ? null : cabangFilter,
          timpa: false,
        },
      }),
    onSuccess: (r) => {
      setPesan(
        r.disalin === 0 && r.dilewati === 0
          ? "Minggu lalu belum ada jadwalnya — tidak ada yang disalin."
          : `Disalin ${r.disalin} sel dari minggu lalu${r.dilewati ? `; ${r.dilewati} sel yang sudah terisi dibiarkan` : ""}.`,
      );
      segarkan();
    },
  });

  const jumlahDraf = Object.keys(draf).length;
  const pindahMinggu = (n: number) => {
    if (jumlahDraf > 0 && !confirm("Perubahan yang belum disimpan akan hilang. Lanjut?")) return;
    setDraf({});
    setPesan(null);
    setSenin(tambahHari(senin, n * 7));
  };

  const ubah = (userId: string, tanggal: string, isi: IsiSel) => {
    const k = `${userId}|${tanggal}`;
    const asli = isiDari(petaSel.get(k));
    setDraf((d) => {
      const baru = { ...d };
      if (isi === asli) delete baru[k];
      else baru[k] = isi;
      return baru;
    });
  };

  const isiSekarang = (userId: string, tanggal: string): IsiSel => {
    const k = `${userId}|${tanggal}`;
    return k in draf ? draf[k] : isiDari(petaSel.get(k));
  };

  const warnaSel = (isi: IsiSel, berubah: boolean) =>
    `${inputClass} !px-1 !py-1 text-xs ${
      isi === "" ? "text-stone-400" : isi === "libur" ? "bg-stone-100 text-stone-600" : "bg-green-50 text-green-800"
    } ${berubah ? "!ring-2 !ring-orange-400" : ""}`;

  return (
    <div>
      <PageTitle>Jadwal Kerja</PageTitle>

      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <div className="flex items-center gap-2">
          <button className={btnSecondary} onClick={() => pindahMinggu(-1)} data-testid="jadwal-minggu-lalu">
            ←
          </button>
          <div className="text-sm font-medium text-stone-700" data-testid="jadwal-rentang">
            {senin} s/d {akhir}
          </div>
          <button className={btnSecondary} onClick={() => pindahMinggu(1)} data-testid="jadwal-minggu-depan">
            →
          </button>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-500">Cabang</label>
          <select
            value={cabangFilter}
            onChange={(e) => {
              setDraf({});
              setCabangFilter(e.target.value);
            }}
            className={inputClass}
            data-testid="jadwal-cabang"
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
        <button
          className={btnSecondary}
          onClick={() => salin.mutate()}
          disabled={salin.isPending || jumlahDraf > 0}
          title={jumlahDraf > 0 ? "Simpan dulu perubahan di layar" : undefined}
          data-testid="jadwal-salin"
        >
          {salin.isPending ? "Menyalin…" : <><Ikon i={CopyIcon} /> Salin dari minggu lalu</>}
        </button>
        <button
          className={btnPrimary}
          onClick={() => simpan.mutate()}
          disabled={simpan.isPending || jumlahDraf === 0}
          data-testid="jadwal-simpan"
        >
          {simpan.isPending ? "Menyimpan…" : `Simpan${jumlahDraf ? ` (${jumlahDraf})` : ""}`}
        </button>
      </Card>

      <ErrorText error={simpan.error} />
      <ErrorText error={salin.error} />
      {pesan && (
        <div className="mb-3 rounded-lg bg-green-50 px-4 py-2 text-sm text-green-800" data-testid="jadwal-pesan">
          {pesan}
        </div>
      )}
      {gagalShift ? (
        <Card className="mb-3 p-3">
          <ErrorText error={gagalShift} />
        </Card>
      ) : (
        shiftAktif.length === 0 && (
          <div className="mb-3 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800">
            Belum ada shift aktif. Buat dulu shift-nya (mis. Pagi 07:00–15:00) di bagian <b>Daftar shift</b> di
            bawah.
          </div>
        )
      )}

      {error ? (
        <Card className="p-4">
          <ErrorText error={error} />
          <div className="mt-2 text-sm text-stone-500">Jadwal tidak dapat dimuat.</div>
        </Card>
      ) : isLoading || !grid ? (
        <Spinner />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-stone-50 text-left">
              <tr>
                <th className="sticky left-0 z-10 bg-stone-50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
                  Karyawan
                </th>
                {minggu.map((t, i) => (
                  <th key={t} className="min-w-[7.5rem] px-1 py-2 text-center text-xs font-medium text-stone-500">
                    {NAMA_HARI[i]} {Number(t.slice(8))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {grid.karyawan.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-sm text-stone-400">
                    Belum ada karyawan di cabang ini.
                  </td>
                </tr>
              )}
              {grid.karyawan.map((k) => (
                <tr key={k.user_id}>
                  <td className="sticky left-0 z-10 max-w-[12rem] bg-white px-3 py-2 font-medium text-stone-800">
                    <span className="block truncate">{k.nama}</span>
                    {k.cabang && <span className="block text-xs font-normal text-stone-400">{k.cabang}</span>}
                  </td>
                  {minggu.map((t) => {
                    const isi = isiSekarang(k.user_id, t);
                    const sel = petaSel.get(`${k.user_id}|${t}`);
                    // Sel yang shift-nya sudah tak ada di daftar (dihapus /
                    // nonaktif) tetap ditampilkan apa adanya, dari salinannya.
                    const yatim = isi !== "" && isi !== "libur" && !shiftAktif.some((s) => s.id === isi);
                    return (
                      <td key={t} className="p-1">
                        <select
                          value={isi}
                          onChange={(e) => ubah(k.user_id, t, e.target.value)}
                          className={warnaSel(isi, `${k.user_id}|${t}` in draf)}
                          data-testid={`jadwal-sel-${k.user_id}-${t}`}
                        >
                          <option value="">—</option>
                          <option value="libur">Libur</option>
                          {shiftAktif.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.nama} {s.jam_mulai}–{s.jam_selesai}
                            </option>
                          ))}
                          {yatim && sel && (
                            <option value={isi}>
                              {sel.nama_shift} {sel.jam_mulai}–{sel.jam_selesai}
                            </option>
                          )}
                        </select>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <div className="mt-3 rounded-lg bg-blue-50 px-4 py-3 text-sm text-blue-800">
        <b>—</b> = belum dijadwalkan: rekap absen memakai aturan lama (dianggap hari kerja). <b>Libur</b>: tidak
        absen pada hari itu tidak dihitung tidak hadir. Jam shift disalin ke jadwal saat disimpan, jadi mengubah
        shift kelak tidak mengubah jadwal yang sudah tersusun. Penggajian tidak memakai jadwal ini.
      </div>

      <DaftarShift shifts={shifts} />
    </div>
  );
}

function DaftarShift({ shifts }: { shifts: ShiftKerjaRow[] }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ nama: "", jam_mulai: "07:00", jam_selesai: "15:00", toleransi: "10" });

  const tambah = useMutation({
    mutationFn: () =>
      api<ShiftKerjaRow>("/jadwal-kerja/shift", {
        method: "POST",
        body: {
          nama: form.nama,
          jam_mulai: form.jam_mulai,
          jam_selesai: form.jam_selesai,
          toleransi_telat_menit: Number(form.toleransi) || 0,
        },
      }),
    onSuccess: () => {
      setForm({ ...form, nama: "" });
      qc.invalidateQueries({ queryKey: ["jadwal-shift"] });
    },
  });

  const ubahAktif = useMutation({
    mutationFn: (s: ShiftKerjaRow) =>
      api<ShiftKerjaRow>(`/jadwal-kerja/shift/${s.id}`, {
        method: "PUT",
        body: {
          nama: s.nama,
          jam_mulai: s.jam_mulai,
          jam_selesai: s.jam_selesai,
          toleransi_telat_menit: s.toleransi_telat_menit,
          aktif: !s.aktif,
        },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["jadwal-shift"] }),
  });

  return (
    <Card className="mt-4 p-4">
      <div className="mb-2 font-semibold text-stone-800">Daftar shift</div>
      <ul className="mb-3 divide-y divide-stone-100 text-sm">
        {shifts.length === 0 && <li className="py-2 text-stone-400">Belum ada shift.</li>}
        {shifts.map((s) => (
          <li key={s.id} className="flex items-center justify-between py-2" data-testid={`shift-${s.id}`}>
            <span className={s.aktif ? "text-stone-800" : "text-stone-400 line-through"}>
              <b>{s.nama}</b> {s.jam_mulai}–{s.jam_selesai}
              <span className="ml-2 text-xs text-stone-500">toleransi {s.toleransi_telat_menit} menit</span>
            </span>
            <button
              className="text-sm font-medium text-orange-600 hover:underline"
              onClick={() => ubahAktif.mutate(s)}
              disabled={ubahAktif.isPending}
            >
              {s.aktif ? "Nonaktifkan" : "Aktifkan"}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          tambah.mutate();
        }}
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-500">Nama</label>
          <input
            value={form.nama}
            onChange={(e) => setForm({ ...form, nama: e.target.value })}
            placeholder="mis. Pagi"
            maxLength={40}
            required
            className={inputClass}
            data-testid="shift-nama"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-500">Mulai</label>
          <input
            type="time"
            value={form.jam_mulai}
            onChange={(e) => setForm({ ...form, jam_mulai: e.target.value })}
            required
            className={inputClass}
            data-testid="shift-mulai"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-500">Selesai</label>
          <input
            type="time"
            value={form.jam_selesai}
            onChange={(e) => setForm({ ...form, jam_selesai: e.target.value })}
            required
            className={inputClass}
            data-testid="shift-selesai"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-500">Toleransi telat (menit)</label>
          <input
            type="number"
            min={0}
            max={240}
            value={form.toleransi}
            onChange={(e) => setForm({ ...form, toleransi: e.target.value })}
            className={`${inputClass} w-24`}
            data-testid="shift-toleransi"
          />
        </div>
        <button type="submit" className={btnPrimary} disabled={tambah.isPending} data-testid="shift-tambah">
          {tambah.isPending ? "Menyimpan…" : "+ Tambah shift"}
        </button>
      </form>
      <ErrorText error={tambah.error} />
      <ErrorText error={ubahAktif.error} />
      <div className="mt-2 text-xs text-stone-500">
        Selesai lebih awal dari mulai = shift melewati tengah malam (mis. 22:00–06:00).
      </div>
    </Card>
  );
}
