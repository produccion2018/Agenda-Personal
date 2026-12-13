/**
 * Referencias informativas para el registro de salud.
 * No reemplazan la indicación de un profesional: la app no diagnostica ni sugiere tratamientos.
 * Presión: categorías de la guía AHA/ACC 2025. Glucosa: criterios de la ADA (mg/dL).
 */

export type HealthKindKey = "presion" | "glucosa" | "peso" | "temperatura" | "saturacion" | "pulso";

export type Level = "ok" | "info" | "warn" | "alert" | "urgent";

export type Classification = { label: string; level: Level; advice?: string };

export const KIND_INFO: Record<
  HealthKindKey,
  { label: string; unit: string; short: string; contexts: string[] }
> = {
  presion: {
    label: "Presión arterial",
    unit: "mmHg",
    short: "Presión",
    contexts: ["En reposo", "Al levantarme", "Antes de dormir", "Brazo izquierdo", "Brazo derecho"],
  },
  glucosa: {
    label: "Glucosa",
    unit: "mg/dL",
    short: "Glucosa",
    contexts: ["En ayunas", "Antes de comer", "2 h después de comer", "Al azar"],
  },
  peso: { label: "Peso", unit: "kg", short: "Peso", contexts: ["En ayunas", "Con ropa"] },
  temperatura: {
    label: "Temperatura",
    unit: "°C",
    short: "Temperatura",
    contexts: ["Axilar", "Oral", "Oído"],
  },
  saturacion: {
    label: "Saturación de oxígeno",
    unit: "%",
    short: "Saturación",
    contexts: ["En reposo", "Después de actividad"],
  },
  pulso: {
    label: "Pulso",
    unit: "lpm",
    short: "Pulso",
    contexts: ["En reposo", "Después de actividad"],
  },
};

const SEEK_CARE =
  "Si además tenés dolor de pecho, falta de aire, dolor de cabeza intenso o cambios en la visión o el habla, llamá a emergencias.";

export function classifyBloodPressure(sys: number, dia: number): Classification {
  if (sys > 180 || dia > 120) {
    return {
      label: "Muy alta (crisis)",
      level: "urgent",
      advice: `Volvé a medir en unos minutos. Si sigue igual, consultá de inmediato. ${SEEK_CARE}`,
    };
  }
  if (sys >= 140 || dia >= 90) return { label: "Hipertensión etapa 2", level: "alert" };
  if (sys >= 130 || dia >= 80) return { label: "Hipertensión etapa 1", level: "warn" };
  if (sys >= 120) return { label: "Elevada", level: "info" };
  if (sys < 90 || dia < 60) return { label: "Baja", level: "info" };
  return { label: "Normal", level: "ok" };
}

export function classifyGlucose(mg: number, context: string | null): Classification {
  if (mg < 54) {
    return {
      label: "Muy baja",
      level: "urgent",
      advice:
        "Una glucosa menor a 54 mg/dL requiere atención inmediata. Seguí el plan que te indicó tu médico.",
    };
  }
  if (mg < 70) return { label: "Baja", level: "alert" };
  const fasting = context ? /ayunas|antes/i.test(context) : false;
  const after = context ? /despu/i.test(context) : false;
  if (fasting) {
    if (mg >= 126) return { label: "Alta en ayunas", level: "alert" };
    if (mg >= 100) return { label: "Ayunas elevada", level: "warn" };
    return { label: "Normal en ayunas", level: "ok" };
  }
  if (after) {
    if (mg >= 200) return { label: "Alta después de comer", level: "alert" };
    if (mg >= 140) return { label: "Elevada después de comer", level: "warn" };
    return { label: "Normal después de comer", level: "ok" };
  }
  if (mg >= 200) return { label: "Alta", level: "alert" };
  return { label: "Sin referencia (indicá el momento)", level: "info" };
}

export function classifyOxygen(pct: number): Classification {
  if (pct < 90)
    return { label: "Baja", level: "urgent", advice: `Consultá de inmediato. ${SEEK_CARE}` };
  if (pct < 95) return { label: "Por debajo de lo habitual", level: "warn" };
  return { label: "Normal", level: "ok" };
}

export function classifyTemperature(c: number): Classification {
  if (c >= 39.5) return { label: "Fiebre alta", level: "alert" };
  if (c >= 38) return { label: "Fiebre", level: "warn" };
  if (c >= 37.3) return { label: "Febrícula", level: "info" };
  if (c < 35) return { label: "Baja", level: "alert" };
  return { label: "Normal", level: "ok" };
}

export function classifyPulse(bpm: number): Classification {
  if (bpm > 120 || bpm < 40) return { label: bpm > 120 ? "Muy alto" : "Muy bajo", level: "alert" };
  if (bpm > 100) return { label: "Alto en reposo", level: "warn" };
  if (bpm < 60) return { label: "Bajo (puede ser normal si hacés deporte)", level: "info" };
  return { label: "Normal en reposo", level: "ok" };
}

export function classify(m: {
  kind: HealthKindKey;
  value1: number;
  value2: number | null;
  context: string | null;
}): Classification | null {
  switch (m.kind) {
    case "presion":
      return m.value2 == null ? null : classifyBloodPressure(m.value1, m.value2);
    case "glucosa":
      return classifyGlucose(m.value1, m.context);
    case "saturacion":
      return classifyOxygen(m.value1);
    case "temperatura":
      return classifyTemperature(m.value1);
    case "pulso":
      return classifyPulse(m.value1);
    default:
      return null;
  }
}

export function formatValue(m: {
  kind: HealthKindKey;
  value1: number;
  value2: number | null;
  value3: number | null;
}) {
  const n = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1).replace(".", ","));
  if (m.kind === "presion") {
    return `${n(m.value1)}/${m.value2 != null ? n(m.value2) : "—"}${m.value3 != null ? ` · ${n(m.value3)} lpm` : ""}`;
  }
  return `${n(m.value1)} ${KIND_INFO[m.kind].unit}`;
}

/** Promedios para mostrar tendencias (sin interpretar). */
export function average(values: number[]) {
  if (!values.length) return null;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

export function toCsv(
  rows: {
    kind: HealthKindKey;
    value1: number;
    value2: number | null;
    value3: number | null;
    context: string | null;
    notes: string | null;
    measured_at: string;
  }[],
  formatWhen: (iso: string) => string,
) {
  const esc = (v: string | number | null) => {
    const s = v == null ? "" : String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = [
    "Fecha",
    "Tipo",
    "Valor",
    "Mínima",
    "Pulso",
    "Unidad",
    "Momento",
    "Referencia",
    "Notas",
  ];
  const lines = rows.map((r) =>
    [
      formatWhen(r.measured_at),
      KIND_INFO[r.kind].label,
      r.value1,
      r.value2,
      r.value3,
      KIND_INFO[r.kind].unit,
      r.context,
      classify(r)?.label ?? "",
      r.notes,
    ]
      .map(esc)
      .join(";"),
  );
  return "﻿" + [head.join(";"), ...lines].join("\n");
}
