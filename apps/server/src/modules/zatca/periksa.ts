/**
 * Pemeriksa dokumen ZATCA bertanda — JALUR YANG BERDIRI SENDIRI.
 *
 * `dokumen.ts` + `tanda.ts` menulis XML sebagai teks. Berkas ini MEMBACANYA
 * kembali dengan pengurai XML sendiri, menyingkirkan tiga blok yang
 * dikecualikan, mengkanonikalkan (C14N 1.1), lalu menghitung ulang hash dan
 * memverifikasi tanda tangan dengan kunci publik di sertifikat.
 *
 * Dipakai oleh: uji unit, dan server ZATCA tiruan di uji API (yang menolak
 * dokumen yang hash/tanda/rantainya salah — seperti ZATCA sungguhan).
 * Bukan pengganti validator resmi: aturan bisnis (BR-KSA-*) tidak diperiksa
 * menyeluruh di sini.
 */
import { createHash } from "node:crypto";
import { NS } from "./dokumen";
import { tandaSah } from "./kunci";
import { bacaSertifikat, type SertifikatZatca } from "./sertifikat";
import { digestPropertiTanda, digestSertifikat, uraiQr } from "./tanda";
import { GalatZatca, alasanZatca } from "./galat";
import { lolosAtrXml, lolosTeksXml } from "./xml";

// ── pengurai XML mini (ketat) ──────────────────────────────────────────────

export interface ElemenXml {
  nama: string;
  atr: [string, string][];
  anak: (ElemenXml | string)[];
  induk: ElemenXml | null;
}

const ENTITAS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function bukaEntitas(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (utuh, k: string) => {
    if (k[0] === "#") return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
    if (!(k in ENTITAS)) throw new GalatZatca(`XML: entitas &${k}; tidak dikenal`);
    return ENTITAS[k];
  });
}

/**
 * Hanya yang dibutuhkan: deklarasi XML, elemen, atribut, teks, entitas baku.
 * DOCTYPE, komentar, CDATA, dan instruksi pemrosesan DITOLAK — dokumen fiskal
 * tak memerlukannya dan DOCTYPE adalah pintu serangan entitas.
 */
export function uraiXml(xml: string): ElemenXml {
  let s = xml.replace(/\r\n?/g, "\n");
  s = s.replace(/^﻿?\s*<\?xml[^?]*\?>/, "");
  let pos = 0;
  let akar: ElemenXml | null = null;
  let kini: ElemenXml | null = null;
  const NAMA = /[A-Za-z_][\w.\-]*(?::[A-Za-z_][\w.\-]*)?/y;
  while (pos < s.length) {
    const lt = s.indexOf("<", pos);
    const teks = s.slice(pos, lt < 0 ? s.length : lt);
    if (teks) {
      if (kini) kini.anak.push(bukaEntitas(teks));
      else if (teks.trim()) throw new GalatZatca("XML: teks di luar akar");
    }
    if (lt < 0) break;
    if (s.startsWith("<!", lt) || s.startsWith("<?", lt)) throw new GalatZatca("XML: DOCTYPE/komentar/CDATA/PI ditolak");
    if (s[lt + 1] === "/") {
      const gt = s.indexOf(">", lt);
      const nama = s.slice(lt + 2, gt).trim();
      if (!kini || kini.nama !== nama) throw new GalatZatca(`XML: penutup </${nama}> tak berpasangan`);
      kini = kini.induk;
      pos = gt + 1;
      continue;
    }
    NAMA.lastIndex = lt + 1;
    const m = NAMA.exec(s);
    if (!m) throw new GalatZatca("XML: nama elemen tidak sah");
    if (akar && !kini) throw new GalatZatca("XML: lebih dari satu akar");
    const elemen: ElemenXml = { nama: m[0], atr: [], anak: [], induk: kini };
    let p = NAMA.lastIndex;
    let menutupDiri = false;
    for (;;) {
      while (/\s/.test(s[p] ?? "")) p++;
      if (s[p] === ">") {
        p++;
        break;
      }
      if (s[p] === "/" && s[p + 1] === ">") {
        menutupDiri = true;
        p += 2;
        break;
      }
      NAMA.lastIndex = p;
      const a = NAMA.exec(s);
      if (!a) throw new GalatZatca("XML: atribut tidak sah");
      p = NAMA.lastIndex;
      while (/\s/.test(s[p] ?? "")) p++;
      if (s[p] !== "=") throw new GalatZatca("XML: atribut tanpa nilai");
      p++;
      while (/\s/.test(s[p] ?? "")) p++;
      const kutip = s[p];
      if (kutip !== '"' && kutip !== "'") throw new GalatZatca("XML: nilai atribut tanpa kutip");
      const akhir = s.indexOf(kutip, p + 1);
      if (akhir < 0) throw new GalatZatca("XML: kutip tak tertutup");
      const nilai = s.slice(p + 1, akhir);
      if (nilai.includes("<")) throw new GalatZatca("XML: '<' di nilai atribut");
      if (elemen.atr.some(([n]) => n === a[0])) throw new GalatZatca("XML: atribut ganda");
      elemen.atr.push([a[0], bukaEntitas(nilai)]);
      p = akhir + 1;
    }
    if (kini) kini.anak.push(elemen);
    else akar = elemen;
    if (!menutupDiri) kini = elemen;
    pos = p;
  }
  if (!akar || kini) throw new GalatZatca("XML: tidak tertutup");
  return akar;
}

// ── namespace & kanonikalisasi ─────────────────────────────────────────────

function lingkupNs(e: ElemenXml): Map<string, string> {
  const rantai: ElemenXml[] = [];
  for (let x: ElemenXml | null = e; x; x = x.induk) rantai.unshift(x);
  const ns = new Map<string, string>();
  for (const x of rantai) {
    for (const [n, v] of x.atr) {
      if (n === "xmlns") ns.set("", v);
      else if (n.startsWith("xmlns:")) ns.set(n.slice(6), v);
    }
  }
  return ns;
}

export function nsElemen(e: ElemenXml): { ns: string; lokal: string } {
  const titik = e.nama.indexOf(":");
  const awalan = titik < 0 ? "" : e.nama.slice(0, titik);
  return { ns: lingkupNs(e).get(awalan) ?? "", lokal: titik < 0 ? e.nama : e.nama.slice(titik + 1) };
}

const adalah = (e: ElemenXml, ns: string, lokal: string) => {
  const n = nsElemen(e);
  return n.ns === ns && n.lokal === lokal;
};
const anakElemen = (e: ElemenXml) => e.anak.filter((a): a is ElemenXml => typeof a !== "string");
export const anak = (e: ElemenXml | undefined, ns: string, lokal: string) => (e ? anakElemen(e).find((a) => adalah(a, ns, lokal)) : undefined);
export const semuaAnak = (e: ElemenXml | undefined, ns: string, lokal: string) => (e ? anakElemen(e).filter((a) => adalah(a, ns, lokal)) : []);
export const teks = (e: ElemenXml | undefined) => (e ? e.anak.filter((a): a is string => typeof a === "string").join("") : undefined);
function jalur(e: ElemenXml | undefined, ...langkah: [string, string][]): ElemenXml | undefined {
  let x = e;
  for (const [ns, lokal] of langkah) x = anak(x, ns, lokal);
  return x;
}
function turunan(e: ElemenXml, ns: string, lokal: string, out: ElemenXml[] = []): ElemenXml[] {
  for (const a of anakElemen(e)) {
    if (adalah(a, ns, lokal)) out.push(a);
    turunan(a, ns, lokal, out);
  }
  return out;
}

const urut = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Canonical XML 1.1 (inklusif, tanpa komentar) atas pohon, dengan pengecualian subpohon. */
export function kanonik(akar: ElemenXml, kecuali: (e: ElemenXml) => boolean = () => false): string {
  const out: string[] = [];
  const tulis = (e: ElemenXml, sudah: Map<string, string>) => {
    const lingkup = lingkupNs(e);
    const nsBaru: [string, string][] = [];
    for (const [awalan, uri] of lingkup) {
      if (awalan === "" && uri === "" && !sudah.get("")) continue;
      if (sudah.get(awalan) !== uri) nsBaru.push([awalan, uri]);
    }
    nsBaru.sort((a, b) => urut(a[0], b[0]));
    const biasa = e.atr.filter(([n]) => n !== "xmlns" && !n.startsWith("xmlns:")).sort((a, b) => urut(a[0], b[0]));
    out.push("<", e.nama);
    for (const [awalan, uri] of nsBaru) out.push(" ", awalan ? `xmlns:${awalan}` : "xmlns", '="', lolosAtrXml(uri), '"');
    for (const [n, v] of biasa) out.push(" ", n, '="', lolosAtrXml(v), '"');
    out.push(">");
    for (const a of e.anak) {
      if (typeof a === "string") out.push(lolosTeksXml(a));
      else if (!kecuali(a)) tulis(a, lingkup);
    }
    out.push("</", e.nama, ">");
  };
  tulis(akar, new Map());
  return out.join("");
}

/** Tiga blok yang menurut transformasi XPath ZATCA tidak ikut di-hash. */
function dikecualikan(e: ElemenXml): boolean {
  if (adalah(e, NS.ext, "UBLExtensions")) return true;
  if (adalah(e, NS.cac, "Signature") && e.induk && !e.induk.induk) return true;
  if (adalah(e, NS.cac, "AdditionalDocumentReference")) return teks(anak(e, NS.cbc, "ID"))?.trim() === "QR";
  return false;
}

export function hashDokumen(xml: string): string {
  return createHash("sha256").update(kanonik(uraiXml(xml), dikecualikan), "utf8").digest("base64");
}

// ── pemeriksaan utuh ───────────────────────────────────────────────────────

export interface HasilPeriksa {
  sah: boolean;
  salah: string[];
  hash: string;
  sertifikat?: SertifikatZatca;
  isi: {
    jenis?: string;
    kodeTransaksi?: string;
    nomor?: string;
    uuid?: string;
    tanggal?: string;
    jam?: string;
    icv?: string;
    pih?: string;
    acuan?: string;
    alasan?: string;
    namaPenjual?: string;
    nomorVat?: string;
    kenaPajak?: string;
    vat?: string;
    total?: string;
    jumlahBaris: number;
  };
}

export function periksaDokumen(xml: string): HasilPeriksa {
  const salah: string[] = [];
  let akar: ElemenXml;
  try {
    akar = uraiXml(xml);
  } catch (e) {
    const alasan = alasanZatca(e, "XML tidak terbaca");
    return { sah: false, salah: [alasan], hash: "", isi: { jumlahBaris: 0 } };
  }
  if (!adalah(akar, NS.invoice, "Invoice")) salah.push("Akar bukan Invoice UBL");
  const hash = createHash("sha256").update(kanonik(akar, dikecualikan), "utf8").digest("base64");

  const adr = (id: string) => semuaAnak(akar, NS.cac, "AdditionalDocumentReference").find((r) => teks(anak(r, NS.cbc, "ID"))?.trim() === id);
  const lampiran = (id: string) => teks(jalur(adr(id), [NS.cac, "Attachment"], [NS.cbc, "EmbeddedDocumentBinaryObject"]));
  const penjual = jalur(akar, [NS.cac, "AccountingSupplierParty"], [NS.cac, "Party"]);
  const pajak = semuaAnak(akar, NS.cac, "TaxTotal").find((t) => anak(t, NS.cac, "TaxSubtotal"));
  const uang = anak(akar, NS.cac, "LegalMonetaryTotal");
  const kodeJenis = anak(akar, NS.cbc, "InvoiceTypeCode");
  const isi: HasilPeriksa["isi"] = {
    jenis: teks(kodeJenis),
    kodeTransaksi: kodeJenis?.atr.find(([n]) => n === "name")?.[1],
    nomor: teks(anak(akar, NS.cbc, "ID")),
    uuid: teks(anak(akar, NS.cbc, "UUID")),
    tanggal: teks(anak(akar, NS.cbc, "IssueDate")),
    jam: teks(anak(akar, NS.cbc, "IssueTime")),
    icv: teks(anak(adr("ICV"), NS.cbc, "UUID")),
    pih: lampiran("PIH"),
    acuan: teks(jalur(akar, [NS.cac, "BillingReference"], [NS.cac, "InvoiceDocumentReference"], [NS.cbc, "ID"])),
    alasan: teks(jalur(akar, [NS.cac, "PaymentMeans"], [NS.cbc, "InstructionNote"])),
    namaPenjual: teks(jalur(penjual, [NS.cac, "PartyLegalEntity"], [NS.cbc, "RegistrationName"])),
    nomorVat: teks(jalur(penjual, [NS.cac, "PartyTaxScheme"], [NS.cbc, "CompanyID"])),
    kenaPajak: teks(jalur(pajak, [NS.cac, "TaxSubtotal"], [NS.cbc, "TaxableAmount"])),
    vat: teks(anak(pajak, NS.cbc, "TaxAmount")),
    total: teks(anak(uang, NS.cbc, "TaxInclusiveAmount")),
    jumlahBaris: semuaAnak(akar, NS.cac, "InvoiceLine").length,
  };

  // 1. Tanda tangan XML: digest faktur, sertifikat, tanda tangan.
  const [tandaXml] = turunan(akar, NS.ds, "Signature");
  const info = anak(tandaXml, NS.ds, "SignedInfo");
  const acuan = semuaAnak(info, NS.ds, "Reference");
  const digest = (r: ElemenXml | undefined) => teks(anak(r, NS.ds, "DigestValue"))?.trim();
  const rFaktur = acuan.find((r) => r.atr.some(([n, v]) => n === "Id" && v === "invoiceSignedData"));
  const rProperti = acuan.find((r) => r.atr.some(([n, v]) => n === "URI" && v === "#xadesSignedProperties"));
  if (!tandaXml || !rFaktur || !rProperti) salah.push("Blok tanda tangan tidak lengkap");
  if (rFaktur && digest(rFaktur) !== hash) salah.push("Hash faktur tidak cocok dengan isinya");

  let sertifikat: SertifikatZatca | undefined;
  const badanSertifikat = teks(jalur(tandaXml, [NS.ds, "KeyInfo"], [NS.ds, "X509Data"], [NS.ds, "X509Certificate"]))?.trim();
  const nilaiTanda = teks(anak(tandaXml, NS.ds, "SignatureValue"))?.trim();
  try {
    if (badanSertifikat) sertifikat = bacaSertifikat(badanSertifikat);
  } catch {
    /* dicatat di bawah */
  }
  if (!sertifikat) salah.push("Sertifikat penanda tidak terbaca");
  else if (!nilaiTanda || !tandaSah(Buffer.from(hash, "base64"), Buffer.from(nilaiTanda, "base64"), sertifikat.spki)) {
    salah.push("Tanda tangan tidak sah untuk hash faktur ini");
  }

  // 2. Properti XAdES: digestnya, dan isinya menunjuk sertifikat yang sama.
  const mulai = xml.indexOf("<xades:SignedProperties");
  const tutup = "</xades:SignedProperties>";
  const selesai = xml.indexOf(tutup, mulai);
  if (mulai < 0 || selesai < 0) salah.push("SignedProperties tidak ada");
  else if (digest(rProperti) !== digestPropertiTanda(xml.slice(mulai, selesai + tutup.length))) {
    salah.push("Digest SignedProperties tidak cocok");
  }
  const [cert] = turunan(akar, NS.xades, "Cert");
  if (sertifikat && cert) {
    if (teks(jalur(cert, [NS.xades, "CertDigest"], [NS.ds, "DigestValue"]))?.trim() !== digestSertifikat(sertifikat.badan)) {
      salah.push("Digest sertifikat di SignedProperties salah");
    }
    if (teks(jalur(cert, [NS.xades, "IssuerSerial"], [NS.ds, "X509SerialNumber"]))?.trim() !== sertifikat.seri) {
      salah.push("Nomor seri sertifikat di SignedProperties salah");
    }
    if (teks(jalur(cert, [NS.xades, "IssuerSerial"], [NS.ds, "X509IssuerName"]))?.trim() !== sertifikat.penerbit) {
      salah.push("Penerbit sertifikat di SignedProperties salah");
    }
  }

  // 3. QR: sembilan tag, semuanya harus sama dengan isi dokumen.
  try {
    const qr = uraiQr(lampiran("QR")?.trim() ?? "");
    const t = (n: number) => qr.get(n)?.toString("utf8");
    const harap: [number, string | undefined, string][] = [
      [1, isi.namaPenjual, "nama penjual"],
      [2, isi.nomorVat, "nomor VAT"],
      [3, `${isi.tanggal}T${isi.jam}`, "waktu terbit"],
      [4, isi.total, "total"],
      [5, isi.vat, "VAT"],
      [6, hash, "hash"],
      [7, nilaiTanda, "tanda tangan"],
    ];
    for (const [n, nilai, nama] of harap) if (t(n) !== nilai) salah.push(`QR tag ${n} (${nama}) tidak cocok`);
    if (sertifikat) {
      if (!qr.get(8)?.equals(sertifikat.spki)) salah.push("QR tag 8 (kunci publik) tidak cocok");
      if (!qr.get(9)?.equals(sertifikat.tandaTangan)) salah.push("QR tag 9 (tanda tangan sertifikat) tidak cocok");
    }
  } catch {
    salah.push("QR tidak terbaca");
  }

  return { sah: salah.length === 0, salah, hash, sertifikat, isi };
}
