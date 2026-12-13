import { query, queryOne } from "./db.server";
import { audience, userTimezone } from "./access.server";
import { notifyUser, pushConfigured, sendPushToUser } from "./push.server";
import { addDays, partsInTz, zonedToUtc } from "@/lib/dates";
import { nextDate, occursOn } from "@/lib/recurrence";

/**
 * Motor de recordatorios.
 * Las tareas, eventos y hábitos con alerta generan filas en `reminders` (source_type/source_id),
 * así todo el sistema de avisos (campanita, alarma en pantalla, push) usa una sola tabla.
 */

type ReminderRow = {
  id: string;
  owner_id: string;
  title: string;
  notes: string | null;
  remind_at: string;
  snoozed_until: string | null;
  timezone: string;
  recurrence: string;
  recurrence_interval: number;
  recurrence_days: number[];
  source_type: "task" | "event" | "habit" | null;
  source_id: string | null;
  source_slot: string | null;
  status: string;
};

async function upsertSourceReminder(r: {
  ownerId: string;
  title: string;
  notes?: string | null;
  remindAt: Date;
  tz: string;
  sourceType: "task" | "event" | "habit";
  sourceId: string;
  slot?: string | null;
  isAlarm?: boolean;
}) {
  await query(
    `INSERT INTO reminders (owner_id, title, notes, remind_at, timezone, source_type, source_id, source_slot, is_alarm, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active')
     ON CONFLICT (source_type, source_id, coalesce(source_slot, '')) WHERE source_type IS NOT NULL
     DO UPDATE SET title = EXCLUDED.title, notes = EXCLUDED.notes, remind_at = EXCLUDED.remind_at,
                   timezone = EXCLUDED.timezone, snoozed_until = NULL, status = 'active', updated_at = now()`,
    [
      r.ownerId,
      r.title,
      r.notes ?? null,
      r.remindAt,
      r.tz,
      r.sourceType,
      r.sourceId,
      r.slot ?? null,
      r.isAlarm ?? false,
    ],
  );
}

async function deleteSourceReminders(sourceType: string, sourceId: string, keepSlots?: string[]) {
  if (keepSlots && keepSlots.length) {
    await query(
      `DELETE FROM reminders WHERE source_type = $1 AND source_id = $2 AND NOT (coalesce(source_slot, '') = ANY($3))`,
      [sourceType, sourceId, keepSlots],
    );
  } else {
    await query(`DELETE FROM reminders WHERE source_type = $1 AND source_id = $2`, [
      sourceType,
      sourceId,
    ]);
  }
}

// ───────────── Tareas ─────────────
export async function syncTaskReminder(taskId: string) {
  const t = await queryOne<{
    id: string;
    owner_id: string;
    title: string;
    due_date: string | null;
    due_time: string | null;
    reminder_minutes: number | null;
    status: string;
  }>(
    `SELECT id, owner_id, title, due_date, to_char(due_time, 'HH24:MI') AS due_time, reminder_minutes, status
       FROM tasks WHERE id = $1`,
    [taskId],
  );
  if (
    !t ||
    t.reminder_minutes == null ||
    !t.due_date ||
    ["completada", "cancelada"].includes(t.status)
  ) {
    await deleteSourceReminders("task", taskId);
    return;
  }
  const tz = await userTimezone(t.owner_id);
  const due = zonedToUtc(t.due_date, t.due_time ?? "09:00", tz);
  await upsertSourceReminder({
    ownerId: t.owner_id,
    title: `Tarea: ${t.title}`,
    notes: t.due_time ? `Vence ${t.due_date} a las ${t.due_time}` : `Vence ${t.due_date}`,
    remindAt: new Date(due.getTime() - t.reminder_minutes * 60_000),
    tz,
    sourceType: "task",
    sourceId: t.id,
  });
}

// ───────────── Eventos ─────────────
type EventRow = {
  id: string;
  owner_id: string;
  title: string;
  location: string | null;
  start_date: string;
  start_time: string | null;
  all_day: boolean;
  timezone: string;
  recurrence: string;
  recurrence_interval: number;
  recurrence_days: number[];
  recurrence_until: string | null;
  alert_minutes: number | null;
};

async function loadEvent(id: string) {
  return queryOne<EventRow>(
    `SELECT id, owner_id, title, location, start_date, to_char(start_time, 'HH24:MI') AS start_time, all_day,
            timezone, recurrence, recurrence_interval, recurrence_days, recurrence_until, alert_minutes
       FROM calendar_events WHERE id = $1`,
    [id],
  );
}

function eventAlertAt(e: EventRow, date: string) {
  const start = zonedToUtc(date, e.all_day ? "09:00" : (e.start_time ?? "09:00"), e.timezone);
  return new Date(start.getTime() - (e.alert_minutes ?? 0) * 60_000);
}

/** Primera ocurrencia (desde `afterDate` exclusive, o la vigente) cuya alerta todavía no pasó. */
function nextEventOccurrence(e: EventRow, afterDate: string | null) {
  const rule = {
    recurrence: e.recurrence,
    interval: e.recurrence_interval,
    days: e.recurrence_days,
    until: e.recurrence_until,
  };
  const now = Date.now();
  let date: string | null = afterDate ? nextDate(e.start_date, rule, afterDate) : e.start_date;
  if (!afterDate && e.recurrence !== "none") {
    // Arrancar por la ocurrencia de ayer para no perder alertas del día
    const today = partsInTz(new Date(), e.timezone).date;
    const from = addDays(today, -1);
    date = occursOn(e.start_date, rule, from) ? from : nextDate(e.start_date, rule, from);
  }
  for (let i = 0; date && i < 500; i++) {
    if (eventAlertAt(e, date).getTime() > now - 60_000) return date;
    date = nextDate(e.start_date, rule, date);
  }
  return date && !afterDate && e.recurrence === "none" ? date : null;
}

export async function syncEventReminder(eventId: string) {
  const e = await loadEvent(eventId);
  if (!e || e.alert_minutes == null) {
    await deleteSourceReminders("event", eventId);
    return;
  }
  const date = nextEventOccurrence(e, null);
  if (!date) {
    await deleteSourceReminders("event", eventId);
    return;
  }
  await upsertSourceReminder({
    ownerId: e.owner_id,
    title: e.title,
    notes: `${e.all_day ? "Todo el día" : `A las ${e.start_time}`}${e.location ? ` · ${e.location}` : ""}`,
    remindAt: eventAlertAt(e, date),
    tz: e.timezone,
    sourceType: "event",
    sourceId: e.id,
  });
}

// ───────────── Hábitos ─────────────
type HabitRow = {
  id: string;
  owner_id: string;
  name: string;
  frequency: string;
  days_of_week: number[];
  times: string[];
  reminder_enabled: boolean;
  archived: boolean;
  is_medication: boolean;
  dose_label: string | null;
};

export function habitScheduledOn(h: { frequency: string; days_of_week: number[] }, dow: number) {
  if (h.frequency === "custom") return h.days_of_week.includes(dow);
  return true; // diario y semanal (meta semanal) se pueden cumplir cualquier día
}

function nextHabitSlot(h: HabitRow, time: string, tz: string, afterDate: string | null) {
  let date = afterDate ? addDays(afterDate, 1) : partsInTz(new Date(), tz).date;
  for (let i = 0; i < 14; i++) {
    const dow = new Date(date + "T00:00:00Z").getUTCDay();
    const at = zonedToUtc(date, time, tz);
    if (habitScheduledOn(h, dow) && (afterDate || at.getTime() > Date.now() - 60_000)) return at;
    date = addDays(date, 1);
  }
  return null;
}

export async function syncHabitReminders(habitId: string) {
  const h = await queryOne<HabitRow>(
    `SELECT id, owner_id, name, frequency, days_of_week, times, reminder_enabled, archived, is_medication, dose_label
       FROM habits WHERE id = $1`,
    [habitId],
  );
  if (!h || !h.reminder_enabled || h.archived || h.times.length === 0) {
    await deleteSourceReminders("habit", habitId);
    return;
  }
  const tz = await userTimezone(h.owner_id);
  await deleteSourceReminders("habit", habitId, h.times);
  for (const time of h.times) {
    const at = nextHabitSlot(h, time, tz, null);
    if (!at) continue;
    await upsertSourceReminder({
      ownerId: h.owner_id,
      title: h.is_medication ? `Medicamento: ${h.name}` : h.name,
      notes:
        h.is_medication && h.dose_label
          ? `Indicación registrada: ${h.dose_label}`
          : `Hábito de las ${time}`,
      remindAt: at,
      tz,
      sourceType: "habit",
      sourceId: h.id,
      slot: time,
      isAlarm: h.is_medication,
    });
  }
}

// ───────────── Avance de recordatorios ─────────────

/** Calcula la próxima ocurrencia de un recordatorio (o null si no se repite). */
export async function computeNextOccurrence(r: ReminderRow): Promise<Date | null> {
  const local = partsInTz(new Date(r.remind_at), r.timezone);
  if (r.source_type === "task") return null;
  if (r.source_type === "event" && r.source_id) {
    const e = await loadEvent(r.source_id);
    if (!e || e.alert_minutes == null || e.recurrence === "none") return null;
    // Fecha del evento al que pertenecía la alerta actual
    const eventStart = new Date(new Date(r.remind_at).getTime() + e.alert_minutes * 60_000);
    const eventDate = partsInTz(eventStart, e.timezone).date;
    const rule = {
      recurrence: e.recurrence,
      interval: e.recurrence_interval,
      days: e.recurrence_days,
      until: e.recurrence_until,
    };
    const next = nextDate(e.start_date, rule, eventDate);
    return next ? eventAlertAt(e, next) : null;
  }
  if (r.source_type === "habit" && r.source_id && r.source_slot) {
    const h = await queryOne<HabitRow>(
      `SELECT id, owner_id, name, frequency, days_of_week, times, reminder_enabled, archived, is_medication, dose_label
         FROM habits WHERE id = $1`,
      [r.source_id],
    );
    if (!h || !h.reminder_enabled || h.archived) return null;
    return nextHabitSlot(h, r.source_slot, r.timezone, local.date);
  }
  if (r.recurrence === "none") return null;
  const rule = {
    recurrence: r.recurrence,
    interval: r.recurrence_interval,
    days: r.recurrence_days,
  };
  let date = nextDate(local.date, rule, local.date);
  // Saltar ocurrencias que ya pasaron (por ejemplo si el usuario estuvo días sin abrir la app)
  for (let i = 0; date && i < 400; i++) {
    const at = zonedToUtc(date, local.time, r.timezone);
    if (at.getTime() > Date.now()) return at;
    date = nextDate(local.date, rule, date);
  }
  return null;
}

export async function loadReminder(id: string) {
  return queryOne<ReminderRow>(
    `SELECT id, owner_id, title, notes, remind_at, snoozed_until, timezone, recurrence, recurrence_interval,
            recurrence_days, source_type, source_id, source_slot, status
       FROM reminders WHERE id = $1`,
    [id],
  );
}

/** Cierra la ocurrencia actual: avanza a la próxima o marca como terminado. */
export async function closeOccurrence(r: ReminderRow, finalStatus: "done" | "dismissed") {
  const next = await computeNextOccurrence(r);
  if (next) {
    await query(
      `UPDATE reminders SET remind_at = $2, snoozed_until = NULL, status = 'active', updated_at = now() WHERE id = $1`,
      [r.id, next],
    );
  } else {
    await query(
      `UPDATE reminders SET status = $2, snoozed_until = NULL, updated_at = now() WHERE id = $1`,
      [r.id, finalStatus],
    );
  }
  return next;
}

// ───────────── Disparo y envío push ─────────────

/**
 * Registra el disparo de una ocurrencia (una sola vez por ocurrencia):
 * historial + notificación en la campanita de cada persona involucrada.
 */
export async function registerFire(reminderId: string) {
  const rows = await query<{
    id: string;
    owner_id: string;
    title: string;
    notes: string | null;
    eff: string;
  }>(
    `UPDATE reminders SET last_fired_for = coalesce(snoozed_until, remind_at)
      WHERE id = $1 AND status = 'active'
        AND coalesce(snoozed_until, remind_at) <= now() + interval '30 seconds'
        AND last_fired_for IS DISTINCT FROM coalesce(snoozed_until, remind_at)
      RETURNING id, owner_id, title, notes, coalesce(snoozed_until, remind_at) AS eff`,
    [reminderId],
  );
  const r = rows[0];
  if (!r) return false;
  await query(
    `INSERT INTO reminder_history (reminder_id, owner_id, title, action, occurrence) VALUES ($1, $2, $3, 'fired', $4)`,
    [r.id, r.owner_id, r.title, r.eff],
  );
  for (const uid of await audience("reminder", r.id, r.owner_id)) {
    await notifyUser(uid, {
      kind: "reminder",
      title: r.title,
      body: r.notes ?? undefined,
      link: "/recordatorios",
      refId: r.id,
    });
  }
  return true;
}

let lastDispatch = 0;

/**
 * Envía push de los recordatorios vencidos que todavía no se enviaron.
 * No usa cron: se ejecuta de forma oportunista cada vez que alguno de los dispositivos
 * con la app abierta consulta al servidor (como máximo cada 30 s por instancia),
 * y también puede invocarse en /api/push/dispatch.
 */
export async function dispatchDuePush(force = false) {
  if (!force && Date.now() - lastDispatch < 30_000) return 0;
  lastDispatch = Date.now();
  if (!pushConfigured()) return 0;
  const due = await query<{
    id: string;
    owner_id: string;
    title: string;
    notes: string | null;
    eff: string;
    is_alarm: boolean;
    vibrate: boolean;
  }>(
    `UPDATE reminders SET pushed_for = coalesce(snoozed_until, remind_at)
      WHERE status = 'active'
        AND coalesce(snoozed_until, remind_at) <= now()
        AND coalesce(snoozed_until, remind_at) > now() - interval '3 hours'
        AND pushed_for IS DISTINCT FROM coalesce(snoozed_until, remind_at)
      RETURNING id, owner_id, title, notes, coalesce(snoozed_until, remind_at) AS eff, is_alarm, vibrate`,
  );
  let sent = 0;
  for (const r of due) {
    await registerFire(r.id);
    for (const uid of await audience("reminder", r.id, r.owner_id)) {
      sent += await sendPushToUser(uid, {
        title: r.title,
        body: r.notes ?? "Recordatorio",
        url: "/recordatorios",
        tag: `rem-${r.id}`,
        reminderId: r.id,
        requireInteraction: true,
        vibrate: r.vibrate,
      });
    }
    await query(
      `INSERT INTO reminder_history (reminder_id, owner_id, title, action, occurrence) VALUES ($1, $2, $3, 'pushed', $4)`,
      [r.id, r.owner_id, r.title, r.eff],
    );
  }
  return sent;
}
