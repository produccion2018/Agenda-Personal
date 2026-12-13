// Copia de seguridad completa de Mi Agenda (incluye audios, sonidos y fotos guardados en la base).
// Uso: DATABASE_URL=... node scripts/backup.mjs [carpeta-destino]
// Genera backups/mi-agenda-AAAA-MM-DDTHH-MM-SS.json.gz con todas las tablas.
// Si BACKUP_PASSPHRASE está definida, el archivo se cifra con AES-256-GCM (.json.gz.enc).
// IMPORTANTE: en el repositorio público las copias de GitHub Actions SIEMPRE van cifradas.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { createCipheriv, randomBytes, scryptSync } from "node:crypto";
import pg from "pg";

// Orden pensado para restaurar respetando las claves foráneas
export const TABLES = [
  "plans",
  "workspaces",
  "users",
  "user_preferences",
  "notification_preferences",
  "notification_devices",
  "invitations",
  "categories",
  "tasks",
  "task_subtasks",
  "habits",
  "habit_completions",
  "calendar_events",
  "reminders",
  "reminder_history",
  "notes",
  "lists",
  "list_items",
  "note_attachments",
  "routines",
  "routine_items",
  "routine_checks",
  "shared_items",
  "notifications",
  "payments",
  "activity_log",
  "health_measurements",
  "schema_migrations",
];

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Falta DATABASE_URL");
  process.exit(1);
}
const outDir = process.argv[2] || "backups";
const isLocal = /localhost|127\.0\.0\.1/.test(url);
const client = new pg.Client({ connectionString: url, ssl: isLocal ? false : { rejectUnauthorized: true } });
// bytea → base64; fechas/tiempos tal cual vienen de la base
pg.types.setTypeParser(17, (v) => Buffer.from(v.slice(2), "hex").toString("base64"));
for (const oid of [1082, 1083, 1114, 1184]) pg.types.setTypeParser(oid, (v) => v);

await client.connect();
const dump = { app: "mi-agenda", version: 1, created_at: new Date().toISOString(), tables: {} };
try {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  for (const t of TABLES) {
    // users: primero quien invitó (invited_by referencia a otro usuario)
    const order = t === "users" ? " ORDER BY created_at" : "";
    const { rows } = await client.query(`SELECT * FROM ${t}${order}`);
    dump.tables[t] = rows;
    console.log(`${t}: ${rows.length}`);
  }
  await client.query("COMMIT");
} finally {
  await client.end();
}
await mkdir(outDir, { recursive: true });
const base = join(outDir, `mi-agenda-${dump.created_at.replace(/[:.]/g, "-").slice(0, 19)}.json.gz`);
const packed = gzipSync(JSON.stringify(dump));
const pass = process.env.BACKUP_PASSPHRASE;
let file = base;
if (pass) {
  // Formato: "MIAG1" | sal(16) | iv(12) | tag(16) | datos cifrados
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(pass, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(packed), cipher.final()]);
  file = `${base}.enc`;
  await writeFile(file, Buffer.concat([Buffer.from("MIAG1"), salt, iv, cipher.getAuthTag(), enc]));
} else {
  if (process.env.CI) throw new Error("En CI la copia debe ir cifrada: definí BACKUP_PASSPHRASE.");
  await writeFile(file, packed);
}
console.log(`Copia guardada en ${file}`);
