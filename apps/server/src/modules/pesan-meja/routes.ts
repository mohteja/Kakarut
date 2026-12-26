import { pengaturanStatis, qrAktif } from "../qris-statis/pengaturan";
import { gambarUntukTamu, unggahBukti, tinjauStatis } from "../qris-statis/bukti";
import { setelanCabang, siapkanQris, statusPublik, prosesNotifikasi } from "../qris/service";
import { notifikasiBody } from "../qris/midtrans";
import { pengaturanQris } from "../qris/pengaturan";
import { tolakPermintaanMeja } from "./permintaan";
import { hargaAddon, validasiPilihanAddon, type MenuMejaQr, type TagihanKasirMejaDto } from "@kakarut/shared";
import { and, asc, count, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { siapkanPenjualan, simpanPenjualan } from "../penjualan/service";
import { BATAS_HARGA, BATAS_UANG } from "../../lib/batas-angka";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db, type Db, type Tx } from "../../db/client";
import {
  branches,
  companies,
  meja,
  mejaKosongLogs,
  menuAddonGroups,
  menuAddons,
  menuCategories,
  menus,
  openBillItems,
  openBills,
  pesananMejaQr,
  pembayaranMeja, saleItems, sales,
  shifts,
} from "../../db/schema";
import { zValidator } from "../../lib/validator";
import { requireRole, resolveBranchId, type AppEnv } from "../../middleware/auth";
import { ipKlien, rateLimit } from "../../middleware/rateLimit";
import { PilihanAddonBody, pastikanAddon } from "../menu/addon";
import { loadKatalog } from "../menu/service";
import {
  BATAS_BARIS_BILL,
  barisBaru,
  kunciCabangBill,
  pastikanStokCukup,
  simpanAddonBaris,
} from "../open-bill/routes";

const itemBody = z
  .object({
    menu_id: z.uuid(),
    qty: z.number().int().min(1).max(99),
    harga_dilihat: z.number().nonnegative().max(BATAS_HARGA),
    catatan: z.string().trim().max(200).default(""),
    addons: PilihanAddonBody.default([]),
  })
  .strict()
  .transform(({ harga_dilihat, ...it }) => ({ ...it, harga: harga_dilihat }));
const orderBody = z.object({ ref: z.uuid(), bayar_dulu_dilihat: z.boolean().optional(), bayar: z.enum(["kasir","qris","statis"]).default("kasir"), items: z.array(itemBody).min(1).max(50) }).strict();
/** Batas porsi satu pesanan QR (tanpa login) & tagihan QRIS berjalan per meja. */
const MAKS_PORSI_QR = 100;
const MAKS_QRIS_AKTIF_PER_MEJA = 2;
const tidakAda = () =>
  new HTTPException(404, { message: "QR meja tidak aktif. Minta bantuan kasir." });

async function mejaPublik(dbx: Db | Tx, token: string | undefined, kunci = false) {
  if (!z.uuid().safeParse(token).success) throw tidakAda();
  const query = dbx
    .select({
      id: meja.id,
      nama: meja.nama,
      branch: branches.id,
      cabang: branches.nama,
      companyId: companies.id,
      usaha: companies.nama,
      bayarDulu: companies.bayarDuluQrMeja,
    })
    .from(meja)
    .innerJoin(branches, eq(branches.id, meja.branchId))
    .innerJoin(companies, eq(companies.id, meja.companyId))
    .where(
      and(
        eq(meja.qrToken, token!),
        eq(meja.isActive, true),
        eq(meja.tipe, "dine_in"),
        eq(companies.isActive, true),
        eq(branches.isActive, true),
      ),
    );
  const [m] = await (kunci ? query.for("update", { of: meja }) : query);
  if (!m) throw tidakAda();
  return m;
}

/**
 * Pengosongan paksa mengakhiri kunjungan. Bill lamanya tetap bisa dilunasi kasir.
 *
 * KOLOM LUARNYA DITULIS `open_bills.meja_id`, BUKAN `${openBills.mejaId}`. Di
 * dalam `select({...})` atas SATU tabel, drizzle merender kolom terinterpolasi
 * tanpa nama tabelnya, jadi `"meja_id"` teresolusi ke tabel subkueri ini sendiri
 * dan syaratnya jadi `meja_id = meja_id`: selalu benar. Terukur lewat HTTP
 * (2026-12-24): satu pengosongan paksa di meja MANA PUN, bahkan di usaha lain,
 * membalas 409 untuk setiap pesanan QR di meja yang tagihannya dibuka lebih
 * dulu. Kejadian yang sama pernah dicatat di `rekomendasi/routes.ts`.
 *
 * Diekspor untuk `pesan-meja-dibereskan.test.ts`, yang memaku bentuk SQL-nya.
 */
export const billSudahDibereskan = sql<boolean>`exists (
  select 1 from meja_kosong_logs k
  where k.meja_id = open_bills.meja_id
    and k.paksa and k.sampai >= open_bills.created_at
)`;
function kunciMejaPublik(tx: Tx, token: string | undefined) {
  return mejaPublik(tx, token, true);
}
async function katalog(dbx: Db | Tx, company: string, branch: string): Promise<MenuMejaQr[]> {
  const rows = await dbx
    .select({
      id: menus.id,
      nama: menus.nama,
      harga: menus.hargaJual,
      deskripsi: menus.deskripsi,
      gambar: menus.imageUrl,
      kategori: menuCategories.nama,
    })
    .from(menus)
    .innerJoin(menuCategories, eq(menuCategories.id, menus.categoryId))
    .where(
      and(
        eq(menus.companyId, company),
        eq(menus.isActive, true),
        sql`(not exists (select 1 from menu_branches mb where mb.menu_id=${menus.id})
        or exists(select 1 from menu_branches mb where mb.menu_id=${menus.id} and mb.branch_id=${branch}))`,
      ),
    )
    .orderBy(asc(menuCategories.nama), asc(menus.sortOrder), asc(menus.nama));
  if (!rows.length) return [];
  const groups = await dbx
    .select()
    .from(menuAddonGroups)
    .where(
      and(
        inArray(
          menuAddonGroups.menuId,
          rows.map((x) => x.id),
        ),
        isNull(menuAddonGroups.deletedAt),
      ),
    )
    .orderBy(asc(menuAddonGroups.sortOrder), asc(menuAddonGroups.nama));
  const choices = groups.length
    ? await dbx
        .select({
          gid: menuAddons.groupId,
          id: menuAddons.id,
          nama: menuAddons.nama,
          harga: menuAddons.harga,
          maks_jumlah: menuAddons.maksJumlah,
          is_active: menuAddons.isActive,
        })
        .from(menuAddons)
        .where(
          and(
            inArray(
              menuAddons.groupId,
              groups.map((g) => g.id),
            ),
            isNull(menuAddons.deletedAt),
            eq(menuAddons.isActive, true),
          ),
        )
        .orderBy(asc(menuAddons.sortOrder), asc(menuAddons.nama))
    : [];
  return rows.map((m) => ({
    ...m,
    grup: groups
      .filter((g) => g.menuId === m.id)
      .map((g) => ({
        id: g.id,
        nama: g.nama,
        min_pilih: g.minPilih,
        maks_pilih: g.maksPilih,
        addons: choices.filter((a) => a.gid === g.id),
      })),
  }));
}
function hargaPilihan(m: MenuMejaQr, it: z.infer<typeof itemBody>) {
  const v = validasiPilihanAddon(m.grup, it.addons);
  if (!v.ok) throw new HTTPException(400, { message: m.nama + " · " + v.pesan });
  const choices = new Map(m.grup.flatMap((g) => g.addons.map((a) => [a.id, a] as const)));
  const dipilih = it.addons.map((a) => ({ ...choices.get(a.id)!, jumlah: a.jumlah }));
  const harga = Math.round((m.harga + hargaAddon(dipilih)) * 100) / 100;
  if (harga !== it.harga)
    throw new HTTPException(409, {
      message: "Harga menu berubah. Periksa menu dan pesan kembali.",
    });
  return { ...it, nama: m.nama, harga, tambahan: dipilih.map((a) => a.nama + " ×" + a.jumlah) };
}
const shiftTerbuka = (branch: string) =>
  and(eq(shifts.branchId, branch), isNull(shifts.closedAt), isNull(shifts.hitunganDikunciAt));
const statusTamu = (r: typeof pesananMejaQr.$inferSelect) => ({ id: r.id, status: r.status, ...(r.bayarDulu && { bayar_dulu: true }) });
export const pesanMejaPublik = new Hono<AppEnv>()
  .use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  })
  .post("/statis/gambar", zValidator("json",z.object({ref:z.uuid()}).strict()),async c=>{
    const m=await mejaPublik(db,c.req.header("X-Meja-QR"));
    return c.json(await gambarUntukTamu(m,c.req.valid("json").ref));
  })
  .post("/statis/bukti", rateLimit({key:c=>"bukti-statis:"+ipKlien(c),windowMs:60000,max:20}),
    zValidator("json",z.object({ref:z.uuid(),png:z.string().min(44).max(1_200_000)}).strict()),async c=>{
    const m=await mejaPublik(db,c.req.header("X-Meja-QR")), {ref,png}=c.req.valid("json");
    return c.json(await unggahBukti(m,ref,png));
  })
  .post("/midtrans", zValidator("json", notifikasiBody), async c => {
    await prosesNotifikasi(c.req.valid("json"));
    return c.json({ok:true});
  })
  .get("/", async (c) => {
    const m = await mejaPublik(db, c.req.header("X-Meja-QR"));
    const [shift] = await db.select({ id: shifts.id }).from(shifts).where(shiftTerbuka(m.branch));
    return c.json({
      meja: m.nama,
      cabang: m.cabang,
      usaha: m.usaha,
      buka: !!shift,
      bayar_dulu: m.bayarDulu,
      qris_statis:!!(await qrAktif(db,m.companyId,m.branch)),
      qris_sandbox: (await setelanCabang(db, m.companyId, m.branch))[0]?.aktif ?? false,
      menu: await katalog(db, m.companyId, m.branch),
    });
  })
  .get("/status/:ref", async (c) => {
    const m = await mejaPublik(db, c.req.header("X-Meja-QR"));
    const ref = c.req.param("ref");
    if (!z.uuid().safeParse(ref).success) throw tidakAda();
    const [r] = await db
      .select()
      .from(pesananMejaQr)
      .where(and(eq(pesananMejaQr.mejaId, m.id), eq(pesananMejaQr.ref, ref)));
    if (!r) throw new HTTPException(404, { message: "Pesanan belum ditemukan." });
    const [bayar] = await db.select().from(pembayaranMeja)
      .where(and(eq(pembayaranMeja.companyId,m.companyId),eq(pembayaranMeja.id,r.id)));
    if (bayar) return c.json({...statusTamu(r), pembayaran:statusPublik(bayar)});
    const [aktif] = await db
      .select({ id: shifts.id })
      .from(shifts)
      .where(and(eq(shifts.id, r.shiftId), shiftTerbuka(m.branch)));
    return c.json({
      ...statusTamu(r),
      status: r.status === "menunggu" && !aktif ? "berakhir" : r.status,
    });
  })
  .post(
    "/",
    rateLimit({ key: (c) => "pesan-meja:" + ipKlien(c), windowMs: 60000, max: 45 }),
    zValidator("json", orderBody),
    async (c) => {
      const body = c.req.valid("json");
      return db.transaction(async (tx) => {
        if (body.bayar !== "kasir") {
          const awal = await mejaPublik(tx, c.req.header("X-Meja-QR"));
          await kunciCabangBill(tx, awal.companyId, awal.branch);
        }
        const m = await kunciMejaPublik(tx, c.req.header("X-Meja-QR"));
        const [lama] = await tx
          .select()
          .from(pesananMejaQr)
          .where(and(eq(pesananMejaQr.mejaId, m.id), eq(pesananMejaQr.ref, body.ref)));
        if (lama) {
          const pilihan = (items: typeof body.items) =>
            items.map(({ menu_id, qty, harga, catatan, addons }) => [
              menu_id,
              qty,
              harga,
              catatan,
              addons.map((a) => [a.id, a.jumlah]),
            ]);
          if (JSON.stringify(pilihan(body.items)) !== JSON.stringify(pilihan(lama.items))) {
            throw new HTTPException(409, {
              message: "Nomor permintaan sudah dipakai untuk pesanan lain.",
            });
          }
          const [bayar] = await tx.select().from(pembayaranMeja)
            .where(and(eq(pembayaranMeja.companyId,m.companyId),eq(pembayaranMeja.id,lama.id)));
          if ((bayar?.versiStatisId ? "statis" : bayar ? "qris" : "kasir") !== body.bayar) throw new HTTPException(409,{message:"Metode pembayaran pesanan sudah dipilih."});
          return c.json({...statusTamu(lama), ...(bayar && {pembayaran:statusPublik(bayar)})});
        }
        if (body.bayar === "kasir" && body.bayar_dulu_dilihat !== undefined && body.bayar_dulu_dilihat !== m.bayarDulu)
          throw new HTTPException(409, { message: "Aturan pembayaran meja berubah. Periksa pilihan bayar lalu kirim kembali." });
        const [shift] = await tx
          .select({ id: shifts.id, openedBy: shifts.openedBy })
          .from(shifts)
          .where(shiftTerbuka(m.branch))
          .for("share");
        if (!shift) throw new HTTPException(409, { message: "Kasir sedang tutup. Hubungi staf." });
        const [pending] = await tx
          .select({ n: count() })
          .from(pesananMejaQr)
          .where(
            and(
              eq(pesananMejaQr.mejaId, m.id),
              eq(pesananMejaQr.shiftId, shift.id),
              eq(pesananMejaQr.status, "menunggu"),
            ),
          );
        if (pending.n >= 10)
          throw new HTTPException(429, { message: "Pesanan meja sedang menunggu. Hubungi kasir." });
        /*
         * REM PENCADANG STOK. Pesanan QR datang dari siapa pun yang memegang
         * kode meja, tanpa login. Tagihan QRIS yang belum dibayar MENCADANGKAN
         * bahannya (`cadanganOpenBill`) — sepuluh pesanan 50 baris × 99 porsi
         * bisa mengunci seluruh stok cabang dan menolak penjualan kasir
         * sampai QR-nya kedaluwarsa. Satu pesanan dibatasi 100 porsi, dan satu
         * meja hanya boleh memegang 2 tagihan QRIS yang masih berjalan.
         */
        if (body.items.reduce((n, it) => n + it.qty, 0) > MAKS_PORSI_QR)
          throw new HTTPException(400, {
            message: `Maksimal ${MAKS_PORSI_QR} porsi per pesanan. Pesan sisanya lewat kasir.`,
          });
        if (body.bayar !== "kasir") {
          const [aktif] = await tx
            .select({ n: count() })
            .from(pembayaranMeja)
            .innerJoin(pesananMejaQr, eq(pesananMejaQr.id, pembayaranMeja.id))
            .where(
              and(
                eq(pembayaranMeja.companyId, m.companyId),
                eq(pesananMejaQr.mejaId, m.id),
                inArray(pembayaranMeja.status, ["baru", "pending", "verifikasi"]),
                gt(pembayaranMeja.berakhir, sql`now()`),
              ),
            );
          if (aktif.n >= MAKS_QRIS_AKTIF_PER_MEJA)
            throw new HTTPException(429, {
              message: "Masih ada pembayaran QRIS yang belum selesai di meja ini. Selesaikan dulu atau hubungi kasir.",
            });
        }
        const list = new Map((await katalog(tx, m.companyId, m.branch)).map((x) => [x.id, x]));
        const items = body.items.map((it) => {
          const menu = list.get(it.menu_id);
          if (!menu)
            throw new HTTPException(400, { message: "Menu sudah tidak tersedia di cabang ini." });
          return hargaPilihan(menu, it);
        });
        const [current] = await tx
          .select({ id: openBills.id, kanal: openBills.kanal, dibereskan: billSudahDibereskan })
          .from(openBills)
          .where(and(eq(openBills.mejaId, m.id), isNull(openBills.closedAt)))
          .limit(1);
        if (current?.dibereskan || (current && current.kanal !== "toko"))
          throw new HTTPException(409, {
            message: "Masih ada tagihan sebelumnya untuk meja ini. Hubungi kasir sebelum memesan.",
          });
        const [baru] = await tx
          .insert(pesananMejaQr)
          .values({
            mejaId: m.id,
            shiftId: shift.id,
            items,
            waktu: sql`clock_timestamp()`,
            ref: body.ref,
            bayarDulu: body.bayar === "kasir" && m.bayarDulu,
            billId: body.bayar === "kasir" && !m.bayarDulu ? current?.id : null,
          })
          .returning();
        if (body.bayar !== "kasir") await siapkanQris(tx, m, shift, baru,body.bayar==="statis");
        return c.json(statusTamu(baru), 201);
      });
    },
  );

async function kunciPesananQr(tx: Tx, id: string, branch: string, company: string) {
  // Urutan yang sama dengan pencabutan QR dan pengosongan: kunci meja, baru baca keputusan.
  const [m] = await tx
    .select({ id: meja.id, nama: meja.nama, isActive: meja.isActive, qrToken: meja.qrToken })
    .from(meja)
    .innerJoin(pesananMejaQr, eq(pesananMejaQr.mejaId, meja.id))
    .where(and(eq(pesananMejaQr.id, id), eq(meja.branchId, branch), eq(meja.companyId, company)))
    .for("update", { of: meja });
  if (!m) throw new HTTPException(404, { message: "Pesanan tidak ditemukan." });
  const [order] = await tx
    .select({ r: pesananMejaQr, waktuTepat: sql<string>`${pesananMejaQr.waktu}::text` })
    .from(pesananMejaQr)
    .innerJoin(meja, eq(meja.id, pesananMejaQr.mejaId))
    .where(and(eq(meja.companyId, company), eq(meja.id, m.id), eq(pesananMejaQr.id, id)));
  if (!order) throw new HTTPException(404, { message: "Pesanan tidak ditemukan." });
  return { ...order, m };
}

const keputusanStaf = z.object({ aksi: z.enum(["terima", "tolak", "tagihan"]) }).strict();
const konfirmasiBayar = z.object({
  aksi: z.literal("bayar"),
  metode: z.enum(["tunai", "qris", "transfer"]),
  total_dilihat: z.number().min(0).max(BATAS_UANG),
}).strict();
const aksiStaf = keputusanStaf.or(konfirmasiBayar);

export const pesanMejaStaf = new Hono<AppEnv>()
  .route("/pengaturan/qris", pengaturanQris)
  .route("/pengaturan/statis", pengaturanStatis)
  .route("/statis", tinjauStatis)
  .post("/qr/:id", requireRole("owner", "admin", "cashier"), async (c) => {
    const branch = await resolveBranchId(c);
    const [m] = await db
      .update(meja)
      .set({ qrToken: sql`coalesce(${meja.qrToken},gen_random_uuid())` })
      .where(
        and(
          eq(meja.id, c.req.param("id")),
          eq(meja.branchId, branch),
          eq(meja.companyId, c.get("auth").company_id!),
          eq(meja.tipe, "dine_in"),
          eq(meja.isActive, true),
        ),
      )
      .returning({ token: meja.qrToken });
    if (!m) throw tidakAda();
    return c.json(m);
  })
  .delete("/qr/:id", requireRole("owner", "admin", "cashier"), async (c) => {
    const branch = await resolveBranchId(c);
    return db.transaction(async (tx) => {
      const [m] = await tx
        .update(meja)
        .set({ qrToken: null })
        .where(
          and(
            eq(meja.id, c.req.param("id")),
            eq(meja.branchId, branch),
            eq(meja.companyId, c.get("auth").company_id!),
          ),
        )
        .returning({ id: meja.id });
      if (!m) throw tidakAda();
      await tolakPermintaanMeja(tx, c.get("auth").company_id!, m.id);
      return c.json({ ok: true });
    });
  })
  .get("/", requireRole("cashier"), async (c) => {
    const branch = await resolveBranchId(c);
    const rows = await db
      .select({
        id: pesananMejaQr.id,
        meja: meja.nama,
        items: pesananMejaQr.items,
        waktu: pesananMejaQr.waktu,
        bayar_dulu: pesananMejaQr.bayarDulu,
        pembayaran: pembayaranMeja.status,
        nominal: pembayaranMeja.nominal,
      })
      .from(pesananMejaQr)
      .innerJoin(meja, eq(meja.id, pesananMejaQr.mejaId))
      .innerJoin(shifts, eq(shifts.id, pesananMejaQr.shiftId))
      .leftJoin(pembayaranMeja, eq(pembayaranMeja.id,pesananMejaQr.id))
      .where(
        and(eq(meja.branchId, branch), eq(meja.companyId,c.get("auth").company_id!),
          or(and(isNull(pembayaranMeja.id),shiftTerbuka(branch)),inArray(pembayaranMeja.status,["lunas","verifikasi"])),
          eq(pesananMejaQr.status, "menunggu")),
      )
      .orderBy(asc(pesananMejaQr.waktu));
    return c.json(rows);
  })
  .post(
    "/:id",
    requireRole("cashier"),
    zValidator("json", aksiStaf),
    async (c) => {
      const branch = await resolveBranchId(c),
        auth = c.get("auth"),
        body = c.req.valid("json"),
        status = body.aksi === "tolak" ? "ditolak" : "diterima";
      return db.transaction(async (tx) => {
        if (status === "diterima") await kunciCabangBill(tx, auth.company_id!, branch);
        const { r, m, waktuTepat } = await kunciPesananQr(
          tx,
          c.req.param("id"),
          branch,
          auth.company_id!,
        );
        const penagihan = body.aksi === "tagihan" || body.aksi === "bayar";
        if (penagihan && !r.bayarDulu)
          throw new HTTPException(409, { message: "Pesanan ini memakai alur pembayaran lain." });
        if (r.bayarDulu && body.aksi === "terima")
          throw new HTTPException(409, { message: "Terima pembayaran di kasir sebelum mengirim ke dapur." });
        if (body.aksi === "bayar" && r.status === "diterima") {
          const [nota] = r.saleId ? await tx.select({ total: sales.total, metode: sales.metodeBayar })
            .from(sales).where(and(eq(sales.id, r.saleId), eq(sales.companyId, auth.company_id!),
              eq(sales.branchId, branch), isNull(sales.deletedAt))) : [];
          if (!nota || nota.metode !== body.metode || nota.total !== body.total_dilihat)
            throw new HTTPException(409, { message: "Pesanan sudah dibayar. Periksa nota di riwayat transaksi." });
          return c.json({ ...statusTamu(r), sale_id: r.saleId });
        }
        if (r.status === status && body.aksi !== "tagihan") return c.json(statusTamu(r));
        if (r.status !== "menunggu")
          throw new HTTPException(409, { message: "Pesanan sudah ditangani." });
        const [bayar] = await tx.select().from(pembayaranMeja)
          .where(and(eq(pembayaranMeja.companyId,auth.company_id!),eq(pembayaranMeja.id,r.id))).for("update");
        if (bayar?.versiStatisId) throw new HTTPException(409,{message:"Periksa bukti QRIS statis di antrean kasir."});
        if (bayar) {
          if (bayar.status !== "lunas") throw new HTTPException(409,{message:"Pembayaran QRIS belum lunas."});
          const [nota] = bayar.saleId ? await tx.select({deleted:sales.deletedAt,total:sales.total}).from(sales)
            .where(and(eq(sales.companyId,auth.company_id!),eq(sales.id,bayar.saleId))).for("update") : [];
          const batal = !nota || !!nota.deleted || nota.total === 0;
          if ((status === "ditolak") !== batal) throw new HTTPException(409,{message:batal ? "Nota sudah dibatalkan. Tutup pesanan ini." : "Pesanan sudah dibayar. Selesaikan refund di Midtrans dan catat di POS sebelum menolak."});
          const sekarang = new Date();
          await tx.update(pembayaranMeja).set({diterimaPada:status === "diterima" ? sekarang : null})
            .where(and(eq(pembayaranMeja.companyId,auth.company_id!),eq(pembayaranMeja.id,r.id)));
          if (!batal && bayar.saleId) await tx.update(saleItems).set({pesananMasukAt:sekarang}).where(eq(saleItems.saleId,bayar.saleId));
          await tx.update(pesananMejaQr).set({status}).where(eq(pesananMejaQr.id,r.id));
          return c.json(statusTamu({...r,status}));
        }
        let billId = r.billId;
        if (status === "diterima") {
          const [shift] = await tx
            .select({ id: shifts.id })
            .from(shifts)
            .where(and(shiftTerbuka(branch), eq(shifts.id, r.shiftId)))
            .for("share");
          if (!shift || !m.isActive || !m.qrToken)
            throw new HTTPException(409, { message: "Meja atau shift sudah ditutup." });
          const [bill] = await tx
            .select({ id: openBills.id, kanal: openBills.kanal, dibereskan: billSudahDibereskan })
            .from(openBills)
            .where(and(eq(openBills.mejaId, m.id), isNull(openBills.closedAt)))
            .limit(1)
            .for("update");
          const [bersih] = await tx
            .select({ id: mejaKosongLogs.id })
            .from(mejaKosongLogs)
            .where(
              and(
                eq(mejaKosongLogs.mejaId, m.id),
                gt(mejaKosongLogs.waktu, sql`${waktuTepat}::timestamptz`),
              ),
            )
            .limit(1);
          // Hanya pesanan yang akan digabung ke open bill bergantung pada penutupan bill lain.
          const [selesai] = r.bayarDulu ? [] : await tx
            .select({ id: openBills.id })
            .from(openBills)
            .where(
              and(
                eq(openBills.mejaId, m.id),
                gt(openBills.closedAt, sql`${waktuTepat}::timestamptz`),
              ),
            )
            .limit(1);
          if (
            bill?.dibereskan ||
            bersih ||
            selesai ||
            (billId && billId !== bill?.id) ||
            (bill && bill.kanal !== "toko")
          )
            throw new HTTPException(409, {
              message: "Tagihan meja sudah berubah. Tolak pesanan dan minta tamu memesan ulang.",
            });
          const list = new Map((await katalog(tx, auth.company_id!, branch)).map((m) => [m.id, m]));
          const menuPesanan = r.items.map(it => {
            const menu = list.get(it.menu_id);
            if (!menu) throw new HTTPException(409, { message: "Menu sudah tidak tersedia." });
            hargaPilihan(menu, it);
            return menu;
          });
          if (body.aksi === "tagihan" || body.aksi === "bayar") {
            const siap = await siapkanPenjualan(tx, {
              companyId: auth.company_id!, branchId: branch, cashierUserId: auth.sub,
              isDineIn: true, mejaId: m.id, shiftId: shift.id, wajibShiftTerbuka: true, items: r.items,
              ...(body.aksi === "bayar" && { metodeBayar: body.metode, totalDilihat: body.total_dilihat }),
            }, body.aksi === "tagihan");
            if (siap.itemRows.some((it, i) => it.hargaSatuan !== r.items[i].harga))
              throw new HTTPException(409, { message: "Harga menu berubah. Periksa pesanan kembali." });
            if (body.aksi === "tagihan") return c.json({ total: siap.nota.total } satisfies TagihanKasirMejaDto);
            const { sale } = await simpanPenjualan(tx, { companyId: auth.company_id! }, siap);
            await tx.update(pesananMejaQr).set({ status, saleId: sale.id }).where(eq(pesananMejaQr.id, r.id));
            return c.json({ ...statusTamu({ ...r, status }), sale_id: sale.id });
          }
          const bahan = await loadKatalog(tx, auth.company_id!);
          const harga = new Map<string, { nama: string; hargaJual: number }>();
          const addons = r.items.map((it, i) => {
            const menu = menuPesanan[i];
            harga.set(menu.id, { nama: menu.nama, hargaJual: menu.harga });
            return pastikanAddon(bahan, menu, it.addons);
          });
          await pastikanStokCukup(auth.company_id!, branch, r.items, true, bahan, tx);
          if (bill) {
            const [jumlah] = await tx
              .select({ n: count() })
              .from(openBillItems)
              .innerJoin(openBills, eq(openBills.id, openBillItems.billId))
              .where(and(eq(openBills.companyId, auth.company_id!), eq(openBillItems.billId, bill.id)));
            if (jumlah.n + r.items.length > BATAS_BARIS_BILL)
              throw new HTTPException(409, {
                message:
                  "Bill meja sudah penuh. Selesaikan tagihan sebelum menerima pesanan tambahan.",
              });
            billId = bill.id;
            await tx
              .update(openBills)
              .set({ updatedAt: new Date() })
              .where(eq(openBills.id, bill.id));
          } else {
            const [baru] = await tx
              .insert(openBills)
              .values({
                companyId: auth.company_id!,
                branchId: branch,
                mejaId: m.id,
                mejaLabel: m.nama,
                createdBy: auth.sub,
              })
              .returning({ id: openBills.id });
            billId = baru.id;
          }
          const lines = await tx
            .insert(openBillItems)
            .values(
              r.items.map((it, i) => ({
                ...barisBaru(billId!, it, harga, addons[i], i),
                dariQr: true,
              })),
            )
            .returning({ id: openBillItems.id });
          await simpanAddonBaris(
            tx,
            auth.company_id!,
            lines.map((l) => l.id),
            addons,
          );
        }
        await tx.update(pesananMejaQr).set({ status, billId }).where(eq(pesananMejaQr.id, r.id));
        return c.json(statusTamu({...r,status}));
      });
    },
  );
