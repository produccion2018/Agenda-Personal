import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { resetDatabase, TEST_URL, DEFAULT_WS } from "./setup";

/** Copia de seguridad cifrada (incluye audios) y restauración en una base vacía. */
async function snapshot() {
  const c = new pg.Client({ connectionString: TEST_URL });
  await c.connect();
  const { rows } = await c.query(`SELECT
     (SELECT count(*)::int FROM users) AS users,
     (SELECT count(*)::int FROM tasks) AS tasks,
     (SELECT count(*)::int FROM notes) AS notes,
     (SELECT md5(string_agg(md5(data), '' ORDER BY id)) FROM note_attachments) AS audio_hash`);
  await c.end();
  return rows[0];
}

describe("copias de seguridad", () => {
  const dir = mkdtempSync(join(tmpdir(), "mi-agenda-bk-"));
  const env = {
    ...process.env,
    DATABASE_URL: TEST_URL,
    BACKUP_PASSPHRASE: "clave-de-prueba-larga",
  };
  let before: Record<string, unknown>;

  beforeAll(async () => {
    await resetDatabase();
    const c = new pg.Client({ connectionString: TEST_URL });
    await c.connect();
    const u = await c.query(
      `INSERT INTO users (email, name, password_hash, workspace_id) VALUES ('a@b.c', 'A', 'x', ${DEFAULT_WS}) RETURNING id`,
    );
    const id = u.rows[0].id;
    await c.query(`INSERT INTO tasks (owner_id, title) VALUES ($1, 'Tarea')`, [id]);
    const n = await c.query(
      `INSERT INTO notes (owner_id, title) VALUES ($1, 'Con audio') RETURNING id`,
      [id],
    );
    await c.query(
      `INSERT INTO note_attachments (owner_id, note_id, kind, mime, size_bytes, data) VALUES ($1, $2, 'audio', 'audio/webm', 4, $3)`,
      [id, n.rows[0].id, Buffer.from([0x1a, 0x45, 0xdf, 0xa3])],
    );
    await c.end();
    before = await snapshot();
  });

  it("genera un archivo cifrado y lo restaura idéntico", async () => {
    execFileSync("node", ["scripts/backup.mjs", dir], { env, stdio: "pipe" });
    const file = readdirSync(dir).find((f) => f.endsWith(".json.gz.enc"));
    expect(file).toBeTruthy();
    await resetDatabase();
    execFileSync("node", ["scripts/restore.mjs", join(dir, file!)], { env, stdio: "pipe" });
    expect(await snapshot()).toEqual(before);
  });

  it("no restaura con una clave incorrecta ni sobre una base con datos", () => {
    const file = join(dir, readdirSync(dir)[0]!);
    expect(() =>
      execFileSync("node", ["scripts/restore.mjs", file], {
        env: { ...env, BACKUP_PASSPHRASE: "mala" },
        stdio: "pipe",
      }),
    ).toThrow();
    expect(() =>
      execFileSync("node", ["scripts/restore.mjs", file], { env, stdio: "pipe" }),
    ).toThrow();
  });
});
