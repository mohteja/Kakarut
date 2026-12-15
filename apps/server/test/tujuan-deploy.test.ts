import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * SATU KODE, TIGA TUJUAN DEPLOY (`production`, `production-saudi`, `staging`)
 * — lihat docs/DEPLOY-TUJUAN.md.
 *
 * Yang dijaga di sini adalah hal yang, bila salah, merusak production tanpa
 * satu pun uji lain berubah warna:
 *   · server UJI (LABEL_LINGKUNGAN terisi) wajib `noindex`; production (kosong)
 *     tak boleh membawa header itu — production yang tak terindeks Google
 *     adalah kerugian yang diam.
 *   · tag image `latest` HANYA milik cabang `production`: Dokploy production
 *     membaca tag itu, jadi staging yang menimpanya = staging tayang di
 *     terakasir.com.
 *   · compose yang sama dipakai ketiga tujuan, dengan bawaan `latest`.
 */
const AKAR = new URL("../../../", import.meta.url);
const baca = (p: string) => readFileSync(new URL(p, AKAR), "utf8");

const LABEL_ASLI = process.env.LABEL_LINGKUNGAN;

async function appDengan(label: string | undefined) {
  vi.resetModules();
  if (label === undefined) delete process.env.LABEL_LINGKUNGAN;
  else process.env.LABEL_LINGKUNGAN = label;
  const { createApp } = await import("../src/app");
  return createApp();
}

afterEach(() => {
  if (LABEL_ASLI === undefined) delete process.env.LABEL_LINGKUNGAN;
  else process.env.LABEL_LINGKUNGAN = LABEL_ASLI;
  vi.resetModules();
});

describe("penanda lingkungan (LABEL_LINGKUNGAN)", () => {
  it("production (label kosong): TIDAK ada X-Robots-Tag", async () => {
    const app = await appDengan(undefined);
    const res = await app.request("/jalur-yang-tak-ada");
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
  });

  it("label kosong/spasi diperlakukan sebagai production", async () => {
    const app = await appDengan("   ");
    const res = await app.request("/jalur-yang-tak-ada");
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
  });

  it("staging (label terisi): SELURUH balasan noindex", async () => {
    const app = await appDengan("STAGING");
    const res = await app.request("/jalur-yang-tak-ada");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  });

  it("label berbahaya ditolak saat boot (nilainya disuntik ke <meta> HTML)", async () => {
    vi.resetModules();
    process.env.LABEL_LINGKUNGAN = '"><script>alert(1)</script>';
    await expect(import("../src/config/env")).rejects.toThrow(/LABEL_LINGKUNGAN/);
  });

  it("server menyuntik <meta kakarut-lingkungan> HANYA bila label terisi, dan web membaca nama yang sama", () => {
    const index = baca("apps/server/src/index.ts");
    expect(index).toMatch(/const metaLingkungan = label\s*\?/);
    expect(index).toContain('<meta name="kakarut-lingkungan"');
    expect(index).toContain('<meta name="robots" content="noindex, nofollow"');
    const pita = baca("apps/web/src/components/PitaLingkungan.tsx");
    expect(pita).toContain('meta[name="kakarut-lingkungan"]');
    expect(pita).toContain("pointer-events-none");
    expect(baca("apps/web/src/main.tsx")).toContain("<PitaLingkungan />");
  });
});

describe("tujuan deploy di CI & compose", () => {
  const ci = baca(".github/workflows/ci.yml");
  const compose = baca("docker-compose.yml");

  it("ketiga cabang rilis + cabang kerja `claude` memicu CI", () => {
    expect(ci).toMatch(/branches:\s*\[production, production-saudi, staging, claude\]/);
  });

  it("cabang kerja `claude` hanya diuji, tak pernah di-deploy", () => {
    const syaratDeploy = ci.slice(ci.indexOf("github.ref == 'refs/heads/production'") - 200);
    expect(syaratDeploy.slice(0, 600)).not.toContain("refs/heads/claude");
  });

  it("tag `latest` HANYA untuk production; saudi & staging punya tag sendiri", () => {
    const latest = ci.match(/echo "tag=latest"/g) ?? [];
    expect(latest).toHaveLength(1);
    expect(ci).toMatch(/production\)\s+echo "tag=latest"/);
    expect(ci).toMatch(/production-saudi\)\s+echo "tag=saudi"/);
    expect(ci).toMatch(/staging\)\s+echo "tag=staging"/);
    expect(ci).toContain("type=raw,value=${{ steps.tujuan.outputs.tag }}");
    expect(ci).not.toContain("type=raw,value=latest");
  });

  it("deploy tetap digerbangi quality + verify-api", () => {
    const deploy = ci.slice(ci.indexOf("\n  deploy:"));
    expect(deploy).toMatch(/needs:\s*\[quality, verify-api\]/);
  });

  it("webhook Dokploy per tujuan", () => {
    expect(ci).toContain("secrets.DOKPLOY_WEBHOOK_URL");
    expect(ci).toContain("secrets.DOKPLOY_SAUDI_WEBHOOK_URL");
    expect(ci).toContain("secrets.DOKPLOY_STAGING_WEBHOOK_URL");
  });

  it("compose: satu berkas untuk semua tujuan, bawaan image tetap :latest", () => {
    expect(compose).toContain("image: ghcr.io/mohteja/kakarut:${IMAGE_TAG:-latest}");
    expect(compose).toContain("LABEL_LINGKUNGAN: ${LABEL_LINGKUNGAN:-}");
  });
});
