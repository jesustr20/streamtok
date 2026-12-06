import { SearchSelect } from "./SearchSelect";
import { Fragment, useState } from "react";
import { useUnsavedGuard } from "../lib/unsaved-guard";
import {
  APP_COMMANDS,
  AUDIO_COMMAND_ID,
  KEYSTROKES_COMMAND_ID,
  defaultKeystrokesConfig,
  keystrokesToParams,
  parseKeystrokesParams,
  type KeystrokesConfig,
  MEDIA_COMMAND_ID,
  MediaShowParamsSchema,
  type MediaShowParams,
  AudioPlayParamsSchema,
  type AudioPlayParams,
  isAppCommand,
  type Accion,
  type AccionMedia,
  type ModAction,
  type ModHelloPayload,
} from "@streamtok/shared";
import { getCategoryIcon, TimerIcon, TrophyIcon } from "../lib/categoryIcons";
import type { SidecarClient } from "../lib/ws-client";
import { KeystrokesEditor, keystrokesSummary } from "./KeystrokesEditor";
import { PlayAudioPanel } from "./PlayAudioPanel";
import { PlayMediaPanel } from "./PlayMediaPanel";
import {
  defaultParamValues,
  ParamEditor,
  sanitizeParamValues,
  type ParamValues,
} from "./ParamEditor";

type ComandoDraft = {
  key: string;
  /** "mod": comando del juego; "app": acción de Timer/Wins (la ejecuta la app, no el mod). */
  kind: "mod" | "app";
  modActionId: string;
  params: ParamValues;
};

const ACCENT = "#E23A57";

const GENERALES = [
  "Comandos Minecraft",
  "Mostrar Alerta",
  "Animaciones",
  "Read Text (TTS)",
  "Streamer.bot Action",
  "Comandos WebHook",
  "Conexión RCON",
  "Conexión OBS",
];

function newId(): string {
  return crypto.randomUUID();
}

function toParamValues(params: Record<string, unknown>): ParamValues {
  const out: ParamValues = {};
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === "number" || typeof v === "string" || typeof v === "boolean") out[k] = v;
  }
  return out;
}

/** Quita los parámetros que el mod ya no define (p. ej. un `enabled` viejo
 * guardado antes de actualizar el mod); si no, el sidecar los descarta igual. */
function onlyKnownParams(params: ParamValues, action: ModAction | undefined): ParamValues {
  if (!action) return params;
  const known = new Set(action.params.map((p) => p.name));
  return Object.fromEntries(Object.entries(params).filter(([k]) => known.has(k)));
}

function emptyMedia(): AccionMedia {
  return { animacion: false, imagen: false, sonido: false, video: false };
}

/**
 * Modal "Nueva Acción" / "Editar Acción" (ModNuevaAccion.dc.html). La lista de
 * comandos reutiliza `ParamEditor` real y "¿Repetir con combo de regalos?" se
 * guarda en la Accion; el resto ("¿Qué deseas realizar?" —que además controla
 * el bloque de ejemplo—, el bloque "Comando General" y "Configuraciones
 * adicionales") es estructura visual sin backend de acciones generales todavía.
 */
export function AccionModal({
  catalog,
  client,
  initial,
  ambito,
  onSave,
  onClose,
}: {
  catalog: ModHelloPayload | null;
  client: SidecarClient | null;
  initial: Accion | null;
  /** `stickers`: la acción se crea en el panel «Stickers y emotes» y no aparece en Juegos (ADR 0023). */
  ambito?: "stickers";
  onSave: (accion: Accion) => void;
  onClose: () => void;
}) {
  const [nombre, setNombre] = useState(initial?.nombre ?? "");
  const [comandos, setComandos] = useState<ComandoDraft[]>(
    initial?.comandos
      .filter((c) => c.modActionId !== AUDIO_COMMAND_ID && c.modActionId !== MEDIA_COMMAND_ID && c.modActionId !== KEYSTROKES_COMMAND_ID) // Play Audio y Mostrar medios tienen su propio panel
      .map((c) => ({
      key: newId(),
      kind: isAppCommand(c.modActionId) ? ("app" as const) : ("mod" as const),
      modActionId: c.modActionId,
      params: toParamValues(c.params),
    })) ?? [],
  );
  const [generales, setGenerales] = useState<Record<string, boolean>>({});
  // Play Audio (ADR 0019): un comando interno `app.audio.play` con su panel propio.
  const initialAudio = initial?.comandos.find((c) => c.modActionId === AUDIO_COMMAND_ID);
  const [audioOn, setAudioOn] = useState(!!initialAudio);
  const [audio, setAudio] = useState<AudioPlayParams>(
    () =>
      AudioPlayParamsSchema.safeParse(initialAudio?.params ?? {}).data ??
      ({ file: "", volume: 50, oneShot: false, skip: false, queue: false } as AudioPlayParams),
  );
  // Mostrar IMG / GIF / VIDEO (ADR 0022): un comando interno `app.media.show` con su panel propio.
  const initialMedia = initial?.comandos.find((c) => c.modActionId === MEDIA_COMMAND_ID);
  const [mediaOn, setMediaOn] = useState(!!initialMedia);
  const [media, setMedia] = useState<MediaShowParams>(
    () =>
      MediaShowParamsSchema.safeParse(initialMedia?.params ?? {}).data ??
      ({ source: "local", file: "", url: "", screen: 1, sizePct: 50, durationSec: 0, volume: 50 } as MediaShowParams),
  );
  // Simular Keystrokes (ADR 0030): un comando interno `app.keystrokes.send` con su editor propio.
  const initialKeys = initial?.comandos.find((c) => c.modActionId === KEYSTROKES_COMMAND_ID);
  const [keysOn, setKeysOn] = useState(!!initialKeys);
  const [keys, setKeys] = useState<KeystrokesConfig>(() => {
    const p = initialKeys ? parseKeystrokesParams(initialKeys.params) : null;
    return p && p.ok ? p.config : defaultKeystrokesConfig();
  });
  const [keysEditor, setKeysEditor] = useState(false);
  const [repetirConCombo, setRepetirConCombo] = useState(initial?.repetirConComboDeRegalos ?? false);
  // Cooldowns en segundos (ADR 0010). Como texto para poder borrar el campo mientras se escribe.
  const [cooldownGlobal, setCooldownGlobal] = useState(String(initial?.cooldownGlobalSeg ?? 0));
  const [cooldownUsuario, setCooldownUsuario] = useState(String(initial?.cooldownUsuarioSeg ?? 0));
  const [error, setError] = useState<string | null>(null);

  // Solo los comandos del mod. Los de Timer/Wins (ADR 0011) van en su propio bloque.
  const actions = catalog?.actions ?? [];
  const [extraOn, setExtraOn] = useState(() => comandos.some((c) => c.kind === "app"));
  const modComandos = comandos.filter((c) => c.kind === "mod");
  const appComandos = comandos.filter((c) => c.kind === "app");

  function toggleGeneral(label: string) {
    setGenerales((prev) => ({ ...prev, [label]: !prev[label] }));
  }

  function addComando() {
    setComandos((prev) => [...prev, { key: newId(), kind: "mod", modActionId: "", params: {} }]);
  }

  function addAppComando() {
    setComandos((prev) => [...prev, { key: newId(), kind: "app", modActionId: "", params: {} }]);
  }

  /** Marcar/desmarcar "Timer y Wins". Al desmarcar se quitan sus acciones. */
  function toggleExtra() {
    if (extraOn) {
      setComandos((prev) => prev.filter((c) => c.kind !== "app"));
      setExtraOn(false);
    } else {
      setExtraOn(true);
      if (!comandos.some((c) => c.kind === "app")) addAppComando();
    }
  }

  function selectAppAction(key: string, id: string) {
    const action = APP_COMMANDS.find((a) => a.id === id);
    patchComando(key, { modActionId: id, params: action ? defaultParamValues(action.params) : {} });
  }

  function patchComando(key: string, patch: Partial<ComandoDraft>) {
    setComandos((prev) => prev.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  }

  function removeComando(key: string) {
    setComandos((prev) => prev.filter((c) => c.key !== key));
  }

  function selectAction(key: string, modActionId: string) {
    const action = actions.find((a) => a.id === modActionId);
    patchComando(key, {
      modActionId,
      params: action ? defaultParamValues(action.params) : {},
    });
  }

  function submit() {
    const name = nombre.trim();
    if (!name) {
      setError("El nombre es obligatorio.");
      return;
    }

    if (audioOn && !audio.file) {
      setError("Elige un audio para Play Audio (o desmárcalo).");
      return;
    }

    if (mediaOn && !(media.source === "web" ? media.url : media.file)) {
      setError("Elige un archivo o una URL para Mostrar IMG / GIF / VIDEO (o desmárcalo).");
      return;
    }

    const validComandos = comandos
      .filter((c) => c.modActionId !== "")
      .map((c) => {
        if (c.kind === "app") {
          const def = APP_COMMANDS.find((a) => a.id === c.modActionId);
          // Lo que falte o esté vacío vuelve al valor por defecto del comando.
          const params = onlyKnownParams({ ...defaultParamValues(def?.params ?? []), ...sanitizeParamValues(c.params) }, def);
          return { modActionId: c.modActionId, params };
        }
        return {
          modActionId: c.modActionId,
          params: onlyKnownParams(sanitizeParamValues(c.params), actions.find((a) => a.id === c.modActionId)),
        };
      });
    if (audioOn) validComandos.push({ modActionId: AUDIO_COMMAND_ID, params: { ...audio } });
    if (keysOn) validComandos.push({ modActionId: KEYSTROKES_COMMAND_ID, params: keystrokesToParams(keys) });
    if (mediaOn) validComandos.push({ modActionId: MEDIA_COMMAND_ID, params: { ...media } });

    onSave({
      id: initial?.id ?? newId(),
      nombre: name,
      descripcion: initial?.descripcion ?? "",
      duracionSeg: initial?.duracionSeg ?? 0,
      puntos: initial?.puntos ?? 0,
      pantalla: initial?.pantalla ?? null,
      media: initial?.media ?? emptyMedia(),
      comandos: validComandos,
      repetirConComboDeRegalos: repetirConCombo,
      cooldownGlobalSeg: parseSeconds(cooldownGlobal),
      cooldownUsuarioSeg: parseSeconds(cooldownUsuario),
      ...(initial?.ambito ?? ambito ? { ambito: initial?.ambito ?? ambito } : {}),
    });
  }

  // Aviso de cambios sin guardar al cerrar (✕ o Descartar). La clave de cada comando es
  // aleatoria y no cuenta como cambio.
  const { requestClose, dialog } = useUnsavedGuard(
    {
      nombre,
      comandos: comandos.map(({ key: _key, ...rest }) => rest),
      generales,
      audioOn,
      audio,
      mediaOn,
      media,
      keysOn,
      keys,
      extraOn,
      repetirConCombo,
      cooldownGlobal,
      cooldownUsuario,
    },
    onClose,
    submit,
  );

  return (
    <div style={overlayStyle}>
      {dialog}
      {keysEditor && (
        <KeystrokesEditor
          client={client}
          initial={keys}
          onSave={(c) => {
            setKeys(c);
            setKeysEditor(false);
          }}
          onClose={() => setKeysEditor(false)}
        />
      )}
      <div style={cardStyle}>
        <span style={eyebrowStyle}>MODAL · ABIERTO DESDE GTA V CHAOS MOD</span>
        <div style={titleRowStyle}>
          <h2 style={titleStyle}>{initial ? "Editar Acción" : "Nueva Acción"}</h2>
          <button type="button" onClick={requestClose} style={closeButtonStyle}>
            ✕
          </button>
        </div>

        <input
          type="text"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder="Nombre de la acción"
          autoFocus
          style={{
            height: 42,
            background: "#0E0F12",
            border: "1px solid #2A2C33",
            borderRadius: 9,
            color: "#F4F4F5",
            padding: "0 14px",
            fontSize: 13,
            outline: "none",
            fontFamily: "'Manrope', sans-serif",
            boxSizing: "border-box",
          }}
        />

        {/* ¿Qué deseas realizar? */}
        <div style={{ border: "1px solid #2A2C33", borderRadius: 10, overflow: "hidden" }}>
          <div
            style={{
              padding: "12px 14px",
              background: "#0E0F12",
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            » ¿Qué deseas realizar?
          </div>
          {GENERALES.map((g) => (
            <Fragment key={g}>
              <CheckRow label={g} checked={generales[g] === true} onClick={() => toggleGeneral(g)} />
              {g === "Animaciones" && (
                <>
                  <CheckRow
                    label="Simular Keystrokes"
                    hint="Pulsa teclas, escribe texto o hace clics en tu PC (solo Windows)"
                    checked={keysOn}
                    onClick={() => setKeysOn((v) => !v)}
                  />
                  {keysOn && (
                    <div style={{ padding: "4px 14px 12px 40px", display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <div style={chipStyle}>
                          Tecla: <b>{keystrokesSummary(keys)}</b>
                        </div>
                        <div style={chipStyle}>{keys.duracionMs} ms</div>
                        {keys.repetir > 1 && <div style={chipStyle}>×{keys.repetir}</div>}
                        {keys.ventana && <div style={chipStyle}>Solo en: {keys.ventana}</div>}
                      </div>
                      <button
                        type="button"
                        onClick={() => setKeysEditor(true)}
                        style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, fontSize: 11.5, color: "#5B7CFA", fontWeight: 700, cursor: "pointer" }}
                      >
                        ↗ Expandir Editor
                      </button>
                    </div>
                  )}
                </>
              )}
              {g === "Comandos Minecraft" && (
                <>
                  <CheckRow
                    label="Mostrar IMG / GIF / VIDEO"
                    hint="Muestra una imagen, GIF o video en una pantalla del overlay"
                    checked={mediaOn}
                    onClick={() => setMediaOn((v) => !v)}
                  />
                  {mediaOn && <PlayMediaPanel client={client} value={media} onChange={setMedia} />}
                  <CheckRow
                    label="Play Audio"
                    hint="Reproduce un sonido (suena en la app)"
                    checked={audioOn}
                    onClick={() => setAudioOn((v) => !v)}
                  />
                  {audioOn && <PlayAudioPanel client={client} value={audio} onChange={setAudio} />}
                </>
              )}
            </Fragment>
          ))}
          <CheckRow
            label="Timer y Wins (overlays)"
            hint="Suma o resta tiempo, suma o quita wins"
            checked={extraOn}
            onClick={toggleExtra}
          />
          {extraOn && (
            <div
              style={{
                padding: "4px 14px 12px 40px",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              {appComandos.map((c) => {
                const def = APP_COMMANDS.find((a) => a.id === c.modActionId);
                return (
                  <div key={c.key} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <AppCommandPicker value={c.modActionId} onSelect={(id) => selectAppAction(c.key, id)} />
                      </div>
                      <button
                        type="button"
                        title="Quitar"
                        onClick={() => removeComando(c.key)}
                        style={closeCommandStyle}
                      >
                        ✕
                      </button>
                    </div>
                    {def && (
                      <AppAmount
                        key={`${c.key}-${def.id}`}
                        action={def}
                        values={c.params}
                        onChange={(v) => patchComando(c.key, { params: v })}
                      />
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={addAppComando}
                style={{
                  color: "#34D399",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  padding: 0,
                  alignSelf: "flex-start",
                  fontSize: 11.5,
                  fontWeight: 700,
                }}
              >
                + otra
              </button>
            </div>
          )}
        </div>

        {/* Commands */}
        <div
          style={{
            padding: 14,
            background: "#0E0F12",
            border: "1px solid #2A2C33",
            borderRadius: 10,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#C4C5CC" }}>
              Commands {modComandos.length}/10 · GTA V Chaos Mod
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11, color: "#9A9CA5" }}>Delay #1:</span>
              <div
                style={{
                  width: 50,
                  height: 26,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "#17181D",
                  border: "1px solid #2A2C33",
                  borderRadius: 6,
                  fontSize: 11,
                }}
              >
                0ms
              </div>
            </div>
          </div>

          {actions.length === 0 && (
            <div style={{ fontSize: 12, color: "#5B5D66" }}>
              Sin catálogo del mod: no hay comandos para elegir. Conecta el mod a ws://localhost:7331.
            </div>
          )}

          {modComandos.map((c, i) => {
            const action = actions.find((a) => a.id === c.modActionId);
            return (
              <div
                key={c.key}
                style={{
                  padding: 12,
                  background: "#17181D",
                  border: "1px solid #2A2C33",
                  borderRadius: 9,
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700 }}>Command #{i + 1}</span>
                  <button type="button" onClick={() => removeComando(c.key)} style={closeCommandStyle}>
                    ✕
                  </button>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                  <label style={{ fontSize: 10.5, color: "#9A9CA5" }}>Comando del mod</label>
                  <CommandPicker
                    value={c.modActionId}
                    actions={actions}
                    onSelect={(id) => selectAction(c.key, id)}
                  />
                </div>

                {action && action.params.length > 0 && (
                  <ParamEditor
                    key={`${c.key}-${action.id}`}
                    params={action.params}
                    initialValues={c.params}
                    onChange={(v) => patchComando(c.key, { params: v })}
                  />
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={addComando}
            disabled={actions.length === 0}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              color: actions.length === 0 ? "#5B5D66" : "#34D399",
              background: "none",
              border: "none",
              cursor: actions.length === 0 ? "default" : "pointer",
              padding: 0,
              alignSelf: "flex-start",
            }}
          >
            <span style={{ fontSize: 13 }}>+</span>
            <span style={{ fontSize: 11.5, fontWeight: 700 }}>Add command</span>
          </button>
        </div>

        {/* Configuraciones adicionales */}
        <div
          style={{
            padding: 14,
            background: "#0E0F12",
            border: "1px solid #2A2C33",
            borderRadius: 10,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: "#C4C5CC" }}>
            Configuraciones adicionales
          </span>
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 5 }}>
              <label style={{ fontSize: 10.5, color: "#9A9CA5" }}>Cola de alertas</label>
              <select style={additionalSelectStyle}>
                <option>Screen 1</option>
                <option>Screen 2</option>
              </select>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 5 }}>
              <label style={{ fontSize: 10.5, color: "#9A9CA5" }}>Cola de animaciones</label>
              <select style={additionalSelectStyle}>
                <option>Screen 1</option>
                <option>Screen 2</option>
              </select>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 5, maxWidth: 160 }}>
            <label style={{ fontSize: 10.5, color: "#9A9CA5" }}>Retraso de la acción</label>
            <div
              style={{
                height: 32,
                display: "flex",
                alignItems: "center",
                padding: "0 10px",
                background: "#17181D",
                border: "1px solid #2A2C33",
                borderRadius: 7,
                fontSize: 12,
              }}
            >
              0 seg
            </div>
          </div>
          <div style={{ display: "flex", gap: 10 }}>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 5 }}>
              <label style={{ fontSize: 10.5, color: "#9A9CA5" }}>Cooldown global</label>
              <div style={secondsFieldStyle}>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={cooldownGlobal}
                  onChange={(e) => setCooldownGlobal(e.target.value)}
                  style={secondsInputStyle}
                  aria-label="Cooldown global en segundos"
                />
                <span style={{ fontSize: 11, color: "#5B5D66" }}>seg</span>
              </div>
            </div>
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 5 }}>
              <label style={{ fontSize: 10.5, color: "#9A9CA5" }}>Cooldown por usuario</label>
              <div style={secondsFieldStyle}>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={cooldownUsuario}
                  onChange={(e) => setCooldownUsuario(e.target.value)}
                  style={secondsInputStyle}
                  aria-label="Cooldown por usuario en segundos"
                />
                <span style={{ fontSize: 11, color: "#5B5D66" }}>seg</span>
              </div>
            </div>
          </div>
          <p style={{ margin: 0, fontSize: 10.5, color: "#5B5D66", lineHeight: 1.5 }}>
            Después de ejecutarse, la acción queda bloqueada: el global para todo el chat y el de
            usuario solo para quien la usó. Lo que llegue durante el bloqueo no se ejecuta. 0 = sin
            cooldown.
          </p>
          <button
            type="button"
            onClick={() => setRepetirConCombo((v) => !v)}
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: 8,
              background: "none",
              border: "none",
              padding: 0,
              cursor: "pointer",
              textAlign: "left",
              color: "#F4F4F5",
            }}
          >
            <div
              style={{
                width: 16,
                height: 16,
                borderRadius: 4,
                border: `1px solid ${repetirConCombo ? ACCENT : "#2A2C33"}`,
                background: repetirConCombo ? ACCENT : "transparent",
                flexShrink: 0,
                marginTop: 1,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {repetirConCombo && (
                <span style={{ fontSize: 9, color: "#FFFFFF", lineHeight: 1 }}>✓</span>
              )}
            </div>
            <div>
              <div style={{ fontSize: 12, fontWeight: 600 }}>¿Repetir con combo de regalos?</div>
              <div style={{ fontSize: 10.5, color: "#5B5D66" }}>
                Se ejecuta por cada regalo enviado, no solo una vez.
              </div>
            </div>
          </button>
          <p style={{ margin: 0, fontSize: 10.5, color: "#5B5D66", lineHeight: 1.5 }}>
            Recuerda: para que esta acción sea visible en tu stream, la pantalla elegida arriba debe
            estar pegada como fuente "Link" en TikTok LIVE Studio u OBS.
          </p>
        </div>

        {error && (
          <div
            style={{
              padding: "8px 10px",
              background: "#2A1416",
              border: "1px solid #E23A57",
              borderRadius: 8,
              color: "#F4A5B4",
              fontSize: 12,
            }}
          >
            {error}
          </div>
        )}

        <div style={footerStyle}>
          <button type="button" onClick={requestClose} style={ghostButtonStyle}>
            Descartar
          </button>
          <button type="button" onClick={submit} style={primaryButtonStyle}>
            ✓ Aplicar
          </button>
        </div>
      </div>
    </div>
  );
}

/** Fila con casilla de "¿Qué deseas realizar?". */
function CheckRow({
  label,
  hint,
  checked,
  onClick,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "10px 14px",
        border: "none",
        borderTop: "1px solid #1E2027",
        background: "none",
        width: "100%",
        cursor: "pointer",
        textAlign: "left",
        color: "#F4F4F5",
      }}
    >
      <div
        style={{
          width: 16,
          height: 16,
          borderRadius: 4,
          border: `1px solid ${checked ? ACCENT : "#2A2C33"}`,
          background: checked ? ACCENT : "transparent",
          flexShrink: 0,
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {checked && <span style={{ fontSize: 9, color: "#FFFFFF", lineHeight: 1 }}>✓</span>}
      </div>
      <span style={{ fontSize: 12.5 }}>{label}</span>
      {hint && <span style={{ fontSize: 11, color: "#9A9CA5" }}>· {hint}</span>}
    </button>
  );
}

function appIcon(icon: string) {
  return icon === "trophy" ? <TrophyIcon size={16} /> : <TimerIcon size={16} />;
}

/** Selector de acciones de Timer y Wins, con su ícono (reloj o copa). */
function AppCommandPicker({ value, onSelect }: { value: string; onSelect: (id: string) => void }) {
  const options = APP_COMMANDS.map((a) => ({ value: a.id, label: a.name, icon: appIcon(a.icon) }));
  return <SearchSelect value={value} options={options} onChange={onSelect} placeholder="Elegir qué hacer…" />;
}

/**
 * Los datos de una acción de Timer, Wins o Meta, compactos, como el "#:" de Interactive:
 * una lista (qué meta) y/o un número. Si suma o resta lo decide la opción elegida (p. ej.
 * "Wins: quitar" con 5 resta 5), no el signo del número.
 */
function AppAmount({
  action,
  values,
  onChange,
}: {
  action: ModAction;
  values: ParamValues;
  onChange: (v: ParamValues) => void;
}) {
  const pick = action.params.find((p) => p.type === "enum");
  const param = action.params.find((p) => p.type === "int");
  const [text, setText] = useState(() => String(values[param?.name ?? ""] ?? param?.default ?? ""));
  if (!param && !pick) return null; // iniciar, pausar, reiniciar…: no llevan datos
  // Solo "fijar conteo" puede llevar un número negativo; el resto son cantidades positivas.
  const allowNegative = action.id === "app.wins.set";
  const n = Number(text);
  const valid = /^-?\d+$/.test(text);
  const outOfRange = !!param && valid && ((param.min !== undefined && n < param.min) || (param.max !== undefined && n > param.max));
  const unit = action.id.startsWith("app.timer.") ? "seg" : "";

  function change(raw: string) {
    if (!param) return;
    const cleaned = allowNegative ? raw.replace(/(?!^-)[^\d]/g, "") : raw.replace(/\D/g, "");
    setText(cleaned);
    const num = Number(cleaned);
    const rest = { ...values };
    delete rest[param.name];
    onChange(/^-?\d+$/.test(cleaned) && Number.isFinite(num) ? { ...rest, [param.name]: num } : rest);
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
      {pick && (
        <select
          value={String(values[pick.name] ?? pick.default)}
          onChange={(e) => onChange({ ...values, [pick.name]: e.target.value })}
          style={{ height: 30, padding: "0 8px", background: "#0E0F12", border: "1px solid #2A2C33", borderRadius: 6, color: "#F4F4F5", fontSize: 12.5 }}
        >
          {(pick.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )}
      {param && (
        <>
          <span style={{ fontSize: 11.5, color: "#9A9CA5" }}>#:</span>
          <input
            type="text"
            inputMode="numeric"
            value={text}
            onChange={(e) => change(e.target.value)}
            title={outOfRange ? `Entre ${param.min} y ${param.max}` : undefined}
            style={{
              width: 90,
              height: 30,
              padding: "0 8px",
              background: "#0E0F12",
              border: `1px solid ${outOfRange || !valid ? ACCENT : "#2A2C33"}`,
              borderRadius: 6,
              color: "#F4F4F5",
              fontSize: 12.5,
              boxSizing: "border-box",
            }}
          />
          {unit && <span style={{ fontSize: 11, color: "#9A9CA5" }}>{unit}</span>}
        </>
      )}
    </div>
  );
}

function CommandPicker({
  value,
  actions,
  onSelect,
}: {
  value: string;
  actions: ModAction[];
  onSelect: (id: string) => void;
}) {
  const options = actions.map((a) => {
    const Icon = getCategoryIcon(a.category);
    return { value: a.id, label: a.name, icon: <Icon size={16} /> };
  });
  return <SearchSelect value={value} options={options} onChange={onSelect} placeholder="Seleccionar comando…" />;
}

const overlayStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(14, 15, 18, 0.61)",
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "center",
  zIndex: 100,
  padding: 40,
  overflowY: "auto",
};

const cardStyle: React.CSSProperties = {
  width: 560,
  maxWidth: "100%",
  background: "#17181D",
  border: "1px solid #2A2C33",
  borderRadius: 16,
  padding: 24,
  display: "flex",
  flexDirection: "column",
  gap: 16,
  boxShadow: "0 20px 60px #00000080",
  boxSizing: "border-box",
};

const eyebrowStyle: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  color: "#5B7CFA",
  letterSpacing: "0.06em",
};

const titleRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
};

const titleStyle: React.CSSProperties = {
  margin: 0,
  fontFamily: "'Space Grotesk', sans-serif",
  fontSize: 17,
  fontWeight: 700,
};

const closeButtonStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "#5B5D66",
  fontSize: 16,
  cursor: "pointer",
  padding: 0,
};

const closeCommandStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "#5B5D66",
  fontSize: 11,
  cursor: "pointer",
  padding: 0,
};






/** Segundos enteros >= 0; vacío o inválido = 0 (sin cooldown). */
function parseSeconds(raw: string): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const secondsFieldStyle: React.CSSProperties = {
  height: 32,
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "0 10px",
  background: "#17181D",
  border: "1px solid #2A2C33",
  borderRadius: 7,
};

const secondsInputStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  background: "none",
  border: "none",
  outline: "none",
  color: "#F4F4F5",
  fontSize: 12,
  fontFamily: "'Manrope', sans-serif",
};

const additionalSelectStyle: React.CSSProperties = {
  width: "100%",
  height: 32,
  padding: "0 10px",
  background: "#17181D",
  border: "1px solid #2A2C33",
  borderRadius: 7,
  color: "#F4F4F5",
  fontSize: 12,
  outline: "none",
  fontFamily: "'Manrope', sans-serif",
  boxSizing: "border-box",
};

const chipStyle: React.CSSProperties = {
  padding: "5px 10px",
  background: "#17181D",
  border: "1px solid #2A2C33",
  borderRadius: 6,
  fontSize: 11,
};

const footerStyle: React.CSSProperties = {
  display: "flex",
  gap: 10,
  justifyContent: "flex-end",
};

const primaryButtonStyle: React.CSSProperties = {
  padding: "0 18px",
  height: 40,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: ACCENT,
  border: "none",
  borderRadius: 9,
  color: "#FFFFFF",
  fontSize: 12.5,
  fontWeight: 700,
  cursor: "pointer",
};

const ghostButtonStyle: React.CSSProperties = {
  padding: "0 18px",
  height: 40,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "transparent",
  border: "1px solid #2A2C33",
  borderRadius: 9,
  color: "#C4C5CC",
  fontSize: 12.5,
  fontWeight: 700,
  cursor: "pointer",
};
