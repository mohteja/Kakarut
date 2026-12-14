import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  KANAL_JUAL,
  type AturanKasir,
  type KanalJual,
  type KanalOjol,
  type LevelMember,
  type MenuDto,
  type PromoKasir,
  type SasaranPromo,
  type VersiAturanKasir,
} from "@kakarut/shared";
import { bolehJadiLokasiMenu, useBranch } from "../../context/BranchContext";
import { ErrorText, Card, btnSecondary, inputClass } from "../../components/ui";
import { api } from "../../lib/api";
import { uuidV4 } from "../../lib/idempoten";

export function AturanKasirPanel() {
  const query = useQuery({
    queryKey: ["aturan-kasir"],
    queryFn: () => api<VersiAturanKasir>("/aturan-kasir"),
  });
  return (
    <Card className="p-4">
      <h2 className="text-lg font-semibold">Aturan penjualan</h2>
      <ErrorText error={query.error} />
      {query.data && <Editor key={query.data.versi ?? "awal"} awal={query.data} />}
    </Card>
  );
}

function Angka({
  label,
  nilai,
  ubah,
  desimal = false,
}: {
  label: string;
  nilai: number | string;
  ubah: (v: string) => void;
  desimal?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <input
        className={inputClass}
        inputMode={desimal ? "decimal" : "numeric"}
        value={draft ?? nilai}
        onFocus={() => setDraft(String(nilai))}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          const v = e.target.value.replace(",", ".");
          if ((desimal ? /^\d*(?:\.\d{0,2})?$/ : /^\d*$/).test(v)) {
            setDraft(v);
            ubah(v);
          }
        }}
      />
    </label>
  );
}
function Editor({ awal }: { awal: VersiAturanKasir }) {
  const qc = useQueryClient();
  const [a, set] = useState<AturanKasir>(awal.aturan);
  const levels = a.level_member ?? [];
  const ubahLevel = (id: string, v: Partial<LevelMember>) =>
    patch({ level_member: levels.map((l) => (l.id === id ? { ...l, ...v } : l)) });
  const [kanal, setKanal] = useState<KanalOjol>("gofood");
  const [menu, setMenu] = useState("");
  const { cabang } = useBranch();
  const daftar = useQuery({ queryKey: ["menu", "aturan-kasir"], queryFn: () => api<MenuDto[]>("/menu") });
  const patch = (v: Partial<AturanKasir>) => set((prev) => ({ ...prev, ...v }));
  const utamakan = (id: string, v: Partial<PromoKasir>) =>
    patch({ promo: a.promo.map((p) => (p.id === id ? { ...p, ...v } : p)) });
  const simpan = useMutation({
    mutationFn: () =>
      api<VersiAturanKasir>("/aturan-kasir", { method: "PUT", body: { versi: awal.versi, aturan: a } }),
    onSuccess: (v) => {
      qc.setQueryData(["aturan-kasir"], v);
      void qc.invalidateQueries({ queryKey: ["aturan-kasir", "kasir"] });
    },
  });
  const harga = a.harga[kanal] ?? {};
  const hargaMenu = menu ? harga[menu] : undefined;
  return (
    <fieldset className="space-y-4" disabled={simpan.isPending}>
      <fieldset className="space-y-2">
        <legend className="font-medium">Cabang yang memakai aturan penjualan</legend>
        <label className="block">
          <input type="checkbox" checked={a.cabang_aktif == null}
            onChange={(e) => patch({ cabang_aktif: e.target.checked ? null : [] })} /> Semua cabang
        </label>
        {a.cabang_aktif != null && cabang.filter(bolehJadiLokasiMenu).map((b) => (
          <label className="block" key={b.id}>
            <input type="checkbox" checked={a.cabang_aktif?.includes(b.id) ?? false}
              onChange={(e) => {
                const aktif = a.cabang_aktif ?? [];
                patch({ cabang_aktif: e.target.checked ? [...aktif, b.id] : aktif.filter((id) => id !== b.id) });
              }} /> {b.nama}
          </label>
        ))}
        {a.cabang_aktif?.length === 0 && <p className="text-sm">Aturan nonaktif di semua cabang.</p>}
      </fieldset>
      <section className="grid gap-2 sm:grid-cols-3">
        <h3 className="font-medium sm:col-span-3">Harga dan komisi ojol</h3>
        <label>
          Kanal
          <select
            className={inputClass}
            value={kanal}
            onChange={(e) => setKanal(e.target.value as KanalOjol)}
          >
            <option value="gofood">GoFood</option>
            <option value="grabfood">GrabFood</option>
            <option value="shopeefood">ShopeeFood</option>
          </select>
        </label>
        <Angka
          label="Komisi (%)"
          desimal
          nilai={a.komisi[kanal] ?? 0}
          ubah={(v) => patch({ komisi: { ...a.komisi, [kanal]: Number(v) } })}
        />
        <label>
          Menu
          <select className={inputClass} value={menu} onChange={(e) => setMenu(e.target.value)}>
            <option value="">Pilih menu</option>
            {daftar.data?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nama}
              </option>
            ))}
          </select>
        </label>
        {menu && (
          <Angka
            label="Harga kanal (kosong memakai harga toko)"
            nilai={hargaMenu ?? ""}
            ubah={(v) => {
              const h = { ...harga };
              if (v === "") delete h[menu];
              else h[menu] = Number(v);
              patch({ harga: { ...a.harga, [kanal]: h } });
            }}
          />
        )}
      </section>
      <section className="grid gap-2 sm:grid-cols-2">
        <Angka
          label="Service dine-in sesudah diskon (%)"
          desimal
          nilai={a.service_persen}
          ubah={(v) => patch({ service_persen: Number(v) })}
        />
        <label>
          <input
            type="checkbox"
            checked={a.service_kena_pb1}
            onChange={(e) => patch({ service_kena_pb1: e.target.checked })}
          />{" "}
          Masukkan service ke dasar PB1
        </label>
        <Angka
          label="Belanja bersih per 1 poin (Rp, 0 untuk nonaktif)"
          nilai={a.rupiah_per_poin}
          ubah={(v) => patch({ rupiah_per_poin: Number(v) })}
        />
        <Angka
          label="Nilai tukar 1 poin (Rp)"
          nilai={a.nilai_poin}
          ubah={(v) => patch({ nilai_poin: Number(v) })}
        />
      </section>
      <section className="space-y-2" data-testid="level-member">
        <h3 className="font-medium">Level member</h3>
        <p className="text-sm text-stone-600">
          Level dihitung otomatis dari total belanja bersih member 12 bulan terakhir. Owner bisa
          mengunci level member tertentu di halaman Member.
        </p>
        {levels.map((l) => (
          <div key={l.id} className="grid gap-2 rounded border p-3 sm:grid-cols-3">
            <label>
              Nama level
              <input
                className={inputClass}
                value={l.nama}
                aria-label="Nama level"
                onChange={(e) => ubahLevel(l.id, { nama: e.target.value })}
              />
            </label>
            <Angka
              label="Minimal belanja 12 bulan (Rp)"
              nilai={l.min_belanja}
              ubah={(v) => ubahLevel(l.id, { min_belanja: Number(v) })}
            />
            <button
              type="button"
              className={btnSecondary}
              disabled={a.promo.some((p) => p.sasaran === "level" && p.level_id === l.id)}
              title="Level yang dipakai promo tak bisa dihapus"
              onClick={() => patch({ level_member: levels.filter((x) => x.id !== l.id) })}
            >
              Hapus level
            </button>
          </div>
        ))}
        <button
          type="button"
          className={btnSecondary}
          onClick={() => patch({ level_member: [...levels, { id: uuidV4(), nama: "", min_belanja: 0 }] })}
        >
          Tambah level
        </button>
      </section>
      <section>
        <h3 className="font-medium">Promo otomatis</h3>
        {a.promo.map((p) => (
          <div key={p.id} className="my-2 grid gap-2 rounded border p-3 sm:grid-cols-3">
            <label>
              Nama
              <input
                className={inputClass}
                value={p.nama}
                onChange={(e) => utamakan(p.id, { nama: e.target.value })}
              />
            </label>
            <label>
              Jenis
              <select
                className={inputClass}
                value={p.jenis}
                onChange={(e) => utamakan(p.id, { jenis: e.target.value as PromoKasir["jenis"] })}
              >
                <option value="happy_hour">Happy hour</option>
                <option value="beli_gratis">Beli &amp; gratis</option>
                <option value="voucher">Voucher</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={p.aktif}
                onChange={(e) => utamakan(p.id, { aktif: e.target.checked })}
              />{" "}
              Aktif
            </label>
            <label>
              Cabang
              <select
                className={inputClass}
                value={p.branch_id ?? ""}
                onChange={(e) => utamakan(p.id, { branch_id: e.target.value || null })}
              >
                <option value="">Semua cabang</option>
                {cabang.map((b) => (
                  <option value={b.id} key={b.id}>
                    {b.nama}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Menu
              <select
                className={inputClass}
                value={p.menu_id ?? ""}
                onChange={(e) => utamakan(p.id, { menu_id: e.target.value || null })}
              >
                <option value="">Semua menu</option>
                {daftar.data?.map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.nama}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Berlaku untuk
              <select
                className={inputClass}
                value={p.sasaran ?? "semua"}
                aria-label="Sasaran promo"
                onChange={(e) => {
                  const sasaran = e.target.value as SasaranPromo;
                  utamakan(p.id, { sasaran, level_id: sasaran === "level" ? (levels[0]?.id ?? null) : null });
                }}
              >
                <option value="semua">Semua pelanggan</option>
                <option value="member">Semua member</option>
                <option value="level" disabled={levels.length === 0}>
                  Level member tertentu ke atas
                </option>
              </select>
            </label>
            {p.sasaran === "level" && (
              <label>
                Level minimal
                <select
                  className={inputClass}
                  value={p.level_id ?? ""}
                  onChange={(e) => utamakan(p.id, { level_id: e.target.value || null })}
                >
                  {levels.map((l) => (
                    <option value={l.id} key={l.id}>
                      {l.nama || "(tanpa nama)"}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <input
                type="checkbox"
                checked={p.ulang_tahun ?? false}
                onChange={(e) => utamakan(p.id, { ulang_tahun: e.target.checked })}
              />{" "}
              Khusus bulan ulang tahun member (1 nota per tahun)
            </label>
            {p.jenis !== "beli_gratis" && (
              <Angka
                label="Potongan (%)"
                desimal
                nilai={p.persen}
                ubah={(v) => utamakan(p.id, { persen: Number(v) })}
              />
            )}
            {p.jenis === "happy_hour" &&
              (["mulai", "selesai"] as const).map((k) => (
                <label key={k}>
                  Jam {k}
                  <input
                    className={inputClass}
                    type="time"
                    value={p[k]}
                    onChange={(e) => utamakan(p.id, { [k]: e.target.value })}
                  />
                </label>
              ))}
            {p.jenis === "beli_gratis" &&
              (["beli", "gratis"] as const).map((k) => (
                <Angka
                  key={k}
                  label={k === "beli" ? "Jumlah beli" : "Jumlah gratis"}
                  nilai={p[k]}
                  ubah={(v) => utamakan(p.id, { [k]: Number(v) })}
                />
              ))}
            {p.jenis === "voucher" && (
              <>
                <label>
                  Kode voucher
                  <input
                    className={inputClass}
                    value={p.kode}
                    onChange={(e) => utamakan(p.id, { kode: e.target.value })}
                  />
                </label>
                <Angka
                  label="Kuota pemakaian"
                  nilai={p.kuota}
                  ubah={(v) => utamakan(p.id, { kuota: Number(v) })}
                />
              </>
            )}
            <JadwalPromo p={p} ubah={(v) => utamakan(p.id, v)} />
            <button
              type="button"
              className={btnSecondary}
              onClick={() => patch({ promo: a.promo.filter((x) => x.id !== p.id) })}
            >
              Hapus promo
            </button>
          </div>
        ))}
        <button
          type="button"
          className={btnSecondary}
          onClick={() =>
            patch({
              promo: [
                ...a.promo,
                {
                  id: uuidV4(),
                  nama: "",
                  aktif: false,
                  jenis: "happy_hour",
                  menu_id: null,
                  branch_id: null,
                  persen: 0,
                  mulai: "15:00",
                  selesai: "17:00",
                  beli: 2,
                  gratis: 1,
                  kode: "",
                  kuota: 1,
                  sasaran: "semua",
                  level_id: null,
                  ulang_tahun: false,
                },
              ],
            })
          }
        >
          Tambah promo
        </button>
      </section>
      <ErrorText error={simpan.error ?? daftar.error} />
      <button
        className={btnSecondary}
        type="button"
        disabled={JSON.stringify(a) === JSON.stringify(awal.aturan)}
        onClick={() => simpan.mutate()}
      >
        Simpan aturan penjualan
      </button>
    </fieldset>
  );
}

const NAMA_HARI = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"] as const;
const NAMA_KANAL: Record<KanalJual, string> = {
  toko: "Toko",
  gofood: "GoFood",
  grabfood: "GrabFood",
  shopeefood: "ShopeeFood",
};

/**
 * Jadwal hari, rentang tanggal, dan kanal sebuah promo. Kosong = tanpa batas,
 * sama dengan promo lama yang belum punya medan ini. Happy hour lintas tengah
 * malam memakai hari MULAINYA (Jumat 22:00–02:00 tetap berlaku Sabtu 01:00).
 */
function JadwalPromo({ p, ubah }: { p: PromoKasir; ubah: (v: Partial<PromoKasir>) => void }) {
  const setiapHari = !p.hari?.length;
  const semuaKanal = !p.kanal?.length;
  return (
    <div className="grid gap-2 sm:col-span-3 sm:grid-cols-3" data-testid="jadwal-promo">
      <fieldset className="text-sm">
        <legend className="font-medium">Hari</legend>
        <label className="mr-3">
          <input
            type="checkbox"
            checked={setiapHari}
            onChange={(e) => ubah({ hari: e.target.checked ? null : [1, 2, 3, 4, 5] })}
          />{" "}
          Setiap hari
        </label>
        {!setiapHari &&
          NAMA_HARI.map((nama, i) => (
            <label key={nama} className="mr-2 inline-block">
              <input
                type="checkbox"
                checked={p.hari?.includes(i + 1) ?? false}
                onChange={(e) => {
                  const kini = p.hari ?? [];
                  const baru = e.target.checked
                    ? [...kini, i + 1].sort((x, y) => x - y)
                    : kini.filter((h) => h !== i + 1);
                  ubah({ hari: baru.length ? baru : null });
                }}
              />{" "}
              {nama}
            </label>
          ))}
      </fieldset>
      <div className="grid grid-cols-2 gap-2 text-sm">
        <label>
          Mulai tanggal
          <input
            className={inputClass}
            type="date"
            max={p.tanggal_selesai ?? undefined}
            value={p.tanggal_mulai ?? ""}
            onChange={(e) => ubah({ tanggal_mulai: e.target.value || null })}
          />
        </label>
        <label>
          Sampai tanggal
          <input
            className={inputClass}
            type="date"
            min={p.tanggal_mulai ?? undefined}
            value={p.tanggal_selesai ?? ""}
            onChange={(e) => ubah({ tanggal_selesai: e.target.value || null })}
          />
        </label>
      </div>
      <fieldset className="text-sm">
        <legend className="font-medium">Berlaku di kanal</legend>
        <label className="mr-3">
          <input
            type="checkbox"
            checked={semuaKanal}
            onChange={(e) => ubah({ kanal: e.target.checked ? null : ["toko"] })}
          />{" "}
          Semua kanal (termasuk ojol)
        </label>
        {!semuaKanal &&
          KANAL_JUAL.map((k) => (
            <label key={k} className="mr-2 inline-block">
              <input
                type="checkbox"
                checked={p.kanal?.includes(k) ?? false}
                onChange={(e) => {
                  const kini = p.kanal ?? [];
                  const baru = e.target.checked
                    ? KANAL_JUAL.filter((x) => x === k || kini.includes(x))
                    : kini.filter((x) => x !== k);
                  ubah({ kanal: baru.length ? baru : null });
                }}
              />{" "}
              {NAMA_KANAL[k]}
            </label>
          ))}
      </fieldset>
    </div>
  );
}
