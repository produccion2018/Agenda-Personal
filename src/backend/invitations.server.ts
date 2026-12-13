import { query, queryOne } from "@/backend/db.server";
import {
  appUrl,
  logActivity,
  randomToken,
  sendMail,
  sha256,
  workspaceLimits,
} from "@/backend/auth.server";

/**
 * Crea una invitación para un espacio, respetando el límite de usuarios del plan.
 * La usan el administrador del espacio y el propietario de la plataforma.
 */
export async function createInvitationFor(
  workspaceId: string,
  inviter: { id: string; name: string },
  data: { email: string; name?: string | undefined; role: "admin" | "member" },
) {
  const limits = await workspaceLimits(workspaceId);
  if (!limits) throw new Error("Espacio no encontrado.");
  if (limits.users + limits.pending_invites >= limits.max_users) {
    throw new Error(
      `El espacio ya tiene ${limits.users} usuario(s) y ${limits.pending_invites} invitación(es) pendiente(s); el límite del plan es ${limits.max_users}.`,
    );
  }
  const exists = await queryOne(`SELECT 1 FROM users WHERE lower(email) = lower($1)`, [data.email]);
  if (exists) throw new Error("Ya existe una cuenta con ese correo.");
  // Revocar invitaciones pendientes anteriores al mismo correo
  await query(
    `UPDATE invitations SET revoked_at = now()
      WHERE lower(email) = lower($1) AND accepted_at IS NULL AND revoked_at IS NULL`,
    [data.email],
  );
  const token = randomToken();
  await query(
    `INSERT INTO invitations (email, name, token_hash, invited_by, expires_at, workspace_id, role)
     VALUES ($1, $2, $3, $4, now() + interval '7 days', $5, $6)`,
    [data.email, data.name || null, sha256(token), inviter.id, workspaceId, data.role],
  );
  const link = `${appUrl()}/invitacion?token=${token}`;
  const emailed = await sendMail(
    data.email,
    `${inviter.name} te invitó a Mi Agenda`,
    `<p>Hola${data.name ? " " + escapeHtml(data.name) : ""},</p><p>${escapeHtml(inviter.name)} te invitó a usar Mi Agenda. Creá tu cuenta desde este enlace (vence en 7 días):</p><p><a href="${link}">${link}</a></p>`,
  );
  await logActivity(workspaceId, inviter.id, "invitacion", `${data.email} (${data.role})`);
  return { link, emailed };
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
