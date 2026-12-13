import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne } from "@/backend/db.server";
import { requireUser } from "@/backend/auth.server";
import { assertAccess } from "@/backend/access.server";
import { uuid } from "@/backend/validators";

/**
 * Subida de archivos binarios (se guardan en PostgreSQL como bytea).
 * Límites pensados para el máximo de 4,5 MB por request de Vercel.
 */
const LIMITS = { audio: 3_000_000, sound: 1_000_000, avatar: 400_000 } as const;
const MIME = {
  audio: /^audio\/(webm|ogg|mp4|mpeg|aac|wav|x-m4a)(;.*)?$/,
  sound: /^audio\/(webm|ogg|mp4|mpeg|aac|wav|x-wav|x-m4a)(;.*)?$/,
  avatar: /^image\/(jpeg|png|webp)$/,
};

/** Verifica la firma binaria real del archivo (no alcanza con el tipo MIME que declara el navegador). */
export function sniffKind(buf: Buffer): "image" | "audio" | null {
  const ascii = (start: number, len: number) => buf.subarray(start, start + len).toString("latin1");
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image"; // JPEG
  if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return "image"; // PNG
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "image"; // WebP
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "audio"; // WebM/Matroska
  if (ascii(0, 4) === "OggS") return "audio"; // Ogg
  if (ascii(4, 4) === "ftyp") return "audio"; // MP4 / M4A
  if (ascii(0, 3) === "ID3") return "audio"; // MP3 con etiqueta
  if (buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0) return "audio"; // MP3 / AAC (frame sync)
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE") return "audio"; // WAV
  return null;
}

export const uploadFile = createServerFn({ method: "POST" })
  .validator(
    z.object({
      kind: z.enum(["audio", "sound", "avatar"]),
      noteId: uuid.optional(),
      /** Nota de audio de una lista o de un elemento de la lista */
      listId: uuid.optional(),
      listItemId: uuid.optional(),
      mime: z.string().max(100),
      base64: z.string().min(10).max(4_100_000),
      durationMs: z
        .number()
        .int()
        .min(0)
        .max(30 * 60_000)
        .optional(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    if (!MIME[data.kind].test(data.mime)) throw new Error("Formato de archivo no permitido.");
    const buffer = Buffer.from(data.base64, "base64");
    if (buffer.length > LIMITS[data.kind]) {
      throw new Error(
        `El archivo supera el máximo permitido (${Math.round((LIMITS[data.kind] / 1_000_000) * 10) / 10} MB).`,
      );
    }
    const sniffed = sniffKind(buffer);
    if (sniffed !== (data.kind === "avatar" ? "image" : "audio")) {
      throw new Error("El contenido del archivo no coincide con un formato permitido.");
    }
    let listId: string | null = null;
    let listItemId: string | null = null;
    if (data.kind === "audio") {
      if (data.listId) {
        // Listas: solo su dueño
        const own = await queryOne<{ id: string }>(
          `SELECT id FROM lists WHERE id = $1 AND owner_id = $2`,
          [data.listId, me.id],
        );
        if (!own) throw new Error("No se encontró la lista.");
        listId = data.listId;
        if (data.listItemId) {
          const it = await queryOne<{ id: string }>(
            `SELECT id FROM list_items WHERE id = $1 AND list_id = $2`,
            [data.listItemId, listId],
          );
          if (!it) throw new Error("No se encontró el elemento.");
          listItemId = data.listItemId;
        }
      } else {
        if (!data.noteId) throw new Error("Falta la nota asociada.");
        await assertAccess(me.id, "note", data.noteId, "edit");
      }
    }
    const rows = await query<{ id: string }>(
      `INSERT INTO note_attachments (owner_id, note_id, kind, mime, size_bytes, duration_ms, data, list_id, list_item_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [
        me.id,
        data.kind === "audio" && !listId ? data.noteId : null,
        data.kind,
        data.mime.split(";")[0],
        buffer.length,
        data.durationMs ?? null,
        buffer,
        listId,
        listItemId,
      ],
    );
    const id = rows[0]!.id;
    if (listId) await query(`UPDATE lists SET updated_at = now() WHERE id = $1`, [listId]);
    if (data.kind === "avatar") {
      const old = await queryOne<{ avatar_id: string | null }>(
        `SELECT avatar_id FROM users WHERE id = $1`,
        [me.id],
      );
      await query(`UPDATE users SET avatar_id = $2, updated_at = now() WHERE id = $1`, [me.id, id]);
      if (old?.avatar_id)
        await query(`DELETE FROM note_attachments WHERE id = $1 AND owner_id = $2`, [
          old.avatar_id,
          me.id,
        ]);
    }
    if (data.kind === "sound") {
      const old = await queryOne<{ custom_sound_id: string | null }>(
        `SELECT custom_sound_id FROM user_preferences WHERE user_id = $1`,
        [me.id],
      );
      await query(
        `UPDATE user_preferences SET custom_sound_id = $2, updated_at = now() WHERE user_id = $1`,
        [me.id, id],
      );
      if (old?.custom_sound_id) {
        await query(`DELETE FROM note_attachments WHERE id = $1 AND owner_id = $2`, [
          old.custom_sound_id,
          me.id,
        ]);
      }
    }
    return { id };
  });

export const deleteFile = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    const file = await queryOne<{ owner_id: string; note_id: string | null; kind: string }>(
      `SELECT owner_id, note_id, kind FROM note_attachments WHERE id = $1`,
      [data.id],
    );
    if (!file) throw new Error("Archivo no encontrado.");
    if (file.owner_id !== me.id) {
      if (!file.note_id) throw new Error("No tenés permiso.");
      await assertAccess(me.id, "note", file.note_id, "edit");
    }
    if (file.kind === "avatar")
      await query(`UPDATE users SET avatar_id = NULL WHERE avatar_id = $1`, [data.id]);
    if (file.kind === "sound") {
      await query(`UPDATE user_preferences SET custom_sound_id = NULL WHERE custom_sound_id = $1`, [
        data.id,
      ]);
    }
    await query(`DELETE FROM note_attachments WHERE id = $1`, [data.id]);
    return { ok: true };
  });
