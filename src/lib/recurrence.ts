import { addDays, addMonths, dayOfWeek, diffDays } from "./dates";

/**
 * Reglas de repetición compartidas por tareas, eventos y recordatorios.
 * none | daily | weekdays | weekly | custom (días de la semana) | monthly | yearly
 */
export type Recurrence = "none" | "daily" | "weekdays" | "weekly" | "custom" | "monthly" | "yearly";

export const RECURRENCE_LABEL: Record<Recurrence, string> = {
  none: "No se repite",
  daily: "Todos los días",
  weekdays: "Días hábiles (lun a vie)",
  weekly: "Cada semana",
  custom: "Días específicos",
  monthly: "Cada mes",
  yearly: "Cada año",
};

export type RecurrenceRule = {
  recurrence: Recurrence | string;
  interval?: number | null;
  days?: number[] | null;
  until?: string | null;
};

function monthsBetween(a: string, b: string) {
  const [ay, am] = a.split("-").map(Number) as [number, number];
  const [by, bm] = b.split("-").map(Number) as [number, number];
  return (by - ay) * 12 + (bm - am);
}

/** ¿La serie que empieza en `start` tiene una ocurrencia el día `day`? */
export function occursOn(start: string, rule: RecurrenceRule, day: string) {
  if (day < start) return false;
  if (rule.until && day > rule.until) return false;
  const interval = Math.max(1, rule.interval ?? 1);
  const diff = diffDays(day, start);
  switch (rule.recurrence) {
    case "daily":
      return diff % interval === 0;
    case "weekdays": {
      const dow = dayOfWeek(day);
      return dow >= 1 && dow <= 5;
    }
    case "weekly":
      return diff % 7 === 0 && (diff / 7) % interval === 0;
    case "custom": {
      const days = rule.days?.length ? rule.days : [dayOfWeek(start)];
      if (!days.includes(dayOfWeek(day))) return false;
      return Math.floor(diff / 7) % interval === 0;
    }
    case "monthly": {
      const months = monthsBetween(start, day);
      if (months % interval !== 0) return false;
      return addMonths(start, months) === day;
    }
    case "yearly": {
      const months = monthsBetween(start, day);
      if (months % (12 * interval) !== 0) return false;
      return addMonths(start, months) === day;
    }
    default:
      return diff === 0;
  }
}

/** Fechas de la serie dentro de [from, to]. */
export function expandDates(start: string, rule: RecurrenceRule, from: string, to: string) {
  const out: string[] = [];
  if (rule.recurrence === "none" || !rule.recurrence) {
    if (start >= from && start <= to) out.push(start);
    return out;
  }
  let day = from < start ? start : from;
  let guard = 0;
  while (day <= to && guard < 800) {
    if (occursOn(start, rule, day)) out.push(day);
    day = addDays(day, 1);
    guard++;
  }
  return out;
}

/** Próxima fecha de la serie estrictamente posterior a `after`. */
export function nextDate(start: string, rule: RecurrenceRule, after: string): string | null {
  if (rule.recurrence === "none" || !rule.recurrence) return null;
  let day = addDays(after < start ? addDays(start, -1) : after, 1);
  for (let i = 0; i < 800; i++) {
    if (rule.until && day > rule.until) return null;
    if (occursOn(start, rule, day)) return day;
    day = addDays(day, 1);
  }
  return null;
}
