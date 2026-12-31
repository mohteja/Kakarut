import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { env } from "../../config/env";
import { zValidator } from "../../lib/validator";
import type { AppEnv } from "../../middleware/auth";
import { lewatiRateLimit, rateLimit } from "../../middleware/rateLimit";
import { GantiPasswordBody, gantiPasswordSendiri } from "../profil/ganti-password";

/**
 * Pintu ini menguji password super admin, jadi ia tak boleh lebih longgar
 * daripada pintu masuknya: angka dan jendelanya sama dengan `batasLogin`.
 */
const batasGantiPassword = env.RATE_LIMIT_ENABLED
  ? rateLimit({
      windowMs: 5 * 60_000,
      max: 10,
      key: (c) => `ganti-password-admin:${c.get("auth").sub}`,
      message: "Terlalu banyak percobaan ganti password — coba lagi beberapa menit lagi.",
    })
  : lewatiRateLimit;

/**
 * Akun super admin yang sedang masuk. Gerbang `/admin/*` (requireAuth +
 * requireSuperAdmin) dipasang di app.ts.
 */
export const adminAkunRoutes = new Hono<AppEnv>().post(
  "/password",
  batasGantiPassword,
  zValidator("json", GantiPasswordBody),
  async (c) => {
    try {
      const sesi = await gantiPasswordSendiri(c.get("auth"), c.req.valid("json"));
      return c.json({ ok: true, ...sesi });
    } catch (e) {
      // 401 di luar pintu login berarti "sesi berakhir" bagi web: orangnya
      // dilempar ke halaman login. Salah ketik password bukan itu.
      if (e instanceof HTTPException && e.status === 401) {
        throw new HTTPException(403, { message: "Password sekarang salah" });
      }
      throw e;
    }
  },
);
