import { sendNotification, setVapidDetails } from "web-push";
import { query } from "./db.server";
import { partsInTz } from "@/lib/dates";

/**
 * Web Push real (estándar VAPID).
 * - Las suscripciones de cada dispositivo se guardan en notification_devices.
 * - El envío se hace desde el servidor con la clave privada VAPID.
 * - Si las claves no están configuradas, push queda deshabilitado (se informa en Configuración).
 */

let configured: boolean | undefined;

export function pushConfigured() {
  if (configured !== undefined) return configured;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (configured = false);
  setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@lifesync.local", pub, priv);
  return (configured = true);
}

export type PushPayload = {
  title: string;
  body?: string;
  url?: string;
  tag?: string;
  reminderId?: string;
  requireInteraction?: boolean;
  vibrate?: boolean;
};

type Sender = typeof sendNotification;
let sender: Sender = sendNotification;

/** Solo para pruebas: reemplaza el cliente Web Push por uno simulado. */
export function __setPushSenderForTests(fn: Sender | null) {
  sender = fn ?? sendNotification;
  configured = fn ? true : undefined;
}

export type DeviceResult =
  { ok: true } | { ok: false; gone: boolean; error: string; status?: number };

/** Envía un push a un dispositivo y clasifica el resultado (entregado, suscripción vencida o error temporal). */
export async function sendPushToDevice(
  device: { endpoint: string; p256dh: string; auth: string },
  payload: PushPayload,
): Promise<DeviceResult> {
  if (!pushConfigured()) return { ok: false, gone: false, error: "VAPID no configurado" };
  try {
    await sender(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify(payload),
      { TTL: 60 * 60, urgency: "high", timeout: 10_000 },
    );
    return { ok: true };
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    return {
      ok: false,
      gone: status === 404 || status === 410,
      status,
      error: `${status ?? "sin respuesta"}: ${(err as Error).message ?? String(err)}`.slice(0, 500),
    };
  }
}

export async function sendPushToUser(userId: string, payload: PushPayload) {
  if (!pushConfigured()) return 0;
  const devices = await query<{ id: string; endpoint: string; p256dh: string; auth: string }>(
    `SELECT d.id, d.endpoint, d.p256dh, d.auth
       FROM notification_devices d
       JOIN notification_preferences np ON np.user_id = d.user_id
      WHERE d.user_id = $1 AND np.push`,
    [userId],
  );
  let sent = 0;
  await Promise.all(
    devices.map(async (d) => {
      const r = await sendPushToDevice(d, payload);
      if (r.ok) {
        sent++;
        await query(`UPDATE notification_devices SET last_used_at = now() WHERE id = $1`, [d.id]);
      } else if (r.gone) {
        // Suscripción vencida o eliminada por el navegador
        await query(`DELETE FROM notification_devices WHERE id = $1`, [d.id]);
      } else {
        console.error("Error enviando push", r.error);
      }
    }),
  );
  return sent;
}

function inQuietHours(start: string | null, end: string | null, tz: string) {
  if (!start || !end) return false;
  const now = partsInTz(new Date(), tz).time;
  return start <= end ? now >= start && now < end : now >= start || now < end;
}

/** Inserta una notificación en la campanita y, si corresponde, envía push. */
export async function notifyUser(
  userId: string,
  n: {
    kind: "reminder" | "shared" | "system";
    title: string;
    body?: string;
    link?: string;
    refId?: string;
  },
  opts: { push?: boolean } = {},
) {
  await query(
    `INSERT INTO notifications (user_id, kind, title, body, link, ref_id) VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, n.kind, n.title, n.body ?? null, n.link ?? null, n.refId ?? null],
  );
  if (!opts.push) return;
  const prefs = (
    await query<{
      quiet_start: string | null;
      quiet_end: string | null;
      timezone: string;
      notify_shared: boolean;
    }>(
      `SELECT to_char(np.quiet_start, 'HH24:MI') AS quiet_start, to_char(np.quiet_end, 'HH24:MI') AS quiet_end,
              np.notify_shared, up.timezone
         FROM notification_preferences np JOIN user_preferences up ON up.user_id = np.user_id
        WHERE np.user_id = $1`,
      [userId],
    )
  )[0];
  if (prefs && n.kind === "shared" && !prefs.notify_shared) return;
  if (prefs && inQuietHours(prefs.quiet_start, prefs.quiet_end, prefs.timezone)) return;
  await sendPushToUser(userId, {
    title: n.title,
    body: n.body,
    url: n.link ?? "/dashboard",
    tag: n.refId,
  });
}
