import { EventEmitter } from "node:events";
import {
  KEYSTROKES_COMMAND_ID,
  KeystrokesMessageSchema,
  expandPlaceholders,
  parseKeystrokesParams,
  type BotonRaton,
  type KeystrokeContext,
  type KeystrokesConfig,
  type KeystrokeStep,
  type LiveEvent,
} from "@streamtok/shared";
import type { WebSocket } from "ws";
import type { StreamTokWsServer } from "./ws-server.js";

/**
 * Simular pulsaciones (ADR 0030). `KeystrokeRunner` es la cola: una sola secuencia a la vez (hay un solo teclado), en orden,
 * con tope, parada de emergencia y chequeo de que el juego esté al frente. Quien de verdad pulsa es un `KeyBackend`
 * (Windows, en `keystrokes-win.ts`); en las pruebas se usa uno falso.
 */

export type MouseButton = "izquierdo" | "central" | "derecho" | "atras" | "adelante";

export interface KeyBackend {
  /** Título de la ventana que está al frente ("" si no se sabe). */
  foregroundTitle(): string;
  key(code: string, down: boolean, compat: boolean): void;
  mouseButton(button: MouseButton, down: boolean): void;
  wheel(direction: 1 | -1): void;
  /** Una unidad UTF-16 de texto (para escribir en cajas de chat). */
  unicode(unit: number, down: boolean): void;
}

export interface RunnerOptions {
  backend: KeyBackend | null;
  /** Por qué no hay backend (se muestra en el aviso). */
  unavailableReason?: string;
  sleep?: (ms: number) => Promise<void>;
}

interface Job {
  config: KeystrokesConfig;
  ctx: KeystrokeContext;
  key: string;
  epoch: number;
}

const MOD_KEY = { shift: "ShiftLeft", ctrl: "ControlLeft", alt: "AltLeft" } as const;
const CHAR_GAP_MS = 12;
const DOUBLE_CLICK_GAP_MS = 60;
const SLEEP_SLICE_MS = 100;

export type EnqueueResult = { ok: true; pending: number } | { ok: false; error: string };

export class KeystrokeRunner extends EventEmitter {
  private queue: Job[] = [];
  private current: Job | null = null;
  private epoch = 0;
  private held = new Set<string>();
  private heldMouse = new Set<MouseButton>();
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(private opts: RunnerOptions) {
    super();
    this.sleepFn = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  get available(): boolean {
    return this.opts.backend !== null;
  }

  state(): { available: boolean; running: boolean; pending: number } {
    return { available: this.available, running: this.current !== null, pending: this.queue.length };
  }

  /** Título de la ventana activa (para «elegir el juego»). */
  foregroundTitle(): string {
    return this.opts.backend?.foregroundTitle() ?? "";
  }

  /** Acepta una ejecución. Los motivos de rechazo se devuelven al instante, para avisar en el momento. */
  enqueue(config: KeystrokesConfig, ctx: KeystrokeContext = {}): EnqueueResult {
    const backend = this.opts.backend;
    if (!backend) return { ok: false, error: this.opts.unavailableReason ?? "Las teclas simuladas solo funcionan en Windows." };
    const need = config.ventana.trim();
    if (need) {
      const title = backend.foregroundTitle();
      if (!title.toLowerCase().includes(need.toLowerCase())) {
        return { ok: false, error: `«${need}» no está al frente${title ? ` (ahora: «${title.slice(0, 40)}»)` : ""}: no se pulsó nada.` };
      }
    }
    const key = JSON.stringify(config);
    if (!config.enCola && (this.current?.key === key || this.queue.some((j) => j.key === key))) {
      return { ok: false, error: "Esta acción de teclas ya se está ejecutando (activa «Añadir a la cola» para que espere su turno)." };
    }
    if (this.queue.length >= config.maxCola) {
      return { ok: false, error: `Cola de teclas llena (${config.maxCola}): se descartó esta ejecución.` };
    }
    this.queue.push({ config, ctx, key, epoch: this.epoch });
    this.emitState();
    if (!this.current) void this.drain();
    return { ok: true, pending: this.queue.length };
  }

  /** Parada de emergencia: vacía la cola, corta la secuencia en curso y suelta todo lo que estuviera pulsado. */
  stop(): void {
    this.epoch++;
    this.queue = [];
    this.releaseAll();
    this.emitState();
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.current = job;
      this.emitState();
      try {
        await this.runJob(job);
      } catch (err) {
        this.releaseAll();
        this.emit("error-message", `Teclas: ${(err as Error).message}`);
      }
    }
    this.current = null;
    this.emitState();
  }

  private aborted(job: Job): boolean {
    return job.epoch !== this.epoch;
  }

  private async runJob(job: Job): Promise<void> {
    const backend = this.opts.backend!;
    const { config } = job;
    for (let rep = 0; rep < config.repetir; rep++) {
      if (this.aborted(job)) return;
      const need = config.ventana.trim();
      if (need && !backend.foregroundTitle().toLowerCase().includes(need.toLowerCase())) {
        this.emit("error-message", `«${need}» dejó de estar al frente: se cortó la secuencia de teclas.`);
        return;
      }
      for (const step of config.pasos) {
        if (this.aborted(job)) return;
        await this.runStep(job, step);
      }
      if (rep < config.repetir - 1) await this.sleep(job, config.pausaMs);
    }
  }

  private async runStep(job: Job, step: KeystrokeStep): Promise<void> {
    const backend = this.opts.backend!;
    const { config } = job;
    switch (step.tipo) {
      case "tecla": {
        const mods = step.mod === "ninguno" ? [] : [MOD_KEY[step.mod]];
        for (const m of mods) this.press(m, true, config.compatibilidad);
        this.press(step.tecla, true, config.compatibilidad);
        await this.sleep(job, config.duracionMs);
        this.press(step.tecla, false, config.compatibilidad);
        for (const m of mods.reverse()) this.press(m, false, config.compatibilidad);
        return;
      }
      case "esperar":
        await this.sleep(job, step.ms);
        return;
      case "texto": {
        const text = expandPlaceholders(step.texto, job.ctx);
        for (let i = 0; i < text.length; i++) {
          if (this.aborted(job)) return;
          backend.unicode(text.charCodeAt(i), true);
          backend.unicode(text.charCodeAt(i), false);
          await this.sleep(job, CHAR_GAP_MS);
        }
        if (step.enter) {
          this.press("Enter", true, config.compatibilidad);
          await this.sleep(job, config.duracionMs);
          this.press("Enter", false, config.compatibilidad);
        }
        return;
      }
      case "raton":
        await this.runMouse(job, step.boton);
        return;
    }
  }

  private async runMouse(job: Job, boton: BotonRaton): Promise<void> {
    const backend = this.opts.backend!;
    if (boton === "arriba" || boton === "abajo") {
      backend.wheel(boton === "arriba" ? 1 : -1);
      return;
    }
    const click = async (b: MouseButton) => {
      this.heldMouse.add(b);
      backend.mouseButton(b, true);
      await this.sleep(job, job.config.duracionMs);
      backend.mouseButton(b, false);
      this.heldMouse.delete(b);
    };
    if (boton === "doble") {
      await click("izquierdo");
      await this.sleep(job, DOUBLE_CLICK_GAP_MS);
      await click("izquierdo");
    } else {
      await click(boton);
    }
  }

  private press(code: string, down: boolean, compat: boolean) {
    this.opts.backend!.key(code, down, compat);
    if (down) this.held.add(code);
    else this.held.delete(code);
  }

  /** Espera `ms`, pero se corta enseguida si llega la parada de emergencia. */
  private async sleep(job: Job, ms: number): Promise<void> {
    let left = ms;
    while (left > 0 && !this.aborted(job)) {
      const slice = Math.min(left, SLEEP_SLICE_MS);
      await this.sleepFn(slice);
      left -= slice;
    }
  }

  private releaseAll() {
    const backend = this.opts.backend;
    if (!backend) return;
    for (const code of [...this.held]) {
      try {
        backend.key(code, false, true);
      } catch {
        // seguir soltando el resto
      }
    }
    this.held.clear();
    for (const b of [...this.heldMouse]) {
      try {
        backend.mouseButton(b, false);
      } catch {
        // ídem
      }
    }
    this.heldMouse.clear();
  }

  private emitState() {
    this.emit("state", this.state());
  }
}

/** Datos del evento del LIVE que se pueden usar en los textos (`{nombre}`, `{usuario}`…). */
export function contextFromEvent(evt?: LiveEvent): KeystrokeContext {
  if (!evt) return {};
  return {
    nombre: evt.nickname ?? evt.username,
    usuario: evt.username,
    repeatcount: evt.repeatCount,
    coins: evt.coins,
  };
}

/**
 * Canal WS `keystrokes`: estado de la cola, parada de emergencia y «elegir la ventana del juego».
 * También ejecuta el comando interno de las Acciones (`app.keystrokes.send`).
 */
export class KeystrokesController extends EventEmitter {
  private stateTimer: NodeJS.Timeout | null = null;

  constructor(private server: StreamTokWsServer, readonly runner: KeystrokeRunner) {
    super();
    runner.on("state", () => this.scheduleState());
    runner.on("error-message", (message: string) => {
      this.emit("log", { level: "warn", message });
      this.server.broadcast("keystrokes", { kind: "error", message });
    });
    this.server.on("client-connected", (socket) => this.sendStateTo(socket));
    this.server.onChannel("keystrokes", (payload, socket) => {
      const parsed = KeystrokesMessageSchema.safeParse(payload);
      if (!parsed.success) return;
      const msg = parsed.data;
      if (msg.kind === "get-state") this.sendStateTo(socket);
      else if (msg.kind === "stop") {
        runner.stop();
        this.emit("log", { level: "info", message: "Teclas: parada de emergencia." });
      } else if (msg.kind === "capture-window") {
        const t = setTimeout(() => this.server.sendTo(socket, "keystrokes", { kind: "window", title: runner.foregroundTitle() }), 3000);
        t.unref?.();
      }
    });
  }

  /** Ejecuta el comando `app.keystrokes.send` de una Acción. Devuelve en el acto si fue aceptado. */
  apply(id: string, params: Record<string, unknown>, evt?: LiveEvent): { ok: true } | { ok: false; error: string } {
    if (id !== KEYSTROKES_COMMAND_ID) return { ok: false, error: `comando de teclas desconocido: ${id}` };
    const parsed = parseKeystrokesParams(params);
    if (!parsed.ok) return parsed;
    const r = this.runner.enqueue(parsed.config, contextFromEvent(evt));
    // Desde el LIVE nadie está mirando la respuesta: se avisa a la pantalla en el mismo instante (desde ▶ la respuesta ya trae el aviso).
    if (evt) this.server.broadcast("keystrokes", r.ok ? { kind: "sent" } : { kind: "error", message: r.error });
    return r.ok ? { ok: true } : r;
  }

  private sendStateTo(socket: WebSocket) {
    this.server.sendTo(socket, "keystrokes", { kind: "state", ...this.runner.state() });
  }

  /** Avisa a la pantalla como mucho cada 200 ms (una ráfaga de 100 ejecuciones no manda 100 mensajes). */
  private scheduleState() {
    if (this.stateTimer) return;
    this.stateTimer = setTimeout(() => {
      this.stateTimer = null;
      this.server.broadcast("keystrokes", { kind: "state", ...this.runner.state() });
    }, 200);
    this.stateTimer.unref?.();
  }
}
