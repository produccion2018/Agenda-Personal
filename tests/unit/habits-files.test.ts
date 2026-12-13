import { describe, expect, it } from "vitest";
import { habitStats } from "@/lib/habits";
import { sniffKind } from "@/functions/files";

const base = {
  frequency: "daily",
  days_of_week: [],
  weekly_goal: 1,
  times: [],
  created_at: "2026-12-01T00:00:00Z",
};

describe("estadísticas de hábitos", () => {
  it("racha diaria: hoy sin marcar no corta la racha", () => {
    const c = ["2026-12-10", "2026-12-11", "2026-12-12"].map((day) => ({
      day,
      slot: "",
      status: "done" as const,
    }));
    expect(habitStats(base, c, "2026-12-13").streak).toBe(3);
  });
  it("una omisión corta la racha", () => {
    const c = [
      { day: "2026-12-11", slot: "", status: "done" as const },
      { day: "2026-12-12", slot: "", status: "skipped" as const },
      { day: "2026-12-13", slot: "", status: "done" as const },
    ];
    expect(habitStats(base, c, "2026-12-13").streak).toBe(1);
  });
  it("medicamento con dos tomas: el día cuenta solo si se tomaron ambas", () => {
    const h = { ...base, times: ["08:00", "20:00"] };
    const c = [
      { day: "2026-12-12", slot: "08:00", status: "done" as const },
      { day: "2026-12-12", slot: "20:00", status: "done" as const },
      { day: "2026-12-13", slot: "08:00", status: "done" as const },
    ];
    const s = habitStats(h, c, "2026-12-13");
    expect(s.streak).toBe(1);
    expect(s.todaySlots).toEqual([
      { slot: "08:00", status: "done" },
      { slot: "20:00", status: null },
    ]);
  });
  it("días específicos ignora los días no programados", () => {
    const h = { ...base, frequency: "custom", days_of_week: [1, 3, 5] }; // lun, mié, vie
    const c = ["2026-12-07", "2026-12-09", "2026-12-11"].map((day) => ({
      day,
      slot: "",
      status: "done" as const,
    }));
    expect(habitStats(h, c, "2026-12-13").streak).toBe(3);
  });
});

describe("validación de archivos por firma binaria", () => {
  const pad = (b: number[]) => Buffer.concat([Buffer.from(b), Buffer.alloc(16)]);
  it("acepta audio real", () => {
    expect(sniffKind(pad([0x1a, 0x45, 0xdf, 0xa3]))).toBe("audio");
    expect(sniffKind(Buffer.concat([Buffer.from("OggS"), Buffer.alloc(16)]))).toBe("audio");
  });
  it("acepta imágenes reales", () => {
    expect(sniffKind(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe("image");
    expect(sniffKind(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image");
  });
  it("rechaza HTML o scripts disfrazados", () => {
    expect(sniffKind(Buffer.from("<script>alert(1)</script>"))).toBeNull();
    expect(sniffKind(Buffer.from("<!DOCTYPE html><html></html>"))).toBeNull();
  });
});
