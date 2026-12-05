# ADR 0029 — Avisos globales

Estado: aceptada · Fecha: 2026-12-05

## Contexto

Al probar una acción (▶) el resultado no se mostraba: el código ignoraba la respuesta del mod y el único «feedback» era ver
el efecto en el juego. Si no salía nada, quien probaba no sabía si había hecho algo mal. Los errores de audio tenían su
propio cuadro suelto en la esquina. Las teclas simuladas (próximo parche) y el resto de pruebas necesitan lo mismo.

## Decisión

1. Un solo sistema de avisos para toda la app: `toast.success/info/warning/error(mensaje)` en `lib/toast.ts` y un
   `ToastHost` montado una vez en `App`. Abajo a la derecha, encima de los modales.
2. Colores y duración por tipo: éxito 3 s, info 3,5 s, advertencia 5,5 s, error 8 s. Máximo 4 a la vez (sale el más viejo).
   Con el cursor encima no desaparece; se cierra con ×.
3. **El aviso sale en el mismo momento en que llega el resultado**, no antes ni después. Dice lo que se sabe: «ejecutada» o
   el motivo del fallo (el que devolvió el mod o el sidecar), nunca promete un efecto que solo el juego puede confirmar.
4. Un aviso idéntico mientras sigue visible no se apila: sube su contador («×3») y renueva su tiempo. Así una ráfaga de
   eventos (p. ej. rosas en racha) no tapa la pantalla.
5. Primeros usos: ▶ de Acciones (Juegos) y de Stickers y emotes (`testAccionConAviso`) y errores del reproductor de audio.

## Consecuencias

- Los avisos son solo de la interfaz (se pierden al cerrar la app); no hay historial.
- Para avisos que dependan de eventos del LIVE (no de una acción del usuario) se decidirá aparte qué mostrar, para no
  inundar la pantalla.
