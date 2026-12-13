import { createFileRoute } from "@tanstack/react-router";
import { queryOne } from "@/backend/db.server";
import { SESSION_COOKIE, userFromToken } from "@/backend/auth.server";

function readCookie(request: Request, name: string) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(/;\s*/)) {
    const [k, ...v] = part.split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

/**
 * Sirve audios de notas, sonidos personalizados y fotos de perfil.
 * Solo para usuarios con sesión y con permiso sobre el archivo.
 */
export const Route = createFileRoute("/api/files/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const user = await userFromToken(readCookie(request, SESSION_COOKIE));
        if (!user) return new Response("No autorizado", { status: 401 });
        if (!/^[0-9a-f-]{36}$/i.test(params.id))
          return new Response("No encontrado", { status: 404 });
        const file = await queryOne<{
          owner_id: string;
          note_id: string | null;
          kind: string;
          mime: string;
          data: Buffer;
        }>(
          `SELECT a.owner_id, a.note_id, a.kind, a.mime, a.data
             FROM note_attachments a
            WHERE a.id = $1 AND (
              a.owner_id = $2
              OR a.kind = 'avatar'
              OR (a.note_id IS NOT NULL AND EXISTS (
                    SELECT 1 FROM shared_items s
                     WHERE s.item_type = 'note' AND s.item_id = a.note_id AND s.shared_with_id = $2)))`,
          [params.id, user.id],
        );
        if (!file) return new Response("No encontrado", { status: 404 });
        return new Response(new Uint8Array(file.data), {
          headers: {
            "Content-Type": file.mime,
            "Content-Length": String(file.data.length),
            "Cache-Control": "private, max-age=86400",
            "X-Content-Type-Options": "nosniff",
          },
        });
      },
    },
  },
});
