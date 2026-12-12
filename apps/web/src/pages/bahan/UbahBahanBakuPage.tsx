import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import type { BahanDto, KategoriDto } from "@kakarut/shared";
import { angkaDari, teksAngka } from "@kakarut/shared";
import {
  Card,
  ErrorText,
  PageTitle,
  Spinner,
  SpinnerAtauGalat,
  btnPrimary,
  btnSecondary,
} from "../../components/ui";
import { KategoriManagerModal } from "../../components/KategoriManagerModal";
import { api } from "../../lib/api";
import { BahanEditorGrid, angkaTakTerbaca, type BahanEditorRow } from "./BahanEditorGrid";
import { Ikon } from "../../components/Ikon";
import { FlaskConicalIcon, ShoppingCartIcon, TagIcon } from "lucide-react";

function keBaris(b: BahanDto): BahanEditorRow {
  return {
    id: b.id,
    kode: b.kode ?? "",
    nama: b.nama,
    pengadaan: b.pengadaan,
    satuan_beli: b.satuan_beli ?? "",
    harga_beli: teksAngka(b.harga_beli),
    satuan: b.satuan,
    isi: teksAngka(b.isi),
    kategori: b.kategori,
    boleh_eceran: b.boleh_eceran,
    track_stok: b.track_stok,
    stok_minimum: teksAngka(b.stok_minimum),
    min_beli: teksAngka(b.min_beli ?? 0),
    masa_simpan: teksAngka(b.masa_simpan_hari ?? 0),
    lead_time: teksAngka(b.lead_time_hari ?? 0),
    is_packaging: b.is_packaging,
    is_complement: b.is_complement,
    catatan: b.catatan ?? "",
  };
}

/**
 * Ubah Bahan Baku (multi-baris) — halaman tersendiri, memakai grid editor yang
 * SAMA dengan halaman Tambah (BahanEditorGrid). Menerima ?ids=a,b,c dari halaman
 * Bahan Baku lalu menyimpan PUT per bahan.
 */
export function UbahBahanBakuPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const ids = (params.get("ids") ?? "").split(",").filter(Boolean);
  const [kelolaKategori, setKelolaKategori] = useState(false);

  const { data: bahan, isLoading, error: bahanGagal } = useQuery({
    queryKey: ["bahan", "ringkas"],
    queryFn: () => api<BahanDto[]>("/bahan?ringkas=1"),
  });
  const { data: kategoriList = [] } = useQuery({
    queryKey: ["kategori-bahan"],
    queryFn: () => api<KategoriDto[]>("/kategori-bahan"),
  });
  // Seed draft sekali dari master begitu termuat (urut sesuai ids).
  const [rows, setRows] = useState<BahanEditorRow[] | null>(null);
  // Bahan produksi yang dilewati (diedit lewat halaman Resep, bukan grid ini).
  const [dilewatiProduksi, setDilewatiProduksi] = useState(0);
  useEffect(() => {
    if (rows === null && bahan) {
      const byId = new Map(bahan.map((b) => [b.id, b]));
      const dipilih = ids.map((id) => byId.get(id)).filter((b): b is BahanDto => !!b);
      // Grid ini hanya untuk bahan BELI. Bahan produksi biaya/HPP-nya dari resep
      // + overhead, jadi diedit di halaman Resep — dilewati di sini.
      setRows(dipilih.filter((b) => b.pengadaan === "beli").map(keBaris));
      setDilewatiProduksi(dipilih.filter((b) => b.pengadaan === "produksi").length);
    }
  }, [bahan, ids, rows]);

  const ubah = (i: number, patch: Partial<BahanEditorRow>) =>
    setRows((r) => (r ? r.map((b, j) => (j === i ? { ...b, ...patch } : b)) : r));

  const invalid = (rows ?? []).filter((b) => b.nama.trim() === "" || !(angkaDari(b.isi) > 0));
  /**
   * Kolom angka OPSIONAL yang tak terbaca — `isi` sudah ditahan `invalid` di
   * atas, tapi lima kolom di sebelahnya masih dikirim lewat `angkaDari(x) || 0`
   * dan jatuh diam-diam ke 0. Dipakai bersama dengan TambahBahanBakuPage lewat
   * satu penolong di grid, supaya kedua halaman tak lagi berselisih aturan.
   */
  const angkaTerbuang = (rows ?? [])
    .filter((b) => b.nama.trim() !== "")
    .flatMap((b) => angkaTakTerbaca(b).map((k) => `${b.nama.trim()} — ${k}`));

  const simpan = useMutation({
    mutationFn: async () => {
      const hasil = await Promise.allSettled(
        (rows ?? []).map((b) =>
          api<BahanDto>(`/bahan/${b.id}`, {
            method: "PUT",
            body: {
              kode: b.kode.trim() || null,
              nama: b.nama.trim(),
              harga_beli: angkaDari(b.harga_beli) || 0,
              isi: angkaDari(b.isi),
              satuan: b.satuan.trim() || "pcs",
              satuan_beli: b.satuan_beli.trim() || null,
              kategori: b.kategori,
              track_stok: b.track_stok,
              stok_minimum: b.track_stok ? angkaDari(b.stok_minimum) || 0 : 0,
              catatan: b.catatan.trim() || null,
              is_packaging: b.is_packaging,
              is_complement: b.is_complement,
              // eceran & minimal belanja hanya relevan utk jalur beli
              boleh_eceran: b.pengadaan === "beli" ? b.boleh_eceran : false,
              min_beli: b.pengadaan === "beli" ? angkaDari(b.min_beli) || 0 : 0,
              masa_simpan_hari: Math.max(0, Math.trunc(angkaDari(b.masa_simpan) || 0)),
              lead_time_hari: Math.max(0, Math.trunc(angkaDari(b.lead_time) || 0)),
            },
          }),
        ),
      );
      const gagal = hasil
        .map((h, i) => ({ h, nama: rows![i].nama }))
        .filter((x) => x.h.status === "rejected");
      if (gagal.length > 0) {
        const pertama = (gagal[0].h as PromiseRejectedResult).reason as Error;
        throw new Error(
          `${gagal.length} dari ${hasil.length} bahan gagal disimpan (${gagal
            .map((g) => g.nama)
            .join(", ")}): ${pertama?.message ?? "kesalahan tidak dikenal"}`,
        );
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bahan"] });
      queryClient.invalidateQueries({ queryKey: ["menu"] }); // HPP berubah
      queryClient.invalidateQueries({ queryKey: ["stok"] });
      navigate("/bahan");
    },
    onError: () => {
      // sebagian bisa saja sudah tersimpan — refresh master agar tak basi
      queryClient.invalidateQueries({ queryKey: ["bahan"] });
      queryClient.invalidateQueries({ queryKey: ["menu"] });
      queryClient.invalidateQueries({ queryKey: ["stok"] });
    },
  });

  /*
   * `rows` HANYA diisi efek dari `bahan`. Bacaan yang gagal ⇒ `isLoading`
   * false, `bahan` undefined, efeknya tak pernah jalan, `rows` tetap `null` —
   * dan syarat ini tetap benar SELAMANYA. Layarnya berputar tanpa kalimat dan
   * tanpa apa pun yang bisa ditekan.
   *
   * Gerbang `spinner-abadi` melewatkannya karena bentuknya bukan `!data`
   * melainkan keadaan TURUNAN, dan pengecualiannya sendiri menuliskan itu
   * ("state lokal → bukan urusan penjaga ini"). Pengecualian itu benar untuk
   * state yang benar-benar lokal; `rows` tidak.
   */
  if (bahanGagal) return <SpinnerAtauGalat error={bahanGagal} apa="Bahan baku" />;
  if (isLoading || rows === null) return <Spinner />;

  return (
    <div>
      <PageTitle
        aksi={
          <div className="flex items-center gap-2">
            <button onClick={() => setKelolaKategori(true)} className={btnSecondary}>
              <Ikon i={TagIcon} /> Kategori
            </button>
            <button onClick={() => navigate("/bahan")} className={btnSecondary}>
              ← Kembali
            </button>
          </div>
        }
      >
        Ubah Bahan Baku ({rows.length})
      </PageTitle>
      <KategoriManagerModal
        open={kelolaKategori}
        onClose={() => setKelolaKategori(false)}
        endpoint="/kategori-bahan"
        queryKey="kategori-bahan"
        judul="Kategori Bahan Baku"
        deskripsi="Tambah/ubah kategori bahan baku. Kategori baru langsung muncul di dropdown."
      />

      {dilewatiProduksi > 0 && (
        <div className="mb-3 rounded-lg border border-orange-200 bg-orange-50 px-4 py-2 text-sm text-orange-800">
          {dilewatiProduksi} bahan produksi dilewati — biaya/HPP-nya dihitung dari resep, jadi
          diubah di{" "}
          <button
            onClick={() => navigate("/resep")}
            className="font-semibold underline hover:text-orange-900"
          >
            halaman Resep
          </button>
          .
        </div>
      )}
      {rows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-stone-400">
          Tidak ada bahan yang dipilih.{" "}
          <button
            onClick={() => navigate("/bahan")}
            className="font-medium text-orange-600 hover:underline"
          >
            Kembali ke Bahan Baku
          </button>{" "}
          lalu centang bahan yang ingin diubah.
        </Card>
      ) : (
        <>
          <div className="mb-3 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm">
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <span className="text-emerald-800">
                <b><Ikon i={ShoppingCartIcon} /> Belanja (RAB)</b> — satuan &amp; harga saat belanja di pasar.
              </span>
              <span className="text-sky-800">
                <b><Ikon i={FlaskConicalIcon} /> Aturan resep</b> — satuan kerja + konversi → harga per satuan resep
                otomatis.
              </span>
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Perubahan berlaku ke semua resep &amp; HPP yang memakai bahan ini.
            </p>
          </div>

          <BahanEditorGrid rows={rows} onChange={ubah} kategoriList={kategoriList} showJenis />

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <div className="flex-1 text-sm text-stone-500">
              {invalid.length > 0 ? (
                `${invalid.length} baris belum valid (nama wajib, konversi > 0)`
              ) : angkaTerbuang.length > 0 ? (
                <span className="text-red-600">
                  Angka tidak terbaca pada <b>{angkaTerbuang.join(", ")}</b> — tulis angkanya
                  saja, tanpa satuan.
                </span>
              ) : (
                `${rows.length} bahan siap disimpan`
              )}
            </div>
            <button type="button" onClick={() => navigate("/bahan")} className={btnSecondary}>
              Batal
            </button>
            <button
              type="button"
              onClick={() => simpan.mutate()}
              disabled={
                rows.length === 0 ||
                invalid.length > 0 ||
                angkaTerbuang.length > 0 ||
                simpan.isPending
              }
              className={btnPrimary}
            >
              {simpan.isPending ? "Menyimpan…" : `Simpan semua (${rows.length})`}
            </button>
          </div>
          <div className="mt-2">
            <ErrorText error={simpan.error} />
          </div>
        </>
      )}
    </div>
  );
}
