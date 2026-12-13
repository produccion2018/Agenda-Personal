import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne } from "@/backend/db.server";
import { requireUser } from "@/backend/auth.server";
import {
  assertAccess,
  removeShares,
  shareColumns,
  sharedWithClause,
  userTimezone,
  type ShareFields,
} from "@/backend/access.server";
import { applyShare } from "@/backend/share.server";
import {
  closeOccurrence,
  dispatchDuePush,
  loadReminder,
  registerFire,
} from "@/backend/reminders.server";
import { partsInTz, zonedToUtc } from "@/lib/dates";
import {
  hhmm,
  isoDate,
  recurrence,
  share,
  text,
  title,
  uuid,
  weekdays,
} from "@/backend/validators";

export type Reminder = ShareFields & {
  id: string;
  owner_id: string;
  title: string;
  notes: string | null;
  remind_at: string;
  snoozed_until: string | null;
  effective_at: string;
  timezone: string;
  local_date: string;
  local_time: string;
  recurrence: string;
  recurrence_interval: number;
  recurrence_days: number[];
  sound: string;
  volume: number | null;
  vibrate: boolean;
  repeat_count: number;
  is_alarm: boolean;
  status: "active" | "done" | "dismissed";
  source_type: "task" | "event" | "habit" | "list_item" | null;
  source_id: string | null;
  source_slot: string | null;
};

const REMINDER_SELECT = `
  SELECT r.id, r.owner_id, r.title, r.notes, r.remind_at, r.snoozed_until,
         coalesce(r.snoozed_until, r.remind_at) AS effective_at, r.timezone,
         to_char(r.remind_at AT TIME ZONE r.timezone, 'YYYY-MM-DD') AS local_date,
         to_char(r.remind_at AT TIME ZONE r.timezone, 'HH24:MI') AS local_time,
         r.recurrence, r.recurrence_interval, r.recurrence_days, r.sound, r.volume, r.vibrate, r.repeat_count,
         r.is_alarm, r.status, r.source_type, r.source_id, r.source_slot,
         ${shareColumns("reminder", "$1", "r")}
    FROM reminders r`;

export const listReminders = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  const [reminders, history] = await Promise.all([
    query<Reminder>(
      `${REMINDER_SELECT}
        WHERE (r.owner_id = $1 OR ${sharedWithClause("reminder", "$1", "r")})
          AND (r.status = 'active' OR r.updated_at > now() - interval '30 days')
        ORDER BY (r.status = 'active') DESC, coalesce(r.snoozed_until, r.remind_at)
        LIMIT 500`,
      [me.id],
    ),
    query<{
      id: number;
      title: string;
      action: string;
      occurrence: string | null;
      created_at: string;
    }>(
      `SELECT id, title, action, occurrence, created_at FROM reminder_history
        WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 60`,
      [me.id],
    ),
  ]);
  return { reminders, history };
});

/**
 * Consulta periódica de los dispositivos con la app abierta:
 * devuelve lo vencido y lo próximo (15 min) para programar la alarma exacta en el navegador.
 * De paso dispara el envío push pendiente (sin cron).
 */
export const getDueReminders = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  // Refuerzo del cron: si pasaron 30 s desde el último despacho en esta instancia, enviar pendientes
  await dispatchDuePush("app").catch((err) => console.error("dispatchDuePush", err));
  return query<Reminder>(
    `${REMINDER_SELECT}
      WHERE (r.owner_id = $1 OR ${sharedWithClause("reminder", "$1", "r")})
        AND r.status = 'active'
        AND coalesce(r.snoozed_until, r.remind_at) <= now() + interval '15 minutes'
        AND coalesce(r.snoozed_until, r.remind_at) > now() - interval '12 hours'
      ORDER BY coalesce(r.snoozed_until, r.remind_at)`,
    [me.id],
  );
});

const reminderInput = z.object({
  id: uuid.optional(),
  title,
  notes: text(2000).nullable().optional(),
  date: isoDate,
  time: hhmm,
  recurrence,
  recurrence_interval: z.number().int().min(1).max(365),
  recurrence_days: weekdays,
  sound: z.string().min(1).max(40),
  volume: z.number().int().min(0).max(100).nullable().optional(),
  vibrate: z.boolean(),
  repeat_count: z.number().int().min(1).max(20),
  is_alarm: z.boolean(),
  share,
});

export const saveReminder = createServerFn({ method: "POST" })
  .validator(reminderInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    let isOwner = true;
    let tz = await userTimezone(me.id);
    if (data.id) {
      const access = await assertAccess(me.id, "reminder", data.id, "edit");
      isOwner = access.isOwner;
      const current = await loadReminder(data.id);
      if (current?.source_type) {
        // Los recordatorios generados por tareas/eventos/hábitos solo permiten ajustar el sonido
        await query(
          `UPDATE reminders SET sound=$2, volume=$3, vibrate=$4, repeat_count=$5, is_alarm=$6, updated_at=now() WHERE id=$1`,
          [
            data.id,
            data.sound,
            data.volume ?? null,
            data.vibrate,
            data.repeat_count,
            data.is_alarm,
          ],
        );
        return { id: data.id };
      }
      tz = current?.timezone ?? tz;
    }
    const remindAt = zonedToUtc(data.date, data.time, tz);
    if (!data.id && data.recurrence === "none" && remindAt.getTime() < Date.now() - 60_000) {
      throw new Error("La fecha y hora ya pasaron. Elegí un momento futuro.");
    }
    const params = [
      data.title,
      data.notes || null,
      remindAt,
      tz,
      data.recurrence,
      data.recurrence_interval,
      data.recurrence_days,
      data.sound,
      data.volume ?? null,
      data.vibrate,
      data.repeat_count,
      data.is_alarm,
    ];
    let id = data.id;
    if (id) {
      await query(
        `UPDATE reminders SET title=$1, notes=$2, remind_at=$3, timezone=$4, recurrence=$5, recurrence_interval=$6,
                recurrence_days=$7, sound=$8, volume=$9, vibrate=$10, repeat_count=$11, is_alarm=$12,
                snoozed_until=NULL, status='active', updated_at=now()
          WHERE id=$13`,
        [...params, id],
      );
    } else {
      const rows = await query<{ id: string }>(
        `INSERT INTO reminders (title, notes, remind_at, timezone, recurrence, recurrence_interval, recurrence_days,
                                sound, volume, vibrate, repeat_count, is_alarm, owner_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [...params, me.id],
      );
      id = rows[0]!.id;
    }
    if (isOwner) await applyShare(me, "reminder", id, data.title, data.share);
    return { id };
  });

export const deleteReminder = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "reminder", data.id, "owner");
    const r = await loadReminder(data.id);
    if (r?.source_type) {
      throw new Error(
        "Este aviso pertenece a una tarea, evento o hábito: quitá la alerta desde ahí.",
      );
    }
    await removeShares("reminder", data.id);
    await query(`DELETE FROM reminders WHERE id = $1 AND owner_id = $2`, [data.id, me.id]);
    return { ok: true };
  });

/** El navegador avisa que mostró la alarma: se registra una sola vez por ocurrencia. */
export const markReminderFired = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "reminder", data.id, "view");
    return { registered: await registerFire(data.id) };
  });

export async function performReminderAction(
  userId: string,
  id: string,
  action: "snooze" | "dismiss" | "done" | "skip",
  minutes = 10,
) {
  await assertAccess(userId, "reminder", id, "edit");
  const r = await loadReminder(id);
  if (!r) throw new Error("Recordatorio no encontrado.");
  const occurrence = r.snoozed_until ?? r.remind_at;
  if (action === "snooze") {
    const until = new Date(Date.now() + minutes * 60_000);
    await query(
      `UPDATE reminders SET snoozed_until = $2, status = 'active', updated_at = now() WHERE id = $1`,
      [id, until],
    );
    await query(
      `INSERT INTO reminder_history (reminder_id, owner_id, title, action, occurrence, details)
       VALUES ($1, $2, $3, 'snoozed', $4, $5)`,
      [id, r.owner_id, r.title, occurrence, `${minutes} min`],
    );
    return { next: until.toISOString() };
  }
  // Si es una toma de medicamento / hábito, registrar el cumplimiento en el día correspondiente
  if (r.source_type === "habit" && r.source_id && (action === "done" || action === "skip")) {
    const day = partsInTz(new Date(r.remind_at), r.timezone).date;
    await query(
      `INSERT INTO habit_completions (habit_id, owner_id, day, slot, status)
       SELECT id, owner_id, $2, $3, $4 FROM habits WHERE id = $1
       ON CONFLICT (habit_id, day, slot) DO UPDATE SET status = EXCLUDED.status, logged_at = now()`,
      [r.source_id, day, r.source_slot ?? "", action === "done" ? "done" : "skipped"],
    );
  }
  const historyAction = action === "done" ? "done" : "dismissed";
  await query(
    `INSERT INTO reminder_history (reminder_id, owner_id, title, action, occurrence, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, r.owner_id, r.title, historyAction, occurrence, action === "skip" ? "Omitido" : null],
  );
  const next = await closeOccurrence(r, action === "done" ? "done" : "dismissed");
  return { next: next?.toISOString() ?? null };
}

export const reminderAction = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: uuid,
      action: z.enum(["snooze", "dismiss", "done", "skip"]),
      minutes: z
        .number()
        .int()
        .min(1)
        .max(24 * 60)
        .optional(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    return performReminderAction(me.id, data.id, data.action, data.minutes);
  });

export const reactivateReminder = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid, date: isoDate, time: hhmm }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "reminder", data.id, "edit");
    const r = await queryOne<{ timezone: string }>(`SELECT timezone FROM reminders WHERE id = $1`, [
      data.id,
    ]);
    const at = zonedToUtc(data.date, data.time, r?.timezone ?? (await userTimezone(me.id)));
    if (at.getTime() < Date.now()) throw new Error("Elegí un momento futuro.");
    await query(
      `UPDATE reminders SET remind_at = $2, snoozed_until = NULL, status = 'active', updated_at = now() WHERE id = $1`,
      [data.id, at],
    );
    return { ok: true };
  });
