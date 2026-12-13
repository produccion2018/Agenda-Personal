import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, transaction } from "@/backend/db.server";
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
import { addDays, todayInTz } from "@/lib/dates";
import { isoDate, share, uuid } from "@/backend/validators";

export type Routine = ShareFields & {
  id: string;
  owner_id: string;
  name: string;
  kind: "checklist" | "manana" | "noche" | "personalizada";
  icon: string;
  position: number;
  items: {
    id: string;
    title: string;
    position: number;
    checked: boolean;
    checked_by_name: string | null;
  }[];
};

export async function loadRoutines(userId: string, day: string) {
  return query<Routine>(
    `SELECT r.id, r.owner_id, r.name, r.kind, r.icon, r.position,
            coalesce((SELECT json_agg(json_build_object(
                        'id', i.id, 'title', i.title, 'position', i.position,
                        'checked', (c.item_id IS NOT NULL),
                        'checked_by_name', (SELECT u.name FROM users u WHERE u.id = c.checked_by))
                      ORDER BY i.position, i.created_at)
                        FROM routine_items i
                        LEFT JOIN routine_checks c ON c.item_id = i.id AND c.day = $2
                       WHERE i.routine_id = r.id), '[]'::json) AS items,
            ${shareColumns("routine", "$1", "r")}
       FROM routines r
      WHERE r.owner_id = $1 OR ${sharedWithClause("routine", "$1", "r")}
      ORDER BY r.position, r.created_at`,
    [userId, day],
  );
}

export const listRoutines = createServerFn({ method: "GET" })
  .validator(z.object({ day: isoDate.optional() }).optional())
  .handler(async ({ data }) => {
    const me = await requireUser();
    const today = todayInTz(await userTimezone(me.id));
    let day = data?.day ?? today;
    if (day > today || day < addDays(today, -60)) day = today;
    return { day, today, routines: await loadRoutines(me.id, day) };
  });

export const saveRoutine = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: uuid.optional(),
      name: z.string().trim().min(1, "Poné un nombre a la lista").max(80),
      kind: z.enum(["checklist", "manana", "noche", "personalizada"]),
      icon: z.string().trim().min(1).max(8),
      items: z
        .array(z.object({ id: uuid.optional(), title: z.string().trim().min(1).max(200) }))
        .max(60),
      share,
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    let isOwner = true;
    if (data.id) isOwner = (await assertAccess(me.id, "routine", data.id, "edit")).isOwner;
    const id = await transaction(async (q) => {
      let routineId = data.id;
      if (routineId) {
        await q(`UPDATE routines SET name=$2, kind=$3, icon=$4, updated_at=now() WHERE id=$1`, [
          routineId,
          data.name,
          data.kind,
          data.icon,
        ]);
      } else {
        const rows = await q<{ id: string }>(
          `INSERT INTO routines (owner_id, name, kind, icon, position)
           VALUES ($1, $2, $3, $4, (SELECT coalesce(max(position), 0) + 1 FROM routines WHERE owner_id = $1))
           RETURNING id`,
          [me.id, data.name, data.kind, data.icon],
        );
        routineId = rows[0]!.id;
      }
      const keep = data.items.filter((i) => i.id).map((i) => i.id!);
      await q(`DELETE FROM routine_items WHERE routine_id = $1 AND NOT (id = ANY($2::uuid[]))`, [
        routineId,
        keep,
      ]);
      for (const [pos, item] of data.items.entries()) {
        if (item.id) {
          await q(`UPDATE routine_items SET title=$3, position=$4 WHERE id=$1 AND routine_id=$2`, [
            item.id,
            routineId,
            item.title,
            pos,
          ]);
        } else {
          await q(`INSERT INTO routine_items (routine_id, title, position) VALUES ($1,$2,$3)`, [
            routineId,
            item.title,
            pos,
          ]);
        }
      }
      return routineId;
    });
    if (isOwner) await applyShare(me, "routine", id, data.name, data.share);
    return { id };
  });

export const deleteRoutine = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "routine", data.id, "owner");
    await removeShares("routine", data.id);
    await query(`DELETE FROM routines WHERE id = $1 AND owner_id = $2`, [data.id, me.id]);
    return { ok: true };
  });

export const toggleRoutineItem = createServerFn({ method: "POST" })
  .validator(z.object({ routineId: uuid, itemId: uuid, day: isoDate, checked: z.boolean() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "routine", data.routineId, "edit");
    const today = todayInTz(await userTimezone(me.id));
    if (data.day > today || data.day < addDays(today, -60)) throw new Error("Día fuera de rango.");
    const item = await query(`SELECT 1 FROM routine_items WHERE id = $1 AND routine_id = $2`, [
      data.itemId,
      data.routineId,
    ]);
    if (!item.length) throw new Error("Elemento no encontrado.");
    if (data.checked) {
      await query(
        `INSERT INTO routine_checks (item_id, day, checked_by) VALUES ($1, $2, $3) ON CONFLICT (item_id, day) DO NOTHING`,
        [data.itemId, data.day, me.id],
      );
    } else {
      await query(`DELETE FROM routine_checks WHERE item_id = $1 AND day = $2`, [
        data.itemId,
        data.day,
      ]);
    }
    return { ok: true };
  });
