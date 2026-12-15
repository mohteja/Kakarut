/**
 * PITA LINGKUNGAN — penanda server UJI (mis. STAGING).
 *
 * Satu kode dipakai banyak tujuan deploy (`production`, `production-saudi`,
 * `staging`). Server yang env `LABEL_LINGKUNGAN`-nya terisi menyuntik
 * `<meta name="kakarut-lingkungan">` ke shell HTML; komponen ini membacanya
 * dan memasang pita kecil di atas layar supaya penguji tak pernah mengira
 * sedang bekerja di data sungguhan. Production (label kosong) tak menampilkan
 * apa pun.
 *
 * `pointer-events-none`: pita tak boleh menghalangi ketukan — layar kasir
 * memakai seluruh lebar layar.
 */
export function bacaLabelLingkungan(doc: Pick<Document, "querySelector"> = document): string | null {
  const v = doc.querySelector('meta[name="kakarut-lingkungan"]')?.getAttribute("content")?.trim();
  return v ? v : null;
}

export function PitaLingkungan() {
  const label = typeof document === "undefined" ? null : bacaLabelLingkungan();
  if (!label) return null;
  return (
    <div
      role="status"
      data-testid="pita-lingkungan"
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] flex justify-center"
    >
      <span className="rounded-b-md bg-amber-500/90 px-3 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white shadow">
        {label} · bukan data asli
      </span>
    </div>
  );
}
