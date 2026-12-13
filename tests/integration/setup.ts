import { execFileSync } from "node:child_process";
import pg from "pg";

/**
 * Prepara una base de datos de PRUEBA limpia con todas las migraciones.
 * Usa TEST_DATABASE_URL y se niega a correr contra Neon/producción.
 */
export const TEST_URL = process.env.TEST_DATABASE_URL ?? "";

export function assertSafeTestDb() {
  if (!TEST_URL)
    throw new Error(
      "Definí TEST_DATABASE_URL (una base PostgreSQL local vacía, solo para pruebas).",
    );
  if (/neon\.tech|vercel|amazonaws/.test(TEST_URL) && process.env.ALLOW_REMOTE_TEST_DB !== "1") {
    throw new Error(
      "TEST_DATABASE_URL apunta a un servidor remoto. Las pruebas borran datos: usá una base local.",
    );
  }
}

export async function resetDatabase() {
  assertSafeTestDb();
  const c = new pg.Client({ connectionString: TEST_URL });
  await c.connect();
  await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await c.end();
  execFileSync("node", ["scripts/migrate.mjs"], {
    env: { ...process.env, DATABASE_URL: TEST_URL },
    stdio: "pipe",
  });
  process.env.DATABASE_URL = TEST_URL;
  // Espacio por defecto para las cuentas de prueba
  const c2 = new pg.Client({ connectionString: TEST_URL });
  await c2.connect();
  await c2.query(
    `INSERT INTO workspaces (name, kind, status, billable, max_users, max_devices) VALUES ('Pruebas', 'pareja', 'free', false, 10, 5)`,
  );
  await c2.end();
}

/** Subconsulta del espacio de prueba por defecto. */
export const DEFAULT_WS = `(SELECT id FROM workspaces WHERE name = 'Pruebas' LIMIT 1)`;
