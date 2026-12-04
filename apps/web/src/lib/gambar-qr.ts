export async function kanvasBerkas(file: File, maks: number) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw new Error("Pilih gambar PNG, JPEG, atau WebP maksimal 10 MB.");
  const gambar = await createImageBitmap(file);
  try {
    const faktor = Math.min(1, maks / Math.max(gambar.width, gambar.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(gambar.width * faktor));
    canvas.height = Math.max(1, Math.round(gambar.height * faktor));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(gambar, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    gambar.close();
  }
}
export async function bacaQr(file: File) {
  const canvas = await kanvasBerkas(file, 1500);
  const { width, height } = canvas;
  const data = canvas.getContext("2d")!.getImageData(0, 0, width, height);
  const hasil = (await import("jsqr")).default(data.data, width, height);
  if (!hasil)
    throw new Error(
      "QR tidak terbaca. Pilih gambar asli dari aplikasi merchant.",
    );
  return hasil.data;
}
export async function fotoBukti(file: File) {
  for (const ukuran of [1200, 960, 720, 560]) {
    const png = (await kanvasBerkas(file, ukuran))
      .toDataURL("image/png")
      .split(",")[1];
    if (png.length <= 1_200_000) return png;
  }
  throw new Error(
    "Gambar terlalu besar. Potong bagian di luar bukti transaksi.",
  );
}
