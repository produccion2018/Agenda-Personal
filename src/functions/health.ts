import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { query, queryOne } from "@/backend/db.server";
import { requireUser } from "@/backend/auth.server";

/**
 * Registro personal de mediciones de salud. Siempre privado: no se comparte con nadie,
 * ni siquiera dentro del mismo espacio. Es un registro informativo, no un diagnóstico.
 */

export const HEALTH_KINDS = [
  "presion",
  "glucosa",
  "peso",
  "temperatura",
  "saturacion",
  "pulso",
] as const;
export type HealthKind = (typeof HEALTH_KINDS)[number];

export type Measurement = {
  id: string;
  kind: HealthKind;
  value1: number;
  value2: number | null;
  value3: number | null;
  context: string | null;
  notes: string | null;
  measured_at: string;
};

/** Rangos fisiológicamente posibles: evitan errores de tipeo, no son valores "normales". */
const LIMITS: Record<HealthKind, [number, number]> = {
  presion: [50, 300],
  glucosa: [20, 700],
  peso: [1, 400],
  temperatura: [30, 45],
  saturacion: [50, 100],
  pulso: [20, 250],
};

const input = z
  .object({
    id: z.string().uuid().optional(),
    kind: z.enum(HEALTH_KINDS),
    value1: z.number().finite(),
    value2: z.number().finite().nullable().optional(),
    value3: z.number().finite().nullable().optional(),
    context: z.string().trim().max(80).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    measured_at: z.string().datetime({ offset: true }),
  })
  .superRefine((d, ctx) => {
    const [min, max] = LIMITS[d.kind];
    if (d.value1 < min || d.value1 > max) {
      ctx.addIssue({
        code: "custom",
        path: ["value1"],
        message: `El valor tiene que estar entre ${min} y ${max}.`,
      });
    }
    if (d.kind === "presion") {
      if (d.value2 == null || d.value2 < 30 || d.value2 > 200) {
        ctx.addIssue({
          code: "custom",
          path: ["value2"],
          message: "La mínima (diastólica) tiene que estar entre 30 y 200.",
        });
      } else if (d.value2 >= d.value1) {
        ctx.addIssue({
          code: "custom",
          path: ["value2"],
          message: "La mínima tiene que ser menor que la máxima.",
        });
      }
      if (d.value3 != null && (d.value3 < 20 || d.value3 > 250)) {
        ctx.addIssue({
          code: "custom",
          path: ["value3"],
          message: "El pulso tiene que estar entre 20 y 250.",
        });
      }
    }
    if (new Date(d.measured_at).getTime() > Date.now() + 5 * 60_000) {
      ctx.addIssue({
        code: "custom",
        path: ["measured_at"],
        message: "La fecha no puede ser futura.",
      });
    }
  });

const COLS = `id, kind, value1::float8 AS value1, value2::float8 AS value2, value3::float8 AS value3,
              context, notes, measured_at`;

export const listMeasurements = createServerFn({ method: "GET" })
  .validator(
    z.object({
      kind: z.enum(HEALTH_KINDS).optional(),
      days: z.number().int().min(1).max(3650).default(90),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireUser();
    return query<Measurement>(
      `SELECT ${COLS} FROM health_measurements
        WHERE owner_id = $1 AND ($2::text IS NULL OR kind = $2) AND measured_at > now() - make_interval(days => $3)
        ORDER BY measured_at DESC LIMIT 2000`,
      [me.id, data.kind ?? null, data.days],
    );
  });

export const saveMeasurement = createServerFn({ method: "POST" })
  .validator(input)
  .handler(async ({ data }) => {
    const me = await requireUser();
    const isBp = data.kind === "presion";
    const values = [
      data.kind,
      data.value1,
      isBp ? (data.value2 ?? null) : null,
      isBp ? (data.value3 ?? null) : null,
      data.context || null,
      data.notes || null,
      data.measured_at,
    ];
    if (data.id) {
      const row = await queryOne<Measurement>(
        `UPDATE health_measurements SET kind = $3, value1 = $4, value2 = $5, value3 = $6, context = $7, notes = $8,
                measured_at = $9
          WHERE id = $1 AND owner_id = $2 RETURNING ${COLS}`,
        [data.id, me.id, ...values],
      );
      if (!row) throw new Error("No se encontró la medición.");
      return row;
    }
    return (await queryOne<Measurement>(
      `INSERT INTO health_measurements (owner_id, kind, value1, value2, value3, context, notes, measured_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLS}`,
      [me.id, ...values],
    ))!;
  });

export const deleteMeasurement = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    await query(`DELETE FROM health_measurements WHERE id = $1 AND owner_id = $2`, [
      data.id,
      me.id,
    ]);
    return { ok: true };
  });
