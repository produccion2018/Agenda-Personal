// Restaura una copia generada por scripts/backup.mjs en una base VACÍA con las migraciones aplicadas.
// Uso: [BACKUP_PASSPHRASE=...] DATABASE_URL=... node scripts/restore.mjs backups/mi-agenda-....json.gz[.enc] [--force]
// Por seguridad se niega a escribir si la base ya tiene usuarios (salvo --force, que BORRA todo antes).
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createDecipheriv, scryptSync } from "node:crypto";
import pg from "pg";

const [file, flag] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!url || !file) {
  console.error("Uso: DATABASE_URL=... node scripts/restore.mjs archivo.json.gz [--force]");
  process.exit(1);
}
let raw = await readFile(file);
if (raw.subarray(0, 5).toString() === "MIAG1") {
  const pass = process.env.BACKUP_PASSPHRASE;
  if (!pass) throw new Error("La copia está cifrada: definí BACKUP_PASSPHRASE.");
  const salt = raw.subarray(5, 21);
  const iv = raw.subarray(21, 33);
  const tag = raw.subarray(33, 49);
  const key = scryptSync(pass, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  raw = Buffer.concat([decipher.update(raw.subarray(49)), decipher.final()]);
}
const dump = JSON.parse(gunzipSync(raw).toString("utf8"));
if (dump.app !== "mi-agenda") throw new Error("El archivo no es una copia de Mi Agenda.");

const isLocal = /localhost|127\.0\.0\.1/.test(url);
const client = new pg.Client({ connectionString: url, ssl: isLocal ? false : { rejectUnauthorized: true } });
await client.connect();
try {
  const { rows } = await client.query("SELECT count(*)::int AS n FROM users");
  if (rows[0].n > 0 && flag !== "--force") {
    throw new Error("La base ya tiene datos. Usá una base vacía o agregá --force (borra todo lo actual).");
  }
  await client.query("BEGIN");
  const tables = Object.keys(dump.tables).filter((t) => t !== "schema_migrations");
  if (flag === "--force") await client.query(`TRUNCATE ${[...tables].reverse().join(", ")} CASCADE`);
  // Las migraciones crean planes de ejemplo: se reemplazan por los del respaldo
  if (tables.includes("plans")) {
    await client.query(`DELETE FROM plans p WHERE NOT EXISTS (SELECT 1 FROM workspaces w WHERE w.plan_id = p.id)`);
  }
  const cols = await client.query(
    `SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public'`,
  );
  const types = new Map(cols.rows.map((c) => [`${c.table_name}.${c.column_name}`, c.data_type]));
  for (const t of tables) {
    for (const row of dump.tables[t]) {
      const keys = Object.keys(row);
      const values = keys.map((k) => (types.get(`${t}.${k}`) === "bytea" && row[k] != null ? Buffer.from(row[k], "base64") : row[k]));
      const params = keys.map((_, i) => `$${i + 1}`).join(", ");
      await client.query(`INSERT INTO ${t} (${keys.map((k) => `"${k}"`).join(", ")}) VALUES (${params})`, values);
    }
    // Ajustar secuencias (solo tablas con id bigserial)
    if (types.get(`${t}.id`) === "bigint") {
      await client.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), coalesce((SELECT max(id) FROM ${t}), 1))`);
    }
    console.log(`${t}: ${dump.tables[t].length}`);
  }
  await client.query("COMMIT");
  console.log("Restauración completa.");
} catch (err) {
  await client.query("ROLLBACK").catch(() => {});
  throw err;
} finally {
  await client.end();
}
