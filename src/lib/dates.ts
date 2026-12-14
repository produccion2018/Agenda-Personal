/**
 * Utilidades de fechas compartidas entre cliente y servidor.
 * Las fechas "de calendario" se manejan como texto ISO (YYYY-MM-DD) y las horas como HH:MM,
 * siempre interpretadas en la zona horaria del usuario.
 */

export const DEFAULT_TZ = "America/Argentina/Buenos_Aires";

export function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Partes de fecha/hora de un instante en una zona horaria. */
export function partsInTz(date: Date, tz: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) p[part.type] = part.value;
  return {
    date: `${p["year"]}-${p["month"]}-${p["day"]}`,
    time: `${p["hour"]}:${p["minute"]}`,
    seconds: Number(p["second"] ?? 0),
  };
}

export function todayInTz(tz: string) {
  return partsInTz(new Date(), tz).date;
}

/** Convierte fecha + hora locales de una zona horaria al instante UTC correspondiente. */
export function zonedToUtc(dateISO: string, time: string, tz: string): Date {
  const [y, m, d] = dateISO.split("-").map(Number) as [number, number, number];
  const [hh, mm] = (time || "00:00").split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  // Calcular el desfase de la zona en ese momento (dos pasadas por cambios de horario)
  let ts = guess;
  for (let i = 0; i < 2; i++) {
    const p = partsInTz(new Date(ts), tz);
    const [py, pm, pd] = p.date.split("-").map(Number) as [number, number, number];
    const [ph, pmin] = p.time.split(":").map(Number) as [number, number];
    const asUtc = Date.UTC(py, pm - 1, pd, ph, pmin);
    ts = ts + (guess - asUtc);
  }
  return new Date(ts);
}

function toUTCDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUTCDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number) {
  const d = toUTCDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUTCDate(d);
}

export function addMonths(iso: string, n: number) {
  const d = toUTCDate(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = daysInMonth(d.getUTCFullYear(), d.getUTCMonth());
  d.setUTCDate(Math.min(day, last));
  return fromUTCDate(d);
}

export function daysInMonth(year: number, monthIndex: number) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/** 0 = domingo … 6 = sábado */
export function dayOfWeek(iso: string) {
  return toUTCDate(iso).getUTCDay();
}

export function diffDays(a: string, b: string) {
  return Math.round((toUTCDate(a).getTime() - toUTCDate(b).getTime()) / 86_400_000);
}

export function startOfWeek(iso: string, weekStartsOn: number) {
  const dow = dayOfWeek(iso);
  const diff = (dow - weekStartsOn + 7) % 7;
  return addDays(iso, -diff);
}

export function startOfMonth(iso: string) {
  return iso.slice(0, 8) + "01";
}

export function endOfMonth(iso: string) {
  const d = toUTCDate(iso);
  return fromUTCDate(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
}

export const WEEKDAYS_SHORT = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
export const WEEKDAYS_LONG = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];
export const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

export function formatDate(iso: string | null | undefined, fmt = "dd/MM/yyyy") {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return fmt
    .replace("yyyy", y ?? "")
    .replace("MM", m ?? "")
    .replace("dd", d ?? "");
}

/** "martes 15 de diciembre" */
export function formatLong(iso: string, withYear = false) {
  const d = toUTCDate(iso);
  const base = `${WEEKDAYS_LONG[d.getUTCDay()]} ${d.getUTCDate()} de ${MONTHS[d.getUTCMonth()]}`;
  return withYear ? `${base} de ${d.getUTCFullYear()}` : base;
}

export function formatShort(iso: string) {
  const d = toUTCDate(iso);
  return `${WEEKDAYS_SHORT[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]!.slice(0, 3)}`;
}

/** Etiqueta relativa: Hoy, Mañana, Ayer o fecha corta. */
export function relativeDay(iso: string, today: string) {
  const diff = diffDays(iso, today);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Mañana";
  if (diff === -1) return "Ayer";
  return formatShort(iso);
}

export function formatTime(time: string | null | undefined) {
  return time ? time.slice(0, 5) : "";
}

/** Formatea un instante (timestamptz) en la zona del usuario. */
export function formatInstant(value: string | Date, tz: string, fmt = "dd/MM/yyyy") {
  const p = partsInTz(new Date(value), tz);
  return `${formatDate(p.date, fmt)} ${p.time}`;
}

export function greeting(time: string) {
  const h = Number(time.slice(0, 2));
  if (h < 6) return "Buenas noches";
  if (h < 13) return "Buen día";
  if (h < 20) return "Buenas tardes";
  return "Buenas noches";
}

/** Zona horaria del dispositivo (respaldo mientras no se conocen las preferencias de la cuenta). */
export function localTz() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Argentina/Buenos_Aires";
  } catch {
    return "America/Argentina/Buenos_Aires";
  }
}
