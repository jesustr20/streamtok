import { describe, expect, it } from "vitest";
import { RetoConfigSchema, localDayKey, type LiveEvent, type RetoConfig } from "@streamtok/shared";
import { RetosEngine, type PersistedRetos } from "../src/retos.js";

const D = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

function memoryStore(initial: PersistedRetos = { retos: [] }) {
  const saved: PersistedRetos[] = [];
  return { saved, load: () => initial, save: async (p: PersistedRetos) => void saved.push(JSON.parse(JSON.stringify(p))) };
}

function cfg(over: Partial<RetoConfig> = {}): RetoConfig {
  return RetoConfigSchema.parse({ id: "r1", target: 100, startAt: D(2026, 12, 20, 8), endAt: D(2026, 12, 27, 23, 59), ...over });
}

function gift(coins: number, over: Partial<LiveEvent> = {}): LiveEvent {
  return { event: "gift", username: "@ana", nickname: "Ana", timestamp: 0, coins, giftId: 1, repeatEnd: true, ...over };
}

function make(config: RetoConfig, start: number) {
  const clock = { t: start };
  const store = memoryStore();
  const e = new RetosEngine({ store, now: () => clock.t });
  e.save(config);
  const get = () => e.getRetos()[0];
  return { e, clock, store, get };
}

describe("RetosEngine — ventana de tiempo", () => {
  it("no cuenta antes del inicio ni después del fin", () => {
    const { e, clock, get } = make(cfg(), D(2026, 12, 20, 7, 59));
    e.handleLiveEvent(gift(50));
    expect(get().state.total).toBe(0);
    clock.t = D(2026, 12, 20, 8);
    e.handleLiveEvent(gift(50));
    expect(get().state.total).toBe(50);
    clock.t = D(2026, 12, 28, 0, 0);
    e.handleLiveEvent(gift(50));
    expect(get().state.total).toBe(50);
  });

  it("reparte por día local y guarda quién donó", () => {
    const { e, clock, get } = make(cfg(), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(30, { avatarUrl: "http://x/a.png" }));
    e.handleLiveEvent(gift(20, { username: "@Beto", nickname: "Beto" }));
    clock.t = D(2026, 12, 21, 10);
    e.handleLiveEvent(gift(5));
    const days = get().state.days;
    expect(days.map((d) => [d.day, d.total])).toEqual([["2026-12-20", 50], ["2026-12-21", 5]]);
    expect(days[0].donors.map((d) => [d.handle, d.total])).toEqual([["ana", 30], ["beto", 20]]);
    expect(days[0].donors[0].avatarUrl).toBe("http://x/a.png");
  });

  it("un combo cuenta solo lo nuevo", () => {
    const { e, get } = make(cfg(), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(10, { repeatEnd: false }));
    e.handleLiveEvent(gift(30, { repeatEnd: false }));
    e.handleLiveEvent(gift(40, { repeatEnd: true }));
    expect(get().state.total).toBe(40);
  });

  it("solo cuenta el regalo elegido", () => {
    const { e, get } = make(cfg({ giftId: 7 }), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(10, { giftId: 1 }));
    e.handleLiveEvent(gift(25, { giftId: 7 }));
    expect(get().state.total).toBe(25);
  });

  it("cuenta otras métricas (likes)", () => {
    const { e, get } = make(cfg({ metric: "likes" }), D(2026, 12, 20, 9));
    e.handleLiveEvent({ event: "like", username: "@ana", timestamp: 0, likeCount: 12 });
    expect(get().state.total).toBe(12);
  });
});

describe("RetosEngine — resultado", () => {
  it("al terminar el tiempo marca cumplió si llegó a la meta", () => {
    const { e, clock, get } = make(cfg(), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(100));
    const finished: unknown[] = [];
    e.on("reto-finished", (r) => finished.push(r));
    clock.t = D(2026, 12, 27, 23, 59);
    e.tick();
    expect(get().state.finished?.result).toBe("cumplio");
    expect(finished).toHaveLength(1);
    e.tick();
    expect(finished).toHaveLength(1);
  });

  it("marca no cumplió si no llegó", () => {
    const { e, clock, get } = make(cfg(), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(40));
    clock.t = D(2026, 12, 28);
    e.tick();
    expect(get().state.finished?.result).toBe("no-cumplio");
  });

  it("por defecto sigue contando después de llegar a la meta", () => {
    const { e, get } = make(cfg(), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(100));
    e.handleLiveEvent(gift(20));
    expect(get().state.total).toBe(120);
    expect(get().state.reachedAt).toBeDefined();
    expect(get().state.finished).toBeUndefined();
  });

  it("con closeOnReach se cierra al llegar y deja de contar", () => {
    const { e, get } = make(cfg({ closeOnReach: true }), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(100));
    expect(get().state.finished?.result).toBe("cumplio");
    e.handleLiveEvent(gift(20));
    expect(get().state.total).toBe(100);
  });

  it("si la app estaba cerrada, al abrir cierra los retos vencidos", () => {
    const c = cfg();
    const store = memoryStore({ retos: [{ config: c, state: { id: "r1", total: 10, days: [] } }] });
    const e = new RetosEngine({ store, now: () => D(2026, 12, 30) });
    expect(e.getRetos()[0].state.finished?.result).toBe("no-cumplio");
  });

  it("cambiar las fechas reabre un reto terminado", () => {
    const { e, clock, get } = make(cfg(), D(2026, 12, 20, 9));
    clock.t = D(2026, 12, 28);
    e.tick();
    expect(get().state.finished).toBeDefined();
    e.save(cfg({ endAt: D(2027, 1, 5) }));
    expect(get().state.finished).toBeUndefined();
  });
});

describe("RetosEngine — gestión y guardado", () => {
  it("add y reset manuales, remove y persistencia", async () => {
    const { e, store, get } = make(cfg(), D(2026, 12, 20, 9));
    expect(e.control("r1", "add", 25)).toBe(true);
    expect(get().state.total).toBe(25);
    expect(e.control("r1", "reset")).toBe(true);
    expect(get().state.total).toBe(0);
    expect(e.control("nada", "add", 1)).toBe(false);
    await new Promise((r) => setTimeout(r, 10));
    expect(store.saved.at(-1)?.retos).toHaveLength(1);
    e.remove("r1");
    expect(e.getRetos()).toHaveLength(0);
  });

  it("limita los donadores por día", () => {
    const { e, get } = make(cfg({ target: 1_000_000 }), D(2026, 12, 20, 9));
    for (let i = 0; i < 520; i++) e.handleLiveEvent(gift(i + 1, { username: `@u${i}`, nickname: `U${i}`, giftId: i }));
    expect(get().state.days[0].donors.length).toBe(500);
    expect(get().state.days[0].total).toBe((520 * 521) / 2);
    expect(localDayKey(D(2026, 12, 20, 9))).toBe("2026-12-20");
  });

  it("sin fecha final: cuenta sin límite y no se cierra solo", () => {
    const { e, clock, get } = make(cfg({ endAt: null }), D(2026, 12, 20, 9));
    clock.t = D(2027, 3, 1);
    e.tick();
    e.handleLiveEvent(gift(30));
    expect(get().state.total).toBe(30);
    expect(get().state.finished).toBeUndefined();
    expect(e.getStatus("r1")).toBe("en-curso");
  });

  it("sin fecha final: «finish» lo termina con lo contado", () => {
    const { e, get } = make(cfg({ endAt: null }), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(100));
    expect(e.control("r1", "finish")).toBe(true);
    expect(get().state.finished?.result).toBe("cumplio");
    e.handleLiveEvent(gift(5));
    expect(get().state.total).toBe(100);
    expect(e.getStatus("r1")).toBe("terminado");
  });

  it("«finish» sin llegar a la meta es no-cumplio", () => {
    const { e, get } = make(cfg({ endAt: null }), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(10));
    e.control("r1", "finish");
    expect(get().state.finished?.result).toBe("no-cumplio");
  });

  it("ajuste manual: suma a un día elegido (aunque sea de otro día)", () => {
    const { e, get } = make(cfg(), D(2026, 12, 22, 9));
    e.control("r1", "add", 500, "2026-12-20");
    expect(get().state.total).toBe(500);
    expect(get().state.days.map((d) => [d.day, d.total])).toEqual([["2026-12-20", 500]]);
  });

  it("ajuste manual: restar no baja de lo que tiene el día", () => {
    const { e, get } = make(cfg(), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(40));
    e.control("r1", "add", -100);
    expect(get().state.total).toBe(0);
    expect(get().state.days[0].total).toBe(0);
  });

  it("ajuste manual en un reto terminado recalcula el resultado", () => {
    const { e, clock, get } = make(cfg(), D(2026, 12, 20, 9));
    e.handleLiveEvent(gift(40));
    clock.t = D(2026, 12, 28);
    e.tick();
    expect(get().state.finished?.result).toBe("no-cumplio");
    e.control("r1", "add", 60, "2026-12-21");
    expect(get().state.total).toBe(100);
    expect(get().state.finished?.result).toBe("cumplio");
  });
});
