import { createServerFn } from "@tanstack/react-start";
import { query, queryOne } from "@/backend/db.server";
import { requireUser } from "@/backend/auth.server";
import { sharedWithClause } from "@/backend/access.server";
import { TASK_SELECT, type Task } from "./tasks";
import { loadHabitsWithStats } from "./habits";
import { loadRoutines } from "./routines";
import { addDays, partsInTz, startOfWeek } from "@/lib/dates";
import { expandDates } from "@/lib/recurrence";
import { isScheduled, slotsOf } from "@/lib/habits";
import { dueListItems } from "@/backend/lists.server";

/** Todo lo que necesita el panel principal, calculado con los datos reales del usuario. */
export const getDashboard = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  const prefs = await queryOne<{ timezone: string; week_starts_on: number }>(
    `SELECT timezone, week_starts_on FROM user_preferences WHERE user_id = $1`,
    [me.id],
  );
  const tz = prefs?.timezone ?? "America/Argentina/Buenos_Aires";
  const now = partsInTz(new Date(), tz);
  const today = now.date;
  const weekStart = startOfWeek(today, prefs?.week_starts_on ?? 1);
  const weekEnd = addDays(weekStart, 6);
  const horizon = addDays(today, 7);

  const visibleTask = `(t.owner_id = $1 OR ${sharedWithClause("task", "$1")})`;

  const [
    openTasks,
    completedToday,
    weekTasks,
    events,
    reminders,
    notes,
    unread,
    habitsData,
    routines,
  ] = await Promise.all([
    query<Task>(
      `${TASK_SELECT} WHERE ${visibleTask} AND t.status IN ('pendiente', 'en_progreso', 'aplazada')
          AND (t.due_date IS NULL OR t.due_date <= $2)
          ORDER BY t.due_date NULLS LAST, t.due_time NULLS LAST LIMIT 200`,
      [me.id, horizon],
    ),
    query<Task>(
      `${TASK_SELECT} WHERE ${visibleTask} AND t.status = 'completada'
          AND (t.completed_at AT TIME ZONE $2)::date = $3::date
          ORDER BY t.completed_at DESC LIMIT 20`,
      [me.id, tz, today],
    ),
    queryOne<{ total: number; done: number }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE t.status = 'completada')::int AS done
           FROM tasks t WHERE ${visibleTask} AND t.status <> 'cancelada' AND t.due_date BETWEEN $2 AND $3`,
      [me.id, weekStart, weekEnd],
    ),
    query<{
      id: string;
      title: string;
      location: string | null;
      start_date: string;
      start_time: string | null;
      all_day: boolean;
      recurrence: string;
      recurrence_interval: number;
      recurrence_days: number[];
      recurrence_until: string | null;
      category_color: string | null;
      is_owner: boolean;
      owner_name: string;
    }>(
      `SELECT e.id, e.title, e.location, e.start_date, to_char(e.start_time, 'HH24:MI') AS start_time, e.all_day,
                e.recurrence, e.recurrence_interval, e.recurrence_days, e.recurrence_until,
                c.color AS category_color, (e.owner_id = $1) AS is_owner,
                (SELECT name FROM users WHERE id = e.owner_id) AS owner_name
           FROM calendar_events e LEFT JOIN categories c ON c.id = e.category_id
          WHERE (e.owner_id = $1 OR ${sharedWithClause("event", "$1", "e")})
            AND e.start_date <= $3
            AND (e.recurrence <> 'none' OR coalesce(e.end_date, e.start_date) >= $2)
            AND (e.recurrence_until IS NULL OR e.recurrence_until >= $2)`,
      [me.id, today, horizon],
    ),
    query<{
      id: string;
      title: string;
      effective_at: string;
      is_alarm: boolean;
      source_type: string | null;
    }>(
      `SELECT r.id, r.title, coalesce(r.snoozed_until, r.remind_at) AS effective_at, r.is_alarm, r.source_type
           FROM reminders r
          WHERE (r.owner_id = $1 OR ${sharedWithClause("reminder", "$1", "r")}) AND r.status = 'active'
            AND coalesce(r.snoozed_until, r.remind_at) <= now() + interval '3 days'
          ORDER BY coalesce(r.snoozed_until, r.remind_at) LIMIT 8`,
      [me.id],
    ),
    query<{
      id: string;
      title: string;
      content: string;
      updated_at: string;
      favorite: boolean;
      has_audio: boolean;
    }>(
      `SELECT n.id, n.title, left(n.content, 160) AS content, n.updated_at, n.favorite,
                EXISTS (SELECT 1 FROM note_attachments a WHERE a.note_id = n.id) AS has_audio
           FROM notes n WHERE n.owner_id = $1 OR ${sharedWithClause("note", "$1", "n")}
          ORDER BY n.updated_at DESC LIMIT 4`,
      [me.id],
    ),
    queryOne<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
      [me.id],
    ),
    loadHabitsWithStats(me.id),
    loadRoutines(me.id, today),
  ]);

  const listDue = await dueListItems(me.id, today, addDays(today, 1));

  // Recordatorios sueltos (no los generados por tareas/eventos/hábitos) de hoy y mañana
  const dayReminders = await query<{
    id: string;
    title: string;
    effective_at: string;
    is_alarm: boolean;
  }>(
    `SELECT r.id, r.title, coalesce(r.snoozed_until, r.remind_at) AS effective_at, r.is_alarm
       FROM reminders r
      WHERE (r.owner_id = $1 OR ${sharedWithClause("reminder", "$1", "r")}) AND r.status = 'active'
        AND r.source_type IS NULL
        AND (coalesce(r.snoozed_until, r.remind_at) AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date
      ORDER BY coalesce(r.snoozed_until, r.remind_at) LIMIT 50`,
    [me.id, tz, today, addDays(today, 1)],
  );

  // Ocurrencias de eventos de los próximos 7 días
  const allOccurrences = events.flatMap((e) =>
    expandDates(
      e.start_date,
      {
        recurrence: e.recurrence,
        interval: e.recurrence_interval,
        days: e.recurrence_days,
        until: e.recurrence_until,
      },
      today,
      horizon,
    ).map((date) => ({ ...e, date })),
  );

  /** Lo que hay cada día (hoy y mañana): tareas, eventos y recordatorios en orden horario. */
  type AgendaItem = {
    kind: "task" | "event" | "reminder" | "list_item";
    id: string;
    list_id?: string;
    title: string;
    time: string | null;
    detail: string | null;
    owner: string | null;
    priority?: string;
  };
  const agendaFor = (date: string): AgendaItem[] => {
    const items: AgendaItem[] = [
      ...allOccurrences
        .filter((o) => o.date === date)
        .map((o) => ({
          kind: "event" as const,
          id: o.id,
          title: o.title,
          time: o.all_day ? null : o.start_time,
          detail: o.location,
          owner: o.is_owner ? null : o.owner_name,
        })),
      ...openTasks
        .filter((t) => t.due_date === date)
        .map((t) => ({
          kind: "task" as const,
          id: t.id,
          title: t.title,
          time: t.due_time ? t.due_time.slice(0, 5) : null,
          detail: null,
          owner: t.is_owner ? null : t.owner_name,
          priority: t.priority,
        })),
      ...dayReminders
        .filter((r) => partsInTz(new Date(r.effective_at), tz).date === date)
        .map((r) => ({
          kind: "reminder" as const,
          id: r.id,
          title: r.title,
          time: partsInTz(new Date(r.effective_at), tz).time,
          detail: r.is_alarm ? "Alarma" : null,
          owner: null,
        })),
      ...listDue
        .filter((i) => i.due_date === date)
        .map((i) => ({
          kind: "list_item" as const,
          id: i.id,
          list_id: i.list_id,
          title: i.title,
          time: i.remind_at ? partsInTz(new Date(i.remind_at), tz).time : null,
          detail: i.list_title,
          owner: null,
        })),
    ];
    // Primero lo de todo el día, después por hora
    return items.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
  };

  const occurrences = events
    .flatMap((e) =>
      expandDates(
        e.start_date,
        {
          recurrence: e.recurrence,
          interval: e.recurrence_interval,
          days: e.recurrence_days,
          until: e.recurrence_until,
        },
        today,
        horizon,
      ).map((date) => ({ ...e, date })),
    )
    .filter((o) => o.date > today || o.all_day || !o.start_time || o.start_time >= now.time)
    .sort((a, b) => (a.date + (a.start_time ?? "")).localeCompare(b.date + (b.start_time ?? "")))
    .slice(0, 8);

  // Progreso semanal de hábitos
  let habitExpected = 0;
  let habitDone = 0;
  for (const h of habitsData.habits) {
    const slots = slotsOf(h).length;
    if (h.frequency === "weekly") {
      habitExpected += h.weekly_goal;
      habitDone += Math.min(h.weekly_goal, h.stats.thisWeek);
      continue;
    }
    for (let d = weekStart; d <= today; d = addDays(d, 1)) {
      if (d < h.created_at.slice(0, 10) || !isScheduled(h, d)) continue;
      habitExpected += slots;
      habitDone += Math.min(
        slots,
        h.completions.filter((c) => c.day === d && c.status === "done").length,
      );
    }
  }

  return {
    today,
    time: now.time,
    timezone: tz,
    tasks: {
      overdue: openTasks.filter((t) => t.due_date && t.due_date < today),
      today: openTasks.filter((t) => t.due_date === today),
      upcoming: openTasks.filter((t) => t.due_date && t.due_date > today),
      noDate: openTasks.filter((t) => !t.due_date).slice(0, 5),
      completedToday,
    },
    week: {
      start: weekStart,
      end: weekEnd,
      tasksTotal: weekTasks?.total ?? 0,
      tasksDone: weekTasks?.done ?? 0,
      habitExpected,
      habitDone,
    },
    events: occurrences,
    agenda: { today: agendaFor(today), tomorrow: agendaFor(addDays(today, 1)) },
    reminders,
    notes,
    unread: unread?.n ?? 0,
    habits: habitsData.habits.filter((h) => h.stats.scheduledToday),
    routines,
  };
});
