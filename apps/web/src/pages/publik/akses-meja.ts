export async function aksesMeja<T>(
  token: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch("/api/pesan-meja" + path, {
    method: body ? "POST" : "GET",
    credentials: "omit",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Meja-QR": token },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(data.error ?? "Gagal menghubungi kasir."), {
      status: res.status,
    });
  return data;
}
