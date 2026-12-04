import { useEffect, useState } from "react";
import { fotoBukti } from "../../lib/gambar-qr";
import { ErrorText, btnPrimary, inputClass } from "../../components/ui";
import type { GambarQrStatisDto } from "@kakarut/shared";
import { formatRupiah } from "../../lib/format";
import { aksesMeja } from "./akses-meja";

export function BayarStatis({
  token,
  referensi,
  status,
  nominal,
  refresh,
}: {
  token: string;
  referensi: string;
  status: string;
  nominal: number;
  refresh: () => void;
}) {
  const [qr, setQr] = useState<{
      merchant: string;
      src: string | null;
      catatan: string | null;
    } | null>(null),
    [file, setFile] = useState<File | null>(null);
  const [gagal, setGagal] = useState<unknown>(),
    [muat, setMuat] = useState(false);
  useEffect(() => {
    let hidup = true,
      berjalan = false;
    async function baca() {
      if (berjalan) return;
      berjalan = true;
      try {
        const data = await aksesMeja<GambarQrStatisDto>(
          token,
          "/statis/gambar",
          { ref: referensi },
        );
        const src = data.payload
          ? await (
              await import("qrcode")
            ).default.toDataURL(data.payload, { width: 320, margin: 4 })
          : null;
        if (hidup) {
          setQr({ merchant: data.merchant, src, catatan: data.catatan });
        }
      } catch (e) {
        if (hidup) {
          setQr(null);
          setGagal(e);
        }
      } finally {
        berjalan = false;
      }
    }
    if (status !== "pending") {
      setQr(null);
      return;
    }
    void baca();
    const timer = setInterval(baca, 12000);
    return () => {
      hidup = false;
      clearInterval(timer);
    };
  }, [token, referensi, status]);
  return (
    <div className="grid gap-3">
      <b>Total QRIS statis {formatRupiah(nominal)}</b>
      <ErrorText error={gagal} />
      {status === "pending" && qr && (
        <>
          {qr.src ? (
            <>
              <img
                className="mx-auto"
                width="288"
                height="288"
                src={qr.src}
                alt="QRIS statis cabang"
              />
              <p>
                Masukkan <strong>{formatRupiah(nominal)}</strong> dan pastikan
                nama penerima di aplikasi pembayaran adalah{" "}
                <strong>{qr.merchant}</strong>.
              </p>
            </>
          ) : (
            <p>
              QRIS ini sudah ditutup. Jika sudah membayar ke {qr.merchant},
              kirim bukti atau hubungi kasir.
            </p>
          )}
          {qr.catatan && (
            <p className="bg-amber-50 p-2">Pesan kasir · {qr.catatan}</p>
          )}
          <label>
            Bukti bayar
            <input
              className={inputClass}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <button
            className={btnPrimary}
            disabled={!file || muat}
            onClick={async () => {
              if (!file || muat) return;
              setMuat(true);
              setGagal(null);
              try {
                await aksesMeja(token, "/statis/bukti", {
                  ref: referensi,
                  png: await fotoBukti(file),
                });
                setFile(null);
                refresh();
              } catch (e) {
                setGagal(e);
              } finally {
                setMuat(false);
              }
            }}
          >
            {muat ? "Mengirim bukti…" : "Saya sudah bayar · Kirim bukti"}
          </button>
        </>
      )}
      {status === "verifikasi" && (
        <p>
          Kasir sedang mencocokkan bukti dengan transaksi di aplikasi merchant.
        </p>
      )}
      {status === "lunas" && (
        <p className="font-semibold text-emerald-700">
          Lunas · Dikonfirmasi kasir
        </p>
      )}
      {status === "kedaluwarsa" && (
        <p>Jika sudah membayar, tunjukkan bukti kepada kasir.</p>
      )}
    </div>
  );
}
