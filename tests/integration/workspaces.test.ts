import { beforeAll, describe, expect, it } from "vitest";
import { resetDatabase } from "./setup";

/**
 * Multiempresa: aislamiento real en el backend, límites por plan, estados del espacio
 * y registro de pagos.
 */

let db: typeof import("@/backend/db.server");
let auth: typeof import("@/backend/auth.server");
let access: typeof import("@/backend/access.server");
let share: typeof import("@/backend/share.server");
let inv: typeof import("@/backend/invitations.server");

let wsA: string;
let wsB: string;
let ana: string;
let andres: string;
let bruno: string;

async function workspace(name: string, extra: Record<string, unknown> = {}) {
  const cols = ["name", ...Object.keys(extra)];
  const vals = [name, ...Object.values(extra)];
  const rows = await db.query<{ id: string }>(
    `INSERT INTO workspaces (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
    vals,
  );
  return rows[0]!.id;
}

async function user(ws: string, email: string, name: string, role = "member") {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, role, workspace_id) VALUES ($1, $2, 'x', $3, $4) RETURNING id`,
    [email, name, role, ws],
  );
  await auth.ensureUserDefaults(rows[0]!.id);
  return rows[0]!.id;
}

async function session(userId: string) {
  const token = auth.randomToken();
  await db.query(
    `INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')`,
    [auth.sha256(token), userId],
  );
  return token;
}

beforeAll(async () => {
  process.env.APP_URL = "https://agenda.test";
  await resetDatabase();
  db = await import("@/backend/db.server");
  auth = await import("@/backend/auth.server");
  access = await import("@/backend/access.server");
  share = await import("@/backend/share.server");
  inv = await import("@/backend/invitations.server");
  wsA = await workspace("Cliente A", { status: "active", max_users: 3 });
  wsB = await workspace("Cliente B", { status: "trial", max_users: 2 });
  ana = await user(wsA, "ana@a.test", "Ana", "admin");
  andres = await user(wsA, "andres@a.test", "Andrés");
  bruno = await user(wsB, "bruno@b.test", "Bruno", "admin");
});

describe("aislamiento entre clientes", () => {
  it("nadie de otro espacio accede a un elemento, ni siquiera si existe una fila compartida", async () => {
    const task = (
      await db.query<{ id: string }>(
        `INSERT INTO tasks (owner_id, title) VALUES ($1, 'Privada A') RETURNING id`,
        [ana],
      )
    )[0]!.id;
    await expect(access.assertAccess(bruno, "task", task, "view")).rejects.toThrow(
      /No se encontró/,
    );
  });

  it("la base rechaza compartir con alguien de otro espacio", async () => {
    const task = (
      await db.query<{ id: string }>(
        `INSERT INTO tasks (owner_id, title) VALUES ($1, 'Otra') RETURNING id`,
        [ana],
      )
    )[0]!.id;
    await expect(
      db.query(
        `INSERT INTO shared_items (owner_id, shared_with_id, item_type, item_id, permission) VALUES ($1, $2, 'task', $3, 'view')`,
        [ana, bruno, task],
      ),
    ).rejects.toThrow(/otro espacio/);
  });

  it("compartir ignora ids de otros espacios y solo llega a los miembros elegidos", async () => {
    const task = (
      await db.query<{ id: string }>(
        `INSERT INTO tasks (owner_id, title) VALUES ($1, 'Compartida') RETURNING id`,
        [ana],
      )
    )[0]!.id;
    await share.applyShare({ id: ana, name: "Ana" }, "task", task, "Compartida", {
      enabled: true,
      permission: "view",
      userIds: [bruno, andres],
    });
    const rows = await db.query<{ shared_with_id: string }>(
      `SELECT shared_with_id FROM shared_items WHERE item_id = $1`,
      [task],
    );
    expect(rows.map((r) => r.shared_with_id)).toEqual([andres]);
    await expect(access.assertAccess(andres, "task", task, "view")).resolves.toBeTruthy();
    await expect(access.assertAccess(bruno, "task", task, "view")).rejects.toThrow();
  });

  it("los miembros con quienes se puede compartir son solo los del mismo espacio", async () => {
    expect((await share.workspaceMembers(ana)).map((m) => m.id)).toEqual([andres]);
    expect(await share.workspaceMembers(bruno)).toEqual([]);
  });
});

describe("límites del plan", () => {
  it("no se puede invitar por encima del máximo de usuarios (cuenta invitaciones pendientes)", async () => {
    // Cliente A: 2 usuarios, máximo 3 → entra una invitación más
    const r = await inv.createInvitationFor(
      wsA,
      { id: ana, name: "Ana" },
      { email: "nuevo@a.test", role: "member" },
    );
    expect(r.link).toMatch(/^https:\/\/agenda\.test\/invitacion\?token=/);
    await expect(
      inv.createInvitationFor(
        wsA,
        { id: ana, name: "Ana" },
        { email: "otro@a.test", role: "member" },
      ),
    ).rejects.toThrow(/límite del plan es 3/);
  });

  it("no se puede invitar un correo que ya tiene cuenta", async () => {
    await expect(
      inv.createInvitationFor(
        wsB,
        { id: bruno, name: "Bruno" },
        { email: "ana@a.test", role: "member" },
      ),
    ).rejects.toThrow(/Ya existe una cuenta/);
  });

  it("la invitación queda en el espacio correcto con su rol", async () => {
    await inv.createInvitationFor(
      wsB,
      { id: bruno, name: "Bruno" },
      { email: "socia@b.test", role: "admin" },
    );
    const row = await db.queryOne<{ workspace_id: string; role: string; invited_by: string }>(
      `SELECT workspace_id, role, invited_by FROM invitations WHERE email = 'socia@b.test'`,
    );
    expect(row).toEqual({ workspace_id: wsB, role: "admin", invited_by: bruno });
  });
});

describe("estado del espacio", () => {
  it("activo → acceso normal", async () => {
    const u = await auth.userFromToken(await session(ana));
    expect(u?.workspace_id).toBe(wsA);
    expect(u?.access).toBe("ok");
  });

  it("prueba vencida → vencido (bloqueado)", async () => {
    await db.query(`UPDATE workspaces SET trial_ends_at = current_date - 1 WHERE id = $1`, [wsB]);
    const u = await auth.userFromToken(await session(bruno));
    expect(u?.ws_status).toBe("expired");
    expect(u?.access).toBe("expired");
    await db.query(`UPDATE workspaces SET trial_ends_at = current_date + 10 WHERE id = $1`, [wsB]);
  });

  it("pago vencido hace más de 3 días → vencido; dentro de la gracia sigue activo", async () => {
    await db.query(`UPDATE workspaces SET paid_until = current_date - 2 WHERE id = $1`, [wsA]);
    expect((await auth.userFromToken(await session(ana)))?.access).toBe("ok");
    await db.query(`UPDATE workspaces SET paid_until = current_date - 10 WHERE id = $1`, [wsA]);
    expect((await auth.userFromToken(await session(ana)))?.access).toBe("expired");
    await db.query(`UPDATE workspaces SET paid_until = current_date + 30 WHERE id = $1`, [wsA]);
  });

  it("suspendido → bloqueado; el propietario de la plataforma nunca queda afuera", async () => {
    await db.query(`UPDATE workspaces SET status = 'suspended' WHERE id = $1`, [wsB]);
    expect((await auth.userFromToken(await session(bruno)))?.access).toBe("suspended");
    expect(auth.accessFor("suspended", true)).toBe("ok");
    await db.query(`UPDATE workspaces SET status = 'trial' WHERE id = $1`, [wsB]);
  });

  it("pago pendiente → puede usar la app, con aviso", async () => {
    expect(auth.accessFor("pending", false)).toBe("pending");
  });

  it("los avisos push no se encolan para espacios suspendidos", async () => {
    const { dispatchDuePush } = await import("@/backend/reminders.server");
    const push = await import("@/backend/push.server");
    push.__setPushSenderForTests(async () => ({ statusCode: 201 }) as never);
    await db.query(
      `INSERT INTO notification_devices (user_id, endpoint, p256dh, auth) VALUES ($1, 'https://push.test/b', 'pppppppppppp', 'aaaa')`,
      [bruno],
    );
    await db.query(`UPDATE notification_preferences SET push = true WHERE user_id = $1`, [bruno]);
    await db.query(
      `INSERT INTO reminders (owner_id, title, remind_at) VALUES ($1, 'Aviso B', now() - interval '1 minute')`,
      [bruno],
    );
    await db.query(`UPDATE workspaces SET status = 'suspended' WHERE id = $1`, [wsB]);
    const r = await dispatchDuePush("test");
    expect(r.enqueued).toBe(0);
    await db.query(`UPDATE workspaces SET status = 'trial' WHERE id = $1`, [wsB]);
    expect((await dispatchDuePush("test")).enqueued).toBe(1);
    push.__setPushSenderForTests(null);
    process.env.APP_URL = "https://agenda.test";
  });
});

describe("migración de datos existentes", () => {
  it("toda cuenta pertenece a un espacio (NOT NULL)", async () => {
    await expect(
      db.query(`INSERT INTO users (email, name, password_hash) VALUES ('sin@ws.test', 'Sin', 'x')`),
    ).rejects.toThrow(/workspace_id/);
  });
});
