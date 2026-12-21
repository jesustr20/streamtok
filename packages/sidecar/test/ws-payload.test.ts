import { afterEach, describe, expect, it } from "vitest";
import { MEDIA_MAX_BYTES } from "@streamtok/shared";
import { WebSocket } from "ws";
import { StreamTokWsServer, WS_MAX_PAYLOAD } from "../src/ws-server.js";

describe("tamaño de mensajes WS", () => {
  let server: StreamTokWsServer | undefined;
  afterEach(() => server?.close());

  it("el tope alcanza para un medio del máximo en base64", () => {
    expect(WS_MAX_PAYLOAD).toBeGreaterThan(Math.ceil((MEDIA_MAX_BYTES * 4) / 3) + 100);
  });

  it("acepta un mensaje mayor que el tope por defecto de ws (100 MiB)", async () => {
    const srv = new StreamTokWsServer(0);
    server = srv;
    const port = srv.actualPort || (await new Promise<number>((r) => srv.on("listening", r)));
    let size = 0;
    srv.onChannel("grande", (payload) => {
      size = (payload as { data: string }).data.length;
    });
    const ws = new WebSocket(`ws://localhost:${port}`);
    await new Promise((r) => ws.on("open", r));
    const data = "A".repeat(110 * 1024 * 1024);
    ws.send(JSON.stringify({ channel: "grande", payload: { data } }));
    for (let i = 0; i < 100 && size === 0; i++) await new Promise((r) => setTimeout(r, 100));
    ws.close();
    expect(size).toBe(data.length);
  }, 30000);
});
