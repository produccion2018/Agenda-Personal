import { describe, expect, it } from "vitest";
import { addDays, addMonths, formatDate, partsInTz, startOfWeek, zonedToUtc } from "@/lib/dates";
import { expandDates, nextDate, occursOn } from "@/lib/recurrence";

describe("fechas y zonas horarias", () => {
  it("convierte hora local de Buenos Aires a UTC", () => {
    expect(zonedToUtc("2026-12-13", "09:00", "America/Argentina/Buenos_Aires").toISOString()).toBe(
      "2026-12-13T12:00:00.000Z",
    );
  });
  it("respeta el cambio de horario (Madrid, verano/invierno)", () => {
    expect(zonedToUtc("2026-07-01", "10:00", "Europe/Madrid").toISOString()).toBe(
      "2026-07-01T08:00:00.000Z",
    );
    expect(zonedToUtc("2026-01-15", "10:00", "Europe/Madrid").toISOString()).toBe(
      "2026-01-15T09:00:00.000Z",
    );
  });
  it("partsInTz devuelve fecha y hora locales", () => {
    expect(
      partsInTz(new Date("2026-12-14T02:30:00Z"), "America/Argentina/Buenos_Aires"),
    ).toMatchObject({
      date: "2026-12-13",
      time: "23:30",
    });
  });
  it("aritmética de fechas", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(startOfWeek("2026-12-13", 1)).toBe("2026-12-07");
    expect(formatDate("2026-12-13", "dd/MM/yyyy")).toBe("13/12/2026");
  });
});

describe("repeticiones", () => {
  it("diaria cada 2 días", () => {
    expect(
      expandDates("2026-12-01", { recurrence: "daily", interval: 2 }, "2026-12-01", "2026-12-07"),
    ).toEqual(["2026-12-01", "2026-12-03", "2026-12-05", "2026-12-07"]);
  });
  it("días hábiles saltea fin de semana", () => {
    expect(nextDate("2026-12-11", { recurrence: "weekdays" }, "2026-12-11")).toBe("2026-12-14");
  });
  it("días específicos (lunes y jueves)", () => {
    const r = { recurrence: "custom", days: [1, 4] };
    expect(occursOn("2026-12-07", r, "2026-12-10")).toBe(true);
    expect(occursOn("2026-12-07", r, "2026-12-11")).toBe(false);
  });
  it("mensual el 31 cae en el último día del mes", () => {
    expect(nextDate("2026-01-31", { recurrence: "monthly" }, "2026-01-31")).toBe("2026-02-28");
  });
  it("respeta la fecha de fin", () => {
    expect(
      nextDate("2026-12-01", { recurrence: "daily", until: "2026-12-02" }, "2026-12-02"),
    ).toBeNull();
  });
  it("sin repetición no tiene próxima", () => {
    expect(nextDate("2026-12-01", { recurrence: "none" }, "2026-12-01")).toBeNull();
  });
});
