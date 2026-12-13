import { query, queryOne } from "./db.server";
import type { ShareableType } from "./access.server";
import { notifyUser } from "./push.server";

const LABEL: Record<ShareableType, { noun: string; link: string }> = {
  task: { noun: "una tarea", link: "/tareas" },
  event: { noun: "un evento", link: "/calendario" },
  reminder: { noun: "un recordatorio", link: "/recordatorios" },
  note: { noun: "una nota", link: "/notas" },
  routine: { noun: "una lista", link: "/mi-dia" },
};

/** Otros miembros activos del mismo espacio (los únicos con quienes se puede compartir). */
export async function workspaceMembers(userId: string) {
  return query<{ id: string; name: string }>(
    `SELECT u.id, u.name FROM users u
      WHERE u.workspace_id = (SELECT workspace_id FROM users WHERE id = $1) AND u.id <> $1 AND u.is_active
      ORDER BY u.created_at`,
    [userId],
  );
}

export async function partnerOf(userId: string) {
  return (await workspaceMembers(userId))[0] ?? null;
}

/**
 * Comparte (o deja de compartir) un elemento con el otro usuario.
 * Solo el dueño puede llamar a esta función (verificado antes por assertAccess 'owner').
 */
export async function applyShare(
  owner: { id: string; name: string },
  type: ShareableType,
  itemId: string,
  title: string,
  share:
    { enabled: boolean; permission: "view" | "edit"; userIds?: string[] | undefined } | undefined,
) {
  if (!share) return;
  const members = await workspaceMembers(owner.id);
  // Solo se admiten ids de miembros del mismo espacio; si no se indican, se comparte con todos
  const allowed = new Set(members.map((m) => m.id));
  const targets = share.enabled
    ? share.userIds?.length
      ? share.userIds.filter((id) => allowed.has(id))
      : [...allowed]
    : [];
  await query(
    `DELETE FROM shared_items WHERE item_type = $1 AND item_id = $2 AND owner_id = $3
       AND NOT (shared_with_id = ANY($4::uuid[]))`,
    [type, itemId, owner.id, targets],
  );
  for (const uid of targets) {
    const rows = await query<{ inserted: boolean }>(
      `INSERT INTO shared_items (owner_id, shared_with_id, item_type, item_id, permission)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (item_type, item_id, shared_with_id) DO UPDATE SET permission = EXCLUDED.permission
       RETURNING (xmax = 0) AS inserted`,
      [owner.id, uid, type, itemId, share.permission],
    );
    if (rows[0]?.inserted) {
      await notifyUser(
        uid,
        {
          kind: "shared",
          title: `${owner.name} compartió ${LABEL[type].noun} con vos`,
          body: title,
          link: LABEL[type].link,
          refId: itemId,
        },
        { push: true },
      );
    }
  }
}
