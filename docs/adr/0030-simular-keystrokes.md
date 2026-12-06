# ADR 0030 — Simular teclas (Keystrokes)

Estado: aceptada · Fecha: 2026-12-05

## Contexto

Muchos juegos no tienen mod: se controlan con teclado y ratón. Para que el chat o los regalos hagan algo en ellos, una
Acción tiene que poder pulsar teclas, escribir texto o hacer clics en el PC del streamer, como hacen TikFinity e
Interactive.

## Decisión

1. **Nuevo comando interno** `app.keystrokes.send` dentro de las Acciones (casilla «Simular Keystrokes» en «¿Qué deseas
   realizar?»), igual que Play Audio. Su configuración viaja como JSON en `params.config` (los params solo admiten
   número, texto o booleano).
2. **Quien pulsa es el sidecar**, no la interfaz: con `koffi` llama a `SendInput` de Windows con scancodes (los juegos que
   leen el teclado a bajo nivel ignoran las teclas «normales»). Dependencia nueva: `koffi` (binarios nativos por
   plataforma como paquetes opcionales). En Linux/macOS el comando responde que solo funciona en Windows.
3. **Una sola cola, una secuencia a la vez** (hay un solo teclado). Las teclas no salen «todas juntas»: 100 zombies son
   100 ejecuciones que salen una tras otra. `Máximo en cola` descarta lo que sobre; `Añadir a la cola` apagado descarta
   una ejecución idéntica a la que ya corre.
4. **«Solo si está al frente»**: el título de la ventana activa debe contener el texto elegido. Se comprueba al aceptar la
   ejecución (aviso rojo inmediato) y antes de cada repetición (si el juego pierde el frente, se corta).
5. **Seguridad**: nunca se envían la tecla Windows, Alt+F4, Alt+Tab ni Ctrl+Esc. Botón «Detener teclas» (parada de
   emergencia): vacía la cola y suelta todo lo pulsado.
6. **Avisos**: coinciden con el momento en que se aceptan o rechazan las teclas (ADR 0029). Dicen «Teclas enviadas»,
   no que el juego reaccionó. Desde el LIVE se agrupan con «×N»; los errores salen siempre.
7. Marcadores en textos: `{nombre}`, `{usuario}`, `{repeatcount}`, `{coins}`.

## Límites conocidos

- Si el juego corre como administrador, StreamTok también debe hacerlo (UIPI de Windows).
- Juegos con anti-trampas pueden sancionar entradas simuladas: es riesgo del streamer.
- Un juego lee el teclado una vez por cuadro: pulsaciones de menos de ~30 ms pueden perderse.
- Los clics van donde esté el cursor; no se mueve el ratón.
- No se pudo probar `SendInput` en Linux: la prueba real es en Windows.
