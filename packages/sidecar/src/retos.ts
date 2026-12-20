import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  RETO_DONORS_PER_DAY_MAX,
  RetosFileSchema,
  localDayKey,
  retoStatus,
  type LiveEvent,
  type Reto,
  type RetoConfig,
  type RetoDay,
  type RetoStatus,
} from "@streamtok/shared";
import { appDataDir } from "./mapping-rules.js";

/**
 * Motor de Retos (ADR 0031): una meta que solo cuenta entre `startAt` y `endAt`. Guarda el total por día
 * (día local de esta PC) y quién aportó cada día. Al llegar `endAt` (o la meta, si `closeOnReach`) se cierra
 * con el resultado «cumplio» / «no-cumplio». Es la fuente de verdad: la UI y el overlay lo leen por el canal `retos`.
 *
 * Eventos: `state` (cada cambio), `reto-finished` (Reto), `log` ({level, message}).
 */

export type PersistedRetos = ReturnType<typeof RetosFileSchema.parse>;

export interface RetosStorePort {
  load(): PersistedRetos;
  save(data: PersistedRetos): Promise<void>;
}

export function defaultRetosFilePath(): string {
  return join(appDataDir(), "retos.json");
}

export class RetosStore implements RetosStorePort {
  constructor(private filePath: string, private onWarn?: (message: string) => void) {}

  load(): PersistedRetos {
    const defaults = RetosFileSchema.parse({});
    let raw: string;
    try {
      raw = readFileSync(this.filePath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") this.onWarn?.(`No se pudo leer ${this.filePath}: ${(err as Error).message}`);
      return defaults;
    }
    if (raw.trim() === "") return defaults;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (err) {
      this.onWarn?.(`JSON corrupto en ${this.filePath}; se ignora: ${(err as Error).message}`);
      return defaults;
    }
    const parsed = RetosFileSchema.safeParse(json);
    if (!parsed.success) {
      this.onWarn?.("retos.json con formato inválido; se ignora.");
      return defaults;
    }
    return parsed.data;
  }

  /** Escritura atómica (archivo temporal + rename). */
  async save(data: PersistedRetos): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    await writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    await rename(tmp, this.filePath);
  }
}

const handleKey = (username: string) => username.trim().replace(/^@/, "").toLowerCase();
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export interface RetosEngineOptions {
  store: RetosStorePort;
  /** reloj inyectable (pruebas) */
  now?: () => number;
}

export class RetosEngine extends EventEmitter {
  private retos: Reto[];
  private now: () => number;
  private store: RetosStorePort;
  private coinStreaks = new Map<string, number>();
  private unitStreaks = new Map<string, number>();
  private saving = false;
  private dirty = false;

  constructor(opts: RetosEngineOptions) {
    super();
    this.store = opts.store;
    this.now = opts.now ?? Date.now;
    this.retos = this.store.load().retos;
    this.tick();
  }

  getRetos(): Reto[] {
    return this.retos.map((r) => JSON.parse(JSON.stringify(r)) as Reto);
  }

  getStatus(id: string): RetoStatus | undefined {
    const r = this.find(id);
    return r ? retoStatus(r, this.now()) : undefined;
  }

  private find(id: string): Reto | undefined {
    return this.retos.find((r) => r.config.id === id);
  }

  private changed() {
    this.emit("state");
    this.persist();
  }

  private persist() {
    this.dirty = true;
    if (this.saving) return;
    this.saving = true;
    const run = async () => {
      while (this.dirty) {
        this.dirty = false;
        try {
          await this.store.save({ retos: this.getRetos() });
        } catch (err) {
          this.emit("log", { level: "warn", message: `No se pudo guardar los retos: ${(err as Error).message}` });
        }
      }
      this.saving = false;
    };
    void run();
  }

  /** Crea el reto o actualiza su configuración, conservando lo ya contado. Si cambian las fechas, se reabre. */
  save(config: RetoConfig) {
    const existing = this.find(config.id);
    if (existing) {
      const datesChanged = existing.config.startAt !== config.startAt || existing.config.endAt !== config.endAt || existing.config.target !== config.target;
      existing.config = config;
      if (datesChanged) delete existing.state.finished;
    } else {
      this.retos.push({ config, state: { id: config.id, total: 0, days: [] } });
    }
    this.tick();
    this.changed();
  }

  remove(id: string) {
    const before = this.retos.length;
    this.retos = this.retos.filter((r) => r.config.id !== id);
    if (this.retos.length !== before) this.changed();
  }

  /** Control manual (pruebas): `add` suma al día de hoy (o al día de inicio si aún no empieza); `reset` borra lo contado; `finish` lo termina ya. */
  control(id: string, op: "add" | "reset" | "finish", value?: number, day?: string): boolean {
    const r = this.find(id);
    if (!r) return false;
    if (op === "reset") {
      r.state = { id, total: 0, days: [] };
    } else if (op === "finish") {
      if (!r.state.finished) this.finish(r, r.state.total >= r.config.target ? "cumplio" : "no-cumplio", this.now());
    } else {
      // Sumar (o restar con un número negativo) a mano: pruebas y ajustes, p. ej. si se perdió el progreso. Sin `day` va a hoy.
      let at: number;
      if (day) {
        at = new Date(`${day}T12:00`).getTime();
        if (!Number.isFinite(at)) return false;
      } else {
        at = r.config.endAt === null ? Math.max(this.now(), r.config.startAt) : Math.min(Math.max(this.now(), r.config.startAt), r.config.endAt - 1);
      }
      let amount = Math.round(value ?? 0);
      if (amount < 0) {
        // no se puede restar más de lo que tiene ese día
        const have = r.state.days.find((d) => d.day === localDayKey(at))?.total ?? 0;
        amount = -Math.min(-amount, have);
      }
      this.add(r, amount, at, null);
      if (r.state.finished) r.state.finished.result = r.state.total >= r.config.target ? "cumplio" : "no-cumplio";
      else this.checkReached(r);
    }
    this.changed();
    return true;
  }

  /** Cierra los retos cuyo tiempo se acabó. Se llama cada segundo desde el sidecar. */
  tick() {
    const now = this.now();
    let touched = false;
    for (const r of this.retos) {
      if (r.state.finished || r.config.endAt === null || now < r.config.endAt) continue;
      this.finish(r, r.state.total >= r.config.target ? "cumplio" : "no-cumplio", r.config.endAt);
      touched = true;
    }
    if (touched) this.changed();
  }

  private finish(r: Reto, result: "cumplio" | "no-cumplio", at: number) {
    r.state.finished = { result, at };
    this.emit("reto-finished", JSON.parse(JSON.stringify(r)) as Reto);
  }

  private checkReached(r: Reto) {
    if (r.state.finished) return;
    if (r.state.total >= r.config.target && r.state.reachedAt === undefined) {
      r.state.reachedAt = this.now();
      if (r.config.closeOnReach) this.finish(r, "cumplio", this.now());
    }
  }

  private dayOf(r: Reto, at: number): RetoDay {
    const key = localDayKey(at);
    let day = r.state.days.find((d) => d.day === key);
    if (!day) {
      day = { day: key, total: 0, donors: [] };
      r.state.days.push(day);
      r.state.days.sort((a, b) => a.day.localeCompare(b.day));
    }
    return day;
  }

  private add(r: Reto, amount: number, at: number, who: { handle: string; nombre: string; avatarUrl?: string } | null) {
    if (amount === 0) return;
    r.state.total += amount;
    const day = this.dayOf(r, at);
    day.total += amount;
    if (!who || amount < 0) return;
    const donor = day.donors.find((d) => d.handle === who.handle);
    if (donor) {
      donor.total += amount;
      donor.nombre = who.nombre || donor.nombre;
      donor.avatarUrl = who.avatarUrl ?? donor.avatarUrl;
    } else {
      day.donors.push({ handle: who.handle, nombre: who.nombre, avatarUrl: who.avatarUrl, total: amount });
      if (day.donors.length > RETO_DONORS_PER_DAY_MAX) {
        let min = 0;
        for (let i = 1; i < day.donors.length; i++) if (day.donors[i].total < day.donors[min].total) min = i;
        day.donors.splice(min, 1);
      }
    }
    day.donors.sort((a, b) => b.total - a.total);
  }

  handleLiveEvent(evt: LiveEvent) {
    if (this.retos.length === 0) return;
    let coins = 0;
    let units = 0;
    if (evt.event === "gift") {
      // `coins` y `repeatCount` son acumulados del combo: se cuenta solo lo nuevo.
      const key = `${handleKey(evt.username)}|${evt.giftId ?? evt.giftName ?? "?"}`;
      const totalCoins = isNum(evt.coins) ? evt.coins : 0;
      const totalUnits = isNum(evt.repeatCount) ? evt.repeatCount : 1;
      coins = Math.max(0, totalCoins - (this.coinStreaks.get(key) ?? 0));
      units = Math.max(0, totalUnits - (this.unitStreaks.get(key) ?? 0));
      if (evt.repeatEnd === false) {
        this.coinStreaks.set(key, totalCoins);
        this.unitStreaks.set(key, totalUnits);
      } else {
        this.coinStreaks.delete(key);
        this.unitStreaks.delete(key);
      }
    }
    const now = this.now();
    const who = { handle: handleKey(evt.username), nombre: evt.nickname ?? evt.username, avatarUrl: evt.avatarUrl };
    let touched = false;
    for (const r of this.retos) {
      if (r.state.finished || now < r.config.startAt || (r.config.endAt !== null && now >= r.config.endAt)) continue;
      const { metric, giftId } = r.config;
      let delta = 0;
      switch (evt.event) {
        case "gift":
          if (giftId !== undefined && evt.giftId !== giftId) break;
          if (metric === "coins") delta = coins;
          else if (metric === "gifts") delta = units;
          break;
        case "like":
          if (metric === "likes") delta = evt.likeCount ?? 1;
          break;
        case "follow":
          if (metric === "follows") delta = 1;
          break;
        case "share":
          if (metric === "shares") delta = 1;
          break;
        case "subscribe":
          if (metric === "subscribes") delta = 1;
          break;
        case "comment":
          if (metric === "comments") delta = 1;
          break;
        default:
          break;
      }
      if (delta > 0) {
        this.add(r, delta, now, who);
        this.checkReached(r);
        touched = true;
      }
    }
    if (touched) this.changed();
  }

  /** Nueva sesión de LIVE: se olvidan los combos en curso; lo contado se conserva. */
  resetSession() {
    this.coinStreaks.clear();
    this.unitStreaks.clear();
  }
}
