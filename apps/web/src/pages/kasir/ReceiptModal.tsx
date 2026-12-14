import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { labelCabangNegara, labelPajakKertas, penerjemahKertas, qtyDitagih, tarifPb1Struk, teksAddonKertas } from "@kakarut/shared";
import { labelMejaPesanan } from "@kakarut/shared";
import { nomorWaInternasional, strukWaDariReceipt, tautanUlasan, tautanWa, teksStrukWa } from "@kakarut/shared";
import type {
  CabangDto,
  CompanyRow,
  OrderSlipData,
  ReceiptData,
  SaleResult as SaleResultDto,
} from "@kakarut/shared";

import { ErrorText, btnPrimary, btnSecondary } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { usePrinter } from "../../context/PrinterContext";
import { api } from "../../lib/api";
import { formatRupiah, formatTanggalJam, negaraPerusahaan, pecahanUang, waktuKertasWIB } from "../../lib/format";
import { RefundPanel } from "./RefundPanel";
import { BatalPanel } from "./BatalPanel";
import { teksAlasanBatal } from "@kakarut/shared";
import { AreaCetak } from "../../components/AreaCetak";
import { Ikon } from "../../components/Ikon";
import { PrinterIcon, ReceiptIcon, Trash2Icon, UtensilsIcon, XIcon } from "lucide-react";

/**
 * Bentuk struk milik KONTRAK (`SaleResult`, Lampiran A) — satu bentuk untuk
 * `POST /penjualan`, `GET /penjualan/:id`, dan perintah `penjualan` di
 * `/sync`. Sampai 2026-09-05 ia diketik ulang di sini sebagai pandangan
 * sempit tulisan tangan (20 dari 30 medan `sale`, 8 dari 16 per baris), jadi
 * tak satu fikstur pun bisa menagihnya — dan `totalHpp`/`hppSatuan` yang
 * server kirim ke kasir lewat POST tak pernah terlihat dari sini.
 */
export type SaleResult = SaleResultDto;

/**
 * Catatan baris untuk struk: catatan pembeli, plus keterangan porsi yang
 * uangnya sudah dikembalikan. Tanpa keterangan itu, struk cetak ulang hanya
 * menampilkan angka yang lebih kecil tanpa sebab — dan pembeli yang memegang
 * struk lamanya tak punya cara mencocokkannya.
 */
function catatanBaris(it: { catatan: string | null; qtyRefund: number }): string | null {
  if (it.qtyRefund <= 0) return it.catatan;
  const ket = `↩ ${it.qtyRefund} porsi dikembalikan`;
  return it.catatan ? `${it.catatan} · ${ket}` : ket;
}

/**
 * Medan `GET /company` yang struk pakai — bentuknya milik kontrak
 * (`CompanyRow`, camelCase apa adanya).
 */
type CompanyStruk = Pick<
  CompanyRow,
  "nama" | "alamat" | "telepon" | "pb1Rate" | "receiptFooter" | "receiptShowAlamat" | "ulasanAktif"
>;

/**
 * Cabang dari `GET /cabang` — struk memakai alamat/telepon & footer PER
 * CABANG. Bentuknya SUDAH di kontrak sejak 2026-09-05 (`CabangDto`, vena
 * sesi & cabang); sampai 2026-09-06 berkas ini masih mengetiknya ulang —
 * deklarasi keempat untuk balasan yang tipenya sudah ada.
 */
type CabangStruk = Pick<
  CabangDto,
  "id" | "alamat" | "telepon" | "receipt_footer" | "receipt_show_alamat"
>;

/**
 * Berapa kali struk / slip pesanan sebuah nota sudah dicetak dari tab INI.
 * Cetakan kedua dst. bertanda SALINAN — permintaan pemilik: "biar tidak
 * disangka orderan baru". Di luar komponen supaya bertahan saat modal ditutup
 * lalu dibuka lagi dari Riwayat. Kuncinya `struk:<id>` / `slip:<id>`.
 */
const kaliCetak = new Map<string, number>();
function sudahDicetak(kunci: string): boolean {
  return (kaliCetak.get(kunci) ?? 0) > 0;
}
function tandaiCetak(kunci: string): void {
  kaliCetak.set(kunci, (kaliCetak.get(kunci) ?? 0) + 1);
}

export function ReceiptModal({
  data,
  onClose,
  autoPrintOnOpen = true,
  onDeleted,
  onRefunded,
}: {
  data: SaleResult;
  onClose: () => void;
  /** false saat cetak ulang dari riwayat (jangan auto-print, user cetak manual) */
  autoPrintOnOpen?: boolean;
  /** bila diberi (owner/admin di Riwayat), tampilkan tombol Hapus → Tempat Sampah */
  onDeleted?: () => void;
  /**
   * bila diberi, tampilkan tombol kembalikan uang per sajian (bahan habis).
   * Kasir pun boleh — pembelinya sedang berdiri di depan kasir; jejaknya
   * tersimpan di server.
   */
  onRefunded?: () => void;
}) {
  const { auth } = useAuth();
  const { settings, isThermal, canAutoPrint, printReceipt, printOrderSlip } = usePrinter();
  const { data: company, error: companyGagal } = useQuery({
    queryKey: ["company"],
    queryFn: () => api<CompanyStruk>("/company"),
  });
  // Struk per cabang: alamat/telepon & footer dari CABANG transaksi
  // (fallback ke data perusahaan bila kosong — data lama tetap tercetak benar).
  const { data: daftarCabang, error: cabangGagal } = useQuery({
    queryKey: ["cabang"],
    queryFn: () => api<CabangStruk[]>("/cabang"),
  });
  const cabangStruk = daftarCabang?.find((b) => b.id === data.sale.branchId);
  const [printError, setPrintError] = useState<string | null>(null);
  // QR faktur ZATCA sebagai gambar, untuk struk di layar dan cetak browser.
  const [qrFiskal, setQrFiskal] = useState<string | null>(null);
  const [qrFiskalGagal, setQrFiskalGagal] = useState(false);
  const isiQrFiskal = data.fiskal?.qr ?? null;
  useEffect(() => {
    let aktif = true;
    setQrFiskal(null);
    setQrFiskalGagal(false);
    if (!isiQrFiskal) return;
    // Koreksi galat L: isi QR ini panjang (±500 aksara), dan modul yang lebih
    // besar lebih menolong pembacaan di kertas thermal daripada koreksi tinggi.
    QRCode.toDataURL(isiQrFiskal, { width: 480, margin: 2, errorCorrectionLevel: "L" })
      .then((png) => {
        if (aktif) setQrFiskal(png);
      })
      .catch(() => {
        // QR wajib ada di faktur pajak: kegagalannya DITAMPILKAN, bukan didiamkan.
        if (aktif) setQrFiskalGagal(true);
      });
    return () => {
      aktif = false;
    };
  }, [isiQrFiskal]);
  const [printing, setPrinting] = useState(false);
  const [modeHapus, setModeHapus] = useState(false);
  const [modeRefund, setModeRefund] = useState(false);
  const [modeBatal, setModeBatal] = useState(false);
  // STRUK VIA WHATSAPP — nomor diisi dari member nota bila ada; kasir boleh
  // menggantinya (mis. pembeli minta dikirim ke nomor lain) atau
  // mengosongkannya (WhatsApp lalu meminta pilih kontak).
  const [modeWa, setModeWa] = useState(false);
  const [nomorWaKetik, setNomorWaKetik] = useState(data.sale.customerWa ?? "");
  const dibatalkan = data.sale.dibatalkanAt !== null;
  const autoPrintedFor = useRef<string | null>(null);
  // Memicu render ulang sesudah mencetak, supaya tanda SALINAN di pratinjau ikut.
  const [, setCetakKe] = useState(0);
  const kunciStruk = `struk:${data.sale.id}`;
  const kunciSlip = `slip:${data.sale.id}`;
  // Dibuka dari Riwayat = struknya sudah pernah keluar saat transaksi dibayar.
  const strukSalinan = !autoPrintOnOpen || sudahDicetak(kunciStruk);
  function catatCetak(kunci: string) {
    tandaiCetak(kunci);
    setCetakKe((n) => n + 1);
  }

  // SOFT-DELETE ke Tempat Sampah (cukup konfirmasi — bisa dipulihkan)
  const hapus = useMutation({
    mutationFn: () => api(`/penjualan/${data.sale.id}`, { method: "DELETE" }),
    onSuccess: () => onDeleted?.(),
  });

  // Nomor antrian (urutan hari ini) — dari sekuens akhir nomor struk
  const antrian = Number(data.sale.nomor.slice(-4)) || null;

  const waktuStr = waktuKertasWIB(new Date(data.sale.waktu));

  const showAlamat = cabangStruk?.receipt_show_alamat ?? company?.receiptShowAlamat ?? true;
  const footerRaw = cabangStruk?.receipt_footer ?? company?.receiptFooter ?? null;
  // Label kertas ikut negara perusahaan: Indonesia apa adanya; Saudi Inggris +
  // Arab (layar & cetak browser selalu sanggup menampilkan huruf Arab).
  const t = penerjemahKertas(negaraPerusahaan().negara, true);
  const footer = footerRaw?.trim() || (t.dwibahasa ? t.l("terimaKasih") : "Terima kasih! 🙏");
  const alamatStruk = cabangStruk?.alamat ?? company?.alamat ?? null;
  const teleponStruk = cabangStruk?.telepon ?? company?.telepon ?? null;

  /**
   * ULASAN — tautan "Beri ulasan" (struk WA) + QR (struk cetak & pratinjau).
   * Hanya bila pemilik menyalakannya dan notanya punya kode (nota lama: null).
   */
  const ulasanUrl =
    company?.ulasanAktif && data.sale.ulasanKode ? tautanUlasan(location.origin, data.sale.ulasanKode) : null;
  const [qrUlasan, setQrUlasan] = useState<string | null>(null);
  useEffect(() => {
    let batal = false;
    if (!ulasanUrl) {
      setQrUlasan(null);
      return;
    }
    QRCode.toDataURL(ulasanUrl, { margin: 1, width: 240 })
      .then((png) => !batal && setQrUlasan(png))
      .catch(() => !batal && setQrUlasan(null));
    return () => {
      batal = true;
    };
  }, [ulasanUrl]);

  function toReceiptData(): ReceiptData {
    return {
      negara: negaraPerusahaan().negara,
      companyNama: company?.nama ?? auth?.company?.nama ?? "Terakasir",
      alamat: alamatStruk,
      telepon: teleponStruk,
      showAlamat,
      branchNama: data.branch_nama,
      nomor: data.sale.nomor,
      waktu: waktuStr,
      isDineIn: data.sale.isDineIn,
      mejaLabel: labelMejaPesanan(data.sale.mejaLabel, data.sale.nomorAntrean),
      customerNama: data.sale.customerNama,
      customerWa: data.sale.customerWa,
      // Porsi yang DITAGIH, bukan yang dipesan: sajian yang uangnya sudah
      // dikembalikan tak boleh muncul sebagai tagihan di struk cetak ulang.
      // Barisnya tetap ada dengan catatan, supaya pembeli bisa mencocokkan
      // struk lamanya dan melihat mengapa totalnya berbeda.
      items: data.items.map((it) => ({
        nama: it.menuNama,
        qty: qtyDitagih(it),
        hargaSatuan: it.hargaSatuan,
        lineTotal: it.hargaSatuan * qtyDitagih(it),
        tag: it.isDineIn !== data.sale.isDineIn ? (it.isDineIn ? "DI" : "TA") : null,
        catatan: catatanBaris(it),
        addons: (it.addons ?? []).map((a) => ({ nama: a.nama, jumlah: a.jumlah, harga: a.harga })),
      })),
      subtotal: data.sale.subtotal,
      diskon: data.sale.diskon,
      diskonPersen: data.sale.diskonPersen,
      pos: data.sale.pos,
      pb1Amount: data.sale.pb1Amount,
      // Diturunkan dari angka struk INI, bukan dari setelan perusahaan hari
      // ini. Penjualan tak menyimpan tarifnya, jadi setelan itu cuma TAMPAK
      // seperti jawaban: begitu owner mengubahnya, tiap cetak ulang dari
      // Riwayat menuliskan persen yang tak menghasilkan nominal di sebelahnya
      // — dan itu kertas yang dibawa pulang tamu. `null` (tak terbukti)
      // mencetak "PB1" saja, sama seperti struk di layar.
      pb1Rate: tarifPb1Struk(data.sale.subtotal + (data.sale.pos?.service_kena_pb1 ? data.sale.pos.service : 0), data.sale.diskon, data.sale.pb1Amount, pecahanUang()),
      total: data.sale.total,
      refundTotal: data.sale.refundTotal,
      metodeBayar: data.sale.metodeBayar,
      pembayaran: data.sale.pembayaran,
      uangDiterima: data.sale.uangDiterima,
      catatan: data.sale.catatan,
      kasir: data.kasir ?? null,
      footer: footerRaw,
      ulasanUrl,
      fiskal: data.fiskal ? { qr: data.fiskal.qr, nomorVat: data.fiskal.nomor_vat } : null,
    };
  }

  async function cetakThermal() {
    setPrintError(null);
    setPrinting(true);
    try {
      await printReceipt({ ...toReceiptData(), salinan: strukSalinan });
      catatCetak(kunciStruk);
    } catch (e) {
      setPrintError(e instanceof Error ? e.message : String(e));
    } finally {
      setPrinting(false);
    }
  }

  /**
   * SLIP PESANAN — menu & jumlah saja, tanpa harga. Untuk dibawa ke dapur atau
   * ditinggalkan di meja tamu.
   *
   * Dibangun dari `OrderSlipData` yang memang tak punya kolom harga, jadi
   * bukan struk yang "harganya disembunyikan": tak ada angka rupiah yang bisa
   * ikut, bahkan bila kelak ada yang menambah baris di pembangunnya.
   */
  function toOrderSlipData(): OrderSlipData {
    return {
      companyNama: company?.nama ?? "",
      branchNama: data.branch_nama,
      nomor: data.sale.nomor,
      waktu: waktuStr,
      isDineIn: data.sale.isDineIn,
      mejaLabel: labelMejaPesanan(data.sale.mejaLabel, data.sale.nomorAntrean),
      customerNama: data.sale.customerNama,
      items: data.items.map((it) => ({
        nama: it.menuNama,
        // Porsi yang DITAGIH, sama dengan struk: sajian yang sudah
        // dikembalikan tak perlu dimasak lagi.
        qty: qtyDitagih(it),
        tag: it.isDineIn !== data.sale.isDineIn ? (it.isDineIn ? "DI" : "TA") : null,
        catatan: catatanBaris(it),
        // nama & jumlah saja — slip dapur tak membawa harga
        addons: (it.addons ?? []).map((a) => ({ nama: a.nama, jumlah: a.jumlah })),
      })),
      catatan: data.sale.catatan,
      kasir: data.kasir ?? null,
    };
  }

  async function cetakSlipPesanan() {
    setPrintError(null);
    setPrinting(true);
    try {
      // Slip pesanan hanya SALINAN bila sudah pernah dicetak dari sini: slip
      // yang belum pernah sampai ke dapur yang ditandai "salinan" bisa
      // diabaikan dapur — pesanan yang tak dimasak lebih mahal dari dobel.
      await printOrderSlip({ ...toOrderSlipData(), salinan: sudahDicetak(kunciSlip) });
      catatCetak(kunciSlip);
    } catch (e) {
      setPrintError(e instanceof Error ? e.message : String(e));
    } finally {
      setPrinting(false);
    }
  }

  // Cetak otomatis sekali per transaksi (BLE/USB yang sudah terhubung).
  // Tunggu data company termuat agar header/footer struk lengkap.
  useEffect(() => {
    if (!autoPrintOnOpen || !settings.autoPrint || !canAutoPrint || !company) return;
    if (autoPrintedFor.current === data.sale.id) return;
    autoPrintedFor.current = data.sale.id;
    void cetakThermal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.sale.id, settings.autoPrint, canAutoPrint, company]);

  /*
   * Isi struk dipakai DUA KALI: pratinjau di layar, dan area cetak yang
   * diportal ke `body`. Disimpan sebagai satu variabel, bukan disalin —
   * dua salinan markup struk akan menyimpang, dan yang menyimpang justru
   * yang tercetak dan diserahkan ke pembeli.
   */
  const isiStruk = (
    <>
            {strukSalinan && (
              <div className="mb-1 text-center font-bold" data-testid="tanda-salinan">
                <div className="text-base">{t.l("salinan")}</div>
                <div>{t.l("cetakUlang")}</div>
              </div>
            )}
            <div className="text-center">
              <div className="text-base font-bold">
                {company?.nama ?? auth?.company?.nama ?? "Terakasir"}
              </div>
              {showAlamat && alamatStruk && <div>{alamatStruk}</div>}
              {showAlamat && teleponStruk && <div>{t.titik("telp", teleponStruk)}</div>}
              <div>{labelCabangNegara(data.branch_nama, t)}</div>
              {data.fiskal && (
                <>
                  {/* Faktur pajak wajib memuat bahasa Arab: judul Arab di atas
                      judul Inggris, sama dengan kertas thermalnya. */}
                  <div className="font-bold" dir="rtl" lang="ar" data-testid="judul-faktur-arab">
                    {t.arab("fakturPajak")}
                  </div>
                  <div className="font-bold">Simplified Tax Invoice</div>
                  <div>{t.l("nomorVat")}</div>
                  <div>{data.fiskal.nomor_vat}</div>
                </>
              )}
              <div className="mt-1">{data.sale.nomor}</div>
              <div>
                {/* Tanggal + jam: struk dibaca di luar hari transaksinya
                    (laporan uji 31 Okt 2026 — dulu hanya jam). */}
                {formatTanggalJam(data.sale.waktu)} · {t.l(data.sale.isDineIn ? "dineIn" : "bawaPulang")}
              </div>
              {antrian != null && <div className="mt-1 text-xl font-bold">{t.nilai("antrian", antrian)}</div>}
              {(data.sale.customerNama || data.sale.mejaLabel) && (
                <div className="font-bold">
                  {data.sale.customerNama || labelMejaPesanan(data.sale.mejaLabel, data.sale.nomorAntrean)}
                </div>
              )}
              {data.sale.customerNama && data.sale.mejaLabel && (
                <div>{t.titik("meja", labelMejaPesanan(data.sale.mejaLabel, data.sale.nomorAntrean) ?? "")}</div>
              )}
            </div>
            <hr className="my-2 border-dashed border-stone-400" />
            {data.items.map((it) => {
              // Yang ditagih = dipesan − dikembalikan. `qty` sengaja tak dikurangi
              // di basis data (dua fakta berbeda), jadi pengurangannya di sini.
              const ditagih = qtyDitagih(it);
              return (
                <div key={it.id} className="mb-1">
                  <div className={ditagih === 0 ? "text-stone-400 line-through" : undefined}>
                    {it.menuNama}
                  </div>
                  <div className="flex justify-between">
                    <span>
                      {ditagih} × {formatRupiah(it.hargaSatuan)}
                      {it.isDineIn !== data.sale.isDineIn && (it.isDineIn ? " (DI)" : " (TA)")}
                    </span>
                    <span>{formatRupiah(it.hargaSatuan * ditagih)}</span>
                  </div>
                  {(it.addons ?? []).map((a, i) => (
                    <div key={i} className="text-stone-600">
                      {teksAddonKertas(a, negaraPerusahaan().negara).trim()}
                    </div>
                  ))}
                  {it.qtyRefund > 0 && (
                    <div className="text-amber-700">
                      ↩ {t.dwibahasa ? `${it.qtyRefund} × ${t.l("sudahDikembalikan")}` : `${it.qtyRefund} porsi dikembalikan`}
                    </div>
                  )}
                  {it.catatan && <div className="text-stone-500">* {it.catatan}</div>}
                </div>
              );
            })}
            <hr className="my-2 border-dashed border-stone-400" />
            <div className="flex justify-between">
              <span>{t.l("subtotal")}</span>
              <span>{formatRupiah(data.sale.subtotal)}</span>
            </div>
            {data.sale.diskon > 0 && (
              <div className="flex justify-between">
                <span>{data.sale.diskonPersen ? t.nilai("diskon", `${data.sale.diskonPersen}%`) : t.l("diskon")}</span>
                <span>−{formatRupiah(data.sale.diskon)}</span>
              </div>
            )}
            {data.sale.pos && <div>
              {data.sale.pos.kanal !== "toko" && <div>{t.nilai("kanal", data.sale.pos.kanal)}</div>}
              {data.sale.pos.promo_nama && <div>{t.nilai("termasuk", data.sale.pos.promo_nama)} · {formatRupiah(data.sale.pos.promo)}</div>}
              {data.sale.pos.service > 0 && <div>{t.nilai("serviceDineIn", `(${data.sale.pos.service_persen}% × ${formatRupiah(data.sale.pos.dasar_service)})`)} · {formatRupiah(data.sale.pos.service)}</div>}
              {data.sale.pos.poin_ditukar > 0 && <div>{t.nilai("poinDitukar", data.sale.pos.poin_ditukar)} · {formatRupiah(data.sale.pos.tebus)}</div>}
              {data.sale.pos.poin_diperoleh > 0 && <div>{t.nilai("poinDiperoleh", data.sale.pos.poin_diperoleh)}</div>}
            </div>}
            {data.sale.pb1Amount > 0 && (
              <div className="flex justify-between">
                <span>{labelPajakKertas(negaraPerusahaan().negara, null, t)}</span>
                <span>{formatRupiah(data.sale.pb1Amount)}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold">
              <span>{t.l("total")}</span>
              <span>{formatRupiah(data.sale.total)}</span>
            </div>
            {/* Angka di atas SUDAH bersih dari refund, jadi baris ini keterangan —
                bukan pengurang. Ia ada supaya struk cetak ulang bisa menjelaskan
                sendiri kenapa totalnya beda dari struk yang dipegang pembeli. */}
            {data.sale.refundTotal > 0 && (
              <div className="flex justify-between text-amber-700">
                <span>↩ {t.l("sudahDikembalikan")}</span>
                <span>{formatRupiah(data.sale.refundTotal)}</span>
              </div>
            )}
            <div className="mt-1 flex justify-between">
              <span>{t.l("metode")}</span>
              <span>{t.l(data.sale.metodeBayar)}</span>
            </div>
            {data.sale.pembayaran?.map(b => <div key={b.metode} className="flex justify-between"><span>{t.l(b.metode)}</span><span>{formatRupiah(b.nominal)}</span></div>)}
            {data.sale.refBayar && (
              <div className="flex justify-between">
                <span>No. ref</span>
                <span className="font-mono">{data.sale.refBayar}</span>
              </div>
            )}
            {(data.sale.metodeBayar === "campuran" || data.sale.metodeBayar === "tunai") && data.sale.uangDiterima != null && (
              <>
                <div className="flex justify-between">
                  <span>{t.l("uangDiterima")}</span>
                  <span>{formatRupiah(data.sale.uangDiterima)}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t.l("kembali")}</span>
                  <span>{formatRupiah(Math.max(0, data.sale.uangDiterima - (data.sale.pembayaran?.find(b=>b.metode==="tunai")?.nominal ?? data.sale.total)))}</span>
                </div>
              </>
            )}
            {data.sale.catatan && <div className="mt-2">{t.titik("catatan", data.sale.catatan)}</div>}
            {data.kasir && <div className="mt-2">{t.titik("kasir", data.kasir)}</div>}
            {/* QR faktur ZATCA: dibaca petugas/pembeli dari kertas ini. Lebarnya
                tetap supaya tetap terbaca di kertas 58 mm. */}
            {qrFiskal && (
              <div className="mt-3 flex justify-center">
                <img src={qrFiskal} alt="QR faktur ZATCA" className="h-40 w-40" data-testid="qr-fiskal" />
              </div>
            )}
            {qrFiskalGagal && (
              <div className="mt-3 text-center font-semibold" data-testid="qr-fiskal-gagal">
                QR faktur tidak dapat digambar. Tutup lalu buka lagi struk ini sebelum mencetak.
              </div>
            )}
            <div className="mt-3 text-center">{footer}</div>
            {ulasanUrl && qrUlasan && (
              <div className="mt-2 flex flex-col items-center" data-testid="qr-ulasan">
                <div className="text-xs">Pindai untuk beri ulasan</div>
                <img src={qrUlasan} alt="QR ulasan" className="size-28" />
              </div>
            )}
    </>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      {/* Bisa digulir (2026-12-03): struk panjang + panel refund/batal dulu
          melampaui layar dan tombolnya tak terjangkau. */}
      <div className="max-h-full w-full max-w-xs overflow-y-auto rounded-xl bg-white p-5 shadow-xl print:max-h-none print:overflow-visible">
        {/*
          * KOP STRUK yang gagal dimuat: jatuh ke bawaan, dan bawaannya DISEBUT.
          *
          * `company` & `daftarCabang` mengisi nama usaha, alamat, dan footer
          * struk — dokumen yang diserahkan ke pelanggan. Bila bacaannya gagal,
          * `?? true` / `?? null` di bawah membuat struk tetap tercetak dengan
          * nilai bawaan, diam-diam.
          *
          * Yang dipasang di sini peringatan di LAYAR, bukan penghalang cetak:
          * menolak mencetak struk karena kopnya gagal dimuat akan menahan
          * transaksi yang uangnya sudah diterima. Aturan yang dipakai sudah
          * bernama di ledger ini — "jatuh ke bawaan itu jujur HANYA bila
          * balasannya menyebut apa yang dipakai".
          */}
        {(companyGagal || cabangGagal) && (
          <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <b>Kop struk gagal dimuat</b> — nama usaha/alamat/footer memakai nilai bawaan.
            Struk tetap bisa dicetak; periksa kepalanya sebelum diserahkan.
          </div>
        )}
        <div id="struk-pratinjau" className="font-mono text-xs text-stone-800">
          {isiStruk}
        </div>

        {/*
          AREA CETAK terportal — pratinjau di atas TIDAK dicetak (ia di dalam
          `#root`, yang dilepas ruangnya saat mencetak). Tanpa pemisahan ini,
          tinggi shell Riwayat (1.961mm) yang menentukan panjang cetakan: satu
          struk 79mm keluar jadi 8 halaman kertas 58mm, 7 di antaranya kosong.
        */}
        <AreaCetak id="struk-print" data-paper={settings.paperWidth} className="font-mono text-xs text-stone-800">
          {isiStruk}
        </AreaCetak>

        {printError && (
          <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 print:hidden">
            Gagal mencetak: {printError}
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2 print:hidden">
          {isThermal && (
            <button
              onClick={() => void cetakThermal()}
              disabled={printing}
              className={`${btnPrimary} flex-1`}
            >
              {printing ? "Mencetak…" : <><Ikon i={ReceiptIcon} /> Cetak Thermal</>}
            </button>
          )}
          {isThermal && (
            <button
              onClick={() => void cetakSlipPesanan()}
              disabled={printing}
              className={`${btnSecondary} flex-1`}
              title="Menu & jumlah saja, tanpa harga — untuk dapur atau meja tamu"
            >
              {printing ? "Mencetak…" : <><Ikon i={UtensilsIcon} /> Cetak Pesanan</>}
            </button>
          )}
          <button
            onClick={() => {
              window.print();
              catatCetak(kunciStruk);
            }}
            className={`${btnSecondary} flex-1`}
          >
            <Ikon i={PrinterIcon} /> Cetak Browser
          </button>
          {!dibatalkan && (
            <button
              type="button"
              onClick={() => setModeWa((v) => !v)}
              className={`${btnSecondary} flex-1`}
              aria-expanded={modeWa}
              title="Kirim struk ke WhatsApp pembeli"
            >
              💬 Kirim WA
            </button>
          )}
          <button
            onClick={onClose}
            className={`${isThermal ? btnSecondary : btnPrimary} flex-1`}
          >
            {autoPrintOnOpen ? "Transaksi Baru" : "Tutup"}
          </button>
        </div>

        {modeWa && !dibatalkan && (() => {
          const nomorWa = nomorWaInternasional(nomorWaKetik);
          const tidakSah = nomorWaKetik.trim() !== "" && nomorWa === null;
          return (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm print:hidden" data-testid="panel-struk-wa">
              <label htmlFor="nomor-struk-wa" className="block text-xs font-semibold text-emerald-900">
                Nomor WhatsApp pembeli
              </label>
              <input
                id="nomor-struk-wa"
                type="tel"
                inputMode="tel"
                value={nomorWaKetik}
                onChange={(e) => setNomorWaKetik(e.target.value)}
                placeholder="08xx… (kosongkan untuk pilih kontak di WhatsApp)"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2"
              />
              {tidakSah && (
                <div className="mt-1 text-xs text-red-700">Nomor WhatsApp tidak valid (9–15 angka).</div>
              )}
              {tidakSah ? (
                <button type="button" disabled className={`${btnPrimary} mt-2 w-full opacity-50`}>
                  Buka WhatsApp
                </button>
              ) : (
                <a
                  href={tautanWa(nomorWa, teksStrukWa(strukWaDariReceipt(toReceiptData())))}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${btnPrimary} mt-2 block w-full text-center`}
                >
                  Buka WhatsApp
                </a>
              )}
              <div className="mt-1 text-xs text-emerald-900/70">
                Struk dikirim dari WhatsApp di perangkat ini — periksa lalu tekan kirim.
              </div>
            </div>
          );
        })()}

        {/* Kembalikan uang mendahului Hapus: yang dituju kasir saat bahan
            ternyata habis adalah mengembalikan SATU sajian, bukan membuang
            seluruh transaksi. Menaruh Hapus lebih dulu mengundang keliru. */}
        {dibatalkan && (
          <div
            className="mt-3 rounded-lg bg-red-100 px-3 py-2 text-center text-sm font-semibold text-red-800 print:hidden"
            data-testid="tanda-dibatalkan"
          >
            <Ikon i={XIcon} /> DIBATALKAN — {teksAlasanBatal(data.sale.batalKategori, data.sale.batalCatatan)}
          </div>
        )}
        {onRefunded && !dibatalkan && !modeRefund && !modeHapus && !modeBatal && (
          <button
            onClick={() => setModeRefund(true)}
            className="mt-2 w-full text-center text-xs font-medium text-amber-700 hover:underline print:hidden"
          >
            ↩ Kembalikan uang (sajian tak jadi dibuat)
          </button>
        )}
        {onRefunded && modeRefund && (
          <RefundPanel
            data={data}
            onBatal={() => setModeRefund(false)}
            onSelesai={() => {
              setModeRefund(false);
              onRefunded();
            }}
          />
        )}
        {/* BATALKAN TRANSAKSI (void, 2026-12-03): cara resmi membatalkan —
            alasan wajib, kasir dengan PIN owner/admin, transaksi tetap
            tercatat. Hapus (Tempat Sampah) tinggal untuk data uji. */}
        {onRefunded && !dibatalkan && !modeRefund && !modeHapus && !modeBatal && (
          <button
            onClick={() => setModeBatal(true)}
            data-testid="tombol-batalkan-transaksi"
            className="mt-2 w-full text-center text-xs font-semibold text-red-700 hover:underline print:hidden"
          >
            <Ikon i={XIcon} /> Batalkan transaksi (void)
          </button>
        )}
        {onRefunded && modeBatal && (
          <BatalPanel
            data={data}
            onBatal={() => setModeBatal(false)}
            onSelesai={() => {
              setModeBatal(false);
              onRefunded();
            }}
          />
        )}

        {onDeleted && !modeHapus && !modeRefund && !modeBatal && (
          <button
            onClick={() => setModeHapus(true)}
            className="mt-2 w-full text-center text-xs font-medium text-red-600 hover:underline print:hidden"
          >
            <Ikon i={Trash2Icon} /> Hapus transaksi (Tempat Sampah)
          </button>
        )}
        {onDeleted && modeHapus && (
          <div className="mt-3 space-y-2 rounded-lg bg-red-50 p-3 print:hidden">
            <div className="text-xs text-red-800">
              Transaksi dipindah ke <b>Tempat Sampah</b> & stok dikoreksi. Masih bisa{" "}
              <b>dipulihkan</b> dari Tempat Sampah bila terhapus tak sengaja. Untuk membatalkan
              penjualan sungguhan, pakai <b>Batalkan transaksi</b> — transaksi dari shift yang
              sudah ditutup tak bisa dihapus.
            </div>
            <ErrorText error={hapus.error} />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setModeHapus(false)}
                className={`${btnSecondary} flex-1`}
              >
                Batal
              </button>
              <button
                onClick={() => hapus.mutate()}
                disabled={hapus.isPending}
                className="flex-1 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {hapus.isPending ? "Menghapus…" : "Ya, hapus"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
