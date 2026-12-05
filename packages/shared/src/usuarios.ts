import { z } from "zod";

/**
 * Registro de usuarios del LIVE (ADR 0027). Dominio propio UI↔sidecar, como el catálogo de
 * regalos: no forma parte del LiveEvent ni del contrato del mod. Se llena solo con la gente que
 * aparece en los LIVE reales (comentarios, regalos, entradas, likes…) y alimenta el selector de
 * «Un Usuario Específico» y la tabla de Puntos.
 */
export const UsuarioSchema = z.object({
  /** @usuario de TikTok sin la «@» y en minúsculas. Es la clave: los Eventos se enlazan por ella. */
  handle: z.string().min(1),
  /** Nombre de pila (el que se muestra en TikTok). Se actualiza cada vez que cambia. */
  nombre: z.string(),
  /** Apodo propio del streamer; nunca lo pisa un evento. */
  apodo: z.string().optional(),
  /** Primera y última vez que se vio, en milisegundos. */
  primera: z.number(),
  ultima: z.number(),
});
export type Usuario = z.infer<typeof UsuarioSchema>;

/** Resultado de importar las grabaciones del LIVE. */
export const UsuariosImportResultSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  archivos: z.number().int().nonnegative(),
  nuevos: z.number().int().nonnegative(),
  actualizados: z.number().int().nonnegative(),
});
export type UsuariosImportResult = z.infer<typeof UsuariosImportResultSchema>;

/**
 * Canal WS `usuarios` (UI ↔ sidecar):
 *  - `get-state`          UI → sidecar: pedir la lista.
 *  - `state`              sidecar → UI: la lista vigente.
 *  - `set-apodo`          UI → sidecar: poner o quitar (cadena vacía) el apodo propio.
 *  - `delete`             UI → sidecar: borrar a un usuario del registro.
 *  - `import-recordings`  UI → sidecar: leer las grabaciones guardadas y sumar a sus usuarios.
 *  - `import-result`      sidecar → UI: cómo salió la importación.
 */
export const UsuariosMessageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("get-state") }),
  z.object({ kind: z.literal("state"), usuarios: z.array(UsuarioSchema) }),
  z.object({ kind: z.literal("set-apodo"), handle: z.string().min(1), apodo: z.string() }),
  z.object({ kind: z.literal("delete"), handle: z.string().min(1) }),
  z.object({ kind: z.literal("import-recordings") }),
  z.object({ kind: z.literal("import-result"), result: UsuariosImportResultSchema }),
]);
export type UsuariosMessage = z.infer<typeof UsuariosMessageSchema>;

/** Clave de un usuario: sin «@», sin espacios sobrantes y en minúsculas. */
export function usuarioKey(username: string): string {
  return username.trim().replace(/^@/, "").toLowerCase();
}
