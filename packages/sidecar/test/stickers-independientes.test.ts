import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import type { Accion, Evento, ProfilesFile } from "@streamtok/shared";
import { AccionesEventosEngine } from "../src/acciones-eventos-engine.js";
import { ModBridge } from "../src/mod-bridge.js";
import { ProfilesController, ProfilesStore, StickersStore, absorbStickers, type StickersData } from "../src/profiles.js";
import { StreamTokWsServer } from "../src/ws-server.js";

const base = {
  descripcion: "",
  duracionSeg: 0,
  puntos: 0,
  pantalla: null,
  media: { animacion: false, imagen: false, sonido: false, video: false },
  comandos: [{ modActionId: "arena_join", params: { character: "default" } }],
  repetirConComboDeRegalos: false,
};
const accJuego: Accion = { ...base, id: "aJ", nombre: "Atacar" };
const accSticker: Accion = { ...base, id: "aS", nombre: "gatito", ambito: "stickers" };
const accLegacy: Accion = { ...base, id: "aL", nombre: "legacy sin ámbito" };
const evJuego: Evento = { id: "eJ", activo: true, quien: "todos", porque: "seguir", accionesTodas: ["aJ"], accionesAleatorias: [] };
const evSticker: Evento = { id: "eS", activo: true, quien: "todos", porque: "stickerEmote", accionesTodas: ["aS"], accionesAleatorias: [] };
const evLegacy: Evento = { id: "eL", activo: true, quien: "todos", porque: "stickerEmote", accionesTodas: ["aL"], accionesAleatorias: [] };

function file(): ProfilesFile {
  return {
    profiles: [
      { id: "p1", name: "Uno", acciones: [accJuego, accSticker, accLegacy], eventos: [evJuego, evSticker, evLegacy] },
      { id: "p2", name: "Dos", acciones: [], eventos: [] },
    ],
    activeProfileId: "p1",
  };
}

describe("absorbStickers", () => {
  it("saca lo de stickers de los perfiles y deja lo de juego", () => {
    const f = file();
    const st: StickersData = { acciones: [], eventos: [] };
    expect(absorbStickers(f, st)).toBe(true);
    expect(f.profiles[0].acciones.map((a) => a.id)).toEqual(["aJ"]);
    expect(f.profiles[0].eventos.map((e) => e.id)).toEqual(["eJ"]);
    expect(st.acciones.map((a) => a.id).sort()).toEqual(["aL", "aS"]);
    expect(st.acciones.every((a) => a.ambito === "stickers")).toBe(true);
    expect(st.eventos.map((e) => e.id).sort()).toEqual(["eL", "eS"]);
  });

  it("es idempotente", () => {
    const f = file();
    const st: StickersData = { acciones: [], eventos: [] };
    absorbStickers(f, st);
    expect(absorbStickers(f, st)).toBe(false);
    expect(st.eventos).toHaveLength(2);
  });

  it("una acción sin ámbito que también usa un evento de juego se queda en el perfil", () => {
    const f = file();
    f.profiles[0].eventos.push({ ...evJuego, id: "eJ2", accionesTodas: ["aL"] });
    const st: StickersData = { acciones: [], eventos: [] };
    absorbStickers(f, st);
    expect(f.profiles[0].acciones.map((a) => a.id)).toContain("aL");
    expect(st.acciones.map((a) => a.id)).not.toContain("aL");
  });

  it("perfiles duplicados con los mismos ids no repiten; manda el perfil activo", () => {
    const f = file();
    f.profiles[1] = { id: "p2", name: "Copia", acciones: [{ ...accSticker, nombre: "viejo" }], eventos: [{ ...evSticker, activo: false }] };
    f.activeProfileId = "p1";
    const st: StickersData = { acciones: [], eventos: [] };
    absorbStickers(f, st);
    expect(st.eventos.filter((e) => e.id === "eS")).toHaveLength(1);
    expect(st.eventos.find((e) => e.id === "eS")?.activo).toBe(true);
    expect(st.acciones.find((a) => a.id === "aS")?.nombre).toBe("gatito");
    expect(f.profiles[1].eventos).toEqual([]);
  });
});

describe("Stickers independientes del perfil (ADR 0028)", () => {
  let dir: string;
  let server: StreamTokWsServer;
  afterEach(() => {
    server?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  function setup() {
    dir = mkdtempSync(join(tmpdir(), "streamtok-stickers-"));
    const profilesPath = join(dir, "profiles.json");
    const stickersPath = join(dir, "stickers.json");
    writeFileSync(profilesPath, JSON.stringify(file()));
    server = new StreamTokWsServer(0);
    const engine = new AccionesEventosEngine(new ModBridge(server));
    const ctrl = new ProfilesController(
      server,
      new ProfilesStore(profilesPath, join(dir, "legacy.json")),
      engine,
      () => null,
      new StickersStore(stickersPath),
    );
    return { engine, ctrl, profilesPath, stickersPath };
  }

  async function connect(): Promise<WebSocket> {
    const port = server.actualPort || (await new Promise<number>((res) => server.on("listening", (p) => res(p))));
    const ws = new WebSocket(`ws://localhost:${port}`);
    await new Promise((res) => ws.once("open", res));
    return ws;
  }

  const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms));

  it("al arrancar migra y el motor tiene juego + stickers", async () => {
    const { engine, stickersPath } = setup();
    expect(engine.getEventos().map((e) => e.id).sort()).toEqual(["eJ", "eL", "eS"]);
    await wait();
    expect(JSON.parse(readFileSync(stickersPath, "utf8")).eventos).toHaveLength(2);
  });

  it("cambiar de perfil no cambia los stickers y el perfil nuevo los ve", async () => {
    const { engine } = setup();
    const ws = await connect();
    ws.send(JSON.stringify({ channel: "profiles", payload: { kind: "create", name: "perfil nuevo" } }));
    await wait();
    expect(engine.getEventos().map((e) => e.id).sort()).toEqual(["eL", "eS"]);
    expect(engine.getAcciones().map((a) => a.id).sort()).toEqual(["aL", "aS"]);
    ws.send(JSON.stringify({ channel: "profiles", payload: { kind: "set-active", id: "p1" } }));
    await wait();
    expect(engine.getEventos().map((e) => e.id).sort()).toEqual(["eJ", "eL", "eS"]);
    ws.close();
  });

  it("un evento de sticker guardado desde la UI va a stickers.json, no al perfil", async () => {
    const { profilesPath, stickersPath } = setup();
    const ws = await connect();
    ws.send(JSON.stringify({ channel: "profiles", payload: { kind: "create", name: "otro" } }));
    await wait();
    const nuevo: Evento = { ...evSticker, id: "eNuevo" };
    ws.send(JSON.stringify({ channel: "eventos", payload: { kind: "set", eventos: [evSticker, evLegacy, nuevo] } }));
    await wait(150);
    const st = JSON.parse(readFileSync(stickersPath, "utf8"));
    expect(st.eventos.map((e: Evento) => e.id).sort()).toEqual(["eL", "eNuevo", "eS"]);
    const pf = JSON.parse(readFileSync(profilesPath, "utf8")) as ProfilesFile;
    expect(pf.profiles.find((p) => p.name === "otro")?.eventos).toEqual([]);
    expect(pf.profiles.flatMap((p) => p.eventos).some((e) => e.porque === "stickerEmote")).toBe(false);
    ws.close();
  });

  it("duplicar un perfil no copia los stickers", async () => {
    const { profilesPath } = setup();
    const ws = await connect();
    ws.send(JSON.stringify({ channel: "profiles", payload: { kind: "duplicate", id: "p1" } }));
    await wait(150);
    const pf = JSON.parse(readFileSync(profilesPath, "utf8")) as ProfilesFile;
    const copia = pf.profiles.find((p) => p.name.includes("copia"));
    expect(copia?.eventos.map((e) => e.id)).toEqual(["eJ"]);
    ws.close();
  });
});
