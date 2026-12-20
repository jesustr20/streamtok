import {
  RETO_METRICS,
  RetoConfigSchema,
  localDayKey,
  retoDayRows,
  retoRemainingText,
  retoStatus,
  retoTopDonors,
  retoPage,
  type Reto,
  type RetoConfig,
  type RetoDay,
  type RetoStatus,
} from "@streamtok/shared";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { toast } from "../lib/toast";
import { useRetos } from "../lib/use-retos";
import { useTestRunner } from "../lib/use-test-runner";
import { useUnsavedGuard } from "../lib/unsaved-guard";
import type { SidecarClient } from "../lib/ws-client";
import { ACCENT, Btn, Card, ColorField, Field, LIVE_STUDIO_HOST, LOCAL_HOST, NumberField, UrlRow, cardStyle, inputStyle } from "./overlays-ui";

type Api = ReturnType<typeof useRetos>;

const NEW = "__nuevo__";
const SIDECAR_WS_PORT = 7331;
const STATUS_LABEL: Record<RetoStatus, string> = { programado: "Programado", "en-curso": "En curso", terminado: "Terminado" };
const STATUS_COLOR: Record<RetoStatus, string> = { programado: "#F5A524", "en-curso": "#3FB950", terminado: "#9A9CA5" };
const nf = (n: number) => n.toLocaleString("es");

const pad = (n: number) => String(n).padStart(2, "0");
const dateInput = (ms: number) => localDayKey(ms);
const timeInput = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const toMs = (date: string, time: string) => new Date(`${date}T${time || "00:00"}`).getTime();

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** «sáb 20 dic · 08:00» */
function stamp(ms: number): string {
  const d = new Date(ms);
  const day = d.toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "");
  return `${day} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function dayLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "");
}

function defaultDraft(): RetoConfig {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7, 23, 59);
  return RetoConfigSchema.parse({ id: "reto", title: "", metric: "coins", target: 50000, startAt: start.getTime(), endAt: end.getTime() });
}

const scrollBox: CSSProperties = { maxHeight: 340, overflow: "auto", border: "1px solid #2A2C33", borderRadius: 10, background: "#12131A" };
const th: CSSProperties = {
  position: "sticky",
  top: 0,
  zIndex: 2,
  background: "#1B1C23",
  textAlign: "left",
  fontSize: 11.5,
  fontWeight: 600,
  color: "#9A9CA5",
  padding: "8px 12px",
  whiteSpace: "nowrap",
  borderBottom: "1px solid #2A2C33",
};
const td: CSSProperties = { padding: "8px 12px", fontSize: 13, borderBottom: "1px solid #20222A", whiteSpace: "nowrap" };
/** Primera columna: se queda fija al desplazar hacia el lado. */
const stickyCol: CSSProperties = { position: "sticky", left: 0, background: "#16171C", zIndex: 1 };

function Avatar({ name, url, size = 26 }: { name: string; url?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const base: CSSProperties = { width: size, height: size, borderRadius: "50%", flex: "none", background: "#2A2C33" };
  if (url && !failed) return <img src={url} alt="" onError={() => setFailed(true)} style={{ ...base, objectFit: "cover" }} />;
  return (
    <span style={{ ...base, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.45, fontWeight: 700, color: "#C9CBD2" }}>
      {(name.replace(/^@/, "")[0] ?? "?").toUpperCase()}
    </span>
  );
}

/**
 * Módulo "Retos" (ADR 0031), dentro de Metas: una meta que solo cuenta entre una fecha y hora de inicio y otra de fin.
 * Al terminar muestra si se cumplió, las monedas por día y quién donó cada día.
 */
export function RetosView({ client }: { client: SidecarClient | null }) {
  const api = useRetos(client);
  const [sel, setSel] = useState<string>("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const serverNow = now + api.offset;
  const retos = api.retos ?? [];
  // si no hay nada elegido (o el elegido se borró), se elige el primero en curso / programado / el último
  const selected = sel === NEW ? NEW : retos.find((r) => r.config.id === sel) ? sel : (retos.find((r) => retoStatus(r, serverNow) === "en-curso") ?? retos[0])?.config.id ?? NEW;
  const reto = retos.find((r) => r.config.id === selected);

  const groups: Array<[RetoStatus, Reto[]]> = (["en-curso", "programado", "terminado"] as RetoStatus[]).map((s) => [s, retos.filter((r) => retoStatus(r, serverNow) === s)]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 980 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 26, fontFamily: "'Space Grotesk', sans-serif" }}>Retos</h1>
        <p style={{ margin: "6px 0 0", fontSize: 13, color: "#9A9CA5" }}>
          Una meta que solo cuenta dentro de un rango de fecha y hora. Al terminar dice si se cumplió y cuánto se hizo cada día. Solo cuenta mientras
          StreamTok está conectado a tu LIVE.
        </p>
      </div>
      {api.error && <div style={{ color: "#E5484D", fontSize: 12.5 }}>{api.error}</div>}
      {!api.retos ? (
        <div style={{ ...cardStyle, color: "#9A9CA5", fontSize: 13 }}>Conectando con el sidecar…</div>
      ) : (
        <>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <select value={selected} onChange={(e) => setSel(e.target.value)} style={{ ...inputStyle, width: 340 }}>
              {retos.length === 0 && <option value={NEW}>Aún no hay retos</option>}
              {groups.map(
                ([status, list]) =>
                  list.length > 0 && (
                    <optgroup key={status} label={STATUS_LABEL[status]}>
                      {list.map((r) => (
                        <option key={r.config.id} value={r.config.id}>
                          {r.config.title || r.config.id} · {stamp(r.config.startAt).split(" · ")[0]} → {r.config.endAt === null ? "sin fin" : stamp(r.config.endAt).split(" · ")[0]}
                        </option>
                      ))}
                    </optgroup>
                  ),
              )}
              {selected === NEW && retos.length > 0 && <option value={NEW}>Nuevo reto</option>}
            </select>
            <Btn onClick={() => setSel(NEW)}>+ Nuevo reto</Btn>
            {reto && (
              <span style={{ fontSize: 12.5, fontWeight: 700, color: STATUS_COLOR[retoStatus(reto, serverNow)] }}>
                ● {STATUS_LABEL[retoStatus(reto, serverNow)]}
                {retoStatus(reto, serverNow) === "en-curso" && (reto.config.endAt === null ? " · sin fecha final" : ` · faltan ${retoRemainingText(reto.config.endAt, serverNow)}`)}
                {retoStatus(reto, serverNow) === "programado" && ` · empieza en ${retoRemainingText(reto.config.startAt, serverNow)}`}
              </span>
            )}
          </div>
          <RetoBlock key={selected} reto={reto} takenIds={retos.map((r) => r.config.id)} api={api} serverNow={serverNow} onCreated={setSel} />
        </>
      )}
    </div>
  );
}

function RetoBlock({
  reto,
  takenIds,
  api,
  serverNow,
  onCreated,
}: {
  reto: Reto | undefined;
  takenIds: string[];
  api: Api;
  serverNow: number;
  onCreated: (id: string) => void;
}) {
  const initial = reto?.config;
  const [draft, setDraft] = useState<RetoConfig>(() => initial ?? defaultDraft());
  const [giftText, setGiftText] = useState(draft.giftId ? String(draft.giftId) : "");
  const [error, setError] = useState<string | null>(null);
  const [designOpen, setDesignOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | "borrar" | "terminar" | "reiniciar">(null);
  // Inicio: «ahora» (al guardar) o una fecha; fin: libre (lo terminas tú) o una fecha. Un reto ya creado muestra sus fechas.
  const [startMode, setStartMode] = useState<"now" | "date">(initial ? "date" : "now");
  const [endMode, setEndMode] = useState<"free" | "date">(initial && initial.endAt === null ? "free" : "date");
  const usesGift = draft.metric === "coins" || draft.metric === "gifts";
  const unit = RETO_METRICS.find((m) => m.id === draft.metric)?.unit ?? "";

  function submit() {
    let id = draft.id;
    if (!initial) {
      const base = slugify(draft.title) || "reto";
      id = base;
      for (let n = 2; takenIds.includes(id); n++) id = `${base}-${n}`;
    }
    const giftId = usesGift && giftText.trim() !== "" ? Number(giftText) : undefined;
    const startAt = startMode === "now" ? Date.now() : draft.startAt;
    const endAt: number | null = endMode === "free" ? null : (draft.endAt ?? startAt + 7 * 86400000);
    const parsed = RetoConfigSchema.safeParse({ ...draft, id, giftId, startAt, endAt });
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => i.message).join("; "));
      return;
    }
    setError(null);
    api.save(parsed.data);
    toast.success(initial ? "Reto guardado" : "Reto creado");
    if (!initial) onCreated(parsed.data.id);
  }
  const { dialog } = useUnsavedGuard({ draft, giftText, startMode, endMode }, () => undefined, submit);

  const setDate = (which: "startAt" | "endAt", date: string, time: string) => {
    const ms = toMs(date, time);
    if (Number.isFinite(ms)) setDraft((d) => ({ ...d, [which]: ms }));
  };

  const sectionTitle: CSSProperties = { fontSize: 11.5, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase", color: "#7C7E88" };
  const divider: CSSProperties = { height: 1, background: "#2A2C33", margin: "2px 0" };
  const whenGrid: CSSProperties = { display: "grid", gridTemplateColumns: "minmax(230px, 1.3fr) minmax(150px, 1fr) minmax(120px, 0.8fr)", gap: 14, alignItems: "end" };
  const muted: CSSProperties = { gridColumn: "2 / 4", fontSize: 12.5, color: "#7C7E88", paddingBottom: 9 };
  const dateStyle: CSSProperties = { ...inputStyle, colorScheme: "dark" };
  const status = reto ? retoStatus(reto, serverNow) : null;
  const pct = reto ? Math.floor((reto.state.total / reto.config.target) * 100) : 0;
  const today = reto?.state.days.find((d) => d.day === localDayKey(serverNow))?.total ?? 0;

  return (
    <>
      {dialog}
      <Card title={initial ? (initial.title || "Reto").toUpperCase() : "NUEVO RETO"}>
        <div style={sectionTitle}>Qué se cuenta</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 14, alignItems: "end" }}>
          <div style={{ gridColumn: "span 2" }}>
            <Field label="Título" hint="lo muestra el overlay">
              <input value={draft.title} maxLength={60} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Reto de la semana" style={inputStyle} />
            </Field>
          </div>
          <Field label="Qué se cuenta" hint=" ">
            <select value={draft.metric} onChange={(e) => setDraft({ ...draft, metric: e.target.value as RetoConfig["metric"] })} style={inputStyle}>
              {RETO_METRICS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Meta" hint={unit}>
            <NumberField value={draft.target} min={1} integer onCommit={(v) => setDraft({ ...draft, target: v })} />
          </Field>
          {usesGift && (
            <div style={{ gridColumn: "span 2" }}>
              <Field label="Solo este regalo (id)" hint="vacío = cualquier regalo">
                <input value={giftText} inputMode="numeric" onChange={(e) => setGiftText(e.target.value)} style={inputStyle} />
              </Field>
            </div>
          )}
        </div>

        <div style={divider} />
        <div style={sectionTitle}>Cuándo</div>
        <div style={whenGrid}>
          <Field label="Inicio" hint="">
            <select value={startMode} onChange={(e) => setStartMode(e.target.value as "now" | "date")} style={inputStyle}>
              <option value="now">Empezar ahora (al guardar)</option>
              <option value="date">Elegir fecha y hora</option>
            </select>
          </Field>
          {startMode === "date" ? (
            <>
              <Field label="Fecha" hint="">
                <input type="date" value={dateInput(draft.startAt)} onChange={(e) => e.target.value && setDate("startAt", e.target.value, timeInput(draft.startAt))} style={dateStyle} />
              </Field>
              <Field label="Hora (de esta PC)" hint="">
                <input type="time" value={timeInput(draft.startAt)} onChange={(e) => e.target.value && setDate("startAt", dateInput(draft.startAt), e.target.value)} style={dateStyle} />
              </Field>
            </>
          ) : (
            <div style={muted}>Empieza a contar en cuanto guardes el reto.</div>
          )}
          <Field label="Final" hint="">
            <select
              value={endMode}
              onChange={(e) => {
                const m = e.target.value as "free" | "date";
                setEndMode(m);
                const sd = new Date(draft.startAt);
                const endAt = m === "free" ? null : (draft.endAt ?? new Date(sd.getFullYear(), sd.getMonth(), sd.getDate() + 7, 23, 59).getTime());
                setDraft({ ...draft, endAt });
                // en un reto ya creado, quitar o poner la fecha final se aplica al instante (overlay incluido); lo demás sigue con «Guardar reto»
                if (initial) {
                  api.save({ ...initial, endAt });
                  toast.success(m === "free" ? "Sin fecha final: el reto sigue hasta que lo termines" : "Fecha final activada");
                }
              }}
              style={inputStyle}
            >
              <option value="free">Sin fecha final (lo termino yo)</option>
              <option value="date">Elegir fecha y hora</option>
            </select>
          </Field>
          {endMode === "date" ? (
            <>
              <Field label="Fecha" hint="">
                <input type="date" value={dateInput(draft.endAt ?? 0)} onChange={(e) => e.target.value && setDate("endAt", e.target.value, timeInput(draft.endAt ?? 0))} style={dateStyle} />
              </Field>
              <Field label="Hora (de esta PC)" hint="">
                <input type="time" value={timeInput(draft.endAt ?? 0)} onChange={(e) => e.target.value && setDate("endAt", dateInput(draft.endAt ?? 0), e.target.value)} style={dateStyle} />
              </Field>
            </>
          ) : (
            <div style={muted}>Sigue contando hasta que pulses «Terminar reto».</div>
          )}
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
          <input type="checkbox" checked={draft.closeOnReach} onChange={(e) => setDraft({ ...draft, closeOnReach: e.target.checked })} />
          Cerrar el reto al llegar a la meta
          <span style={{ fontSize: 11.5, color: "#7C7E88" }}>(si no, sigue contando hasta la fecha final o hasta que lo termines)</span>
        </label>

        {error && <div style={{ color: "#E5484D", fontSize: 12.5 }}>{error}</div>}
        {reto && confirm === "borrar" && (
          <ConfirmBar
            danger
            text={`¿Eliminar el reto “${reto.config.title || reto.config.id}”? Se pierde todo lo contado y su enlace dejará de mostrar algo.`}
            yes="Sí, eliminar"
            onYes={() => {
              api.remove(reto.config.id);
              toast.success("Reto eliminado");
              setConfirm(null);
            }}
            onNo={() => setConfirm(null)}
          />
        )}
        <div style={divider} />
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {reto && <Btn onClick={() => setConfirm("borrar")}>Eliminar reto</Btn>}
          <div style={{ marginLeft: "auto" }}>
            <Btn primary onClick={submit}>
              {initial ? "Guardar reto" : "Crear reto"}
            </Btn>
          </div>
        </div>
      </Card>

      {reto && status && (
        <Card title="Progreso">
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 28, fontWeight: 800, fontFamily: "'Space Grotesk', sans-serif", fontVariantNumeric: "tabular-nums" }}>
              {nf(reto.state.total)} <span style={{ color: "#5B5D66" }}>/</span> {nf(reto.config.target)}
            </span>
            <span style={{ fontSize: 13, color: "#9A9CA5" }}>
              {pct}% · {unit} · hoy {nf(today)}
            </span>
          </div>
          <div style={{ height: 10, borderRadius: 5, background: "#23252C", overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${Math.min(100, Math.max(0, pct))}%`, background: ACCENT, transition: "width .3s" }} />
          </div>

          <div style={divider} />
          <div style={sectionTitle}>Ajustar progreso</div>
          <AdjustBox reto={reto} api={api} serverNow={serverNow} />

          <div style={divider} />
          <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
            {status !== "terminado" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={sectionTitle}>Pruebas</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <RetoTestRunner reto={reto} api={api} />
                  <Btn onClick={() => api.control(reto.config.id, "add", Math.max(1, Math.round(reto.config.target * 0.1)))}>Testear (+10 %)</Btn>
                </div>
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={sectionTitle}>Reto</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {status === "en-curso" && <Btn onClick={() => setConfirm("terminar")}>Terminar reto</Btn>}
                <Btn onClick={() => setConfirm("reiniciar")}>Reiniciar progreso</Btn>
              </div>
            </div>
          </div>
          {(confirm === "terminar" || confirm === "reiniciar") && (
            <ConfirmBar
              text={
                confirm === "terminar"
                  ? `¿Terminar ya el reto “${reto.config.title || reto.config.id}”? Se cierra con lo contado hasta ahora.`
                  : "¿Reiniciar el progreso? Todo lo contado vuelve a 0 (el reto sigue con sus fechas)."
              }
              yes={confirm === "terminar" ? "Sí, terminar" : "Sí, reiniciar"}
              onYes={() => {
                api.control(reto.config.id, confirm === "terminar" ? "finish" : "reset");
                toast.success(confirm === "terminar" ? "Reto terminado" : "Progreso reiniciado");
                setConfirm(null);
              }}
              onNo={() => setConfirm(null)}
            />
          )}
          <div style={{ fontSize: 11.5, color: "#7C7E88" }}>
            Las pruebas suman al día de hoy. Si cambias las fechas de un reto terminado, se vuelve a abrir.
          </div>
        </Card>
      )}

      {reto && (
        <>
          <RetoUrlCard reto={reto} designOpen={designOpen} onToggleDesign={() => setDesignOpen((v) => !v)} />
          {designOpen && (
            <Card title="Diseño del overlay">
              <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-end" }}>
                <ColorField label="Color de la barra" value={reto.config.style.accentColor} onChange={(v) => api.save({ ...reto.config, style: { ...reto.config.style, accentColor: v } })} />
                <ColorField label="Color del texto" value={reto.config.style.textColor} onChange={(v) => api.save({ ...reto.config, style: { ...reto.config.style, textColor: v } })} />
                <div style={{ width: 110 }}>
                  <Field label="Tamaño (%)" hint="100 = normal">
                    <NumberField value={Math.round(reto.config.style.scale * 100)} min={30} integer onCommit={(v) => api.save({ ...reto.config, style: { ...reto.config.style, scale: Math.min(300, v) / 100 } })} />
                  </Field>
                </div>
              </div>
            </Card>
          )}
          <RetoResults reto={reto} serverNow={serverNow} />
        </>
      )}
    </>
  );
}

/** «Iniciar test»: sube el reto poco a poco con pasos al azar; se para solo al 95 % (nunca lo cumple). */
function RetoTestRunner({ reto, api }: { reto: Reto; api: Api }) {
  const acc = useRef(reto.state.total);
  const target = reto.config.target;
  const limit = Math.floor(target * 0.95);
  const id = reto.config.id;
  const { running, start, stop } = useTestRunner(() => {
    const lo = Math.max(1, Math.round(target * 0.015));
    const hi = Math.max(lo, Math.round(target * 0.06));
    const step = Math.min(lo + Math.floor(Math.random() * (hi - lo + 1)), limit - acc.current);
    if (step < 1) return null;
    api.control(id, "add", step);
    acc.current += step;
    return acc.current >= limit ? null : 350 + Math.random() * 850;
  });
  useEffect(() => stop, [id, stop]);
  return (
    <Btn
      onClick={() => {
        if (running) return stop();
        acc.current = reto.state.total;
        start();
      }}
      disabled={!running && reto.state.total >= limit}
    >
      {running ? "■ Detener" : "▶ Iniciar test"}
    </Btn>
  );
}

function RetoUrlCard({ reto, designOpen, onToggleDesign }: { reto: Reto; designOpen: boolean; onToggleDesign: () => void }) {
  const path = `/overlay/reto/${encodeURIComponent(reto.config.id)}`;
  const html = useMemo(() => retoPage(SIDECAR_WS_PORT, reto.config.id), [reto.config.id]);
  return (
    <Card title="Overlay">
      <UrlRow label="TikTok LIVE Studio" url={`${LIVE_STUDIO_HOST}${path}`} note="usa este nombre porque LIVE Studio rechaza localhost; necesita internet" />
      <UrlRow label="OBS / navegador" url={`${LOCAL_HOST}${path}`} note="no necesita internet" />
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <iframe title="Vista previa del reto" srcDoc={html} sandbox="allow-scripts" style={{ width: 560, height: 230, border: "1px dashed #2A2C33", borderRadius: 10, background: "#0E0F12", maxWidth: "100%" }} />
        <Btn onClick={onToggleDesign}>{designOpen ? "Ocultar diseño" : "Personalizar diseño"}</Btn>
      </div>
      <div style={{ fontSize: 12, color: "#9A9CA5", lineHeight: 1.5 }}>
        En TikTok LIVE Studio, si activas <b>Resolución personalizada</b>, usa al menos <b style={{ color: "#F4F4F5" }}>560 × 240</b> para el reto en curso y{" "}
        <b style={{ color: "#F4F4F5" }}>560 × 300</b> para el resultado final. Al terminar, el resultado se queda en pantalla hasta que quites la fuente o crees otro reto.
      </div>
    </Card>
  );
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildCsv(reto: Reto, rows: RetoDay[]): string {
  const lines = ["Día,Monedas,Acumulado,Donador n.º 1,Donador n.º 1 (monedas)"];
  let acc = 0;
  for (const r of rows) {
    acc += r.total;
    const top = r.donors[0];
    lines.push([r.day, r.total, acc, top ? top.nombre || top.handle : "", top ? top.total : ""].map(csvCell).join(","));
  }
  lines.push("", "Día,Usuario,Nombre,Monedas");
  for (const r of rows) for (const d of r.donors) lines.push([r.day, `@${d.handle}`, d.nombre, d.total].map(csvCell).join(","));
  return lines.join("\n");
}

function RetoResults({ reto, serverNow }: { reto: Reto; serverNow: number }) {
  const { config, state } = reto;
  const status = retoStatus(reto, serverNow);
  const rows = useMemo(() => retoDayRows(config, state.days, state.finished?.at ?? serverNow), [config, state.days, state.finished, serverNow]);
  const top = useMemo(() => retoTopDonors(state.days), [state.days]);
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const total = state.total;
  const ok = state.finished ? state.finished.result === "cumplio" : total >= config.target;
  const withLive = rows.filter((r) => r.total > 0);
  const best = withLive.reduce<RetoDay | null>((b, r) => (!b || r.total > b.total ? r : b), null);
  const maxDay = Math.max(1, ...rows.map((r) => r.total));
  const unit = RETO_METRICS.find((m) => m.id === config.metric)?.unit ?? "";
  const today = localDayKey(serverNow);
  const firstKey = localDayKey(config.startAt);
  const lastKey = config.endAt === null ? null : localDayKey(config.endAt);
  let acc = 0;

  async function copyCsv() {
    try {
      await navigator.clipboard.writeText(buildCsv(reto, rows));
      setCopied(true);
      toast.success("CSV copiado: pégalo en Excel o en un archivo .csv");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("No se pudo copiar el CSV");
    }
  }

  return (
    <Card title={status === "terminado" ? "Resultado del reto" : "Avance por día"}>
      {status === "terminado" && (
        <div style={{ borderRadius: 12, padding: "12px 16px", border: `2px solid ${ok ? "#2E9C5C" : "#A83B3B"}`, background: ok ? "#0F2A1B" : "#2A1214", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ fontSize: 24, fontWeight: 800, color: ok ? "#6EE7A0" : "#FF8A8A", fontFamily: "'Space Grotesk', sans-serif" }}>{ok ? "¡Se cumplió!" : "No se cumplió"}</div>
          <div style={{ fontSize: 14 }}>
            {nf(total)} / {nf(config.target)} {unit.toLowerCase()} · <b>{Math.floor((total / config.target) * 100)}%</b> de la meta
            {!ok && ` · faltaron ${nf(Math.max(0, config.target - total))}`}
          </div>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
        <Kpi label="Total" value={nf(total)} sub={`de ${nf(config.target)}`} />
        <Kpi label="Promedio por día con LIVE" value={withLive.length ? nf(Math.round(total / withLive.length)) : "0"} sub={`${withLive.length} de ${rows.length} días`} />
        <Kpi label="Mejor día" value={best ? nf(best.total) : "—"} sub={best ? dayLabel(best.day) : "sin datos"} />
        <Kpi label="Donadores distintos" value={nf(top.length)} sub="en todo el reto" />
      </div>

      <div style={{ fontSize: 13, fontWeight: 700 }}>{unit} por día</div>
      <div style={scrollBox}>
        <table style={{ borderCollapse: "separate", borderSpacing: 0, width: "100%", minWidth: 720 }}>
          <thead>
            <tr>
              <th style={{ ...th, left: 0, zIndex: 3 }}>Día</th>
              <th style={th}>{unit}</th>
              <th style={{ ...th, width: 140 }}>Del total</th>
              <th style={th}>Donador n.º 1</th>
              <th style={{ ...th, textAlign: "right" }}>Acumulado</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              acc += r.total;
              const d1 = r.donors[0];
              const isOpen = open === r.day;
              const note = r.day === firstKey ? ` (desde ${pad(new Date(config.startAt).getHours())}:${pad(new Date(config.startAt).getMinutes())})` : config.endAt !== null && r.day === lastKey ? ` (hasta ${pad(new Date(config.endAt).getHours())}:${pad(new Date(config.endAt).getMinutes())})` : "";
              return (
                <RowGroup key={r.day}>
                  <tr onClick={() => r.donors.length > 0 && setOpen(isOpen ? null : r.day)} style={{ cursor: r.donors.length ? "pointer" : "default", opacity: r.day > today && status !== "terminado" ? 0.5 : 1 }}>
                    <td style={{ ...td, ...stickyCol }}>
                      {r.donors.length > 0 ? (isOpen ? "▾ " : "▸ ") : "  "}
                      {dayLabel(r.day)}
                      <span style={{ color: "#7C7E88", fontSize: 11.5 }}>{note}</span>
                    </td>
                    <td style={{ ...td, fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{r.total > 0 ? nf(r.total) : <span style={{ color: "#7C7E88", fontWeight: 400 }}>0 · sin LIVE</span>}</td>
                    <td style={td}>
                      <div style={{ height: 8, borderRadius: 4, background: "#23252C", width: 120 }}>
                        <div style={{ height: "100%", borderRadius: 4, width: `${(r.total / maxDay) * 100}%`, background: ACCENT }} />
                      </div>
                    </td>
                    <td style={td}>
                      {d1 ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                          <Avatar name={d1.nombre || d1.handle} url={d1.avatarUrl} />
                          {d1.nombre || `@${d1.handle}`} <span style={{ color: "#9A9CA5" }}>· {nf(d1.total)}</span>
                        </span>
                      ) : (
                        <span style={{ color: "#7C7E88" }}>—</span>
                      )}
                    </td>
                    <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", color: "#C9CBD2" }}>{nf(acc)}</td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={5} style={{ ...td, whiteSpace: "normal", background: "#12131A", padding: 0 }}>
                        <DonorList donors={r.donors} />
                      </td>
                    </tr>
                  )}
                </RowGroup>
              );
            })}
          </tbody>
        </table>
      </div>

      <div style={{ fontSize: 13, fontWeight: 700 }}>Top donadores del reto</div>
      {top.length === 0 ? (
        <div style={{ fontSize: 12.5, color: "#9A9CA5" }}>Aún nadie ha aportado.</div>
      ) : (
        <div style={scrollBox}>
          <table style={{ borderCollapse: "separate", borderSpacing: 0, width: "100%" }}>
            <thead>
              <tr>
                <th style={th}>#</th>
                <th style={th}>Usuario</th>
                <th style={{ ...th, textAlign: "right" }}>{unit}</th>
                <th style={{ ...th, textAlign: "right" }}>Días</th>
              </tr>
            </thead>
            <tbody>
              {top.slice(0, 50).map((d, i) => (
                <tr key={d.handle}>
                  <td style={{ ...td, color: "#9A9CA5" }}>{i + 1}</td>
                  <td style={td}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <Avatar name={d.nombre || d.handle} url={d.avatarUrl} />
                      {d.nombre || d.handle} <span style={{ color: "#7C7E88" }}>@{d.handle}</span>
                    </span>
                  </td>
                  <td style={{ ...td, textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{nf(d.total)}</td>
                  <td style={{ ...td, textAlign: "right", color: "#9A9CA5" }}>{d.days}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <Btn onClick={copyCsv}>{copied ? "Copiado" : "Copiar CSV"}</Btn>
      </div>
    </Card>
  );
}

function RowGroup({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div style={{ background: "#12131A", border: "1px solid #2A2C33", borderRadius: 10, padding: "10px 14px" }}>
      <div style={{ fontSize: 11.5, color: "#9A9CA5" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, fontFamily: "'Space Grotesk', sans-serif", fontVariantNumeric: "tabular-nums" }}>{value}</div>
      <div style={{ fontSize: 11.5, color: "#7C7E88" }}>{sub}</div>
    </div>
  );
}

function DonorList({ donors }: { donors: RetoDay["donors"] }) {
  const [all, setAll] = useState(false);
  const shown = all ? donors : donors.slice(0, 5);
  return (
    <div style={{ maxHeight: 240, overflow: "auto", padding: "6px 12px 10px 36px" }}>
      {shown.map((d, i) => (
        <div key={d.handle} style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 0", fontSize: 13 }}>
          <span style={{ width: 20, color: "#7C7E88" }}>{i + 1}</span>
          <Avatar name={d.nombre || d.handle} url={d.avatarUrl} size={24} />
          <span>{d.nombre || d.handle}</span>
          <span style={{ color: "#7C7E88" }}>@{d.handle}</span>
          <span style={{ marginLeft: "auto", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{nf(d.total)}</span>
        </div>
      ))}
      {!all && donors.length > 5 && (
        <button type="button" onClick={() => setAll(true)} style={{ background: "none", border: 0, color: ACCENT, cursor: "pointer", fontSize: 12.5, padding: "4px 0" }}>
          +{donors.length - 5} más · Ver todos
        </button>
      )}
    </div>
  );
}

function ConfirmBar({ text, yes, onYes, onNo, danger }: { text: string; yes: string; onYes: () => void; onNo: () => void; danger?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 12px", borderRadius: 10, border: `1px solid ${danger ? "#A83B3B" : "#2A2C33"}`, background: danger ? "#2A1214" : "#1B1C23" }}>
      <span style={{ fontSize: 13, flex: 1, minWidth: 240 }}>{text}</span>
      <Btn primary onClick={onYes}>
        {yes}
      </Btn>
      <Btn onClick={onNo}>Cancelar</Btn>
    </div>
  );
}

/**
 * Ajustar el progreso a mano (p. ej. si se perdió): pones el total real, eliges a qué día se le suma la diferencia
 * (o se le resta, sin pasar de lo que ese día tiene) y se aplica. Sirve también en un reto ya terminado: el resultado se recalcula.
 */
function AdjustBox({ reto, api, serverNow }: { reto: Reto; api: Api; serverNow: number }) {
  const { config, state } = reto;
  const rows = useMemo(() => retoDayRows(config, state.days, state.finished?.at ?? serverNow), [config, state.days, state.finished, serverNow]);
  const todayKey = localDayKey(serverNow);
  const [day, setDay] = useState(() => (rows.find((r) => r.day === todayKey) ?? rows[rows.length - 1]).day);
  const [text, setText] = useState("");
  const real = text.trim() === "" ? null : Math.round(Number(text.replace(",", ".")));
  const valid = real !== null && Number.isFinite(real) && real >= 0;
  const diff = valid ? real - state.total : 0;
  const dayTotal = rows.find((r) => r.day === day)?.total ?? 0;
  const canApply = valid && diff !== 0 && (diff > 0 || dayTotal > 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(160px, 1fr) minmax(200px, 1.2fr) auto", gap: 14, alignItems: "end" }}>
        <Field label="Total real" hint={`ahora: ${nf(state.total)}`}>
          <input value={text} inputMode="numeric" placeholder={String(state.total)} onChange={(e) => setText(e.target.value)} style={inputStyle} />
        </Field>
        <Field label="Sumar la diferencia al día" hint="">
          <select value={day} onChange={(e) => setDay(e.target.value)} style={inputStyle}>
            {rows.map((r) => (
              <option key={r.day} value={r.day}>
                {dayLabel(r.day)} · {nf(r.total)}
              </option>
            ))}
          </select>
        </Field>
        <div style={{ paddingBottom: 18 }}>
          <Btn
            primary
            disabled={!canApply}
            onClick={() => {
              api.control(config.id, "add", diff, day);
              setText("");
              toast.success(diff > 0 ? `Se sumaron ${nf(diff)} al ${dayLabel(day)}` : `Se restaron ${nf(Math.min(-diff, dayTotal))} al ${dayLabel(day)}`);
            }}
          >
            Aplicar
          </Btn>
        </div>
      </div>
      <div style={{ fontSize: 12, color: "#9A9CA5" }}>
        {!valid
          ? "Escribe el total que debería tener el reto y la diferencia se agrega al día que elijas."
          : diff === 0
            ? "Ya está en ese total."
            : diff > 0
              ? `Se sumarán ${nf(diff)} al ${dayLabel(day)} (total: ${nf(real!)}). Queda como ajuste, sin donador.`
              : dayTotal === 0
                ? `Ese día no tiene nada que restar: elige otro día.`
                : `Se restarán ${nf(Math.min(-diff, dayTotal))} al ${dayLabel(day)}${-diff > dayTotal ? ` (es todo lo que tiene; faltarían ${nf(-diff - dayTotal)} en otros días)` : ""}.`}
      </div>
    </div>
  );
}
