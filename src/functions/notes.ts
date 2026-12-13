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
  type ShareFields,
} from "@/backend/access.server";
import { applyShare } from "@/backend/share.server";
import { optDate, share, text, uuid } from "@/backend/validators";

export type NoteAttachment = {
  id: string;
  mime: string;
  size_bytes: number;
  duration_ms: number | null;
  created_at: string;
};

export type Note = ShareFields & {
  id: string;
  owner_id: string;
  title: string;
  content: string;
  category_id: string | null;
  category_name: string | null;
  category_color: string | null;
  favorite: boolean;
  note_date: string | null;
  created_at: string;
  updated_at: string;
  attachments: NoteAttachment[];
};

export const NOTE_SELECT = `
  SELECT n.id, n.owner_id, n.title, n.content, n.category_id, c.name AS category_name, c.color AS category_color,
         n.favorite, n.note_date, n.created_at, n.updated_at,
         coalesce((SELECT json_agg(json_build_object('id', a.id, 'mime', a.mime, 'size_bytes', a.size_bytes,
                                                    'duration_ms', a.duration_ms, 'created_at', a.created_at)
                             ORDER BY a.created_at)
                     FROM note_attachments a WHERE a.note_id = n.id), '[]'::json) AS attachments,
         ${shareColumns("note", "$1", "n")}
    FROM notes n LEFT JOIN categories c ON c.id = n.category_id`;

export const listNotes = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  return query<Note>(
    `${NOTE_SELECT}
      WHERE n.owner_id = $1 OR ${sharedWithClause("note", "$1", "n")}
      ORDER BY n.favorite DESC, n.updated_at DESC
      LIMIT 1000`,
    [me.id],
  );
});

const noteInput = z.object({
  id: uuid.optional(),
  title: text(200),
  content: text(20000),
  category_id: uuid.nullable().optional(),
  favorite: z.boolean(),
  note_date: optDate,
  share,
  expected_updated_at: z.string().datetime().nullable().optional(),
});

export const saveNote = createServerFn({ method: "POST" })
  .validator(noteInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    let isOwner = true;
    if (data.id) isOwner = (await assertAccess(me.id, "note", data.id, "edit")).isOwner;
    if (data.id) await assertNotStale("note", data.id, data.expected_updated_at);
    let categoryId: string | null = null;
    if (isOwner && data.category_id) {
      const ok = await queryOne(`SELECT 1 FROM categories WHERE id = $1 AND owner_id = $2`, [
        data.category_id,
        me.id,
      ]);
      categoryId = ok ? data.category_id : null;
    }
    let id = data.id;
    if (id) {
      await query(
        `UPDATE notes SET title=$2, content=$3, favorite=$4, note_date=$5,
                category_id = CASE WHEN $6 THEN $7::uuid ELSE category_id END, updated_at = now()
          WHERE id = $1`,
        [id, data.title, data.content, data.favorite, data.note_date || null, isOwner, categoryId],
      );
    } else {
      const rows = await query<{ id: string }>(
        `INSERT INTO notes (owner_id, title, content, favorite, note_date, category_id)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [me.id, data.title, data.content, data.favorite, data.note_date || null, categoryId],
      );
      id = rows[0]!.id;
    }
    if (isOwner) await applyShare(me, "note", id, data.title || "Nota", data.share);
    return { id };
  });

export const toggleNoteFavorite = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid, favorite: z.boolean() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "note", data.id, "edit");
    await query(`UPDATE notes SET favorite = $2, updated_at = now() WHERE id = $1`, [
      data.id,
      data.favorite,
    ]);
    return { ok: true };
  });

export const deleteNote = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await assertAccess(me.id, "note", data.id, "owner");
    await removeShares("note", data.id);
    await query(`DELETE FROM notes WHERE id = $1 AND owner_id = $2`, [data.id, me.id]);
    return { ok: true };
  });
