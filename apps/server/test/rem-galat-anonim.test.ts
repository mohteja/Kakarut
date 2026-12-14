import { describe, expect, it } from "vitest";
import { lolosRemAnonim } from "../src/lib/error-log";

describe("rem banjir error_logs dari permintaan tanpa sesi", () => {
  it("sidik yang sama dari satu IP dibatasi 10 per menit, lalu pulih", () => {
    const t = 1_000_000_000;
    const hasil = Array.from({ length: 12 }, () => lolosRemAnonim("198.51.100.1", "aaa", t));
    expect(hasil.filter(Boolean)).toHaveLength(10);
    expect(lolosRemAnonim("198.51.100.1", "aaa", t + 61_000)).toBe(true);
  });

  it("satu IP dibatasi 120 baris per menit lintas sidik; IP lain tak terdampak", () => {
    const t = 2_000_000_000;
    const lolos = Array.from({ length: 130 }, (_, i) => lolosRemAnonim("198.51.100.2", `s${i}`, t));
    expect(lolos.filter(Boolean)).toHaveLength(120);
    expect(lolosRemAnonim("198.51.100.3", "s0", t)).toBe(true);
  });
});
