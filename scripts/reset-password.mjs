// Restablece la contraseña de una cuenta desde la terminal (por si se pierde el acceso del administrador
// y no hay correo configurado). Uso:
//   DATABASE_URL=... node scripts/reset-password.mjs correo@ejemplo.com "NuevaContraseña123"
import { randomBytes, scrypt } from "node:crypto";
import pg from "pg";

const [email, password] = process.argv.slice(2);
if (!process.env.DATABASE_URL || !email || !password || password.length < 8) {
  console.error(
    'Uso: DATABASE_URL=... node scripts/reset-password.mjs correo "contraseña (mín. 8)"',
  );
  process.exit(1);
}
const salt = randomBytes(16);
const key = await new Promise((res, rej) =>
  scrypt(password, salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) =>
    e ? rej(e) : res(k),
  ),
);
const hash = `scrypt$16384$8$1$${salt.toString("base64")}$${key.toString("base64")}`;
const isLocal = /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL);
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocal ? false : { rejectUnauthorized: true },
});
await client.connect();
const { rowCount } = await client.query(
  "UPDATE users SET password_hash = $2, updated_at = now() WHERE lower(email) = lower($1)",
  [email, hash],
);
if (rowCount)
  await client.query(
    "DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($1))",
    [email],
  );
await client.end();
console.log(
  rowCount
    ? "Contraseña actualizada. Se cerraron las sesiones abiertas."
    : "No existe una cuenta con ese correo.",
);
