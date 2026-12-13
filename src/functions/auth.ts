import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne, transaction } from "@/backend/db.server";
import { createInvitationFor } from "@/backend/invitations.server";
import {
  appUrl,
  assertNotRateLimited,
  createSession,
  destroySession,
  ensureUserDefaults,
  getSessionUser,
  hashPassword,
  ACCESS_MESSAGE,
  accessFor,
  EFFECTIVE_STATUS_SQL,
  logActivity,
  randomToken,
  recordAttempt,
  requireAdmin,
  requireUser,
  sendMail,
  sha256,
  verifyPassword,
  workspaceLimits,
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
    is_superadmin: boolean;
  };
  /** Primer otro miembro del espacio (compatibilidad con pantallas de a dos). */
  partner: { id: string; name: string } | null;
  /** Otros miembros activos del mismo espacio (con quienes se puede compartir). */
  members: { id: string; name: string; role: "admin" | "member" }[];
  workspace: {
    id: string;
    name: string;
    kind: string;
    status: string;
    access: "ok" | "pending" | "expired" | "suspended" | "cancelled";
    max_users: number;
    max_devices: number;
    paid_until: string | null;
    trial_ends_at: string | null;
    plan_name: string | null;
  };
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
  const user = await queryOne<Me["user"] & { workspace_id: string }>(
    `SELECT id, email, name, role, avatar_id, is_superadmin, workspace_id FROM users WHERE id = $1 AND is_active`,
    [userId],
  );
  if (!user) return null;
  await ensureUserDefaults(userId);
  const [prefs, notif, members, ws] = await Promise.all([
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
    query<{ id: string; name: string; role: "admin" | "member" }>(
      `SELECT id, name, role FROM users WHERE workspace_id = $2 AND id <> $1 AND is_active ORDER BY created_at`,
      [userId, user.workspace_id],
    ),
    queryOne<Omit<Me["workspace"], "access">>(
      `SELECT w.id, w.name, w.kind, ${EFFECTIVE_STATUS_SQL()} AS status, w.max_users, w.max_devices,
              w.paid_until::text AS paid_until, w.trial_ends_at::text AS trial_ends_at, p.name AS plan_name
         FROM workspaces w LEFT JOIN plans p ON p.id = w.plan_id WHERE w.id = $1`,
      [user.workspace_id],
    ),
  ]);
  const { workspace_id: _ws, ...publicUser } = user;
  return {
    user: publicUser,
    prefs: prefs!,
    notif: notif!,
    members,
    partner: members[0] ? { id: members[0].id, name: members[0].name } : null,
    workspace: { ...ws!, access: accessFor(ws!.status, user.is_superadmin) },
  };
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
      // El primer usuario es el propietario de la plataforma y tiene su propio espacio gratuito
      const plan = await q<{ id: string }>(`SELECT id FROM plans WHERE name = 'Gratuito'`);
      const ws = await q<{ id: string }>(
        `INSERT INTO workspaces (name, kind, plan_id, status, billable, max_users, max_devices)
         VALUES ($1, 'pareja', $2, 'free', false, 2, 5) RETURNING id`,
        [`Espacio de ${data.name}`, plan[0]?.id ?? null],
      );
      const rows = await q<{ id: string }>(
        `INSERT INTO users (email, name, password_hash, role, is_superadmin, workspace_id)
         VALUES ($1, $2, $3, 'admin', true, $4) RETURNING id`,
        [data.email, data.name, hash, ws[0]!.id],
      );
      await q(`UPDATE workspaces SET created_by = $2 WHERE id = $1`, [ws[0]!.id, rows[0]!.id]);
      return { id: rows[0]!.id, workspace_id: ws[0]!.id };
    });
    await ensureUserDefaults(user.id);
    await createSession(user.id);
    await logActivity(user.workspace_id, user.id, "setup", "Instalación inicial de la plataforma");
    return { ok: true };
  });

export const login = createServerFn({ method: "POST" })
  .validator(z.object({ email, password: z.string().min(1).max(200) }))
  .handler(async ({ data }) => {
    await assertNotRateLimited(data.email);
    const user = await queryOne<{
      id: string;
      password_hash: string;
      is_active: boolean;
      is_superadmin: boolean;
      workspace_id: string;
      ws_status: string;
    }>(
      `SELECT u.id, u.password_hash, u.is_active, u.is_superadmin, u.workspace_id, ${EFFECTIVE_STATUS_SQL()} AS ws_status
         FROM users u JOIN workspaces w ON w.id = u.workspace_id WHERE lower(u.email) = lower($1)`,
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
    // Espacio suspendido, dado de baja o vencido: no se abre sesión
    const access = accessFor(user.ws_status, user.is_superadmin);
    if (access !== "ok" && access !== "pending") {
      await logActivity(user.workspace_id, user.id, "login_bloqueado", user.ws_status);
      throw new Error(ACCESS_MESSAGE[access] ?? "Tu espacio no está habilitado.");
    }
    await recordAttempt(data.email, true);
    await createSession(user.id);
    await logActivity(user.workspace_id, user.id, "login");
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
        "Restablecer tu contraseña de Mi Agenda",
        `<p>Hola ${escapeHtml(user.name)},</p><p>Para elegir una contraseña nueva entrá a este enlace (vence en 1 hora):</p><p><a href="${link}">${link}</a></p><p>Si no lo pediste, ignorá este correo.</p>`,
      );
    }
    return { emailConfigured };
  });

export const adminResetLink = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string().uuid() }))
  .handler(async ({ data }) => {
    const admin = await requireAdmin();
    // Solo para personas del mismo espacio (aislamiento entre clientes)
    const user = await queryOne<{ id: string }>(
      `SELECT id FROM users WHERE id = $1 AND workspace_id = $2`,
      [data.userId, admin.workspace_id],
    );
    if (!user) throw new Error("Usuario no encontrado.");
    await logActivity(admin.workspace_id, admin.id, "enlace_contraseña", data.userId);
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
  .validator(
    z.object({
      email,
      name: z.string().trim().max(80).optional(),
      role: z.enum(["admin", "member"]).default("member"),
    }),
  )
  .handler(async ({ data }) => {
    const admin = await requireAdmin();
    return createInvitationFor(admin.workspace_id, admin, data);
  });

export const listInvitations = createServerFn({ method: "GET" }).handler(async () => {
  const admin = await requireAdmin();
  const [invitations, users, limits] = await Promise.all([
    query<{
      id: string;
      email: string;
      name: string | null;
      role: string;
      inviter: string | null;
      expires_at: string;
      accepted_at: string | null;
      revoked_at: string | null;
      created_at: string;
    }>(
      `SELECT i.id, i.email, i.name, i.role, u.name AS inviter, i.expires_at, i.accepted_at, i.revoked_at, i.created_at
         FROM invitations i LEFT JOIN users u ON u.id = i.invited_by
        WHERE i.workspace_id = $1 ORDER BY i.created_at DESC LIMIT 30`,
      [admin.workspace_id],
    ),
    query<{
      id: string;
      email: string;
      name: string;
      role: string;
      is_active: boolean;
      invited_by_name: string | null;
      last_login_at: string | null;
      sessions: number;
      created_at: string;
    }>(
      `SELECT u.id, u.email, u.name, u.role, u.is_active, inv.name AS invited_by_name, u.last_login_at,
              (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now()) AS sessions,
              u.created_at
         FROM users u LEFT JOIN users inv ON inv.id = u.invited_by
        WHERE u.workspace_id = $1 ORDER BY u.created_at`,
      [admin.workspace_id],
    ),
    workspaceLimits(admin.workspace_id),
  ]);
  return {
    invitations,
    users,
    maxUsers: limits?.max_users ?? 2,
    maxDevices: limits?.max_devices ?? 3,
    pendingInvites: limits?.pending_invites ?? 0,
  };
});

export const revokeInvitation = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    const admin = await requireAdmin();
    await query(
      `UPDATE invitations SET revoked_at = now() WHERE id = $1 AND workspace_id = $2 AND accepted_at IS NULL`,
      [data.id, admin.workspace_id],
    );
    return { ok: true };
  });

/** El administrador del espacio cambia el rol de un miembro o le quita / devuelve el acceso. */
export const updateMember = createServerFn({ method: "POST" })
  .validator(
    z.object({
      userId: z.string().uuid(),
      role: z.enum(["admin", "member"]).optional(),
      active: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const admin = await requireAdmin();
    if (data.userId === admin.id)
      throw new Error("No podés cambiar tu propio rol ni quitarte el acceso.");
    const target = await queryOne<{ id: string; is_superadmin: boolean }>(
      `SELECT id, is_superadmin FROM users WHERE id = $1 AND workspace_id = $2`,
      [data.userId, admin.workspace_id],
    );
    if (!target) throw new Error("Usuario no encontrado.");
    if (target.is_superadmin)
      throw new Error("No se puede modificar al propietario de la plataforma.");
    if (data.active === true) {
      const limits = await workspaceLimits(admin.workspace_id);
      if (limits && limits.users >= limits.max_users)
        throw new Error("El espacio alcanzó su límite de usuarios.");
    }
    await query(
      `UPDATE users SET role = coalesce($2, role), is_active = coalesce($3, is_active), updated_at = now() WHERE id = $1`,
      [data.userId, data.role ?? null, data.active ?? null],
    );
    if (data.active === false)
      await query(`DELETE FROM sessions WHERE user_id = $1`, [data.userId]);
    await logActivity(admin.workspace_id, admin.id, "miembro_actualizado", JSON.stringify(data));
    return { ok: true };
  });

export const getInvitation = createServerFn({ method: "GET" })
  .validator(z.object({ token: z.string().min(10).max(200) }))
  .handler(async ({ data }) => {
    const row = await queryOne<{
      email: string;
      name: string | null;
      inviter: string;
      workspace: string;
    }>(
      `SELECT i.email, i.name, u.name AS inviter, w.name AS workspace
         FROM invitations i JOIN users u ON u.id = i.invited_by JOIN workspaces w ON w.id = i.workspace_id
        WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
          AND w.status NOT IN ('suspended', 'cancelled')`,
      [sha256(data.token)],
    );
    return row ? { valid: true as const, ...row } : { valid: false as const };
  });

export const acceptInvitation = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(10).max(200), name, password }))
  .handler(async ({ data }) => {
    const hash = await hashPassword(data.password);
    const result = await transaction(async (q) => {
      const inv = (
        await q<{
          id: string;
          email: string;
          invited_by: string;
          workspace_id: string;
          role: string;
        }>(
          `SELECT id, email, invited_by, workspace_id, role FROM invitations
            WHERE token_hash = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
            FOR UPDATE`,
          [sha256(data.token)],
        )
      )[0];
      if (!inv) throw new Error("La invitación no es válida o ya venció.");
      // Bloquea el espacio para que dos aceptaciones simultáneas no superen el límite
      const ws = (
        await q<{ max_users: number; status: string }>(
          `SELECT max_users, status FROM workspaces WHERE id = $1 FOR UPDATE`,
          [inv.workspace_id],
        )
      )[0];
      if (!ws || ws.status === "suspended" || ws.status === "cancelled") {
        throw new Error("El espacio de esta invitación no está habilitado.");
      }
      const count = await q<{ n: number }>(
        `SELECT count(*)::int AS n FROM users WHERE workspace_id = $1 AND is_active`,
        [inv.workspace_id],
      );
      if ((count[0]?.n ?? 0) >= ws.max_users)
        throw new Error("El espacio ya tiene el máximo de usuarios de su plan.");
      const rows = await q<{ id: string }>(
        `INSERT INTO users (email, name, password_hash, role, workspace_id, invited_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [inv.email, data.name, hash, inv.role, inv.workspace_id, inv.invited_by],
      );
      await q(`UPDATE invitations SET accepted_at = now() WHERE id = $1`, [inv.id]);
      await q(
        `INSERT INTO notifications (user_id, kind, title, body, link)
         VALUES ($1, 'system', $2, 'Ya pueden compartir tareas, eventos, listas y notas.', '/configuracion')`,
        [inv.invited_by, `${data.name} aceptó tu invitación`],
      );
      return { id: rows[0]!.id, workspace_id: inv.workspace_id };
    });
    await ensureUserDefaults(result.id);
    await createSession(result.id);
    await logActivity(result.workspace_id, result.id, "alta_usuario", data.name);
    return { ok: true };
  });

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
