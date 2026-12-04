import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { bacaQr } from "../../lib/gambar-qr";
import { ErrorText, btnPrimary, inputClass } from "../../components/ui";
import type { SetelanQrStatisDto, UsulanQrStatisDto } from "@kakarut/shared";
export function StatisMeja({ branchQuery }: { branchQuery: string }) {
  const path = "/pesan-meja-staf/pengaturan/statis";
  const cfg = useQuery({
    queryKey: ["qris-statis-owner", branchQuery],
    queryFn: () =>
      api<SetelanQrStatisDto>(
        `/pesan-meja-staf/pengaturan/statis${branchQuery}`,
      ),
  });
  const [file, setFile] = useState<File | null>(null),
    [password, setPassword] = useState(""),
    [kode, setKode] = useState("");
  const [usul, setUsul] = useState<UsulanQrStatisDto | null>(null),
    [aksi, setAksi] = useState("pasang"),
    [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(),
    [pesan, setPesan] = useState("");
  return (
    <details className="mb-4 rounded-xl border bg-white p-4">
      <summary className="cursor-pointer font-semibold">
        QRIS statis cabang
      </summary>
      <ErrorText error={cfg.error || err} />
      {cfg.data && (
        <form
          className="mt-4 grid max-w-xl gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setErr(null);
            setPesan("");
            try {
              if (usul) {
                await api(path + "/sahkan" + branchQuery, {
                  method: "POST",
                  body: { id: usul.id, kode },
                });
                setUsul(null);
                setFile(null);
                setKode("");
                setAksi("pasang");
                setPesan("Perubahan QRIS disahkan.");
              } else {
                const payload =
                  aksi === "pasang" && file ? await bacaQr(file) : undefined;
                setUsul(
                  await api<UsulanQrStatisDto>(path + "/usul" + branchQuery, {
                    method: "POST",
                    body: { aksi, password, payload },
                  }),
                );
                setPassword("");
              }
              await cfg.refetch();
            } catch (e) {
              setErr(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          <p>
            {cfg.data.merchant
              ? "Penerima aktif · " + cfg.data.merchant
              : "Belum ada QRIS statis aktif."}
          </p>
          {usul ? (
            <>
              <strong>
                {aksi === "pasang" ? "Aktifkan" : "Nonaktifkan"} QRIS{" "}
                {usul.merchant}
              </strong>
              <p>
                Cocokkan nama penerima dan sidik <code>{usul.sidik}</code>{" "}
                dengan email otorisasi.
              </p>
              <label>
                Kode dari email owner
                <input
                  className={inputClass}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={kode}
                  maxLength={8}
                  onChange={(e) => setKode(e.target.value.replace(/\D/g, ""))}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setUsul(null);
                  setKode("");
                }}
              >
                Kembali
              </button>
            </>
          ) : (
            <>
              <label>
                Tindakan
                <select
                  className={inputClass}
                  value={aksi}
                  onChange={(e) => setAksi(e.target.value)}
                >
                  <option value="pasang">Pasang atau ganti QRIS</option>
                  {cfg.data.merchant && (
                    <option value="nonaktif">Nonaktifkan QRIS</option>
                  )}
                </select>
              </label>
              {aksi === "pasang" && (
                <label>
                  Gambar QRIS dari penyedia merchant
                  <input
                    className={inputClass}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              )}
              <label>
                Password owner
                <input
                  className={inputClass}
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            </>
          )}
          <button
            className={btnPrimary}
            disabled={
              busy ||
              (usul
                ? kode.length !== 8
                : !password || (aksi === "pasang" && !file))
            }
          >
            {usul ? "Sahkan perubahan" : "Kirim kode ke email owner"}
          </button>
          {pesan && <p role="status">{pesan}</p>}
        </form>
      )}
      {!!cfg.data?.riwayat.length && (
        <div className="mt-4">
          <strong>10 perubahan terakhir</strong>
          {cfg.data.riwayat.map((r) => (
            <p className="text-sm" key={r.id}>
              {new Date(r.waktu).toLocaleString("id-ID")} · {r.owner} ·{" "}
              {r.merchant} · {r.status}
            </p>
          ))}
        </div>
      )}
    </details>
  );
}
