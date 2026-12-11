import { AlokasiBayar, bagianDpNota, rincian, sisaAlokasi, sisaUtangNota, type IsianAlokasi } from "./AlokasiBayar";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  catatanBatalWajib,
  KATEGORI_BATAL,
  type KategoriBatal,
} from "@kakarut/shared";
import { ErrorText, btnSecondary } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";
import { formatRupiah } from "../../lib/format";
import { uuidV4 } from "../../lib/idempoten";
import type { SaleResult } from "./ReceiptModal";

/**
 * BATALKAN TRANSAKSI (VOID) — permintaan pemilik 2026-12-03, mengikuti praktik
 * POS lain: alasan WAJIB dipilih, kasir butuh PIN owner/admin, transaksinya
 * tetap tercatat dengan tanda DIBATALKAN. Uang yang masih tersisa dikembalikan
 * dan dicatat di shift yang SEDANG buka — tutup kasir yang sudah ditutup tak
 * berubah. Stok bahan kembali.
 */
export function BatalPanel({
  data,
  onBatal,
  onSelesai,
}: {
  data: SaleResult;
  onBatal: () => void;
  onSelesai: () => void;
}) {
  const butuhPin = useAuth().auth?.user.role === "cashier";
  const [kategori, setKategori] = useState<KategoriBatal | null>(null);
  const [catatan, setCatatan] = useState("");
  const [pin, setPin] = useState("");
  const [alokasi,setAlokasi] = useState<IsianAlokasi>({});
  const campuran = data.sale.metodeBayar === "campuran";
  // Nota piutang: refund/batal MENGURANGI utang member, bukan mengembalikan uang.
  const notaPiutang = data.sale.metodeBayar === "piutang";
  // Nota DP penuh: yang kembali saldo DP reservasinya, bukan uang laci.
  const notaDp = data.sale.metodeBayar === "dp";
  const nonTunai = !campuran && !notaPiutang && !notaDp && data.sale.metodeBayar !== "tunai";
  const [metodeKembali, setMetodeKembali] = useState<
    "tunai" | "qris" | "transfer" | null
  >(campuran || nonTunai || notaPiutang || notaDp ? null : "tunai");
  // Satu kejadian pembatalan = satu kunci idempoten (pembatalan ganda ditolak
  // server juga, tapi kiriman ulang yang sama tak boleh jadi galat palsu).
  const refKejadian = useRef<string | null>(null);
  const sisaUang = data.sale.total;
  const potongPiutang = Math.min(sisaUang, sisaUtangNota(data.sale));
  const nilaiAlokasi: IsianAlokasi = { ...alokasi, piutang: potongPiutang > 0 ? String(potongPiutang) : undefined };

  const kirim = useMutation({
    mutationFn: () => {
      refKejadian.current ??= uuidV4();
      return api(`/penjualan/${data.sale.id}/batal`, {
        method: "POST",
        body: {
          client_ref: refKejadian.current,
          ...(campuran ? {alokasi_kembali:rincian(nilaiAlokasi)} : {}),
          kategori,
          catatan: catatan.trim() || null,
          ...(butuhPin ? { pin_owner: pin } : {}),
          ...(metodeKembali && sisaUang > 0
            ? { metode_kembali: metodeKembali }
            : {}),
        },
      });
    },
    onSuccess: onSelesai,
  });

  const kurangCatatan =
    kategori !== null && catatanBatalWajib(kategori) && !catatan.trim();

  return (
    <div
      className="mt-3 space-y-3 rounded-lg bg-red-50 p-3 print:hidden"
      data-testid="panel-batal"
    >
      <div className="text-xs text-red-900">
        Transaksi <b>tetap tercatat</b> dengan tanda <b>DIBATALKAN</b>.{" "}
        {notaPiutang ? (
          <>Piutangnya <b>{formatRupiah(sisaUang)}</b> dihapus dari utang member</>
        ) : notaDp ? (
          <>DP <b>{formatRupiah(sisaUang)}</b> kembali ke saldo reservasinya</>
        ) : (
          <>Uang <b>{formatRupiah(sisaUang)}</b> dikembalikan dan dicatat di shift yang
          sedang buka</>
        )}; bahan kembali ke stok.
      </div>
      <div>
        <div className="text-xs font-medium text-red-900">Alasan (wajib)</div>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {KATEGORI_BATAL.map((k) => (
            <button
              key={k.kode}
              type="button"
              data-testid={`batal-kategori-${k.kode}`}
              onClick={() => setKategori(k.kode)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                kategori === k.kode
                  ? "border-red-600 bg-red-600 text-white"
                  : "border-red-300 bg-white text-red-800"
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
      </div>
      <label className="block">
        <span className="text-xs font-medium text-red-900">
          Catatan {kategori === "lainnya" ? "(wajib)" : "(opsional)"}
        </span>
        <input
          value={catatan}
          onChange={(e) => setCatatan(e.target.value)}
          maxLength={300}
          placeholder="mis. salah pilih menu, sudah diinput ulang"
          className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm"
        />
      </label>

      {notaDp && sisaUang > 0 && (
        <div data-testid="batal-kembali-dp" className="rounded-lg bg-white px-3 py-2 text-xs text-amber-900">
          Nota DP reservasi — tak ada uang dari laci; DP kembali ke saldo reservasinya. Owner memutuskan dikembalikan atau hangus di halaman Reservasi.
        </div>
      )}
      {notaPiutang && sisaUang > 0 && (
        <div data-testid="batal-kurangi-piutang" className="rounded-lg bg-white px-3 py-2 text-xs text-amber-900">
          Nota piutang — tak ada uang yang dikembalikan; piutang {data.sale.customerNama ?? "member"} berkurang {formatRupiah(potongPiutang)}.
        </div>
      )}
      {campuran && sisaUang > 0 && <AlokasiBayar total={sisaUang} nilai={nilaiAlokasi} piutang={potongPiutang} dp={bagianDpNota(data.sale)} ubah={v=>{refKejadian.current=null;setAlokasi(v);}}/>}
      {nonTunai && sisaUang > 0 && (
        <div data-testid="batal-metode-kembali">
          <div className="text-xs font-medium text-red-900">
            Uang dikembalikan lewat apa? (dibayar{" "}
            {data.sale.metodeBayar === "qris" ? "QRIS" : "transfer"})
          </div>
          <div className="mt-1 grid grid-cols-2 gap-2">
            {(
              [
                ["tunai", "💵 Tunai dari laci"],
                [
                  data.sale.metodeBayar,
                  data.sale.metodeBayar === "qris"
                    ? "📱 QRIS balik"
                    : "🏦 Transfer balik",
                ],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                data-testid={`batal-metode-${m}`}
                onClick={() => m !== "campuran" && m !== "piutang" && m !== "dp" && setMetodeKembali(m)}
                className={`rounded-lg border px-3 py-2 text-sm font-semibold ${
                  metodeKembali === m
                    ? "border-red-600 bg-red-600 text-white"
                    : "border-red-300 bg-white text-red-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {butuhPin && (
        <label className="block">
          <span className="text-xs font-medium text-red-900">
            PIN owner/admin (6 angka)
          </span>
          <input
            value={pin}
            onChange={(e) =>
              setPin(e.target.value.replace(/\D/g, "").slice(0, 6))
            }
            inputMode="numeric"
            type="password"
            autoComplete="off"
            placeholder="Minta owner/admin mengetikkan PIN"
            aria-label="PIN owner/admin batal"
            className="mt-1 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm tracking-widest"
          />
        </label>
      )}

      <ErrorText error={kirim.error} />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onBatal}
          className={`${btnSecondary} flex-1`}
        >
          Kembali
        </button>
        <button
          type="button"
          data-testid="kirim-batal"
          onClick={() => kirim.mutate()}
          disabled={
            kategori === null ||
            kurangCatatan ||
            kirim.isPending ||
            (butuhPin && pin.length !== 6) ||
            (campuran && sisaAlokasi(sisaUang,nilaiAlokasi) !== 0) || (nonTunai && sisaUang > 0 && metodeKembali === null)
          }
          className="flex-1 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
        >
          {kirim.isPending ? "Memproses…" : "Batalkan transaksi"}
        </button>
      </div>
    </div>
  );
}
