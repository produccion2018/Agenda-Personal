import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne } from "@/backend/db.server";
import { requireUser, verifyPassword } from "@/backend/auth.server";
import { sendPushToUser, pushConfigured } from "@/backend/push.server";
import { syncHabitReminders, syncTaskReminder } from "@/backend/reminders.server";
import { isValidTimeZone } from "@/lib/dates";
import { hhmm, isoDate, text, uuid } from "@/backend/validators";

// ───────────── Preferencias ─────────────

export const updatePreferences = createServerFn({ method: "POST" })
  .validator(
    z
      .object({
        theme: z.enum(["dark", "light", "system"]),
        timezone: z.string().max(60).refine(isValidTimeZone, "Zona horaria inválida"),
        date_format: z.enum(["dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd"]),
        week_starts_on: z.union([z.literal(0), z.literal(1)]),
        sounds_enabled: z.boolean(),
        volume: z.number().int().min(0).max(100),
        reminder_sound: z.string().min(1).max(40),
        alarm_sound: z.string().min(1).max(40),
        vibration: z.boolean(),
        share_by_default: z.boolean(),
      })
      .partial(),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    const entries = Object.entries(data).filter(([, v]) => v !== undefined);
    if (!entries.length) return { ok: true };
    const sets = entries.map(([k], i) => `${k} = $${i + 2}`).join(", ");
    const before = await queryOne<{ timezone: string }>(
      `SELECT timezone FROM user_preferences WHERE user_id = $1`,
      [me.id],
    );
    // Las claves provienen del esquema Zod (lista cerrada), los valores van parametrizados.
    await query(`UPDATE user_preferences SET ${sets}, updated_at = now() WHERE user_id = $1`, [
      me.id,
      ...entries.map(([, v]) => v),
    ]);
    if (data.timezone && before?.timezone !== data.timezone) {
      // Recalcular avisos que dependen de la zona horaria
      const habits = await query<{ id: string }>(`SELECT id FROM habits WHERE owner_id = $1`, [
        me.id,
      ]);
      for (const h of habits) await syncHabitReminders(h.id);
      const tasks = await query<{ id: string }>(
        `SELECT id FROM tasks WHERE owner_id = $1 AND reminder_minutes IS NOT NULL AND status NOT IN ('completada','cancelada')`,
        [me.id],
      );
      for (const t of tasks) await syncTaskReminder(t.id);
    }
    return { ok: true };
  });

export const updateNotificationPrefs = createServerFn({ method: "POST" })
  .validator(
    z
      .object({
        in_app: z.boolean(),
        browser: z.boolean(),
        push: z.boolean(),
        notify_shared: z.boolean(),
        quiet_start: hhmm.nullable(),
        quiet_end: hhmm.nullable(),
      })
      .partial(),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    const entries = Object.entries(data).filter(([, v]) => v !== undefined);
    if (!entries.length) return { ok: true };
    const sets = entries.map(([k], i) => `${k} = $${i + 2}`).join(", ");
    await query(
      `UPDATE notification_preferences SET ${sets}, updated_at = now() WHERE user_id = $1`,
      [me.id, ...entries.map(([, v]) => v)],
    );
    return { ok: true };
  });

// ───────────── Perfil ─────────────

export const getProfile = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  const profile = await queryOne<{
    id: string;
    email: string;
    name: string;
    role: string;
    phone: string | null;
    birthday: string | null;
    bio: string | null;
    avatar_id: string | null;
    created_at: string;
  }>(
    `SELECT id, email, name, role, phone, birthday, bio, avatar_id, created_at FROM users WHERE id = $1`,
    [me.id],
  );
  const sessions = await query<{
    id: string;
    user_agent: string | null;
    last_seen_at: string;
    created_at: string;
  }>(
    `SELECT left(id, 8) AS id, user_agent, last_seen_at, created_at FROM sessions
      WHERE user_id = $1 AND expires_at > now() ORDER BY created_at DESC`,
    [me.id],
  );
  return { profile: profile!, sessions };
});

export const updateProfile = createServerFn({ method: "POST" })
  .validator(
    z.object({
      name: z.string().trim().min(2, "Escribí tu nombre").max(80),
      phone: text(40).nullable().optional(),
      birthday: isoDate.nullable().optional(),
      bio: text(500).nullable().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    await query(
      `UPDATE users SET name=$2, phone=$3, birthday=$4, bio=$5, updated_at=now() WHERE id=$1`,
      [me.id, data.name, data.phone || null, data.birthday || null, data.bio || null],
    );
    return { ok: true };
  });

export const changeEmail = createServerFn({ method: "POST" })
  .validator(
    z.object({
      email: z.string().trim().toLowerCase().email("Correo inválido"),
      password: z.string().min(1).max(200),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    const row = await queryOne<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [me.id],
    );
    if (!row || !(await verifyPassword(data.password, row.password_hash)))
      throw new Error("Contraseña incorrecta.");
    const taken = await queryOne(
      `SELECT 1 FROM users WHERE lower(email) = lower($1) AND id <> $2`,
      [data.email, me.id],
    );
    if (taken) throw new Error("Ese correo ya está en uso.");
    await query(`UPDATE users SET email = $2, updated_at = now() WHERE id = $1`, [
      me.id,
      data.email,
    ]);
    return { ok: true };
  });

// ───────────── Categorías ─────────────

export type Category = { id: string; name: string; color: string };

export const listCategories = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  return query<Category>(
    `SELECT id, name, color FROM categories WHERE owner_id = $1 ORDER BY lower(name)`,
    [me.id],
  );
});

export const saveCategory = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: uuid.optional(),
      name: z.string().trim().min(1, "Escribí un nombre").max(40),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    try {
      if (data.id) {
        await query(`UPDATE categories SET name=$3, color=$4 WHERE id=$1 AND owner_id=$2`, [
          data.id,
          me.id,
          data.name,
          data.color,
        ]);
        return { id: data.id };
      }
      const rows = await query<{ id: string }>(
        `INSERT INTO categories (owner_id, name, color) VALUES ($1,$2,$3) RETURNING id`,
        [me.id, data.name, data.color],
      );
      return { id: rows[0]!.id };
    } catch (err) {
      if ((err as { code?: string }).code === "23505")
        throw new Error("Ya tenés una categoría con ese nombre.");
      throw err;
    }
  });

export const deleteCategory = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await query(`DELETE FROM categories WHERE id = $1 AND owner_id = $2`, [data.id, me.id]);
    return { ok: true };
  });

// ───────────── Push ─────────────

export const getPushConfig = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  const devices = await query<{
    id: string;
    endpoint: string;
    user_agent: string | null;
    created_at: string;
  }>(
    `SELECT id, endpoint, user_agent, created_at FROM notification_devices WHERE user_id = $1 ORDER BY created_at DESC`,
    [me.id],
  );
  return {
    enabled: pushConfigured(),
    publicKey: process.env.VAPID_PUBLIC_KEY ?? null,
    devices: devices.map((d) => ({ ...d, endpointHash: d.endpoint.slice(-24) })),
  };
});

export const subscribePush = createServerFn({ method: "POST" })
  .validator(
    z.object({
      endpoint: z.string().url().max(2000),
      keys: z.object({ p256dh: z.string().min(10).max(300), auth: z.string().min(4).max(100) }),
      userAgent: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    await query(
      `INSERT INTO notification_devices (user_id, endpoint, p256dh, auth, user_agent)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh,
                                            auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
      [me.id, data.endpoint, data.keys.p256dh, data.keys.auth, data.userAgent ?? null],
    );
    // Límite de dispositivos con notificaciones por persona (plan del espacio): se quitan los más viejos
    await query(
      `DELETE FROM notification_devices WHERE id IN (
         SELECT d.id FROM notification_devices d WHERE d.user_id = $1
          ORDER BY d.created_at DESC
         OFFSET (SELECT w.max_devices FROM users u JOIN workspaces w ON w.id = u.workspace_id WHERE u.id = $1))`,
      [me.id],
    );
    return { ok: true };
  });

export const unsubscribePush = createServerFn({ method: "POST" })
  .validator(z.object({ endpoint: z.string().max(2000).optional(), id: uuid.optional() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    if (data.id)
      await query(`DELETE FROM notification_devices WHERE id = $1 AND user_id = $2`, [
        data.id,
        me.id,
      ]);
    if (data.endpoint) {
      await query(`DELETE FROM notification_devices WHERE endpoint = $1 AND user_id = $2`, [
        data.endpoint,
        me.id,
      ]);
    }
    return { ok: true };
  });

export const testPush = createServerFn({ method: "POST" }).handler(async () => {
  const me = await requireUser();
  if (!pushConfigured()) throw new Error("El servidor no tiene configuradas las claves VAPID.");
  const sent = await sendPushToUser(me.id, {
    title: "Prueba de notificación",
    body: "Si ves esto, las notificaciones push funcionan en este dispositivo.",
    url: "/configuracion",
    tag: "test",
  });
  if (!sent) throw new Error("No hay dispositivos suscriptos o el envío falló.");
  return { sent };
});

// ───────────── Campanita ─────────────

export type AppNotification = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
};

export const listNotifications = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  return query<AppNotification>(
    `SELECT id, kind, title, body, link, read_at, created_at FROM notifications
      WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [me.id],
  );
});

export const markNotificationsRead = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(uuid).max(100).optional() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    if (data.ids?.length) {
      await query(
        `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::uuid[]) AND read_at IS NULL`,
        [me.id, data.ids],
      );
    } else {
      await query(
        `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`,
        [me.id],
      );
    }
    return { ok: true };
  });

export const clearNotifications = createServerFn({ method: "POST" }).handler(async () => {
  const me = await requireUser();
  await query(`DELETE FROM notifications WHERE user_id = $1 AND read_at IS NOT NULL`, [me.id]);
  return { ok: true };
});

// ───────────── Búsqueda global ─────────────

export const searchAll = createServerFn({ method: "GET" })
  .validator(z.object({ q: z.string().trim().min(2).max(100) }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    const like = `%${data.q.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
    const visible = (type: string, alias: string) =>
      `(${alias}.owner_id = $1 OR ${alias}.id IN (SELECT item_id FROM shared_items WHERE item_type = '${type}' AND shared_with_id = $1))`;
    const [tasks, notes, events, reminders] = await Promise.all([
      query<{ id: string; title: string; sub: string | null }>(
        `SELECT t.id, t.title, t.due_date::text AS sub FROM tasks t
          WHERE ${visible("task", "t")} AND (t.title ILIKE $2 OR t.description ILIKE $2 OR $3 = ANY(t.tags))
          ORDER BY t.updated_at DESC LIMIT 8`,
        [me.id, like, data.q.toLowerCase()],
      ),
      query<{ id: string; title: string; sub: string | null }>(
        `SELECT n.id, coalesce(nullif(n.title, ''), left(n.content, 60)) AS title, n.updated_at::date::text AS sub FROM notes n
          WHERE ${visible("note", "n")} AND (n.title ILIKE $2 OR n.content ILIKE $2)
          ORDER BY n.updated_at DESC LIMIT 8`,
        [me.id, like],
      ),
      query<{ id: string; title: string; sub: string | null }>(
        `SELECT e.id, e.title, e.start_date::text AS sub FROM calendar_events e
          WHERE ${visible("event", "e")} AND (e.title ILIKE $2 OR e.description ILIKE $2 OR e.location ILIKE $2)
          ORDER BY e.start_date DESC LIMIT 8`,
        [me.id, like],
      ),
      query<{ id: string; title: string; sub: string | null }>(
        `SELECT r.id, r.title, to_char(r.remind_at AT TIME ZONE r.timezone, 'YYYY-MM-DD HH24:MI') AS sub FROM reminders r
          WHERE ${visible("reminder", "r")} AND (r.title ILIKE $2 OR r.notes ILIKE $2)
          ORDER BY r.remind_at DESC LIMIT 8`,
        [me.id, like],
      ),
    ]);
    return { tasks, notes, events, reminders };
  });

// ───────────── Privacidad: qué comparto ─────────────

export const listShares = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  const title = `coalesce(
      (SELECT title FROM tasks WHERE id = s.item_id),
      (SELECT title FROM calendar_events WHERE id = s.item_id),
      (SELECT title FROM reminders WHERE id = s.item_id),
      (SELECT coalesce(nullif(title, ''), left(content, 60)) FROM notes WHERE id = s.item_id),
      (SELECT name FROM routines WHERE id = s.item_id))`;
  const [mine, withMe] = await Promise.all([
    query<{
      id: string;
      item_type: string;
      item_id: string;
      permission: string;
      title: string | null;
      other: string;
    }>(
      `SELECT s.id, s.item_type, s.item_id, s.permission, ${title} AS title,
              (SELECT name FROM users WHERE id = s.shared_with_id) AS other
         FROM shared_items s WHERE s.owner_id = $1 ORDER BY s.created_at DESC`,
      [me.id],
    ),
    query<{
      id: string;
      item_type: string;
      item_id: string;
      permission: string;
      title: string | null;
      other: string;
    }>(
      `SELECT s.id, s.item_type, s.item_id, s.permission, ${title} AS title,
              (SELECT name FROM users WHERE id = s.owner_id) AS other
         FROM shared_items s WHERE s.shared_with_id = $1 ORDER BY s.created_at DESC`,
      [me.id],
    ),
  ]);
  return { mine, withMe };
});

export const unshare = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    // El dueño deja de compartir, o quien lo recibió lo quita de su vista
    await query(
      `DELETE FROM shared_items WHERE id = $1 AND (owner_id = $2 OR shared_with_id = $2)`,
      [data.id, me.id],
    );
    return { ok: true };
  });
