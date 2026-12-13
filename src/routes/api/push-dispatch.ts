import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";
import { dispatchDuePush } from "@/backend/reminders.server";

/**
 * Despachador de notificaciones push, invocado por el servicio programado de Vercel
 * (vercel.json → "schedules") o por un cron externo.
 *
 * Seguridad: exige "Authorization: Bearer <CRON_SECRET>" (o PUSH_DISPATCH_SECRET).
 * Sin secreto configurado, el endpoint queda deshabilitado.
 */
function authorized(request: Request) {
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!given) return false;
  for (const secret of [process.env.CRON_SECRET, process.env.PUSH_DISPATCH_SECRET]) {
    if (!secret || secret.length < 16 || secret.length !== given.length) continue;
    if (timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return true;
  }
  return false;
}

async function handle(request: Request) {
  if (!authorized(request)) return new Response("No autorizado", { status: 401 });
  try {
    const result = await dispatchDuePush("cron");
    return Response.json({ ok: true, ...result });
  } catch (err) {
    console.error("push-dispatch", err);
    return Response.json({ ok: false, error: "Error interno del despachador" }, { status: 500 });
  }
}

export const Route = createFileRoute("/api/push-dispatch")({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request),
    },
  },
});
