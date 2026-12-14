import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MAKS_KOMENTAR_ULASAN, type UlasanPublikDto } from "@kakarut/shared";
import { ErrorText, btnPrimary, inputClass } from "../../components/ui";
import { formatAngka, formatTanggalJam } from "../../lib/format";

/** Panggilan ke `/api/ulasan` — tanpa sesi; token nota di header `X-Ulasan`. */
async function aksesUlasan(token: string, body?: unknown): Promise<UlasanPublikDto> {
  const res = await fetch("/api/ulasan", {
    method: body ? "PUT" : "GET",
    credentials: "omit",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Ulasan": token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Ulasan belum bisa dimuat. Coba lagi sebentar lagi.");
  return data as UlasanPublikDto;
}

const LABEL_BINTANG = ["", "Buruk", "Kurang", "Cukup", "Baik", "Sangat baik"];

function FormUlasan({ token }: { token: string }) {
  const client = useQueryClient();
  const queryKey = ["ulasan-publik", token];
  const nota = useQuery({ queryKey, queryFn: () => aksesUlasan(token), retry: false });
  const [rating, setRating] = useState(0);
  const [komentar, setKomentar] = useState("");
  const [terkirim, setTerkirim] = useState(false);
  useEffect(() => {
    if (nota.data?.ulasan) {
      setRating(nota.data.ulasan.rating);
      setKomentar(nota.data.ulasan.komentar ?? "");
    }
  }, [nota.data]);
  const kirim = useMutation({
    mutationFn: () => aksesUlasan(token, { rating, komentar: komentar.trim() || null }),
    onSuccess: (d) => {
      client.setQueryData(queryKey, d);
      setTerkirim(true);
    },
  });

  if (!token) return <ErrorText error={new Error("Tautan ulasan tidak lengkap.")} />;
  if (nota.isLoading) return <div className="text-sm text-stone-500">Memuat nota…</div>;
  if (nota.error || !nota.data) return <ErrorText error={nota.error ?? new Error("Nota tidak ditemukan.")} />;
  const d = nota.data;
  const kunci = !d.bisa_ubah;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-stone-800">{d.usaha}</h1>
        <div className="text-sm text-stone-500">
          {d.cabang} · Nota {d.nomor} · {formatTanggalJam(d.waktu)}
        </div>
      </div>
      <ul
        className="rounded-lg border border-stone-200 bg-white p-3 text-sm text-stone-700"
        data-testid="ulasan-items"
      >
        {d.items.map((it, i) => (
          <li key={i}>
            {formatAngka(it.qty)}× {it.nama}
          </li>
        ))}
      </ul>
      <div>
        <div className="mb-1 text-sm font-medium text-stone-700">Bagaimana pengalaman Anda?</div>
        <div className="flex gap-1" role="radiogroup" aria-label="Bintang">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} bintang`}
              data-testid={`bintang-${n}`}
              disabled={kunci || kirim.isPending}
              onClick={() => {
                setRating(n);
                setTerkirim(false);
              }}
              className={`text-4xl leading-none transition-transform disabled:cursor-default ${
                n <= rating ? "text-amber-400" : "text-stone-300"
              } ${kunci ? "" : "hover:scale-110"}`}
            >
              ★
            </button>
          ))}
        </div>
        <div className="mt-1 h-5 text-sm text-stone-500">{LABEL_BINTANG[rating]}</div>
      </div>
      <textarea
        className={`${inputClass} min-h-24`}
        placeholder="Ceritakan pengalaman Anda (opsional)"
        maxLength={MAKS_KOMENTAR_ULASAN}
        value={komentar}
        disabled={kunci || kirim.isPending}
        data-testid="komentar-ulasan"
        onChange={(e) => {
          setKomentar(e.target.value);
          setTerkirim(false);
        }}
      />
      {kunci ? (
        <div className="rounded-lg bg-stone-100 p-3 text-sm text-stone-600" data-testid="ulasan-terkunci">
          {d.ulasan
            ? "Terima kasih atas ulasan Anda. Masa ubahnya sudah lewat."
            : "Masa memberi ulasan untuk nota ini sudah lewat."}
        </div>
      ) : (
        <>
          <button
            type="button"
            className={`${btnPrimary} w-full`}
            disabled={rating < 1 || kirim.isPending}
            data-testid="kirim-ulasan"
            onClick={() => kirim.mutate()}
          >
            {kirim.isPending ? "Mengirim…" : d.ulasan ? "Perbarui ulasan" : "Kirim ulasan"}
          </button>
          {terkirim && (
            <div className="rounded-lg bg-green-50 p-3 text-sm text-green-700" data-testid="ulasan-terkirim">
              Terima kasih! Ulasan Anda sudah kami terima.
            </div>
          )}
          <div className="text-xs text-stone-400">Bisa diubah sampai {formatTanggalJam(d.batas)}.</div>
        </>
      )}
      <ErrorText error={kirim.error} />
    </div>
  );
}

/** Halaman publik `/ulasan#<kode>` — dibuka dari tautan struk WA atau QR struk cetak. */
export function UlasanPage() {
  const [token, setToken] = useState(() => location.hash.slice(1));
  useEffect(() => {
    const baca = () => setToken(location.hash.slice(1));
    window.addEventListener("hashchange", baca);
    return () => window.removeEventListener("hashchange", baca);
  }, []);
  return (
    <main className="min-h-screen bg-stone-50 px-4 py-6">
      <div className="mx-auto max-w-md">
        <FormUlasan key={token} token={token} />
      </div>
    </main>
  );
}
