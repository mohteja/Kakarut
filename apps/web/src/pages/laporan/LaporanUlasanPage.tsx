import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  BATAS_ULASAN_BURUK,
  MAKS_KOMENTAR_ULASAN,
  type LaporanUlasanDto,
  type UlasanItemDto,
  type UlasanKelompok,
} from "@kakarut/shared";
import {
  Card,
  ErrorText,
  PageTitle,
  Spinner,
  btnPrimary,
  btnSecondary,
  inputClass,
  tdClass,
  thClass,
} from "../../components/ui";
import { useBranch } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { formatAngka, formatTanggal, formatTanggalJam } from "../../lib/format";
import { LaporanTabs } from "./LaporanTabs";
import { PilihPeriode, usePeriodeLaporan } from "./PilihPeriode";

const bintang = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);
const rata = (n: number | null) => (n == null ? "–" : formatAngka(n, 1));

function TabelKelompok({ judul, rows, uji }: { judul: string; rows: UlasanKelompok[]; uji: string }) {
  if (!rows.length) return null;
  return (
    <Card className="overflow-x-auto" data-testid={uji}>
      <div className="border-b border-stone-200 px-4 py-2 text-sm font-semibold text-stone-700">{judul}</div>
      <table className="w-full">
        <thead className="border-b border-stone-200 bg-stone-50">
          <tr>
            <th className={thClass}>{judul.replace("Per ", "")}</th>
            <th className={`${thClass} text-right`}>Ulasan</th>
            <th className={`${thClass} text-right`}>Rata-rata</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((r) => (
            <tr key={r.kunci}>
              <td className={tdClass}>{uji === "ulasan-per-hari" ? formatTanggal(r.nama) : r.nama || "—"}</td>
              <td className={`${tdClass} text-right`}>{r.jumlah}</td>
              <td className={`${tdClass} text-right ${r.rata <= BATAS_ULASAN_BURUK ? "text-red-600" : ""}`}>
                ★ {rata(r.rata)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function BarisUlasan({ u }: { u: UlasanItemDto }) {
  const client = useQueryClient();
  const [buka, setBuka] = useState(false);
  const [catatan, setCatatan] = useState("");
  const simpan = useMutation({
    mutationFn: () =>
      api<UlasanItemDto>(`/laporan/ulasan/${u.id}/tindak-lanjut`, {
        method: "PATCH",
        body: { catatan: catatan.trim() },
      }),
    onSuccess: async () => {
      setBuka(false);
      await Promise.all(
        [["laporan-ulasan"], ["ulasan-ringkas"]].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
    },
  });
  const buruk = u.rating <= BATAS_ULASAN_BURUK;
  const terbuka = buruk && !u.ditindaklanjuti_at;
  return (
    <div className={`p-3 ${terbuka ? "bg-red-50" : ""}`} data-testid="baris-ulasan">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span
          className={`text-lg ${buruk ? "text-red-500" : "text-amber-500"}`}
          aria-label={`${u.rating} bintang`}
        >
          {bintang(u.rating)}
        </span>
        <span className="text-xs text-stone-500">
          {u.nomor} · {u.cabang} · {u.kasir ?? "—"} · {formatTanggalJam(u.diubah_at)}
        </span>
      </div>
      {u.komentar && <div className="mt-1 whitespace-pre-wrap text-sm text-stone-700">{u.komentar}</div>}
      {u.ditindaklanjuti_at ? (
        <div className="mt-2 rounded bg-green-50 px-2 py-1 text-xs text-green-800">
          ✓ Ditindaklanjuti {u.ditindaklanjuti_oleh ?? ""} · {formatTanggalJam(u.ditindaklanjuti_at)}
          {u.catatan_tindak_lanjut && <> — {u.catatan_tindak_lanjut}</>}
        </div>
      ) : buruk && !buka ? (
        <button
          type="button"
          className={`${btnSecondary} mt-2`}
          data-testid="tindak-lanjut"
          onClick={() => setBuka(true)}
        >
          Tandai sudah ditindaklanjuti
        </button>
      ) : null}
      {buka && (
        <div className="mt-2 space-y-2">
          <textarea
            className={`${inputClass} min-h-16`}
            placeholder="Apa yang sudah dilakukan? (mis. menghubungi pelanggan, menegur dapur)"
            maxLength={MAKS_KOMENTAR_ULASAN}
            value={catatan}
            data-testid="catatan-tindak-lanjut"
            onChange={(e) => setCatatan(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              type="button"
              className={btnPrimary}
              disabled={!catatan.trim() || simpan.isPending}
              data-testid="simpan-tindak-lanjut"
              onClick={() => simpan.mutate()}
            >
              Simpan
            </button>
            <button type="button" className={btnSecondary} onClick={() => setBuka(false)}>
              Batal
            </button>
          </div>
          <ErrorText error={simpan.error} />
        </div>
      )}
    </div>
  );
}

/**
 * LAPORAN ULASAN PELANGGAN — bintang & komentar dari tautan struk, per hari,
 * per cabang, dan per kasir. Ulasan 1–2 bintang yang belum ditindaklanjuti
 * didahulukan, dan jumlahnya jadi lencana merah di menu Laporan.
 */
export function LaporanUlasanPage() {
  const { cabang } = useBranch();
  const periode = usePeriodeLaporan();
  const { dari, sampai } = periode;
  const [cabangFilter, setCabangFilter] = useState("all");
  const {
    data: lap,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["laporan-ulasan", dari, sampai, cabangFilter],
    queryFn: () =>
      api<LaporanUlasanDto>(`/laporan/ulasan?dari=${dari}&sampai=${sampai}&branch_id=${cabangFilter}`),
  });
  const maksBintang = Math.max(1, ...(lap?.ringkas.per_bintang ?? [0]));

  return (
    <div>
      <PageTitle>Laporan</PageTitle>
      <LaporanTabs />
      <div className="mb-3 text-sm text-stone-500">
        {dari === sampai ? formatTanggal(dari) : `${formatTanggal(dari)} – ${formatTanggal(sampai)}`}
      </div>
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <PilihPeriode periode={periode} />
        {cabang.length > 0 && (
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-500">Cabang</label>
            <select
              value={cabangFilter}
              onChange={(e) => setCabangFilter(e.target.value)}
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

      {isLoading ? (
        <Spinner />
      ) : error || !lap ? (
        <Card className="p-4">
          <ErrorText error={error ?? new Error("Laporan tidak dapat dimuat")} />
        </Card>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">Rata-rata</div>
              <div className="mt-1 text-xl font-bold text-amber-500" data-testid="rata-ulasan">
                ★ {rata(lap.ringkas.rata)}
              </div>
              <div className="text-[11px] text-stone-400">{lap.ringkas.jumlah} ulasan</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Buruk belum ditangani
              </div>
              <div className="mt-1 text-xl font-bold text-red-600" data-testid="buruk-terbuka">
                {lap.buruk_terbuka}
              </div>
              <div className="text-[11px] text-stone-400">1–2 bintang, semua periode</div>
            </Card>
            <Card className="col-span-2 p-4">
              {[5, 4, 3, 2, 1].map((n) => {
                const j = lap.ringkas.per_bintang[n - 1] ?? 0;
                return (
                  <div key={n} className="flex items-center gap-2 text-xs">
                    <span className="w-8 text-stone-500">{n}★</span>
                    <div className="h-2 flex-1 rounded bg-stone-100">
                      <div
                        className={`h-2 rounded ${n <= BATAS_ULASAN_BURUK ? "bg-red-400" : "bg-amber-400"}`}
                        style={{ width: `${(j / maksBintang) * 100}%` }}
                      />
                    </div>
                    <span className="w-8 text-right text-stone-600">{j}</span>
                  </div>
                );
              })}
            </Card>
          </div>
          {lap.ringkas.jumlah === 0 ? (
            <Card className="p-6 text-center text-sm text-stone-500">
              Belum ada ulasan di periode ini. Nyalakan ulasan pelanggan di Pengaturan → Printer &amp; Struk.
            </Card>
          ) : (
            <>
              <div className="mb-4 grid gap-4 lg:grid-cols-3">
                <TabelKelompok judul="Per cabang" rows={lap.per_cabang} uji="ulasan-per-cabang" />
                <TabelKelompok judul="Per kasir" rows={lap.per_kasir} uji="ulasan-per-kasir" />
                <TabelKelompok judul="Per hari" rows={lap.per_hari} uji="ulasan-per-hari" />
              </div>
              <Card className="divide-y divide-stone-100">
                {lap.items.map((u) => (
                  <BarisUlasan key={u.id} u={u} />
                ))}
              </Card>
              {lap.terpotong && (
                <div className="mt-2 text-xs text-stone-500">
                  Daftar dipotong {lap.items.length} ulasan teratas — persempit periode untuk melihat sisanya.
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
