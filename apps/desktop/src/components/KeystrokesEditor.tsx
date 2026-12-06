import { useRef, useState } from "react";
import {
  BOTONES_RATON,
  KEYSTROKES_COMMAND_ID,
  KEYSTROKES_MAX_STEPS,
  KEYSTROKE_PLACEHOLDERS,
  KEY_TABLE,
  KeystrokesConfigSchema,
  blockedReason,
  keystrokesToParams,
  type BotonRaton,
  type KeystrokeStep,
  type KeystrokesConfig,
  type Modificador,
} from "@streamtok/shared";
import { captureWindow, useKeystrokes } from "../lib/use-keystrokes";
import { toast } from "../lib/toast";
import type { SidecarClient } from "../lib/ws-client";

const ACCENT = "#E23A57";

type Tab = "teclado" | "numerico" | "raton";

const k = (code: string) => code;
const ROWS_TECLADO: string[][] = [
  ["Escape", ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`), "Delete"],
  ["Backquote", ...Array.from({ length: 9 }, (_, i) => `Digit${i + 1}`), "Digit0", "Minus", "Equal", "Backspace"],
  ["Tab", ..."QWERTYUIOP".split("").map((c) => `Key${c}`), "BracketLeft", "BracketRight", "Backslash"],
  ["CapsLock", ..."ASDFGHJKL".split("").map((c) => `Key${c}`), "Semicolon", "Quote", "Enter"],
  ["ShiftLeft", ..."ZXCVBNM".split("").map((c) => `Key${c}`), "Comma", "Period", "Slash", "ShiftRight"],
  ["ControlLeft", "MetaLeft", "AltLeft", "Space", "AltRight", "ControlRight", "ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight"].map(k),
];
const ROWS_NUMERICO: string[][] = [
  ["PrintScreen", "ScrollLock", "NumLock", "NumpadDivide", "NumpadMultiply", "NumpadSubtract"],
  ["Insert", "Home", "PageUp", "Numpad7", "Numpad8", "Numpad9", "NumpadAdd"],
  ["Delete", "End", "PageDown", "Numpad4", "Numpad5", "Numpad6"],
  ["ArrowUp", "Numpad1", "Numpad2", "Numpad3", "NumpadEnter"],
  ["ArrowLeft", "ArrowDown", "ArrowRight", "Numpad0", "NumpadDecimal"],
];
const WIDE: Record<string, number> = { Backspace: 92, Tab: 64, Backslash: 64, CapsLock: 82, Enter: 92, ShiftLeft: 110, ShiftRight: 110, Space: 260, ControlLeft: 64, ControlRight: 64, AltLeft: 64, AltRight: 64, MetaLeft: 64 };

const RATON_LABEL: Record<BotonRaton, string> = {
  izquierdo: "Clic izquierdo",
  central: "Clic central",
  derecho: "Clic derecho",
  doble: "Doble clic",
  arriba: "Desplazar arriba",
  abajo: "Desplazar abajo",
  atras: "Botón atrás",
  adelante: "Botón adelante",
};

function stepLabel(s: KeystrokeStep): string {
  switch (s.tipo) {
    case "tecla":
      return KEY_TABLE[s.tecla]?.label ?? s.tecla;
    case "esperar":
      return `Esperar ${s.ms} ms`;
    case "texto":
      return `Texto: ${s.texto}`;
    case "raton":
      return RATON_LABEL[s.boton];
  }
}

/** Resumen de una línea de lo que pulsa la configuración (para la tarjeta del modal de Acción). */
export function keystrokesSummary(c: KeystrokesConfig): string {
  const first = c.pasos[0];
  const extra = c.pasos.length > 1 ? ` +${c.pasos.length - 1}` : "";
  return first ? `${stepLabel(first)}${extra}` : "—";
}

/**
 * Editor de pulsaciones (ADR 0030): teclado, teclado numérico y ratón; las pulsaciones se agregan a una secuencia
 * y las opciones dicen cuánto dura cada una, cuántas veces se repite y si solo vale con el juego al frente.
 */
export function KeystrokesEditor({
  client,
  initial,
  onSave,
  onClose,
}: {
  client: SidecarClient | null;
  initial: KeystrokesConfig;
  onSave: (c: KeystrokesConfig) => void;
  onClose: () => void;
}) {
  const [cfg, setCfg] = useState<KeystrokesConfig>(initial);
  const [tab, setTab] = useState<Tab>("teclado");
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragFrom = useRef<number | null>(null);
  const keys = useKeystrokes(client);

  const set = (patch: Partial<KeystrokesConfig>) => setCfg((c) => ({ ...c, ...patch }));
  const setPasos = (pasos: KeystrokeStep[]) => set({ pasos });

  function add(step: KeystrokeStep) {
    if (cfg.pasos.length >= KEYSTROKES_MAX_STEPS) {
      setError(`Máximo ${KEYSTROKES_MAX_STEPS} pasos por secuencia.`);
      return;
    }
    setError(null);
    setPasos([...cfg.pasos, step]);
  }
  const update = (i: number, step: KeystrokeStep) => setPasos(cfg.pasos.map((s, j) => (j === i ? step : s)));
  const remove = (i: number) => setPasos(cfg.pasos.filter((_, j) => j !== i));
  function move(from: number, to: number) {
    if (from === to) return;
    const next = [...cfg.pasos];
    const [s] = next.splice(from, 1);
    next.splice(to, 0, s);
    setPasos(next);
  }

  /** Manda la configuración al sidecar por el mismo camino que una Acción y avisa el resultado al instante. */
  async function run(config: KeystrokesConfig, okMessage: string) {
    if (!client) return;
    try {
      const resp = await client.sendManualCommand({ action: KEYSTROKES_COMMAND_ID, params: keystrokesToParams(config) });
      if (resp.kind === "error") toast.error(resp.message);
      else if (!resp.ack.ok) toast.error(resp.ack.error ?? "No se pudieron enviar las teclas.");
      else toast.success(okMessage);
    } catch (err) {
      toast.error((err as Error).message);
    }
  }
  const testStep = (i: number) => void run({ ...cfg, pasos: [cfg.pasos[i]], repetir: 1, ventana: "" }, "Teclas enviadas");
  function testAll() {
    const valid = validate();
    if (!valid) return;
    toast.info("Pasa al juego: las teclas se envían en 3 segundos.");
    setTimeout(() => void run(valid, "Teclas enviadas"), 3000);
  }

  function validate(): KeystrokesConfig | null {
    const parsed = KeystrokesConfigSchema.safeParse(cfg);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Configuración inválida.");
      return null;
    }
    const blocked = blockedReason(parsed.data);
    if (blocked) {
      setError(blocked);
      return null;
    }
    setError(null);
    return parsed.data;
  }
  function save() {
    const v = validate();
    if (v) onSave(v);
  }

  function pickWindow() {
    if (!client) return;
    setCapturing(true);
    toast.info("Pasa al juego: en 3 segundos se guarda la ventana que esté al frente.");
    captureWindow(client, (title) => {
      setCapturing(false);
      if (title) set({ ventana: title });
      else toast.warning("No se pudo leer la ventana activa.");
    });
  }

  const num = (v: string, min: number, max: number, fallback: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };

  return (
    <div style={overlay}>
      <div style={card}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Configuración de pulsaciones</h2>
          <button type="button" onClick={onClose} style={iconBtn} title="Cerrar sin guardar">
            ✕
          </button>
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          {(["teclado", "numerico", "raton"] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} style={tab === t ? tabOn : tabOff}>
              {t === "teclado" ? "Teclado" : t === "numerico" ? "Teclado numérico" : "Ratón"}
            </button>
          ))}
        </div>

        {tab !== "raton" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 4, overflowX: "auto", paddingBottom: 4 }}>
            {(tab === "teclado" ? ROWS_TECLADO : ROWS_NUMERICO).map((row, ri) => (
              <div key={ri} style={{ display: "flex", gap: 4 }}>
                {row.map((code) => {
                  const blocked = code === "MetaLeft";
                  return (
                    <button
                      key={code}
                      type="button"
                      disabled={blocked}
                      title={blocked ? "Por seguridad la tecla Windows no se puede simular" : KEY_TABLE[code]?.label}
                      onClick={() => add({ tipo: "tecla", tecla: code, mod: "ninguno" })}
                      style={{ ...keyBtn, minWidth: WIDE[code] ?? 38, opacity: blocked ? 0.35 : 1, cursor: blocked ? "not-allowed" : "pointer" }}
                    >
                      {KEY_TABLE[code]?.label ?? code}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {BOTONES_RATON.map((b) => (
                <button key={b} type="button" onClick={() => add({ tipo: "raton", boton: b })} style={{ ...keyBtn, padding: "8px 12px" }}>
                  {RATON_LABEL[b]}
                </button>
              ))}
            </div>
            <span style={hint}>Los clics van donde esté tu cursor en ese momento. No mueven el ratón.</span>
          </div>
        )}

        {/* Opciones */}
        <div style={panel}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
            <Field label="Repetir (×)" value={cfg.repetir} onChange={(v) => set({ repetir: num(v, 1, 1000, 1) })} />
            <Field label="Duración de la pulsación (ms)" value={cfg.duracionMs} onChange={(v) => set({ duracionMs: num(v, 10, 5000, 100) })} />
            <Field label="Pausa entre repeticiones (ms)" value={cfg.pausaMs} onChange={(v) => set({ pausaMs: num(v, 0, 10000, 50) })} />
            <Field label="Máximo en cola" value={cfg.maxCola} onChange={(v) => set({ maxCola: num(v, 1, 1000, 300) })} />
          </div>
          <span style={hint}>Menos de ~30 ms puede perderse en juegos a 60 fps. Las teclas salen una a la vez, no todas juntas.</span>
          <Check checked={cfg.enCola} onChange={(v) => set({ enCola: v })} label="Añadir a la cola" hint="Si ya hay teclas saliendo, esta ejecución espera su turno. Apagado: se descarta si es igual a una en curso." />
          <Check checked={cfg.compatibilidad} onChange={(v) => set({ compatibilidad: v })} label="Modo de compatibilidad con juegos" hint="Envía las teclas como un teclado físico (scancodes). Apágalo solo si un programa no las recibe." />
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <label style={labelStyle}>Solo si está al frente (parte del título de la ventana)</label>
            <div style={{ display: "flex", gap: 6 }}>
              <input value={cfg.ventana} onChange={(e) => set({ ventana: e.target.value })} placeholder="Ej.: Grand Theft Auto V (vacío = siempre)" style={{ ...input, flex: 1 }} />
              <button type="button" onClick={pickWindow} disabled={capturing} style={ghostBtn}>
                {capturing ? "Esperando…" : "Elegir ventana (3 s)"}
              </button>
            </div>
          </div>
          {!keys.available && <div style={{ ...banner, borderColor: ACCENT }}>Las teclas simuladas solo funcionan en Windows. En este equipo no se enviarán.</div>}
          <div style={banner}>
            Si el juego corre como administrador, abre StreamTok también como administrador, o Windows ignorará las teclas. Algunos juegos con anti-trampas pueden sancionar el uso de teclas simuladas.
          </div>
        </div>

        {/* Secuencia */}
        <div style={panel}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 12.5, fontWeight: 700 }}>
              Secuencia <span style={{ color: "#9A9CA5", fontWeight: 500 }}>({cfg.pasos.length}/{KEYSTROKES_MAX_STEPS})</span>
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" style={ghostBtn} onClick={() => add({ tipo: "esperar", ms: 500 })}>+ Esperar</button>
              <button type="button" style={ghostBtn} onClick={() => add({ tipo: "texto", texto: "{nombre}", enter: true })}>+ Añadir texto</button>
              <button type="button" style={ghostBtn} onClick={() => setPasos([])}>Borrar todo</button>
            </div>
          </div>
          {cfg.pasos.length === 0 && <span style={hint}>Toca una tecla o un botón del ratón para agregarlo.</span>}
          {cfg.pasos.map((s, i) => (
            <div
              key={i}
              draggable
              onDragStart={() => (dragFrom.current = i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragFrom.current !== null) move(dragFrom.current, i);
                dragFrom.current = null;
              }}
              style={stepRow}
            >
              <span style={{ cursor: "grab", color: "#6A6C75" }} title="Arrastra para reordenar">⋮⋮</span>
              {s.tipo === "esperar" ? (
                <input type="number" min={0} max={60000} value={s.ms} onChange={(e) => update(i, { tipo: "esperar", ms: num(e.target.value, 0, 60000, 0) })} style={{ ...input, width: 90 }} />
              ) : s.tipo === "texto" ? (
                <>
                  <input value={s.texto} maxLength={200} onChange={(e) => update(i, { ...s, texto: e.target.value || " " })} style={{ ...input, flex: 1 }} />
                  <label style={{ fontSize: 11, display: "flex", gap: 4, alignItems: "center", color: "#C4C5CC" }}>
                    <input type="checkbox" checked={s.enter} onChange={(e) => update(i, { ...s, enter: e.target.checked })} /> Enter
                  </label>
                </>
              ) : (
                <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600 }}>{stepLabel(s)}</span>
              )}
              {s.tipo === "esperar" && <span style={{ flex: 1, fontSize: 12, color: "#9A9CA5" }}>ms de espera</span>}
              {s.tipo === "tecla" && (
                <select value={s.mod} onChange={(e) => update(i, { ...s, mod: e.target.value as Modificador })} style={{ ...input, width: 110 }}>
                  <option value="ninguno">Sin modificador</option>
                  <option value="shift">+ Shift</option>
                  <option value="ctrl">+ Ctrl</option>
                  <option value="alt">+ Alt</option>
                </select>
              )}
              <button type="button" style={iconBtn} title="Probar este paso (va a la ventana que tengas al frente)" onClick={() => testStep(i)}>▶</button>
              <button type="button" style={iconBtn} title="Quitar" onClick={() => remove(i)}>🗑</button>
            </div>
          ))}
          <span style={hint}>Marcadores en el texto: {KEYSTROKE_PLACEHOLDERS.join("  ")}</span>
        </div>

        {error && <div style={{ color: "#F4A5B4", fontSize: 12 }}>{error}</div>}

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" style={primaryBtn} onClick={save}>Guardar</button>
          <button type="button" style={ghostBtn} onClick={onClose}>Descartar</button>
          <button type="button" style={ghostBtn} onClick={testAll}>Probar en 3 s</button>
          <span style={{ flex: 1 }} />
          <button type="button" style={{ ...ghostBtn, borderColor: ACCENT, color: "#F4A5B4" }} onClick={keys.stop} title="Vacía la cola y suelta todas las teclas">
            ⏹ Detener teclas{keys.pending > 0 ? ` (${keys.pending})` : ""}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: number; onChange: (v: string) => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <label style={labelStyle}>{label}</label>
      <input type="number" value={value} onChange={(e) => onChange(e.target.value)} style={input} />
    </div>
  );
}

function Check({ checked, onChange, label, hint: h }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ marginTop: 2 }} />
      <span style={{ display: "flex", flexDirection: "column" }}>
        <span style={{ fontSize: 12.5, fontWeight: 600 }}>{label}</span>
        <span style={hint}>{h}</span>
      </span>
    </label>
  );
}

// Por encima del modal de Acción (100) y por debajo de los avisos (2000).
const overlay: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(14, 15, 18, 0.72)", display: "flex", alignItems: "flex-start", justifyContent: "center", zIndex: 150, padding: 24, overflowY: "auto" };
const card: React.CSSProperties = { width: 760, maxWidth: "100%", background: "#16171C", border: "1px solid #2A2C33", borderRadius: 14, padding: 20, display: "flex", flexDirection: "column", gap: 14, color: "#F4F4F5" };
const panel: React.CSSProperties = { padding: 14, background: "#0E0F12", border: "1px solid #2A2C33", borderRadius: 10, display: "flex", flexDirection: "column", gap: 10 };
const input: React.CSSProperties = { background: "#16171C", border: "1px solid #2A2C33", borderRadius: 8, color: "#F4F4F5", padding: "7px 10px", fontSize: 12.5, minWidth: 0 };
const labelStyle: React.CSSProperties = { fontSize: 10.5, color: "#9A9CA5" };
const hint: React.CSSProperties = { fontSize: 11, color: "#7C7E88" };
const banner: React.CSSProperties = { fontSize: 11.5, color: "#F5A524", background: "#2A2112", border: "1px solid #6B4E12", borderRadius: 8, padding: "8px 10px" };
const keyBtn: React.CSSProperties = { height: 36, padding: "0 6px", background: "#1E2027", border: "1px solid #2A2C33", borderRadius: 7, color: "#F4F4F5", fontSize: 11.5, fontWeight: 600, cursor: "pointer" };
const tabOn: React.CSSProperties = { padding: "7px 14px", borderRadius: 8, border: `1px solid ${ACCENT}`, background: "#2A1416", color: "#F4F4F5", fontSize: 12.5, fontWeight: 700, cursor: "pointer" };
const tabOff: React.CSSProperties = { ...tabOn, border: "1px solid #2A2C33", background: "#1E2027", color: "#C4C5CC", fontWeight: 600 };
const stepRow: React.CSSProperties = { display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", background: "#16171C", border: "1px solid #2A2C33", borderRadius: 8 };
const iconBtn: React.CSSProperties = { background: "none", border: "1px solid #2A2C33", borderRadius: 7, color: "#C4C5CC", padding: "4px 8px", cursor: "pointer", fontSize: 12 };
const ghostBtn: React.CSSProperties = { background: "#1E2027", border: "1px solid #2A2C33", borderRadius: 8, color: "#F4F4F5", padding: "8px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" };
const primaryBtn: React.CSSProperties = { background: ACCENT, border: "none", borderRadius: 8, color: "#FFFFFF", padding: "8px 18px", fontSize: 12.5, fontWeight: 700, cursor: "pointer" };
