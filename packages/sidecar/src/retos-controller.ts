import type { WebSocket } from "ws";
import { RetoConfigSchema, RetosMessageSchema } from "@streamtok/shared";
import type { RetosEngine } from "./retos.js";
import { formatZodError } from "./mapping-rules.js";
import type { StreamTokWsServer } from "./ws-server.js";

/**
 * Canal WS `retos` (ADR 0031): reparte los retos a la UI y al overlay y recibe la gestión desde la UI.
 * Los overlays solo LEEN, por convención (el servidor WS no autentica; ver ADR 0011).
 */
export class RetosController {
  constructor(
    private server: StreamTokWsServer,
    private retos: RetosEngine,
  ) {
    this.server.on("client-connected", (socket) => this.sendStateTo(socket));
    this.server.onChannel("retos", (payload, socket) => this.handle(payload, socket));
    this.retos.on("state", () => this.server.broadcast("retos", this.statePayload()));
  }

  private statePayload() {
    return { kind: "state" as const, retos: this.retos.getRetos(), serverNow: Date.now() };
  }

  private sendStateTo(socket: WebSocket) {
    this.server.sendTo(socket, "retos", this.statePayload());
  }

  private error(socket: WebSocket, message: string) {
    this.server.sendTo(socket, "retos", { kind: "error", message });
  }

  private handle(payload: unknown, socket: WebSocket) {
    const parsed = RetosMessageSchema.safeParse(payload);
    if (!parsed.success) {
      if ((payload as { kind?: unknown } | null)?.kind === "save") {
        const cfg = RetoConfigSchema.safeParse((payload as { config?: unknown }).config);
        this.error(socket, cfg.success ? "mensaje save inválido" : formatZodError(cfg.error));
      }
      return;
    }
    const msg = parsed.data;
    switch (msg.kind) {
      case "get-state":
        this.sendStateTo(socket);
        return;
      case "save":
        this.retos.save(msg.config);
        return;
      case "remove":
        this.retos.remove(msg.id);
        return;
      case "reto-control":
        if (!this.retos.control(msg.id, msg.op, msg.value, msg.day)) this.error(socket, `no existe el reto "${msg.id}"`);
        return;
      default:
        return; // `state` y `error` los emite el sidecar
    }
  }
}
