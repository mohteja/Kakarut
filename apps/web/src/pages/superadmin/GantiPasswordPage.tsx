import { useQueryClient } from "@tanstack/react-query";
import { LockIcon } from "lucide-react";
import { FormGantiPassword, type HasilGantiPassword } from "../../components/FormGantiPassword";
import { Ikon } from "../../components/Ikon";
import { Card, PageTitle } from "../../components/ui";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../lib/api";

/**
 * Ganti password akun super admin. Halaman Profil Saya tak bisa dipakai di
 * sini: isinya milik karyawan sebuah perusahaan, dan super admin tak punya
 * perusahaan.
 */
export function GantiPasswordPage() {
  const { auth } = useAuth();
  const queryClient = useQueryClient();
  return (
    <div className="max-w-xl">
      <PageTitle><Ikon i={LockIcon} /> Ganti Password</PageTitle>
      <Card className="p-4">
        <p className="mb-4 text-sm text-stone-600">
          Untuk akun super admin <strong className="break-words text-stone-800">{auth?.user.email}</strong>.
          Sesudah diganti, perangkat lain yang memakai akun ini harus masuk ulang.
        </p>
        <FormGantiPassword
          kirim={(body) => api<HasilGantiPassword>("/admin/akun/password", { method: "POST", body })}
          // Peringatan "password masih bawaan" di halaman Sistem dihitung ulang.
          onBerhasil={() => queryClient.invalidateQueries({ queryKey: ["admin-sistem"] })}
        />
      </Card>
    </div>
  );
}
