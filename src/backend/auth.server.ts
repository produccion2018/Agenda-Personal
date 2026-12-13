import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import {
  deleteCookie,
  getCookie,
  getRequestHeader,
  getRequestIP,
  setCookie,
} from "@tanstack/react-start/server";
import { query, queryOne } from "./db.server";

/**
 * Autenticación real del lado del servidor.
 * - Contraseñas con scrypt (sal aleatoria, comparación en tiempo constante).
 * - Sesiones opacas: la cookie lleva un token aleatorio; la base guarda solo su hash SHA-256.
 * - Cookie HttpOnly + Secure (en producción) + SameSite=Lax.
 * - La identidad SIEMPRE sale de la sesión, nunca de un id enviado por el cliente.
 */

export const SESSION_COOKIE = "ls_session";
const SESSION_DAYS = 30;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEYLEN = 64;

export type WorkspaceAccess = "ok" | "pending" | "expired" | "suspended" | "cancelled";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: "admin" | "member";
  avatar_id: string | null;
  workspace_id: string;
  is_superadmin: boolean;
  /** Estado efectivo del espacio (considera vencimientos de pago y de prueba). */
  ws_status: string;
  access: WorkspaceAccess;
};

/**
 * Estado efectivo de un espacio. Los cobros son manuales: el estado lo define el propietario
 * de la plataforma, y acá solo se considera si la prueba o el período pago ya vencieron.
 */
export const EFFECTIVE_STATUS_SQL = (w = "w") => `CASE
  WHEN ${w}.status = 'trial' AND ${w}.trial_ends_at IS NOT NULL AND ${w}.trial_ends_at < current_date THEN 'expired'
  WHEN ${w}.status IN ('active', 'pending') AND ${w}.paid_until IS NOT NULL AND ${w}.paid_until < current_date - 3 THEN 'expired'
  ELSE ${w}.status END`;

export function accessFor(status: string, isSuperadmin: boolean): WorkspaceAccess {
  if (isSuperadmin) return "ok";
  if (status === "suspended" || status === "cancelled" || status === "expired") return status;
  if (status === "pending") return "pending";
  return "ok";
}

export const ACCESS_MESSAGE: Record<string, string> = {
  suspended: "Tu espacio de Mi Agenda está suspendido. Contactá al administrador de la plataforma.",
  cancelled:
    "Tu espacio de Mi Agenda fue dado de baja. Contactá al administrador de la plataforma.",
  expired:
    "El período de uso de tu espacio venció. Contactá al administrador de la plataforma para renovarlo.",
};

function scryptAsync(password: string, salt: Buffer, n: number, r: number, p: number) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, KEYLEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string) {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, keyB64] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(keyB64, "base64");
  const key = await scryptAsync(
    password,
    Buffer.from(saltB64, "base64"),
    Number(n),
    Number(r),
    Number(p),
  );
  return key.length === expected.length && timingSafeEqual(key, expected);
}

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function clientIp() {
  try {
    return getRequestIP({ xForwardedFor: true }) ?? null;
  } catch {
    return null;
  }
}

const isProd = process.env.NODE_ENV === "production";

export async function createSession(userId: string) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await query(
    `INSERT INTO sessions (id, user_id, user_agent, ip, expires_at) VALUES ($1, $2, $3, $4, $5)`,
    [
      sha256(token),
      userId,
      (getRequestHeader("user-agent") ?? "").slice(0, 300),
      clientIp(),
      expires,
    ],
  );
  // Límite de dispositivos conectados por persona (lo define el plan del espacio):
  // al superarlo se cierra la sesión más antigua.
  await query(
    `DELETE FROM sessions WHERE id IN (
       SELECT s.id FROM sessions s
        WHERE s.user_id = $1
        ORDER BY s.last_seen_at DESC
        OFFSET (SELECT w.max_devices FROM users u JOIN workspaces w ON w.id = u.workspace_id WHERE u.id = $1))`,
    [userId],
  );
  await query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [userId]);
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession() {
  const token = getCookie(SESSION_COOKIE);
  if (token) await query(`DELETE FROM sessions WHERE id = $1`, [sha256(token)]);
  deleteCookie(SESSION_COOKIE, { path: "/" });
}

/** Lee la sesión desde un token (para rutas que reciben el Request directo). */
export async function userFromToken(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  const row = await queryOne<
    Omit<SessionUser, "access"> & { expires_at: string; session_id: string }
  >(
    `SELECT u.id, u.email, u.name, u.role, u.avatar_id, u.workspace_id, u.is_superadmin,
            ${EFFECTIVE_STATUS_SQL()} AS ws_status, s.expires_at, s.id AS session_id
       FROM sessions s JOIN users u ON u.id = s.user_id JOIN workspaces w ON w.id = u.workspace_id
      WHERE s.id = $1 AND s.expires_at > now() AND u.is_active`,
    [sha256(token)],
  );
  if (!row) return null;
  // Renovación deslizante: si quedan menos de 15 días, extender.
  if (new Date(row.expires_at).getTime() - Date.now() < 15 * 86_400_000) {
    await query(`UPDATE sessions SET expires_at = $2, last_seen_at = now() WHERE id = $1`, [
      row.session_id,
      new Date(Date.now() + SESSION_DAYS * 86_400_000),
    ]);
  }
  await query(
    `UPDATE sessions SET last_seen_at = now() WHERE id = $1 AND last_seen_at < now() - interval '5 minutes'`,
    [row.session_id],
  );
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    avatar_id: row.avatar_id,
    workspace_id: row.workspace_id,
    is_superadmin: row.is_superadmin,
    ws_status: row.ws_status,
    access: accessFor(row.ws_status, row.is_superadmin),
  };
}

export async function getSessionUser() {
  return userFromToken(getCookie(SESSION_COOKIE));
}

/** Usuario con sesión válida y espacio habilitado (aislamiento: todo cuelga de user.workspace_id). */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new Error("Tu sesión expiró. Volvé a iniciar sesión.");
  if (user.access !== "ok" && user.access !== "pending") {
    throw new Error(ACCESS_MESSAGE[user.access] ?? "Tu espacio no está habilitado.");
  }
  return user;
}

/** Propietario de la plataforma (Mauro). */
export async function requireSuperadmin(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user || !user.is_superadmin)
    throw new Error("No tenés permiso para acceder al panel de la plataforma.");
  return user;
}

export async function logActivity(
  workspaceId: string | null,
  userId: string | null,
  action: string,
  details?: string | null,
) {
  await query(
    `INSERT INTO activity_log (workspace_id, user_id, action, details, ip) VALUES ($1, $2, $3, $4, $5)`,
    [workspaceId, userId, action, details ?? null, clientIp()],
  ).catch((err) => console.error("logActivity", err));
}

export async function workspaceLimits(workspaceId: string) {
  return queryOne<{
    max_users: number;
    max_devices: number;
    users: number;
    pending_invites: number;
  }>(
    `SELECT w.max_users, w.max_devices,
            (SELECT count(*)::int FROM users u WHERE u.workspace_id = w.id AND u.is_active) AS users,
            (SELECT count(*)::int FROM invitations i WHERE i.workspace_id = w.id AND i.accepted_at IS NULL
                AND i.revoked_at IS NULL AND i.expires_at > now()) AS pending_invites
       FROM workspaces w WHERE w.id = $1`,
    [workspaceId],
  );
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") throw new Error("Solo el administrador puede hacer esto.");
  return user;
}

/** Limita intentos fallidos: 5 por correo o 20 por IP cada 15 minutos. */
export async function assertNotRateLimited(email: string) {
  const ip = clientIp();
  const row = await queryOne<{ by_email: number; by_ip: number }>(
    `SELECT
       count(*) FILTER (WHERE lower(email) = lower($1)) AS by_email,
       count(*) FILTER (WHERE ip = $2) AS by_ip
     FROM login_attempts
     WHERE success = false AND created_at > now() - interval '15 minutes'`,
    [email, ip],
  );
  if (row && (row.by_email >= 5 || row.by_ip >= 20)) {
    throw new Error("Demasiados intentos fallidos. Esperá 15 minutos y volvé a probar.");
  }
}

export async function recordAttempt(email: string, success: boolean) {
  await query(`INSERT INTO login_attempts (email, ip, success) VALUES ($1, $2, $3)`, [
    email,
    clientIp(),
    success,
  ]);
}

export function appUrl() {
  const fromEnv = process.env.APP_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  const host = getRequestHeader("x-forwarded-host") ?? getRequestHeader("host") ?? "localhost:3000";
  const proto =
    getRequestHeader("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Envío de correo con Resend (opcional). Devuelve false si no está configurado. */
export async function sendMail(to: string, subject: string, html: string) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject, html }),
  });
  if (!res.ok) {
    console.error("Resend error", res.status, await res.text().catch(() => ""));
    return false;
  }
  return true;
}

export async function ensureUserDefaults(userId: string) {
  await query(`INSERT INTO user_preferences (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, [
    userId,
  ]);
  await query(`INSERT INTO notification_preferences (user_id) VALUES ($1) ON CONFLICT DO NOTHING`, [
    userId,
  ]);
}
