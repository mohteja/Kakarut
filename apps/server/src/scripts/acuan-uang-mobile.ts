/**
 * Hasilkan fikstur acuan untuk uji cermin di `kakarut-mobile`.
 *
 * Dart tak bisa mengimpor `@kakarut/shared`, jadi fungsi uang di repo mobile
 * memang salinan: `hitungPb1`, `tarifPb1Struk`, `hitungUangSetelahRefund`,
 * dan — sejak edisi Arab Saudi — `bulatUang`, `persenUang`,
 * `batasDiskonRupiah`. Yang membuat salinan itu bisa dipercaya bukan
 * pembacaan berulang, melainkan JAWABANNYA diadu dengan yang asli.
 *
 * Berkas keluarannya — `test/fikstur/uang-acuan-server.txt` di repo mobile —
 * DIHASILKAN dari implementasi di sini, bukan diketik ulang. Jalankan skrip ini
 * lalu tempatkan keluarannya di sana setiap kali salah satu rumus berubah:
 *
 *     npm run --silent acuan:uang-mobile -w @kakarut/server > \
 *       ../kakarut-mobile/test/fikstur/uang-acuan-server.txt
 *
 * Yang ditemukan lewat adu ini: lembar pembayaran mobile menghitung
 * `net × tarif ÷ 100`, sedangkan di sini `net × (tarif ÷ 100)` — terukur
 * berbeda satu rupiah pada net Rp 25.000 tarif 1,13% (Rp 282 vs Rp 283).
 */
import {
  batasDiskonRupiah,
  bulatUang,
  hitungPb1,
  hitungUangSetelahRefund,
  persenUang,
  tarifPb1Struk,
} from "@kakarut/shared";

const keluar: string[] = [];

for (const sub of [0, 1, 7, 33, 99, 100, 333, 1_234, 9_999, 12_345, 99_999, 1_000_000, 7_777_777]) {
  for (const rate of [0, 1, 2.5, 5, 7.5, 10, 11, 11.5, 12.34, 33.33, 50, 99.99, 100]) {
    keluar.push(`pb1|${sub}|${rate}|${hitungPb1(sub, rate)}`);
  }
}

for (const sub of [1_000, 12_345, 99_999, 333_333]) {
  for (const dis of [0, 1, 500, 1_234]) {
    for (const rate of [0, 5, 10, 11, 12.34, 33.33]) {
      const pb1 = hitungPb1(sub - dis, rate);
      keluar.push(`tarif|${sub}|${dis}|${pb1}|${tarifPb1Struk(sub, dis, pb1) ?? "null"}`);
    }
  }
}

for (const h of [1_000, 3_333, 12_500]) {
  for (const qty of [1, 3, 7]) {
    for (const ref of [0, 1, 3, 7]) {
      if (ref > qty) continue;
      for (const dAsal of [0, 1, 999, 5_000]) {
        for (const pAsal of [0, 1, 777, 12_345]) {
          const r = hitungUangSetelahRefund(
            [{ hargaSatuan: h, qty, qtyRefund: ref }],
            { subtotal: h * qty, diskon: dAsal, pb1: pAsal },
          );
          keluar.push(
            `refund|${h}|${qty}|${ref}|${dAsal}|${pAsal}|${r.subtotal}|${r.diskon}|${r.pb1}|${r.total}`,
          );
        }
      }
    }
  }
}

/*
 * ── MATA UANG BERPECAHAN (riyal, pecahan 2) ─────────────────────────────────
 *
 * DITAMBAHKAN DI UJUNG, dengan awalan sendiri (`…p|`): baris rupiah di atas
 * tak bergeser satu pun, jadi berkas lama tetap awalan persis berkas baru.
 * Angka di sini berpecahan dua desimal dan sengaja memuat titik tengah yang
 * tergelincir di floating point (1,50 × 15% = 0,225 → 0,23, bukan 0,22).
 */
const PECAHAN = 2;
const NILAI_SAR = [0, 0.01, 0.05, 0.1, 1, 1.5, 3.33, 7.77, 9.99, 12.5, 12.35, 17.25, 33.3, 99.99, 100, 123.45, 1_234.56, 99_999.99];
const TARIF_SAR = [0, 1, 2.5, 5, 7.5, 10, 12.34, 15, 33.33, 50, 100];

for (const nilai of [0, 0.004, 0.005, 0.015, 1.005, 1.115, 2.675, 12.345, 12.355, 99.995, 1_234.565]) {
  keluar.push(`bulatp|${PECAHAN}|${nilai}|${bulatUang(nilai, PECAHAN)}`);
}

for (const nilai of NILAI_SAR) {
  for (const persen of TARIF_SAR) {
    keluar.push(`persenp|${PECAHAN}|${nilai}|${persen}|${persenUang(nilai, persen, PECAHAN)}`);
    keluar.push(`pb1p|${PECAHAN}|${nilai}|${persen}|${hitungPb1(nilai, persen, PECAHAN)}`);
    keluar.push(`batasp|${PECAHAN}|${nilai}|${persen}|${batasDiskonRupiah(nilai, persen, PECAHAN)}`);
  }
}

for (const sub of [10, 12.5, 123.45, 999.99, 3_333.33]) {
  for (const dis of [0, 0.5, 1.25, 10]) {
    for (const rate of [0, 5, 15, 12.34]) {
      const net = bulatUang(sub - dis, PECAHAN);
      const pb1 = hitungPb1(net, rate, PECAHAN);
      keluar.push(`tarifp|${PECAHAN}|${sub}|${dis}|${pb1}|${tarifPb1Struk(sub, dis, pb1, PECAHAN) ?? "null"}`);
    }
  }
}

for (const h of [1.5, 12.35, 33.33, 125]) {
  for (const qty of [1, 3, 7]) {
    for (const ref of [0, 1, 3, 7]) {
      if (ref > qty) continue;
      for (const dAsal of [0, 0.01, 1.25, 9.99]) {
        for (const pAsal of [0, 0.01, 5.63, 123.45]) {
          const subAsal = bulatUang(h * qty, PECAHAN);
          const r = hitungUangSetelahRefund(
            [{ hargaSatuan: h, qty, qtyRefund: ref }],
            { subtotal: subAsal, diskon: dAsal, pb1: pAsal },
            PECAHAN,
          );
          keluar.push(
            `refundp|${PECAHAN}|${h}|${qty}|${ref}|${subAsal}|${dAsal}|${pAsal}|${r.subtotal}|${r.diskon}|${r.pb1}|${r.total}`,
          );
        }
      }
    }
  }
}

console.log(keluar.join("\n"));
