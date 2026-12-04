import type { PengaturanQrisDto } from "@kakarut/shared";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { ErrorText, btnPrimary, inputClass } from "../../components/ui";

export function MidtransMeja({ branchQuery }: { branchQuery: string }) {
  const path = "/pesan-meja-staf/pengaturan/qris" + branchQuery;
  const cfg = useQuery({
    queryKey: ["pengaturan-midtrans", branchQuery],
    queryFn: () => api<PengaturanQrisDto>(path),
  });
  const [merchant, setMerchant] = useState(""),
    [key, setKey] = useState("");
  const [aktif, setAktif] = useState<boolean | null>(null),
    [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<unknown>(),
    [pesan, setPesan] = useState("");
  return (
    <details className="mb-4 rounded-xl border bg-white p-4">
      <summary className="cursor-pointer font-semibold">
        Pembayaran meja · Midtrans sandbox
      </summary>
      <ErrorText error={cfg.error || galat} />
      {cfg.data && (
        <form
          className="mt-3 grid max-w-xl gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setSibuk(true);
            setGalat(null);
            setPesan("");
            try {
              await api(path, {
                method: "PUT",
                body: {
                  aktif: aktif ?? cfg.data.aktif,
                  ...(key && {
                    merchant_id: merchant || cfg.data.merchant_id,
                    server_key: key,
                  }),
                },
              });
              setKey("");
              setMerchant("");
              setAktif(null);
              await cfg.refetch();
              setPesan("Pengaturan tersimpan.");
            } catch (err) {
              setGalat(err);
            } finally {
              setSibuk(false);
            }
          }}
        >
          <p className="text-sm">
            Akun merchant dipakai bersama oleh cabang perusahaan. Pembayaran
            sandbox menggunakan saldo simulasi.
          </p>
          <label>
            Merchant ID sandbox
            <input
              className={inputClass}
              value={merchant}
              placeholder={cfg.data.merchant_id ?? "Merchant ID"}
              onChange={(e) => setMerchant(e.target.value)}
            />
          </label>
          <label>
            Server Key sandbox
            <input
              type="password"
              autoComplete="new-password"
              className={inputClass}
              value={key}
              placeholder={
                cfg.data.merchant_id
                  ? "Isi untuk mengganti kunci perusahaan"
                  : "SB-Mid-server-…"
              }
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={aktif ?? cfg.data.aktif}
              onChange={(e) => setAktif(e.target.checked)}
            />{" "}
            Aktifkan QRIS sandbox untuk cabang ini
          </label>
          <label className="text-sm">
            URL notifikasi pembayaran di dashboard Midtrans
            <input
              className={inputClass}
              readOnly
              value={location.origin + "/api/pesan-meja/midtrans"}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <button
            className={btnPrimary}
            disabled={
              sibuk ||
              (!!merchant && !key) ||
              (!!key && !(merchant || cfg.data.merchant_id))
            }
          >
            Simpan pengaturan
          </button>
          <p role="status">{pesan}</p>
        </form>
      )}
    </details>
  );
}
