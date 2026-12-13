import { query, queryOne, transaction } from "./db.server";
import { deleteListItemReminders, syncListItemReminder } from "./reminders.server";
import { templateItems, type TemplateKey, type TripOptions } from "@/lib/lists";

/**
 * Listas y checklist. Cada lista es privada de su dueño: todas las consultas filtran por owner_id,
 * así nadie (ni de su espacio ni de otro) puede leer o modificar listas ajenas.
 */

export type ListSummary = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  template: string | null;
  due_date: string | null;
  trip: TripOptions | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  total: number;
  done: number;
  audios: number;
};

export type ListItem = {
  id: string;
  list_id: string;
  section: string;
  title: string;
  notes: string | null;
  done: boolean;
  done_at: string | null;
  due_date: string | null;
  remind_at: string | null;
  position: number;
  updated_at: string;
};

export type ListAudio = {
  id: string;
  list_item_id: string | null;
  duration_ms: number | null;
  created_at: string;
};

const SUMMARY = `
  SELECT l.id, l.title, l.description, l.category, l.template, l.due_date::text AS due_date, l.trip,
         l.archived_at, l.created_at, l.updated_at,
         (SELECT count(*)::int FROM list_items i WHERE i.list_id = l.id) AS total,
         (SELECT count(*)::int FROM list_items i WHERE i.list_id = l.id AND i.done) AS done,
         (SELECT count(*)::int FROM note_attachments a WHERE a.list_id = l.id) AS audios
    FROM lists l`;

const ITEM_COLS = `id, list_id, section, title, notes, done, done_at, due_date::text AS due_date, remind_at, position, updated_at`;

export class NotFound extends Error {
  constructor() {
    super("No se encontró la lista.");
  }
}

export async function ownList(userId: string, listId: string) {
  const row = await queryOne<{ id: string }>(
    `SELECT id FROM lists WHERE id = $1 AND owner_id = $2`,
    [listId, userId],
  );
  if (!row) throw new NotFound();
}

async function ownItems(userId: string, ids: string[]) {
  const rows = await query<{ id: string; list_id: string }>(
    `SELECT id, list_id FROM list_items WHERE id = ANY($1::uuid[]) AND owner_id = $2`,
    [ids, userId],
  );
  if (rows.length !== new Set(ids).size) throw new Error("No se encontró el elemento.");
  return rows;
}

const touch = (listId: string) =>
  query(`UPDATE lists SET updated_at = now() WHERE id = $1`, [listId]);

export async function listLists(userId: string) {
  return query<ListSummary>(`${SUMMARY} WHERE l.owner_id = $1 ORDER BY l.updated_at DESC`, [
    userId,
  ]);
}

export async function getList(userId: string, listId: string) {
  const list = await queryOne<ListSummary>(`${SUMMARY} WHERE l.id = $1 AND l.owner_id = $2`, [
    listId,
    userId,
  ]);
  if (!list) throw new NotFound();
  const [items, audios] = await Promise.all([
    query<ListItem>(
      `SELECT ${ITEM_COLS} FROM list_items WHERE list_id = $1 ORDER BY position, created_at`,
      [listId],
    ),
    query<ListAudio>(
      `SELECT id, list_item_id, duration_ms, created_at FROM note_attachments
        WHERE list_id = $1 AND kind = 'audio' ORDER BY created_at`,
      [listId],
    ),
  ]);
  return { list, items, audios };
}

export type ListInput = {
  title: string;
  description?: string | null;
  category: string;
  due_date?: string | null;
  trip?: TripOptions | null;
};

export async function createList(
  userId: string,
  data: ListInput & { template?: TemplateKey | null },
) {
  return transaction(async (q) => {
    const rows = await q<{ id: string }>(
      `INSERT INTO lists (owner_id, title, description, category, template, due_date, trip)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        userId,
        data.title,
        data.description || null,
        data.category,
        data.template ?? null,
        data.due_date || null,
        data.trip ? JSON.stringify(data.trip) : null,
      ],
    );
    const id = rows[0]!.id;
    if (data.template) {
      const items = templateItems(data.template, data.trip ?? undefined);
      if (items.length) {
        await q(
          `INSERT INTO list_items (list_id, owner_id, section, title, position)
           SELECT $1, $2, s, t, p FROM unnest($3::text[], $4::text[], $5::int[]) AS x(s, t, p)`,
          [
            id,
            userId,
            items.map((i) => i.section),
            items.map((i) => i.title),
            items.map((_, i) => i),
          ],
        );
      }
    }
    return { id };
  });
}

export async function updateList(userId: string, id: string, data: ListInput) {
  const row = await queryOne<{ id: string }>(
    `UPDATE lists SET title = $3, description = $4, category = $5, due_date = $6, trip = $7, updated_at = now()
      WHERE id = $1 AND owner_id = $2 RETURNING id`,
    [
      id,
      userId,
      data.title,
      data.description || null,
      data.category,
      data.due_date || null,
      data.trip ? JSON.stringify(data.trip) : null,
    ],
  );
  if (!row) throw new NotFound();
  return { id };
}

/** Copia la lista con sus elementos sin marcar (sin audios ni recordatorios). */
export async function duplicateList(userId: string, id: string) {
  await ownList(userId, id);
  return transaction(async (q) => {
    const rows = await q<{ id: string }>(
      `INSERT INTO lists (owner_id, title, description, category, template, due_date, trip)
       SELECT owner_id, left(title || ' (copia)', 200), description, category, template, due_date, trip
         FROM lists WHERE id = $1 RETURNING id`,
      [id],
    );
    const copy = rows[0]!.id;
    await q(
      `INSERT INTO list_items (list_id, owner_id, section, title, notes, due_date, position)
       SELECT $2, owner_id, section, title, notes, due_date, position FROM list_items WHERE list_id = $1`,
      [id, copy],
    );
    return { id: copy };
  });
}

export async function archiveList(userId: string, id: string, archived: boolean) {
  const row = await queryOne<{ id: string }>(
    `UPDATE lists SET archived_at = CASE WHEN $3 THEN coalesce(archived_at, now()) END, updated_at = now()
      WHERE id = $1 AND owner_id = $2 RETURNING id`,
    [id, userId, archived],
  );
  if (!row) throw new NotFound();
  // Una lista archivada no avisa; al restaurarla vuelven los avisos pendientes
  const items = await query<{ id: string }>(
    `SELECT id FROM list_items WHERE list_id = $1 AND remind_at IS NOT NULL`,
    [id],
  );
  for (const it of items) await syncListItemReminder(it.id);
  return { ok: true };
}

export async function deleteList(userId: string, id: string) {
  await ownList(userId, id);
  const items = await query<{ id: string }>(`SELECT id FROM list_items WHERE list_id = $1`, [id]);
  await deleteListItemReminders(items.map((i) => i.id));
  await query(`DELETE FROM lists WHERE id = $1 AND owner_id = $2`, [id, userId]);
  return { ok: true };
}

export type ItemInput = {
  section?: string | null;
  title: string;
  notes?: string | null;
  due_date?: string | null;
  remind_at?: string | null;
};

export async function addItems(userId: string, listId: string, items: ItemInput[]) {
  await ownList(userId, listId);
  const created: ListItem[] = [];
  for (const it of items) {
    const row = await queryOne<ListItem>(
      `INSERT INTO list_items (list_id, owner_id, section, title, notes, due_date, remind_at, position)
       VALUES ($1, $2, $3, $4, $5, $6, $7,
               (SELECT coalesce(max(position), -1) + 1 FROM list_items WHERE list_id = $1))
       RETURNING ${ITEM_COLS}`,
      [
        listId,
        userId,
        it.section?.trim() ?? "",
        it.title,
        it.notes || null,
        it.due_date || null,
        it.remind_at || null,
      ],
    );
    created.push(row!);
    if (row!.remind_at) await syncListItemReminder(row!.id);
  }
  await touch(listId);
  return created;
}

export async function updateItem(userId: string, id: string, data: ItemInput) {
  const [it] = await ownItems(userId, [id]);
  const row = await queryOne<ListItem>(
    `UPDATE list_items SET section = $2, title = $3, notes = $4, due_date = $5, remind_at = $6, updated_at = now()
      WHERE id = $1 RETURNING ${ITEM_COLS}`,
    [
      id,
      data.section?.trim() ?? "",
      data.title,
      data.notes || null,
      data.due_date || null,
      data.remind_at || null,
    ],
  );
  await syncListItemReminder(id);
  await touch(it!.list_id);
  return row!;
}

/** Marcar o desmarcar. Solo lo hace la persona: nada se completa automáticamente. */
export async function setItemsDone(userId: string, ids: string[], done: boolean) {
  const rows = await ownItems(userId, ids);
  await query(
    `UPDATE list_items SET done = $2, done_at = CASE WHEN $2 THEN coalesce(done_at, now()) END, updated_at = now()
      WHERE id = ANY($1::uuid[])`,
    [ids, done],
  );
  for (const id of ids) await syncListItemReminder(id);
  for (const listId of new Set(rows.map((r) => r.list_id))) await touch(listId);
  return { ok: true };
}

export async function deleteItems(userId: string, ids: string[]) {
  const rows = await ownItems(userId, ids);
  await deleteListItemReminders(ids);
  await query(`DELETE FROM list_items WHERE id = ANY($1::uuid[])`, [ids]);
  for (const listId of new Set(rows.map((r) => r.list_id))) await touch(listId);
  return { deleted: ids.length };
}

export async function clearCompleted(userId: string, listId: string) {
  await ownList(userId, listId);
  const rows = await query<{ id: string }>(
    `SELECT id FROM list_items WHERE list_id = $1 AND done`,
    [listId],
  );
  await deleteListItemReminders(rows.map((r) => r.id));
  await query(`DELETE FROM list_items WHERE list_id = $1 AND done`, [listId]);
  await touch(listId);
  return { deleted: rows.length };
}

/** Cambia el nombre de una categoría (sección) dentro de la lista. */
export async function renameSection(userId: string, listId: string, from: string, to: string) {
  await ownList(userId, listId);
  await query(
    `UPDATE list_items SET section = $3, updated_at = now() WHERE list_id = $1 AND section = $2`,
    [listId, from, to.trim()],
  );
  await touch(listId);
  return { ok: true };
}

/** Pendientes con fecha para el panel (hoy y mañana). */
export async function dueListItems(userId: string, from: string, to: string) {
  return query<{
    id: string;
    list_id: string;
    title: string;
    list_title: string;
    due_date: string;
    remind_at: string | null;
  }>(
    `SELECT i.id, i.list_id, i.title, l.title AS list_title, i.due_date::text AS due_date, i.remind_at
       FROM list_items i JOIN lists l ON l.id = i.list_id
      WHERE i.owner_id = $1 AND NOT i.done AND l.archived_at IS NULL AND i.due_date BETWEEN $2 AND $3
      ORDER BY i.due_date, i.remind_at NULLS LAST LIMIT 50`,
    [userId, from, to],
  );
}
