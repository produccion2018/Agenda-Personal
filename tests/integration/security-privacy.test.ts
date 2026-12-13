import { beforeAll, describe, expect, it } from "vitest";
import { resetDatabase, DEFAULT_WS } from "./setup";

let db: typeof import("@/backend/db.server");
let auth: typeof import("@/backend/auth.server");
let access: typeof import("@/backend/access.server");
let mauro: string;
let mireya: string;

async function user(email: string, name: string, role = "member") {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, role, workspace_id) VALUES ($1, $2, $3, $4, ${DEFAULT_WS}) RETURNING id`,
    [email, name, await auth.hashPassword("ClaveSegura123"), role],
  );
  await auth.ensureUserDefaults(rows[0]!.id);
  return rows[0]!.id;
}

beforeAll(async () => {
  await resetDatabase();
  db = await import("@/backend/db.server");
  auth = await import("@/backend/auth.server");
  access = await import("@/backend/access.server");
  mauro = await user("mauro@test.local", "Mauro", "admin");
  mireya = await user("mireya@test.local", "Mireya");
});

describe("contraseñas", () => {
  it("se guardan con scrypt y se verifican", async () => {
    const hash = await auth.hashPassword("MiClave123!");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(hash).not.toContain("MiClave123!");
    expect(await auth.verifyPassword("MiClave123!", hash)).toBe(true);
    expect(await auth.verifyPassword("otra", hash)).toBe(false);
  });
  it("cada hash usa una sal distinta", async () => {
    expect(await auth.hashPassword("igual")).not.toBe(await auth.hashPassword("igual"));
  });
});

describe("sesiones", () => {
  it("token válido → usuario; vencido o desactivado → nada", async () => {
    const token = auth.randomToken();
    await db.query(
      `INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')`,
      [auth.sha256(token), mauro],
    );
    expect((await auth.userFromToken(token))?.id).toBe(mauro);

    const expired = auth.randomToken();
    await db.query(
      `INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() - interval '1 minute')`,
      [auth.sha256(expired), mauro],
    );
    expect(await auth.userFromToken(expired)).toBeNull();
    expect(await auth.userFromToken("token-inventado")).toBeNull();
    expect(await auth.userFromToken(null)).toBeNull();

    await db.query(`UPDATE users SET is_active = false WHERE id = $1`, [mauro]);
    expect(await auth.userFromToken(token)).toBeNull();
    await db.query(`UPDATE users SET is_active = true WHERE id = $1`, [mauro]);
  });
  it("la base guarda solo el hash del token, nunca el token", async () => {
    const token = auth.randomToken();
    await db.query(
      `INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + interval '1 day')`,
      [auth.sha256(token), mireya],
    );
    const rows = await db.query(`SELECT 1 FROM sessions WHERE id = $1`, [token]);
    expect(rows).toHaveLength(0);
  });
});

describe("privacidad entre Mauro y Mireya", () => {
  let taskId: string;
  beforeAll(async () => {
    taskId = (
      await db.query<{ id: string }>(
        `INSERT INTO tasks (owner_id, title) VALUES ($1, 'Privada de Mauro') RETURNING id`,
        [mauro],
      )
    )[0]!.id;
  });

  it("Mireya no puede ver, editar ni borrar lo privado de Mauro", async () => {
    await expect(access.assertAccess(mireya, "task", taskId, "view")).rejects.toThrow(
      /No se encontró/,
    );
    await expect(access.assertAccess(mireya, "task", taskId, "edit")).rejects.toThrow();
    await expect(access.assertAccess(mireya, "task", taskId, "owner")).rejects.toThrow();
  });

  it("un id inventado no revela si existe", async () => {
    await expect(
      access.assertAccess(mireya, "task", "00000000-0000-0000-0000-000000000000", "view"),
    ).rejects.toThrow(/No se encontró/);
  });

  it("las listas solo devuelven lo propio y lo compartido", async () => {
    const visible = (uid: string) =>
      db.query<{ id: string }>(
        `SELECT t.id FROM tasks t WHERE t.owner_id = $1 OR ${access.sharedWithClause("task", "$1")}`,
        [uid],
      );
    expect(await visible(mireya)).toHaveLength(0);
    expect((await visible(mauro)).map((r) => r.id)).toContain(taskId);
  });

  it("compartido como 'solo ver': puede ver, no editar ni borrar", async () => {
    await db.query(
      `INSERT INTO shared_items (owner_id, shared_with_id, item_type, item_id, permission) VALUES ($1, $2, 'task', $3, 'view')`,
      [mauro, mireya, taskId],
    );
    await expect(access.assertAccess(mireya, "task", taskId, "view")).resolves.toMatchObject({
      isOwner: false,
    });
    await expect(access.assertAccess(mireya, "task", taskId, "edit")).rejects.toThrow(
      /permiso de lectura/,
    );
    await expect(access.assertAccess(mireya, "task", taskId, "owner")).rejects.toThrow();
  });

  it("compartido como 'puede editar': edita pero no borra ni re-comparte", async () => {
    await db.query(`UPDATE shared_items SET permission = 'edit' WHERE item_id = $1`, [taskId]);
    await expect(access.assertAccess(mireya, "task", taskId, "edit")).resolves.toMatchObject({
      permission: "edit",
    });
    await expect(access.assertAccess(mireya, "task", taskId, "owner")).rejects.toThrow();
  });

  it("al dejar de compartir, vuelve a ser privado", async () => {
    await access.removeShares("task", taskId);
    await expect(access.assertAccess(mireya, "task", taskId, "view")).rejects.toThrow();
  });

  it("la base impide compartir con uno mismo", async () => {
    await expect(
      db.query(
        `INSERT INTO shared_items (owner_id, shared_with_id, item_type, item_id) VALUES ($1, $1, 'task', $2)`,
        [mauro, taskId],
      ),
    ).rejects.toThrow();
  });

  it("concurrencia optimista: no sobrescribe cambios hechos en otro dispositivo", async () => {
    const [row] = await db.query<{ updated_at: string }>(
      `SELECT updated_at FROM tasks WHERE id = $1`,
      [taskId],
    );
    await expect(access.assertNotStale("task", taskId, row!.updated_at)).resolves.toBeUndefined();
    await db.query(`UPDATE tasks SET updated_at = now() + interval '1 second' WHERE id = $1`, [
      taskId,
    ]);
    await expect(access.assertNotStale("task", taskId, row!.updated_at)).rejects.toThrow(
      /otro dispositivo/,
    );
  });
});
