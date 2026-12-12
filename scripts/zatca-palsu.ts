/**
 * API FATOORA (ZATCA) TIRUAN — hanya untuk `verify-api.sh` §347.
 *
 * Yang diuji §347 adalah PENERBITnya (Terakasir): CSR yang benar-benar
 * berangkat, tiga dokumen contoh, faktur dan nota kredit yang dilaporkan,
 * rantai ICV/PIH-nya, dan apa yang terjadi saat ZATCA menolak atau mati.
 * Server ini BUKAN ZATCA dan lulus di sini BUKAN bukti kepatuhan: ia meniru
 * kontrak HTTP-nya dan memeriksa tiap dokumen dengan `periksaDokumen` —
 * pengurai + kanonikalisasi yang tidak dipakai jalur terbit.
 *
 * Lebih keras daripada ZATCA di satu hal, dengan sengaja: rantai tiap unit
 * diperiksa ketat (ICV harus naik satu, PIH harus hash dokumen sebelumnya),
 * supaya rantai yang putus memerah di sini.
 *
 * Mengikat ke 127.0.0.1 saja. Perilakunya diatur lewat `/__uji/*`.
 *
 *   npx tsx scripts/zatca-palsu.ts [port]
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { bacaDer, pemKeDer } from "../apps/server/src/modules/zatca/der";
import { buatKunciPrivatPem, tandaSah } from "../apps/server/src/modules/zatca/kunci";
import { periksaDokumen } from "../apps/server/src/modules/zatca/periksa";
import { bacaSertifikat } from "../apps/server/src/modules/zatca/sertifikat";
import { bacaCsr, terbitkanSertifikatUji } from "../apps/server/src/modules/zatca/sertifikat-uji";

const port = Number(process.argv[2] ?? 3918);
const DASAR = "/e-invoicing/developer-portal";
const kunciCa = buatKunciPrivatPem();

type Mode = "normal" | "500" | "401" | "tolak" | "peringatan";
interface Kred {
  jenis: "kepatuhan" | "produksi";
  rahasia: string;
  idPermintaan: string;
  csrPem: string;
  /** base64 DER sertifikat — harus sama dengan yang tertanam di dokumen */
  badan: string;
  spki: string;
  /** jenis dokumen contoh yang sudah lolos (388/381/383) */
  lolos: Set<string>;
}
interface Catatan {
  jalur: string;
  uuid?: string;
  jenis?: string;
  nomor?: string;
  icv?: string;
  acuan?: string;
  alasan?: string;
  total?: string;
  vat?: string;
  kenaPajak?: string;
  status: number;
  galat: string[];
}

const keadaan = {
  mode: "normal" as Mode,
  otp: "123456",
  /** binarySecurityToken → kredensial */
  kred: new Map<string, Kred>(),
  /** kunci publik unit (heksa) → ujung rantai */
  rantai: new Map<string, { icv: number; hash: string }>(),
  /** uuid dokumen yang sudah DILAPORKAN → hash */
  dilaporkan: new Map<string, string>(),
  /** uuid → hash tiap dokumen bertanda sah yang pernah datang (termasuk yang ditolak) */
  terlihat: new Map<string, string>(),
  catatan: [] as Catatan[],
  csr: [] as { subjek: string; tandaDiriSah: boolean; otp: string | undefined }[],
};

function jawab(res: ServerResponse, kode: number, badan: unknown) {
  res.writeHead(kode, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(badan));
}
const galat = (code: string, message: string) => ({ type: "ERROR", code, category: "ERROR", message, status: "ERROR" });
const tolak = (res: ServerResponse, kode: number, code: string, message: string) => jawab(res, kode, { errors: [galat(code, message)] });

function kredDari(req: IncomingMessage, jenis: Kred["jenis"]): { token: string; kred: Kred } | null {
  const m = /^Basic (.+)$/.exec(req.headers.authorization ?? "");
  if (!m) return null;
  const teks = Buffer.from(m[1], "base64").toString("utf8");
  const pisah = teks.indexOf(":");
  const token = teks.slice(0, pisah);
  const kred = keadaan.kred.get(token);
  if (!kred || kred.jenis !== jenis) return null;
  const a = createHash("sha256").update(kred.rahasia).digest();
  const b = createHash("sha256").update(teks.slice(pisah + 1)).digest();
  return a.equals(b) ? { token, kred } : null;
}

function terbitkan(jenis: Kred["jenis"], csrPem: string, idPermintaan: string) {
  const sert = terbitkanSertifikatUji({ csrPem, kunciPenerbitPem: kunciCa });
  const rahasia = randomBytes(24).toString("base64");
  keadaan.kred.set(sert.token, {
    jenis,
    rahasia,
    idPermintaan,
    csrPem,
    badan: sert.badan,
    spki: bacaCsr(csrPem).spki.toString("hex"),
    lolos: new Set(),
  });
  return { requestID: Number(idPermintaan), dispositionMessage: "ISSUED", binarySecurityToken: sert.token, secret: rahasia, errors: null };
}

/** Periksa satu dokumen kiriman. Memulangkan daftar galat (kosong = lolos). */
function periksaKiriman(badan: Record<string, unknown>, kred: Kred, jalur: string): { salah: string[]; catatan: Catatan; hash: string } {
  const salah: string[] = [];
  let xml = "";
  try {
    xml = Buffer.from(String(badan.invoice ?? ""), "base64").toString("utf8");
  } catch {
    salah.push("invoice bukan base64");
  }
  const h = periksaDokumen(xml);
  salah.push(...h.salah);
  if (h.hash !== badan.invoiceHash) salah.push("invoiceHash tidak sama dengan hash dokumen");
  if (h.isi.uuid !== badan.uuid) salah.push("uuid tidak sama dengan UUID dokumen");
  if (h.sertifikat && h.sertifikat.badan !== kred.badan) salah.push("dokumen ditandatangani sertifikat lain dari kredensialnya");
  if (h.isi.kodeTransaksi !== "0200000") salah.push("bukan faktur sederhana (0200000)");
  if (!["388", "381", "383"].includes(h.isi.jenis ?? "")) salah.push("jenis dokumen tak dikenal");
  if ((h.isi.jenis === "381" || h.isi.jenis === "383") && !(h.isi.acuan && h.isi.alasan)) salah.push("nota tanpa faktur asal / alasan");
  const sen = (t?: string) => Math.round(Number(t) * 100);
  if (sen(h.isi.kenaPajak) + sen(h.isi.vat) !== sen(h.isi.total)) salah.push("total ≠ kena pajak + VAT");

  // Rantai unit: ICV naik satu, PIH = hash dokumen sebelumnya. Ujungnya maju
  // untuk tiap dokumen yang TANDA TANGANNYA sah — termasuk yang ditolak karena
  // isinya — sebab penerbit pun sudah memakai nomor itu.
  const ujung = keadaan.rantai.get(kred.spki);
  const icv = Number(h.isi.icv);
  // Kiriman ULANG dokumen yang sama (sesudah ditolak / balasan hilang) tak
  // memajukan rantai dua kali.
  const ulang = keadaan.terlihat.get(String(badan.uuid)) === h.hash;
  if (h.sah && !ulang) {
    keadaan.terlihat.set(String(badan.uuid), h.hash);
    if (ujung) {
      if (icv !== ujung.icv + 1) salah.push(`ICV ${icv} bukan ${ujung.icv + 1}`);
      if (h.isi.pih !== ujung.hash) salah.push("PIH bukan hash dokumen sebelumnya");
    }
    if (!ujung || icv > ujung.icv) keadaan.rantai.set(kred.spki, { icv, hash: h.hash });
  }
  return {
    salah,
    hash: h.hash,
    catatan: {
      jalur,
      uuid: h.isi.uuid,
      jenis: h.isi.jenis,
      nomor: h.isi.nomor,
      icv: h.isi.icv,
      acuan: h.isi.acuan,
      alasan: h.isi.alasan,
      total: h.isi.total,
      vat: h.isi.vat,
      kenaPajak: h.isi.kenaPajak,
      status: 0,
      galat: salah,
    },
  };
}

const hasil = (status: "PASS" | "WARNING" | "ERROR", dilaporkan: boolean, galatnya: string[], peringatan: string[] = []) => ({
  validationResults: {
    infoMessages: [{ type: "INFO", code: "XSD_ZATCA_VALID", category: "XSD validation", message: "Complied with UBL 2.1 standards", status: "PASS" }],
    warningMessages: peringatan.map((m) => ({ type: "WARNING", code: "BR-KSA-98", category: "KSA", message: m, status: "WARNING" })),
    errorMessages: galatnya.map((m) => galat("TIRUAN", m)),
    status,
  },
  reportingStatus: dilaporkan ? "REPORTED" : "NOT_REPORTED",
  clearanceStatus: null,
  qrSellerStatus: null,
  qrBuyerStatus: null,
});

const server = createServer((req, res) => {
  let mentah = "";
  req.on("data", (c) => (mentah += c));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://x");
    let badan: Record<string, unknown> = {};
    try {
      badan = mentah ? JSON.parse(mentah) : {};
    } catch {
      return tolak(res, 400, "Invalid-JSON", "Badan bukan JSON.");
    }

    if (url.pathname === "/__uji/atur" && req.method === "POST") {
      if (typeof badan.mode === "string") keadaan.mode = badan.mode as Mode;
      if (typeof badan.otp === "string") keadaan.otp = badan.otp;
      return jawab(res, 200, { ok: true, mode: keadaan.mode });
    }
    if (url.pathname === "/__uji/keadaan" && req.method === "GET") {
      return jawab(res, 200, {
        mode: keadaan.mode,
        csr: keadaan.csr,
        catatan: keadaan.catatan,
        kredensial: [...keadaan.kred.values()].map((k) => ({ jenis: k.jenis, lolos: [...k.lolos].sort() })),
      });
    }

    if (req.method !== "POST" || !url.pathname.startsWith(`${DASAR}/`)) return tolak(res, 404, "Not-Found", "Jalur tak dikenal.");
    if (req.headers["accept-version"] !== "V2") return tolak(res, 400, "Invalid-Version", "Accept-Version harus V2.");
    const jalur = url.pathname.slice(DASAR.length);

    if (jalur === "/compliance") {
      const otp = typeof req.headers.otp === "string" ? req.headers.otp : undefined;
      let csrPem = "";
      let tandaDiriSah = false;
      let subjek = "";
      try {
        csrPem = Buffer.from(String(badan.csr ?? ""), "base64").toString("utf8");
        const akar = bacaDer(pemKeDer(csrPem));
        const [info, , nilaiTanda] = akar.anak;
        const csr = bacaCsr(csrPem);
        tandaDiriSah = tandaSah(info.utuh, nilaiTanda.isi.subarray(1), csr.spki);
        subjek = csr.subjek.toString("latin1").replace(/[^\x20-\x7e]/g, ".");
      } catch {
        return tolak(res, 400, "Invalid-CSR", "CSR tidak terbaca.");
      }
      keadaan.csr.push({ subjek, tandaDiriSah, otp });
      if (keadaan.mode === "500") return jawab(res, 500, { message: "Gangguan tiruan." });
      if (otp !== keadaan.otp) return tolak(res, 400, "Invalid-OTP", "Provided OTP is invalid");
      if (!tandaDiriSah) return tolak(res, 400, "Invalid-CSR", "Tanda tangan-diri CSR tidak sah.");
      if (!csrPem.includes("BEGIN CERTIFICATE REQUEST")) return tolak(res, 400, "Invalid-CSR", "Bukan PEM CSR.");
      return jawab(res, 200, terbitkan("kepatuhan", csrPem, String(1_000_000_000_000 + keadaan.kred.size)));
    }

    if (jalur === "/compliance/invoices") {
      const k = kredDari(req, "kepatuhan");
      if (!k) return jawab(res, 401, { message: "Unauthorized" });
      if (keadaan.mode === "500") return jawab(res, 500, { message: "Gangguan tiruan." });
      const p = periksaKiriman(badan, k.kred, jalur);
      const ok = p.salah.length === 0 && keadaan.mode !== "tolak";
      if (ok && p.catatan.jenis) k.kred.lolos.add(p.catatan.jenis);
      keadaan.catatan.push({ ...p.catatan, status: ok ? 200 : 400 });
      return jawab(res, ok ? 200 : 400, hasil(ok ? "PASS" : "ERROR", ok, ok ? [] : p.salah.length ? p.salah : ["Ditolak (tiruan)"]));
    }

    if (jalur === "/production/csids") {
      const k = kredDari(req, "kepatuhan");
      if (!k) return jawab(res, 401, { message: "Unauthorized" });
      if (keadaan.mode === "500") return jawab(res, 500, { message: "Gangguan tiruan." });
      if (String(badan.compliance_request_id ?? "") !== k.kred.idPermintaan) {
        return tolak(res, 400, "Invalid-ComplianceRequestId", "compliance_request_id tidak dikenal.");
      }
      const kurang = ["388", "381", "383"].filter((j) => !k.kred.lolos.has(j));
      if (kurang.length) return tolak(res, 400, "Missing-ComplianceSteps", `Dokumen contoh belum lolos: ${kurang.join(",")}`);
      return jawab(res, 200, terbitkan("produksi", k.kred.csrPem, String(2_000_000_000_000 + keadaan.kred.size)));
    }

    if (jalur === "/invoices/reporting/single") {
      if (keadaan.mode === "401") return jawab(res, 401, { message: "Unauthorized" });
      const k = kredDari(req, "produksi");
      if (!k) return jawab(res, 401, { message: "Unauthorized" });
      if (keadaan.mode === "500") {
        keadaan.catatan.push({ jalur, uuid: String(badan.uuid ?? ""), status: 500, galat: [] });
        return jawab(res, 500, { message: "Gangguan tiruan." });
      }
      if (req.headers["clearance-status"] !== "0") return tolak(res, 400, "Invalid-ClearanceStatus", "Clearance-Status harus 0.");
      const uuid = String(badan.uuid ?? "");
      if (keadaan.dilaporkan.has(uuid)) {
        keadaan.catatan.push({ jalur, uuid, status: 409, galat: [] });
        return tolak(res, 409, "Invoice-Errors", "Invoice was already reported");
      }
      const p = periksaKiriman(badan, k.kred, jalur);
      if (p.catatan.jenis === "383") p.salah.push("kasir tak menerbitkan nota debit");
      const ok = p.salah.length === 0 && keadaan.mode !== "tolak";
      const peringatan = keadaan.mode === "peringatan" ? ["Peringatan tiruan"] : [];
      const status = !ok ? 400 : peringatan.length ? 202 : 200;
      if (ok) keadaan.dilaporkan.set(uuid, p.hash);
      keadaan.catatan.push({ ...p.catatan, status });
      return jawab(
        res,
        status,
        hasil(!ok ? "ERROR" : peringatan.length ? "WARNING" : "PASS", ok, ok ? [] : p.salah.length ? p.salah : ["Ditolak (tiruan)"], peringatan),
      );
    }

    return tolak(res, 404, "Not-Found", "Jalur tak dikenal.");
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`ZATCA tiruan di http://127.0.0.1:${port}${DASAR}`);
});
