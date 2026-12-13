import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_WS, resetDatabase } from "./setup";

let db: typeof import("@/backend/db.server");
let L: typeof import("@/backend/lists.server");
let mauro: string;
let mireya: string;

async function user(email: string, name: string) {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO users (email, name, password_hash, workspace_id) VALUES ($1, $2, 'x', ${DEFAULT_WS}) RETURNING id`,
    [email, name],
  );
  const auth = await import("@/backend/auth.server");
  await auth.ensureUserDefaults(rows[0]!.id);
  return rows[0]!.id;
}

beforeAll(async () => {
  await resetDatabase();
  db = await import("@/backend/db.server");
  L = await import("@/backend/lists.server");
  mauro = await user("mauro@l.test", "Mauro");
  mireya = await user("mireya@l.test", "Mireya");
});

describe("listas y checklist", () => {
  let listId: string;

  it("crea una lista de viaje desde la plantilla con sus categorías", async () => {
    const r = await L.createList(mauro, {
      title: "Bariloche",
      category: "viaje",
      template: "viaje",
      due_date: "2027-01-10",
      trip: {
        bags: 2,
        bagType: "valija_grande",
        carryOn: true,
        clothes: 6,
        shoes: 2,
        special: ["Cámara"],
      },
    });
    listId = r.id;
    const { list, items } = await L.getList(mauro, listId);
    expect(list.total).toBe(items.length);
    expect(items.length).toBeGreaterThan(40);
    expect(items.some((i) => i.section === "Otros" && i.title === "Cámara")).toBe(true);
    expect(list.trip?.bags).toBe(2);
  });

  it("agrega, edita, marca, desmarca y calcula el progreso", async () => {
    const before = await L.getList(mauro, listId);
    const [a, b] = await L.addItems(mauro, listId, [
      { title: "Protector solar", section: "Higiene personal" },
      { title: "Libro" },
    ]);
    expect(a!.position).toBeGreaterThan(b!.position - 2);
    const edited = await L.updateItem(mauro, b!.id, {
      title: "Libro de viaje",
      section: "Otros",
      notes: "El de tapa azul",
    });
    expect(edited.title).toBe("Libro de viaje");
    expect(edited.notes).toBe("El de tapa azul");

    await L.setItemsDone(mauro, [a!.id, b!.id], true);
    let s = (await L.listLists(mauro)).find((l) => l.id === listId)!;
    expect(s.done).toBe(2);
    expect(s.total).toBe(before.items.length + 2);
    await L.setItemsDone(mauro, [b!.id], false);
    s = (await L.listLists(mauro)).find((l) => l.id === listId)!;
    expect(s.done).toBe(1);
  });

  it("recordatorio de un elemento: se crea, se mueve y se quita al completarlo (nunca lo completa solo)", async () => {
    const [it] = await L.addItems(mauro, listId, [
      { title: "Check-in", remind_at: new Date(Date.now() + 3_600_000).toISOString() },
    ]);
    const rem = await db.queryOne<{ title: string; status: string }>(
      `SELECT title, status FROM reminders WHERE source_type = 'list_item' AND source_id = $1`,
      [it!.id],
    );
    expect(rem).toEqual({ title: "Bariloche: Check-in", status: "active" });

    // Cuando vence y se dispara, el elemento sigue pendiente
    await db.query(
      `UPDATE reminders SET remind_at = now() - interval '1 minute' WHERE source_id = $1`,
      [it!.id],
    );
    const { registerFire } = await import("@/backend/reminders.server");
    const r = await db.queryOne<{ id: string }>(`SELECT id FROM reminders WHERE source_id = $1`, [
      it!.id,
    ]);
    await registerFire(r!.id);
    const still = await db.queryOne<{ done: boolean }>(
      `SELECT done FROM list_items WHERE id = $1`,
      [it!.id],
    );
    expect(still!.done).toBe(false);

    await L.setItemsDone(mauro, [it!.id], true);
    expect(await db.queryOne(`SELECT 1 FROM reminders WHERE source_id = $1`, [it!.id])).toBeNull();
    await L.setItemsDone(mauro, [it!.id], false);
    expect(
      await db.queryOne(`SELECT 1 FROM reminders WHERE source_id = $1`, [it!.id]),
    ).not.toBeNull();
    await L.updateItem(mauro, it!.id, { title: "Check-in", remind_at: null });
    expect(await db.queryOne(`SELECT 1 FROM reminders WHERE source_id = $1`, [it!.id])).toBeNull();
  });

  it("elimina seleccionados y limpia completados", async () => {
    const items = await L.addItems(mauro, listId, [{ title: "A" }, { title: "B" }, { title: "C" }]);
    const r = await L.deleteItems(mauro, [items[0]!.id, items[1]!.id]);
    expect(r.deleted).toBe(2);
    await L.setItemsDone(mauro, [items[2]!.id], true);
    const doneBefore = (await L.getList(mauro, listId)).items.filter((i) => i.done).length;
    const c = await L.clearCompleted(mauro, listId);
    expect(c.deleted).toBe(doneBefore);
    expect((await L.getList(mauro, listId)).items.some((i) => i.done)).toBe(false);
  });

  it("duplica sin marcar, archiva y elimina", async () => {
    await L.addItems(mauro, listId, [{ title: "Marcado" }]).then(([i]) =>
      L.setItemsDone(mauro, [i!.id], true),
    );
    const copy = await L.duplicateList(mauro, listId);
    const c = await L.getList(mauro, copy.id);
    expect(c.list.title).toBe("Bariloche (copia)");
    expect(c.items.every((i) => !i.done)).toBe(true);
    await L.archiveList(mauro, copy.id, true);
    expect((await L.getList(mauro, copy.id)).list.archived_at).not.toBeNull();
    await L.deleteList(mauro, copy.id);
    await expect(L.getList(mauro, copy.id)).rejects.toThrow(/No se encontró/);
  });

  it("son privadas: otra persona no puede leer, modificar ni borrar", async () => {
    const { items } = await L.getList(mauro, listId);
    await expect(L.getList(mireya, listId)).rejects.toThrow(/No se encontró/);
    await expect(L.addItems(mireya, listId, [{ title: "x" }])).rejects.toThrow();
    await expect(L.setItemsDone(mireya, [items[0]!.id], true)).rejects.toThrow();
    await expect(L.deleteItems(mireya, [items[0]!.id])).rejects.toThrow();
    await expect(L.deleteList(mireya, listId)).rejects.toThrow();
    expect(await L.listLists(mireya)).toEqual([]);
  });

  it("los datos persisten (se leen de la base, no de memoria)", async () => {
    const fresh = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM list_items WHERE list_id = $1`,
      [listId],
    );
    expect(fresh[0]!.n).toBe((await L.getList(mauro, listId)).items.length);
  });
});
