import { z } from "zod";

/** Esquemas Zod compartidos por las funciones del servidor. */
export const uuid = z.string().uuid();
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida");
export const optDate = isoDate.nullable().optional();
export const optTime = hhmm.nullable().optional();
export const recurrence = z.enum([
  "none",
  "daily",
  "weekdays",
  "weekly",
  "custom",
  "monthly",
  "yearly",
]);
export const weekdays = z.array(z.number().int().min(0).max(6)).max(7);
export const share = z
  .object({
    enabled: z.boolean(),
    permission: z.enum(["view", "edit"]),
    /** Con quiénes del espacio (vacío = todos los miembros) */
    userIds: z.array(z.string().uuid()).max(500).optional(),
  })
  .optional();
export const text = (max: number) => z.string().trim().max(max);
export const title = z.string().trim().min(1, "El título es obligatorio").max(200);
