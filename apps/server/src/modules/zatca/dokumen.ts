/**
 * Penyusun dokumen fiskal ZATCA (UBL 2.1): faktur pajak SEDERHANA (B2C),
 * nota kredit, dan nota debit — tiga jenis yang diterbitkan kasir.
 *
 * DUA ATURAN yang membuat berkas ini berbentuk seperti ini:
 *
 * 1. UANG DIHITUNG DALAM HALALAH BILANGAN BULAT. Tak ada angka pecahan
 *    biner yang ikut menjumlah; tiap nilai diformat dua desimal persis.
 *
 * 2. TEKS YANG DIHASILKAN SUDAH KANONIK (C14N 1.1). Hash faktur dihitung
 *    ZATCA atas bentuk kanonik dokumen: atribut terurut, tanpa tag
 *    menutup-diri, spasi antarelemen DIPERTAHANKAN. Penyusun ini langsung
 *    menulis bentuk itu, sehingga byte yang di-hash = byte yang dikirim
 *    (dari `<Invoice` sampai `</Invoice>`), tanpa pengurai XML di jalur
 *    terbit. `periksa.ts` membuktikannya dari arah sebaliknya dengan pengurai
 *    + kanonikalisasi yang berdiri sendiri.
 */
import { GalatZatca } from "./galat";
import { lolosAtrXml, lolosTeksXml } from "./xml";
import { tanggalSah } from "../../lib/tanggal-query";

export const NS = {
  invoice: "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2",
  cac: "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2",
  cbc: "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2",
  ext: "urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2",
  sig: "urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2",
  sac: "urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2",
  sbc: "urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2",
  ds: "http://www.w3.org/2000/09/xmldsig#",
  xades: "http://uri.etsi.org/01903/v1.3.2#",
} as const;

/** PIH dokumen PERTAMA sebuah unit: base64 dari heksa SHA-256("0"). */
export const PIH_AWAL = "NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==";

export type JenisDokumen = "faktur" | "nota_kredit" | "nota_debit";
const KODE_JENIS: Record<JenisDokumen, string> = { faktur: "388", nota_kredit: "381", nota_debit: "383" };
/** "02" = sederhana; lima angka sesudahnya (pihak ketiga, nominal, ekspor, ringkasan, tagih-sendiri) nol. */
const KODE_TRANSAKSI_SEDERHANA = "0200000";

/** UN/ECE 4461: 10 tunai, 48 kartu, 42 transfer bank, 1 tidak ditentukan. */
export type KodeBayar = "10" | "48" | "42" | "1";

export interface PenjualZatca {
  /** nama terdaftar wajib pajak */
  nama: string;
  nomorVat: string;
  /** identitas lain penjual: nomor registrasi dagang (CRN) dsb. */
  idLain: { skema: "CRN" | "MOM" | "MLS" | "700" | "SAG" | "OTH"; nilai: string };
  alamat: {
    jalan: string;
    /** 4 angka */
    noBangunan: string;
    distrik: string;
    kota: string;
    /** 5 angka */
    kodePos: string;
    noTambahan?: string;
  };
}

export interface BarisDokumen {
  nama: string;
  qty: number;
  /** harga satuan sebelum VAT */
  hargaSatuan: number;
  /** qty × harga, sebelum VAT */
  jumlah: number;
}

export interface IsiDokumen {
  jenis: JenisDokumen;
  /** nomor dokumen (cbc:ID) */
  nomor: string;
  uuid: string;
  /** YYYY-MM-DD dan HH:mm:ss, waktu setempat (Riyadh) */
  tanggal: string;
  jam: string;
  /** penghitung dokumen unit: naik satu tiap dokumen, tak pernah dipakai ulang */
  icv: number;
  /** hash dokumen sebelumnya dari unit yang sama */
  pih: string;
  penjual: PenjualZatca;
  baris: BarisDokumen[];
  /** potongan tingkat dokumen (diskon), sebelum VAT */
  potongan: number;
  /** biaya tingkat dokumen (service), sebelum VAT, kena VAT */
  biaya: number;
  /** persen VAT, mis. 15 */
  tarifVat: number;
  kodeBayar: KodeBayar;
  /** wajib untuk nota: nomor faktur asal + alasan */
  acuan?: { nomor: string; alasan: string };
  /**
   * VAT dokumen yang SUDAH diputuskan kasir (mis. selisih pajak sebuah
   * refund). Kosong = dihitung: kena pajak × tarif. Bila diisi, ia boleh
   * berbeda dari hitungan itu paling banyak `TOLERANSI_VAT` — pembulatan
   * bertahap, bukan tarif lain.
   */
  vat?: number;
}

/** Selisih terbesar (halalah) antara VAT yang diputuskan kasir dan kena pajak × tarif. */
export const TOLERANSI_VAT = 10;

export interface TotalDokumen {
  /** semua dalam halalah */
  baris: { bersih: number; vat: number; kotor: number }[];
  jumlahBaris: number;
  potongan: number;
  biaya: number;
  kenaPajak: number;
  vat: number;
  total: number;
}

const halalah = (n: number) => Math.round(n * 100);
/** persen atas halalah, dibulatkan setengah ke atas, seluruhnya bilangan bulat */
function persen(nilaiHalalah: number, tarif: number): number {
  const basis = Math.round(tarif * 100);
  return Math.round((nilaiHalalah * basis) / 10000);
}
export const duaDesimal = (h: number) => `${h < 0 ? "-" : ""}${Math.floor(Math.abs(h) / 100)}.${String(Math.abs(h) % 100).padStart(2, "0")}`;

export function hitungTotal(isi: Pick<IsiDokumen, "baris" | "potongan" | "biaya" | "tarifVat" | "vat">): TotalDokumen {
  const baris = isi.baris.map((b) => {
    const bersih = halalah(b.jumlah);
    const vat = persen(bersih, isi.tarifVat);
    return { bersih, vat, kotor: bersih + vat };
  });
  const jumlahBaris = baris.reduce((a, b) => a + b.bersih, 0);
  const potongan = halalah(isi.potongan);
  const biaya = halalah(isi.biaya);
  const kenaPajak = jumlahBaris - potongan + biaya;
  const vat = isi.vat === undefined ? persen(kenaPajak, isi.tarifVat) : halalah(isi.vat);
  return { baris, jumlahBaris, potongan, biaya, kenaPajak, vat, total: kenaPajak + vat };
}

// ── pohon XML mini ─────────────────────────────────────────────────────────

interface Simpul {
  nama: string;
  atr?: Record<string, string>;
  teks?: string;
  anak?: (Simpul | false | undefined)[];
}
const el = (nama: string, ...anak: (Simpul | false | undefined)[]): Simpul => ({ nama, anak });
const daun = (nama: string, teks: string, atr?: Record<string, string>): Simpul => ({ nama, teks, atr });

/** Karakter kendali tak sah di XML 1.0 dibuang; baris baru & tab jadi spasi. */
export function teksBersih(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "").replace(/[\t\r\n]+/g, " ").trim();
}
const lolosTeks = (s: string) => lolosTeksXml(teksBersih(s));
const lolosAtr = (s: string) => lolosAtrXml(teksBersih(s));

function tulis(s: Simpul, dalam: number, out: string[]) {
  const pad = "    ".repeat(dalam);
  // C14N: deklarasi namespace dulu (bawaan, lalu urut awalan), kemudian
  // atribut biasa urut nama. Di sini namespace hanya ada di akar.
  const kunci = Object.keys(s.atr ?? {});
  const ns = kunci.filter((k) => k === "xmlns" || k.startsWith("xmlns:")).sort((a, b) => (a < b ? -1 : 1));
  const biasa = kunci.filter((k) => !ns.includes(k)).sort((a, b) => (a < b ? -1 : 1));
  const atr = [...ns, ...biasa].map((k) => ` ${k}="${lolosAtr(s.atr![k])}"`).join("");
  if (s.teks !== undefined) {
    out.push(`${pad}<${s.nama}${atr}>${lolosTeks(s.teks)}</${s.nama}>`);
    return;
  }
  const anak = (s.anak ?? []).filter((a): a is Simpul => !!a);
  if (!anak.length) {
    out.push(`${pad}<${s.nama}${atr}></${s.nama}>`);
    return;
  }
  out.push(`${pad}<${s.nama}${atr}>`);
  for (const a of anak) tulis(a, dalam + 1, out);
  out.push(`${pad}</${s.nama}>`);
}

const uang = (nama: string, h: number) => daun(nama, duaDesimal(h), { currencyID: "SAR" });
const skemaPajak = (lengkap: boolean) =>
  el("cac:TaxScheme", daun("cbc:ID", "VAT", lengkap ? { schemeAgencyID: "6", schemeID: "UN/ECE 5153" } : undefined));
const kategoriPajak = (nama: string, tarif: number, lengkap: boolean) =>
  el(
    nama,
    daun("cbc:ID", "S", lengkap ? { schemeAgencyID: "6", schemeID: "UN/ECE 5305" } : undefined),
    daun("cbc:Percent", tarif.toFixed(2)),
    skemaPajak(lengkap),
  );

function angkaPolos(n: number): string {
  if (!Number.isFinite(n)) throw new GalatZatca("Angka tidak sah");
  return String(Number(n.toFixed(6)));
}

export function salahDokumen(isi: IsiDokumen): string[] {
  const salah: string[] = [];
  const p = isi.penjual;
  if (!/^3\d{13}3$/.test(p.nomorVat)) salah.push("Nomor VAT penjual harus 15 angka, diawali dan diakhiri 3");
  if (!teksBersih(p.nama)) salah.push("Nama penjual kosong");
  if (!teksBersih(p.idLain.nilai)) salah.push("Identitas penjual (CRN) kosong");
  if (!/^\d{4}$/.test(p.alamat.noBangunan)) salah.push("Nomor bangunan harus 4 angka");
  if (!/^\d{5}$/.test(p.alamat.kodePos)) salah.push("Kode pos harus 5 angka");
  for (const [k, v] of Object.entries({ Jalan: p.alamat.jalan, Distrik: p.alamat.distrik, Kota: p.alamat.kota })) {
    if (!teksBersih(v)) salah.push(`${k} kosong`);
  }
  if (!tanggalSah(isi.tanggal) || !/^\d{2}:\d{2}:\d{2}$/.test(isi.jam)) salah.push("Tanggal/jam terbit tidak sah");
  if (!Number.isInteger(isi.icv) || isi.icv < 1) salah.push("Penghitung dokumen (ICV) harus bilangan bulat positif");
  if (!/^[A-Za-z0-9+/]{43}=$|^[A-Za-z0-9+/]{86}==$/.test(isi.pih)) salah.push("Hash dokumen sebelumnya tidak sah");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(isi.uuid)) salah.push("UUID tidak sah");
  if (!teksBersih(isi.nomor)) salah.push("Nomor dokumen kosong");
  if (!(isi.tarifVat > 0 && isi.tarifVat <= 100)) salah.push("Tarif VAT harus di atas 0");
  if (!isi.baris.length) salah.push("Dokumen tanpa baris");
  for (const b of isi.baris) {
    if (!(b.qty > 0) || b.hargaSatuan < 0 || b.jumlah < 0 || !teksBersih(b.nama)) salah.push("Baris tidak sah");
    // qty × harga harus = jumlah baris (toleransi satu halalah untuk qty pecahan)
    else if (Math.abs(halalah(b.qty * b.hargaSatuan) - halalah(b.jumlah)) > 1) salah.push(`Baris "${teksBersih(b.nama)}": qty × harga ≠ jumlah`);
  }
  if (isi.potongan < 0 || isi.biaya < 0) salah.push("Potongan/biaya tak boleh negatif");
  if (isi.jenis !== "faktur" && !(isi.acuan && teksBersih(isi.acuan.nomor) && teksBersih(isi.acuan.alasan))) {
    salah.push("Nota kredit/debit wajib menyebut faktur asal dan alasannya");
  }
  if (!salah.length) {
    const t = hitungTotal(isi);
    if (t.kenaPajak < 0) salah.push("Potongan melebihi jumlah baris");
    else if (t.vat < 0 || Math.abs(t.vat - persen(t.kenaPajak, isi.tarifVat)) > TOLERANSI_VAT) {
      salah.push("VAT dokumen tidak sesuai tarifnya");
    }
  }
  return salah;
}

export interface DokumenBelumTanda {
  /** `<Invoice …>…</Invoice>` — bentuk kanonik, inilah yang di-hash */
  badan: string;
  total: TotalDokumen;
}

export function susunDokumen(isi: IsiDokumen): DokumenBelumTanda {
  const salah = salahDokumen(isi);
  if (salah.length) throw new GalatZatca(`Dokumen ZATCA tidak sah: ${salah.join("; ")}`);
  const t = hitungTotal(isi);
  const p = isi.penjual;
  const nota = isi.jenis !== "faktur";

  const akar: Simpul = {
    nama: "Invoice",
    atr: { xmlns: NS.invoice, "xmlns:cac": NS.cac, "xmlns:cbc": NS.cbc, "xmlns:ext": NS.ext },
    anak: [
      daun("cbc:ProfileID", "reporting:1.0"),
      daun("cbc:ID", isi.nomor),
      daun("cbc:UUID", isi.uuid),
      daun("cbc:IssueDate", isi.tanggal),
      daun("cbc:IssueTime", isi.jam),
      daun("cbc:InvoiceTypeCode", KODE_JENIS[isi.jenis], { name: KODE_TRANSAKSI_SEDERHANA }),
      daun("cbc:DocumentCurrencyCode", "SAR"),
      daun("cbc:TaxCurrencyCode", "SAR"),
      nota && el("cac:BillingReference", el("cac:InvoiceDocumentReference", daun("cbc:ID", isi.acuan!.nomor))),
      el("cac:AdditionalDocumentReference", daun("cbc:ID", "ICV"), daun("cbc:UUID", String(isi.icv))),
      el(
        "cac:AdditionalDocumentReference",
        daun("cbc:ID", "PIH"),
        el("cac:Attachment", daun("cbc:EmbeddedDocumentBinaryObject", isi.pih, { mimeCode: "text/plain" })),
      ),
      el(
        "cac:AccountingSupplierParty",
        el(
          "cac:Party",
          el("cac:PartyIdentification", daun("cbc:ID", p.idLain.nilai, { schemeID: p.idLain.skema })),
          el(
            "cac:PostalAddress",
            daun("cbc:StreetName", p.alamat.jalan),
            daun("cbc:BuildingNumber", p.alamat.noBangunan),
            p.alamat.noTambahan ? daun("cbc:PlotIdentification", p.alamat.noTambahan) : undefined,
            daun("cbc:CitySubdivisionName", p.alamat.distrik),
            daun("cbc:CityName", p.alamat.kota),
            daun("cbc:PostalZone", p.alamat.kodePos),
            el("cac:Country", daun("cbc:IdentificationCode", "SA")),
          ),
          el("cac:PartyTaxScheme", daun("cbc:CompanyID", p.nomorVat), skemaPajak(false)),
          el("cac:PartyLegalEntity", daun("cbc:RegistrationName", p.nama)),
        ),
      ),
      // Faktur sederhana: pembeli boleh kosong, elemennya tetap ada.
      el("cac:AccountingCustomerParty"),
      el(
        "cac:PaymentMeans",
        daun("cbc:PaymentMeansCode", isi.kodeBayar),
        nota && daun("cbc:InstructionNote", isi.acuan!.alasan),
      ),
      t.potongan > 0 &&
        el(
          "cac:AllowanceCharge",
          daun("cbc:ChargeIndicator", "false"),
          daun("cbc:AllowanceChargeReason", "discount"),
          uang("cbc:Amount", t.potongan),
          kategoriPajak("cac:TaxCategory", isi.tarifVat, true),
        ),
      t.biaya > 0 &&
        el(
          "cac:AllowanceCharge",
          daun("cbc:ChargeIndicator", "true"),
          daun("cbc:AllowanceChargeReason", "service charge"),
          uang("cbc:Amount", t.biaya),
          kategoriPajak("cac:TaxCategory", isi.tarifVat, true),
        ),
      // TaxTotal pertama: jumlah VAT dalam mata uang pajak (SAR).
      el("cac:TaxTotal", uang("cbc:TaxAmount", t.vat)),
      el(
        "cac:TaxTotal",
        uang("cbc:TaxAmount", t.vat),
        el(
          "cac:TaxSubtotal",
          uang("cbc:TaxableAmount", t.kenaPajak),
          uang("cbc:TaxAmount", t.vat),
          kategoriPajak("cac:TaxCategory", isi.tarifVat, true),
        ),
      ),
      el(
        "cac:LegalMonetaryTotal",
        uang("cbc:LineExtensionAmount", t.jumlahBaris),
        uang("cbc:TaxExclusiveAmount", t.kenaPajak),
        uang("cbc:TaxInclusiveAmount", t.total),
        uang("cbc:AllowanceTotalAmount", t.potongan),
        t.biaya > 0 && uang("cbc:ChargeTotalAmount", t.biaya),
        uang("cbc:PrepaidAmount", 0),
        uang("cbc:PayableAmount", t.total),
      ),
      ...isi.baris.map((b, i) =>
        el(
          "cac:InvoiceLine",
          daun("cbc:ID", String(i + 1)),
          daun("cbc:InvoicedQuantity", angkaPolos(b.qty), { unitCode: "PCE" }),
          uang("cbc:LineExtensionAmount", t.baris[i].bersih),
          el("cac:TaxTotal", uang("cbc:TaxAmount", t.baris[i].vat), uang("cbc:RoundingAmount", t.baris[i].kotor)),
          el("cac:Item", daun("cbc:Name", b.nama), kategoriPajak("cac:ClassifiedTaxCategory", isi.tarifVat, false)),
          el("cac:Price", uang("cbc:PriceAmount", halalah(b.hargaSatuan))),
        ),
      ),
    ],
  };
  const out: string[] = [];
  tulis(akar, 0, out);
  return { badan: out.join("\n"), total: t };
}
