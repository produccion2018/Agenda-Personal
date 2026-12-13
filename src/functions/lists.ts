import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/backend/auth.server";
import * as L from "@/backend/lists.server";
import { LIST_CATEGORIES, TEMPLATES } from "@/lib/lists";

export type { ListAudio, ListItem, ListSummary } from "@/backend/lists.server";

const uuid = z.string().uuid();
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida")
  .nullable()
  .optional();
const category = z.enum(Object.keys(LIST_CATEGORIES) as [keyof typeof LIST_CATEGORIES]);

const trip = z
  .object({
    destination: z.string().trim().max(120).optional(),
    days: z.number().int().min(1).max(60).optional(),
    bags: z.number().int().min(0).max(10).optional(),
    bagType: z
      .enum(["valija_grande", "valija_mediana", "valija_chica", "mochila", "bolso"])
      .optional(),
    carryOn: z.boolean().optional(),
    clothes: z.number().int().min(1).max(60).optional(),
    shoes: z.number().int().min(1).max(10).optional(),
    special: z.array(z.string().trim().max(200)).max(50).optional(),
    climate: z.enum(["calido", "frio", "templado", "variable"]).optional(),
  })
  .nullable()
  .optional();

const listFields = {
  title: z.string().trim().min(1, "Escribí un nombre").max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  category,
  due_date: isoDate,
  trip,
};

const item = z.object({
  section: z.string().trim().max(80).nullable().optional(),
  title: z.string().trim().min(1, "Escribí el elemento").max(300),
  notes: z.string().trim().max(2000).nullable().optional(),
  due_date: isoDate,
  remind_at: z.string().datetime({ offset: true }).nullable().optional(),
});

export const listLists = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireUser();
  return L.listLists(me.id);
});

export const getList = createServerFn({ method: "GET" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.getList(me.id, data.id);
  });

export const createList = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...listFields,
      template: z
        .enum(Object.keys(TEMPLATES) as [keyof typeof TEMPLATES])
        .nullable()
        .optional(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.createList(me.id, data);
  });

export const updateList = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid, ...listFields }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.updateList(me.id, data.id, data);
  });

export const duplicateList = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.duplicateList(me.id, data.id);
  });

export const archiveList = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid, archived: z.boolean() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.archiveList(me.id, data.id, data.archived);
  });

export const deleteList = createServerFn({ method: "POST" })
  .validator(z.object({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.deleteList(me.id, data.id);
  });

export const addListItems = createServerFn({ method: "POST" })
  .validator(z.object({ listId: uuid, items: z.array(item).min(1).max(200) }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.addItems(me.id, data.listId, data.items);
  });

export const updateListItem = createServerFn({ method: "POST" })
  .validator(item.extend({ id: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.updateItem(me.id, data.id, data);
  });

export const setListItemsDone = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(uuid).min(1).max(500), done: z.boolean() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.setItemsDone(me.id, data.ids, data.done);
  });

export const deleteListItems = createServerFn({ method: "POST" })
  .validator(z.object({ ids: z.array(uuid).min(1).max(500) }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.deleteItems(me.id, data.ids);
  });

export const clearCompletedItems = createServerFn({ method: "POST" })
  .validator(z.object({ listId: uuid }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.clearCompleted(me.id, data.listId);
  });

export const renameListSection = createServerFn({ method: "POST" })
  .validator(z.object({ listId: uuid, from: z.string().max(80), to: z.string().trim().max(80) }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    return L.renameSection(me.id, data.listId, data.from, data.to);
  });
