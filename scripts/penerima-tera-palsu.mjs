#!/usr/bin/env node
/**
 * PENERIMA TERAKUNTANSI TIRUAN — hanya untuk `verify-api.sh` §345.
 *
 * Yang diuji §345 adalah PENGIRIMnya (antrean keluar Terakasir): apa yang
 * benar-benar berangkat di kawat, ke mana, dengan kunci siapa, dan apa yang
 * terjadi saat penerimanya menolak. Penerima sungguhan tinggal di repo
 * TeraKuntansi dan diuji di sana; yang ditiru di sini hanyalah KONTRAK-nya:
 *
 *   - bentuk kejadian TERTUTUP (kunci tak dikenal → 422), persis `extra="forbid"`
 *     di penerima asli — supaya medan baru yang menyelinap di pengirim memerah
 *     di sini, bukan baru ketahuan di produksi;
 *   - id kejadian yang sama + isi sama → jawaban yang sama; isi beda → 409;
 *   - kejadian yang DITAHAN dicoba lagi saat id-nya datang ulang.
 *
 * Mengikat ke 127.0.0.1 saja. Perilakunya diatur lewat `/__uji/*`.
 *
 *   node scripts/penerima-tera-palsu.mjs [port]
 */
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 3917);

const KUNCI_ATAS = [
  "event_id", "schema", "type", "sale_id", "sequence", "receipt_number", "occurred_at",
  "business_date", "timezone", "currency", "tax_kind", "outlet", "delta", "lines",
].sort();
const KUNCI_DELTA = ["gross", "discount", "service", "tax", "total", "cogs", "payments"].sort();
const KUNCI_BARIS = ["id", "item_id", "name", "quantity", "unit_price", "total"].sort();
const UANG = /^-?\d+\.\d{2}$/;

const keadaan = {
  kunciSah: new Set(),
  /** posted | held | 422 | 401 | 500 */
  mode: "posted",
  ready: true,
  missing: [],
  /** event_id → { isi, teks, kali, status, auth } */
  kejadian: new Map(),
  urutan: [],
  permintaanKejadian: 0,
  ditolakKunci: 0,
};

const sama = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sen = (t) => Math.round(Number(t) * 100);

function salahBentuk(k) {
  if (!k || typeof k !== "object" || Array.isArray(k)) return "bukan objek";
  if (!sama(Object.keys(k).sort(), KUNCI_ATAS)) return `kunci teratas: ${Object.keys(k).sort().join(",")}`;
  if (!sama(Object.keys(k.delta).sort(), KUNCI_DELTA)) return `kunci delta: ${Object.keys(k.delta).sort().join(",")}`;
  if (!sama(Object.keys(k.outlet).sort(), ["id", "name"])) return "kunci outlet";
  for (const n of ["gross", "discount", "service", "tax", "total", "cogs"]) {
    if (typeof k.delta[n] !== "string" || !UANG.test(k.delta[n])) return `delta.${n} bukan teks uang`;
  }
  for (const p of k.delta.payments) {
    if (!sama(Object.keys(p).sort(), ["amount", "method"])) return "kunci pembayaran";
    if (!["cash", "qris", "transfer"].includes(p.method) || !UANG.test(p.amount)) return "isi pembayaran";
  }
  for (const b of k.lines) {
    if (!sama(Object.keys(b).sort(), KUNCI_BARIS)) return `kunci baris: ${Object.keys(b).sort().join(",")}`;
  }
  const d = k.delta;
  if (sen(d.gross) - sen(d.discount) + sen(d.service) + sen(d.tax) !== sen(d.total)) return "rumus total";
  if (d.payments.reduce((n, p) => n + sen(p.amount), 0) !== sen(d.total)) return "pembayaran != total";
  return null;
}

function jawab(res, kode, badan) {
  const teks = JSON.stringify(badan);
  res.writeHead(kode, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(teks);
}

function kunciDari(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
  return m && keadaan.kunciSah.has(m[1]) ? m[1] : null;
}

const server = createServer((req, res) => {
  let mentah = "";
  req.on("data", (c) => (mentah += c));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://x");
    let badan = null;
    try {
      badan = mentah ? JSON.parse(mentah) : null;
    } catch {
      return jawab(res, 422, { detail: "Badan bukan JSON." });
    }

    if (url.pathname === "/__uji/atur" && req.method === "POST") {
      if (badan.mode) keadaan.mode = badan.mode;
      if (badan.kunci_sah) keadaan.kunciSah = new Set(badan.kunci_sah);
      if (typeof badan.ready === "boolean") keadaan.ready = badan.ready;
      if (badan.missing) keadaan.missing = badan.missing;
      return jawab(res, 200, { ok: true, mode: keadaan.mode });
    }
    if (url.pathname === "/__uji/kejadian" && req.method === "GET") {
      return jawab(res, 200, {
        permintaan: keadaan.permintaanKejadian,
        ditolak_kunci: keadaan.ditolakKunci,
        kejadian: keadaan.urutan.map((id) => {
          const k = keadaan.kejadian.get(id);
          return { id, kali: k.kali, status: k.status, kunci: k.auth.slice(0, 20), isi: k.isi };
        }),
      });
    }

    if (url.pathname === "/api/kasir/v1/sambungan" && req.method === "GET") {
      if (!kunciDari(req)) return jawab(res, 401, { detail: "Kunci sambungan tidak dikenal atau sudah dicabut." });
      return jawab(res, 200, {
        company_name: "PT Uji TeraKuntansi",
        currency: "IDR",
        ready: keadaan.ready,
        missing: keadaan.missing,
      });
    }

    if (url.pathname === "/api/kasir/v1/events" && req.method === "POST") {
      keadaan.permintaanKejadian += 1;
      const kunci = kunciDari(req);
      if (!kunci || keadaan.mode === "401") {
        keadaan.ditolakKunci += 1;
        return jawab(res, 401, { detail: "Kunci sambungan tidak dikenal atau sudah dicabut." });
      }
      if (keadaan.mode === "500") return jawab(res, 500, { detail: "Gangguan tiruan." });
      const salah = salahBentuk(badan);
      if (salah) return jawab(res, 422, { detail: `Bentuk kejadian tidak dikenal: ${salah}` });
      if (keadaan.mode === "422") return jawab(res, 422, { detail: "Kejadian ditolak (tiruan).", code: "TIDAK_SEIMBANG" });

      const lama = keadaan.kejadian.get(badan.event_id);
      if (lama && lama.teks !== mentah) {
        return jawab(res, 409, { detail: "Id kejadian ini sudah pernah diterima dengan isi berbeda.", code: "ISI_BERBEDA" });
      }
      const status = lama && lama.status === "posted" ? "posted" : keadaan.mode === "held" ? "held" : "posted";
      if (lama) {
        lama.kali += 1;
        lama.status = status;
      } else {
        keadaan.kejadian.set(badan.event_id, { isi: badan, teks: mentah, kali: 1, status, auth: kunci });
        keadaan.urutan.push(badan.event_id);
      }
      return jawab(res, 200, {
        status,
        journal_number: status === "posted" ? `KSR/${badan.receipt_number}` : null,
        reason: status === "held" ? "Akun kas belum dipilih (tiruan)." : null,
      });
    }

    jawab(res, 404, { detail: "Tidak ditemukan" });
  });
});

server.listen(port, "127.0.0.1", () => console.log(`penerima tiruan di 127.0.0.1:${port}`));
