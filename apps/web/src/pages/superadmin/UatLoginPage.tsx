import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import type { CabangDto, TenantDetail, TenantRow, UserRole } from "@kakarut/shared";
import {
  ErrorText,
  PageTitle,
  Spinner,
  btnPrimary,
  btnSecondary,
  inputClass,
} from "../../components/ui";
import { api } from "../../lib/api";

/** Peran lantai (cermin `memberships_cashier_branch_ck`) wajib pilih cabang. */
const PERAN_LANTAI: readonly UserRole[] = ["cashier", "tim", "kitchen", "bar"];
const PERAN: { role: UserRole; label: string }[] = [
  { role: "owner", label: "Owner" },
  { role: "admin", label: "Admin" },
  { role: "cashier", label: "Kasir" },
  { role: "tim", label: "Tim" },
  { role: "kitchen", label: "Kitchen" },
  { role: "bar", label: "Bar" },
  { role: "hrd", label: "HRD" },
  { role: "finance", label: "Finance" },
];

/**
 * Bentuk tautan UAT — LOKAL web (pintu uji khusus web; tim mobile tak
 * memakainya, jadi tak di `@kakarut/shared`). Cermin `UatLoginLinkDto` server.
 */
interface UatLoginLinkDto {
  id: string;
  label: string;
  company_id: string;
  company_nama: string;
  role: UserRole;
  branch_id: string | null;
  branch_nama: string | null;
  url: string;
  created_at: string;
  last_used_at: string | null;
}

interface DaftarTautan {
  aktif: boolean;
  links: UatLoginLinkDto[];
}

export function UatLoginPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["uat-login"],
    queryFn: () => api<DaftarTautan>("/admin/uat-login"),
  });
  const { data: tenants } = useQuery({
    queryKey: ["tenants"],
    queryFn: () => api<TenantRow[]>("/admin/tenants"),
  });

  const [companyId, setCompanyId] = useState("");
  const [role, setRole] = useState<UserRole>("owner");
  const [branchId, setBranchId] = useState("");
  const [label, setLabel] = useState("");
  const [disalin, setDisalin] = useState<string | null>(null);

  // Cabang perusahaan terpilih — hanya untuk peran lantai.
  const { data: detail } = useQuery({
    queryKey: ["tenant-detail", companyId],
    queryFn: () => api<TenantDetail>(`/admin/tenants/${companyId}`),
    enabled: Boolean(companyId) && PERAN_LANTAI.includes(role),
  });
  const cabang: CabangDto[] = detail?.cabang ?? [];
  const butuhCabang = PERAN_LANTAI.includes(role);

  const buat = useMutation({
    mutationFn: () =>
      api<UatLoginLinkDto>("/admin/uat-login", {
        method: "POST",
        body: {
          label: label.trim(),
          company_id: companyId,
          role,
          branch_id: butuhCabang ? branchId || null : null,
        },
      }),
    onSuccess: () => {
      setLabel("");
      queryClient.invalidateQueries({ queryKey: ["uat-login"] });
    },
  });

  const hapus = useMutation({
    mutationFn: (id: string) => api(`/admin/uat-login/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["uat-login"] }),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!companyId || !label.trim()) return;
    if (butuhCabang && !branchId) return;
    buat.mutate();
  }

  async function salin(url: string, id: string) {
    try {
      await navigator.clipboard.writeText(url);
      setDisalin(id);
      setTimeout(() => setDisalin((v) => (v === id ? null : v)), 1500);
    } catch {
      // Clipboard diblokir — URL tetap tampil untuk disalin manual.
    }
  }

  if (isLoading) return <Spinner />;

  return (
    <div className="space-y-5">
      <PageTitle>Tautan login UAT</PageTitle>
      <p className="max-w-2xl text-sm text-stone-600">
        Tautan untuk menguji tiap peran tanpa password &amp; OTP. Tiap tautan membuka sesi
        sebagai peran yang dipilih di perusahaan yang dipilih — pakai untuk UAT.
      </p>

      {data && !data.aktif && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Pintu login UAT <b>nonaktif</b> di server ini (produksi). Tautan di bawah tak akan bisa dipakai
          sampai server dijalankan di luar produksi atau dengan <code>UAT_LOGIN=1</code>. Membuat tautan
          baru juga ditolak.
        </div>
      )}

      <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-stone-700">Perusahaan</span>
          <select
            className={inputClass}
            value={companyId}
            onChange={(e) => {
              setCompanyId(e.target.value);
              setBranchId("");
            }}
          >
            <option value="">— pilih perusahaan —</option>
            {tenants?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nama}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-stone-700">Peran</span>
          <select
            className={inputClass}
            value={role}
            onChange={(e) => {
              setRole(e.target.value as UserRole);
              setBranchId("");
            }}
          >
            {PERAN.map((p) => (
              <option key={p.role} value={p.role}>
                {p.label}
              </option>
            ))}
          </select>
        </label>

        {butuhCabang && (
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-stone-700">Cabang</span>
            <select
              className={inputClass}
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              disabled={!companyId}
            >
              <option value="">— pilih cabang —</option>
              {cabang.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nama}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-stone-700">Label</span>
          <input
            className={inputClass}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="mis. Kasir cabang A (UAT)"
            maxLength={80}
          />
        </label>

        <div className="sm:col-span-2">
          <ErrorText error={buat.error} />
          <button
            type="submit"
            className={btnPrimary}
            disabled={buat.isPending || !companyId || !label.trim() || (butuhCabang && !branchId)}
          >
            {buat.isPending ? "Menambah…" : "Tambah tautan"}
          </button>
        </div>
      </form>

      <ErrorText error={error} />
      <ErrorText error={hapus.error} />
      <div className="overflow-hidden rounded-xl border border-stone-200 bg-white">
        {data && data.links.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-stone-500">Belum ada tautan UAT.</p>
        ) : (
          <ul className="divide-y divide-stone-100">
            {data?.links.map((l) => (
              <li key={l.id} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <b className="text-sm text-stone-800">{l.label}</b>
                    <p className="text-xs text-stone-500">
                      {l.company_nama} · {l.role}
                      {l.branch_nama ? ` · ${l.branch_nama}` : ""}
                      {l.last_used_at ? " · dipakai terakhir " + new Date(l.last_used_at).toLocaleString("id-ID") : " · belum dipakai"}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className={btnSecondary} onClick={() => salin(l.url, l.id)}>
                      {disalin === l.id ? "Tersalin ✓" : "Salin tautan"}
                    </button>
                    <button
                      type="button"
                      className={btnSecondary}
                      onClick={() => {
                        if (confirm(`Hapus tautan "${l.label}"?`)) hapus.mutate(l.id);
                      }}
                      disabled={hapus.isPending}
                    >
                      Hapus
                    </button>
                  </div>
                </div>
                <code className="block overflow-x-auto rounded bg-stone-50 px-2 py-1 text-xs text-stone-600">
                  {l.url}
                </code>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
