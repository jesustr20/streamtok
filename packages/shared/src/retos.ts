import { z } from "zod";
import { GoalIdSchema, GoalMetricSchema, GOAL_METRICS } from "./metas.js";
import { OverlayStyleSchema } from "./overlays.js";

/**
 * Retos (ADR 0031): una meta que solo cuenta dentro de un rango de fecha y hora. Al terminar guarda si
 * se cumplió, cuánto se hizo cada día y quién aportó cada día. Concepto UI/overlay ↔ sidecar; NO es parte
 * del protocolo del mod ni del LiveEvent.
 */

/** Lo que se puede contar: igual que las Metas, salvo espectadores (no acumula). */
export const RetoMetricSchema = GoalMetricSchema.exclude(["viewers"]);
export type RetoMetric = z.infer<typeof RetoMetricSchema>;
export const RETO_METRICS = GOAL_METRICS.filter((m) => m.id !== "viewers");

export const RETO_DONORS_PER_DAY_MAX = 500;

export const RetoConfigSchema = z
  .object({
    id: GoalIdSchema,
    title: z.string().max(60).default(""),
    metric: RetoMetricSchema.default("coins"),
    /** solo `coins` y `gifts`: cuenta únicamente este regalo (id de TikTok) */
    giftId: z.number().int().positive().optional(),
    target: z.number().int().positive().default(1000),
    /** inicio del reto, en milisegundos (la app lo arma con la fecha y la hora de la PC; «empezar ahora» = el instante de guardar) */
    startAt: z.number().int().nonnegative(),
    /** fin del reto en milisegundos; `null` = sin fecha final: termina cuando tú lo terminas (o al llegar a la meta con `closeOnReach`) */
    endAt: z.number().int().nonnegative().nullable().default(null),
    /** cerrar el reto en cuanto se llega a la meta (si no, sigue contando hasta la fecha final) */
    closeOnReach: z.boolean().default(false),
    style: OverlayStyleSchema.default({ designId: "interactive" }),
  })
  .refine((c) => c.endAt === null || c.endAt > c.startAt, { message: "la fecha final debe ser posterior a la de inicio", path: ["endAt"] });
export type RetoConfig = z.infer<typeof RetoConfigSchema>;

export const RetoDonorSchema = z.object({
  /** @usuario en minúsculas, sin @ (nunca cambia) */
  handle: z.string(),
  nombre: z.string(),
  avatarUrl: z.string().optional(),
  total: z.number(),
});
export type RetoDonor = z.infer<typeof RetoDonorSchema>;

export const RetoDaySchema = z.object({
  /** día local YYYY-MM-DD */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  total: z.number(),
  donors: z.array(RetoDonorSchema).default([]),
});
export type RetoDay = z.infer<typeof RetoDaySchema>;

export const RetoResultSchema = z.enum(["cumplio", "no-cumplio"]);
export type RetoResult = z.infer<typeof RetoResultSchema>;

export const RetoStateSchema = z.object({
  id: GoalIdSchema,
  total: z.number(),
  /** cuándo se llegó a la meta por primera vez */
  reachedAt: z.number().optional(),
  days: z.array(RetoDaySchema).default([]),
  finished: z.object({ result: RetoResultSchema, at: z.number() }).optional(),
});
export type RetoState = z.infer<typeof RetoStateSchema>;

export const RetoSchema = z.object({ config: RetoConfigSchema, state: RetoStateSchema });
export type Reto = z.infer<typeof RetoSchema>;

export const RetosFileSchema = z.object({ retos: z.array(RetoSchema).default([]) });
export type RetosFile = z.infer<typeof RetosFileSchema>;

/**
 * Canal WS `retos`:
 *  - `get-state`      cliente → sidecar.
 *  - `state`          sidecar → todos: todos los retos (+ `serverNow`).
 *  - `save`           UI → sidecar: crea o actualiza la configuración de un reto.
 *  - `remove`         UI → sidecar: borra un reto.
 *  - `reto-control`   UI → sidecar: `add` suma o resta al avance (pruebas y ajustes a mano), `reset` lo borra todo y `finish` lo termina ya.
 *  - `error`          sidecar → quien pidió.
 */
export const RetosMessageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("get-state") }),
  z.object({ kind: z.literal("state"), retos: z.array(RetoSchema), serverNow: z.number() }),
  z.object({ kind: z.literal("save"), config: RetoConfigSchema }),
  z.object({ kind: z.literal("remove"), id: GoalIdSchema }),
  z.object({
    kind: z.literal("reto-control"),
    id: GoalIdSchema,
    op: z.enum(["add", "reset", "finish"]),
    value: z.number().optional(),
    /** solo `add`: día local (YYYY-MM-DD) al que se suma o resta; sin él, hoy */
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
  z.object({ kind: z.literal("error"), message: z.string() }),
]);
export type RetosMessage = z.infer<typeof RetosMessageSchema>;

export type RetoStatus = "programado" | "en-curso" | "terminado";

export function retoStatus(reto: Reto, now: number): RetoStatus {
  if (reto.state.finished || (reto.config.endAt !== null && now >= reto.config.endAt)) return "terminado";
  if (now < reto.config.startAt) return "programado";
  return "en-curso";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Día local (YYYY-MM-DD) de un instante, con la zona horaria de esta PC. */
export function localDayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Todos los días locales del rango, desde el de inicio hasta el de fin (o hasta hoy si no hay fin), con 0 donde no hubo nada. */
export function retoDayRows(config: Pick<RetoConfig, "startAt" | "endAt">, days: RetoDay[], now: number = Date.now()): RetoDay[] {
  const byDay = new Map(days.map((d) => [d.day, d]));
  const rows: RetoDay[] = [];
  const start = new Date(config.startAt);
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  // sin fecha final: hasta hoy (o hasta el último día con datos, lo que sea mayor)
  const lastData = days.reduce((m, d) => (d.day > m ? d.day : m), "");
  const last = config.endAt !== null ? localDayKey(config.endAt) : [localDayKey(Math.max(now, config.startAt)), lastData].sort().at(-1)!;
  for (let i = 0; i < 400; i++) {
    const key = localDayKey(cursor.getTime());
    rows.push(byDay.get(key) ?? { day: key, total: 0, donors: [] });
    if (key >= last) break;
    cursor.setDate(cursor.getDate() + 1);
  }
  return rows;
}

/** Acumulado de quién aportó en todo el reto, de mayor a menor, con en cuántos días aportó. */
export function retoTopDonors(days: RetoDay[]): Array<RetoDonor & { days: number }> {
  const acc = new Map<string, RetoDonor & { days: number }>();
  for (const day of days) {
    for (const d of day.donors) {
      const cur = acc.get(d.handle);
      if (cur) {
        cur.total += d.total;
        cur.days += 1;
        cur.nombre = d.nombre || cur.nombre;
        cur.avatarUrl = d.avatarUrl ?? cur.avatarUrl;
      } else {
        acc.set(d.handle, { ...d, days: 1 });
      }
    }
  }
  return [...acc.values()].sort((a, b) => b.total - a.total);
}

/** Cuánto falta para que termine, en texto corto («6 d 14 h», «3 h 20 min», «45 min»). */
export function retoRemainingText(endAt: number, now: number): string {
  const ms = Math.max(0, endAt - now);
  const min = Math.floor(ms / 60000);
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}
