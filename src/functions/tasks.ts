import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne, transaction } from "@/backend/db.server";
import { requireUser } from "@/backend/auth.server";
import {
  assertAccess,
  assertNotStale,
  removeShares,
  shareColumns,
  sharedWithClause,
  type ShareFields,
} from "@/backend/access.server";
import { applyShare } from "@/backend/share.server";
import { syncTaskReminder } from "@/backend/reminders.server";
import { nextDate } from "@/lib/recurrence";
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

export type TaskStatus = "pendiente" | "en_progreso" | "completada" | "aplazada" | "cancelada";

export type Task = ShareFields & {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;
  notes: string | null;
  category_id: string | null;
  category_name: string | null;
  category_color: string | null;
  priority: "alta" | "media" | "baja";
  status: TaskStatus;
  due_date: string | null;
  due_time: string | null;
  recurrence: string;
  recurrence_interval: number;
  recurrence_days: number[];
  reminder_minutes: number | null;
  tags: string[];
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  subtasks: { id: string; title: string; done: boolean; position: number }[];
};

export const TASK_SELECT = `
  SELECT t.id, t.owner_id, t.title, t.description, t.notes, t.category_id,
         c.name AS category_name, c.color AS category_color,
         t.priority, t.status, t.due_date, to_char(t.due_time, 'HH24:MI') AS due_time,
         t.recurrence, t.recurrence_interval, t.recurrence_days, t.reminder_minutes, t.tags,
         t.completed_at, t.created_at, t.updated_at,
         coalesce((SELECT json_agg(json_build_object('id', s.id, 'title', s.title, 'done', s.done, 'position', s.position)
                             ORDER BY s.position, s.created_at)
                     FROM task_subtasks s WHERE s.task_id = t.id), '[]'::json) AS subtasks,
         ${shareColumns("task", "$1")}
    FROM tasks t LEFT JOIN categories c ON c.id = t.category_id`;

export const listTasks = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  return query<Task>(
    `${TASK_SELECT}
      WHERE (t.owner_id = $1 OR ${sharedWithClause("task", "$1")})
        AND (t.status NOT IN ('completada', 'cancelada') OR t.updated_at > now() - interval '120 days')
      ORDER BY t.due_date NULLS LAST, t.due_time NULLS LAST, t.created_at DESC
      LIMIT 1000`,
    [me.id],
  );
});

const taskInput = z.object({
  id: uuid.optional(),
  title,
  description: text(4000).nullable().optional(),
  notes: text(8000).nullable().optional(),
  category_id: uuid.nullable().optional(),
  priority: z.enum(["alta", "media", "baja"]),
  status: z.enum(["pendiente", "en_progreso", "completada", "aplazada", "cancelada"]),
  due_date: optDate,
  due_time: optTime,
  recurrence,
  recurrence_interval: z.number().int().min(1).max(365),
  recurrence_days: weekdays,
  reminder_minutes: z
    .number()
    .int()
    .min(0)
    .max(60 * 24 * 30)
    .nullable()
    .optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20),
  subtasks: z
    .array(
      z.object({
        id: uuid.optional(),
        title: z.string().trim().min(1).max(200),
        done: z.boolean(),
      }),
    )
    .max(100),
  share,
  expected_updated_at: z.string().datetime().nullable().optional(),
});

async function assertCategory(userId: string, categoryId: string | null | undefined) {
  if (!categoryId) return null;
  const row = await queryOne(`SELECT 1 FROM categories WHERE id = $1 AND owner_id = $2`, [
    categoryId,
    userId,
  ]);
  return row ? categoryId : null; // categoría ajena: se ignora
}

export const saveTask = createServerFn({ method: "POST" })
  .validator(taskInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    let isOwner = true;
    if (data.id) isOwner = (await assertAccess(me.id, "task", data.id, "edit")).isOwner;
    if (data.id) await assertNotStale("task", data.id, data.expected_updated_at);
    const categoryId = isOwner ? await assertCategory(me.id, data.category_id) : undefined;
    const recurrenceValue = data.due_date ? data.recurrence : "none";

    const id = await transaction(async (q) => {
      const params = [
        data.title,
        data.description || null,
        data.notes || null,
        data.priority,
        data.status,
        data.due_date || null,
        data.due_time || null,
        recurrenceValue,
        data.recurrence_interval,
        data.recurrence_days,
        data.reminder_minutes ?? null,
        data.tags,
      ];
      let taskId = data.id;
      if (!taskId) {
        const rows = await q<{ id: string }>(
          `INSERT INTO tasks (title, description, notes, priority, status, due_date, due_time, recurrence,
                              recurrence_interval, recurrence_days, reminder_minutes, tags, owner_id, category_id,
                              completed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, CASE WHEN $5 = 'completada' THEN now() END)
           RETURNING id`,
          [...params, me.id, categoryId ?? null],
        );
        taskId = rows[0]!.id;
      } else {
        await q(
          `UPDATE tasks SET title=$1, description=$2, notes=$3, priority=$4, status=$5, due_date=$6, due_time=$7,
                  recurrence=$8, recurrence_interval=$9, recurrence_days=$10, reminder_minutes=$11, tags=$12,
                  category_id = CASE WHEN $14 THEN $15::uuid ELSE category_id END,
                  completed_at = CASE WHEN $5 = 'completada' THEN coalesce(completed_at, now()) END,
                  updated_at = now()
            WHERE id = $13`,
          [...params, taskId, isOwner, categoryId ?? null],
        );
      }
      // Subtareas: reemplazo completo conservando ids existentes
      const keep = data.subtasks.filter((s) => s.id).map((s) => s.id!);
      await q(`DELETE FROM task_subtasks WHERE task_id = $1 AND NOT (id = ANY($2::uuid[]))`, [
        taskId,
        keep,
      ]);
      for (const [i, s] of data.subtasks.entries()) {
        if (s.id) {
          await q(
            `UPDATE task_subtasks SET title=$3, done=$4, position=$5 WHERE id=$1 AND task_id=$2`,
            [s.id, taskId, s.title, s.done, i],
          );
        } else {
          await q(
            `INSERT INTO task_subtasks (task_id, title, done, position) VALUES ($1,$2,$3,$4)`,
            [taskId, s.title, s.done, i],
          );
        }
      }
      return taskId;
    });

    if (isOwner) await applyShare(me, "task", id, data.title, data.share);
    await syncTaskReminder(id);
    return { id };
  });

/** Cambia el estado. Si una tarea recurrente se completa, genera la próxima ocurrencia. */
export const setTaskStatus = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: uuid,
      status: z.enum(["pendiente", "en_progreso", "completada", "aplazada", "cancelada"]),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "task", data.id, "edit");
    const task = await queryOne<{
      status: string;
      due_date: string | null;
      recurrence: string;
      recurrence_interval: number;
      recurrence_days: number[];
    }>(
      `SELECT status, due_date, recurrence, recurrence_interval, recurrence_days FROM tasks WHERE id = $1`,
      [data.id],
    );
    if (!task) throw new Error("Tarea no encontrada");

    await query(
      `UPDATE tasks SET status = $2,
              completed_at = CASE WHEN $2 = 'completada' THEN now() END, updated_at = now()
        WHERE id = $1`,
      [data.id, data.status],
    );

    let nextId: string | null = null;
    if (
      data.status === "completada" &&
      task.status !== "completada" &&
      task.recurrence !== "none" &&
      task.due_date
    ) {
      const next = nextDate(
        task.due_date,
        {
          recurrence: task.recurrence,
          interval: task.recurrence_interval,
          days: task.recurrence_days,
        },
        task.due_date,
      );
      if (next) {
        const rows = await query<{ id: string }>(
          `INSERT INTO tasks (owner_id, title, description, notes, category_id, priority, status, due_date, due_time,
                              recurrence, recurrence_interval, recurrence_days, reminder_minutes, tags, parent_series_id)
           SELECT owner_id, title, description, notes, category_id, priority, 'pendiente', $2, due_time,
                  recurrence, recurrence_interval, recurrence_days, reminder_minutes, tags, coalesce(parent_series_id, id)
             FROM tasks WHERE id = $1
           RETURNING id`,
          [data.id, next],
        );
        nextId = rows[0]!.id;
        await query(
          `INSERT INTO task_subtasks (task_id, title, done, position)
           SELECT $2, title, false, position FROM task_subtasks WHERE task_id = $1`,
          [data.id, nextId],
        );
        // La serie sigue compartida con las mismas personas
        await query(
          `INSERT INTO shared_items (owner_id, shared_with_id, item_type, item_id, permission)
           SELECT owner_id, shared_with_id, 'task', $2, permission FROM shared_items
            WHERE item_type = 'task' AND item_id = $1`,
          [data.id, nextId],
        );
        await syncTaskReminder(nextId);
      }
    }
    await syncTaskReminder(data.id);
    return { ok: true, nextId };
  });

export const toggleSubtask = createServerFn({ method: "POST" })
  .validator(z.object({ taskId: uuid, subtaskId: uuid, done: z.boolean() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "task", data.taskId, "edit");
    await query(`UPDATE task_subtasks SET done = $3 WHERE id = $1 AND task_id = $2`, [
      data.subtaskId,
      data.taskId,
      data.done,
    ]);
    await query(`UPDATE tasks SET updated_at = now() WHERE id = $1`, [data.taskId]);
    return { ok: true };
  });

export const duplicateTask = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "task", data.id, "view");
    const rows = await query<{ id: string }>(
      `INSERT INTO tasks (owner_id, title, description, notes, category_id, priority, status, due_date, due_time,
                          recurrence, recurrence_interval, recurrence_days, reminder_minutes, tags)
       SELECT $2, title || ' (copia)', description, notes,
              CASE WHEN owner_id = $2 THEN category_id END, priority, 'pendiente', due_date, due_time,
              recurrence, recurrence_interval, recurrence_days, reminder_minutes, tags
         FROM tasks WHERE id = $1
       RETURNING id`,
      [data.id, me.id],
    );
    const newId = rows[0]!.id;
    await query(
      `INSERT INTO task_subtasks (task_id, title, done, position)
       SELECT $2, title, false, position FROM task_subtasks WHERE task_id = $1`,
      [data.id, newId],
    );
    await syncTaskReminder(newId);
    return { id: newId };
  });

export const deleteTask = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "task", data.id, "owner");
    await query(`DELETE FROM reminders WHERE source_type = 'task' AND source_id = $1`, [data.id]);
    await removeShares("task", data.id);
    await query(`DELETE FROM tasks WHERE id = $1 AND owner_id = $2`, [data.id, me.id]);
    return { ok: true };
  });

export const tasksForRange = createServerFn({ method: "GET" })
  .validator(z.object({ from: isoDate, to: isoDate }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return query<Task>(
      `${TASK_SELECT}
        WHERE (t.owner_id = $1 OR ${sharedWithClause("task", "$1")})
          AND t.due_date BETWEEN $2 AND $3 AND t.status <> 'cancelada'
        ORDER BY t.due_date, t.due_time NULLS LAST`,
      [me.id, data.from, data.to],
    );
  });
