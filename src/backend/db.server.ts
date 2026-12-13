import pg from "pg";

/**
 * Conexión a PostgreSQL (Neon en producción).
 * Usa el connection string "pooled" de Neon en DATABASE_URL.
 * Todas las consultas son parametrizadas ($1, $2…): nunca concatenar valores.
 */

let pool: pg.Pool | undefined;

// Devolver fechas (date) como texto YYYY-MM-DD, sin conversión de zona horaria.
pg.types.setTypeParser(1082, (v) => v);
// timestamptz / timestamp como texto ISO 8601 (se serializan igual en servidor y cliente)
const parseTimestamptz = pg.types.getTypeParser(1184);
const parseTimestamp = pg.types.getTypeParser(1114);
pg.types.setTypeParser(1184, (v) => (parseTimestamptz(v) as Date).toISOString());
pg.types.setTypeParser(1114, (v) => (parseTimestamp(v) as Date).toISOString());
// bigint/numeric como number (los conteos que usamos son chicos)
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

function getPool() {
  if (pool) return pool;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL no está configurada");
  const isLocal = /localhost|127\.0\.0\.1/.test(url);
  pool = new pg.Pool({
    connectionString: url,
    ssl: isLocal ? false : { rejectUnauthorized: true },
    max: 5,
    idleTimeoutMillis: 10_000,
  });
  return pool;
}

export async function query<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
  const res = await getPool().query(text, params);
  return res.rows as T[];
}

export async function queryOne<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function transaction<T>(fn: (q: typeof query) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  const q = (async (text: string, params: unknown[] = []) => {
    const res = await client.query(text, params);
    return res.rows;
  }) as typeof query;
  try {
    await client.query("BEGIN");
    const result = await fn(q);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
