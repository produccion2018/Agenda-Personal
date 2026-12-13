import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne } from "@/backend/db.server";
import { requireUser } from "@/backend/auth.server";
import {
  assertAccess,
  assertNotStale,
  removeShares,
  shareColumns,
  sharedWithClause,
  userTimezone,
  type ShareFields,
} from "@/backend/access.server";
import { applyShare } from "@/backend/share.server";
import { syncEventReminder } from "@/backend/reminders.server";
import {
  isoDate,
  optDate,
  optTime,
  recurrence,
  share,
  text,
  title,
  uuid,
  weekdays,
} from "@/backend/validators";

export type CalendarEvent = ShareFields & {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;
  location: string | null;
  category_id: string | null;
  category_name: string | null;
  category_color: string | null;
  start_date: string;
  start_time: string | null;
  end_date: string | null;
  end_time: string | null;
  all_day: boolean;
  timezone: string;
  recurrence: string;
  recurrence_interval: number;
  recurrence_days: number[];
  recurrence_until: string | null;
  alert_minutes: number | null;
  updated_at: string;
};

const EVENT_SELECT = `
  SELECT e.id, e.owner_id, e.title, e.description, e.location, e.category_id,
         c.name AS category_name, c.color AS category_color,
         e.start_date, to_char(e.start_time, 'HH24:MI') AS start_time,
         e.end_date, to_char(e.end_time, 'HH24:MI') AS end_time, e.all_day, e.timezone,
         e.recurrence, e.recurrence_interval, e.recurrence_days, e.recurrence_until, e.alert_minutes, e.updated_at,
         ${shareColumns("event", "$1", "e")}
    FROM calendar_events e LEFT JOIN categories c ON c.id = e.category_id`;

/** Eventos que pueden tener ocurrencias en el rango (la expansión se hace en el cliente). */
export const listEvents = createServerFn({ method: "GET" })
  .validator(z.object({ from: isoDate, to: isoDate }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return query<CalendarEvent>(
      `${EVENT_SELECT}
        WHERE (e.owner_id = $1 OR ${sharedWithClause("event", "$1", "e")})
          AND e.start_date <= $3
          AND (e.recurrence <> 'none' OR coalesce(e.end_date, e.start_date) >= $2)
          AND (e.recurrence_until IS NULL OR e.recurrence_until >= $2)
        ORDER BY e.start_date, e.start_time NULLS FIRST`,
      [me.id, data.from, data.to],
    );
  });

const eventInput = z.object({
  id: uuid.optional(),
  title,
  description: text(4000).nullable().optional(),
  location: text(300).nullable().optional(),
  category_id: uuid.nullable().optional(),
  start_date: isoDate,
  start_time: optTime,
  end_date: optDate,
  end_time: optTime,
  all_day: z.boolean(),
  recurrence,
  recurrence_interval: z.number().int().min(1).max(365),
  recurrence_days: weekdays,
  recurrence_until: optDate,
  alert_minutes: z
    .number()
    .int()
    .min(0)
    .max(60 * 24 * 30)
    .nullable()
    .optional(),
  share,
  expected_updated_at: z.string().datetime().nullable().optional(),
});

export const saveEvent = createServerFn({ method: "POST" })
  .validator(eventInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    if (!data.all_day && !data.start_time)
      throw new Error("Indicá la hora de inicio o marcá 'Todo el día'.");
    const endDate = data.end_date || data.start_date;
    if (endDate < data.start_date)
      throw new Error("La fecha de fin no puede ser anterior al inicio.");
    if (
      !data.all_day &&
      data.end_time &&
      data.start_time &&
      endDate === data.start_date &&
      data.end_time < data.start_time
    ) {
      throw new Error("La hora de fin no puede ser anterior a la de inicio.");
    }
    let isOwner = true;
    let tz = await userTimezone(me.id);
    if (data.id) {
      const access = await assertAccess(me.id, "event", data.id, "edit");
      await assertNotStale("event", data.id, data.expected_updated_at);
      isOwner = access.isOwner;
      tz = await userTimezone(access.ownerId);
    }
    let categoryId: string | null = null;
    if (isOwner && data.category_id) {
      const ok = await queryOne(`SELECT 1 FROM categories WHERE id = $1 AND owner_id = $2`, [
        data.category_id,
        me.id,
      ]);
      categoryId = ok ? data.category_id : null;
    }
    const params = [
      data.title,
      data.description || null,
      data.location || null,
      data.start_date,
      data.all_day ? null : data.start_time || null,
      endDate,
      data.all_day ? null : data.end_time || null,
      data.all_day,
      data.recurrence,
      data.recurrence_interval,
      data.recurrence_days,
      data.recurrence === "none" ? null : data.recurrence_until || null,
      data.alert_minutes ?? null,
    ];
    let id = data.id;
    if (!id) {
      const rows = await query<{ id: string }>(
        `INSERT INTO calendar_events (title, description, location, start_date, start_time, end_date, end_time, all_day,
                                      recurrence, recurrence_interval, recurrence_days, recurrence_until, alert_minutes,
                                      owner_id, category_id, timezone)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
        [...params, me.id, categoryId, tz],
      );
      id = rows[0]!.id;
    } else {
      await query(
        `UPDATE calendar_events SET title=$1, description=$2, location=$3, start_date=$4, start_time=$5, end_date=$6,
                end_time=$7, all_day=$8, recurrence=$9, recurrence_interval=$10, recurrence_days=$11,
                recurrence_until=$12, alert_minutes=$13,
                category_id = CASE WHEN $15 THEN $16::uuid ELSE category_id END, updated_at = now()
          WHERE id = $14`,
        [...params, id, isOwner, categoryId],
      );
    }
    if (isOwner) await applyShare(me, "event", id, data.title, data.share);
    await syncEventReminder(id);
    return { id };
  });

export const deleteEvent = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "event", data.id, "owner");
    await query(`DELETE FROM reminders WHERE source_type = 'event' AND source_id = $1`, [data.id]);
    await removeShares("event", data.id);
    await query(`DELETE FROM calendar_events WHERE id = $1 AND owner_id = $2`, [data.id, me.id]);
    return { ok: true };
  });
