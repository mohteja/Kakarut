import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { StokAwalTersimpan, StokRowDto } from "@kakarut/shared";
import { angkaDari, teksAngka } from "@kakarut/shared";
import { ErrorText, btnPrimary, btnSecondary } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { useBranch, useCabangData } from "../../context/BranchContext";
import { api } from "../../lib/api";
import { formatAngka, formatTanggal, hariIniWIB } from "../../lib/format";
import { Ikon } from "../../components/Ikon";
import { CircleCheckIcon, PencilIcon } from "lucide-react";

/**
 * Stok Awal (saldo pembuka): catat stok yang SUDAH ADA sebelum memakai
 * aplikasi. Bukan "tambah stok" — ini SATU saldo pembuka per bahan yang
 * TERKUNCI pada satu tanggal. Nilai yang diisi MENJADI saldo bahan (baseline)
 * per tanggal itu — bukan ditambah. Ubah nilai / tanggal = simpan ulang
 * (mengganti, bukan menumpuk). Owner/admin. Mobile-first, layar penuh.
 *
 * BACA DULU, BARU UBAH (permintaan pemilik 2026-12-02): halaman dibuka
 * read-only — angka tersimpan tampil sebagai teks. Kolom isian baru muncul
 * setelah menekan "Edit Stok Awal", supaya saldo pembuka tak tergeser karena
 * salah sentuh saat hanya ingin melihat.
 */
export function StokAwalPage() {
  const { auth } = useAuth();
  const { query: branchQuery, id: branchId } = useCabangData();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // Daftar bahan (nama + satuan) — saldo live TIDAK ditampilkan di sini.
  const { data: stok } = useQuery({
    queryKey: ["stok", branchQuery],
    queryFn: () => api<StokRowDto[]>(`/stok${branchQuery}`),
  });
  // Nilai stok awal tersimpan (untuk mengisi ulang / edit) + tanggal terkunci.
  const { data: tersimpan, error: tersimpanGagal } = useQuery({
    queryKey: ["stok-awal", branchQuery],
    queryFn: () => api<StokAwalTersimpan>(`/stok/awal${branchQuery}`),
  });

  const [awal, setAwal] = useState<Record<string, string>>({});
  const [tanggal, setTanggal] = useState<string>(hariIniWIB());
  const [cari, setCari] = useState("");
  const [konfirmasi, setKonfirmasi] = useState(false);
  const [selesai, setSelesai] = useState(false);
  const [ubah, setUbah] = useState(false);

  /** Isi form dari nilai tersimpan — dipakai saat data tiba & saat Batal edit. */
  function setFormDariTersimpan(t: StokAwalTersimpan) {
    setTanggal(t.tanggal || hariIniWIB());
    const map: Record<string, string> = {};
    for (const it of t.items) map[it.ingredient_id] = teksAngka(it.qty);
    setAwal(map);
  }

  /**
   * GANTI CABANG saat form sedang terisi: buang ketikannya SEKETIKA.
   *
   * Halaman ini hidup di dalam Layout, dan Layout memuat pemilih cabang —
   * jadi owner bisa berpindah cabang tanpa meninggalkan halaman ini. Kedua
   * query sudah berkunci `branchQuery`, jadi daftar bahan dan nilai
   * tersimpannya ikut berganti sendiri. Yang TIDAK ikut adalah `awal` dan
   * `tanggal`: keduanya state lokal, dan penyemainya di bawah dikunci oleh
   * `terisiAwal` yang menyala sekali lalu selamanya.
   *
   * Tanpa pembersihan ini, angka cabang LAMA tetap duduk di form sementara
   * judul halaman sudah menampilkan nama cabang BARU — lalu Simpan mengirim
   * `branch_id` cabang baru bersama qty cabang lama. Kiriman itu tidak
   * ditolak: `ingredient_id` berlaku se-perusahaan (stok yang per-cabang,
   * berkunci `[ingredientId, branchId]`), jadi angkanya mendarat di baris
   * yang nyata.
   *
   * Yang ditimpa pun bukan angka biasa — saldo pembuka adalah GARIS DASAR
   * yang dijadikan jangkar semua hitungan stok sesudahnya (`/stok/fifo`
   * berjangkar padanya, lihat catatan di `onSuccess` di bawah).
   *
   * Pola sama dengan penjaga di `KasirPage` dan `FakturFormPage`, dua halaman
   * lain yang menyimpan ketikan sambil bergantung pada cabang aktif.
   */
  const cabangSebelum = useRef(branchId);
  const terisiAwal = useRef(false);
  useEffect(() => {
    if (cabangSebelum.current === branchId) return;
    cabangSebelum.current = branchId;
    terisiAwal.current = false;
    setAwal({});
    setTanggal(hariIniWIB());
    setKonfirmasi(false);
    setSelesai(false);
    setUbah(false);
  }, [branchId]);

  // Isi ulang form dari nilai tersimpan (sekali per cabang, saat data tiba) →
  // owner bisa melihat & mengedit saldo pembuka yang ada beserta tanggalnya.
  useEffect(() => {
    if (terisiAwal.current || !tersimpan) return;
    terisiAwal.current = true;
    setFormDariTersimpan(tersimpan);
  }, [tersimpan]);

  const { cabang } = useBranch();
  const namaCabang =
    cabang.find((b) => b.id === branchId)?.nama ??
    auth?.branch?.nama ??
    auth?.company?.nama ??
    "Cabang";

  const tampil = useMemo(
    () =>
      (stok ?? []).filter((s) =>
        s.nama.toLowerCase().includes(cari.toLowerCase()),
      ),
    [stok, cari],
  );
  const satuanById = useMemo(
    () => new Map((stok ?? []).map((s) => [s.ingredient_id, s.satuan])),
    [stok],
  );
  const namaById = useMemo(
    () => new Map((stok ?? []).map((s) => [s.ingredient_id, s.nama])),
    [stok],
  );
  const diisi = Object.entries(awal).filter(([, v]) => v !== "");
  const terisi = diisi.length;
  // Isian TERISI tapi tak terbaca sebagai angka. Tanpa pagar ini ia lolos
  // penyaring `!== ""`, jadi NaN, lalu `JSON.stringify` mengubahnya jadi `null`
  // dan server membalas galat validasi yang tak menyebut bahan mana. Saldo
  // pembuka mengunci pembukuan per tanggal — lebih baik ditahan di sini,
  // dengan nama bahannya disebut. (Pagar kembar ada di Opname.)
  const salahKetik = diisi.filter(([, v]) => Number.isNaN(angkaDari(v)));

  const simpan = useMutation({
    mutationFn: () => {
      const items = Object.entries(awal)
        .filter(([, v]) => v !== "")
        .map(([ingredient_id, v]) => ({ ingredient_id, qty: angkaDari(v) }));
      return api<{ ok: true; jumlah: number; tanggal: string }>("/stok/awal", {
        method: "POST",
        body: { ...(branchId ? { branch_id: branchId } : {}), tanggal, items },
      });
    },
    onSuccess: () => {
      setKonfirmasi(false);
      setSelesai(true);
      setUbah(false);
      // Stok awal masuk sebagai baris opname yang LANGSUNG `disetujui`, jadi
      // ia seketika mengubah saldo, kartu stok, daftar lot mendekati exp, dan
      // rincian FIFO — `/stok/fifo` bahkan berjangkar pada baseline opname ini.
      //
      // `["kartu"]` dulu tak menyegarkan apa pun: tak ada query yang memakainya
      // (yang benar `["kartu-stok"]`), dan pencocokan awalan React Query
      // membandingkan elemen pertama secara UTUH — jadi barisnya mati sejak
      // ditulis. Jebakan yang sama membuat `stok-exp` & `stok-fifo` luput.
      queryClient.invalidateQueries({ queryKey: ["stok"] });
      queryClient.invalidateQueries({ queryKey: ["stok-awal"] });
      queryClient.invalidateQueries({ queryKey: ["kartu-stok"] });
      queryClient.invalidateQueries({ queryKey: ["stok-exp"] });
      queryClient.invalidateQueries({ queryKey: ["stok-fifo"] });
    },
  });

  return (
    <div className="flex min-h-screen flex-col bg-stone-100">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-stone-200 bg-white px-4 py-3 shadow-sm">
        <Link
          to="/stok"
          className="text-2xl text-stone-500"
          aria-label="Kembali"
        >
          ←
        </Link>
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-bold text-stone-800">
            Stok Awal — {namaCabang}
          </div>
          <div className="text-xs text-stone-500">
            {terisi} bahan diisi{ubah ? " · sedang diedit" : ""}
          </div>
        </div>
      </header>

      {/*
       * BACAAN YANG GAGAL TAK BOLEH MENYAMAR JADI "BELUM ADA".
       *
       * Nilai tersimpan mengisi formulir ini lewat efek. Bila bacaannya gagal
       * efeknya tak pernah jalan, `awal` tetap `{}`, dan layar menyajikan
       * formulir KOSONG — tak terbedakan dari "belum pernah diisi". Yang
       * terjadi berikutnya bukan kebingungan melainkan PEKERJAAN: orang
       * mengetik ulang saldo yang sudah ada, dan `POST /stok/awal` MENGGANTI
       * baris lama bahan-bahan itu beserta tanggalnya.
       *
       * Terukur di peramban (2026-08-27): dengan 90 baris saldo pembuka
       * tersimpan di basis data dan `GET /stok/awal` dibalas 500 — 0 input
       * terisi, TAK SATU PUN kalimat kegagalan di layar, dan tombol
       * simpannya tetap ada.
       *
       * Menahan simpan di sini adalah perbaikannya, bukan kelonggaran:
       * menyimpan DI ATAS bacaan yang gagal persis kerusakan yang dicegah.
       */}
      {tersimpanGagal && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <b>Saldo pembuka tersimpan gagal dimuat.</b> Form ini{" "}
          <b>bukan berarti kosong</b> — nilai yang sudah ada tak terbaca, jadi
          menyimpan sekarang bisa menggantinya. Muat ulang halaman ini dulu.
        </div>
      )}

      <div className="border-b border-stone-200 bg-blue-50 px-4 py-2 text-xs text-blue-800">
        <b>Saldo pembuka</b>: stok yang sudah ada sebelum memakai aplikasi.
        Nilai yang diisi <b>menjadi saldo</b> bahan pada <b>tanggal di bawah</b>{" "}
        (bukan ditambah). Ini <b>satu saldo pembuka per bahan</b> — menyimpan
        ulang <b>mengganti</b> nilai/tanggalnya, bukan menumpuk. Bahan yang
        dikosongkan tidak berubah.
      </div>

      {/* Tanggal saldo pembuka (terkunci) — ubah di sini untuk memindah tanggalnya */}
      <div className="flex items-center gap-2 border-b border-stone-200 bg-white px-4 py-2">
        <label
          htmlFor="tgl-awal"
          className="text-sm font-medium text-stone-700"
        >
          Tanggal saldo pembuka
        </label>
        {ubah ? (
          <input
            id="tgl-awal"
            type="date"
            value={tanggal}
            max={hariIniWIB()}
            onChange={(e) => setTanggal(e.target.value)}
            className="rounded-lg border border-stone-300 px-2 py-1.5 text-sm"
          />
        ) : (
          <span
            id="tgl-awal"
            className="text-sm font-semibold text-stone-800"
            data-testid="tanggal-awal"
          >
            {tersimpan?.items.length ? formatTanggal(tanggal) : "—"}
          </span>
        )}
      </div>

      <div className="sticky top-[57px] z-10 border-b border-stone-200 bg-white px-4 py-2">
        <input
          value={cari}
          onChange={(e) => setCari(e.target.value)}
          placeholder="Cari bahan…"
          className="w-full rounded-lg border border-stone-300 px-3 py-2 text-base"
        />
      </div>

      <main className="flex-1 p-3 pb-28">
        <div className="overflow-hidden rounded-xl border border-stone-200 bg-white">
          {tampil.map((s) => (
            <div
              key={s.ingredient_id}
              className="flex items-center gap-2 border-b border-stone-100 px-3 py-1.5 last:border-b-0"
            >
              <div className="min-w-0 flex-1 truncate text-sm font-medium text-stone-800">
                {s.nama}
              </div>
              {!ubah ? (
                <span
                  data-testid="nilai-awal"
                  className={`w-24 text-right text-base font-semibold ${
                    awal[s.ingredient_id] ? "text-stone-800" : "text-stone-300"
                  }`}
                >
                  {awal[s.ingredient_id]
                    ? formatAngka(angkaDari(awal[s.ingredient_id]))
                    : "—"}
                </span>
              ) : (
                <input
                  type="text"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={awal[s.ingredient_id] ?? ""}
                  onChange={(e) =>
                    setAwal({ ...awal, [s.ingredient_id]: e.target.value })
                  }
                  placeholder="0"
                  aria-label={`Stok awal ${s.nama}`}
                  className="h-9 w-24 rounded-lg border border-stone-300 px-2 text-right text-base font-semibold focus:border-orange-500 focus:outline-none"
                />
              )}
              <span className="w-10 shrink-0 text-xs text-stone-500">
                {s.satuan}
              </span>
            </div>
          ))}
          {tampil.length === 0 && (
            <div className="py-10 text-center text-sm text-stone-400">
              Tidak ada bahan.
            </div>
          )}
        </div>
      </main>

      <div className="fixed inset-x-0 bottom-0 border-t border-stone-200 bg-white p-3">
        {salahKetik.length > 0 && (
          <div className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-center text-xs font-medium text-red-800">
            Angka tidak terbaca pada{" "}
            <b>{salahKetik.map(([id]) => namaById.get(id) ?? id).join(", ")}</b>{" "}
            — tulis seperti <b>470</b> atau <b>1,5</b>.
          </div>
        )}
        {!ubah ? (
          <button
            onClick={() => setUbah(true)}
            disabled={!tersimpan || Boolean(tersimpanGagal)}
            data-testid="edit-stok-awal"
            className={`${btnPrimary} w-full py-3 text-base`}
          >
            <Ikon i={PencilIcon} /> Edit Stok Awal
          </button>
        ) : (
          <div className="flex gap-2">
            <button
              onClick={() => {
                if (tersimpan) setFormDariTersimpan(tersimpan);
                setUbah(false);
              }}
              className={`${btnSecondary} py-3 text-base`}
            >
              Batal
            </button>
            <button
              onClick={() => setKonfirmasi(true)}
              disabled={
                terisi === 0 || salahKetik.length > 0 || Boolean(tersimpanGagal)
              }
              className={`${btnPrimary} flex-1 py-3 text-base`}
            >
              Simpan Stok Awal ({terisi} bahan)
            </button>
          </div>
        )}
      </div>

      {konfirmasi && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40"
          onClick={() => setKonfirmasi(false)}
        >
          <div
            className="w-full max-w-lg rounded-t-2xl bg-white p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="mb-1 text-lg font-bold text-stone-800">
              Konfirmasi Stok Awal
            </h2>
            <p className="mb-3 text-sm text-stone-600">
              Saldo pembuka <b>{terisi} bahan</b> ditetapkan per{" "}
              <b>{formatTanggal(tanggal)}</b>. Bahan yang tidak diisi tidak
              berubah.
            </p>
            <div className="mb-4 max-h-64 space-y-1 overflow-y-auto">
              {Object.entries(awal)
                .filter(([, v]) => v !== "")
                .map(([id, v]) => (
                  <div key={id} className="flex justify-between text-sm">
                    <span className="text-stone-700">
                      {namaById.get(id) ?? id}
                    </span>
                    <span className="font-semibold text-stone-800">
                      {formatAngka(angkaDari(v))} {satuanById.get(id) ?? ""}
                    </span>
                  </div>
                ))}
            </div>
            <ErrorText error={simpan.error} />
            <div className="flex gap-2">
              <button
                onClick={() => setKonfirmasi(false)}
                className={`${btnSecondary} flex-1`}
              >
                Batal
              </button>
              <button
                onClick={() => simpan.mutate()}
                disabled={simpan.isPending}
                className={`${btnPrimary} flex-1`}
              >
                {simpan.isPending ? "Menyimpan…" : "Simpan"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selesai && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center">
            <div className="text-4xl"><Ikon i={CircleCheckIcon} className="text-green-600" /></div>
            <h2 className="mt-2 text-lg font-bold text-stone-800">
              Stok Awal Tersimpan
            </h2>
            <p className="mt-2 text-sm text-stone-500">
              Saldo pembuka ditetapkan per <b>{formatTanggal(tanggal)}</b>.
              Untuk mengubahnya, buka lagi halaman ini dan simpan ulang (nilai /
              tanggal).
            </p>
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setSelesai(false)}
                className={`${btnSecondary} flex-1`}
              >
                Tutup
              </button>
              <button
                onClick={() => navigate("/stok")}
                className={`${btnPrimary} flex-1`}
              >
                Ke Stok
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
