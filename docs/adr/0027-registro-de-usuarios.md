# ADR 0027 — Registro de usuarios del LIVE

Estado: aceptada · Fecha: 2026-12-05 · Sigue el patrón del catálogo de regalos (ADR 0018)

## Contexto

Los Eventos con «Un Usuario Específico» obligaban a teclear el @ a mano. El streamer quiere elegir de una lista a los
usuarios que han estado en sus LIVE (y más adelante usarla en el módulo Puntos y para disparar cosas solo a ciertas personas).

## Decisión

1. **Registro propio del sidecar** (`usuarios.json` en `%APPDATA%\StreamTok`): por usuario `handle` (el @, sin «@» y en
   minúsculas: es la clave), `nombre` (nombre de pila de TikTok), `apodo` opcional, `primera` y `ultima` vez vistos.
   Se alimenta con los eventos de LIVE reales (no con los del Simulador).
2. **El nombre se actualiza, el usuario no.** Si TikTok manda otro nombre de pila se sobrescribe `nombre`; el `apodo` propio
   nunca lo toca un evento. Si el evento no trae nombre se usa el @ como nombre provisional y no pisa uno real.
3. **Los Eventos siguen ligados por @.** El selector del modal guarda solo el @; se busca por nombre, @ o apodo y permite
   escribir un @ que aún no ha aparecido.
4. **Sin fotos.** Solo texto: los enlaces de avatar de TikTok están firmados y caducan, y no hacen falta.
5. **Importar de grabaciones.** Botón en Puntos que lee `recordings/*.jsonl` (de la más vieja a la más nueva, por líneas
   porque pesan cientos de MB) y suma a quien aparezca como objeto con `displayId` + `nickname` en cualquier parte del
   mensaje. No borra nada. Solo recupera lo que las grabaciones contienen (el compactador guarda el primer bloque completo
   de cada viewer, así que normalmente están todos).
6. **Pantalla Puntos** (antes deshabilitada): tabla de usuarios con búsqueda, apodo editable y borrar. Los puntos se
   añadirán después.
7. **Rendimiento.** Escritura a disco agrupada (3 s) y aviso a la pantalla con espera (1,5 s) cuando llegan usuarios nuevos
   o cambian de nombre; apodo y borrar avisan al instante.

## Consecuencias

- La clave es el @: si alguien cambia su @ de TikTok pasa a ser otro usuario y un Evento ligado al @ viejo deja de coincidir.
- Privacidad: a diferencia de la memoria del agente (con caducidad y `!olvidame`), este registro guarda a los usuarios sin
  límite de tiempo; por eso existe el botón de borrar. Cada instalación empieza vacía.
- Sin límite de usuarios; la lista se envía completa por WS (miles de filas son pocos cientos de KB).
