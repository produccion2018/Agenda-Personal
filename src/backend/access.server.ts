import { query, queryOne } from "./db.server";

/**
 * Control de acceso por registro.
 * Cada entidad tiene owner_id; el otro usuario solo accede si existe una fila en shared_items.
 */

export type ShareableType = "task" | "event" | "reminder" | "note" | "routine";

const TABLE: Record<ShareableType, string> = {
  task: "tasks",
  event: "calendar_events",
  reminder: "reminders",
  note: "notes",
  routine: "routines",
};

export type Access = { ownerId: string; isOwner: boolean; permission: "owner" | "edit" | "view" };

/**
 * Verifica que el usuario pueda acceder al registro.
 * need = 'view' | 'edit' | 'owner'. Lanza error si no corresponde (sin revelar si existe).
 */
export async function assertAccess(
  userId: string,
  type: ShareableType,
  id: string,
  need: "view" | "edit" | "owner",
): Promise<Access> {
  // El dueño y quien consulta tienen que estar en el mismo espacio (aislamiento entre clientes)
  const row = await queryOne<{ owner_id: string; permission: "edit" | "view" | null }>(
    `SELECT t.owner_id,
            (SELECT s.permission FROM shared_items s
              WHERE s.item_type = $3 AND s.item_id = t.id AND s.shared_with_id = $2) AS permission
       FROM ${TABLE[type]} t
       JOIN users o ON o.id = t.owner_id
       JOIN users me ON me.id = $2 AND me.workspace_id = o.workspace_id
      WHERE t.id = $1`,
    [id, userId, type],
  );
  const notFound = new Error("No se encontró el elemento o no tenés permiso.");
  if (!row) throw notFound;
  if (row.owner_id === userId) return { ownerId: row.owner_id, isOwner: true, permission: "owner" };
  if (need === "owner" || !row.permission) throw notFound;
  if (need === "edit" && row.permission !== "edit") {
    throw new Error("Solo tenés permiso de lectura sobre este elemento.");
  }
  return { ownerId: row.owner_id, isOwner: false, permission: row.permission };
}

/** Fragmento SQL: ids compartidos con el usuario ($n) para un tipo. */
export function sharedWithClause(type: ShareableType, userParam: string, alias = "t") {
  return `${alias}.id IN (SELECT item_id FROM shared_items WHERE item_type = '${type}' AND shared_with_id = ${userParam})`;
}

/** Columnas extra que indican si un registro es compartido y con qué permiso. */
export function shareColumns(type: ShareableType, userParam: string, alias = "t") {
  return `
    (${alias}.owner_id = ${userParam}) AS is_owner,
    (SELECT u.name FROM users u WHERE u.id = ${alias}.owner_id) AS owner_name,
    (SELECT s.permission FROM shared_items s
      WHERE s.item_type = '${type}' AND s.item_id = ${alias}.id AND s.shared_with_id = ${userParam}) AS my_permission,
    (SELECT s.permission FROM shared_items s
      WHERE s.item_type = '${type}' AND s.item_id = ${alias}.id AND s.owner_id = ${userParam} LIMIT 1) AS shared_out,
    (SELECT array_agg(s.shared_with_id) FROM shared_items s
      WHERE s.item_type = '${type}' AND s.item_id = ${alias}.id AND s.owner_id = ${userParam}) AS shared_with`;
}

export type ShareFields = {
  is_owner: boolean;
  owner_name: string;
  my_permission: "view" | "edit" | null;
  shared_out: "view" | "edit" | null;
  shared_with: string[] | null;
};

/** Ids de usuarios que deben enterarse de un elemento (dueño + compartidos). */
export async function audience(type: ShareableType, id: string, ownerId: string) {
  const rows = await query<{ shared_with_id: string }>(
    `SELECT shared_with_id FROM shared_items WHERE item_type = $1 AND item_id = $2`,
    [type, id],
  );
  return [ownerId, ...rows.map((r) => r.shared_with_id)];
}

export async function removeShares(type: ShareableType, id: string) {
  await query(`DELETE FROM shared_items WHERE item_type = $1 AND item_id = $2`, [type, id]);
}

export async function userTimezone(userId: string) {
  const row = await queryOne<{ timezone: string }>(
    `SELECT timezone FROM user_preferences WHERE user_id = $1`,
    [userId],
  );
  return row?.timezone ?? "America/Argentina/Buenos_Aires";
}

/**
 * Control de concurrencia optimista: si el elemento cambió desde que el usuario lo abrió
 * (por ejemplo, desde el otro celular), no se sobrescribe y se avisa.
 */
export async function assertNotStale(
  type: ShareableType,
  id: string,
  expectedUpdatedAt: string | null | undefined,
) {
  if (!expectedUpdatedAt) return;
  const row = await queryOne<{ stale: boolean }>(
    `SELECT date_trunc('milliseconds', updated_at) > $2::timestamptz AS stale FROM ${TABLE[type]} WHERE id = $1`,
    [id, expectedUpdatedAt],
  );
  if (row?.stale) {
    throw new Error(
      "Este elemento se modificó en otro dispositivo. Cerrá y volvé a abrirlo para ver la última versión.",
    );
  }
}
