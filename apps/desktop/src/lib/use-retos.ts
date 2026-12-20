import type { Reto, RetoConfig, RetosMessage } from "@streamtok/shared";
import { useCallback, useEffect, useState } from "react";
import type { SidecarClient } from "./ws-client";

// Último estado recibido: al volver a la vista se muestra al instante.
let lastRetos: { retos: Reto[]; offset: number } | null = null;

/** Retos (canal WS `retos`, ADR 0031). `offset` = hora del sidecar − hora de esta PC (normalmente ~0). */
export function useRetos(client: SidecarClient | null) {
  const [data, setData] = useState(lastRetos);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!client) return;
    const off = client.on((evt) => {
      if (evt.channel !== "retos") return;
      const msg = evt.payload as RetosMessage;
      if (msg.kind === "state") {
        lastRetos = { retos: msg.retos, offset: msg.serverNow - Date.now() };
        setData(lastRetos);
        setError(null);
      } else if (msg.kind === "error") {
        setError(msg.message);
      }
    });
    client.send("retos", { kind: "get-state" });
    return off;
  }, [client]);

  const save = useCallback((config: RetoConfig) => client?.send("retos", { kind: "save", config }), [client]);
  const remove = useCallback((id: string) => client?.send("retos", { kind: "remove", id }), [client]);
  const control = useCallback(
    (id: string, op: "add" | "reset" | "finish", value?: number, day?: string) => client?.send("retos", { kind: "reto-control", id, op, value, day }),
    [client],
  );

  return { retos: data?.retos ?? null, offset: data?.offset ?? 0, error, save, remove, control };
}
