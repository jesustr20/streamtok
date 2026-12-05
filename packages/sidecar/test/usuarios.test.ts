import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import type { LiveEvent } from "@streamtok/shared";
import { UsuariosController, UsuariosStore } from "../src/usuarios.js";
import { StreamTokWsServer } from "../src/ws-server.js";

function once(ws: WebSocket, channel: string, kind?: string): Promise<any> {
  return new Promise((resolve) => {
    ws.on("message", function handler(raw) {
      const msg = JSON.parse(raw.toString());
      if (msg.channel === channel && (!kind || msg.payload.kind === kind)) {
        ws.off("message", handler);
        resolve(msg.payload);
      }
    });
  });
}

function evt(username: string, nickname: string | undefined, timestamp: number): LiveEvent {
  return { type: "chat", username, nickname, timestamp, comment: "hola" } as unknown as LiveEvent;
}

describe("usuarios", () => {
  let dir: string;
  let server: StreamTokWsServer | undefined;
  afterEach(() => {
    server?.close();
    server = undefined;
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  function tmp(): string {
    dir = mkdtempSync(join(tmpdir(), "streamtok-usuarios-"));
    return dir;
  }
  function make(opts: { recordingsDir?: string } = {}) {
    const d = dir ?? tmp();
    const file = join(d, "usuarios.json");
    server = new StreamTokWsServer(0);
    const c = new UsuariosController(server, new UsuariosStore(file), { ...opts, saveDelayMs: 5, broadcastDelayMs: 5 });
    return { c, file };
  }

  it("store: sin archivo → vacío; corrupto → vacío y avisa; conserva los válidos", () => {
    const d = tmp();
    const file = join(d, "usuarios.json");
    expect(new UsuariosStore(file).load()).toEqual([]);
    writeFileSync(file, "{no es json");
    const warns: string[] = [];
    expect(new UsuariosStore(file, (m) => warns.push(m)).load()).toEqual([]);
    expect(warns.length).toBeGreaterThan(0);
    writeFileSync(file, JSON.stringify([{ handle: "ana", nombre: "Ana", primera: 1, ultima: 2 }, { basura: true }]));
    expect(new UsuariosStore(file).load()).toHaveLength(1);
  });

  it("anota usuarios nuevos con @ normalizado y guarda a disco", async () => {
    tmp();
    const { c, file } = make();
    c.handleLiveEvent(evt("@Ana_99", "Ana", 1000));
    expect(c.get("ana_99")).toMatchObject({ handle: "ana_99", nombre: "Ana", primera: 1000, ultima: 1000 });
    await c.flush();
    expect(JSON.parse(readFileSync(file, "utf8"))).toHaveLength(1);
  });

  it("el nombre de pila se actualiza y el usuario se mantiene; el apodo no se pisa", () => {
    tmp();
    const { c } = make();
    c.handleLiveEvent(evt("ana", "Ana", 1000));
    c.setApodo("@ANA", "la fiel");
    c.handleLiveEvent(evt("ana", "Anita ✨", 2000));
    expect(c.count()).toBe(1);
    expect(c.get("ana")).toMatchObject({ nombre: "Anita ✨", apodo: "la fiel", primera: 1000, ultima: 2000 });
    c.setApodo("ana", "");
    expect(c.get("ana")?.apodo).toBeUndefined();
  });

  it("sin nombre usa el @ como nombre y no lo pisa si luego llega el real", () => {
    tmp();
    const { c } = make();
    c.handleLiveEvent(evt("pepe", undefined, 1000));
    expect(c.get("pepe")?.nombre).toBe("pepe");
    c.handleLiveEvent(evt("pepe", "Pepe", 2000));
    expect(c.get("pepe")?.nombre).toBe("Pepe");
    c.handleLiveEvent(evt("pepe", undefined, 3000));
    expect(c.get("pepe")?.nombre).toBe("Pepe");
  });

  it("ignora handles vacíos o con espacios; borrar quita al usuario", () => {
    tmp();
    const { c } = make();
    c.handleLiveEvent(evt("", "X", 1));
    c.handleLiveEvent(evt("con espacio", "X", 1));
    expect(c.count()).toBe(0);
    c.handleLiveEvent(evt("luis", "Luis", 1));
    c.remove("@Luis");
    expect(c.count()).toBe(0);
  });

  it("importa de grabaciones: viewers anidados, líneas cortadas, más reciente manda", async () => {
    const d = tmp();
    const rec = join(d, "recordings");
    mkdirSync(rec);
    writeFileSync(
      join(rec, "live-yg-2026-11-01T00-00-00.jsonl"),
      [
        JSON.stringify({ t: 1000, type: "chat", ref: "x", event: { comment: "hi", user: { displayId: "Ana", nickname: "Ana Vieja" } } }),
        JSON.stringify({ t: 1500, type: "viewer-seen", ref: "viewer-seen", event: { id: "1", nickname: "sin handle", seen: true } }),
        '{"t": 1600, "event": {"user": {"displayId": "cortad',
      ].join("\n"),
    );
    writeFileSync(
      join(rec, "live-yg-2026-11-02T00-00-00.jsonl"),
      [
        JSON.stringify({ t: 5000, type: "gift", ref: "y", event: { toUser: { displayId: "ana", nickname: "Ana Nueva" }, sender: { displayId: "@Beto", nickname: "Beto" } } }),
      ].join("\n"),
    );
    // la grabación nueva debe tener mtime posterior
    const now = Date.now() / 1000;
    const { utimesSync } = await import("node:fs");
    utimesSync(join(rec, "live-yg-2026-11-01T00-00-00.jsonl"), now - 100, now - 100);
    utimesSync(join(rec, "live-yg-2026-11-02T00-00-00.jsonl"), now, now);

    const { c } = make({ recordingsDir: rec });
    c.handleLiveEvent(evt("beto", "Beto", 9000));
    const r = await c.importRecordings();
    expect(r).toMatchObject({ ok: true, archivos: 2, nuevos: 1 });
    expect(c.get("ana")).toMatchObject({ nombre: "Ana Nueva", primera: 1000, ultima: 5000 });
    expect(c.get("beto")).toMatchObject({ ultima: 9000, primera: 5000 });
    expect(c.count()).toBe(2);
  });

  it("importar sin carpeta de grabaciones no falla", async () => {
    const d = tmp();
    const { c } = make({ recordingsDir: join(d, "no-existe") });
    expect(await c.importRecordings()).toMatchObject({ ok: true, archivos: 0, nuevos: 0 });
  });

  it("canal WS: estado inicial, set-apodo y delete", async () => {
    tmp();
    const { c } = make();
    c.handleLiveEvent(evt("ana", "Ana", 1000));
    const port = server!.actualPort || (await new Promise<number>((res) => server!.on("listening", (p) => res(p))));
    const ws = new WebSocket(`ws://localhost:${port}`);
    const first = once(ws, "usuarios", "state");
    await new Promise((res) => ws.once("open", res));
    expect((await first).usuarios).toHaveLength(1);

    const upd = once(ws, "usuarios", "state");
    ws.send(JSON.stringify({ channel: "usuarios", payload: { kind: "set-apodo", handle: "ana", apodo: "Reina" } }));
    expect((await upd).usuarios[0].apodo).toBe("Reina");

    const del = once(ws, "usuarios", "state");
    ws.send(JSON.stringify({ channel: "usuarios", payload: { kind: "delete", handle: "ana" } }));
    expect((await del).usuarios).toHaveLength(0);
    ws.close();
  });
});
