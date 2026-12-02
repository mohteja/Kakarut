import { expect, test } from "@playwright/test";
import { BASE, masukLewatSesi, OWNER_EMAIL, OWNER_PASS, sesiApi } from "./util";

/**
 * LAPORAN PEMILIK 2026-12-02: "menambahkan karyawan di tempat penyimpanan
 * gagal" — 400 "Ada akun yang bukan anggota aktif perusahaan". Modal Petugas
 * mengirim ulang SELURUH daftar lama, termasuk karyawan yang sudah keluar
 * (tak tampil di modal, jadi tak bisa dihapus dari sana); server — benar —
 * menolak orang yang sudah keluar. Modal kini hanya membawa petugas aktif dan
 * menyebut bahwa yang basi akan dibersihkan.
 */
test("petugas opname: rak berisi petugas yang sudah keluar tetap bisa ditambah orang aktif", async ({
  page,
  request,
}) => {
  const { token } = await sesiApi(request, OWNER_EMAIL, OWNER_PASS);
  const h = { Authorization: `Bearer ${token}` };
  const n = Date.now() % 1_000_000;
  const cabang = ((await (await request.get(`${BASE}/api/cabang`, { headers: h })).json()) as { id: string }[])[0];
  const email = `keluar${n}@basooopa.id`;
  expect(
    (
      await request.post(`${BASE}/api/karyawan`, {
        headers: h,
        data: { nama: `Keluar ${n}`, email, password: `PwKeluar${n}!`, role: "cashier", branch_id: cabang.id },
      })
    ).ok(),
    "premis: karyawan uji dibuat",
  ).toBeTruthy();
  const karyawan = (await (await request.get(`${BASE}/api/karyawan`, { headers: h })).json()) as {
    user_id: string;
    email: string;
    role: string;
  }[];
  const uKeluar = karyawan.find((k) => k.email === email)!.user_id;
  const uOwner = karyawan.find((k) => k.role === "owner")!.user_id;
  const namaRak = `Rak Basi ${n}`;
  const rak = (await (
    await request.post(`${BASE}/api/penyimpanan`, { headers: h, data: { nama: namaRak, branch_id: cabang.id } })
  ).json()) as { id: string };
  await request.put(`${BASE}/api/penyimpanan/${rak.id}/petugas`, { headers: h, data: { user_ids: [uKeluar] } });
  // … lalu dia keluar.
  await request.patch(`${BASE}/api/karyawan/${uKeluar}`, { headers: h, data: { arsip: true } });

  try {
    await masukLewatSesi(page, request, OWNER_EMAIL, OWNER_PASS);
    await page.goto("/pengaturan/penyimpanan");
    const baris = page.locator("tr").filter({ hasText: namaRak });
    await baris.getByRole("button", { name: "Petugas", exact: true }).click();
    await expect(page.getByTestId("petugas-basi")).toContainText(`Keluar ${n}`);
    await page.locator("label").filter({ hasText: "Owner" }).first().locator("input").check();
    await page.getByRole("button", { name: "Simpan Petugas" }).click();
    await expect(page.getByRole("button", { name: "Simpan Petugas" })).toHaveCount(0);

    const daftar = (await (await request.get(`${BASE}/api/penyimpanan`, { headers: h })).json()) as {
      id: string;
      petugas: { user_id: string }[];
    }[];
    const petugas = daftar.find((t) => t.id === rak.id)!.petugas.map((p) => p.user_id);
    expect(petugas).toEqual([uOwner]);
  } finally {
    // Rapikan: rak uji dinonaktifkan (tempat penyimpanan tak punya hapus).
    await request.patch(`${BASE}/api/penyimpanan/${rak.id}`, { headers: h, data: { is_active: false } });
  }
});
