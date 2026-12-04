import { useState } from "react";
import {
  catatanBatalWajib,
  KATEGORI_BATAL,
  type KategoriBatal,
} from "@kakarut/shared";
import { ErrorText, Modal, btnSecondary } from "../../components/ui";

export interface IzinBatalIsian {
  kategori: KategoriBatal;
  catatan: string | null;
  pin_owner: string;
}

/**
 * PEMBATALAN SEBELUM BAYAR (permintaan pemilik 2026-12-03): sajian open bill
 * yang sudah masuk dapur hanya bisa dibatalkan dengan alasan + PIN
 * owner/admin, dan tercatat di Laporan Void & Refund.
 */
export function BatalSajianModal({
  judul,
  labelPin = "PIN owner/admin batal sajian",
  keterangan,
  sibuk,
  galat,
  onTutup,
  onKirim,
}: {
  judul: string;
  labelPin?: string;
  keterangan: string;
  sibuk: boolean;
  galat: unknown;
  onTutup: () => void;
  onKirim: (izin: IzinBatalIsian) => void;
}) {
  const [kategori, setKategori] = useState<KategoriBatal | null>(null);
  const [catatan, setCatatan] = useState("");
  const [pin, setPin] = useState("");
  const kurangCatatan =
    kategori !== null && catatanBatalWajib(kategori) && !catatan.trim();
  return (
    <Modal open onClose={onTutup} title={judul}>
      <div className="space-y-3" data-testid="modal-batal-sajian">
        <div className="text-sm text-stone-600">{keterangan}</div>
        <div>
          <div className="text-xs font-medium text-stone-700">
            Alasan (wajib)
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {KATEGORI_BATAL.map((k) => (
              <button
                key={k.kode}
                type="button"
                data-testid={`batal-sajian-kategori-${k.kode}`}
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
          <span className="text-xs font-medium text-stone-700">
            Catatan {kategori === "lainnya" ? "(wajib)" : "(opsional)"}
          </span>
          <input
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            maxLength={300}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-stone-700">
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
            aria-label={labelPin}
            className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm tracking-widest"
          />
        </label>
        <ErrorText error={galat} />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onTutup}
            className={`${btnSecondary} flex-1`}
          >
            Kembali
          </button>
          <button
            type="button"
            data-testid="kirim-batal-sajian"
            disabled={
              kategori === null || kurangCatatan || pin.length !== 6 || sibuk
            }
            onClick={() =>
              kategori &&
              onKirim({
                kategori,
                catatan: catatan.trim() || null,
                pin_owner: pin,
              })
            }
            className="flex-1 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {sibuk ? "Memproses…" : "Batalkan pesanan"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
