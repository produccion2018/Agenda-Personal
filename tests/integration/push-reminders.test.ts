import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, DEFAULT_WS } from "./setup";

/**
 * Motor de recordatorios y Web Push contra una base real.
 * El servicio push del navegador se reemplaza por uno simulado (no hay internet en las pruebas).
 */
let db: typeof import("@/backend/db.server");
let auth: typeof import("@/backend/auth.server");
let push: typeof import("@/backend/push.server");
let rem: typeof import("@/backend/reminders.server");
let fns: typeof import("@/functions/reminders");
let mauro: string;
let mireya: string;

type Call = { endpoint: string; payload: { title: string; reminderId?: string } };
let calls: Call[] = [];
let behavior: (endpoint: string, n: number) => Promise<void> = async () => {};

async function user(email: string, name: string) {
  const id = (
    await db.query<{ id: string }>(
      `INSERT INTO users (email, name, password_hash, workspace_id) VALUES ($1, $2, 'x', ${DEFAULT_WS}) RETURNING id`,
      [email, name],
    )
  )[0]!.id;
  await auth.ensureUserDefaults(id);
  return id;
}

async function device(userId: string, endpoint: string) {
  await db.query(
    `INSERT INTO notification_devices (user_id, endpoint, p256dh, auth) VALUES ($1, $2, 'k', 'a')`,
    [userId, endpoint],
  );
}

async function dueReminder(owner: string, title: string, secondsAgo = 5) {
  return (
    await db.query<{ id: string }>(
      `INSERT INTO reminders (owner_id, title, remind_at) VALUES ($1, $2, now() - make_interval(secs => $3)) RETURNING id`,
      [owner, title, secondsAgo],
    )
  )[0]!.id;
}

beforeAll(async () => {
  await resetDatabase();
  process.env.VAPID_PUBLIC_KEY = "test";
  process.env.VAPID_PRIVATE_KEY = "test";
  db = await import("@/backend/db.server");
  auth = await import("@/backend/auth.server");
  push = await import("@/backend/push.server");
  rem = await import("@/backend/reminders.server");
  fns = await import("@/functions/reminders");
  push.__setPushSenderForTests((async (sub: { endpoint: string }, body: string) => {
    const n = calls.filter((c) => c.endpoint === sub.endpoint).length;
    calls.push({ endpoint: sub.endpoint, payload: JSON.parse(body) });
    await behavior(sub.endpoint, n);
    return { statusCode: 201, body: "", headers: {} };
  }) as never);
  mauro = await user("m@test.local", "Mauro");
  mireya = await user("y@test.local", "Mireya");
  await device(mauro, "https://push.test/mauro-celu");
  await device(mauro, "https://push.test/mauro-pc");
  await device(mireya, "https://push.test/mireya-celu");
});

beforeEach(async () => {
  calls = [];
  behavior = async () => {};
  await db.query(`DELETE FROM reminders`);
});

describe("despacho de notificaciones push (cron)", () => {
  it("envía a todos los dispositivos del dueño y marca 'sent' recién después de enviar", async () => {
    const id = await dueReminder(mauro, "Pagar la luz");
    const r = await rem.dispatchDuePush("test");
    expect(r.sent).toBe(2);
    expect(calls.map((c) => c.endpoint).sort()).toEqual([
      "https://push.test/mauro-celu",
      "https://push.test/mauro-pc",
    ]);
    expect(calls[0]!.payload).toMatchObject({ title: "Pagar la luz", reminderId: id });
    const rows = await db.query<{ status: string }>(
      `SELECT status FROM push_deliveries WHERE reminder_id = $1`,
      [id],
    );
    expect(rows.every((x) => x.status === "sent")).toBe(true);
  });

  it("no duplica: una segunda ejecución no vuelve a enviar", async () => {
    await dueReminder(mauro, "Una sola vez");
    await rem.dispatchDuePush("test");
    const again = await rem.dispatchDuePush("test");
    expect(again.sent).toBe(0);
    expect(calls).toHaveLength(2);
  });

  it("concurrencia: dos ejecuciones simultáneas (cron + app) envían cada aviso una sola vez", async () => {
    await dueReminder(mauro, "Concurrente");
    behavior = () => new Promise((r) => setTimeout(r, 150));
    await Promise.all([
      rem.dispatchDuePush("cron"),
      rem.dispatchDuePush("manual"),
      rem.dispatchDuePush("test"),
    ]);
    expect(calls).toHaveLength(2);
  });

  it("los avisos compartidos llegan también a Mireya; los privados no", async () => {
    const shared = await dueReminder(mauro, "Compartido");
    await db.query(
      `INSERT INTO shared_items (owner_id, shared_with_id, item_type, item_id) VALUES ($1, $2, 'reminder', $3)`,
      [mauro, mireya, shared],
    );
    await dueReminder(mauro, "Privado de Mauro");
    await rem.dispatchDuePush("test");
    const toMireya = calls.filter((c) => c.endpoint.includes("mireya"));
    expect(toMireya.map((c) => c.payload.title)).toEqual(["Compartido"]);
  });

  it("si falla, reintenta con espera y registra el error; luego entrega", async () => {
    const id = await dueReminder(mauro, "Con reintento");
    behavior = async (endpoint, n) => {
      if (endpoint.endsWith("mauro-pc") && n === 0)
        throw Object.assign(new Error("servicio caído"), { statusCode: 503 });
    };
    const first = await rem.dispatchDuePush("test");
    expect(first).toMatchObject({ sent: 1, retried: 1 });
    const [retry] = await db.query<{ status: string; last_error: string; wait: boolean }>(
      `SELECT status, last_error, next_attempt_at > now() AS wait FROM push_deliveries
        WHERE reminder_id = $1 AND device_endpoint LIKE '%mauro-pc'`,
      [id],
    );
    expect(retry).toMatchObject({ status: "retry", wait: true });
    expect(retry!.last_error).toContain("503");
    // Todavía no corresponde reintentar
    expect((await rem.dispatchDuePush("test")).sent).toBe(0);
    // Pasó la espera
    await db.query(`UPDATE push_deliveries SET next_attempt_at = now() WHERE reminder_id = $1`, [
      id,
    ]);
    expect((await rem.dispatchDuePush("test")).sent).toBe(1);
    expect(calls.filter((c) => c.endpoint.endsWith("mauro-celu"))).toHaveLength(1); // sin duplicar al que ya llegó
  });

  it("tras 5 intentos fallidos queda 'failed'", async () => {
    const id = await dueReminder(mauro, "Siempre falla");
    behavior = async () => {
      throw Object.assign(new Error("error"), { statusCode: 500 });
    };
    for (let i = 0; i < 6; i++) {
      await db.query(`UPDATE push_deliveries SET next_attempt_at = now() WHERE reminder_id = $1`, [
        id,
      ]);
      await rem.dispatchDuePush("test");
    }
    const rows = await db.query<{ status: string; attempts: number }>(
      `SELECT status, attempts FROM push_deliveries WHERE reminder_id = $1`,
      [id],
    );
    expect(rows.every((r) => r.status === "failed" && r.attempts === 5)).toBe(true);
  });

  it("suscripción vencida (410) elimina el dispositivo", async () => {
    await device(mauro, "https://push.test/mauro-viejo");
    await dueReminder(mauro, "Dispositivo viejo");
    behavior = async (endpoint) => {
      if (endpoint.endsWith("viejo")) throw Object.assign(new Error("gone"), { statusCode: 410 });
    };
    await rem.dispatchDuePush("test");
    const left = await db.query(`SELECT 1 FROM notification_devices WHERE endpoint LIKE '%viejo'`);
    expect(left).toHaveLength(0);
  });

  it("si se atendió antes del envío, no se manda", async () => {
    const id = await dueReminder(mauro, "Ya atendido");
    // Encolado por una ejecución que se cortó antes de enviar
    await db.query(
      `INSERT INTO push_deliveries (reminder_id, occurrence, device_endpoint, user_id)
       SELECT id, remind_at, 'https://push.test/mauro-celu', owner_id FROM reminders WHERE id = $1`,
      [id],
    );
    await db.query(`UPDATE reminders SET status = 'done' WHERE id = $1`, [id]);
    const r = await rem.dispatchDuePush("test");
    expect(r.sent).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it("no envía avisos vencidos hace más de 6 horas", async () => {
    await dueReminder(mauro, "Muy viejo", 7 * 3600);
    expect((await rem.dispatchDuePush("test")).sent).toBe(0);
  });

  it("registra la ejecución y el historial", async () => {
    const id = await dueReminder(mauro, "Con historial");
    await rem.dispatchDuePush("cron");
    const [run] = await db.query<{ source: string; sent: number }>(
      `SELECT source, sent FROM dispatch_runs ORDER BY id DESC LIMIT 1`,
    );
    expect(run).toMatchObject({ source: "cron", sent: 2 });
    const hist = await db.query<{ action: string }>(
      `SELECT action FROM reminder_history WHERE reminder_id = $1`,
      [id],
    );
    expect(hist.map((h) => h.action).sort()).toEqual(["fired", "pushed"]);
    // La campanita recibe una sola notificación
    const bell = await db.query(`SELECT 1 FROM notifications WHERE ref_id = $1`, [id]);
    expect(bell).toHaveLength(1);
  });
});

describe("acciones sobre recordatorios", () => {
  it("posponer crea una nueva ocurrencia que vuelve a avisar", async () => {
    const id = await dueReminder(mauro, "Posponible");
    await rem.dispatchDuePush("test");
    await fns.performReminderAction(mauro, id, "snooze", 10);
    const [r] = await db.query<{ ok: boolean }>(
      `SELECT snoozed_until BETWEEN now() + interval '9 minutes' AND now() + interval '11 minutes' AS ok FROM reminders WHERE id = $1`,
      [id],
    );
    expect(r!.ok).toBe(true);
    // Simular que pasaron los 10 minutos
    await db.query(
      `UPDATE reminders SET snoozed_until = now() - interval '1 second' WHERE id = $1`,
      [id],
    );
    expect((await rem.dispatchDuePush("test")).sent).toBe(2);
  });

  it("completar un aviso único lo cierra; uno diario pasa al día siguiente", async () => {
    const once = await dueReminder(mauro, "Único");
    expect((await fns.performReminderAction(mauro, once, "done")).next).toBeNull();
    const daily = (
      await db.query<{ id: string }>(
        `INSERT INTO reminders (owner_id, title, remind_at, recurrence, timezone)
         VALUES ($1, 'Diario', now() - interval '1 minute', 'daily', 'America/Argentina/Buenos_Aires') RETURNING id`,
        [mauro],
      )
    )[0]!.id;
    const { next } = await fns.performReminderAction(mauro, daily, "done");
    const diff = new Date(next!).getTime() - Date.now();
    expect(diff).toBeGreaterThan(23 * 3600_000);
    expect(diff).toBeLessThan(25 * 3600_000);
  });

  it("Mireya no puede actuar sobre avisos privados de Mauro", async () => {
    const id = await dueReminder(mauro, "Privado");
    await expect(fns.performReminderAction(mireya, id, "done")).rejects.toThrow();
  });

  it("medicamento: 'tomada' y 'omitida' quedan registradas en el hábito", async () => {
    const habit = (
      await db.query<{ id: string }>(
        `INSERT INTO habits (owner_id, name, is_medication, times, reminder_enabled) VALUES ($1, 'Vitamina D', true, '{08:00}', true) RETURNING id`,
        [mauro],
      )
    )[0]!.id;
    await rem.syncHabitReminders(habit);
    const [r] = await db.query<{ id: string }>(
      `SELECT id FROM reminders WHERE source_type = 'habit' AND source_id = $1`,
      [habit],
    );
    expect(r).toBeTruthy();
    await db.query(`UPDATE reminders SET remind_at = now() - interval '1 minute' WHERE id = $1`, [
      r!.id,
    ]);
    await fns.performReminderAction(mauro, r!.id, "skip");
    const [c] = await db.query<{ status: string; slot: string }>(
      `SELECT status, slot FROM habit_completions WHERE habit_id = $1`,
      [habit],
    );
    expect(c).toMatchObject({ status: "skipped", slot: "08:00" });
  });

  it("tarea con aviso: se crea el recordatorio en la zona horaria del usuario", async () => {
    await db.query(`UPDATE user_preferences SET timezone = 'Europe/Madrid' WHERE user_id = $1`, [
      mireya,
    ]);
    const task = (
      await db.query<{ id: string }>(
        `INSERT INTO tasks (owner_id, title, due_date, due_time, reminder_minutes)
         VALUES ($1, 'Turno', '2030-07-01', '10:00', 30) RETURNING id`,
        [mireya],
      )
    )[0]!.id;
    await rem.syncTaskReminder(task);
    const [r] = await db.query<{ remind_at: string }>(
      `SELECT remind_at FROM reminders WHERE source_id = $1`,
      [task],
    );
    expect(r!.remind_at).toBe("2030-07-01T07:30:00.000Z"); // 10:00 Madrid (UTC+2) − 30 min
    await db.query(`UPDATE tasks SET status = 'completada' WHERE id = $1`, [task]);
    await rem.syncTaskReminder(task);
    expect(await db.query(`SELECT 1 FROM reminders WHERE source_id = $1`, [task])).toHaveLength(0);
  });
});
