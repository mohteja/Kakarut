import { useQuery } from "@tanstack/react-query";
import type { UlasanRingkasDto } from "@kakarut/shared";
import { useAuth } from "../context/AuthContext";
import { api } from "./api";

/**
 * Jumlah ulasan 1–2 bintang yang belum ditindaklanjuti — lencana merah di
 * menu Laporan & tab Ulasan. Hanya peran yang boleh membuka `/laporan/*`.
 */
export function useUlasanBuruk() {
  const { auth } = useAuth();
  const role = auth?.user.role;
  const boleh =
    !!auth && !auth.user.is_super_admin && (role === "owner" || role === "admin" || role === "finance");
  const q = useQuery({
    queryKey: ["ulasan-ringkas"],
    queryFn: () => api<UlasanRingkasDto>("/laporan/ulasan/ringkas"),
    enabled: boleh,
    refetchInterval: 300_000,
  });
  return { jumlah: q.data?.buruk_terbuka ?? 0, gagal: q.error };
}
