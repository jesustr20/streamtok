import { describe, expect, it } from "vitest";
import { defaultKeystrokesConfig, expandPlaceholders, keystrokesToParams, parseKeystrokesParams, type KeystrokesConfig } from "@streamtok/shared";
import { KeystrokeRunner, KeystrokesController, contextFromEvent, type KeyBackend } from "../src/keystrokes.js";

function fakeBackend(title = "Grand Theft Auto V") {
  const log: string[] = [];
  const backend: KeyBackend & { title: string } = {
    title,
    foregroundTitle: () => backend.title,
    key: (code, down, compat) => log.push(`${down ? "v" : "^"}${code}${compat ? "" : "(vk)"}`),
    mouseButton: (b, down) => log.push(`m${down ? "v" : "^"}${b}`),
    wheel: (d) => log.push(`wheel${d}`),
    unicode: (u, down) => log.push(`${down ? "u" : "U"}${String.fromCharCode(u)}`),
  };
  return { backend, log };
}

const cfg = (over: Partial<KeystrokesConfig> = {}): KeystrokesConfig => ({
  ...defaultKeystrokesConfig(),
  pasos: [{ tipo: "tecla", tecla: "KeyW", mod: "ninguno" }],
  ...over,
});

const idle = async (r: KeystrokeRunner) => {
  for (let i = 0; i < 200 && r.state().running; i++) await new Promise((res) => setTimeout(res, 1));
};
const make = (title?: string) => {
  const { backend, log } = fakeBackend(title);
  const runner = new KeystrokeRunner({ backend, sleep: () => Promise.resolve() });
  return { runner, log, backend };
};

describe("KeystrokeRunner", () => {
  it("pulsa y suelta la tecla", async () => {
    const { runner, log } = make();
    expect(runner.enqueue(cfg()).ok).toBe(true);
    await idle(runner);
    expect(log).toEqual(["vKeyW", "^KeyW"]);
  });

  it("repite N veces y respeta el modificador", async () => {
    const { runner, log } = make();
    runner.enqueue(cfg({ repetir: 2, pasos: [{ tipo: "tecla", tecla: "KeyA", mod: "shift" }] }));
    await idle(runner);
    expect(log).toEqual(["vShiftLeft", "vKeyA", "^KeyA", "^ShiftLeft", "vShiftLeft", "vKeyA", "^KeyA", "^ShiftLeft"]);
  });

  it("modo sin compatibilidad usa teclas virtuales", async () => {
    const { runner, log } = make();
    runner.enqueue(cfg({ compatibilidad: false }));
    await idle(runner);
    expect(log[0]).toBe("vKeyW(vk)");
  });

  it("escribe texto con marcadores y Enter", async () => {
    const { runner, log } = make();
    runner.enqueue(cfg({ pasos: [{ tipo: "texto", texto: "hi {nombre}", enter: true }] }), { nombre: "Ana" });
    await idle(runner);
    expect(log.filter((l) => l.startsWith("u")).map((l) => l[1]).join("")).toBe("hi Ana");
    expect(log.slice(-2)).toEqual(["vEnter", "^Enter"]);
  });

  it("clic doble y rueda", async () => {
    const { runner, log } = make();
    runner.enqueue(cfg({ pasos: [{ tipo: "raton", boton: "doble" }, { tipo: "raton", boton: "arriba" }] }));
    await idle(runner);
    expect(log).toEqual(["mvizquierdo", "m^izquierdo", "mvizquierdo", "m^izquierdo", "wheel1"]);
  });

  it("ejecuta en orden, una cola a la vez", async () => {
    const { runner, log } = make();
    runner.enqueue(cfg({ pasos: [{ tipo: "tecla", tecla: "KeyA", mod: "ninguno" }] }));
    runner.enqueue(cfg({ pasos: [{ tipo: "tecla", tecla: "KeyB", mod: "ninguno" }] }));
    await idle(runner);
    expect(log).toEqual(["vKeyA", "^KeyA", "vKeyB", "^KeyB"]);
  });

  it("rechaza si la cola está llena", () => {
    const { runner } = make();
    const c = cfg({ maxCola: 2 });
    runner.enqueue(c); // pasa a ejecutarse en el acto (no cuenta en la cola)
    expect(runner.enqueue(c).ok).toBe(true);
    expect(runner.enqueue(c).ok).toBe(true);
    const r = runner.enqueue(c);
    expect(r.ok).toBe(false);
  });

  it("sin «añadir a la cola» no apila la misma acción", () => {
    const { runner } = make();
    const c = cfg({ enCola: false });
    expect(runner.enqueue(c).ok).toBe(true);
    const r = runner.enqueue(c);
    expect(r.ok).toBe(false);
    expect(runner.enqueue(cfg({ enCola: false, repetir: 2 })).ok).toBe(true);
  });

  it("avisa al instante si el juego no está al frente y no pulsa nada", async () => {
    const { runner, log } = make("Chrome");
    const r = runner.enqueue(cfg({ ventana: "grand theft" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("no está al frente");
    await idle(runner);
    expect(log).toEqual([]);
  });

  it("corta si el juego pierde el frente a mitad", async () => {
    const { runner, log, backend } = make();
    const errors: string[] = [];
    runner.on("error-message", (m) => errors.push(m));
    runner.enqueue(cfg({ ventana: "grand", repetir: 5 }));
    backend.title = "Chrome";
    await idle(runner);
    expect(errors.length).toBe(1);
    expect(log.length).toBeLessThan(10);
  });

  it("parada de emergencia vacía la cola y suelta teclas", async () => {
    const { runner, log } = make();
    runner.enqueue(cfg({ repetir: 100 }));
    runner.enqueue(cfg());
    runner.stop();
    await idle(runner);
    expect(runner.state().pending).toBe(0);
    const downs = log.filter((l) => l.startsWith("v")).length;
    const ups = log.filter((l) => l.startsWith("^")).length;
    expect(ups).toBeGreaterThanOrEqual(downs);
    expect(log.length).toBeLessThan(10);
  });

  it("sin backend explica por qué", () => {
    const r = new KeystrokeRunner({ backend: null, unavailableReason: "solo Windows" });
    expect(r.enqueue(cfg())).toEqual({ ok: false, error: "solo Windows" });
  });
});

describe("config de teclas", () => {
  it("ida y vuelta por params", () => {
    const c = cfg({ repetir: 3 });
    const p = parseKeystrokesParams(keystrokesToParams(c));
    expect(p.ok && p.config.repetir).toBe(3);
  });
  it("rechaza combinaciones bloqueadas y JSON roto", () => {
    expect(parseKeystrokesParams({ config: "{no" }).ok).toBe(false);
    const alt = cfg({ pasos: [{ tipo: "tecla", tecla: "F4", mod: "alt" }] });
    expect(parseKeystrokesParams(keystrokesToParams(alt)).ok).toBe(false);
    const win = cfg({ pasos: [{ tipo: "tecla", tecla: "MetaLeft", mod: "ninguno" }] });
    expect(parseKeystrokesParams(keystrokesToParams(win)).ok).toBe(false);
  });
  it("marcadores", () => {
    expect(expandPlaceholders("{nombre} x{repeatcount}", { nombre: "Ana", repeatcount: 3 })).toBe("Ana x3");
    expect(contextFromEvent(undefined)).toEqual({});
  });
});

describe("KeystrokesController.apply", () => {
  it("encola desde params y rechaza ids ajenos", async () => {
    const { runner, log } = make();
    const ctl = Object.create(KeystrokesController.prototype) as KeystrokesController;
    (ctl as unknown as { runner: KeystrokeRunner }).runner = runner;
    (ctl as unknown as { server: unknown }).server = { broadcast: () => {} };
    expect(ctl.apply("app.keystrokes.send", keystrokesToParams(cfg()))).toEqual({ ok: true });
    await idle(runner);
    expect(log).toEqual(["vKeyW", "^KeyW"]);
    expect(ctl.apply("app.otro", {}).ok).toBe(false);
  });
});
