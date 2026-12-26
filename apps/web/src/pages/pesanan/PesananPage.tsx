import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useRef, useState, type MouseEvent } from "react";
import {
  durasiPesananDetik,
  dibatalkanDapur,
  hitungKirimPerJenis,
  menitMenungguTertua,
  pesananTerlambat,
  TENGGAT_PESANAN_MENIT,
  ringkasAddon,
  ringkasPesanan,
  sajianBedaDariNota,
  urutkanPesanan,
  labelAntrean,
  type HitungKirim,
  type MejaDto,
  type RuanganDto,
  type JenisMenu,
  type PesananItemRow,
  type PesananLogRow,
  type PesananRow,
  type PesananStatus,
  type PesananStatusHasil,
} from "@kakarut/shared";
import { CabangDataBar } from "../../components/CabangDataBar";
import { Card, ErrorText, Modal, PageTitle, Spinner } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { BatalSajianModal, type IzinBatalIsian } from "./BatalSajianModal";
import { useCabangData } from "../../context/BranchContext";
import { useAlarmPesanan } from "../../lib/alarmPesanan";
import { api } from "../../lib/api";
import { bacaLokal, tulisLokal } from "../../lib/simpanan";
import { DenahPesanan, pesananTanpaMeja } from "./DenahPesanan";
import {
  formatDurasi,
  formatRupiah,
  formatTanggal,
  formatWaktu,
  hariIniWIB,
} from "../../lib/format";
import { Penjelasan } from "../../components/Penjelasan";
import { Ikon } from "../../components/Ikon";
import { BanIcon, BellIcon, CircleCheckIcon, EyeIcon, HourglassIcon, MapIcon, NotebookPenIcon, ShoppingBagIcon, SirenIcon, TimerIcon, UserRoundIcon, UtensilsIcon, XIcon } from "lucide-react";

/**
 * Saringan papan GRID (permintaan pemilik 2026-11-08: kanban tiga kolom
 * diganti grid kotak 4 kolom — "sekarang harus lama scroll apabila banyak
 * orderan"). Bawaannya yang masih dikerjakan: itulah yang dicari dapur.
 */
type Saringan = PesananStatus | "semua";
const SARINGAN: { nilai: Saringan; judul: string }[] = [
  { nilai: "dikerjakan", judul: "Dikerjakan" },
  { nilai: "selesai", judul: "Selesai" },
  { nilai: "batal", judul: "Batal" },
  { nilai: "semua", judul: "Semua" },
];


const LABEL_JENIS: Record<JenisMenu, string> = {
  makanan: "Makanan",
  minuman: "Minuman",
};

const CHIP_BARIS: Record<PesananStatus, string> = {
  dikerjakan: "bg-orange-100 text-orange-800",
  selesai: "bg-green-100 text-green-800",
  batal: "bg-stone-200 text-stone-500",
};
const LABEL_BARIS: Record<PesananStatus, string> = {
  dikerjakan: "Dikerjakan",
  selesai: "Selesai",
  batal: "Batal",
};

/** Selisih jam pesanan → sekarang, dibulatkan ke menit. */
function lamaMenunggu(iso: string): string {
  const menit = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (menit < 1) return "baru saja";
  if (menit < 60) return `${menit} mnt`;
  const jam = Math.floor(menit / 60);
  return `${jam} jam ${menit % 60} mnt`;
}

/**
 * Riwayat "siapa menandai apa" untuk satu pesanan. Dimuat saat dibuka saja —
 * papan bisa menampung puluhan kartu dan riwayat hampir tak pernah dibaca.
 */
/**
 * Judul kotak/kartu: pesanan take away bernomor antrean tampil "🥡 TA-3" —
 * semuanya berasal dari meja "Kasir & Take Away" yang sama, jadi nama meja
 * tak membedakan apa pun.
 */
function judulPesanan(p: Pick<PesananRow, "nomor" | "meja" | "nomor_antrean">): string {
  const ta = labelAntrean(p.nomor_antrean);
  return ta ? `${ta}` : (p.nomor ?? p.meja ?? "Pesanan");
}

function RiwayatModal({
  pesanan,
  branchQuery,
  onClose,
}: {
  pesanan: PesananRow;
  /**
   * Cabang papan ini, dioper dari `PesananPage` — sama seperti
   * `KosongkanMejaModal` menerimanya. Bukan pilihan gaya: keempat pintu
   * `/pesanan/…` di berkas ini memanggil `resolveBranchId(c)` di server, yang
   * untuk owner/admin jatuh ke **cabang aktif pertama** bila `?branch_id=` tak
   * dikirim — dan lalu menuntut pesanannya ada di cabang itu.
   *
   * Terukur pada bill milik cabang kedua, dengan token pemilik:
   *   GET  /pesanan/:jenis/:id/log                tanpa → 404, dengan → 200
   *   POST /pesanan/:jenis/:id/status             tanpa → 404, dengan → 200
   *   POST /pesanan/:jenis/:id/item/:it/status    tanpa → 404, dengan → 200
   *   POST /pesanan/:jenis/:id/item/:it/sajian    tanpa → 404, dengan → 200
   *
   * Daftar papannya sendiri SUDAH mengirim cabang sejak awal; yang tertinggal
   * hanya tombol-tombolnya. Papan yang memuat kartunya dengan benar lalu
   * menolak setiap ketukan di atasnya persis bentuk "penjaga di satu pintu".
   */
  branchQuery: string;
  onClose: () => void;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["pesanan-log", pesanan.jenis, pesanan.id, branchQuery],
    queryFn: () =>
      api<PesananLogRow[]>(`/pesanan/${pesanan.jenis}/${pesanan.id}/log${branchQuery}`),
  });
  return (
    <Modal open onClose={onClose} title="Riwayat perubahan">
      {/* Cabang GAGAL didahulukan. Tanpa ini, bacaan yang gagal jatuh ke
          `(data ?? []).length === 0` dan layar menjawab "belum ada perubahan
          status" — kalimat yang justru menutup pertanyaan yang sedang dibawa
          orang ke sini. Riwayat ini dibuka untuk memastikan SIAPA yang menandai
          sajian; menjawab "tak ada apa-apa" saat sebenarnya tak terbaca membuat
          orang menyimpulkan tak ada yang menyentuhnya. */}
      {error ? (
        <p className="rounded-lg bg-red-50 px-3 py-3 text-center text-sm text-red-700">
          Riwayat gagal dimuat{error instanceof Error ? `: ${error.message}` : ""}. Tutup lalu
          buka lagi untuk mencoba ulang.
        </p>
      ) : isLoading ? (
        <Spinner />
      ) : (data ?? []).length === 0 ? (
        <p className="py-6 text-center text-sm text-stone-400">
          Belum ada perubahan status pada pesanan ini.
        </p>
      ) : (
        <ol className="space-y-2">
          {(data ?? []).map((r, i) => (
            <li key={i} className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm">
              <div className="font-medium text-stone-800">
                {/* nama baris di depan: yang dicari orang saat membuka riwayat
                    adalah "sajian mana", bukan "aksi apa" */}
                {r.item_nama && <span className="text-orange-700">{r.item_nama} — </span>}
                {r.aksi}
              </div>
              <div className="text-xs text-stone-500">
                {formatWaktu(r.waktu)} · {r.oleh ?? "—"}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

/**
 * Satu sajian dalam pesanan — SATUAN KERJA dapur.
 *
 * Tombolnya ada di sini, bukan di kartunya: dapur menyelesaikan minuman lebih
 * dulu lalu gorengan menyusul, dan dengan status setingkat kartu tak ada cara
 * memberi tahu siapa pun mana yang sudah keluar.
 *
 * Tombolnya SENGAJA tidak pernah dinonaktifkan sambil menunggu server. Dulu satu
 * bendera `sibuk` mematikan setiap tombol di SELURUH papan sampai satu permintaan
 * selesai — menandai satu minuman membekukan semua kartu. Sekarang perubahannya
 * sudah tampil sebelum permintaan berangkat, jadi tak ada yang perlu ditunggu;
 * menekan dua kali pun aman karena perintahnya "jadikan X", bukan "naikkan satu".
 */
/**
 * Owner & admin hanya MEMANTAU papan (permintaan pemilik 2026-11-03) — server
 * menolak tanda mereka (`sebab: "pesanan_lihat_saja"`), jadi tombolnya tak
 * ditawarkan sama sekali.
 */
const LihatSaja = createContext(false);
/**
 * Pembatalan sajian SEBELUM BAYAR (2026-12-03): hanya kasir, hanya open bill,
 * dengan alasan + PIN owner/admin. `null` = tombolnya tak ditawarkan.
 */
const BatalSajian = createContext<((it: PesananItemRow) => void) | null>(null);

function BarisPesanan({
  it,
  onStatus,
  onSajian,
}: {
  it: PesananItemRow;
  onStatus: (status: PesananStatus) => void;
  onSajian: (takeaway: boolean) => void;
}) {
  /*
   * `it.qty` SUDAH porsi yang ditagih — server mengurangkan yang direfund.
   * Yang dicoret di sini adalah baris yang tak menyisakan pekerjaan sama sekali:
   * dibatalkan dapur, atau seluruh porsinya sudah dikembalikan uangnya. Tanpa
   * baris keterangan di bawahnya, angka yang menyusut sendiri akan terbaca
   * seperti kesalahan sistem, bukan seperti keputusan yang memang diambil.
   */
  const habisRefund = it.qty_refund > 0 && it.qty <= 0;
  const lihatSaja = useContext(LihatSaja);
  const batalSajian = useContext(BatalSajian);
  return (
    <li className="rounded-lg border border-stone-100 bg-stone-50/60 px-2 py-1.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-sm text-stone-700">
          <span
            className={dibatalkanDapur(it.status) || habisRefund ? "line-through text-stone-400" : ""}
          >
            <span className="font-semibold text-stone-800">{it.qty}×</span> {it.nama}
          </span>
          {it.qty_refund > 0 && (
            <div className="text-xs font-semibold text-rose-600">
              ↩ {it.qty_refund} porsi dikembalikan — jangan dibuat
            </div>
          )}
          {(it.addons ?? []).length > 0 && (
            <div className="text-xs font-semibold text-orange-700">+ {ringkasAddon(it.addons)}</div>
          )}
          {it.catatan && <div className="text-xs italic text-orange-600"><Ikon i={NotebookPenIcon} /> {it.catatan}</div>}
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${CHIP_BARIS[it.status]}`}
        >
          {LABEL_BARIS[it.status]}
        </span>
      </div>
      {lihatSaja ? (
        <div className="mt-1 text-[11px] font-semibold text-stone-500">
          {it.sajian_takeaway ? <><Ikon i={ShoppingBagIcon} /> Bawa pulang</> : <><Ikon i={UtensilsIcon} /> Di tempat</>}
        </div>
      ) : (
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {it.status !== "selesai" && (
          <button
            onClick={() => onStatus("selesai")}
            data-testid="sajian-selesai"
            className="rounded-md bg-green-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-green-700"
          >
            <Ikon i={CircleCheckIcon} /> Selesai
          </button>
        )}
        {/*
          Tombol Batal HANYA untuk kasir, HANYA pada open bill (2026-12-03), dan
          selalu lewat alasan + PIN owner/admin (`BatalSajianModal`).
          Membatalkan pesanan menyentuh uang — tagihan, stok, dan tamu yang
          mungkin sudah menerima piringnya — jadi dapur tak diberi tombolnya.

          Kolom "Batal" TETAP ada: pesanan yang dibatalkan kasir (hapus bill di
          daftar Open Bill) harus tetap terlihat di sini, supaya dapur yang sedang
          memasaknya dapat sinyal untuk berhenti. Kalau kolomnya ikut dihapus,
          kartunya lenyap dari papan tanpa pemberitahuan apa pun.

          `↩ Kembalikan` DIPERTAHANKAN, termasuk pada baris yang batal: setelah
          Batal hilang, ini satu-satunya jalan mundur kalau ada yang salah tekan —
          dan pada baris batal ia membuka lagi bill yang telanjur dihapus kasir.
        */}
        {batalSajian && !dibatalkanDapur(it.status) && (
          <button
            onClick={() => batalSajian(it)}
            data-testid="tombol-batal-sajian"
            title="Batalkan sajian ini — alasan & PIN owner/admin"
            className="rounded-md bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-100"
          >
            <Ikon i={BanIcon} /> Batalkan
          </button>
        )}
        {it.status !== "dikerjakan" && (
          <button
            onClick={() => onStatus("dikerjakan")}
            title={
              dibatalkanDapur(it.status)
                ? "Kembalikan ke dapur — pesanan ini dibatalkan kasir"
                : "Belum selesai — kembalikan ke daftar kerja"
            }
            className="rounded-md bg-orange-100 px-2 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-200"
          >
            ↩ Kembalikan
          </button>
        )}
        <button
          onClick={() => onSajian(!it.sajian_takeaway)}
          title={
            it.sajian_takeaway ? "Sajikan di tempat" : "Bungkus untuk dibawa pulang"
          }
          className={`rounded-md px-2 py-1 text-[11px] font-semibold ${
            it.sajian_takeaway
              ? "bg-stone-200 text-stone-700 hover:bg-stone-300"
              : "bg-blue-50 text-blue-700 hover:bg-blue-100"
          }`}
        >
          {it.sajian_takeaway ? <><Ikon i={ShoppingBagIcon} /> Bawa pulang</> : <><Ikon i={UtensilsIcon} /> Di tempat</>}
        </button>
      </div>
      )}
      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[10px] text-stone-400">
        {/*
          Baris SELESAI menampilkan lama pengerjaannya; baris yang masih
          dikerjakan menampilkan jam masuknya. Sengaja bukan penghitung yang
          berdetak: papan ini menyala sepanjang shift, dan angka yang bergerak
          terus menarik mata ke pesanan paling lama — padahal yang butuh
          perhatian belum tentu itu.
        */}
        {it.durasi_detik != null ? (
          <span
            className="font-semibold text-stone-500"
            title={`Masuk ${formatWaktu(it.masuk_pada)}`}
          >
            <Ikon i={TimerIcon} /> {formatDurasi(it.durasi_detik)}
          </span>
        ) : (
          it.status === "dikerjakan" && <span>masuk {formatWaktu(it.masuk_pada)}</span>
        )}
        {it.status_oleh && it.status_pada && (
          <span>
            {it.status_oleh} · {formatWaktu(it.status_pada)}
          </span>
        )}
      </div>
    </li>
  );
}

/** Satu kotak hitungan jenis: "2/3 dikirim" + bilah kemajuan. */
function HitungJenis({ jenis, h }: { jenis: JenisMenu; h: HitungKirim }) {
  return (
    <div className="rounded-lg bg-stone-50 px-2 py-1.5" data-testid={`hitung-${jenis}`}>
      <div className="text-[11px] text-stone-500">{LABEL_JENIS[jenis]}</div>
      {h.total === 0 ? (
        <div className="text-sm font-bold text-stone-300">—</div>
      ) : (
        <>
          <div className="text-sm font-bold text-stone-800">
            {h.dikirim}
            <span className="text-[11px] font-medium text-stone-500">/{h.total} dikirim</span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-stone-200">
            <div
              className="h-full bg-green-600"
              style={{ width: `${Math.round((h.dikirim / h.total) * 100)}%` }}
            />
          </div>
        </>
      )}
    </div>
  );
}

/**
 * KOTAK GRID — ringkasan satu pesanan: siapa, sudah berapa lama, berapa
 * makanan & minuman yang sudah dan belum dikirim, dan pratinjau tiga menu
 * (yang belum dulu). Ketuk untuk membuka detail dengan tombol per sajian.
 */
function KotakPesanan({
  p,
  onBuka,
  sekarang,
}: {
  p: PesananRow;
  onBuka: () => void;
  /** jam dinding papan (ms) — berdetak, supaya kotak berubah merah tepat waktu */
  sekarang: number;
}) {
  const judul = judulPesanan(p);
  const siapa = p.customer ?? (p.nomor && p.nomor_antrean == null ? p.meja : null);
  const hitung = hitungKirimPerJenis(p.items);
  const batal = dibatalkanDapur(p.status);
  const selesai = p.status === "selesai";
  // TENGGAT 10 MENIT (permintaan pemilik 2026-11-11), dari sajian tertua yang
  // belum dikirim — bukan dari jam kartu: ronde tambahan pada bill yang sudah
  // lama dibuka tak langsung terbaca terlambat.
  const menitTunggu = menitMenungguTertua(p.items, sekarang);
  const lama = !selesai && !batal && pesananTerlambat(p.items, sekarang);
  const perluDitagih = !p.dibayar && !batal;
  const hidup = p.items.filter((it) => !dibatalkanDapur(it.status));
  // Pratinjau: yang BELUM dikirim dulu — itu yang perlu dikerjakan.
  const urut = [
    ...hidup.filter((it) => it.status !== "selesai"),
    ...hidup.filter((it) => it.status === "selesai"),
  ];
  const tampil = urut.slice(0, 3);
  const garis = batal
    ? "border-l-stone-300 opacity-70"
    : selesai
      ? "border-l-green-600"
      : lama
        ? "border-l-red-600"
        : "border-l-orange-500";
  return (
    <button
      type="button"
      onClick={onBuka}
      data-testid="kotak-pesanan"
      data-terlambat={lama ? "ya" : undefined}
      className={`flex min-h-[11rem] w-full flex-col gap-2 rounded-xl border border-l-4 p-3 text-left shadow-sm transition hover:shadow-md ${garis} ${
        lama ? "kedip-alarm border-2" : perluDitagih ? "border-amber-300 bg-white" : "border-stone-200 bg-white"
      }`}
    >
      <div className="flex w-full items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="break-words font-bold leading-tight text-stone-800">{judul}</div>
          {siapa && <div className="truncate text-xs font-medium text-orange-600"><Ikon i={UserRoundIcon} /> {siapa}</div>}
          <div className="text-[11px] text-stone-500">
            {formatWaktu(p.waktu)}
            {perluDitagih ? " · belum dibayar" : ""}
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
            batal
              ? "bg-stone-100 text-stone-500"
              : selesai
                ? "bg-green-50 text-green-700"
                : lama
                  ? "bg-red-50 text-red-700"
                  : "bg-orange-50 text-orange-700"
          }`}
        >
          {batal
            ? <><Ikon i={XIcon} /> batal</>
            : selesai
              ? <><Ikon i={CircleCheckIcon} /> selesai</>
              : lama
                ? <><Ikon i={SirenIcon} /> {menitTunggu} mnt</>
                : <><Ikon i={TimerIcon} /> {menitTunggu ?? 0} mnt</>}
        </span>
      </div>
      <div className="grid w-full grid-cols-2 gap-1.5">
        <HitungJenis jenis="makanan" h={hitung.makanan} />
        <HitungJenis jenis="minuman" h={hitung.minuman} />
      </div>
      <ul className="w-full space-y-0.5 text-xs">
        {tampil.map((it) => (
          <li
            key={it.id}
            className={`truncate ${it.status === "selesai" ? "text-stone-400 line-through" : "text-stone-700"}`}
          >
            {it.status === "selesai" ? "✓" : <Ikon i={HourglassIcon} />} {it.qty}× {it.nama}
          </li>
        ))}
        {urut.length > 3 && <li className="text-stone-400">+{urut.length - 3} menu lainnya</li>}
        {hidup.length === 0 && <li className="text-stone-400">Tanpa sajian.</li>}
      </ul>
    </button>
  );
}

/** Lamanya Selesai belum diterima sesudah porsi baru muncul di kartunya. */
const JEDA_PORSI_BARU_MS = 1_000;

/**
 * KETUKAN KEDUA DI TITIK YANG SAMA BUKAN TEKANAN BARU (UAT 2026-12-24, lanjutan
 * temuan 6).
 *
 * Begitu ditekan, tombol di bawah jari sudah lain: Selesai menjadi "Kembalikan"
 * (di layar kasir "Batalkan"), dan pesanan yang baru dibuka bisa memajang
 * "Pindahkan ke Selesai" persis di sana. Jaraknya di bawah setengah tinggi satu
 * sajian, jadi menekan dua sajian berturut-turut tetap diterima.
 */
const JEDA_KETUKAN_MS = 1_000;
const JARAK_KETUKAN_PX = 40;

/** Dipasang sebagai `onClickCapture` di akar halaman, supaya ketukan yang membuka kartunya ikut dihitung. */
function useAbaikanKetukanKedua() {
  const lalu = useRef({ pada: 0, x: 0, y: 0 });
  return (e: MouseEvent) => {
    const tombol = (e.target as Element).closest("button, [role=button]");
    // `detail` 0 = ditekan dari papan ketik: tak punya titik.
    if (!tombol || e.detail === 0) return;
    const { pada, x, y } = lalu.current;
    const kedua =
      Date.now() - pada < JEDA_KETUKAN_MS && Math.hypot(e.clientX - x, e.clientY - y) < JARAK_KETUKAN_PX;
    if (kedua && tombol.closest("[data-kartu-pesanan]")) e.stopPropagation();
    else lalu.current = { pada: Date.now(), x: e.clientX, y: e.clientY };
  };
}

function KartuPesanan({
  p,
  baruMasuk,
  onStatusItem,
  onSajianItem,
  onPindahSelesai,
  onRiwayat,
}: {
  p: PesananRow;
  /** Yang tak ikut selesai karena belum tampil saat tombolnya ditekan. */
  baruMasuk: PesananItemRow[];
  onStatusItem: (itemId: string, status: PesananStatus) => void;
  onSajianItem: (itemId: string, takeaway: boolean) => void;
  onPindahSelesai: () => void;
  onRiwayat: () => void;
}) {
  const lihatSaja = useContext(LihatSaja);
  // label meja SUDAH berbunyi "Meja 1"/"Ruang Tunggu" — jangan diberi awalan
  // lagi, hasilnya "Meja Meja 1".
  const judul = judulPesanan(p);
  // Penanda penyajian BEDA dari fakta pembukuan (is_dine_in) → katakan, jangan
  // sembunyikan. Diperiksa PER BARIS: kartu yang cuma sebagian dibungkus tetap
  // berbeda, dan pada penjualan lunas kemasannya sudah masuk HPP & keluar dari
  // stok. Yang TIDAK boleh dikatakan: kapan bedanya muncul — baris bisa LAHIR
  // begini (lihat `sajianBedaDariNota`).
  const bedaDariNota = sajianBedaDariNota(p);
  // "Belum dibayar" adalah AJAKAN menagih, jadi hanya untuk pesanan yang masih
  // hidup. Pada pesanan batal tak ada yang perlu ditagih — menandainya kuning
  // justru menyuruh kasir mengejar uang yang memang tak akan datang.
  const perluDitagih = !p.dibayar && !dibatalkanDapur(p.status);
  const sisa = p.items.length - p.item_selesai - p.item_batal;
  /*
   * KETUKAN GANDA. Porsi barunya muncul sepersekian detik sesudah Selesai ditekan
   * dan daftarnya bergeser, jadi tombol Selesai-nya bisa jatuh persis di bawah
   * jari yang sama: 16 dari 18 ketukan ganda ikut menutupnya (terukur 2026-12-25).
   */
  const munculPada = useRef(0);
  const sudahTampil = useRef<string[]>([]);
  useEffect(() => {
    const id = baruMasuk.map((it) => it.id);
    if (id.some((x) => !sudahTampil.current.includes(x))) munculPada.current = Date.now();
    sudahTampil.current = id;
  });
  const bolehSelesai = () => Date.now() - munculPada.current >= JEDA_PORSI_BARU_MS;
  return (
    <div
      data-kartu-pesanan
      className={`rounded-xl border bg-white p-3 shadow-sm ${
        perluDitagih ? "border-amber-400 ring-1 ring-amber-200" : "border-stone-200"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {/* nomor struk = identitas pesanan di dapur; biarkan melipat (di tanda
              hubung), jangan dipotong jadi "PUSAT-20260729-0…" yang tak bisa
              dicocokkan dengan struk di tangan pelanggan */}
          <div className="font-bold text-stone-800">{judul}</div>
          <div className="text-xs text-stone-500">
            {formatWaktu(p.waktu)} · {lamaMenunggu(p.waktu)}
            {p.meja && p.nomor ? ` · ${p.meja}` : ""}
          </div>
          {p.customer && (
            <div className="truncate text-xs font-medium text-orange-600"><Ikon i={UserRoundIcon} /> {p.customer}</div>
          )}
        </div>
        <div className="shrink-0 text-right">
          <div className="text-sm font-bold text-stone-800">{formatRupiah(p.total)}</div>
          {perluDitagih && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
              Belum dibayar
            </span>
          )}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        {/* Ringkasan pengerjaan: inilah yang dicari orang dari kejauhan —
            berapa sajian yang sudah keluar dari pesanan ini. */}
        {p.items.length > 0 && (
          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
            {p.item_selesai}/{p.items.length} selesai
            {sisa > 0 ? ` · ${sisa} jalan` : ""}
            {p.item_batal > 0 ? ` · ${p.item_batal} batal` : ""}
          </span>
        )}
        {p.sajian_takeaway && (
          <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[11px] font-semibold text-stone-700">
            <Ikon i={ShoppingBagIcon} /> Semua bawa pulang
          </span>
        )}
        {bedaDariNota && (
          <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-semibold text-purple-700">
            penyajian beda dari nota
          </span>
        )}
      </div>

      {/* Dikelompokkan Makanan / Minuman — dapur dan bar mencari bagiannya
          sendiri. Satu jenis saja → tanpa judul kelompok. */}
      {(["makanan", "minuman"] as const).map((jenis) => {
        const isi = p.items.filter((it) => it.jenis === jenis);
        if (isi.length === 0) return null;
        const duaJenis = p.items.some((it) => it.jenis !== jenis);
        return (
          <div key={jenis} className="mt-2 border-t border-stone-100 pt-2">
            {duaJenis && (
              <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-400">
                {LABEL_JENIS[jenis]}
              </div>
            )}
            <ul className="space-y-1.5">
              {isi.map((it) => (
                <BarisPesanan
                  key={it.id}
                  it={it}
                  onStatus={(status) => {
                    if (status !== "selesai" || bolehSelesai()) onStatusItem(it.id, status);
                  }}
                  onSajian={(takeaway) => onSajianItem(it.id, takeaway)}
                />
              ))}
            </ul>
          </div>
        );
      })}
      {p.items.length === 0 && (
        <div className="mt-2 border-t border-stone-100 pt-2 text-xs text-stone-400">Tanpa item.</div>
      )}
      {p.catatan && (
        <div className="mt-2 rounded-lg bg-orange-50 px-2 py-1 text-xs text-orange-800">
          <Ikon i={NotebookPenIcon} /> {p.catatan}
        </div>
      )}

      {/*
        SATU pintasan kartu, dan hanya yang aman: pindahkan pesanan ini ke
        Selesai. Pesanan satu-dua sajian adalah mayoritas, dan menekan tombol
        per baris untuk itu melelahkan — jadi pintasannya tetap perlu ada.

        Papan ini TIDAK punya Batal sama sekali — tidak per sajian, tidak per
        kartu. Membatalkan pesanan menyentuh uang, dan itu pekerjaan kasir.
        "Kembalikan semua" juga tak ada: mengembalikan pesanan yang sudah keluar
        adalah koreksi, dan koreksi menunjuk sajian tertentu.
      */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-stone-100 pt-2">
        {!lihatSaja && p.status !== "selesai" && p.items.length > 0 && (
          <button
            onClick={() => bolehSelesai() && onPindahSelesai()}
            title="Tandai semua sajian yang masih dikerjakan sebagai selesai (yang batal tetap batal)"
            className="rounded-lg bg-green-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-green-700"
          >
            <Ikon i={CircleCheckIcon} /> Pindahkan ke Selesai
          </button>
        )}
        <button
          onClick={onRiwayat}
          className="ml-auto text-xs font-medium text-stone-500 underline hover:text-stone-700"
        >
          Riwayat
        </button>
      </div>
      {p.durasi_detik != null && (
        <div className="mt-1.5 text-[11px] font-semibold text-emerald-700">
          <Ikon i={TimerIcon} /> Rampung dalam {formatDurasi(p.durasi_detik)}
        </div>
      )}
      {p.status_oleh && p.status_pada && (
        <div className="mt-1.5 text-[11px] text-stone-400">
          Terakhir: {p.status_oleh} · {formatWaktu(p.status_pada)}
        </div>
      )}
      {/* Menempel di tepi bawah: kartu yang panjang digulir di dalam lembarnya. */}
      {baruMasuk.length > 0 && (
        <div
          role="status"
          data-testid="porsi-baru"
          className="sticky bottom-0 mt-3 rounded-lg bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900 ring-1 ring-amber-300"
        >
          <Ikon i={BellIcon} /> {baruMasuk.map((it) => `${it.qty}× ${it.nama}`).join(", ")} baru masuk, jadi
          belum ikut selesai.
        </div>
      )}
    </div>
  );
}

/**
 * PAPAN PESANAN MASUK — layar kerja dapur/bar/kasir di komputer cabang.
 *
 * Menyatukan pesanan yang belum dibayar (open bill) dengan yang sudah dibayar
 * pada tanggal berjalan, supaya tak ada pesanan yang "tertinggal" hanya karena
 * pelanggan belum ke kasir. Satu pesanan = satu kartu, bahkan saat berpindah
 * dari open bill ke penjualan (status tiap barisnya ikut terbawa).
 *
 * Yang ditandai dapur adalah BARIS, bukan kartu. Status kartu cuma turunan:
 * ia pindah ke kolom Selesai saat tak ada lagi sajian yang menunggu.
 */
/** Berapa pesanan terlambat yang disebut namanya di spanduk sebelum diringkas. */
const MAKS_NAMA_TERLAMBAT = 6;

export function PesananPage() {
  const { query: branchQuery } = useCabangData();
  const queryClient = useQueryClient();
  const { auth } = useAuth();
  /**
   * TANGGAL PAPAN IKUT JAM DINDING, kecuali memang dipilih sendiri.
   *
   * Dulu tanggalnya `useState(hariIniWIB())` — dibekukan saat halaman dibuka.
   * Tablet dapur menyala sepanjang shift, dan banyak rumah makan masih melayani
   * lewat tengah malam. Begitu tanggal berganti, server mulai membukukan
   * pesanan pada tanggal BARU sementara papan terus meminta yang LAMA — dengan
   * sukses, tiap 15 detik, selamanya. Pesanan baru tak pernah muncul dan tak
   * ada apa pun yang mengatakannya; kartu kemarin tetap terpampang seolah
   * papannya sehat. Di layar inilah keterlambatan berujung makanan tak dibuat.
   *
   * Bukti bahwa ini nyata dan bukan tafsir: badge "Pesanan Masuk" di sidebar
   * menghitung `hariIniWIB()` setiap render, jadi sesudah tengah malam sidebar
   * dan papan menyebut angka yang berbeda — dan yang salah justru papan, layar
   * yang dipakai orang bekerja.
   *
   * `null` = ikut hari ini. Tanggal yang DIPILIH orang tetap dihormati, dan
   * spanduk di bawah yang memberitahu bahwa yang tampil bukan hari ini.
   */
  const [hariIni, setHariIni] = useState(hariIniWIB());
  useEffect(() => {
    // Menyetel nilai yang sama tidak menyebabkan render ulang, jadi denyut ini
    // gratis sampai tanggalnya benar-benar berganti.
    const t = setInterval(() => setHariIni(hariIniWIB()), 60_000);
    return () => clearInterval(t);
  }, []);
  /**
   * Jam dinding untuk ALARM TENGGAT: berdetak tiap 5 detik supaya kotak
   * berubah merah (dan mulai berbunyi) tepat saat menit ke-10 lewat — bukan
   * menunggu polling 15 detik berikutnya atau ketukan orang.
   */
  const [sekarang, setSekarang] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setSekarang(Date.now()), 5_000);
    return () => clearInterval(t);
  }, []);
  const [tanggalPilihan, setTanggalPilihan] = useState<string | null>(null);
  const tanggal = tanggalPilihan ?? hariIni;
  const [saringan, setSaringan] = useState<Saringan>("dikerjakan");
  /** kunci `jenis:id` pesanan yang detailnya sedang dibuka */
  const [dibuka, setDibuka] = useState<string | null>(null);
  const [riwayat, setRiwayat] = useState<PesananRow | null>(null);
  /**
   * DENAH (bawaan) atau GRID kotak — permintaan pemilik 2026-11-11: papan
   * mengikuti denah meja & ruangan; grid tetap ada untuk hari yang sangat
   * ramai. Pilihan diingat per perangkat.
   */
  const [tampilan, setTampilan] = useState<"denah" | "grid">(() =>
    bacaLokal("kakarut.papanTampilan") === "grid" ? "grid" : "denah",
  );
  useEffect(() => {
    tulisLokal("kakarut.papanTampilan", tampilan);
  }, [tampilan]);
  /** meja yang daftar pesanannya sedang dibuka (lebih dari satu pesanan) */
  const [mejaDibuka, setMejaDibuka] = useState<string | null>(null);
  const { data: mejaList, error: gagalMeja } = useQuery({
    queryKey: ["meja", branchQuery],
    queryFn: () => api<MejaDto[]>(`/meja${branchQuery}`),
  });
  // Ruangan hanya bingkai tata letak: gagal dimuat → denah tetap tampil
  // tanpa bingkai, dan papan MENGATAKANNYA (bukan diam-diam tanpa ruangan).
  const { data: ruanganData, error: gagalRuangan } = useQuery({
    queryKey: ["meja-ruangan", branchQuery],
    queryFn: () => api<RuanganDto[]>(`/meja/ruangan${branchQuery}`),
  });
  const ruanganList = ruanganData ?? [];

  const kunci = ["pesanan", branchQuery, tanggal];
  const qs = `${branchQuery ? `${branchQuery}&` : "?"}tanggal=${tanggal}`;
  /**
   * Selama ada tombol status yang belum dijawab server, polling DIMATIKAN —
   * supaya tak ada permintaan BARU yang berangkat dan balapan dengan
   * penyegaran di `onSettled`.
   *
   * Ini TIDAK menutup permintaan yang sudah TERLANJUR di udara saat tombol
   * ditekan: `refetchInterval: false` hanya menghentikan penjadwalan
   * berikutnya, dan `adaAksi` baru bernilai true SESUDAH `onMutate` jalan.
   * Jawaban yang berangkat sebelum ketukan tetap mendarat sesudahnya dan
   * menimpa tampilan optimistis dengan status lama. Yang membatalkannya adalah
   * `cancelQueries` di `terapkanOptimistis`.
   */
  const adaAksi = useIsMutating({ mutationKey: ["pesanan-aksi"] }) > 0;
  const { data, isLoading, error } = useQuery({
    queryKey: kunci,
    queryFn: () => api<PesananRow[]>(`/pesanan${qs}`),
    // Papan dapur = satu-satunya layar yang keterlambatannya berujung makanan
    // tak dibuat, jadi lebih rapat dari norma 30 dtk aplikasi ini.
    refetchInterval: adaAksi ? false : 15_000,
  });

  /**
   * TAMPILKAN DULU, KIRIM BELAKANGAN.
   *
   * Dapur menekan tombol ini puluhan kali per shift sambil memegang piring.
   * Menunggu satu putaran jaringan + satu refetch penuh sebelum badge berubah
   * membuat setiap ketukan terasa menggantung — itu keluhan "lemot"-nya. Kartu
   * di cache diperbarui lebih dulu memakai aturan turunan yang SAMA dengan
   * server (`ringkasPesanan`), jadi kolom, hitungan "2/3 selesai", dan urutan
   * langsung benar. Kalau servernya menolak, `onError` memulihkan apa adanya.
   *
   * MEMBATALKAN BACAAN YANG SEDANG DI UDARA lebih dulu, dan itu bukan formalitas
   * resep. Papan ini memoles ulang tiap 15 detik, jadi hampir selalu ada satu
   * permintaan yang sudah berangkat saat jari menekan tombol. Jawabannya
   * membawa keadaan SEBELUM ketukan; mendarat sesudah tulisan optimistis, ia
   * menimpanya — kartu melompat balik ke kolom asalnya, lalu maju lagi begitu
   * `onSettled` menyegarkan. Di dapur lompatan itu terbaca "ketukan saya tidak
   * masuk", dan orang menekan lagi.
   *
   * `api()` tak membaca `AbortSignal`, jadi permintaannya memang tetap selesai
   * di jaringan — yang penting hasilnya tak lagi ditulis ke cache.
   */
  async function terapkanOptimistis(
    p: PesananRow,
    ubahBaris: (it: PesananItemRow) => PesananItemRow,
  ): Promise<{ sebelum: PesananRow[] | undefined }> {
    await queryClient.cancelQueries({ queryKey: kunci });
    const sebelum = queryClient.getQueryData<PesananRow[]>(kunci);
    queryClient.setQueryData<PesananRow[]>(kunci, (lama) =>
      lama
        ? urutkanPesanan(
            lama.map((r) => {
              if (r.jenis !== p.jenis || r.id !== p.id) return r;
              const items = r.items.map(ubahBaris);
              return { ...r, items, ...ringkasPesanan(items) };
            }),
          )
        : lama,
    );
    return { sebelum };
  }
  const pulihkan = (ctx: { sebelum: PesananRow[] | undefined } | undefined) => {
    if (ctx?.sebelum) queryClient.setQueryData(kunci, ctx.sebelum);
  };
  const segarkan = () => {
    queryClient.invalidateQueries({ queryKey: ["pesanan"] });
    queryClient.invalidateQueries({ queryKey: ["pesanan-log"] });
  };
  /**
   * Menandai TA pada penjualan yang SUDAH DIBAYAR bukan lagi sekadar penanda
   * penyajian: server menghitung ulang `hpp_satuan`/`total_hpp` dan menulis
   * ulang `sale_consumptions` (`hitungUlangBiayaPenjualan`). Uang dan stok
   * benar-benar berpindah.
   *
   * Tanpa ini papan tampak berhasil sementara Laporan dan Stok masih memajang
   * angka lama — dan gejalanya justru membuat orang menyimpulkan fiturnya tak
   * bekerja, padahal pembukuannya sudah benar.
   *
   * Sengaja TIDAK disatukan ke `segarkan`: papan dapur menekan tombol status
   * terus-menerus, dan menyegarkan stok/laporan tiap ketukan membebani tablet
   * tanpa alasan. Hanya `sajian` yang memindahkan uang.
   *
   * Cakupannya pun dipilih, bukan disapu rata: `laporan` memuat `total_hpp`,
   * `riwayat` memajang penjualan yang penandanya baru berubah, `stok` memuat
   * saldo bahan kemasan. `menu-laris` tak memuat HPP dan `laporan-pembelian`
   * urusan pembelian — keduanya tak tersentuh.
   */
  const segarkanBiaya = () => {
    queryClient.invalidateQueries({ queryKey: ["stok"] });
    queryClient.invalidateQueries({ queryKey: ["laporan"] });
    queryClient.invalidateQueries({ queryKey: ["riwayat"] });
  };
  /** Jejak "siapa & kapan" versi klien — ditimpa jawaban server saat refetch. */
  const jejak = () => ({
    status_oleh: auth?.user.nama ?? null,
    status_pada: new Date().toISOString(),
  });
  /**
   * Baris yang baru ditandai, LENGKAP dengan durasinya.
   *
   * Tanpa menghitungnya di sini, baris yang baru diketuk tampil tanpa angka
   * sampai refetch berikutnya — persis lompatan yang `terapkanOptimistis` di
   * atas dibuat untuk mencegah. Rumusnya diambil dari `@kakarut/shared`, yang
   * itu juga dipakai server: dua salinan akan melahirkan dua angka yang
   * berselisih beberapa detik di layar yang sama.
   */
  const tandai = (it: PesananItemRow, status: PesananStatus): PesananItemRow => {
    const baru = { ...it, status, ...jejak() };
    return { ...baru, durasi_detik: durasiPesananDetik(baru) };
  };

  /**
   * YANG BELUM TAMPIL TAK IKUT SELESAI (UAT 2026-12-24, lanjutan temuan 6).
   *
   * Papan ini tertinggal sampai 15 detik dari kasirnya. Porsi yang ditambah di
   * sela itu dulu ikut tercatat selesai: ditagih, tak pernah dimasak. Karena itu
   * Selesai menyebut porsi yang sedang tampil, dan server menyisakan selebihnya
   * sebagai pekerjaan baru. Hanya untuk open bill: yang sudah dibayar tak bisa
   * bertambah lagi.
   */
  const terlihat = (p: PesananRow, pilih: (it: PesananItemRow) => boolean) =>
    p.jenis === "open_bill" ? p.items.filter(pilih).map(({ id, qty }) => ({ id, qty })) : undefined;
  /** Disebut di kartunya sampai dikerjakan, atau sampai kartunya ditutup. */
  const [belumIkut, setBelumIkut] = useState<ReadonlySet<string>>(new Set());
  const catatBelumIkut = (d: PesananStatusHasil) =>
    setBelumIkut((lama) => new Set([...lama, ...d.porsi_baru.map((b) => b.id)]));

  const statusItem = useMutation({
    mutationKey: ["pesanan-aksi"],
    mutationFn: (v: { p: PesananRow; itemId: string; status: PesananStatus }) =>
      api<PesananStatusHasil>(`/pesanan/${v.p.jenis}/${v.p.id}/item/${v.itemId}/status${branchQuery}`, {
        method: "POST",
        body: {
          status: v.status,
          porsi_terlihat:
            v.status === "selesai" ? terlihat(v.p, (it) => it.id === v.itemId)?.[0]?.qty : undefined,
        },
      }),
    onMutate: (v) =>
      terapkanOptimistis(v.p, (it) =>
        it.id === v.itemId ? tandai(it, v.status) : it,
      ),
    onSuccess: catatBelumIkut,
    onError: (_e, _v, ctx) => pulihkan(ctx),
    onSettled: segarkan,
  });
  const sajianItem = useMutation({
    mutationKey: ["pesanan-aksi"],
    mutationFn: (v: { p: PesananRow; itemId: string; takeaway: boolean }) =>
      api(`/pesanan/${v.p.jenis}/${v.p.id}/item/${v.itemId}/sajian${branchQuery}`, {
        method: "POST",
        body: { takeaway: v.takeaway },
      }),
    onMutate: (v) =>
      terapkanOptimistis(v.p, (it) =>
        it.id === v.itemId ? { ...it, sajian_takeaway: v.takeaway } : it,
      ),
    onError: (_e, _v, ctx) => pulihkan(ctx),
    onSettled: (_d, _e, v) => {
      segarkan();
      // Bill yang belum dibayar belum punya biaya terbuku — penandanya baru
      // sampai ke angka saat dibayar, jadi tak ada yang basi untuk disegarkan.
      if (v.p.jenis === "penjualan") segarkanBiaya();
    },
  });
  /**
   * "Pindahkan ke Selesai" — satu tombol untuk seluruh kartu.
   *
   * Hanya baris yang masih `dikerjakan` yang ikut selesai; yang `batal` tetap
   * batal. Menandai pesanan kelar bukan alasan menghidupkan lagi sajian yang
   * dibatalkan — servernya menerapkan aturan yang sama.
   */
  const pindahSelesai = useMutation({
    mutationKey: ["pesanan-aksi"],
    mutationFn: (v: { p: PesananRow }) =>
      api<PesananStatusHasil>(`/pesanan/${v.p.jenis}/${v.p.id}/status${branchQuery}`, {
        method: "POST",
        body: {
          status: "selesai",
          baris_terlihat: terlihat(v.p, (it) => it.status === "dikerjakan"),
        },
      }),
    onMutate: (v) =>
      terapkanOptimistis(v.p, (it) =>
        it.status === "dikerjakan" ? tandai(it, "selesai") : it,
      ),
    onSuccess: catatBelumIkut,
    onError: (_e, _v, ctx) => pulihkan(ctx),
    onSettled: segarkan,
  });
  const galat = statusItem.error ?? sajianItem.error ?? pindahSelesai.error;

  const rows = data ?? [];
  const perSaringan = (s: Saringan) => (s === "semua" ? rows : rows.filter((r) => r.status === s));
  /**
   * Yang TAMPIL di grid. Saringan "Dikerjakan" diurutkan dari yang PALING LAMA
   * menunggu (kiri atas) — antrean dapur dikerjakan dari yang masuk duluan.
   * Saringan lain mengikuti urutan papan (yang terakhir disentuh di atas).
   */
  // Pesanan TERLAMBAT di SELURUH papan (bukan cuma yang tersaring): alarm
  // tetap berbunyi walau kasir sedang membuka tab Selesai.
  const terlambat = rows.filter(
    (r) => !dibatalkanDapur(r.status) && r.status !== "selesai" && pesananTerlambat(r.items, sekarang),
  );
  const alarm = useAlarmPesanan(terlambat.length > 0);
  // Untuk spanduk: paling lama menunggu di depan (`waktu` = jam pesanan masuk).
  const terlambatUrut = [...terlambat].sort((a, b) => a.waktu.localeCompare(b.waktu));
  const [terlambatSemua, setTerlambatSemua] = useState(false);
  const tampilGrid =
    saringan === "dikerjakan"
      ? [...perSaringan(saringan)].sort((a, b) => a.waktu.localeCompare(b.waktu))
      : perSaringan(saringan);
  const kunciKartu = (p: PesananRow) => `${p.jenis}:${p.id}`;
  // Detail selalu dibaca dari `rows` terbaru: kartu yang terbuka ikut bergerak
  // saat sajiannya ditandai (optimistis maupun hasil polling).
  const pesananDibuka = dibuka ? rows.find((r) => kunciKartu(r) === dibuka) : undefined;
  const sajianJalan = rows.reduce(
    (n, r) => n + r.items.filter((i) => i.status === "dikerjakan").length,
    0,
  );
  /**
   * GAGAL MEMUAT ≠ TIDAK ADA PESANAN — dan di layar inilah bedanya paling mahal.
   *
   * Aturan ini sudah dipatuhi `RiwayatModal` di berkas yang sama, tapi papannya
   * sendiri belum. Saat bacaan pertama gagal, `data` undefined → `rows` kosong,
   * dan layar mengucapkan TIGA pernyataan sekaligus: ketiga kolom berbunyi
   * "Kosong.", penghitungnya menulis "0 pesanan", dan **0** sajian masih
   * dikerjakan — angka tebal yang dibaca sekilas dari seberang dapur.
   *
   * Yang membuatnya berbahaya bukan kalimatnya, melainkan tindakan yang
   * disimpulkan darinya: papan kosong berarti tak ada yang perlu dimasak.
   * Dokumentasi halaman ini sendiri menyebut layar ini "satu-satunya layar yang
   * keterlambatannya berujung makanan tak dibuat".
   *
   * Dan bacaan pertama yang gagal bukan kasus langka di sini: kunci query
   * memuat cabang DAN tanggal, jadi setiap pergantian cabang, setiap pilihan
   * tanggal, dan — yang paling penting — pergantian hari lewat tengah malam
   * memulai kunci BARU tanpa cache. Tepat pada momen yang komentar tanggal di
   * atas ada untuk menyelamatkannya.
   *
   * Dibedakan dari galat menyegarkan: bila `data` masih ada, kartunya nyata
   * (mungkin basi) dan tak boleh disembunyikan — yang dibutuhkan cuma
   * peringatan bahwa papannya berhenti bergerak.
   */
  const gagalTotal = error != null && data === undefined;
  const gagalSegar = error != null && data !== undefined;
  // Kasir membatalkan sajian open bill (alasan + PIN owner/admin, 2026-12-03).
  const bolehBatalSajian = auth?.user.role === "cashier";
  const [batalSasaran, setBatalSasaran] = useState<{ p: PesananRow; it: PesananItemRow } | null>(null);
  const batalSajian = useMutation({
    mutationFn: (v: { p: PesananRow; it: PesananItemRow; izin: IzinBatalIsian }) =>
      api(`/pesanan/${v.p.jenis}/${v.p.id}/item/${v.it.id}/status${branchQuery}`, {
        method: "POST",
        body: { status: "batal", ...v.izin },
      }),
    onSuccess: () => {
      setBatalSasaran(null);
      segarkan();
    },
  });
  const lihatSaja = auth?.user.role === "owner" || auth?.user.role === "admin";
  const abaikanKetukanKedua = useAbaikanKetukanKedua();

  return (
    <LihatSaja.Provider value={lihatSaja}>
    <div className="max-w-7xl" onClickCapture={abaikanKetukanKedua}>
      <PageTitle>Papan Pesanan Masuk</PageTitle>
      <CabangDataBar />
      {lihatSaja && (
        <div
          className="mb-3 rounded-lg border border-stone-200 bg-stone-50 px-4 py-2 text-sm text-stone-700"
          data-testid="pesanan-lihat-saja"
        >
          <Ikon i={EyeIcon} /> <b>Mode pantau.</b> Owner dan admin hanya melihat papan ini — pesanan ditandai
          selesai oleh kasir atau dapur.
        </div>
      )}
      <Penjelasan id="pesanan" judul="Cara kerja papan ini">
        Setiap pesanan yang diinput kasir muncul di sini — termasuk yang{" "}
        <b>belum dibayar</b>. Tandai <b>tiap sajian</b> begitu keluar dari dapur, jadi
        semua orang tahu mana yang sudah dan mana yang belum. Tombol <b>bawa pulang</b>{" "}
        hanya mengubah cara penyajian, tidak mengubah nota atau perhitungan stok.
        {/* Tanpa keterangan ini, dapur akan mencari tombol Batal yang sudah tak
            ada dan menyangka papannya rusak. */}
        <div className="mt-1">
          <b>Membatalkan pesanan dilakukan kasir</b>, bukan dari papan ini — karena
          menyangkut tagihan. Pesanan yang dibatalkan kasir tetap muncul di kolom{" "}
          <b>Batal</b> supaya dapur tahu harus berhenti memasak.
        </div>
      </Penjelasan>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          type="date"
          value={tanggal}
          // Dikosongkan = kembali mengikuti hari ini, bukan tanggal kosong.
          onChange={(e) => setTanggalPilihan(e.target.value || null)}
          className="h-11 rounded-lg border border-stone-300 px-3 text-base focus:border-orange-500 focus:outline-none"
          aria-label="Tanggal pesanan"
        />
        <div className="text-sm text-stone-500">
          {/* Angka tebal ini dibaca sekilas dari seberang dapur; "0" yang
              sebetulnya "tak terbaca" adalah kebohongan yang paling mahal di
              halaman ini. */}
          {gagalTotal ? (
            <span className="text-red-700">jumlah pesanan tidak terbaca</span>
          ) : (
            <>
              {rows.length} pesanan · <b>{sajianJalan}</b> sajian masih dikerjakan
            </>
          )}
        </div>
      </div>

      {/* ALARM TENGGAT: pesanan yang sajiannya menunggu ≥ 10 menit. Suaranya
          SELALU aktif — tak ada tombol mati (permintaan pemilik 2026-11-11).
          Yang tersisa hanya membuka kunci suara peramban sesudah halaman dimuat. */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {alarm.terkunci ? (
          <button
            type="button"
            onClick={alarm.bukaKunci}
            data-testid="tombol-aktifkan-suara"
            className="rounded-full bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Ikon i={BellIcon} /> Ketuk untuk mengaktifkan suara alarm
          </button>
        ) : (
          <span
            data-testid="suara-alarm-aktif"
            className="rounded-full bg-stone-800 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Ikon i={BellIcon} /> Suara alarm selalu aktif
          </span>
        )}
        <span className="text-xs text-stone-500">
          Kotak berkedip merah & berbunyi bila pesanan belum selesai dalam {TENGGAT_PESANAN_MENIT} menit.
        </span>
      </div>
      {terlambat.length > 0 && (
        <div
          className="kedip-alarm mb-3 rounded-lg border-2 px-3 py-2 text-sm font-semibold text-red-800"
          data-testid="spanduk-terlambat"
        >
          <Ikon i={SirenIcon} className="text-red-600" /> {terlambat.length} pesanan lewat {TENGGAT_PESANAN_MENIT} menit — segera selesaikan:{" "}
          {/* Yang PALING LAMA menunggu disebut lebih dulu, dan hanya beberapa:
              spanduk yang menulis seratus nomor mendorong papannya keluar
              layar — justru saat papan itu paling dibutuhkan. Sisanya tetap
              terjangkau lewat satu ketukan, dan tiap kotaknya tetap berkedip. */}
          {(terlambatSemua ? terlambatUrut : terlambatUrut.slice(0, MAKS_NAMA_TERLAMBAT))
            .map((r) => (r.nomor_antrean != null ? judulPesanan(r) : (r.customer ?? r.meja ?? r.nomor ?? "Pesanan")))
            .join(", ")}
          {terlambatUrut.length > MAKS_NAMA_TERLAMBAT && (
            <>
              {!terlambatSemua && <> dan {terlambatUrut.length - MAKS_NAMA_TERLAMBAT} lainnya</>}{" "}
              <button
                type="button"
                data-testid="spanduk-terlambat-semua"
                onClick={() => setTerlambatSemua((v) => !v)}
                className="underline underline-offset-2"
              >
                {terlambatSemua ? "ringkas" : "tampilkan semua"}
              </button>
            </>
          )}
          {alarm.terkunci && (
            <span className="ml-1 font-normal">
              (suara belum bisa berbunyi — ketuk di mana saja pada halaman ini untuk menyalakannya)
            </span>
          )}
        </div>
      )}

      {/* Papan yang tidak menampilkan hari ini WAJIB mengatakannya. Kotak
          tanggal terbaca seperti penyaring biasa, dan dapur tak punya cara lain
          tahu bahwa pesanan baru tidak akan pernah muncul di layar ini. */}
      {tanggal !== hariIni && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>
            Papan menampilkan <b>{formatTanggal(tanggal)}</b> — bukan hari ini. Pesanan
            baru tidak akan muncul di sini.
          </span>
          <button
            type="button"
            onClick={() => setTanggalPilihan(null)}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Ke hari ini
          </button>
        </div>
      )}

      <ErrorText error={error ?? galat} />

      {/* Penyegaran yang gagal sementara kartunya masih ada: kartunya NYATA,
          jadi jangan disembunyikan — tapi papan ini memoles ulang tiap 15 detik
          dan diamnya terbaca seperti "tak ada pesanan baru". Yang dibutuhkan
          cuma pemberitahuan bahwa layarnya berhenti bergerak. */}
      {gagalSegar && (
        <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Papan <b>berhenti menyegarkan</b> — yang tampil di bawah adalah bacaan
          terakhir yang berhasil. Pesanan yang masuk setelah itu belum tentu terlihat.
        </div>
      )}

      {/* Saringan + cacahnya. Ikut menyembunyikan diri saat papan tak terbaca:
          "(0)" pada tiap chip adalah pernyataan "tak ada pesanan", cuma kecil. */}
      <div className={`mb-3 flex-wrap gap-2 ${gagalTotal ? "hidden" : "flex"}`}>
        {SARINGAN.map((k) => (
          <button
            key={k.nilai}
            onClick={() => setSaringan(k.nilai)}
            data-testid={`saringan-${k.nilai}`}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
              saringan === k.nilai
                ? "bg-orange-600 text-white"
                : "bg-white text-stone-600 ring-1 ring-stone-200"
            }`}
          >
            {k.judul} ({perSaringan(k.nilai).length})
          </button>
        ))}
      </div>

      {isLoading ? (
        <Spinner />
      ) : gagalTotal ? (
        /* Tak ada satu pun kartu yang bisa dipercaya, jadi papan TIDAK boleh
           menggambar tiga kolom "Kosong." — itu pernyataan yang dunia nyata
           bisa membantahnya, dan yang dibantahnya adalah pesanan yang sedang
           menunggu dimasak. */
        <Card className="space-y-2 border-red-300 bg-red-50 p-6 text-center">
          <div className="text-base font-bold text-red-800">Papan tidak terbaca</div>
          <p className="text-sm leading-relaxed text-red-700">
            Daftar pesanan gagal dimuat — ini <b>bukan</b> berarti tidak ada pesanan.
            Jangan menyimpulkan dapur sedang kosong dari layar ini.
          </p>
          <p className="text-sm text-red-700">
            Papan mencoba lagi sendiri tiap 15 detik. Kalau tak juga muncul,{" "}
            <b>tanyakan kasir</b> — pesanannya tetap tercatat di sana.
          </p>
        </Card>
      ) : (
        <>
          <div className="mb-3 flex gap-2">
            {(["denah", "grid"] as const).map((t) => (
              <button
                key={t}
                type="button"
                data-testid={`tampilan-${t}`}
                onClick={() => setTampilan(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  tampilan === t ? "bg-stone-800 text-white" : "bg-white text-stone-600 ring-1 ring-stone-200"
                }`}
              >
                {t === "denah" ? <><Ikon i={MapIcon} /> Denah</> : "▦ Grid"}
              </button>
            ))}
          </div>
          {tampilan === "denah" && mejaList ? (
            <>
              {gagalRuangan && (
                <div className="mb-2 text-xs text-amber-800">
                  Ruangan denah gagal dimuat — meja tetap di posisinya, tanpa bingkai ruangan.
                </div>
              )}
              <DenahPesanan
                pesanan={tampilGrid}
                meja={mejaList}
                ruangan={ruanganList}
                sekarang={sekarang}
                onBukaMeja={(id) => {
                  const di = tampilGrid.filter((p) => p.meja_id === id);
                  if (di.length === 1) setDibuka(kunciKartu(di[0]));
                  else setMejaDibuka(id);
                }}
                onBukaPesanan={(p) => setDibuka(kunciKartu(p))}
              />
              {pesananTanpaMeja(tampilGrid, mejaList).length > 0 && (
                <>
                  <div className="mb-2 mt-4 text-sm font-semibold text-stone-600">Tanpa meja</div>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
                    {pesananTanpaMeja(tampilGrid, mejaList).map((p) => (
                      <KotakPesanan
                        key={kunciKartu(p)}
                        p={p}
                        sekarang={sekarang}
                        onBuka={() => setDibuka(kunciKartu(p))}
                      />
                    ))}
                  </div>
                </>
              )}
            </>
          ) : (
          <>
          {tampilan === "denah" && gagalMeja && (
            <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Denah meja gagal dimuat — pesanan ditampilkan sebagai grid.
            </div>
          )}
          {/* Grid kotak: 4 kolom di layar lebar, menyusut ke 3/2 di layar
              sempit. */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
            {tampilGrid.map((p) => (
              <KotakPesanan
                key={kunciKartu(p)}
                p={p}
                sekarang={sekarang}
                onBuka={() => setDibuka(kunciKartu(p))}
              />
            ))}
          </div>
          </>
          )}
          {tampilGrid.length === 0 && (
            <Card className="mt-3 p-6 text-center text-sm text-stone-400">Kosong.</Card>
          )}
        </>
      )}

      {/* Meja dengan lebih dari satu pesanan → pilih pesanannya dulu. */}
      <Modal
        open={mejaDibuka !== null && pesananDibuka === undefined}
        onClose={() => setMejaDibuka(null)}
        title={mejaList?.find((m) => m.id === mejaDibuka)?.nama ?? "Pesanan"}
        lebar="max-w-xl"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="daftar-pesanan-meja">
          {tampilGrid
            .filter((p) => p.meja_id === mejaDibuka)
            .map((p) => (
              <KotakPesanan
                key={kunciKartu(p)}
                p={p}
                sekarang={sekarang}
                onBuka={() => setDibuka(kunciKartu(p))}
              />
            ))}
        </div>
      </Modal>

      {/* Detail: kartu lengkap — tombol per sajian, bawa pulang, pindahkan ke
          selesai, riwayat. Pesanan yang hilang dari daftar menutup dirinya. */}
      <Modal
        open={pesananDibuka !== undefined}
        onClose={() => {
          setDibuka(null);
          setBelumIkut(new Set());
        }}
        title={pesananDibuka ? judulPesanan(pesananDibuka) : ""}
        lebar="max-w-xl"
      >
        {pesananDibuka && (
          <BatalSajian.Provider
            value={
              bolehBatalSajian && pesananDibuka.jenis === "open_bill"
                ? (it) => setBatalSasaran({ p: pesananDibuka, it })
                : null
            }
          >
          <KartuPesanan
            p={pesananDibuka}
            baruMasuk={pesananDibuka.items.filter((it) => it.status === "dikerjakan" && belumIkut.has(it.id))}
            onStatusItem={(itemId, status) => statusItem.mutate({ p: pesananDibuka, itemId, status })}
            onSajianItem={(itemId, takeaway) =>
              sajianItem.mutate({ p: pesananDibuka, itemId, takeaway })
            }
            onPindahSelesai={() => pindahSelesai.mutate({ p: pesananDibuka })}
            onRiwayat={() => setRiwayat(pesananDibuka)}
          />
          </BatalSajian.Provider>
        )}
      </Modal>

      {batalSasaran && (
        <BatalSajianModal
          judul={`Batalkan ${batalSasaran.it.qty}× ${batalSasaran.it.nama}?`}
          keterangan="Sajian ini sudah masuk dapur. Pembatalannya butuh alasan dan PIN owner/admin, dan tercatat di Laporan Void & Refund."
          sibuk={batalSajian.isPending}
          galat={batalSajian.error}
          onTutup={() => {
            batalSajian.reset();
            setBatalSasaran(null);
          }}
          onKirim={(izin) => batalSajian.mutate({ ...batalSasaran, izin })}
        />
      )}

      {riwayat && (
        <RiwayatModal
          pesanan={riwayat}
          branchQuery={branchQuery}
          onClose={() => setRiwayat(null)}
        />
      )}
    </div>
    </LihatSaja.Provider>
  );
}
