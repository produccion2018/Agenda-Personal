import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne, transaction } from "@/backend/db.server";
import { EFFECTIVE_STATUS_SQL, logActivity, requireSuperadmin } from "@/backend/auth.server";
import { createInvitationFor } from "@/backend/invitations.server";

/**
 * Panel del propietario de la plataforma.
 * Solo expone datos administrativos (espacios, cuentas, uso, pagos). Nunca el contenido privado
 * de los clientes (tareas, notas, eventos, salud, etc.).
 * Los cobros son manuales: no hay ninguna integración de cobro automático.
 */

const uuid = z.string().uuid();
const STATUS = z.enum(["free", "trial", "pending", "active", "expired", "suspended", "cancelled"]);
const KIND = z.enum(["personal", "pareja", "familia", "equipo"]);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida")
  .nullable()
  .optional();
const text = (max: number) => z.string().trim().max(max).nullable().optional();

export type WorkspaceRow = {
  id: string;
  name: string;
  kind: string;
  status: string;
  stored_status: string;
  billable: boolean;
  price_cents: number | null;
  plan_price_cents: number | null;
  currency: string;
  plan_id: string | null;
  plan_name: string | null;
  max_users: number;
  max_devices: number;
  trial_ends_at: string | null;
  paid_until: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  notes: string | null;
  users: number;
  devices: number;
  sessions: number;
  last_activity: string | null;
  last_payment: string | null;
  admin_name: string | null;
  created_at: string;
};

const WS_SELECT = `
  SELECT w.id, w.name, w.kind, ${EFFECTIVE_STATUS_SQL()} AS status, w.status AS stored_status, w.billable,
         w.price_cents, p.price_cents AS plan_price_cents, w.currency, w.plan_id, p.name AS plan_name,
         w.max_users, w.max_devices, w.trial_ends_at::text AS trial_ends_at, w.paid_until::text AS paid_until,
         w.contact_name, w.contact_email, w.contact_phone, w.notes,
         (SELECT count(*)::int FROM users u WHERE u.workspace_id = w.id AND u.is_active) AS users,
         (SELECT count(*)::int FROM notification_devices d JOIN users u ON u.id = d.user_id WHERE u.workspace_id = w.id) AS devices,
         (SELECT count(*)::int FROM sessions s JOIN users u ON u.id = s.user_id
           WHERE u.workspace_id = w.id AND s.expires_at > now()) AS sessions,
         (SELECT max(s.last_seen_at) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.workspace_id = w.id) AS last_activity,
         (SELECT max(pa.paid_at)::text FROM payments pa WHERE pa.workspace_id = w.id) AS last_payment,
         (SELECT u.name FROM users u WHERE u.workspace_id = w.id AND u.role = 'admin' ORDER BY u.created_at LIMIT 1) AS admin_name,
         w.created_at
    FROM workspaces w LEFT JOIN plans p ON p.id = w.plan_id`;

export const platformOverview = createServerFn({ method: "GET" }).handler(async () => {
  await requireSuperadmin();
  const [workspaces, plans, stats] = await Promise.all([
    query<WorkspaceRow>(`${WS_SELECT} ORDER BY w.created_at`),
    query<{
      id: string;
      name: string;
      description: string | null;
      price_cents: number;
      currency: string;
      billing_period: string;
      max_users: number;
      max_devices: number;
      trial_days: number;
      is_active: boolean;
      workspaces: number;
    }>(
      `SELECT p.id, p.name, p.description, p.price_cents, p.currency, p.billing_period, p.max_users,
              p.max_devices, p.trial_days, p.is_active,
              (SELECT count(*)::int FROM workspaces w WHERE w.plan_id = p.id) AS workspaces
         FROM plans p ORDER BY p.max_users, p.name`,
    ),
    queryOne<{ users: number; active_7d: number; devices: number; income_month: number }>(
      `SELECT (SELECT count(*)::int FROM users WHERE is_active) AS users,
              (SELECT count(DISTINCT user_id)::int FROM sessions WHERE last_seen_at > now() - interval '7 days') AS active_7d,
              (SELECT count(*)::int FROM notification_devices) AS devices,
              (SELECT coalesce(sum(amount_cents), 0)::int FROM payments
                WHERE paid_at >= date_trunc('month', current_date)) AS income_month`,
    ),
  ]);
  return { workspaces, plans, stats: stats! };
});

export const workspaceDetail = createServerFn({ method: "GET" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    await requireSuperadmin();
    const ws = await queryOne<WorkspaceRow>(`${WS_SELECT} WHERE w.id = $1`, [data.id]);
    if (!ws) throw new Error("Espacio no encontrado.");
    const [members, invitations, payments, activity] = await Promise.all([
      query<{
        id: string;
        name: string;
        email: string;
        role: string;
        is_active: boolean;
        is_superadmin: boolean;
        invited_by_name: string | null;
        last_login_at: string | null;
        sessions: number;
        devices: number;
        created_at: string;
      }>(
        `SELECT u.id, u.name, u.email, u.role, u.is_active, u.is_superadmin, inv.name AS invited_by_name,
                u.last_login_at,
                (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now()) AS sessions,
                (SELECT count(*)::int FROM notification_devices d WHERE d.user_id = u.id) AS devices,
                u.created_at
           FROM users u LEFT JOIN users inv ON inv.id = u.invited_by
          WHERE u.workspace_id = $1 ORDER BY u.created_at`,
        [data.id],
      ),
      query<{
        id: string;
        email: string;
        role: string;
        inviter: string | null;
        accepted_at: string | null;
        revoked_at: string | null;
        expires_at: string;
        created_at: string;
      }>(
        `SELECT i.id, i.email, i.role, u.name AS inviter, i.accepted_at, i.revoked_at, i.expires_at, i.created_at
           FROM invitations i LEFT JOIN users u ON u.id = i.invited_by
          WHERE i.workspace_id = $1 ORDER BY i.created_at DESC LIMIT 50`,
        [data.id],
      ),
      query<{
        id: string;
        amount_cents: number;
        currency: string;
        paid_at: string;
        period_from: string | null;
        period_to: string | null;
        method: string | null;
        reference: string | null;
        notes: string | null;
        recorded_by_name: string | null;
      }>(
        `SELECT p.id, p.amount_cents, p.currency, p.paid_at::text AS paid_at, p.period_from::text AS period_from,
                p.period_to::text AS period_to, p.method, p.reference, p.notes, u.name AS recorded_by_name
           FROM payments p LEFT JOIN users u ON u.id = p.recorded_by
          WHERE p.workspace_id = $1 ORDER BY p.paid_at DESC, p.created_at DESC`,
        [data.id],
      ),
      query<{
        id: string;
        action: string;
        details: string | null;
        user_name: string | null;
        created_at: string;
      }>(
        `SELECT a.id::text, a.action, a.details, u.name AS user_name, a.created_at
           FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
          WHERE a.workspace_id = $1 ORDER BY a.created_at DESC LIMIT 100`,
        [data.id],
      ),
    ]);
    return { workspace: ws, members, invitations, payments, activity };
  });

const workspaceFields = {
  name: z.string().trim().min(2, "Escribí un nombre").max(120),
  kind: KIND,
  plan_id: uuid.nullable().optional(),
  status: STATUS,
  billable: z.boolean(),
  price_cents: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  currency: z.string().trim().length(3).default("ARS"),
  max_users: z.number().int().min(1).max(500),
  max_devices: z.number().int().min(1).max(50),
  trial_ends_at: date,
  paid_until: date,
  contact_name: text(120),
  contact_email: z
    .string()
    .trim()
    .email("Correo inválido")
    .max(200)
    .nullable()
    .optional()
    .or(z.literal("")),
  contact_phone: text(40),
  notes: text(2000),
};

/** Crea un cliente (espacio) y devuelve el enlace para que su administrador cree su cuenta. */
export const createWorkspace = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...workspaceFields,
      admin_email: z
        .string()
        .trim()
        .toLowerCase()
        .email("Correo del administrador inválido")
        .max(200),
      admin_name: z.string().trim().max(80).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireSuperadmin();
    const ws = await queryOne<{ id: string }>(
      `INSERT INTO workspaces (name, kind, plan_id, status, billable, price_cents, currency, max_users, max_devices,
                               trial_ends_at, paid_until, contact_name, contact_email, contact_phone, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
               coalesce($10::date, CASE WHEN $4 = 'trial'
                 THEN current_date + coalesce((SELECT trial_days FROM plans WHERE id = $3), 14) END),
               $11, $12, $13, $14, $15, $16)
       RETURNING id`,
      [
        data.name,
        data.kind,
        data.plan_id ?? null,
        data.status,
        data.billable,
        data.price_cents ?? null,
        data.currency,
        data.max_users,
        data.max_devices,
        data.trial_ends_at ?? null,
        data.paid_until ?? null,
        data.contact_name || null,
        data.contact_email || data.admin_email,
        data.contact_phone || null,
        data.notes || null,
        me.id,
      ],
    );
    await logActivity(ws!.id, me.id, "espacio_creado", `${data.name} · ${data.status}`);
    const invite = await createInvitationFor(ws!.id, me, {
      email: data.admin_email,
      name: data.admin_name,
      role: "admin",
    });
    return { id: ws!.id, ...invite };
  });

export const updateWorkspace = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid, ...workspaceFields }))
  .handler(async ({ data }) => {
    const me = await requireSuperadmin();
    const before = await queryOne<{ status: string; max_users: number; users: number }>(
      `SELECT w.status, w.max_users,
              (SELECT count(*)::int FROM users u WHERE u.workspace_id = w.id AND u.is_active) AS users
         FROM workspaces w WHERE w.id = $1`,
      [data.id],
    );
    if (!before) throw new Error("Espacio no encontrado.");
    if (data.max_users < before.users) {
      throw new Error(
        `El espacio ya tiene ${before.users} usuarios activos. Desactivá cuentas antes de bajar el límite.`,
      );
    }
    await query(
      `UPDATE workspaces SET name = $2, kind = $3, plan_id = $4, status = $5, billable = $6, price_cents = $7,
              currency = $8, max_users = $9, max_devices = $10, trial_ends_at = $11, paid_until = $12,
              contact_name = $13, contact_email = $14, contact_phone = $15, notes = $16, updated_at = now()
        WHERE id = $1`,
      [
        data.id,
        data.name,
        data.kind,
        data.plan_id ?? null,
        data.status,
        data.billable,
        data.price_cents ?? null,
        data.currency,
        data.max_users,
        data.max_devices,
        data.trial_ends_at ?? null,
        data.paid_until ?? null,
        data.contact_name || null,
        data.contact_email || null,
        data.contact_phone || null,
        data.notes || null,
      ],
    );
    // Suspender o dar de baja cierra las sesiones abiertas del espacio (el propietario no se desconecta)
    if (data.status === "suspended" || data.status === "cancelled") {
      await query(
        `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE workspace_id = $1 AND NOT is_superadmin)`,
        [data.id],
      );
    }
    await logActivity(
      data.id,
      me.id,
      before.status !== data.status ? `estado_${data.status}` : "espacio_actualizado",
      before.status !== data.status ? `${before.status} → ${data.status}` : null,
    );
    return { ok: true };
  });

/** Invitar a una persona a un espacio desde el panel de la plataforma. */
export const platformInvite = createServerFn({ method: "POST" })
  .validator(
    z.object({
      workspaceId: uuid,
      email: z.string().trim().toLowerCase().email("Correo inválido").max(200),
      name: z.string().trim().max(80).optional(),
      role: z.enum(["admin", "member"]),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireSuperadmin();
    return createInvitationFor(data.workspaceId, me, data);
  });

/** Registrar un pago manual. Extiende el vencimiento y deja el espacio activo. */
export const recordPayment = createServerFn({ method: "POST" })
  .validator(
    z.object({
      workspaceId: uuid,
      amount_cents: z.number().int().min(0).max(1_000_000_000),
      currency: z.string().trim().length(3).default("ARS"),
      paid_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      period_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Indicá hasta cuándo cubre el pago"),
      method: text(60),
      reference: text(120),
      notes: text(500),
      activate: z.boolean().default(true),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireSuperadmin();
    await transaction(async (q) => {
      const ws = await q<{ paid_until: string | null }>(
        `SELECT paid_until::text AS paid_until FROM workspaces WHERE id = $1 FOR UPDATE`,
        [data.workspaceId],
      );
      if (!ws[0]) throw new Error("Espacio no encontrado.");
      await q(
        `INSERT INTO payments (workspace_id, amount_cents, currency, paid_at, period_from, period_to, method,
                               reference, notes, recorded_by)
         VALUES ($1, $2, $3, $4, coalesce($5::date + 1, $4::date), $6, $7, $8, $9, $10)`,
        [
          data.workspaceId,
          data.amount_cents,
          data.currency,
          data.paid_at,
          ws[0].paid_until,
          data.period_to,
          data.method || null,
          data.reference || null,
          data.notes || null,
          me.id,
        ],
      );
      await q(
        `UPDATE workspaces
            SET paid_until = greatest(coalesce(paid_until, $2::date), $2::date),
                status = CASE WHEN $3 AND status IN ('trial', 'pending', 'expired', 'active') THEN 'active' ELSE status END,
                updated_at = now()
          WHERE id = $1`,
        [data.workspaceId, data.period_to, data.activate],
      );
    });
    await logActivity(
      data.workspaceId,
      me.id,
      "pago_registrado",
      `${(data.amount_cents / 100).toFixed(2)} ${data.currency} hasta ${data.period_to}`,
    );
    return { ok: true };
  });

export const deletePayment = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireSuperadmin();
    const row = await queryOne<{ workspace_id: string; amount_cents: number; paid_at: string }>(
      `DELETE FROM payments WHERE id = $1 RETURNING workspace_id, amount_cents, paid_at::text AS paid_at`,
      [data.id],
    );
    if (row) {
      await logActivity(
        row.workspace_id,
        me.id,
        "pago_eliminado",
        `${row.amount_cents / 100} del ${row.paid_at}`,
      );
    }
    return { ok: true };
  });

/** Activar o desactivar una cuenta de cualquier espacio (no borra datos). */
export const platformSetUserActive = createServerFn({ method: "POST" })
  .validator(z.object({ userId: uuid, active: z.boolean() }))
  .handler(async ({ data }) => {
    const me = await requireSuperadmin();
    if (data.userId === me.id) throw new Error("No podés desactivar tu propia cuenta.");
    const u = await queryOne<{ workspace_id: string }>(
      `UPDATE users SET is_active = $2, updated_at = now() WHERE id = $1 AND NOT is_superadmin RETURNING workspace_id`,
      [data.userId, data.active],
    );
    if (!u) throw new Error("Usuario no encontrado.");
    if (!data.active) await query(`DELETE FROM sessions WHERE user_id = $1`, [data.userId]);
    await logActivity(
      u.workspace_id,
      me.id,
      data.active ? "usuario_activado" : "usuario_desactivado",
      data.userId,
    );
    return { ok: true };
  });

export const savePlan = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: uuid.optional(),
      name: z.string().trim().min(2).max(60),
      description: text(300),
      price_cents: z.number().int().min(0).max(1_000_000_000),
      currency: z.string().trim().length(3).default("ARS"),
      billing_period: z.enum(["monthly", "yearly"]),
      max_users: z.number().int().min(1).max(500),
      max_devices: z.number().int().min(1).max(50),
      trial_days: z.number().int().min(0).max(365),
      is_active: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireSuperadmin();
    const values = [
      data.name,
      data.description || null,
      data.price_cents,
      data.currency,
      data.billing_period,
      data.max_users,
      data.max_devices,
      data.trial_days,
      data.is_active,
    ];
    if (data.id) {
      await query(
        `UPDATE plans SET name = $2, description = $3, price_cents = $4, currency = $5, billing_period = $6,
                max_users = $7, max_devices = $8, trial_days = $9, is_active = $10, updated_at = now()
          WHERE id = $1`,
        [data.id, ...values],
      );
    } else {
      await query(
        `INSERT INTO plans (name, description, price_cents, currency, billing_period, max_users, max_devices, trial_days, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        values,
      );
    }
    await logActivity(null, me.id, "plan_guardado", data.name);
    return { ok: true };
  });

export const platformActivity = createServerFn({ method: "GET" }).handler(async () => {
  await requireSuperadmin();
  return query<{
    id: string;
    action: string;
    details: string | null;
    user_name: string | null;
    workspace_name: string | null;
    created_at: string;
  }>(
    `SELECT a.id::text, a.action, a.details, u.name AS user_name, w.name AS workspace_name, a.created_at
       FROM activity_log a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN workspaces w ON w.id = a.workspace_id
      ORDER BY a.created_at DESC LIMIT 200`,
  );
});
