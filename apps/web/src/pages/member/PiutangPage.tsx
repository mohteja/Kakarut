import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  angkaDari,
  type DaftarPiutangDto,
  type PelunasanPiutangHasil,
  type PiutangMemberDetail,
  type RiwayatPiutang,
} from "@kakarut/shared";
import { Card, ErrorText, PageTitle, Spinner, btnPrimary, btnSecondary, inputClass } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import { formatRupiah, formatTanggalJam } from "../../lib/format";
import { uuidV4 } from "../../lib/idempoten";
import { Ikon } from "../../components/Ikon";
import { BanknoteIcon, LandmarkIcon, SmartphoneIcon } from "lucide-react";

/**
 * PIUTANG MEMBER — siapa masih berutang, berapa batasnya, dan terima pelunasan.
 *
 * Kasir melihat & menerima pelunasan (tunai masuk kas shift yang sedang buka);
 * batas piutang hanya owner/admin yang mengatur. Saldo dihitung server dari
 * buku `mutasi_piutang` — halaman ini tak pernah menjumlah sendiri.
 */
export function PiutangPage() {
  const [cari, setCari] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);
  const q = cari.trim();
  const daftar = useQuery({
    queryKey: ["piutang", { q }],
    queryFn: () =>
      api<DaftarPiutangDto>(q ? `/piutang?q=${encodeURIComponent(q)}` : "/piutang"),
    placeholderData: (sebelumnya) => sebelumnya,
  });

  return (
    <div className="space-y-4">
      <PageTitle>Piutang Member</PageTitle>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs text-stone-500">Total piutang member</div>
            <div className="text-2xl font-bold text-amber-700" data-testid="total-piutang">
              {formatRupiah(daftar.data?.total_piutang ?? 0)}
            </div>
            {(daftar.data?.total_deposit ?? 0) > 0 && (
              <div className="text-xs text-stone-500" data-testid="total-deposit">
                Deposit member {formatRupiah(daftar.data!.total_deposit)}
              </div>
            )}
          </div>
          <input
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            placeholder="Cari nama / No. WA member"
            aria-label="Cari member piutang"
            className={`${inputClass} max-w-xs`}
          />
        </div>
        <p className="mt-2 text-xs text-stone-500">
          {q
            ? "Hasil pencarian semua member."
            : "Menampilkan member yang masih berutang atau sudah diberi batas piutang. Cari nama untuk mengatur batas member lain."}
        </p>
      </Card>

      <ErrorText error={daftar.error} />
      {daftar.isLoading ? (
        <Spinner />
      ) : (
        <Card>
          {(daftar.data?.items ?? []).length === 0 ? (
            <div className="py-6 text-center text-sm text-stone-500">Belum ada piutang member.</div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-stone-500">
                  <th className="py-2">Member</th>
                  <th className="py-2 text-right">Utang</th>
                  <th className="py-2 text-right">Batas</th>
                  <th className="py-2 text-right">Terakhir</th>
                </tr>
              </thead>
              <tbody>
                {daftar.data!.items.map((m) => (
                  <tr
                    key={m.id}
                    className="cursor-pointer border-b border-stone-100 hover:bg-stone-50"
                    onClick={() => setDetailId(m.id)}
                    data-testid={`baris-piutang-${m.wa}`}
                  >
                    <td className="py-2">
                      <div className="font-medium">{m.nama}</div>
                      <div className="text-xs text-stone-500">{m.wa}</div>
                    </td>
                    <td className={`py-2 text-right tabular-nums ${m.saldo > 0 ? "font-semibold text-amber-700" : ""}`}>
                      {m.saldo < 0 ? `Deposit ${formatRupiah(-m.saldo)}` : formatRupiah(m.saldo)}
                    </td>
                    <td className="py-2 text-right tabular-nums">{m.batas > 0 ? formatRupiah(m.batas) : "—"}</td>
                    <td className="py-2 text-right text-xs text-stone-500">{m.terakhir ? formatTanggalJam(m.terakhir) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {daftar.data?.rows_terpotong && (
            <p className="mt-2 text-xs text-stone-500">
              Menampilkan {daftar.data.items.length} member teratas — cari nama untuk menemukan yang lain.
            </p>
          )}
        </Card>
      )}

      {detailId && <DetailPiutang id={detailId} onTutup={() => setDetailId(null)} />}
    </div>
  );
}

const LABEL_JENIS: Record<RiwayatPiutang["jenis"], string> = {
  penjualan: "Belanja (piutang)",
  refund: "Refund / batal",
  pelunasan: "Pelunasan",
};

function DetailPiutang({ id, onTutup }: { id: string; onTutup: () => void }) {
  const qc = useQueryClient();
  const role = useAuth().auth?.user.role;
  const bolehAturBatas = role === "owner" || role === "admin";
  const [pin, setPin] = useState("");
  const detail = useQuery({
    queryKey: ["piutang-member", id],
    queryFn: () => api<PiutangMemberDetail>(`/piutang/member/${id}`),
  });
  const segarkan = () => {
    void qc.invalidateQueries({ queryKey: ["piutang"] });
    void qc.invalidateQueries({ queryKey: ["piutang-member", id] });
  };

  const [batas, setBatas] = useState<string | null>(null);
  const simpanBatas = useMutation({
    mutationFn: (nilai: number) =>
      api(`/piutang/member/${id}/batas`, { method: "PUT", body: { batas_piutang: nilai } }),
    onSuccess: () => {
      setBatas(null);
      segarkan();
    },
  });

  const [nominal, setNominal] = useState("");
  const [metode, setMetode] = useState<"tunai" | "qris" | "transfer">("tunai");
  const [catatan, setCatatan] = useState("");
  const [hasil, setHasil] = useState<PelunasanPiutangHasil | null>(null);
  // Satu isian pelunasan = satu kunci idempoten; berubah isinya → kunci baru.
  const ref = useRef<string | null>(null);
  const lunasi = useMutation({
    mutationFn: (n: number) => {
      ref.current ??= uuidV4();
      return api<PelunasanPiutangHasil>("/piutang/pelunasan", {
        method: "POST",
        body: {
          client_ref: ref.current,
          member_id: id,
          metode,
          nominal: n,
          ...(catatan.trim() ? { catatan: catatan.trim() } : {}),
          ...(butuhPin ? { pin_owner: pin } : {}),
        },
      });
    },
    onSuccess: (h) => {
      ref.current = null;
      setHasil(h);
      setNominal("");
      setCatatan("");
      setPin("");
      segarkan();
    },
  });

  const d = detail.data;
  const nominalAngka = angkaDari(nominal);
  const nominalSah = Number.isInteger(nominalAngka) && nominalAngka > 0 && !!d && nominalAngka <= d.saldo;
  // QRIS/transfer oleh kasir: tak ada uang fisik untuk dicocokkan — PIN owner/admin.
  const butuhPin = role === "cashier" && metode !== "tunai";
  const batasAngka = batas === null ? NaN : angkaDari(batas);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-2 sm:items-center" role="dialog" aria-label="Detail piutang">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-4 shadow-xl">
        {detail.isLoading || !d ? (
          <>
            <ErrorText error={detail.error} />
            <Spinner />
          </>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-lg font-bold">{d.member.nama}</div>
                <div className="text-xs text-stone-500">{d.member.wa}</div>
              </div>
              <button type="button" className={btnSecondary} onClick={onTutup}>Tutup</button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg bg-amber-50 p-2">
                <div className="text-xs text-amber-800">{d.deposit > 0 ? "Deposit member" : "Utang"}</div>
                <div className="text-lg font-bold text-amber-700" data-testid="saldo-piutang">
                  {d.deposit > 0 ? `Deposit ${formatRupiah(d.deposit)}` : formatRupiah(d.saldo)}
                </div>
                {d.deposit > 0 && (
                  <div className="text-[11px] text-amber-800">Dipakai lebih dulu saat member bayar dengan piutang.</div>
                )}
              </div>
              <div className="rounded-lg bg-stone-50 p-2">
                <div className="text-xs text-stone-500">Batas piutang</div>
                <div className="text-lg font-bold">{d.batas > 0 ? formatRupiah(d.batas) : "Belum diatur"}</div>
                {d.batas > 0 && (
                  <div className="text-[11px] text-stone-500">Sisa {formatRupiah(d.sisa_batas)}</div>
                )}
              </div>
            </div>

            {bolehAturBatas && (
              <div className="space-y-1">
                {batas === null ? (
                  <button type="button" className={btnSecondary} onClick={() => setBatas(String(d.batas))}>
                    Ubah batas piutang
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <input
                      value={batas}
                      onChange={(e) => setBatas(e.target.value)}
                      inputMode="numeric"
                      aria-label="Batas piutang"
                      placeholder="0 = tak boleh berutang"
                      className={inputClass}
                    />
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={!Number.isInteger(batasAngka) || batasAngka < 0 || simpanBatas.isPending}
                      onClick={() => simpanBatas.mutate(batasAngka)}
                    >
                      Simpan
                    </button>
                    <button type="button" className={btnSecondary} onClick={() => setBatas(null)}>Batal</button>
                  </div>
                )}
                <ErrorText error={simpanBatas.error} />
              </div>
            )}

            {d.saldo > 0 && (
              <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3" data-testid="form-pelunasan">
                <div className="text-sm font-semibold text-emerald-900">Terima pelunasan</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["tunai", "qris", "transfer"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => { ref.current = null; setMetode(m); }}
                      className={`rounded-lg border px-2 py-1.5 text-sm font-medium ${
                        metode === m ? "border-emerald-600 bg-emerald-600 text-white" : "border-stone-300 bg-white text-stone-600"
                      }`}
                    >
                      {m === "tunai" ? <><Ikon i={BanknoteIcon} /> Tunai</> : m === "qris" ? <><Ikon i={SmartphoneIcon} /> QRIS</> : <><Ikon i={LandmarkIcon} /> Transfer</>}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    value={nominal}
                    onChange={(e) => { ref.current = null; setNominal(e.target.value); }}
                    inputMode="numeric"
                    aria-label="Nominal pelunasan"
                    placeholder="Nominal"
                    className={inputClass}
                  />
                  <button type="button" className={btnSecondary} onClick={() => { ref.current = null; setNominal(String(d.saldo)); }}>
                    Lunas
                  </button>
                </div>
                <input
                  value={catatan}
                  onChange={(e) => { ref.current = null; setCatatan(e.target.value.slice(0, 300)); }}
                  aria-label="Catatan pelunasan"
                  placeholder="Catatan (opsional)"
                  className={inputClass}
                />
                {metode === "tunai" && (
                  <div className="text-[11px] text-emerald-800">Tunai dicatat sebagai kas masuk shift kasir yang sedang buka.</div>
                )}
                {butuhPin && (
                  <label className="block">
                    <span className="text-xs font-medium text-amber-900">PIN owner/admin (6 angka)</span>
                    <input
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      inputMode="numeric"
                      type="password"
                      autoComplete="off"
                      placeholder="Minta owner/admin mengetikkan PIN"
                      aria-label="PIN owner/admin"
                      className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm tracking-widest"
                    />
                  </label>
                )}
                {nominal && nominalAngka > d.saldo && (
                  <div className="text-[11px] text-red-700">Melebihi utang {formatRupiah(d.saldo)}.</div>
                )}
                <ErrorText error={lunasi.error} />
                <button
                  type="button"
                  className={`${btnPrimary} w-full`}
                  disabled={!nominalSah || lunasi.isPending || (butuhPin && pin.length !== 6)}
                  onClick={() => lunasi.mutate(nominalAngka)}
                >
                  {lunasi.isPending ? "Menyimpan…" : `Terima ${nominalSah ? formatRupiah(nominalAngka) : ""}`}
                </button>
              </div>
            )}
            {hasil && (
              <div className="rounded-lg bg-emerald-100 p-2 text-xs text-emerald-900" data-testid="hasil-pelunasan">
                Pelunasan {hasil.nomor} {formatRupiah(hasil.nominal)} tercatat. Sisa utang {formatRupiah(hasil.saldo_sesudah)}
                {hasil.masuk_kas_shift ? " · masuk kas shift" : ""}.
              </div>
            )}

            <div>
              <div className="mb-1 text-sm font-semibold">Riwayat</div>
              {d.riwayat.length === 0 ? (
                <div className="text-xs text-stone-500">Belum ada mutasi piutang.</div>
              ) : (
                <ul className="divide-y divide-stone-100 text-sm">
                  {d.riwayat.map((r) => (
                    <li key={r.id} className="flex items-start justify-between gap-2 py-1.5">
                      <div>
                        <div className="font-medium">{LABEL_JENIS[r.jenis]} · {r.nomor}</div>
                        <div className="text-[11px] text-stone-500">
                          {formatTanggalJam(r.waktu)}
                          {r.metode && r.jenis === "pelunasan" ? ` · ${r.metode}` : ""}
                          {r.oleh ? ` · ${r.oleh}` : ""}
                          {r.disetujui_oleh ? ` · PIN ${r.disetujui_oleh}` : ""}
                          {r.cabang ? ` · ${r.cabang}` : ""}
                          {r.catatan ? ` · ${r.catatan}` : ""}
                        </div>
                      </div>
                      <div className={`tabular-nums ${r.perubahan > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                        {r.perubahan > 0 ? "+" : "−"}{formatRupiah(Math.abs(r.perubahan))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {d.riwayat_terpotong && <p className="mt-1 text-[11px] text-stone-500">100 mutasi terbaru.</p>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
