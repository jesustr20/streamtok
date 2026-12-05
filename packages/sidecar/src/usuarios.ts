import { EventEmitter } from "node:events";
import { createReadStream, readFileSync } from "node:fs";
import { mkdir, readdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import type { WebSocket } from "ws";
import {
  UsuarioSchema,
  UsuariosMessageSchema,
  usuarioKey,
  type LiveEvent,
  type Usuario,
  type UsuariosImportResult,
} from "@streamtok/shared";
import { appDataDir } from "./mapping-rules.js";
import type { StreamTokWsServer } from "./ws-server.js";

/**
 * Registro de usuarios del LIVE (ADR 0027). Guarda quién ha aparecido en los LIVE reales: su @usuario
 * (la clave; los Eventos se enlazan por ella), su nombre de pila (se actualiza solo cuando cambia),
 * un apodo propio opcional y cuándo se vio por primera y última vez. No guarda fotos (los enlaces de
 * TikTok caducan). Alimenta el selector de «Un Usuario Específico» y la tabla de Puntos.
 */

export function defaultUsuariosFilePath(): string {
  return join(appDataDir(), "usuarios.json");
}

/** Tope de caracteres que se guardan del nombre y del apodo. */
const NOMBRE_MAX = 80;
const APODO_MAX = 40;
const HANDLE_MAX = 64;

export class UsuariosStore {
  constructor(private filePath: string, private onWarn?: (message: string) => void) {}

  /** Carga el registro. Sin archivo (primer arranque) o con archivo dañado devuelve []. */
  load(): Usuario[] {
    let raw: string;
    try {
      raw = readFileSync(this.filePath, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        this.onWarn?.(`No se pudo leer ${this.filePath}: ${(err as Error).message}`);
      }
      return [];
    }
    if (raw.trim() === "") return [];
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (err) {
      this.onWarn?.(`JSON corrupto en ${this.filePath}; se ignora: ${(err as Error).message}`);
      return [];
    }
    if (!Array.isArray(json)) {
      this.onWarn?.("usuarios.json con formato inválido; se ignora.");
      return [];
    }
    // Se conservan los usuarios válidos aunque alguno venga mal.
    const out: Usuario[] = [];
    for (const item of json) {
      const parsed = UsuarioSchema.safeParse(item);
      if (parsed.success) out.push(parsed.data);
    }
    return out;
  }

  async save(usuarios: Usuario[]): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    await writeFile(tmp, JSON.stringify(usuarios, null, 2), "utf8");
    await rename(tmp, this.filePath);
  }
}

export interface UsuariosControllerOptions {
  /** Carpeta de grabaciones (`recordings/`) para «Importar de grabaciones». */
  recordingsDir?: string;
  now?: () => number;
  /** Espera antes de escribir a disco tras un cambio (se agrupan). */
  saveDelayMs?: number;
  /** Espera mínima entre avisos a la pantalla cuando llegan usuarios nuevos o cambian de nombre. */
  broadcastDelayMs?: number;
}

/** Junta lo que se sabe de un usuario al leer eventos o grabaciones. */
interface Seen {
  nombre?: string;
  primera: number;
  ultima: number;
}

export class UsuariosController extends EventEmitter {
  private map = new Map<string, Usuario>();
  private saveTimer: NodeJS.Timeout | null = null;
  private broadcastTimer: NodeJS.Timeout | null = null;
  private saving: Promise<void> = Promise.resolve();
  private importing = false;
  private readonly now: () => number;
  private readonly saveDelayMs: number;
  private readonly broadcastDelayMs: number;

  constructor(
    private server: StreamTokWsServer,
    private store: UsuariosStore,
    private opts: UsuariosControllerOptions = {},
  ) {
    super();
    this.now = opts.now ?? Date.now;
    this.saveDelayMs = opts.saveDelayMs ?? 3000;
    this.broadcastDelayMs = opts.broadcastDelayMs ?? 1500;
    for (const u of this.store.load()) this.map.set(u.handle, u);
    this.server.on("client-connected", (socket) => this.sendStateTo(socket));
    this.server.onChannel("usuarios", (payload, socket) => {
      const parsed = UsuariosMessageSchema.safeParse(payload);
      if (!parsed.success) return;
      const msg = parsed.data;
      if (msg.kind === "get-state") this.sendStateTo(socket);
      else if (msg.kind === "set-apodo") this.setApodo(msg.handle, msg.apodo);
      else if (msg.kind === "delete") this.remove(msg.handle);
      else if (msg.kind === "import-recordings") {
        void this.importRecordings().then((result) => {
          this.server.sendTo(socket, "usuarios", { kind: "import-result", result });
        });
      }
    });
    this.emit("log", { level: "info", message: `Registro de usuarios cargado: ${this.map.size} usuarios` });
  }

  count(): number {
    return this.map.size;
  }

  /** La lista, con los vistos más recientemente primero. */
  list(): Usuario[] {
    return [...this.map.values()].sort((a, b) => b.ultima - a.ultima);
  }

  get(handle: string): Usuario | undefined {
    return this.map.get(usuarioKey(handle));
  }

  /** Anota a quien aparece en un evento real del LIVE. */
  handleLiveEvent(evt: LiveEvent): void {
    const handle = usuarioKey(evt.username ?? "");
    if (!handle || handle.length > HANDLE_MAX || /\s/.test(handle)) return;
    const t = typeof evt.timestamp === "number" && evt.timestamp > 0 ? evt.timestamp : this.now();
    const changed = this.apply(handle, { nombre: cleanNombre(evt.nickname), primera: t, ultima: t });
    if (changed) {
      this.scheduleSave();
      this.scheduleBroadcast();
    } else if (this.map.has(handle)) {
      this.scheduleSave(); // solo cambió «última vez»
    }
  }

  /** Pone o quita (cadena vacía) el apodo propio de un usuario. */
  setApodo(handle: string, apodo: string): void {
    const cur = this.map.get(usuarioKey(handle));
    if (!cur) return;
    const clean = apodo.replace(/\s+/g, " ").trim().slice(0, APODO_MAX);
    const next: Usuario = { ...cur };
    if (clean) next.apodo = clean;
    else delete next.apodo;
    this.map.set(cur.handle, next);
    this.scheduleSave();
    this.broadcastNow();
  }

  /** Borra a un usuario del registro (si vuelve a aparecer en un LIVE, se anota de nuevo). */
  remove(handle: string): void {
    if (!this.map.delete(usuarioKey(handle))) return;
    this.scheduleSave();
    this.broadcastNow();
  }

  /**
   * Suma al registro a todos los que aparecen en las grabaciones del LIVE (`recordings/*.jsonl`),
   * de la más vieja a la más nueva, así que el nombre que queda es el más reciente. No borra nada.
   */
  async importRecordings(): Promise<UsuariosImportResult> {
    const dir = this.opts.recordingsDir;
    if (!dir) return { ok: false, message: "No se conoce la carpeta de grabaciones.", archivos: 0, nuevos: 0, actualizados: 0 };
    if (this.importing) return { ok: false, message: "Ya hay una importación en curso.", archivos: 0, nuevos: 0, actualizados: 0 };
    this.importing = true;
    try {
      let names: string[];
      try {
        names = (await readdir(dir)).filter((n) => /^live-.*\.jsonl$/.test(n));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") {
          return { ok: true, message: "Todavía no hay grabaciones guardadas.", archivos: 0, nuevos: 0, actualizados: 0 };
        }
        throw err;
      }
      const files: { path: string; mtime: number }[] = [];
      for (const n of names) {
        try {
          files.push({ path: join(dir, n), mtime: (await stat(join(dir, n))).mtimeMs });
        } catch {
          // un archivo que desapareció no frena a los demás
        }
      }
      files.sort((a, b) => a.mtime - b.mtime);

      const found = new Map<string, Seen>();
      let leidos = 0;
      for (const f of files) {
        try {
          await readRecording(f.path, found);
          leidos++;
        } catch (err) {
          this.emit("log", { level: "warn", message: `No se pudo leer la grabación ${f.path}`, details: err });
        }
      }

      let nuevos = 0;
      let actualizados = 0;
      for (const [handle, seen] of found) {
        const before = this.map.get(handle);
        const changed = this.apply(handle, seen);
        if (!before) nuevos++;
        else if (changed || seen.primera < before.primera || seen.ultima > before.ultima) actualizados++;
      }
      if (nuevos > 0 || actualizados > 0) {
        this.scheduleSave();
        this.broadcastNow();
      }
      const message =
        files.length === 0
          ? "Todavía no hay grabaciones guardadas."
          : `Se leyeron ${leidos} grabación(es): ${nuevos} usuario(s) nuevo(s) y ${actualizados} actualizado(s).`;
      this.emit("log", { level: "info", message });
      return { ok: true, message, archivos: leidos, nuevos, actualizados };
    } catch (err) {
      const message = `No se pudieron importar las grabaciones: ${(err as Error).message}`;
      this.emit("log", { level: "error", message, details: err });
      return { ok: false, message, archivos: 0, nuevos: 0, actualizados: 0 };
    } finally {
      this.importing = false;
    }
  }

  /** Escribe a disco y avisa a la pantalla ahora mismo (al cerrar el programa y en las pruebas). */
  async flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
      this.broadcastState();
    }
    await this.persist();
  }

  /**
   * Suma lo visto de un usuario. Devuelve true si es nuevo o si cambió su nombre de pila
   * (lo que la pantalla necesita saber). El apodo propio nunca se toca.
   */
  private apply(handle: string, seen: Seen): boolean {
    const cur = this.map.get(handle);
    if (!cur) {
      this.map.set(handle, { handle, nombre: seen.nombre || handle, primera: seen.primera, ultima: seen.ultima });
      return true;
    }
    let changed = false;
    const next: Usuario = { ...cur, primera: Math.min(cur.primera, seen.primera), ultima: Math.max(cur.ultima, seen.ultima) };
    // El nombre solo se cambia si lo visto es igual o más reciente que lo guardado.
    if (seen.nombre && seen.nombre !== cur.nombre && seen.ultima >= cur.ultima) {
      next.nombre = seen.nombre;
      changed = true;
    }
    this.map.set(handle, next);
    return changed;
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.persist();
    }, this.saveDelayMs);
    this.saveTimer.unref?.();
  }

  private scheduleBroadcast(): void {
    if (this.broadcastTimer) return;
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = null;
      this.broadcastState();
    }, this.broadcastDelayMs);
    this.broadcastTimer.unref?.();
  }

  private broadcastNow(): void {
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
    }
    this.broadcastState();
  }

  private persist(): Promise<void> {
    // Las escrituras van de a una para que dos no se pisen.
    this.saving = this.saving
      .then(() => this.store.save([...this.map.values()]))
      .catch((err) => {
        this.emit("log", { level: "error", message: "No se pudo guardar el registro de usuarios", details: err });
      });
    return this.saving;
  }

  private sendStateTo(socket: WebSocket): void {
    this.server.sendTo(socket, "usuarios", { kind: "state", usuarios: this.list() });
  }

  private broadcastState(): void {
    this.server.broadcast("usuarios", { kind: "state", usuarios: this.list() });
  }
}

function cleanNombre(nickname: string | undefined): string | undefined {
  const n = nickname?.replace(/\s+/g, " ").trim().slice(0, NOMBRE_MAX);
  return n ? n : undefined;
}

/** Busca, en cualquier parte de un mensaje grabado, a los viewers (objetos con `displayId` y `nickname`). */
function collectUsers(value: unknown, depth: number, out: { handle: string; nombre?: string }[]): void {
  if (depth > 8 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const v of value) collectUsers(v, depth + 1, out);
    return;
  }
  const o = value as Record<string, unknown>;
  if (typeof o.displayId === "string") {
    const handle = usuarioKey(o.displayId);
    if (handle && handle.length <= HANDLE_MAX && !/\s/.test(handle)) {
      out.push({ handle, nombre: typeof o.nickname === "string" ? cleanNombre(o.nickname) : undefined });
    }
  }
  for (const v of Object.values(o)) collectUsers(v, depth + 1, out);
}

/** Lee una grabación línea por línea (pueden pesar cientos de MB) y suma a `found` a quien aparece. */
async function readRecording(path: string, found: Map<string, Seen>): Promise<void> {
  const rl = createInterface({ input: createReadStream(path, { encoding: "utf8" }), crlfDelay: Infinity });
  for await (const line of rl) {
    // Atajo: casi todas las líneas sin un viewer completo no traen «displayId».
    if (!line.includes('"displayId"')) continue;
    let rec: { t?: unknown; event?: unknown };
    try {
      rec = JSON.parse(line) as { t?: unknown; event?: unknown };
    } catch {
      continue; // una línea cortada (grabación interrumpida) no frena el resto
    }
    const t = typeof rec.t === "number" && rec.t > 0 ? rec.t : 0;
    const users: { handle: string; nombre?: string }[] = [];
    collectUsers(rec.event, 0, users);
    for (const u of users) {
      const cur = found.get(u.handle);
      if (!cur) found.set(u.handle, { nombre: u.nombre, primera: t, ultima: t });
      else {
        cur.primera = Math.min(cur.primera, t);
        cur.ultima = Math.max(cur.ultima, t);
        if (u.nombre) cur.nombre = u.nombre; // la línea más nueva manda
      }
    }
  }
}
