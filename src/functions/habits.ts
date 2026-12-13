import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne } from "@/backend/db.server";
import { requireUser } from "@/backend/auth.server";
import { userTimezone } from "@/backend/access.server";
import { syncHabitReminders } from "@/backend/reminders.server";
import { addDays, todayInTz } from "@/lib/dates";
import { habitStats, type Completion } from "@/lib/habits";
import { hhmm, isoDate, text, uuid, weekdays } from "@/backend/validators";

export type Habit = {
  id: string;
  name: string;
  description: string | null;
  icon: string;
  color: string;
  frequency: "daily" | "weekly" | "custom";
  days_of_week: number[];
  weekly_goal: number;
  times: string[];
  goal_text: string | null;
  is_medication: boolean;
  dose_label: string | null;
  reminder_enabled: boolean;
  archived: boolean;
  created_at: string;
};

export type HabitWithStats = Habit & {
  stats: ReturnType<typeof habitStats>;
  completions: Completion[];
};

export async function loadHabitsWithStats(userId: string, includeArchived = false) {
  const tz = await userTimezone(userId);
  const today = todayInTz(tz);
  const habits = await query<Habit>(
    `SELECT id, name, description, icon, color, frequency, days_of_week, weekly_goal, times, goal_text,
            is_medication, dose_label, reminder_enabled, archived, created_at::text AS created_at
       FROM habits WHERE owner_id = $1 ${includeArchived ? "" : "AND NOT archived"}
      ORDER BY archived, created_at`,
    [userId],
  );
  const completions = await query<Completion & { habit_id: string }>(
    `SELECT habit_id, day, slot, status FROM habit_completions
      WHERE owner_id = $1 AND day >= $2 ORDER BY day`,
    [userId, addDays(today, -400)],
  );
  const result: HabitWithStats[] = habits.map((h) => {
    const own = completions.filter((c) => c.habit_id === h.id);
    // Para la UI solo mandamos los últimos 35 días
    const recent = own
      .filter((c) => c.day >= addDays(today, -35))
      .map(({ day, slot, status }) => ({ day, slot, status }));
    return { ...h, stats: habitStats(h, own, today), completions: recent };
  });
  return { today, habits: result };
}

export const listHabits = createServerFn({ method: "GET" })
  .validator(z.object({ includeArchived: z.boolean().optional() }).optional())
  .handler(async ({ data }) => {
    const me = await requireUser();
    return loadHabitsWithStats(me.id, data?.includeArchived ?? false);
  });

const habitInput = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(1, "El nombre es obligatorio").max(120),
  description: text(1000).nullable().optional(),
  icon: z.string().trim().min(1).max(8),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  frequency: z.enum(["daily", "weekly", "custom"]),
  days_of_week: weekdays,
  weekly_goal: z.number().int().min(1).max(7),
  times: z.array(hhmm).max(12),
  goal_text: text(200).nullable().optional(),
  is_medication: z.boolean(),
  dose_label: text(200).nullable().optional(),
  reminder_enabled: z.boolean(),
});

export const saveHabit = createServerFn({ method: "POST" })
  .validator(habitInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    if (data.frequency === "custom" && data.days_of_week.length === 0) {
      throw new Error("Elegí al menos un día de la semana.");
    }
    if (data.reminder_enabled && data.times.length === 0) {
      throw new Error("Para recibir recordatorios agregá al menos un horario.");
    }
    const times = [...new Set(data.times)].sort();
    const params = [
      data.name,
      data.description || null,
      data.icon,
      data.color,
      data.frequency,
      data.days_of_week,
      data.weekly_goal,
      times,
      data.goal_text || null,
      data.is_medication,
      data.dose_label || null,
      data.reminder_enabled,
    ];
    let id = data.id;
    if (id) {
      const rows = await query<{ id: string }>(
        `UPDATE habits SET name=$1, description=$2, icon=$3, color=$4, frequency=$5, days_of_week=$6, weekly_goal=$7,
                times=$8, goal_text=$9, is_medication=$10, dose_label=$11, reminder_enabled=$12, updated_at=now()
          WHERE id = $13 AND owner_id = $14 RETURNING id`,
        [...params, id, me.id],
      );
      if (!rows[0]) throw new Error("Hábito no encontrado.");
    } else {
      const rows = await query<{ id: string }>(
        `INSERT INTO habits (name, description, icon, color, frequency, days_of_week, weekly_goal, times, goal_text,
                             is_medication, dose_label, reminder_enabled, owner_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [...params, me.id],
      );
      id = rows[0]!.id;
    }
    await syncHabitReminders(id);
    return { id };
  });

export const archiveHabit = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid, archived: z.boolean() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await query(
      `UPDATE habits SET archived = $3, updated_at = now() WHERE id = $1 AND owner_id = $2`,
      [data.id, me.id, data.archived],
    );
    await syncHabitReminders(data.id);
    return { ok: true };
  });

export const deleteHabit = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await query(
      `DELETE FROM reminders WHERE source_type = 'habit' AND source_id = $1 AND owner_id = $2`,
      [data.id, me.id],
    );
    await query(`DELETE FROM habits WHERE id = $1 AND owner_id = $2`, [data.id, me.id]);
    return { ok: true };
  });

/** Registra (o borra, con status null) el cumplimiento de un hábito en un día/horario. */
export const logHabit = createServerFn({ method: "POST" })
  .validator(
    z.object({
      habitId: uuid,
      day: isoDate,
      slot: z.union([hhmm, z.literal("")]),
      status: z.enum(["done", "skipped"]).nullable(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    const habit = await queryOne<{ times: string[] }>(
      `SELECT times FROM habits WHERE id = $1 AND owner_id = $2`,
      [data.habitId, me.id],
    );
    if (!habit) throw new Error("Hábito no encontrado.");
    if (habit.times.length ? !habit.times.includes(data.slot) : data.slot !== "") {
      throw new Error("Horario inválido para este hábito.");
    }
    const today = todayInTz(await userTimezone(me.id));
    if (data.day > today) throw new Error("No se puede registrar un día futuro.");
    if (data.day < addDays(today, -60))
      throw new Error("Solo se pueden corregir los últimos 60 días.");
    if (data.status === null) {
      await query(`DELETE FROM habit_completions WHERE habit_id = $1 AND day = $2 AND slot = $3`, [
        data.habitId,
        data.day,
        data.slot,
      ]);
    } else {
      await query(
        `INSERT INTO habit_completions (habit_id, owner_id, day, slot, status) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (habit_id, day, slot) DO UPDATE SET status = EXCLUDED.status, logged_at = now()`,
        [data.habitId, me.id, data.day, data.slot, data.status],
      );
    }
    return { ok: true };
  });
