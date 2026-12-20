import { METRIC_ICONS_JS } from "./overlay-pages.js";

/**
 * Página del overlay de un Reto (`/overlay/reto/<id>`, ADR 0031). Fondo transparente, para pegarla como
 * fuente web en TikTok LIVE Studio u OBS. Tiene tres estados: programado y en curso (barra con las fechas
 * de inicio y fin encima) y terminado (tarjeta con «SE CUMPLIÓ» o «NO SE CUMPLIÓ», el total y las monedas por día).
 *
 * El JavaScript va en una cadena: sin acentos graves ni "${" (lo comprueba la prueba de la página).
 */

const RETO_CSS = `
  html, body { margin: 0; background: transparent; overflow: hidden; font-family: "Segoe UI", system-ui, sans-serif; color: var(--text, #fff); }
  #root { display: inline-block; min-width: 520px; padding: 8px; box-sizing: border-box; zoom: var(--scale, 1); }
  .hidden { display: none !important; }
  .dates { display: flex; justify-content: space-between; gap: 16px; font: 600 15px/1.25 "Segoe UI", sans-serif; color: #f2dda0;
    text-shadow: 0 1px 3px rgba(0,0,0,.7); margin: 0 4px 8px 78px; }
  .dates span:last-child { text-align: right; }
  .row { display: flex; align-items: center; gap: 14px; }
  .ico { width: 64px; height: 64px; flex: none; filter: drop-shadow(0 2px 3px rgba(0,0,0,.45)); }
  .ico svg { width: 100%; height: 100%; display: block; }
  .pill { position: relative; flex: 1; min-width: 560px; height: 56px; border-radius: 28px; overflow: hidden;
    background: var(--bg, var(--accent, #2a9d8f)); box-shadow: 0 2px 6px rgba(0,0,0,.35); }
  #fill { position: absolute; left: 0; top: 0; bottom: 0; width: 0; background: linear-gradient(180deg, rgba(255,255,255,.42), rgba(255,255,255,.22)); }
  #fill::after { content: ""; position: absolute; inset: 0; background: linear-gradient(100deg, transparent 35%, rgba(255,255,255,.35) 50%, transparent 65%);
    transform: translateX(-100%); animation: shine 3.2s ease-in-out infinite; }
  @keyframes shine { 0%, 55% { transform: translateX(-100%); } 100% { transform: translateX(100%); } }
  body.ready #fill { transition: width .4s ease; }
  #ptxt { position: relative; display: block; text-align: center; font: 700 26px/56px "Segoe UI", system-ui, sans-serif; white-space: nowrap;
    color: var(--text, #fff); text-shadow: 0 1px 3px rgba(0,0,0,.45); padding: 0 16px; }
  .left { text-align: center; margin-left: 78px; font: 600 15px/1.2 "Segoe UI", sans-serif; color: #f2dda0; margin-top: 8px; text-shadow: 0 1px 3px rgba(0,0,0,.7); }
  .card { border-radius: 18px; padding: 14px 18px 12px; text-align: center; border: 3px solid; display: grid; gap: 6px; }
  .card.ok { background: rgba(15,42,27,.94); border-color: #2e9c5c; }
  .card.no { background: rgba(42,18,20,.94); border-color: #a83b3b; }
  .kick { font: 600 14px/1.2 "Segoe UI", sans-serif; letter-spacing: 1px; text-transform: uppercase; }
  .ok .kick { color: #a8ddbd; } .no .kick { color: #f2a9a9; }
  .big { font: 800 40px/1.05 "Segoe UI", sans-serif; }
  .ok .big { color: #6ee7a0; } .no .big { color: #ff8a8a; }
  .rtitle { font: 600 20px/1.2 "Segoe UI", sans-serif; }
  .total { font: 800 30px/1.1 "Segoe UI", sans-serif; font-variant-numeric: tabular-nums; }
  .total i { font-style: normal; opacity: .55; font-size: 22px; margin-left: 6px; }
  .mini { display: flex; align-items: flex-end; justify-content: center; gap: 4px; height: 56px; }
  .mini b { display: block; width: 22px; max-width: 30px; flex: 1; border-radius: 4px 4px 0 0; min-height: 2px; }
  .ok .mini b { background: #2e9c5c; } .ok .mini b.top { background: #6ee7a0; }
  .no .mini b { background: #a83b3b; } .no .mini b.top { background: #ff8a8a; }
  .lbl { display: flex; justify-content: center; gap: 4px; font: 600 12px/1 "Segoe UI", sans-serif; color: #c4c5cc; }
  .lbl span { width: 22px; max-width: 30px; flex: 1; text-align: center; }
  .foot { font: 600 15px/1.2 "Segoe UI", sans-serif; }
  .ok .foot { color: #a8ddbd; } .no .foot { color: #f2a9a9; }
`;

const RETO_BODY = `
  <div id="root" class="hidden">
    <div id="live">
      <div class="dates"><span id="d1"></span><span id="d2"></span></div>
      <div class="row"><span class="ico" id="ico"></span><div class="pill"><div id="fill"></div><span id="ptxt"></span></div></div>
      <div class="left" id="left"></div>
    </div>
    <div id="end" class="card hidden">
      <div class="kick" id="kick"></div>
      <div class="big" id="verdict"></div>
      <div class="rtitle" id="rtitle"></div>
      <div class="total"><span id="tot"></span><i id="tg"></i></div>
      <div class="mini" id="mini"></div>
      <div class="lbl" id="lbl"></div>
      <div class="foot" id="foot"></div>
    </div>
  </div>
`;

const RETO_JS = `
(function () {
  var WS_PORT = __WS_PORT__;
  var RETO_ID = __RETO_ID__;
  var UNITS = { coins: "Monedas", gifts: "Regalos", likes: "Likes", follows: "Seguidores", shares: "Compartidos", subscribes: "Super Fans", comments: "Comentarios" };
  var DAYS = ["D", "L", "M", "M", "J", "V", "S"];
  __ICONS__
  var q = new URLSearchParams(location.search);
  var reto = null, offset = 0, retry = 0, ws = null;
  var $ = function (id) { return document.getElementById(id); };
  var nf = function (n) { return Number(n).toLocaleString("es"); };

  function stamp(ms) {
    var d = new Date(ms);
    var day = d.toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" }).replace(/\\./g, "");
    var hm = d.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit", hour12: false });
    return day + " \\u00b7 " + hm;
  }
  function remaining(endAt, now) {
    var min = Math.floor(Math.max(0, endAt - now) / 60000), d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
    if (d > 0) return d + " d " + h + " h";
    if (h > 0) return h + " h " + m + " min";
    return m + " min";
  }
  function dayKey(ms) {
    var d = new Date(ms);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function applyStyle(style) {
    var root = document.documentElement.style;
    var vars = { "--text": style.textColor, "--accent": style.accentColor };
    for (var k in vars) { if (vars[k]) root.setProperty(k, vars[k]); else root.removeProperty(k); }
    root.setProperty("--scale", style.scale || 1);
  }

  function render() {
    var rootEl = $("root");
    if (!reto) { rootEl.classList.add("hidden"); return; }
    rootEl.classList.remove("hidden");
    var c = reto.config, s = reto.state, now = Date.now() + offset;
    applyStyle(c.style || {});
    var finished = !!s.finished || (c.endAt !== null && now >= c.endAt);
    var endMs = c.endAt !== null ? c.endAt : (s.finished ? s.finished.at : now);
    $("live").classList.toggle("hidden", finished);
    $("end").classList.toggle("hidden", !finished);
    var unit = UNITS[c.metric] || "";
    if (!finished) {
      $("d1").textContent = "Inicio: " + stamp(c.startAt);
      $("d2").textContent = c.endAt === null ? "Sin fecha final" : "Fin: " + stamp(c.endAt);
      var p = c.target > 0 ? Math.max(0, Math.min(100, (s.total / c.target) * 100)) : 0;
      $("fill").style.width = p + "%";
      $("ico").innerHTML = ICONS[c.metric] || "";
      $("ptxt").textContent = (c.title ? c.title + " - " : "") + Math.floor(p) + "% " + unit;
      $("left").textContent = now < c.startAt ? "Empieza en " + remaining(c.startAt, now) : c.endAt === null ? "" : "Quedan " + remaining(c.endAt, now);
      setTimeout(function () { document.body.classList.add("ready"); }, 50);
      return;
    }
    var ok = s.finished ? s.finished.result === "cumplio" : s.total >= c.target;
    var card = $("end");
    card.className = "card " + (ok ? "ok" : "no");
    $("kick").textContent = "Reto terminado \\u00b7 " + stamp(c.startAt).split(" \\u00b7 ")[0] + " \\u2192 " + stamp(endMs).split(" \\u00b7 ")[0];
    $("verdict").textContent = ok ? "\\u00a1SE CUMPLI\\u00d3!" : "NO SE CUMPLI\\u00d3";
    $("rtitle").textContent = c.title || "";
    $("rtitle").classList.toggle("hidden", !c.title);
    $("tot").textContent = nf(s.total);
    $("tg").textContent = "/ " + nf(c.target);
    var byDay = {};
    for (var i = 0; i < s.days.length; i++) byDay[s.days[i].day] = s.days[i].total;
    var rows = [], cur = new Date(c.startAt);
    cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate());
    var last = dayKey(endMs);
    for (var n = 0; n < 60; n++) {
      var key = dayKey(cur.getTime());
      rows.push({ key: key, dow: cur.getDay(), total: byDay[key] || 0, date: new Date(cur.getTime()) });
      if (key >= last) break;
      cur.setDate(cur.getDate() + 1);
    }
    var max = 1, best = null;
    for (var j = 0; j < rows.length; j++) { if (rows[j].total > max) max = rows[j].total; if (!best || rows[j].total > best.total) best = rows[j]; }
    var mini = $("mini"), lbl = $("lbl");
    mini.innerHTML = ""; lbl.innerHTML = "";
    for (var k = 0; k < rows.length; k++) {
      var b = document.createElement("b");
      b.style.height = Math.max(2, Math.round((rows[k].total / max) * 56)) + "px";
      if (rows[k] === best && best.total > 0) b.className = "top";
      mini.appendChild(b);
      var sp = document.createElement("span");
      sp.textContent = DAYS[rows[k].dow];
      lbl.appendChild(sp);
    }
    if (ok) {
      $("foot").textContent = best && best.total > 0
        ? "Mejor d\\u00eda: " + best.date.toLocaleDateString("es", { weekday: "short", day: "numeric" }).replace(/\\./g, "") + " \\u00b7 " + nf(best.total)
        : "";
    } else {
      $("foot").textContent = "Faltaron " + nf(Math.max(0, c.target - s.total)) + " " + unit.toLowerCase();
    }
  }

  function pick(list) {
    for (var i = 0; i < list.length; i++) { if (!RETO_ID || list[i].config.id === RETO_ID) return list[i]; }
    return null;
  }
  function schedule() { retry = Math.min(retry + 1, 6); setTimeout(connect, 500 * retry); }
  function connect() {
    try { ws = new WebSocket("ws://localhost:" + WS_PORT); } catch (e) { schedule(); return; }
    ws.onopen = function () { retry = 0; ws.send(JSON.stringify({ channel: "retos", payload: { kind: "get-state" } })); };
    ws.onmessage = function (ev) {
      try {
        var m = JSON.parse(ev.data);
        if (m.channel !== "retos" || !m.payload || m.payload.kind !== "state") return;
        offset = m.payload.serverNow - Date.now();
        reto = pick(m.payload.retos);
        render();
        document.documentElement.setAttribute("data-ready", "1");
      } catch (e) {}
    };
    ws.onclose = schedule;
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
  }
  setInterval(render, 1000);
  connect();
})();
`;

/** Página completa del overlay de un reto (`id` vacío = el primero). */
export function retoPage(wsPort: number, id: string): string {
  const js = RETO_JS.replace("__ICONS__", METRIC_ICONS_JS).replace("__WS_PORT__", String(Math.trunc(wsPort))).replace("__RETO_ID__", JSON.stringify(id).replace(/</g, "\\u003c"));
  return `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>StreamTok overlay reto</title>
<style>${RETO_CSS}</style>
</head>
<body>
${RETO_BODY}
<script>${js}</script>
</body></html>`;
}
