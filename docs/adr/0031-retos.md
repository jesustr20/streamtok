# ADR 0031 — Retos (metas con fecha y hora)

Estado: aceptada · Fecha: 2026-12-20

## Contexto

Las Metas cuentan siempre. Jesús quiere retos como «50 000 monedas de sábado a domingo»: que solo cuenten dentro de un
rango de fecha y hora, que al terminar digan si se cumplió, cuánto se hizo cada día y quién aportó cada día.

## Decisión

1. **Módulo aparte del de Metas** (sub-item «Retos» dentro de Metas), con su propio motor `RetosEngine`, su archivo
   `retos.json` y su canal WS `retos`. No se mezcla con `GoalsEngine` para no tocar lo que ya funciona (un reto tiene
   ventana de tiempo, resultado final y detalle por día; una meta no). La lógica de combos de regalos se repite a
   propósito en vez de refactorizar `goals.ts`.
2. **Ventana**: `startAt`/`endAt` en milisegundos (la app los arma con la fecha y la hora de la PC). Inicio: «empezar
   ahora» (el instante de guardar) o una fecha. Final: una fecha o **libre** (`endAt = null`): el reto termina cuando lo
   terminas tú («Terminar reto») o al llegar a la meta con `closeOnReach`. Solo cuenta lo que llega con
   `startAt ≤ ahora < endAt` y mientras StreamTok está conectado al LIVE.
3. **Días** = día local de la PC (00:00–23:59). Cada día guarda su total y los donadores (`@usuario`, nombre, foto,
   monedas), con tope de 500 donadores por día (se descarta el menor). Los días sin LIVE salen con 0.
4. **Fin**: un tick de 1 s cierra los retos vencidos con `cumplio` / `no-cumplio`; al abrir la app también se cierran los
   que vencieron con la app cerrada. `closeOnReach` (apagado por defecto) cierra el reto en cuanto se llega a la meta; si
   no, sigue contando hasta la fecha final.
5. **Resultado** queda guardado y en pantalla hasta que se borre el reto o se cambien sus fechas (entonces se reabre).
6. **Overlay** `/overlay/reto/<id>` (página propia, `overlay-reto.ts`, solo LEE): en curso = barra fina con las fechas de
   inicio y fin encima y «Quedan X» debajo; terminado = tarjeta «¡SE CUMPLIÓ!» / «NO SE CUMPLIÓ» con el total y una mini
   barra por día. El detalle de donadores NO sale en el overlay, solo en la app.
7. **Pantalla de la app**: formulario, enlaces del overlay con vista previa, y resultados (KPIs, tabla por día con fila
   desplegable de donadores, top de donadores, «Copiar CSV»). Las tablas se desplazan dentro de su tarjeta con las barras
   de la app, cabecera y columna «Día» fijas.

8. **Ajuste manual**: el canal `retos` admite `add` con un número negativo y un `day` opcional (día local). La app lo usa
   en «Ajustar progreso» (pones el total real y se suma o resta la diferencia al día elegido, sin restar más de lo que
   ese día tiene). Sirve también en un reto terminado: el resultado se recalcula.

## Consecuencias

- Sin dependencias nuevas. Sin cambios en `mod-protocol.ts` ni en `live-event.ts`.
- El «historial» es la lista del selector agrupada en Programado / En curso / Terminado. El CSV se copia al portapapeles
  (la descarga de archivos desde el webview de Tauri queda para más adelante).
- Sin LIVE conectado no cuenta nada, aunque la ventana esté abierta.
