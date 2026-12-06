import { z } from "zod";

/**
 * Simular pulsaciones (ADR 0030): una Acción puede pulsar teclas, escribir texto o hacer clics en tu PC
 * cuando llega un evento del LIVE. Es un comando interno de la app (prefijo `app.`, como Play Audio): no pasa por el mod.
 * Como los `params` de un comando solo admiten números, textos y booleanos, la configuración viaja como JSON en `params.config`.
 */

export const KEYSTROKES_COMMAND_ID = "app.keystrokes.send";

/** Teclas que se pueden usar: código (como `KeyboardEvent.code`) → scancode de set 1 y si es una tecla extendida (E0). */
export const KEY_TABLE: Record<string, { label: string; sc: number; ext?: boolean }> = {
  Escape: { label: "Esc", sc: 0x01 },
  Digit1: { label: "1", sc: 0x02 },
  Digit2: { label: "2", sc: 0x03 },
  Digit3: { label: "3", sc: 0x04 },
  Digit4: { label: "4", sc: 0x05 },
  Digit5: { label: "5", sc: 0x06 },
  Digit6: { label: "6", sc: 0x07 },
  Digit7: { label: "7", sc: 0x08 },
  Digit8: { label: "8", sc: 0x09 },
  Digit9: { label: "9", sc: 0x0a },
  Digit0: { label: "0", sc: 0x0b },
  Minus: { label: "-", sc: 0x0c },
  Equal: { label: "=", sc: 0x0d },
  Backspace: { label: "Retroceso", sc: 0x0e },
  Tab: { label: "Tab", sc: 0x0f },
  KeyQ: { label: "Q", sc: 0x10 },
  KeyW: { label: "W", sc: 0x11 },
  KeyE: { label: "E", sc: 0x12 },
  KeyR: { label: "R", sc: 0x13 },
  KeyT: { label: "T", sc: 0x14 },
  KeyY: { label: "Y", sc: 0x15 },
  KeyU: { label: "U", sc: 0x16 },
  KeyI: { label: "I", sc: 0x17 },
  KeyO: { label: "O", sc: 0x18 },
  KeyP: { label: "P", sc: 0x19 },
  BracketLeft: { label: "[", sc: 0x1a },
  BracketRight: { label: "]", sc: 0x1b },
  Enter: { label: "Enter", sc: 0x1c },
  ControlLeft: { label: "Ctrl", sc: 0x1d },
  KeyA: { label: "A", sc: 0x1e },
  KeyS: { label: "S", sc: 0x1f },
  KeyD: { label: "D", sc: 0x20 },
  KeyF: { label: "F", sc: 0x21 },
  KeyG: { label: "G", sc: 0x22 },
  KeyH: { label: "H", sc: 0x23 },
  KeyJ: { label: "J", sc: 0x24 },
  KeyK: { label: "K", sc: 0x25 },
  KeyL: { label: "L", sc: 0x26 },
  Semicolon: { label: ";", sc: 0x27 },
  Quote: { label: "'", sc: 0x28 },
  Backquote: { label: "`", sc: 0x29 },
  ShiftLeft: { label: "Shift", sc: 0x2a },
  Backslash: { label: "\\", sc: 0x2b },
  KeyZ: { label: "Z", sc: 0x2c },
  KeyX: { label: "X", sc: 0x2d },
  KeyC: { label: "C", sc: 0x2e },
  KeyV: { label: "V", sc: 0x2f },
  KeyB: { label: "B", sc: 0x30 },
  KeyN: { label: "N", sc: 0x31 },
  KeyM: { label: "M", sc: 0x32 },
  Comma: { label: ",", sc: 0x33 },
  Period: { label: ".", sc: 0x34 },
  Slash: { label: "/", sc: 0x35 },
  ShiftRight: { label: "Shift (der.)", sc: 0x36 },
  AltLeft: { label: "Alt", sc: 0x38 },
  Space: { label: "Espacio", sc: 0x39 },
  CapsLock: { label: "Bloq Mayús", sc: 0x3a },
  F1: { label: "F1", sc: 0x3b },
  F2: { label: "F2", sc: 0x3c },
  F3: { label: "F3", sc: 0x3d },
  F4: { label: "F4", sc: 0x3e },
  F5: { label: "F5", sc: 0x3f },
  F6: { label: "F6", sc: 0x40 },
  F7: { label: "F7", sc: 0x41 },
  F8: { label: "F8", sc: 0x42 },
  F9: { label: "F9", sc: 0x43 },
  F10: { label: "F10", sc: 0x44 },
  F11: { label: "F11", sc: 0x57 },
  F12: { label: "F12", sc: 0x58 },
  NumLock: { label: "Bloq Num", sc: 0x45 },
  ScrollLock: { label: "Bloq Despl", sc: 0x46 },
  Numpad7: { label: "Num 7", sc: 0x47 },
  Numpad8: { label: "Num 8", sc: 0x48 },
  Numpad9: { label: "Num 9", sc: 0x49 },
  NumpadSubtract: { label: "Num -", sc: 0x4a },
  Numpad4: { label: "Num 4", sc: 0x4b },
  Numpad5: { label: "Num 5", sc: 0x4c },
  Numpad6: { label: "Num 6", sc: 0x4d },
  NumpadAdd: { label: "Num +", sc: 0x4e },
  Numpad1: { label: "Num 1", sc: 0x4f },
  Numpad2: { label: "Num 2", sc: 0x50 },
  Numpad3: { label: "Num 3", sc: 0x51 },
  Numpad0: { label: "Num 0", sc: 0x52 },
  NumpadDecimal: { label: "Num .", sc: 0x53 },
  NumpadMultiply: { label: "Num *", sc: 0x37 },
  NumpadDivide: { label: "Num /", sc: 0x35, ext: true },
  NumpadEnter: { label: "Num Enter", sc: 0x1c, ext: true },
  ControlRight: { label: "Ctrl (der.)", sc: 0x1d, ext: true },
  AltRight: { label: "Alt Gr", sc: 0x38, ext: true },
  PrintScreen: { label: "Impr Pant", sc: 0x37, ext: true },
  Home: { label: "Inicio", sc: 0x47, ext: true },
  ArrowUp: { label: "↑", sc: 0x48, ext: true },
  PageUp: { label: "Re Pág", sc: 0x49, ext: true },
  ArrowLeft: { label: "←", sc: 0x4b, ext: true },
  ArrowRight: { label: "→", sc: 0x4d, ext: true },
  End: { label: "Fin", sc: 0x4f, ext: true },
  ArrowDown: { label: "↓", sc: 0x50, ext: true },
  PageDown: { label: "Av Pág", sc: 0x51, ext: true },
  Insert: { label: "Insert", sc: 0x52, ext: true },
  Delete: { label: "Supr", sc: 0x53, ext: true },
  MetaLeft: { label: "Win", sc: 0x5b, ext: true },
  MetaRight: { label: "Win (der.)", sc: 0x5c, ext: true },
};

export const KeyCodeSchema = z.string().refine((c) => c in KEY_TABLE, { message: "tecla desconocida" });

export const MODIFICADORES = ["ninguno", "shift", "ctrl", "alt"] as const;
export type Modificador = (typeof MODIFICADORES)[number];

export const BOTONES_RATON = ["izquierdo", "central", "derecho", "doble", "arriba", "abajo", "atras", "adelante"] as const;
export type BotonRaton = (typeof BOTONES_RATON)[number];

export const KeystrokeStepSchema = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("tecla"), tecla: KeyCodeSchema, mod: z.enum(MODIFICADORES).default("ninguno") }),
  z.object({ tipo: z.literal("esperar"), ms: z.number().int().min(0).max(60_000) }),
  z.object({ tipo: z.literal("texto"), texto: z.string().min(1).max(200), enter: z.boolean().default(false) }),
  z.object({ tipo: z.literal("raton"), boton: z.enum(BOTONES_RATON) }),
]);
export type KeystrokeStep = z.infer<typeof KeystrokeStepSchema>;

export const KEYSTROKES_MAX_STEPS = 50;

export const KeystrokesConfigSchema = z.object({
  pasos: z.array(KeystrokeStepSchema).min(1, "agrega al menos un paso").max(KEYSTROKES_MAX_STEPS),
  /** Veces que se repite toda la secuencia en cada ejecución. */
  repetir: z.number().int().min(1).max(1000).default(1),
  /** Cuánto se mantiene pulsada cada tecla (ms). Menos de ~30 ms puede perderse en juegos a 60 fps. */
  duracionMs: z.number().int().min(10).max(5000).default(100),
  /** Pausa entre repeticiones (ms). */
  pausaMs: z.number().int().min(0).max(10_000).default(50),
  /** Máximo de ejecuciones esperando turno; las que llegan de más se descartan. */
  maxCola: z.number().int().min(1).max(1000).default(300),
  /** Si es false y la acción ya está corriendo, la nueva ejecución se descarta en vez de esperar su turno. */
  enCola: z.boolean().default(true),
  /** Modo de compatibilidad con juegos: pulsaciones por scancode (true) o por código de tecla virtual (false). */
  compatibilidad: z.boolean().default(true),
  /** Si no está vacío, solo pulsa cuando el título de la ventana activa contiene este texto. */
  ventana: z.string().max(120).default(""),
});
export type KeystrokesConfig = z.infer<typeof KeystrokesConfigSchema>;

export const KeystrokesParamsSchema = z.object({ config: z.string() });

export function defaultKeystrokesConfig(): KeystrokesConfig {
  return KeystrokesConfigSchema.parse({ pasos: [{ tipo: "tecla", tecla: "KeyK" }] });
}

/** Lee `params.config` (JSON) y lo valida. Devuelve la configuración o un texto con el motivo. */
export function parseKeystrokesParams(params: Record<string, unknown>): { ok: true; config: KeystrokesConfig } | { ok: false; error: string } {
  const p = KeystrokesParamsSchema.safeParse(params);
  if (!p.success) return { ok: false, error: "Simular Keystrokes: falta la configuración de teclas." };
  let json: unknown;
  try {
    json = JSON.parse(p.data.config);
  } catch {
    return { ok: false, error: "Simular Keystrokes: la configuración está dañada." };
  }
  const c = KeystrokesConfigSchema.safeParse(json);
  if (!c.success) return { ok: false, error: `Simular Keystrokes: ${c.error.issues[0]?.message ?? "configuración inválida"}.` };
  const blocked = blockedReason(c.data);
  if (blocked) return { ok: false, error: blocked };
  return { ok: true, config: c.data };
}

export function keystrokesToParams(config: KeystrokesConfig): { config: string } {
  return { config: JSON.stringify(config) };
}

/** Combinaciones que nunca se envían: cierran ventanas, cambian de programa o abren el menú de Windows. */
export function blockedReason(config: KeystrokesConfig): string | null {
  for (const s of config.pasos) {
    if (s.tipo !== "tecla") continue;
    if (s.tecla === "MetaLeft" || s.tecla === "MetaRight") return "Por seguridad no se puede pulsar la tecla Windows.";
    if (s.mod === "alt" && s.tecla === "F4") return "Por seguridad no se puede pulsar Alt+F4 (cierra la ventana del juego).";
    if (s.mod === "alt" && s.tecla === "Tab") return "Por seguridad no se puede pulsar Alt+Tab (cambia de programa).";
    if (s.mod === "ctrl" && s.tecla === "Escape") return "Por seguridad no se puede pulsar Ctrl+Esc (abre el menú de Windows).";
  }
  return null;
}

export interface KeystrokeContext {
  nombre?: string;
  usuario?: string;
  repeatcount?: number;
  coins?: number;
}

export const KEYSTROKE_PLACEHOLDERS = ["{nombre}", "{usuario}", "{repeatcount}", "{coins}"] as const;

/** Reemplaza `{nombre}`, `{usuario}`, `{repeatcount}` y `{coins}` en un texto con los datos del evento. */
export function expandPlaceholders(text: string, ctx: KeystrokeContext): string {
  return text
    .replace(/\{nombre\}/gi, ctx.nombre ?? "")
    .replace(/\{usuario\}/gi, (ctx.usuario ?? "").replace(/^@/, ""))
    .replace(/\{repeatcount\}/gi, String(ctx.repeatcount ?? 1))
    .replace(/\{coins\}/gi, String(ctx.coins ?? 0));
}

/** Canal WS `keystrokes` (UI ↔ sidecar). */
export const KeystrokesMessageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("get-state") }),
  z.object({ kind: z.literal("state"), available: z.boolean(), running: z.boolean(), pending: z.number().int().nonnegative() }),
  /** Detiene todo: vacía la cola, suelta las teclas pulsadas y corta la secuencia en curso. */
  z.object({ kind: z.literal("stop") }),
  /** Pide el título de la ventana que esté activa dentro de 3 s (para elegir «el juego» sin escribir su nombre). */
  z.object({ kind: z.literal("capture-window") }),
  z.object({ kind: z.literal("window"), title: z.string() }),
  /** Algo salió mal mientras se pulsaba (la acción ya había sido aceptada): la app lo muestra como aviso rojo. */
  z.object({ kind: z.literal("error"), message: z.string() }),
  /** Una ejecución disparada por el LIVE fue aceptada y empezó a pulsar: la app avisa «Teclas enviadas» en ese momento. */
  z.object({ kind: z.literal("sent") }),
]);
export type KeystrokesMessage = z.infer<typeof KeystrokesMessageSchema>;
