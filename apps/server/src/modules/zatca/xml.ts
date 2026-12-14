/**
 * Pelolos aksara XML untuk mesin fiskal — SATU rumah bagi penyusun, penanda
 * tangan, dan pemeriksa.
 *
 * Ini BUKAN `lolosHtml` dari @kakarut/shared, dan tidak boleh diganti
 * dengannya: hash faktur dihitung atas Canonical XML, yang menetapkan persis
 * aksara mana yang dilolos. Di teks: `&`, `<`, `>`, dan CR. Di nilai atribut:
 * `&`, `<`, `"`, TAB, LF, CR. Kutip di dalam TEKS dibiarkan apa adanya —
 * meloloskannya (seperti HTML) mengubah hash dan membuat faktur ditolak.
 */
export const lolosTeksXml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#xD;");

export const lolosAtrXml = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#x9;")
    .replace(/\n/g, "&#xA;")
    .replace(/\r/g, "&#xD;");
