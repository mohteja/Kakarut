import { useState } from "react";
import type { PemeriksaanQrStatisDto } from "@kakarut/shared";
import { api } from "../../lib/api";
import { formatRupiah } from "../../lib/format";
import {
  Modal,
  ErrorText,
  btnPrimary,
  btnSecondary,
  inputClass,
} from "../../components/ui";
export function PeriksaStatis({
  id,
  meja,
  cabang,
  selesai,
}: {
  id: string;
  meja: string;
  cabang: string;
  selesai: () => void;
}) {
  const [bukti, setBukti] = useState<PemeriksaanQrStatisDto | null>(null),
    [sibuk, setSibuk] = useState(false),
    [galat, setGalat] = useState<unknown>();
  const [ref, setRef] = useState(""),
    [alasan, setAlasan] = useState(""),
    [ulang, setUlang] = useState(false);
  const path = "/pesan-meja-staf/statis";
  async function putus() {
    if (!bukti || sibuk) return;
    setSibuk(true);
    setGalat(null);
    try {
      await api(path + "/putus" + cabang, {
        method: "POST",
        body: {
          id,
          tiket: bukti.tiket,
          aksi: ulang ? "ulang" : "terima",
          ...(ulang ? { alasan: alasan.trim() } : { referensi: ref.trim() }),
        },
      });
      setBukti(null);
      selesai();
    } catch (e) {
      setGalat(e);
    } finally {
      setSibuk(false);
    }
  }
  return (
    <>
      <button
        className={`${btnPrimary} tombol-aksi-qr`}
        disabled={sibuk}
        onClick={async () => {
          setSibuk(true);
          setGalat(null);
          setUlang(false);
          setRef("");
          setAlasan("");
          try {
            setBukti(
              await api<PemeriksaanQrStatisDto>(path + "/lihat" + cabang, {
                method: "POST",
                body: { id },
              }),
            );
          } catch (e) {
            setGalat(e);
          } finally {
            setSibuk(false);
          }
        }}
      >
        Periksa bukti bayar
      </button>
      {!bukti && <ErrorText error={galat} />}
      <Modal
        open={!!bukti}
        onClose={() => {
          if (!sibuk) setBukti(null);
        }}
        title={"Verifikasi QRIS · " + meja}
      >
        {bukti && (
          <div className="grid gap-3">
            <b>
              {bukti.merchant} · {formatRupiah(bukti.nominal)}
            </b>
            <img
              className="mx-auto max-h-96 object-contain"
              alt="Bukti bayar pelanggan"
              src={"data:image/png;base64," + bukti.png}
            />
            {ulang ? (
              <label>
                Alasan untuk pelanggan
                <input
                  className={inputClass}
                  value={alasan}
                  maxLength={150}
                  onChange={(e) => setAlasan(e.target.value)}
                />
              </label>
            ) : (
              <label>
                Nomor referensi transaksi berhasil dari aplikasi merchant
                <input
                  className={inputClass}
                  value={ref}
                  maxLength={64}
                  onChange={(e) => setRef(e.target.value.toUpperCase())}
                />
              </label>
            )}
            <ErrorText error={galat} />
            <button
              className={btnPrimary}
              disabled={
                sibuk ||
                (ulang
                  ? alasan.trim().length < 3
                  : !/^[A-Z0-9-]{6,64}$/.test(ref.trim()))
              }
              onClick={putus}
            >
              {ulang
                ? "Kirim permintaan bukti ulang"
                : "Konfirmasi lunas & kirim ke dapur"}
            </button>
            <button
              className={btnSecondary}
              disabled={sibuk}
              onClick={() => setUlang(!ulang)}
            >
              {ulang ? "Kembali memeriksa" : "Minta bukti ulang"}
            </button>
          </div>
        )}
      </Modal>
    </>
  );
}
