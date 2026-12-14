/**
 * PELUKIS TEKS — baris struk berhuruf Arab digambar di canvas, lalu dikirim
 * ke printer thermal sebagai raster (lihat `GambarCetak` di paket bersama).
 *
 * Browser sudah tahu cara menyambung huruf Arab dan membalik arahnya; yang
 * dikerjakan di sini hanya tata letak satu baris (kiri … kanan, dibungkus bila
 * tak muat) dan pengubahan piksel jadi bit hitam/putih.
 *
 * Tata letak dan pengubahan bitnya murni (tanpa canvas) dan tinggal di
 * `susun-teks.ts` supaya bisa diuji di Node.
 */
import type { GambarCetak, PermintaanLukis } from "@kakarut/shared";
import { arahTeks, keBit, susunBaris } from "./susun-teks";

/** Font A printer 12×24 titik; huruf proporsional 22px kira-kira selebar itu. */
const UKURAN_HURUF = 22;
/** Jarak baris printer (1/6 inci ≈ 30 titik) — batas bawah tinggi baris gambar. */
const TINGGI_BARIS_MIN = 30;
const KELUARGA =
  '"Noto Naskh Arabic", "Noto Sans Arabic", "Geeza Pro", "Segoe UI", Tahoma, Arial, "DejaVu Sans", sans-serif';

/** Pelukis untuk `ReceiptOptions.pelukis`. `null` = tak ada canvas; builder jatuh ke ASCII. */
export function lukisTeksKanvas(p: PermintaanLukis): GambarCetak | null {
  if (typeof document === "undefined") return null;
  const kanvas = document.createElement("canvas");
  let ctx = kanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  // "tall" = tinggi 2×, "double" = tinggi & lebar 2× — seperti `GS !` printer.
  const skalaX = p.ukuran === "double" ? 2 : 1;
  const skalaY = p.ukuran === "normal" ? 1 : 2;
  const huruf = `${p.tebal ? 700 : 400} ${UKURAN_HURUF}px ${KELUARGA}`;
  ctx.font = huruf;
  const lebarLogis = Math.floor(p.lebarTitik / skalaX);
  const ukur = (s: string) => ctx!.measureText(s).width;
  const baris = susunBaris(p.kiri, p.kanan, lebarLogis, ukur);

  const m = ctx.measureText("Agلِي");
  const naik = Math.ceil(m.fontBoundingBoxAscent || UKURAN_HURUF);
  const turun = Math.ceil(m.fontBoundingBoxDescent || UKURAN_HURUF * 0.4);
  const tinggiBaris = Math.max(TINGGI_BARIS_MIN, naik + turun + 2);

  kanvas.width = p.lebarTitik;
  kanvas.height = baris.length * tinggiBaris * skalaY;
  // Mengubah ukuran canvas mereset seluruh keadaannya.
  ctx = kanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, kanvas.width, kanvas.height);
  ctx.scale(skalaX, skalaY);
  ctx.font = huruf;
  ctx.fillStyle = "#000";
  ctx.textBaseline = "alphabetic";

  baris.forEach((b, i) => {
    const y = i * tinggiBaris + 1 + naik;
    if (b.kiri) {
      ctx!.direction = arahTeks(b.kiri);
      const rata = p.kanan ? "left" : p.rata;
      ctx!.textAlign = rata;
      ctx!.fillText(b.kiri, rata === "center" ? lebarLogis / 2 : rata === "right" ? lebarLogis : 0, y);
    }
    if (b.kanan) {
      ctx!.direction = arahTeks(b.kanan);
      ctx!.textAlign = "right";
      ctx!.fillText(b.kanan, lebarLogis, y);
    }
  });

  const piksel = ctx.getImageData(0, 0, kanvas.width, kanvas.height).data;
  return { lebar: kanvas.width, tinggi: kanvas.height, data: keBit(piksel, kanvas.width, kanvas.height) };
}
