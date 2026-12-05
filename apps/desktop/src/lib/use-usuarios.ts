import type { Usuario, UsuariosImportResult, UsuariosMessage } from "@streamtok/shared";
import { useEffect, useState } from "react";
import type { SidecarClient } from "./ws-client";

// Último registro recibido: al volver a la pantalla la lista ya está y no parpadea.
let last: Usuario[] = [];

/** Registro de usuarios del LIVE (canal WS `usuarios`): lista y resultado de la última importación de grabaciones. */
export function useUsuarios(client: SidecarClient | null): { usuarios: Usuario[]; importResult: UsuariosImportResult | null } {
  const [usuarios, setUsuarios] = useState<Usuario[]>(last);
  const [importResult, setImportResult] = useState<UsuariosImportResult | null>(null);
  useEffect(() => {
    if (!client) return;
    const off = client.on((evt) => {
      if (evt.channel !== "usuarios") return;
      const msg = evt.payload as UsuariosMessage;
      if (msg.kind === "state") {
        last = msg.usuarios;
        setUsuarios(msg.usuarios);
      } else if (msg.kind === "import-result") {
        setImportResult(msg.result);
      }
    });
    client.send("usuarios", { kind: "get-state" });
    return off;
  }, [client]);
  return { usuarios, importResult };
}
