import { createHash, X509Certificate } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buatCsr, salahCsr, serialUnit, TEMPLAT_SERTIFIKAT, type IsiCsr } from "../src/modules/zatca/csr";
import { bacaDer, der, derKePem, oidDari, pemKeDer, TAG } from "../src/modules/zatca/der";
import {
  duaDesimal,
  hitungTotal,
  PIH_AWAL,
  salahDokumen,
  susunDokumen,
  teksBersih,
  TOLERANSI_VAT,
  type IsiDokumen,
} from "../src/modules/zatca/dokumen";
import { buatKunciPrivatPem, kunciPrivat, spkiDari, tandaSah, tandaTangani } from "../src/modules/zatca/kunci";
import { hashDokumen, periksaDokumen, uraiXml } from "../src/modules/zatca/periksa";
import { bacaSertifikat } from "../src/modules/zatca/sertifikat";
import { bacaCsr, terbitkanSertifikatUji } from "../src/modules/zatca/sertifikat-uji";
import { hashBadan, susunQr, tandaTanganiDokumen, uraiQr } from "../src/modules/zatca/tanda";

/**
 * MESIN FISKAL ZATCA — pustaka murni, tanpa basis data dan tanpa jaringan.
 *
 * Yang dijaga di sini adalah hal-hal yang SALAHNYA TIDAK KELIHATAN: faktur
 * tetap tercetak, QR tetap muncul, tetapi hash-nya tak cocok, rantainya
 * putus, atau uangnya geser satu halalah — dan baru ketahuan saat ZATCA
 * menolak, sehari kemudian.
 *
 * `periksaDokumen` sengaja dipakai sebagai pemeriksa: ia mengurai XML dan
 * mengkanonikkan dengan kode yang TIDAK dipakai jalur terbit, jadi sebuah
 * galat di penyusun tak bisa ikut membenarkan dirinya sendiri.
 */

const kunciUnit = buatKunciPrivatPem();
const kunciCa = buatKunciPrivatPem();
const ISI_CSR: IsiCsr = {
  lingkungan: "sandbox",
  namaUnit: "TeraKasir-ed22f1d8",
  cabang: "Cabang Olaya",
  namaWajibPajak: "مطعم الاختبار",
  nomorVat: "399999999900003",
  serial: serialUnit("TeraKasir", "1", "ed22f1d8-e6a2-1118-9b58-d9a8f11e445f"),
  jenisFaktur: "0100",
  lokasi: "2322 Prince Sultan, Riyadh",
  bidangUsaha: "Food",
};
const csr = buatCsr(ISI_CSR, kunciUnit);
const sertifikat = bacaSertifikat(terbitkanSertifikatUji({ csrPem: csr.pem, kunciPenerbitPem: kunciCa }).token);

const PENJUAL: IsiDokumen["penjual"] = {
  nama: "مطعم الاختبار & Co <uji>",
  nomorVat: "399999999900003",
  idLain: { skema: "CRN", nilai: "1010010000" },
  alamat: { jalan: "Prince Sultan", noBangunan: "2322", distrik: "Al-Murabba", kota: "Riyadh", kodePos: "23333" },
};
const isi = (ubah: Partial<IsiDokumen> = {}): IsiDokumen => ({
  jenis: "faktur",
  nomor: "INV-0001",
  uuid: "8e6000cf-1a98-4174-b3e7-b5d5954bc10d",
  tanggal: "2026-12-12",
  jam: "14:40:40",
  icv: 1,
  pih: PIH_AWAL,
  penjual: PENJUAL,
  baris: [
    { nama: "Kabsa", qty: 3, hargaSatuan: 12.5, jumlah: 37.5 },
    { nama: "Tamr", qty: 1, hargaSatuan: 1.5, jumlah: 1.5 },
  ],
  potongan: 3.75,
  biaya: 2,
  tarifVat: 15,
  kodeBayar: "10",
  ...ubah,
});
const tanda = (i: IsiDokumen, kunci = kunciUnit, sert = sertifikat) =>
  tandaTanganiDokumen(
    susunDokumen(i),
    { namaPenjual: i.penjual.nama, nomorVat: i.penjual.nomorVat, tanggal: i.tanggal, jam: i.jam },
    { kunciPrivatPem: kunci, sertifikat: sert },
    new Date("2026-12-12T11:40:41.123Z"),
  );

describe("DER", () => {
  it("panjang pendek dan panjang ditulis lalu dibaca kembali sama", () => {
    for (const n of [0, 1, 127, 128, 255, 256, 70_000]) {
      const simpul = bacaDer(der.octetString(Buffer.alloc(n, 7)));
      expect(simpul.tag).toBe(TAG.OCTET_STRING);
      expect(simpul.isi.length).toBe(n);
    }
  });

  it("INTEGER positif tak pernah terbaca negatif", () => {
    // 0x80 tanpa nol di depan = −128 menurut DER; nomor seri sertifikat tak boleh begitu
    expect([...bacaDer(der.integer(128)).isi]).toEqual([0, 128]);
    expect([...bacaDer(der.integer(Buffer.from([0xff, 0x01]))).isi]).toEqual([0, 0xff, 0x01]);
    expect([...bacaDer(der.integer(0)).isi]).toEqual([0]);
  });

  it("OID bolak-balik, termasuk lengan besar", () => {
    for (const oid of ["2.5.4.3", "1.3.6.1.4.1.311.20.2", "1.2.840.10045.4.3.2", "0.9.2342.19200300.100.1.25"]) {
      expect(oidDari(bacaDer(der.oid(oid)).isi)).toBe(oid);
    }
  });

  it("menolak byte berlebih dan panjang yang melewati ujung", () => {
    const sah = der.sequence(der.integer(1));
    expect(() => bacaDer(Buffer.concat([sah, Buffer.from([0])]))).toThrow();
    expect(() => bacaDer(sah.subarray(0, sah.length - 1))).toThrow();
    expect(() => bacaDer(Buffer.from([0x30, 0x84, 0xff, 0xff, 0xff, 0xff]))).toThrow();
  });

  it("PEM ↔ DER", () => {
    const byte = der.sequence(der.utf8("ZATCA"));
    expect(pemKeDer(derKePem(byte, "CERTIFICATE REQUEST")).equals(byte)).toBe(true);
  });
});

describe("kunci penanda", () => {
  it("kunci baru selalu secp256k1 dan tiap kali berbeda", () => {
    const a = kunciPrivat(buatKunciPrivatPem());
    expect(a.asymmetricKeyDetails?.namedCurve).toBe("secp256k1");
    expect(spkiDari(a).equals(spkiDari(kunciPrivat(buatKunciPrivatPem())))).toBe(false);
  });

  it("kunci kurva lain ditolak, bukan dipakai diam-diam", async () => {
    const { generateKeyPairSync } = await import("node:crypto");
    const p256 = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ type: "pkcs8", format: "pem" }) as string;
    expect(() => kunciPrivat(p256)).toThrow();
  });

  it("tanda tangan sah hanya untuk data dan kunci yang sama", () => {
    const k = kunciPrivat(kunciUnit);
    const data = Buffer.from("faktur");
    const t = tandaTangani(data, k);
    expect(tandaSah(data, t, spkiDari(k))).toBe(true);
    expect(tandaSah(Buffer.from("faktuR"), t, spkiDari(k))).toBe(false);
    expect(tandaSah(data, t, spkiDari(kunciPrivat(kunciCa)))).toBe(false);
  });
});

describe("CSR", () => {
  it("tanda tangan-diri CSR sah atas kunci publik yang dibawanya", () => {
    const akar = bacaDer(csr.der);
    const [info, , nilaiTanda] = akar.anak;
    const { spki } = bacaCsr(csr.pem);
    expect(spki.equals(spkiDari(kunciPrivat(kunciUnit)))).toBe(true);
    expect(tandaSah(info.utuh, nilaiTanda.isi.subarray(1), spki)).toBe(true);
  });

  it("memuat templat sertifikat lingkungannya dan data unit di SAN", () => {
    const teks = csr.der.toString("latin1");
    expect(teks).toContain(TEMPLAT_SERTIFIKAT.sandbox);
    for (const bagian of [ISI_CSR.serial, ISI_CSR.nomorVat, "0100", ISI_CSR.bidangUsaha]) expect(teks).toContain(bagian);
    expect(csr.der.includes(Buffer.from(ISI_CSR.namaWajibPajak, "utf8"))).toBe(true);
    const produksi = buatCsr({ ...ISI_CSR, lingkungan: "production" }, kunciUnit).der.toString("latin1");
    expect(produksi).toContain(TEMPLAT_SERTIFIKAT.production);
    expect(produksi).not.toContain(TEMPLAT_SERTIFIKAT.sandbox);
  });

  it("nilai untuk API = base64 dari teks PEM", () => {
    expect(Buffer.from(csr.untukApi, "base64").toString("utf8")).toBe(csr.pem);
    expect(csr.pem).toMatch(/^-----BEGIN CERTIFICATE REQUEST-----\n[\s\S]+\n-----END CERTIFICATE REQUEST-----$/);
  });

  it("menolak isian yang akan ditolak ZATCA", () => {
    expect(salahCsr({ ...ISI_CSR, nomorVat: "299999999900003" })).not.toEqual([]);
    expect(salahCsr({ ...ISI_CSR, nomorVat: "39999999990000" })).not.toEqual([]);
    expect(salahCsr({ ...ISI_CSR, serial: "TeraKasir" })).not.toEqual([]);
    expect(salahCsr({ ...ISI_CSR, bidangUsaha: "  " })).not.toEqual([]);
    // angka ke-11 = 1 → grup VAT: nama cabang wajib TIN 10 angka
    expect(salahCsr({ ...ISI_CSR, nomorVat: "399999999910003" })).not.toEqual([]);
    expect(salahCsr({ ...ISI_CSR, nomorVat: "399999999910003", cabang: "3999999999" })).toEqual([]);
    expect(() => buatCsr({ ...ISI_CSR, nomorVat: "1" }, kunciUnit)).toThrow(/CSR tidak sah/);
  });
});

describe("sertifikat penanda", () => {
  it("terbaca sama dari token dua-lapis, base64 DER, dan PEM", () => {
    const pem = derKePem(sertifikat.der, "CERTIFICATE");
    for (const bentuk of [sertifikat.badan, pem]) {
      const s = bacaSertifikat(bentuk);
      expect(s.badan).toBe(sertifikat.badan);
      expect(s.seri).toBe(sertifikat.seri);
    }
  });

  it("penerbit ditulis urutan RFC 2253, seri desimal, kunci = kunci unit", () => {
    expect(sertifikat.penerbit).toBe("CN=TSZEINVOICE-SubCA-1, DC=extgazt, DC=gov, DC=local");
    expect(sertifikat.seri).toMatch(/^[1-9]\d*$/);
    expect(BigInt(sertifikat.seri)).toBe(BigInt(`0x${new X509Certificate(sertifikat.der).serialNumber}`));
    expect(sertifikat.spki.equals(spkiDari(kunciPrivat(kunciUnit)))).toBe(true);
  });

  it("byte tanda tangan sertifikat (QR tag 9) memang tanda tangan penerbit atas TBS", () => {
    const tbs = bacaDer(sertifikat.der).anak[0].utuh;
    expect(tandaSah(tbs, sertifikat.tandaTangan, spkiDari(kunciPrivat(kunciCa)))).toBe(true);
  });

  it("sertifikat berkunci bukan secp256k1 ditolak", async () => {
    const { generateKeyPairSync } = await import("node:crypto");
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    // CSR minimal berkunci P-256: penerbit uji tetap menerbitkannya, pembaca harus menolak.
    const csrP256 = derKePem(
      der.sequence(der.sequence(der.integer(0), bacaCsr(csr.pem).subjek, publicKey.export({ type: "spki", format: "der" }))),
      "CERTIFICATE REQUEST",
    );
    const p256 = terbitkanSertifikatUji({ csrPem: csrP256, kunciPenerbitPem: kunciCa });
    expect(new X509Certificate(p256.der).publicKey.asymmetricKeyDetails?.namedCurve).toBe("prime256v1");
    expect(() => bacaSertifikat(p256.token)).toThrow(/secp256k1/);
    expect(() => bacaSertifikat("bukan sertifikat")).toThrow();
    expect(() => bacaSertifikat(der.sequence(der.integer(1)).toString("base64"))).toThrow();
  });
});

describe("uang dokumen — halalah bilangan bulat", () => {
  it("contoh dasar: baris − potongan + service, VAT 15% dibulatkan sekali", () => {
    const t = hitungTotal(isi());
    expect(t).toMatchObject({ jumlahBaris: 3900, potongan: 375, biaya: 200, kenaPajak: 3725, vat: 559, total: 4284 });
    expect(t.baris.map((b) => b.vat)).toEqual([563, 23]);
  });

  it("angka yang menggelincirkan pecahan biner tetap tepat", () => {
    // 0.1 + 0.2, 1.005, 0.29 × 100 = 28.999… — tak boleh ada halalah yang hilang
    const t = hitungTotal({
      baris: [
        { nama: "a", qty: 1, hargaSatuan: 0.1, jumlah: 0.1 },
        { nama: "b", qty: 1, hargaSatuan: 0.2, jumlah: 0.2 },
        { nama: "c", qty: 1, hargaSatuan: 0.29, jumlah: 0.29 },
        { nama: "d", qty: 1, hargaSatuan: 4.35, jumlah: 4.35 },
      ],
      potongan: 0,
      biaya: 0,
      tarifVat: 15,
    });
    expect(t.jumlahBaris).toBe(494);
    expect(t.vat).toBe(74);
    expect(t.total).toBe(568);
  });

  it("jumlah yang tertulis saling menutup: total = kena pajak + VAT, sampai halalah", () => {
    for (const [harga, qty, potongan, biaya] of [
      [0.01, 1, 0, 0],
      [19.99, 7, 13.37, 0],
      [333.33, 3, 0, 49.99],
      [1234.56, 9, 1000, 0.01],
    ]) {
      const jumlah = Math.round(harga * qty * 100) / 100;
      const d = tanda(isi({ baris: [{ nama: "x", qty, hargaSatuan: harga, jumlah }], potongan, biaya }));
      const h = periksaDokumen(d.xml);
      expect(h.salah).toEqual([]);
      const sen = (s?: string) => Math.round(Number(s) * 100);
      expect(sen(h.isi.total)).toBe(sen(h.isi.kenaPajak) + sen(h.isi.vat));
    }
  });

  it("dua desimal selalu persis dua angka", () => {
    expect([0, 5, 50, 100, 123456, -7].map(duaDesimal)).toEqual(["0.00", "0.05", "0.50", "1.00", "1234.56", "-0.07"]);
  });

  it("VAT yang diputuskan kasir dipakai apa adanya, tetapi hanya dalam batas pembulatan", () => {
    const dasar = hitungTotal(isi()).vat / 100; // 5.59
    expect(hitungTotal(isi({ vat: dasar + 0.03 })).vat).toBe(562);
    expect(salahDokumen(isi({ vat: dasar + TOLERANSI_VAT / 100 }))).toEqual([]);
    expect(salahDokumen(isi({ vat: dasar + (TOLERANSI_VAT + 1) / 100 }))).toContain("VAT dokumen tidak sesuai tarifnya");
    expect(salahDokumen(isi({ vat: 0 }))).toContain("VAT dokumen tidak sesuai tarifnya");
    expect(salahDokumen(isi({ vat: -0.01 }))).toContain("VAT dokumen tidak sesuai tarifnya");
  });
});

describe("dokumen yang tak boleh terbit", () => {
  const kasus: [string, Partial<IsiDokumen>][] = [
    ["tanpa baris", { baris: [] }],
    ["qty nol", { baris: [{ nama: "x", qty: 0, hargaSatuan: 1, jumlah: 0 }] }],
    ["qty × harga ≠ jumlah", { baris: [{ nama: "x", qty: 2, hargaSatuan: 10, jumlah: 25 }] }],
    ["harga negatif", { baris: [{ nama: "x", qty: 1, hargaSatuan: -1, jumlah: -1 }] }],
    ["nama baris kosong", { baris: [{ nama: " \n ", qty: 1, hargaSatuan: 1, jumlah: 1 }] }],
    ["potongan melebihi baris", { potongan: 100, biaya: 0 }],
    ["potongan negatif", { potongan: -1 }],
    ["tarif nol", { tarifVat: 0 }],
    ["ICV nol", { icv: 0 }],
    ["ICV pecahan", { icv: 1.5 }],
    ["PIH bukan hash", { pih: "abc" }],
    ["UUID salah", { uuid: "8E6000CF" }],
    ["tanggal salah bentuk", { tanggal: "12/12/2026" }],
    ["jam tanpa detik", { jam: "14:40" }],
    ["nomor kosong", { nomor: "  " }],
    ["VAT penjual salah", { penjual: { ...PENJUAL, nomorVat: "123456789012345" } }],
    ["kode pos salah", { penjual: { ...PENJUAL, alamat: { ...PENJUAL.alamat, kodePos: "1234" } } }],
    ["nomor bangunan salah", { penjual: { ...PENJUAL, alamat: { ...PENJUAL.alamat, noBangunan: "12" } } }],
    ["nota kredit tanpa faktur asal", { jenis: "nota_kredit" }],
    ["nota debit tanpa alasan", { jenis: "nota_debit", acuan: { nomor: "INV-0001", alasan: " " } }],
  ];
  it.each(kasus)("%s", (_nama, ubah) => {
    expect(salahDokumen(isi(ubah))).not.toEqual([]);
    expect(() => susunDokumen(isi(ubah))).toThrow(/Dokumen ZATCA tidak sah/);
  });
});

describe("badan dokumen", () => {
  it("teks pengguna tak bisa menyisipkan elemen", () => {
    const d = tanda(
      isi({
        nomor: 'INV-1</cbc:ID><cbc:ID>PALSU',
        baris: [{ nama: 'Teh "manis" <b>&amp;</b> ]]>', qty: 1, hargaSatuan: 5, jumlah: 5 }],
        potongan: 0,
        biaya: 0,
      }),
    );
    const h = periksaDokumen(d.xml);
    expect(h.salah).toEqual([]);
    expect(h.isi.nomor).toBe('INV-1</cbc:ID><cbc:ID>PALSU');
    expect(h.isi.jumlahBaris).toBe(1);
    expect(d.xml).not.toContain("<b>");
  });

  it("karakter kendali dibuang, baris baru jadi spasi", () => {
    expect(teksBersih("a\u0000b\u0007c\r\nd\te")).toBe("abc d e");
    const d = tanda(isi({ baris: [{ nama: "Kop\u0001i\nsusu", qty: 1, hargaSatuan: 5, jumlah: 5 }], potongan: 0, biaya: 0 }));
    expect(() => uraiXml(d.xml)).not.toThrow();
    expect(d.xml).toContain("Kopi susu");
  });

  it("jenis dokumen: 388 / 381 / 383, selalu faktur sederhana", () => {
    const acuan = { nomor: "INV-0001", alasan: "Refund" };
    const kode = (i: IsiDokumen) => periksaDokumen(tanda(i).xml).isi;
    expect(kode(isi())).toMatchObject({ jenis: "388", kodeTransaksi: "0200000" });
    expect(kode(isi({ jenis: "nota_kredit", acuan }))).toMatchObject({ jenis: "381", kodeTransaksi: "0200000", acuan: "INV-0001", alasan: "Refund" });
    expect(kode(isi({ jenis: "nota_debit", acuan }))).toMatchObject({ jenis: "383", acuan: "INV-0001" });
    // faktur biasa tak membawa rujukan
    expect(tanda(isi()).xml).not.toContain("BillingReference");
  });

  it("service nol tak menulis biaya; diskon nol tak menulis potongan", () => {
    const polos = tanda(isi({ potongan: 0, biaya: 0 })).xml;
    expect(polos).not.toContain("AllowanceCharge");
    expect(polos).not.toContain("ChargeTotalAmount");
    const penuh = tanda(isi()).xml;
    expect(penuh.match(/<cac:AllowanceCharge>/g)).toHaveLength(2);
    expect(penuh).toContain("ChargeTotalAmount");
  });
});

describe("tanda tangan, hash, dan QR", () => {
  const d = tanda(isi());
  const h = periksaDokumen(d.xml);

  it("dokumen bertanda lolos pemeriksa yang berdiri sendiri", () => {
    expect(h.salah).toEqual([]);
    expect(h.sah).toBe(true);
    expect(h.isi).toMatchObject({
      nomor: "INV-0001",
      uuid: "8e6000cf-1a98-4174-b3e7-b5d5954bc10d",
      icv: "1",
      pih: PIH_AWAL,
      namaPenjual: PENJUAL.nama,
      nomorVat: PENJUAL.nomorVat,
      kenaPajak: "37.25",
      vat: "5.59",
      total: "42.84",
      jumlahBaris: 2,
    });
  });

  it("hash = SHA-256 badan tanpa blok tanda tangan — dihitung dua jalan, hasilnya sama", () => {
    const badan = susunDokumen(isi()).badan;
    expect(d.hash).toBe(hashBadan(badan).toString("base64"));
    expect(d.hash).toBe(createHash("sha256").update(badan, "utf8").digest("base64"));
    expect(hashDokumen(d.xml)).toBe(d.hash);
    expect(h.hash).toBe(d.hash);
  });

  it("menandatangani dua kali tidak mengubah hash (isi sama → hash sama)", () => {
    const lagi = tanda(isi());
    expect(lagi.hash).toBe(d.hash);
    // ECDSA acak: tanda tangannya berbeda, dan keduanya sah
    expect(periksaDokumen(lagi.xml).sah).toBe(true);
  });

  it("QR membawa sembilan tag yang sama dengan isi dokumen", () => {
    const qr = uraiQr(d.qr);
    expect([...qr.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(qr.get(1)?.toString("utf8")).toBe(PENJUAL.nama);
    expect(qr.get(2)?.toString()).toBe(PENJUAL.nomorVat);
    expect(qr.get(3)?.toString()).toBe("2026-12-12T14:40:40");
    expect(qr.get(4)?.toString()).toBe("42.84");
    expect(qr.get(5)?.toString()).toBe("5.59");
    expect(qr.get(6)?.toString()).toBe(d.hash);
    expect(qr.get(8)?.equals(sertifikat.spki)).toBe(true);
    expect(qr.get(9)?.equals(sertifikat.tandaTangan)).toBe(true);
    // tag 7 = tanda tangan atas BYTE hash, sah dengan kunci di tag 8
    expect(tandaSah(Buffer.from(d.hash, "base64"), Buffer.from(qr.get(7)!.toString(), "base64"), qr.get(8)!)).toBe(true);
  });

  it("QR: panjang nilai satu byte — nilai kepanjangan ditolak, bukan dipotong", () => {
    expect(() => susunQr(["x".repeat(256)])).toThrow(/255/);
    expect(uraiQr(susunQr(["x".repeat(255)])).get(1)?.length).toBe(255);
    expect(() => uraiQr(Buffer.from([1, 5, 65]).toString("base64"))).toThrow();
    // nama Arab dihitung dalam BYTE, bukan huruf
    expect(() => susunQr(["م".repeat(128)])).toThrow();
  });

  it("kunci yang bukan pasangan sertifikat ditolak sebelum menandatangani", () => {
    expect(() => tanda(isi(), buatKunciPrivatPem())).toThrow(/tidak cocok/);
  });
});

describe("dokumen yang diubah sesudah ditandatangani ketahuan", () => {
  const d = tanda(isi());
  const ubah = (dari: string | RegExp, jadi: string) => {
    const xml = d.xml.replace(dari, jadi);
    expect(xml).not.toBe(d.xml);
    return periksaDokumen(xml);
  };

  it("total diubah", () => {
    const h = ubah("<cbc:TaxInclusiveAmount currencyID=\"SAR\">42.84<", "<cbc:TaxInclusiveAmount currencyID=\"SAR\">2.84<");
    expect(h.sah).toBe(false);
    expect(h.salah).toContain("Hash faktur tidak cocok dengan isinya");
  });

  it("nama barang diubah", () => {
    expect(ubah("Kabsa", "Kabsah").salah).toContain("Hash faktur tidak cocok dengan isinya");
  });

  it("spasi antarelemen diubah — hash ikut berubah (C14N mempertahankan spasi)", () => {
    expect(ubah("<cbc:ID>INV-0001</cbc:ID>\n", "<cbc:ID>INV-0001</cbc:ID>\n ").salah).toContain("Hash faktur tidak cocok dengan isinya");
  });

  it("ICV atau PIH diubah — rantai tak bisa digeser diam-diam", () => {
    expect(ubah("<cbc:UUID>1</cbc:UUID>", "<cbc:UUID>2</cbc:UUID>").sah).toBe(false);
    expect(ubah(PIH_AWAL, d.hash).sah).toBe(false);
  });

  it("hash DAN digestnya diganti bersama — tanda tangannya yang gagal", () => {
    const palsu = d.xml.replace("42.84<", "2.84<");
    const hashBaru = hashDokumen(palsu);
    const h = periksaDokumen(palsu.replace(d.hash, hashBaru).replace(d.hash, hashBaru));
    expect(h.salah).toContain("Tanda tangan tidak sah untuk hash faktur ini");
  });

  it("QR diganti dengan QR dokumen lain", () => {
    const lain = tanda(isi({ nomor: "INV-0002", uuid: "8e6000cf-1a98-4174-b3e7-b5d5954bc10e" }));
    const h = ubah(d.qr, lain.qr);
    expect(h.sah).toBe(false);
    expect(h.salah.some((s) => s.startsWith("QR tag"))).toBe(true);
  });

  it("waktu tanda di SignedProperties diubah", () => {
    expect(ubah("2026-12-12T11:40:41Z", "2026-12-13T11:40:41Z").salah).toContain("Digest SignedProperties tidak cocok");
  });

  it("sertifikat diganti milik unit lain", () => {
    const kunciLain = buatKunciPrivatPem();
    const sertLain = bacaSertifikat(terbitkanSertifikatUji({ csrPem: buatCsr(ISI_CSR, kunciLain).pem, kunciPenerbitPem: kunciCa }).token);
    const h = ubah(sertifikat.badan, sertLain.badan);
    expect(h.sah).toBe(false);
    expect(h.salah).toContain("Tanda tangan tidak sah untuk hash faktur ini");
  });
});

describe("pemeriksa menolak XML yang berbahaya atau rusak", () => {
  it.each([
    ["DOCTYPE", '<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'],
    ["entitas tak dikenal", "<a>&xxe;</a>"],
    ["CDATA", "<a><![CDATA[x]]></a>"],
    ["komentar", "<a><!-- x --></a>"],
    ["instruksi pemrosesan di badan", "<a><?php x ?></a>"],
    ["tag tak ditutup", "<a><b></a>"],
    ["dua akar", "<a></a><b></b>"],
    ["awalan tanpa namespace", "<x:a></x:a>"],
  ])("%s", (_nama, xml) => {
    expect(periksaDokumen(xml).sah).toBe(false);
  });
});

describe("rantai dokumen satu unit", () => {
  it("PIH dokumen berikut = hash dokumen sebelumnya; ICV naik satu", () => {
    let pih = PIH_AWAL;
    const hashSebelum: string[] = [];
    for (let n = 1; n <= 4; n++) {
      const d = tanda(isi({ icv: n, pih, nomor: `INV-${n}`, uuid: `8e6000cf-1a98-4174-b3e7-b5d5954bc1${String(n).padStart(2, "0")}` }));
      const h = periksaDokumen(d.xml);
      expect(h.sah).toBe(true);
      expect(h.isi.icv).toBe(String(n));
      expect(h.isi.pih).toBe(pih);
      hashSebelum.push(d.hash);
      pih = d.hash;
    }
    expect(new Set(hashSebelum).size).toBe(4);
  });

  it("PIH awal = base64 dari heksa SHA-256 atas \"0\"", () => {
    expect(PIH_AWAL).toBe(Buffer.from(createHash("sha256").update("0").digest("hex")).toString("base64"));
  });
});
