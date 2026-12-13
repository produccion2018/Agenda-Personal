import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { SESSION_COOKIE, userFromToken } from "@/backend/auth.server";
import { performReminderAction } from "@/functions/reminders";

function readCookie(request: Request, name: string) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(/;\s*/)) {
    const [k, ...v] = part.split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

const body = z.object({
  id: z.string().uuid(),
  action: z.enum(["snooze", "dismiss", "done", "skip"]),
  minutes: z.number().int().min(1).max(1440).optional(),
});

/** Acciones desde los botones de la notificación del sistema (las ejecuta el Service Worker). */
export const Route = createFileRoute("/api/reminder-action")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Protección CSRF: solo aceptar pedidos del mismo origen
        const origin = request.headers.get("origin");
        if (origin && new URL(origin).host !== new URL(request.url).host) {
          return new Response("Origen no permitido", { status: 403 });
        }
        const user = await userFromToken(readCookie(request, SESSION_COOKIE));
        if (!user) return new Response("No autorizado", { status: 401 });
        const parsed = body.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return new Response("Datos inválidos", { status: 400 });
        try {
          const result = await performReminderAction(
            user.id,
            parsed.data.id,
            parsed.data.action,
            parsed.data.minutes,
          );
          return Response.json(result);
        } catch (err) {
          return Response.json({ error: (err as Error).message }, { status: 400 });
        }
      },
    },
  },
});
