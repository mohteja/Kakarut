import {aksesMeja as akses} from "./akses-meja";
import {BayarStatis} from "./BayarStatis";
import { uuidV4 } from "../../lib/idempoten";
import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  hargaAddon,
  validasiPilihanAddon,
  type ItemPesanMeja,
  type KatalogMejaQrDto,
  type StatusMejaQrDto,
  type MenuMejaQr,
  type PilihanAddon,
} from "@kakarut/shared";
import { ErrorText, Modal, btnPrimary, btnSecondary, inputClass } from "../../components/ui";
import { kodePesananMeja, formatRupiahTagihan as rp } from "../../lib/format";

type Draft = { items: ItemPesanMeja[]; ref?: string; terkirim?: boolean; bayarDulu?: boolean; bayar?: "kasir"|"qris"|"statis" };
const baru = (): Draft => ({ items: [] });

function Opsi({
  menu,
  simpan,
  tutup,
}: {
  menu: MenuMejaQr;
  simpan: (item: ItemPesanMeja) => void;
  tutup: () => void;
}) {
  const [qty, setQty] = useState("1"),
    [catatan, setCatatan] = useState(""),
    [picks, setPicks] = useState<Record<string, number>>({});
  const addons: PilihanAddon[] = Object.entries(picks)
    .filter(([, n]) => n > 0)
    .map(([id, jumlah]) => ({ id, jumlah }));
  const sah = validasiPilihanAddon(menu.grup, addons);
  const dipilih = menu.grup.flatMap((g) => g.addons).filter((a) => picks[a.id] > 0);
  const tambahan = hargaAddon(dipilih.map((a) => ({ harga: a.harga, jumlah: picks[a.id] })));
  const harga = Math.round((menu.harga + tambahan) * 100) / 100;
  const jumlah = Number(qty);
  return (
    <Modal open title={menu.nama} onClose={tutup}>
      <div className="grid gap-4">
        {menu.deskripsi && <p className="text-stone-600">{menu.deskripsi}</p>}
        {menu.grup.map((g) => (
          <fieldset className="grid gap-2" key={g.id}>
            <legend className="font-semibold">{g.nama}</legend>
            {g.addons.map((a) => (
              <label key={a.id} className="flex items-center justify-between gap-2">
                {a.nama} {a.harga > 0 && " +" + rp(a.harga)}
                <input
                  className="w-16 rounded border p-2"
                  aria-label={"Jumlah " + a.nama}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  min="0"
                  max={a.maks_jumlah ?? 20}
                  value={picks[a.id] || ""}
                  placeholder="0"
                  onChange={(e) => {
                    const digits = e.target.value;
                    if (/^\d{0,2}$/.test(digits)) setPicks({ ...picks, [a.id]: Number(digits) });
                  }}
                />
              </label>
            ))}
          </fieldset>
        ))}
        <label>
          Jumlah porsi
          <input
            className={inputClass}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            min="1"
            max="99"
            value={qty}
            onChange={(e) => {
              if (/^\d{0,2}$/.test(e.target.value)) setQty(e.target.value);
            }}
          />
        </label>
        <label>
          Catatan untuk dapur <span className="text-stone-500">(opsional)</span>
          <input
            className={inputClass}
            maxLength={200}
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
          />
        </label>
        {!sah.ok && <p className="text-sm text-amber-800">{sah.pesan}</p>}
        <button
          className={btnPrimary}
          disabled={!sah.ok || !Number.isInteger(jumlah) || jumlah < 1 || jumlah > 99}
          onClick={() =>
            simpan({
              menu_id: menu.id,
              nama: menu.nama,
              qty: jumlah,
              harga,
              addons,
              catatan,
              tambahan: dipilih.map((a) => a.nama + " ×" + picks[a.id]),
            })
          }
        >
          Tambah ke pesanan · {rp(harga * (jumlah || 0))}
        </button>
      </div>
    </Modal>
  );
}

function MenuTamu({ token }: { token: string }) {
  const client = useQueryClient();
  const key = "pesan-meja." + token;
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? "null") ?? baru();
    } catch {
      return baru();
    }
  });
  const simpan = useCallback(
    (next: Draft) => {
      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* Tetap dapat memesan di tab ini. */
      }
      setDraft(next);
    },
    [key],
  );
  const [cari, setCari] = useState(""),
    [pilih, setPilih] = useState<MenuMejaQr | null>(null);
  const [review, setReview] = useState(false),
    [sibuk, setSibuk] = useState(false),
    [galat, setGalat] = useState<unknown>();
  const q = useQuery({
    queryKey: ["menu-tamu", token],
    enabled: !!token,
    refetchInterval: (q) => (q.state.data?.buka === false ? 15000 : false),
    retry: false,
    queryFn: () => akses<KatalogMejaQrDto>(token, ""),
  });
  const status = useQuery({
    queryKey: ["status-tamu", token, draft.ref],
    // Respons POST bisa hilang sesudah kasir menerima pesanan. Referensi di tab tetap valid.
    enabled: !!draft.ref && !sibuk,
    retry: false,
    queryFn: () => akses<StatusMejaQrDto>(token, "/status/" + draft.ref),
    refetchInterval: (q) => (!q.state.data || q.state.data.status === "menunggu" ? 5000 : false),
  });
  useEffect(() => {
    if (status.data && !draft.terkirim && draft.ref) {
      simpan({ ...draft, bayarDulu: status.data.bayar_dulu, terkirim: true });
      setReview(false);
    }
  }, [draft, status.data, simpan]);
  const sudahDiterimaServer = !!status.data || draft.terkirim;
  const total = draft.items.reduce((s, i) => s + i.harga * i.qty, 0);
  async function kirim(bayar: "kasir"|"qris"|"statis") {
    if (sibuk || !draft.items.length) return;
    const ref = draft.ref ?? uuidV4();
    simpan({ ...draft, ref, bayar });
    setSibuk(true);
    setGalat(null);
    try {
      const hasil = await akses<StatusMejaQrDto>(token, "", {
        ref, bayar,
        ...(bayar === "kasir" && data?.bayar_dulu !== undefined && { bayar_dulu_dilihat: data.bayar_dulu }),
        items: draft.items.map(({ menu_id, qty, harga, catatan, addons }) => ({
          menu_id,
          qty,
          harga_dilihat: harga,
          catatan,
          addons,
        })),
      });
      if (hasil.bayar_dulu) client.setQueryData(["status-tamu", token, ref], hasil);
      simpan({ ...draft, ref, bayar, bayarDulu: hasil.bayar_dulu, terkirim: true });
      setReview(false);
    } catch (e) {
      setGalat(e);
      if (
        e instanceof Error &&
        "status" in e &&
        Number(e.status) >= 400 &&
        Number(e.status) < 500 &&
        !(draft.ref && Number(e.status) === 429)
      ) {
        simpan({ items: draft.items });
        void q.refetch();
      }
    } finally {
      setSibuk(false);
    }
  }
  if (!token) return <p className="p-8 text-center">Pindai QR di meja untuk membuka menu.</p>;
  const data = q.data;
  const cekUlangBayar = (draft.bayarDulu || status.data?.bayar_dulu) &&
    (!status.data || (status.isError && status.data.status === "menunggu"));
  const menungguBayar = !cekUlangBayar && status.data?.bayar_dulu && status.data.status === "menunggu";
  const instruksiBayar = `Segera bayar ke kasir dan sebutkan ${data?.meja ?? "nomor meja Anda"}. Dapur mulai memproses pesanan setelah pembayaran diterima.`;
  const daftar = data?.menu.filter((m) => m.nama.toLowerCase().includes(cari.toLowerCase())) ?? [];
  const pesan: Record<string, string> = {
    menunggu: "Menunggu konfirmasi kasir",
    diterima: "Pesanan diterima dapur",
    ditolak: "Pesanan ditolak kasir",
    berakhir: "Shift sudah ditutup",
  };
  return (
    <main className="min-h-screen bg-stone-50 text-stone-900">
      <div className="mx-auto max-w-2xl space-y-5 px-4 pt-6 pb-28">
        <header className="border-b border-stone-200 pb-4">
          <p className="text-sm font-medium text-stone-600">
            {data && [data.usaha, data.cabang].join(" · ")}
          </p>
          <h1 className="mt-1 text-3xl font-bold">{data?.meja ?? "Pesan dari meja"}</h1>
        </header>
        <ErrorText error={q.error} />
        {q.isLoading && <p>Memuat menu…</p>}
        {sudahDiterimaServer ? (
          <section className="grid gap-3 rounded-xl border bg-white p-5" aria-live="polite">
            <h2 className="text-xl font-bold">{status.data?.pembayaran?.statis || draft.bayar === "statis"
              ? ({lunas:"Pesanan diterima dapur",verifikasi:"Menunggu verifikasi kasir",kedaluwarsa:"Waktu pembayaran berakhir",gagal:"Pembayaran ditutup",pending:"Bayar dengan QRIS statis",baru:"Menyiapkan pembayaran"})[status.data?.pembayaran?.status ?? "baru"]
              : status.data?.pembayaran || draft.bayar === "qris"
              ? ({verifikasi:"Menunggu verifikasi kasir",baru:"Menyiapkan QRIS sandbox",pending:"Menunggu pembayaran QRIS",lunas:pesan[status.data?.status ?? "menunggu"],
                  kedaluwarsa:"QRIS kedaluwarsa",gagal:"Pembayaran QRIS gagal"})[status.data?.pembayaran?.status ?? "baru"]
              : cekUlangBayar ? (status.isError ? "Status pembayaran belum tersedia" : "Memeriksa status pembayaran…")
              : menungguBayar ? "Menunggu pembayaran di kasir" : pesan[status.data?.status ?? "menunggu"]}</h2>
            {menungguBayar && <p className="rounded-lg bg-amber-50 p-3 font-medium text-amber-950">{instruksiBayar}</p>}
            {status.data?.bayar_dulu && <p>Kode pesanan <strong>{kodePesananMeja(status.data.id)}</strong></p>}
            <ErrorText error={status.error} />
            {draft.items.map((i, n) => (
              <p key={n}>
                {i.qty} × {i.nama} · {rp(i.harga * i.qty)}
              </p>
            ))}
            <b>Subtotal menu {rp(total)}</b>
            {status.data?.pembayaran?.statis && draft.ref ? <BayarStatis token={token} referensi={draft.ref} status={status.data.pembayaran.status} nominal={status.data.pembayaran.nominal} refresh={()=>void status.refetch()}/> : status.data?.pembayaran ? <div className="grid gap-2">
              <strong>Total QRIS sandbox {rp(status.data.pembayaran.nominal)}</strong>
              {status.data.pembayaran.status === "lunas" && <p className="font-semibold text-emerald-700">Lunas melalui QRIS sandbox</p>}
              {status.data.pembayaran.qr_url && <>
                <img width="240" height="240" className="mx-auto" referrerPolicy="no-referrer" src={status.data.pembayaran.qr_url} alt="QRIS pembayaran sandbox"/>
                <p>Gunakan simulator QRIS Midtrans. Berlaku sampai {new Date(status.data.pembayaran.berakhir).toLocaleTimeString("id-ID")}.</p>
                <a className="underline" href={status.data.pembayaran.qr_url} target="_blank" rel="noreferrer">Buka gambar QRIS</a>
              </>}
            </div> : !cekUlangBayar && !menungguBayar && (!draft.bayar || draft.bayar==="kasir") && <p>{status.data?.bayar_dulu && status.data.status === "diterima" ? "Lunas di kasir." : "Pembayaran di kasir."}</p>}
            {status.data && status.data.status !== "menunggu" && (
              <button
                className={btnSecondary}
                onClick={() => {
                  setReview(false);
                  simpan(baru());
                  setGalat(null);
                }}
              >
                Pesan lagi
              </button>
            )}
          </section>
        ) : (
          data && (
            <>
              {!data.buka && <p className="rounded-lg bg-amber-100 p-3">Kasir sedang tutup.</p>}
              <input
                className={inputClass}
                aria-label="Cari menu"
                placeholder="Cari menu"
                value={cari}
                onChange={(e) => setCari(e.target.value)}
              />
              {Array.from(new Set(daftar.map((m) => m.kategori))).map((k) => (
                <section key={k}>
                  <h2 className="mb-2 text-lg font-bold">{k}</h2>
                  <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
                    {daftar
                      .filter((m) => m.kategori === k)
                      .map((m) => (
                        <button
                          key={m.id}
                          disabled={!data.buka || !!draft.ref || draft.items.length >= 50}
                          onClick={() => setPilih(m)}
                          className="flex w-full items-center gap-3 p-4 text-left"
                        >
                          {m.gambar && (
                            <img
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="size-16 rounded-lg object-cover"
                              alt=""
                              src={m.gambar}
                            />
                          )}
                          <span className="flex-1">
                            <strong className="block">{m.nama}</strong>
                            {m.deskripsi && (
                              <span className="block text-sm text-stone-600">{m.deskripsi}</span>
                            )}
                            <span className="font-medium text-orange-800">{rp(m.harga)}</span>
                          </span>
                          <span
                            aria-hidden="true"
                            className="rounded-full bg-orange-50 px-3 py-1 text-lg text-orange-800"
                          >
                            +
                          </span>
                        </button>
                      ))}
                  </div>
                </section>
              ))}
              {!daftar.length && <p>Menu tidak ditemukan.</p>}
            </>
          )
        )}
        {!sudahDiterimaServer && draft.items.length > 0 && (
          <div className="fixed inset-x-0 bottom-0 border-t bg-white p-3">
            <button
              className={btnPrimary + " mx-auto block w-full max-w-2xl"}
              onClick={() => setReview(true)}
            >
              Lihat pesanan · {rp(total)}
            </button>
          </div>
        )}
        {pilih && (
          <Opsi
            menu={pilih}
            tutup={() => setPilih(null)}
            simpan={(item) => {
              simpan({ items: [...draft.items, item] });
              setGalat(null);
              setPilih(null);
            }}
          />
        )}
        <Modal
          open={review && !sudahDiterimaServer}
          onClose={() => {
            if (!sibuk) setReview(false);
          }}
          title="Periksa pesanan"
        >
          <div className="grid gap-3">
            {draft.items.map((i, n) => (
              <div key={n} className="flex items-center justify-between gap-3">
                <div>
                  {i.qty} × {i.nama}
                  <small className="block">
                    {[...i.tambahan, i.catatan].filter(Boolean).join(" · ")}
                  </small>
                  <b>{rp(i.harga * i.qty)}</b>
                </div>
                {!draft.ref && (
                  <button
                    className="text-red-700"
                    onClick={() => simpan({ items: draft.items.filter((_, idx) => idx !== n) })}
                  >
                    Hapus
                  </button>
                )}
              </div>
            ))}
            <strong>Subtotal menu {rp(total)}</strong>
            <p className="text-sm text-stone-600">
              {data?.qris_statis ? "Pilih cara bayar. Untuk QRIS statis, unggah bukti agar kasir dapat memverifikasi pembayaran." : data?.qris_sandbox
                ? "Pilih bayar di kasir atau pindai QRIS sandbox. Nominal QRIS sudah mencakup promo, biaya layanan, dan pajak yang berlaku."
                : "Bayar di kasir. Promo, biaya layanan, dan pajak dihitung saat pembayaran."}
            </p>
            {data?.bayar_dulu && (!draft.bayar || draft.bayar === "kasir") && <p className="rounded-lg bg-amber-50 p-3 font-medium text-amber-950">Jika memilih bayar di kasir, sebutkan {data.meja} dan segera lakukan pembayaran. Pesanan diproses setelah dibayar.</p>}
            <ErrorText error={galat} />
            <button
              className={btnPrimary}
              disabled={sibuk || !draft.items.length || (!data?.buka && !draft.ref)}
              onClick={() => kirim(draft.ref ? (draft.bayar ?? "kasir") : "kasir")}
            >
              {sibuk ? "Mengirim…" : draft.ref ? "Periksa dan kirim ulang" : data?.bayar_dulu ? "Pesan dan bayar di kasir" : "Kirim ke kasir"}
            </button>
            {data?.qris_statis && !draft.ref && <button className={btnSecondary} disabled={sibuk || !draft.items.length || !data.buka} onClick={()=>kirim("statis")}>Bayar dengan QRIS statis</button>}
            {data?.qris_sandbox && !draft.ref && <button className={btnSecondary}
              disabled={sibuk || !draft.items.length || !data.buka} onClick={()=>kirim("qris")}>
              Bayar sekarang dengan QRIS sandbox
            </button>}
          </div>
        </Modal>
      </div>
    </main>
  );
}
export function PesanMejaPage() {
  const [token, setToken] = useState(() => location.hash.slice(1));
  useEffect(() => {
    const baca = () => setToken(location.hash.slice(1));
    window.addEventListener("hashchange", baca);
    return () => window.removeEventListener("hashchange", baca);
  }, []);
  return <MenuTamu key={token} token={token} />;
}
