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

export async function partnerOf(userId: string) {
  return queryOne<{ id: string; name: string }>(
    `SELECT id, name FROM users WHERE id <> $1 AND is_active ORDER BY created_at LIMIT 1`,
    [userId],
  );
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
  share: { enabled: boolean; permission: "view" | "edit" } | undefined,
) {
  if (!share) return;
  const partner = await partnerOf(owner.id);
  if (!partner) return;
  if (!share.enabled) {
    await query(
      `DELETE FROM shared_items WHERE item_type = $1 AND item_id = $2 AND owner_id = $3`,
      [type, itemId, owner.id],
    );
    return;
  }
  const rows = await query<{ inserted: boolean }>(
    `INSERT INTO shared_items (owner_id, shared_with_id, item_type, item_id, permission)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (item_type, item_id, shared_with_id) DO UPDATE SET permission = EXCLUDED.permission
     RETURNING (xmax = 0) AS inserted`,
    [owner.id, partner.id, type, itemId, share.permission],
  );
  if (rows[0]?.inserted) {
    await notifyUser(
      partner.id,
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
