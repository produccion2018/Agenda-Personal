import { describe, expect, it } from "vitest";
import {
  classify,
  classifyBloodPressure,
  classifyGlucose,
  classifyOxygen,
  formatValue,
  toCsv,
} from "@/lib/health";

describe("presión arterial (AHA/ACC 2025)", () => {
  it.each([
    [115, 75, "Normal"],
    [125, 78, "Elevada"],
    [132, 70, "Hipertensión etapa 1"],
    [118, 85, "Hipertensión etapa 1"],
    [145, 85, "Hipertensión etapa 2"],
    [128, 92, "Hipertensión etapa 2"],
    [185, 100, "Muy alta (crisis)"],
    [150, 125, "Muy alta (crisis)"],
    [85, 55, "Baja"],
  ])("%i/%i → %s", (s, d, label) => {
    expect(classifyBloodPressure(s, d).label).toBe(label);
  });
  it("la crisis trae indicación de consultar", () => {
    expect(classifyBloodPressure(190, 110).advice).toMatch(/emergencias/);
  });
});

describe("glucosa (ADA)", () => {
  it("en ayunas", () => {
    expect(classifyGlucose(90, "En ayunas").level).toBe("ok");
    expect(classifyGlucose(110, "En ayunas").label).toBe("Ayunas elevada");
    expect(classifyGlucose(130, "En ayunas").label).toBe("Alta en ayunas");
  });
  it("después de comer y valores bajos", () => {
    expect(classifyGlucose(150, "2 h después de comer").level).toBe("warn");
    expect(classifyGlucose(65, null).label).toBe("Baja");
    expect(classifyGlucose(50, null).level).toBe("urgent");
  });
  it("sin momento no inventa una referencia", () => {
    expect(classifyGlucose(120, null).level).toBe("info");
  });
});

describe("otros", () => {
  it("saturación", () => {
    expect(classifyOxygen(97).level).toBe("ok");
    expect(classifyOxygen(93).level).toBe("warn");
    expect(classifyOxygen(88).level).toBe("urgent");
  });
  it("peso no se clasifica", () => {
    expect(classify({ kind: "peso", value1: 80, value2: null, context: null })).toBeNull();
  });
  it("formato y CSV", () => {
    const m = {
      kind: "presion" as const,
      value1: 120,
      value2: 80,
      value3: 70,
      context: "En reposo",
      notes: 'nota; con "comillas"',
      measured_at: "2026-12-13T10:00:00Z",
    };
    expect(formatValue(m)).toBe("120/80 · 70 lpm");
    const csv = toCsv([m], () => "13/12/2026 07:00");
    expect(csv.startsWith("﻿Fecha;Tipo")).toBe(true);
    expect(csv).toContain('"nota; con ""comillas"""');
    expect(csv).toContain("Hipertensión etapa 1"); // 80 de mínima ya es etapa 1
  });
});
