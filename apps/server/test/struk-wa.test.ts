import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { barisAcuanStrukWa } from "../src/scripts/acuan-struk-wa-mobile";
import {
  nomorWaInternasional,
  strukWaDariReceipt,
  tautanWa,
  teksStrukWa,
  type ReceiptData,
} from "@kakarut/shared";

const receipt: ReceiptData = {
  companyNama: "Basooopa",
  alamat: "Jl. Mawar 1",
  telepon: "0211234",
  showAlamat: false,
  branchNama: "Cabang Pusat",
  nomor: "INV-1",
  waktu: "11/12 14.30",
  isDineIn: false,
  mejaLabel: null,
  customerNama: "Sari",
  customerWa: "081234567890",
  items: [{ nama: "Bakso", qty: 2, hargaSatuan: 25000, lineTotal: 50000 }],
  subtotal: 50000,
  diskon: 0,
  pb1Amount: 0,
  total: 50000,
  metodeBayar: "qris",
  pembayaran: [{ metode: "qris", nominal: 50000 }],
  kasir: "Ani",
};

describe("struk WhatsApp", () => {
  it("alamat ikut setelan struk: tak tampil bila showAlamat mati", () => {
    const teks = teksStrukWa(strukWaDariReceipt(receipt));
    expect(teks).not.toContain("Jl. Mawar");
    expect(teksStrukWa(strukWaDariReceipt({ ...receipt, showAlamat: true }))).toContain("Jl. Mawar 1\nTelp: 0211234");
  });

  it("cabang tak berlipat 'Cabang Cabang'", () => {
    expect(teksStrukWa(strukWaDariReceipt(receipt))).toContain("\nCabang Pusat\n");
  });

  it("nomor WA pembeli tak pernah ikut di teks (privasi, sama dengan struk cetak)", () => {
    expect(teksStrukWa(strukWaDariReceipt(receipt))).not.toContain("1234567890");
  });

  it("isi pokok: nomor nota, item, total, metode, kasir", () => {
    const teks = teksStrukWa(strukWaDariReceipt(receipt));
    expect(teks).toContain("Struk *INV-1*");
    expect(teks).toContain("11/12 14.30 · Bawa pulang");
    expect(teks).toContain("Atas nama: Sari");
    expect(teks).toContain("2x Bakso = Rp50.000\n   @ Rp25.000");
    expect(teks).toContain("*TOTAL: Rp50.000*");
    expect(teks).toContain("Bayar: QRIS");
    expect(teks).not.toContain("Kembali");
    expect(teks.endsWith("Kasir: Ani\nTerima kasih!")).toBe(true);
  });

  it("nomor internasional: 0… / 8… / +62… → 62…, di luar 9–15 angka → null", () => {
    expect(nomorWaInternasional("0812-3456-7890")).toBe("6281234567890");
    expect(nomorWaInternasional("812345678")).toBe("62812345678");
    expect(nomorWaInternasional("+62 812 3456 7890")).toBe("6281234567890");
    expect(nomorWaInternasional("12345")).toBeNull();
    expect(nomorWaInternasional("")).toBeNull();
    expect(nomorWaInternasional(null)).toBeNull();
    expect(nomorWaInternasional("6281234567890123456")).toBeNull();
  });

  it("tautan wa.me menyandikan teks; tanpa nomor WhatsApp meminta pilih kontak", () => {
    expect(tautanWa("628123", "a b\n*c*")).toBe("https://wa.me/628123?text=a%20b%0A*c*");
    expect(tautanWa(null, "x")).toBe("https://wa.me/?text=x");
  });

  // Lengan lintas-repo: di CI repo ini kakarut-mobile tak di-checkout → lewati.
  const fikstur = fileURLToPath(new URL("../../../../kakarut-mobile/test/fikstur/struk-wa-acuan.jsonl", import.meta.url));
  it.skipIf(!existsSync(fikstur))("fikstur cermin di kakarut-mobile segar (jalankan acuan:struk-wa-mobile)", () => {
    expect(readFileSync(fikstur, "utf8")).toBe(barisAcuanStrukWa());
  });
});
