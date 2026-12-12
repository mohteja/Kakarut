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
 * Lebih keras daripada ZATCA di satu hal, dengan sengaja: rantai tiap UNIT
 * diperiksa ketat — tiap ICV hanya boleh dipakai satu dokumen, dan PIH tiap
 * dokumen harus hash dokumen ber-ICV tepat di bawahnya. Pemeriksaannya tak
 * bergantung URUTAN DATANG: dokumen contoh pembaruan sertifikat dikirim
 * seketika, sedangkan faktur yang lebih dulu terbit bisa baru dilaporkan
 * kemudian. Mata rantai yang belum pernah datang terlihat di `rantai[].bolong`.
 *
 * Unit dikenali dari SERIAL di CSR-nya (`1-…|2-…|3-<id unit>`), bukan dari
 * kuncinya: unit yang memperbarui sertifikat mendapat kunci baru tetapi
 * rantainya berlanjut.
 *
 * SATU ANGGAPAN yang tak bisa dibuktikan di sini: dokumen yang ditandatangani
 * sertifikat produksi LAMA sebuah unit diterima saat dilaporkan dengan
 * kredensial BARU unit itu. Dokumen bertanda sertifikat unit LAIN tetap
 * ditolak. Sikap ZATCA yang sesungguhnya atas hal ini belum teruji.
 *
 * Mengikat ke 127.0.0.1 saja. Perilakunya diatur lewat `/__uji/*`:
 *   POST /__uji/atur { mode?, otp?, hariBerlaku?, cabut? }
 *     hariBerlaku  masa berlaku sertifikat yang diterbitkan SESUDAH ini (bawaan 365)
 *     cabut: true  semua kredensial yang SUDAH terbit ditolak (401) mulai sekarang;
 *                  yang terbit sesudahnya tetap berlaku — meniru sertifikat yang
 *                  kedaluwarsa atau dicabut, yang hanya pulih lewat pembaruan
 *   GET  /__uji/keadaan
 *
 *   npx tsx scripts/zatca-palsu.ts [port]
 */
import { createHash, randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { bacaDer, pemKeDer } from "../apps/server/src/modules/zatca/der";
import { buatKunciPrivatPem, tandaSah } from "../apps/server/src/modules/zatca/kunci";
import { PIH_AWAL } from "../apps/server/src/modules/zatca/dokumen";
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
  /** serial unit dari CSR — sama sepanjang hidup unit, lintas kunci */
  unit: string;
  /** jenis dokumen contoh yang sudah lolos (388/381/383) */
  lolos: Set<string>;
  dicabut: boolean;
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
  hariBerlaku: 365,
  /** binarySecurityToken → kredensial */
  kred: new Map<string, Kred>(),
  /** base64 DER sertifikat → kredensialnya (untuk mengenali sertifikat generasi lama) */
  sert: new Map<string, Kred>(),
  /** serial unit → ICV → mata rantai yang pernah datang */
  rantai: new Map<string, Map<number, { hash: string; pih: string }>>(),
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
  if (!kred || kred.jenis !== jenis || kred.dicabut) return null;
  const a = createHash("sha256").update(kred.rahasia).digest();
  const b = createHash("sha256").update(teks.slice(pisah + 1)).digest();
  return a.equals(b) ? { token, kred } : null;
}

/** Serial unit di subjectAltName CSR. CSR tanpa serial dianggap unit tersendiri per kunci. */
function serialDari(csrPem: string): string {
  const m = /1-[^|]+\|2-[^|]+\|3-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.exec(pemKeDer(csrPem).toString("latin1"));
  return m ? m[0] : `tanpa-serial:${bacaCsr(csrPem).spki.toString("hex")}`;
}

function terbitkan(jenis: Kred["jenis"], csrPem: string, idPermintaan: string) {
  const sert = terbitkanSertifikatUji({ csrPem, kunciPenerbitPem: kunciCa, sampai: new Date(Date.now() + keadaan.hariBerlaku * 86_400_000) });
  const rahasia = randomBytes(24).toString("base64");
  const kred: Kred = {
    jenis,
    rahasia,
    idPermintaan,
    csrPem,
    badan: sert.badan,
    spki: bacaCsr(csrPem).spki.toString("hex"),
    unit: serialDari(csrPem),
    lolos: new Set(),
    dicabut: false,
  };
  keadaan.kred.set(sert.token, kred);
  keadaan.sert.set(sert.badan, kred);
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
  if (h.sertifikat && h.sertifikat.badan !== kred.badan) {
    // Uji kepatuhan: harus sertifikat kepatuhan itu sendiri. Pelaporan: boleh
    // sertifikat produksi generasi lama, asal milik UNIT YANG SAMA.
    const penanda = keadaan.sert.get(h.sertifikat.badan);
    if (kred.jenis === "kepatuhan" || !penanda) salah.push("dokumen ditandatangani sertifikat lain dari kredensialnya");
    else if (penanda.unit !== kred.unit) salah.push("dokumen ditandatangani sertifikat unit lain");
    else if (penanda.jenis !== "produksi") salah.push("dokumen ditandatangani sertifikat kepatuhan, bukan produksi");
  }
  if (h.isi.kodeTransaksi !== "0200000") salah.push("bukan faktur sederhana (0200000)");
  if (!["388", "381", "383"].includes(h.isi.jenis ?? "")) salah.push("jenis dokumen tak dikenal");
  if ((h.isi.jenis === "381" || h.isi.jenis === "383") && !(h.isi.acuan && h.isi.alasan)) salah.push("nota tanpa faktur asal / alasan");
  const sen = (t?: string) => Math.round(Number(t) * 100);
  if (sen(h.isi.kenaPajak) + sen(h.isi.vat) !== sen(h.isi.total)) salah.push("total ≠ kena pajak + VAT");

  // Rantai unit: satu ICV satu dokumen, PIH = hash dokumen ber-ICV tepat di
  // bawahnya. Mata rantai dicatat untuk tiap dokumen yang TANDA TANGANNYA sah —
  // termasuk yang ditolak karena isinya — sebab penerbit pun sudah memakai
  // nomor itu. Tetangganya diperiksa begitu KEDUANYA sudah datang, dari arah
  // mana pun datangnya.
  const rantai = keadaan.rantai.get(kred.unit) ?? new Map<number, { hash: string; pih: string }>();
  keadaan.rantai.set(kred.unit, rantai);
  const icv = Number(h.isi.icv);
  // Kiriman ULANG dokumen yang sama (sesudah ditolak / balasan hilang) tak
  // dicatat dua kali.
  const ulang = keadaan.terlihat.get(String(badan.uuid)) === h.hash;
  if (h.sah && !ulang) {
    keadaan.terlihat.set(String(badan.uuid), h.hash);
    const kembar = rantai.get(icv);
    if (!Number.isInteger(icv) || icv < 1) salah.push(`ICV ${h.isi.icv} bukan bilangan urut`);
    else if (kembar && kembar.hash !== h.hash) salah.push(`ICV ${icv} sudah dipakai dokumen lain`);
    else {
      const pih = String(h.isi.pih ?? "");
      const bawah = rantai.get(icv - 1);
      const atas = rantai.get(icv + 1);
      if (icv === 1 && pih !== PIH_AWAL) salah.push("PIH dokumen pertama bukan nilai awal");
      if (bawah && pih !== bawah.hash) salah.push(`PIH bukan hash dokumen sebelumnya (ICV ${icv - 1})`);
      if (atas && atas.pih !== h.hash) salah.push(`PIH dokumen ICV ${icv + 1} bukan hash dokumen ini`);
      rantai.set(icv, { hash: h.hash, pih });
    }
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
      if (typeof badan.hariBerlaku === "number" && badan.hariBerlaku > 0) keadaan.hariBerlaku = badan.hariBerlaku;
      if (badan.cabut === true) for (const k of keadaan.kred.values()) k.dicabut = true;
      return jawab(res, 200, { ok: true, mode: keadaan.mode });
    }
    if (url.pathname === "/__uji/keadaan" && req.method === "GET") {
      return jawab(res, 200, {
        mode: keadaan.mode,
        csr: keadaan.csr,
        catatan: keadaan.catatan,
        kredensial: [...keadaan.kred.values()].map((k) => ({ jenis: k.jenis, unit: k.unit, dicabut: k.dicabut, lolos: [...k.lolos].sort() })),
        // Tiap unit: rentang ICV yang pernah datang dan nomor di dalamnya yang BELUM datang.
        rantai: [...keadaan.rantai].map(([unit, mata]) => {
          const icv = [...mata.keys()].sort((a, b) => a - b);
          const ujung = icv[icv.length - 1] ?? 0;
          const bolong: number[] = [];
          for (let i = 1; i <= ujung; i++) if (!mata.has(i)) bolong.push(i);
          return { unit, jumlah: icv.length, ujung, bolong };
        }),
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
