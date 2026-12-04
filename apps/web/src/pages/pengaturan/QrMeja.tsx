import { useCabangData } from "../../context/BranchContext";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { api } from "../../lib/api";
import { Modal, ErrorText, btnSecondary } from "../../components/ui";
import type { MejaDto, TokenMejaQrDto } from "@kakarut/shared";

export function QrMeja({
  meja,

  tutup,
}: {
  meja: MejaDto;

  tutup: () => void;
}) {
  const [qr, setQr] = useState(""),
    [link, setLink] = useState(""),
    [error, setError] = useState<unknown>();
  const { query: branchQuery } = useCabangData();
  const path = `/pesan-meja-staf/qr/${meja.id}${branchQuery}`;
  useEffect(() => {
    let active = true;
    async function muat() {
      const { token } = await api<TokenMejaQrDto>(path, { method: "POST" });
      const url = location.origin + "/pesan-meja#" + token;
      const png = await QRCode.toDataURL(url, { width: 600, margin: 4 });
      if (active) {
        setLink(url);
        setQr(png);
      }
    }
    muat().catch((e) => {
      if (active) setError(e);
    });
    return () => {
      active = false;
    };
  }, [path]);
  async function matikan() {
    if (
      !confirm("Nonaktifkan QR " + meja.nama + "? Kode yang sudah dicetak akan berhenti berlaku.")
    )
      return;
    try {
      await api(path, { method: "DELETE" });
      tutup();
    } catch (e) {
      setError(e);
    }
  }
  return (
    <Modal open onClose={tutup} title={"QR pesanan · " + meja.nama}>
      <ErrorText error={error} />
      {qr ? (
        <div className="grid justify-items-center gap-3 text-center">
          <img width="248" height="248" src={qr} alt={"QR untuk memesan dari " + meja.nama} />
          <p>
            Pelanggan memindai kode ini untuk memesan. Kasir menerima pesanannya di Papan Pesanan
            Masuk.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <a className={btnSecondary} href={qr} download={"QR pesanan " + meja.nama + ".png"}>
              Unduh QR
            </a>
            <a className={btnSecondary} href={link} target="_blank" rel="noreferrer">
              Buka menu tamu
            </a>
          </div>
          <button onClick={matikan} className="text-sm text-red-700">
            Nonaktifkan QR
          </button>
        </div>
      ) : (
        !error && <p>Membuat QR…</p>
      )}
    </Modal>
  );
}
