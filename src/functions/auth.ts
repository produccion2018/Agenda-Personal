import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne, transaction } from "@/backend/db.server";
import {
  appUrl,
  assertNotRateLimited,
  createSession,
  destroySession,
  ensureUserDefaults,
  getSessionUser,
  hashPassword,
  maxUsers,
  randomToken,
  recordAttempt,
  requireAdmin,
  requireUser,
  sendMail,
  sha256,
  verifyPassword,
} from "@/backend/auth.server";

const email = z.string().trim().toLowerCase().email("Correo inválido").max(200);
const password = z
  .string()
  .min(8, "La contraseña necesita al menos 8 caracteres")
  .max(200, "Contraseña demasiado larga");
const name = z.string().trim().min(2, "Escribí tu nombre").max(80);

export type Me = {
  user: {
    id: string;
    email: string;
    name: string;
    role: "admin" | "member";
    avatar_id: string | null;
  };
  partner: { id: string; name: string } | null;
  prefs: Preferences;
  notif: NotificationPrefs;
};

export type Preferences = {
  theme: "dark" | "light" | "system";
  timezone: string;
  date_format: string;
  week_starts_on: number;
  sounds_enabled: boolean;
  volume: number;
  reminder_sound: string;
  alarm_sound: string;
  custom_sound_id: string | null;
  vibration: boolean;
  share_by_default: boolean;
};

export type NotificationPrefs = {
  in_app: boolean;
  browser: boolean;
  push: boolean;
  notify_shared: boolean;
  quiet_start: string | null;
  quiet_end: string | null;
};

export async function loadMe(userId: string): Promise<Me | null> {
  const user = await queryOne<Me["user"]>(
    `SELECT id, email, name, role, avatar_id FROM users WHERE id = $1 AND is_active`,
    [userId],
  );
  if (!user) return null;
  await ensureUserDefaults(userId);
  const [prefs, notif, partner] = await Promise.all([
    queryOne<Preferences>(
      `SELECT theme, timezone, date_format, week_starts_on, sounds_enabled, volume, reminder_sound,
              alarm_sound, custom_sound_id, vibration, share_by_default
         FROM user_preferences WHERE user_id = $1`,
      [userId],
    ),
    queryOne<NotificationPrefs>(
      `SELECT in_app, browser, push, notify_shared,
              to_char(quiet_start, 'HH24:MI') AS quiet_start, to_char(quiet_end, 'HH24:MI') AS quiet_end
         FROM notification_preferences WHERE user_id = $1`,
      [userId],
    ),
    queryOne<{ id: string; name: string }>(
      `SELECT id, name FROM users WHERE id <> $1 AND is_active ORDER BY created_at LIMIT 1`,
      [userId],
    ),
  ]);
  return { user, prefs: prefs!, notif: notif!, partner };
}

export const getMe = createServerFn({ method: "GET" }).handler(async () => {
  const user = await getSessionUser();
  if (!user) return null;
  return loadMe(user.id);
});

export const getSetupStatus = createServerFn({ method: "GET" }).handler(async () => {
  const row = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM users`);
  return { needsSetup: (row?.n ?? 0) === 0, setupEnabled: Boolean(process.env.SETUP_SECRET) };
});

export const setupAdmin = createServerFn({ method: "POST" })
  .validator(z.object({ secret: z.string().min(1), name, email, password }))
  .handler(async ({ data }) => {
    const secret = process.env.SETUP_SECRET;
    if (!secret) throw new Error("Falta configurar SETUP_SECRET en el servidor.");
    if (sha256(data.secret) !== sha256(secret)) throw new Error("Clave de instalación incorrecta.");
    const hash = await hashPassword(data.password);
    const user = await transaction(async (q) => {
      // Bloqueo para que no puedan crearse dos administradores en paralelo
      await q(`LOCK TABLE users IN EXCLUSIVE MODE`);
      const count = await q<{ n: number }>(`SELECT count(*)::int AS n FROM users`);
      if ((count[0]?.n ?? 0) > 0) throw new Error("La instalación ya fue realizada.");
      const rows = await q<{ id: string }>(
        `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'admin') RETURNING id`,
        [data.email, data.name, hash],
      );
      return rows[0]!;
    });
    await ensureUserDefaults(user.id);
    await createSession(user.id);
    return { ok: true };
  });

export const login = createServerFn({ method: "POST" })
  .validator(z.object({ email, password: z.string().min(1).max(200) }))
  .handler(async ({ data }) => {
    await assertNotRateLimited(data.email);
    const user = await queryOne<{ id: string; password_hash: string; is_active: boolean }>(
      `SELECT id, password_hash, is_active FROM users WHERE lower(email) = lower($1)`,
      [data.email],
    );
    // Verificamos siempre un hash para no revelar por tiempos si el correo existe.
    const ok = user
      ? await verifyPassword(data.password, user.password_hash)
      : await verifyPassword(
          data.password,
          "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + "A".repeat(88),
        );
    if (!user || !ok || !user.is_active) {
      await recordAttempt(data.email, false);
      throw new Error("Correo o contraseña incorrectos.");
    }
    await recordAttempt(data.email, true);
    await createSession(user.id);
    return { ok: true };
  });

export const logout = createServerFn({ method: "POST" }).handler(async () => {
  await destroySession();
  return { ok: true };
});

export const logoutEverywhere = createServerFn({ method: "POST" }).handler(async () => {
  const me = await requireUser();
  await query(`DELETE FROM sessions WHERE user_id = $1`, [me.id]);
  await destroySession();
  return { ok: true };
});

export const changePassword = createServerFn({ method: "POST" })
  .validator(z.object({ current: z.string().min(1).max(200), next: password }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    const row = await queryOne<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = $1`,
      [me.id],
    );
    if (!row || !(await verifyPassword(data.current, row.password_hash))) {
      throw new Error("La contraseña actual no es correcta.");
    }
    await query(`UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1`, [
      me.id,
      await hashPassword(data.next),
    ]);
    // Cerrar las demás sesiones y abrir una nueva en este dispositivo
    await query(`DELETE FROM sessions WHERE user_id = $1`, [me.id]);
    await createSession(me.id);
    return { ok: true };
  });

// ───────────── Recuperación de contraseña ─────────────

async function createResetLink(userId: string) {
  const token = randomToken();
  await query(
    `INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')`,
    [sha256(token), userId],
  );
  return `${appUrl()}/restablecer?token=${token}`;
}

export const requestPasswordReset = createServerFn({ method: "POST" })
  .validator(z.object({ email }))
  .handler(async ({ data }) => {
    await assertNotRateLimited(data.email);
    const emailConfigured = Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
    const user = await queryOne<{ id: string; name: string }>(
      `SELECT id, name FROM users WHERE lower(email) = lower($1) AND is_active`,
      [data.email],
    );
    // Contamos el pedido como intento para limitar abusos
    await recordAttempt(data.email, false);
    if (user && emailConfigured) {
      const link = await createResetLink(user.id);
      await sendMail(
        data.email,
        "Restablecer tu contraseña de LifeSync",
        `<p>Hola ${escapeHtml(user.name)},</p><p>Para elegir una contraseña nueva entrá a este enlace (vence en 1 hora):</p><p><a href="${link}">${link}</a></p><p>Si no lo pediste, ignorá este correo.</p>`,
      );
    }
    return { emailConfigured };
  });

export const adminResetLink = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string().uuid() }))
  .handler(async ({ data }) => {
    await requireAdmin();
    const user = await queryOne<{ id: string }>(`SELECT id FROM users WHERE id = $1`, [
      data.userId,
    ]);
    if (!user) throw new Error("Usuario no encontrado.");
    return { link: await createResetLink(user.id) };
  });

export const checkResetToken = createServerFn({ method: "GET" })
  .validator(z.object({ token: z.string().min(10).max(200) }))
  .handler(async ({ data }) => {
    const row = await queryOne(
      `SELECT 1 FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
      [sha256(data.token)],
    );
    return { valid: Boolean(row) };
  });

export const resetPassword = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(10).max(200), password }))
  .handler(async ({ data }) => {
    const hash = await hashPassword(data.password);
    const userId = await transaction(async (q) => {
      const rows = await q<{ user_id: string }>(
        `UPDATE password_resets SET used_at = now()
          WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
          RETURNING user_id`,
        [sha256(data.token)],
      );
      const row = rows[0];
      if (!row) throw new Error("El enlace no es válido o ya venció. Pedí uno nuevo.");
      await q(`UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1`, [
        row.user_id,
        hash,
      ]);
      await q(`DELETE FROM sessions WHERE user_id = $1`, [row.user_id]);
      return row.user_id;
    });
    await createSession(userId);
    return { ok: true };
  });

// ───────────── Invitaciones ─────────────

export const createInvitation = createServerFn({ method: "POST" })
  .validator(z.object({ email, name: z.string().trim().max(80).optional() }))
  .handler(async ({ data }) => {
    const admin = await requireAdmin();
    const count = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM users`);
    if ((count?.n ?? 0) >= maxUsers()) {
      throw new Error(`La agenda ya tiene el máximo de ${maxUsers()} usuarios.`);
    }
    const exists = await queryOne(`SELECT 1 FROM users WHERE lower(email) = lower($1)`, [
      data.email,
    ]);
    if (exists) throw new Error("Ya existe una cuenta con ese correo.");
    // Revocar invitaciones pendientes anteriores al mismo correo
    await query(
      `UPDATE invitations SET revoked_at = now()
        WHERE lower(email) = lower($1) AND accepted_at IS NULL AND revoked_at IS NULL`,
      [data.email],
    );
    const token = randomToken();
    await query(
      `INSERT INTO invitations (email, name, token_hash, invited_by, expires_at)
       VALUES ($1, $2, $3, $4, now() + interval '7 days')`,
      [data.email, data.name || null, sha256(token), admin.id],
    );
    const link = `${appUrl()}/invitacion?token=${token}`;
    const emailed = await sendMail(
      data.email,
      `${admin.name} te invitó a su agenda LifeSync`,
      `<p>Hola${data.name ? " " + escapeHtml(data.name) : ""},</p><p>${escapeHtml(admin.name)} te invitó a usar la agenda compartida LifeSync. Creá tu cuenta desde este enlace (vence en 7 días):</p><p><a href="${link}">${link}</a></p>`,
    );
    return { link, emailed };
  });

export const listInvitations = createServerFn({ method: "GET" }).handler(async () => {
  await requireAdmin();
  const [invitations, users] = await Promise.all([
    query<{
      id: string;
      email: string;
      name: string | null;
      expires_at: string;
      accepted_at: string | null;
      revoked_at: string | null;
      created_at: string;
    }>(
      `SELECT id, email, name, expires_at, accepted_at, revoked_at, created_at
         FROM invitations ORDER BY created_at DESC LIMIT 20`,
    ),
    query<{ id: string; email: string; name: string; role: string; created_at: string }>(
      `SELECT id, email, name, role, created_at FROM users ORDER BY created_at`,
    ),
  ]);
  return { invitations, users, maxUsers: maxUsers() };
});

export const revokeInvitation = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    await requireAdmin();
    await query(`UPDATE invitations SET revoked_at = now() WHERE id = $1 AND accepted_at IS NULL`, [
      data.id,
    ]);
    return { ok: true };
  });

export const getInvitation = createServerFn({ method: "GET" })
  .validator(z.object({ token: z.string().min(10).max(200) }))
  .handler(async ({ data }) => {
    const row = await queryOne<{ email: string; name: string | null; inviter: string }>(
      `SELECT i.email, i.name, u.name AS inviter
         FROM invitations i JOIN users u ON u.id = i.invited_by
        WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()`,
      [sha256(data.token)],
    );
    return row ? { valid: true as const, ...row } : { valid: false as const };
  });

export const acceptInvitation = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(10).max(200), name, password }))
  .handler(async ({ data }) => {
    const hash = await hashPassword(data.password);
    const result = await transaction(async (q) => {
      await q(`LOCK TABLE users IN EXCLUSIVE MODE`);
      const inv = (
        await q<{ id: string; email: string; invited_by: string }>(
          `SELECT id, email, invited_by FROM invitations
            WHERE token_hash = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
            FOR UPDATE`,
          [sha256(data.token)],
        )
      )[0];
      if (!inv) throw new Error("La invitación no es válida o ya venció.");
      const count = await q<{ n: number }>(`SELECT count(*)::int AS n FROM users`);
      if ((count[0]?.n ?? 0) >= maxUsers())
        throw new Error("La agenda ya tiene el máximo de usuarios.");
      const rows = await q<{ id: string }>(
        `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'member') RETURNING id`,
        [inv.email, data.name, hash],
      );
      await q(`UPDATE invitations SET accepted_at = now() WHERE id = $1`, [inv.id]);
      await q(
        `INSERT INTO notifications (user_id, kind, title, body, link)
         VALUES ($1, 'system', $2, 'Ya pueden compartir tareas, eventos, listas y notas.', '/configuracion')`,
        [inv.invited_by, `${data.name} aceptó tu invitación`],
      );
      return rows[0]!;
    });
    await ensureUserDefaults(result.id);
    await createSession(result.id);
    return { ok: true };
  });

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
