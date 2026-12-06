import type { KeystrokesMessage } from "@streamtok/shared";
import { useEffect, useState } from "react";
import { toast } from "./toast";
import type { SidecarClient } from "./ws-client";

export interface KeystrokesState {
  available: boolean;
  running: boolean;
  pending: number;
}

let last: KeystrokesState = { available: true, running: false, pending: 0 };

/** Estado de la cola de teclas (canal WS `keystrokes`) y la parada de emergencia. */
export function useKeystrokes(client: SidecarClient | null) {
  const [state, setState] = useState(last);
  useEffect(() => {
    if (!client) return;
    const off = client.on((evt) => {
      if (evt.channel !== "keystrokes") return;
      const msg = evt.payload as KeystrokesMessage;
      if (msg.kind === "state") {
        last = { available: msg.available, running: msg.running, pending: msg.pending };
        setState(last);
      }
    });
    client.send("keystrokes", { kind: "get-state" });
    return off;
  }, [client]);
  return { ...state, stop: () => client?.send("keystrokes", { kind: "stop" }) };
}

/** Avisos globales de las teclas, para estés en la pantalla que estés: salen al mismo tiempo que se pulsa (o no). */
export function useKeystrokesAlerts(client: SidecarClient | null) {
  useEffect(() => {
    if (!client) return;
    return client.on((evt) => {
      if (evt.channel !== "keystrokes") return;
      const msg = evt.payload as KeystrokesMessage;
      if (msg.kind === "error") toast.error(msg.message);
      else if (msg.kind === "sent") toast.success("Teclas enviadas");
    });
  }, [client]);
}

/** Pide el título de la ventana que esté activa dentro de 3 s. Devuelve una función para cancelar. */
export function captureWindow(client: SidecarClient, onTitle: (title: string) => void): () => void {
  const off = client.on((evt) => {
    if (evt.channel !== "keystrokes") return;
    const msg = evt.payload as KeystrokesMessage;
    if (msg.kind === "window") {
      off();
      onTitle(msg.title);
    }
  });
  client.send("keystrokes", { kind: "capture-window" });
  return off;
}
