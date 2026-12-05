# ADR 0028 — Stickers y emotes no dependen del perfil de juego

Estado: aceptada · Fecha: 2026-12-05 · Completa el ADR 0023

## Contexto

El ADR 0023 separó «Stickers y emotes» de Juegos solo en lo que se ve, pero todo se seguía guardando dentro del perfil activo
de `profiles.json`. Al cambiar de perfil en Juegos (p. ej. a «perfil nuevo») el panel de stickers se vaciaba, porque las
acciones y eventos pertenecían al perfil anterior.

## Decisión

1. Las acciones con `ambito: "stickers"` y los eventos con desencadenante `stickerEmote` / `emoteSuscriptor` /
   `stickerFanClub` se guardan en su propio archivo `stickers.json`, común a todos los perfiles.
2. El motor ejecuta `acciones/eventos del perfil activo + los de stickers`. Cambiar, crear o borrar perfiles no los toca;
   duplicar un perfil no los copia.
3. La UI no cambia: sigue enviando por los canales `acciones` y `eventos` la lista completa y el sidecar la reparte
   (lo de stickers a `stickers.json`, el resto al perfil activo).
4. Migración automática al arrancar (idempotente): lo de stickers que haya dentro de cualquier perfil pasa a
   `stickers.json`. También pasan las acciones sin ámbito que solo usan eventos de sticker de su perfil. Si un mismo
   id aparece en varios perfiles (copias), vale la versión del perfil activo.

## Consecuencias

- Si dos perfiles tenían configuraciones de stickers distintas con los mismos ids, queda la del perfil activo.
- `profiles.json` ya no incluye stickers: una copia de seguridad del perfil no los lleva; hay que copiar también `stickers.json`.
