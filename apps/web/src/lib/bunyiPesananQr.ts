import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ItemPesanMeja } from "@kakarut/shared";
import { api } from "./api";
import { ambilKonteks, useAlarmPesanan } from "./alarmPesanan";

/**
 * BUNYI PESANAN QR MEJA — permintaan pemilik (2026-12-14): pesanan QR yang
 * masuk dulu hanya tampil sebagai kartu di halaman Pesanan, tanpa suara, jadi
 * kasir yang sedang di layar Kasir tak tahu ada tamu menunggu. Cermin
 * `lib/features/pesanan/bunyi_qr.dart` di aplikasi mobile.
 *
 * Dipasang di Layout (peran kasir — sama dengan gerbang `GET /pesan-meja-staf`
 * di server), jadi berbunyi di halaman mana pun:
 *   - begitu ada pesanan yang belum pernah terlihat;
 *   - diulang tiap {@link JEDA_ULANG_MS} selama masih ada yang menunggu;
 *   - diam begitu antreannya kosong (diterima/ditolak dari perangkat mana pun).
 *
 * Kunci autoplay peramban sama dengan alarm tenggat (`useAlarmPesanan`):
 * konteks audionya satu, jadi ketukan pertama di halaman membuka keduanya.
 */
export const JEDA_CEK_MS = 10_000;
export const JEDA_ULANG_MS = 30_000;

export type PesananQrMenunggu = {
  id: string;
  meja: string;
  items: ItemPesanMeja[];
  bayar_dulu?: boolean;
  pembayaran?: string | null;
  nominal?: number | null;
};

/** Keputusan murni satu putaran: `adaBaru` = ada id yang belum pernah terlihat. */
export function bacaAntreanQr(dikenal: ReadonlySet<string>, kini: readonly string[]) {
  const baru = kini.filter((id) => !dikenal.has(id));
  return { adaBaru: baru.length > 0, dikenal: new Set([...dikenal, ...baru]) };
}

/** Dua nada naik yang lembut — beda dari alarm tenggat (kotak, tajam). */
export function bunyikanPesananQr(): void {
  const ctx = ambilKonteks();
  if (!ctx || ctx.state !== "running") return;
  const mulai = ctx.currentTime;
  for (const [i, frek] of [1318.5, 1760].entries()) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = frek;
    const t = mulai + i * 0.22;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.4, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.62);
  }
}

export function useBunyiPesananQr(aktif: boolean, branchQuery: string) {
  // Kunci autoplay bersama alarm tenggat; `false` = tak membunyikan alarmnya.
  const { terkunci } = useAlarmPesanan(false);
  const q = useQuery({
    // Kunci SAMA dengan kartu konfirmasi di halaman Pesanan → cache bersama.
    queryKey: ["pesanan-meja-qr", branchQuery],
    queryFn: () => api<PesananQrMenunggu[]>(`/pesan-meja-staf${branchQuery}`),
    enabled: aktif,
    refetchInterval: JEDA_CEK_MS,
  });
  const menunggu = aktif ? (q.data ?? []) : [];
  const dikenal = useRef<Set<string>>(new Set());
  const ids = menunggu.map((o) => o.id).join(",");

  // Bunyi pesanan baru yang tertahan kunci autoplay — diperdengarkan pada
  // ketukan pertama yang membukanya (tombol "Aktifkan suara" atau di mana pun).
  const tertahan = useRef(false);

  // Pesanan baru → langsung berbunyi.
  useEffect(() => {
    if (!ids) return;
    const hasil = bacaAntreanQr(dikenal.current, ids.split(","));
    dikenal.current = hasil.dikenal;
    if (!hasil.adaBaru) return;
    if (ambilKonteks()?.state === "running") bunyikanPesananQr();
    else tertahan.current = true;
  }, [ids]);

  // Masih ada yang menunggu → ulang tiap 30 dtk.
  const adaMenunggu = ids !== "";
  useEffect(() => {
    if (!adaMenunggu) {
      tertahan.current = false;
      return;
    }
    if (terkunci) return;
    if (tertahan.current) {
      tertahan.current = false;
      bunyikanPesananQr();
    }
    const t = setInterval(bunyikanPesananQr, JEDA_ULANG_MS);
    return () => clearInterval(t);
  }, [adaMenunggu, terkunci]);

  // Tombol "Aktifkan suara" (juga lewat keyboard). Bunyinya TIDAK dimainkan di
  // sini: pendengar `pointerdown` di `useAlarmPesanan` biasanya sudah membuka
  // kunci sebelum `click` sampai — tombolnya lenyap dan onClick tak pernah
  // jalan. Bunyi yang tertahan diperdengarkan efek di atas begitu `terkunci`
  // jatuh, apa pun jalannya; `bukaKunci` milik alarm justru memainkan bunyi
  // alarm TENGGAT, jadi tak dipakai.
  const bukaKunciQr = () => {
    void ambilKonteks()?.resume();
  };

  return { menunggu, terkunci, bukaKunci: bukaKunciQr };
}
