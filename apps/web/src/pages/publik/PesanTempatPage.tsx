import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { InfoReservasiPublik } from "@kakarut/shared";
import { ErrorText, btnPrimary, inputClass } from "../../components/ui";
import { isoDariJamZona } from "../../lib/format";
import { uuidV4 } from "../../lib/idempoten";
import { Ikon } from "../../components/Ikon";
import { CircleCheckIcon } from "lucide-react";

/**
 * PESAN TEMPAT — formulir reservasi publik dari tautan cabang
 * (`/pesan-tempat#<token>`). Token di hash, bukan query: tak ikut terkirim ke
 * server sebagai URL (tak tercatat di log akses) dan baru dikirim sebagai
 * header `X-Reservasi` saat memanggil API.
 *
 * Permintaan masuk berstatus MENUNGGU; staf menghubungi lewat WhatsApp,
 * menerima DP, lalu mengonfirmasi. Halaman ini tak pernah menerima uang.
 */
async function aksesReservasi<T>(token: string, body?: unknown): Promise<T> {
  const res = await fetch("/api/reservasi-publik", {
    method: body ? "POST" : "GET",
    credentials: "omit",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Reservasi": token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw Object.assign(new Error(data.error ?? "Gagal mengirim permintaan."), { status: res.status });
  }
  return data as T;
}

type Draft = { ref: string; nomor?: string };
const KUNCI = (token: string) => "pesan-tempat." + token;

function bacaDraft(token: string): Draft {
  try {
    const d = JSON.parse(sessionStorage.getItem(KUNCI(token)) ?? "null") as Draft | null;
    if (d?.ref) return d;
  } catch {
    /* sesi peramban tak tersedia — pakai draft baru */
  }
  return { ref: uuidV4() };
}

function FormReservasi({ token }: { token: string }) {
  const info = useQuery({
    queryKey: ["reservasi-publik", token],
    enabled: !!token,
    retry: false,
    queryFn: () => aksesReservasi<InfoReservasiPublik>(token),
  });
  const [draft, setDraft] = useState<Draft>(() => bacaDraft(token));
  const simpan = (d: Draft) => {
    setDraft(d);
    try {
      sessionStorage.setItem(KUNCI(token), JSON.stringify(d));
    } catch {
      /* abaikan */
    }
  };
  const [nama, setNama] = useState("");
  const [wa, setWa] = useState("");
  const [jumlah, setJumlah] = useState("2");
  const [tanggal, setTanggal] = useState("");
  const [jam, setJam] = useState("19:00");
  const [catatan, setCatatan] = useState("");
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<unknown>(null);

  if (!token) {
    return <p className="text-center text-stone-600">Tautan reservasi tidak lengkap. Minta tautan terbaru ke restoran.</p>;
  }
  if (info.isLoading) return <p className="text-center text-stone-500">Memuat…</p>;
  if (info.error) {
    return <p className="text-center text-stone-600">Tautan reservasi ini tidak aktif. Hubungi restoran langsung.</p>;
  }
  const d = info.data!;

  if (draft.nomor) {
    return (
      <div className="space-y-3 text-center" data-testid="reservasi-terkirim">
        <Ikon i={CircleCheckIcon} className="mx-auto !h-10 !w-10 text-emerald-600" />
        <h2 className="text-lg font-bold">Permintaan terkirim</h2>
        <p className="text-sm text-stone-600">
          Nomor permintaan <b>{draft.nomor}</b>. Staf {d.usaha} akan menghubungi WhatsApp Anda untuk konfirmasi dan
          uang muka (DP). Tempat belum dipesan sebelum dikonfirmasi staf.
        </p>
        <button type="button" className="text-sm text-orange-700 underline" onClick={() => simpan({ ref: uuidV4() })}>
          Buat permintaan lain
        </button>
      </div>
    );
  }

  const waktu = isoDariJamZona(tanggal, jam, d.zona);
  const n = Number(jumlah);
  const sah = nama.trim() && wa.trim().length >= 8 && waktu && Number.isInteger(n) && n >= 1 && n <= 100;

  async function kirim() {
    if (!sah || sibuk) return;
    setSibuk(true);
    setGalat(null);
    try {
      const hasil = await aksesReservasi<{ nomor: string }>(token, {
        client_ref: draft.ref,
        nama: nama.trim(),
        wa: wa.trim(),
        jumlah_orang: n,
        waktu,
        catatan: catatan.trim() || null,
      });
      simpan({ ref: draft.ref, nomor: hasil.nomor });
    } catch (e) {
      setGalat(e);
      // Ditolak validasi → isian berubah = permintaan baru, kunci baru.
      const st = e instanceof Error && "status" in e ? Number(e.status) : 0;
      if (st === 400) simpan({ ref: uuidV4() });
    } finally {
      setSibuk(false);
    }
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void kirim();
      }}
    >
      <div>
        <h1 className="text-xl font-bold">Pesan tempat — {d.usaha}</h1>
        <p className="text-sm text-stone-600">
          {d.cabang}
          {d.alamat ? ` · ${d.alamat}` : ""}
          {d.jam_buka && d.jam_tutup ? ` · buka ${d.jam_buka}–${d.jam_tutup}` : ""}
        </p>
      </div>
      <label className="block text-sm">
        Nama
        <input className={inputClass} value={nama} maxLength={80} onChange={(e) => setNama(e.target.value)} data-testid="rsv-nama" />
      </label>
      <label className="block text-sm">
        No. WhatsApp
        <input className={inputClass} inputMode="tel" value={wa} maxLength={30} onChange={(e) => setWa(e.target.value)} data-testid="rsv-wa" />
      </label>
      <div className="grid grid-cols-3 gap-2">
        <label className="block text-sm">
          Tanggal
          <input className={inputClass} type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} data-testid="rsv-tanggal" />
        </label>
        <label className="block text-sm">
          Jam
          <input className={inputClass} type="time" value={jam} onChange={(e) => setJam(e.target.value)} data-testid="rsv-jam" />
        </label>
        <label className="block text-sm">
          Jumlah orang
          <input
            className={inputClass}
            inputMode="numeric"
            value={jumlah}
            onChange={(e) => /^\d{0,3}$/.test(e.target.value) && setJumlah(e.target.value)}
            data-testid="rsv-jumlah"
          />
        </label>
      </div>
      <label className="block text-sm">
        Catatan (opsional)
        <textarea className={inputClass} rows={2} maxLength={300} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
      </label>
      <ErrorText error={galat} />
      <button type="submit" className={`${btnPrimary} w-full`} disabled={!sah || sibuk} data-testid="rsv-kirim">
        {sibuk ? "Mengirim…" : "Kirim permintaan"}
      </button>
      <p className="text-xs text-stone-500">
        Staf akan menghubungi Anda lewat WhatsApp untuk konfirmasi dan DP. Pembayaran tidak dilakukan di halaman ini.
      </p>
    </form>
  );
}

export function PesanTempatPage() {
  const [token, setToken] = useState(() => location.hash.slice(1));
  useEffect(() => {
    const baca = () => setToken(location.hash.slice(1));
    window.addEventListener("hashchange", baca);
    return () => window.removeEventListener("hashchange", baca);
  }, []);
  return (
    <main className="min-h-screen bg-stone-50 px-4 py-8 text-stone-800">
      <div className="mx-auto max-w-md rounded-xl bg-white p-5 shadow-sm">
        <FormReservasi key={token} token={token} />
      </div>
    </main>
  );
}
