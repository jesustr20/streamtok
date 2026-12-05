import type { Accion } from "@streamtok/shared";
import type { SidecarClient } from "./ws-client";
import { toast } from "./toast";

type Params = Record<string, number | string | boolean>;

/**
 * Prueba (▶) de una acción: manda cada comando al sidecar y avisa el resultado en cuanto llega,
 * para que quien prueba vea si salió (verde) o por qué no (rojo). Devuelve true si todos salieron.
 */
export async function testAccionConAviso(
  client: SidecarClient,
  accion: Pick<Accion, "nombre" | "comandos">,
  sanitize: (p: Record<string, unknown>) => Params,
): Promise<boolean> {
  if (accion.comandos.length === 0) {
    toast.warning(`«${accion.nombre}» no tiene comandos que probar.`);
    return false;
  }
  const fallos: string[] = [];
  for (const c of accion.comandos) {
    try {
      const resp = await client.sendManualCommand({ action: c.modActionId, params: sanitize(c.params) });
      if (resp.kind === "error") fallos.push(resp.message);
      else if (!resp.ack.ok) fallos.push(resp.ack.error ?? "el comando no se pudo ejecutar");
    } catch (err) {
      fallos.push((err as Error).message);
    }
  }
  if (fallos.length === 0) {
    toast.success(`«${accion.nombre}» ejecutada.`);
    return true;
  }
  toast.error(`«${accion.nombre}»: ${[...new Set(fallos)].join(" · ")}`);
  return false;
}
