import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";
import { dispatchDuePush } from "@/backend/reminders.server";

/**
 * Envío manual/externo de push pendientes. Opcional: protegido con PUSH_DISPATCH_SECRET.
 * La app NO depende de esto: los envíos también se disparan cuando un dispositivo consulta al servidor.
 */
export const Route = createFileRoute("/api/push-dispatch")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env.PUSH_DISPATCH_SECRET;
        const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
        if (
          !secret ||
          given.length !== secret.length ||
          !timingSafeEqual(Buffer.from(given), Buffer.from(secret))
        ) {
          return new Response("No autorizado", { status: 401 });
        }
        const sent = await dispatchDuePush(true);
        return Response.json({ sent });
      },
    },
  },
});
