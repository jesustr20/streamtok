import { ModHelloPayloadSchema, type ModHelloPayload } from "@streamtok/shared";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { GestionarPerfiles } from "./components/GestionarPerfiles";
import { InicioView } from "./components/InicioView";
import { ModDetalle } from "./components/ModDetalle";
import { ModsLibrary } from "./components/ModsLibrary";
import { OverlaysView } from "./components/OverlaysView";
import { Sidebar } from "./components/Sidebar";
import { TemporizadorView } from "./components/TemporizadorView";
import { AlertasView } from "./components/AlertasView";
import { DuelosView } from "./components/DuelosView";
import { AgenteView } from "./components/AgenteView";
import { TopsView } from "./components/TopsView";
import { MetasView } from "./components/MetasView";
import { WinsView } from "./components/WinsView";
import { StickersView } from "./components/StickersView";
import { PuntosView } from "./components/PuntosView";
import { SidecarClient } from "./lib/ws-client";
import { useAudioPlayer } from "./lib/use-audio";

export type ViewId = "inicio" | "juegos" | "juego-detalle" | "gestionar-perfiles" | "overlays" | "temporizador" | "wins" | "metas" | "alertas" | "duelos" | "tops" | "agente" | "stickers" | "puntos";

export function App() {
  const [catalog, setCatalog] = useState<ModHelloPayload | null>(null);
  // "live" = viene de un mod-hello real por WS ahora mismo; "cached" = del
  // catalog.json offline (disco/último Release), sin el mod abierto. Ver
  // ADR 0006 — el cache siempre es reemplazable, nunca fuente de verdad.
  const [catalogSource, setCatalogSource] = useState<"live" | "cached" | null>(null);
  const [client, setClient] = useState<SidecarClient | null>(null);
  const [view, setView] = useState<ViewId>("inicio");
  // Qué meta se ve en la pantalla Metas: "rotativa", "personalizadas" o el id de una de fábrica.
  const [metaSel, setMetaSel] = useState("rotativa");
  const [alertSel, setAlertSel] = useState("comunidad");
  const [duelSel, setDuelSel] = useState("regalo-vs-regalo");
  const [topSel, setTopSel] = useState("gifters");
  // Reproductor de la acción "Play Audio" (ADR 0019): vive en la raíz para sonar estés en la pantalla que estés.
  const audioPlayer = useAudioPlayer(client);

  useEffect(() => {
    // Catálogo offline: se pide apenas arranca la app, independientemente
    // de si el mod está corriendo. Si el payload no calza con el schema del
    // contrato, se descarta en vez de mostrar algo corrupto (ADR 0006).
    (async () => {
      try {
        const raw = await invoke<string | null>("get_action_catalog");
        if (!raw) return;
        const parsed = ModHelloPayloadSchema.parse(JSON.parse(raw));
        setCatalog((current) => current ?? parsed);
        setCatalogSource((current) => current ?? "cached");
      } catch {
        // Sin red y sin cache previo, o JSON que no calza con el contrato:
        // seguimos sin catálogo hasta que conecte el mod en vivo.
      }
    })();
  }, []);

  useEffect(() => {
    const c = new SidecarClient();
    setClient(c);
    // El sidecar reenvía "mod-hello" tal cual el mod lo manda — sin canales
    // aparte inventados para la UI (ver mod-bridge.ts).
    const off = c.on((evt) => {
      if (evt.channel === "mod-hello") {
        const payload = evt.payload as ModHelloPayload;
        setCatalog(payload);
        setCatalogSource("live");
        // El mod-hello en vivo es la fuente más autoritativa que hay — pisa
        // el cache en disco sin esperar al próximo Release (ADR 0006).
        void invoke("cache_action_catalog", { catalogJson: JSON.stringify(payload) });
      }
    });
    return () => {
      off();
      c.destroy();
    };
  }, []);

  return (
    <div
      style={{
        display: "flex",
        height: "100vh",
        overflow: "hidden",
        background: "#0E0F12",
        color: "#F4F4F5",
        fontFamily: "'Manrope', sans-serif",
      }}
    >
      <Sidebar
        view={view}
        client={client}
        onNavigate={setView}
        metaSel={metaSel}
        onSelectMeta={(id) => {
          setMetaSel(id);
          setView("metas");
        }}
        alertSel={alertSel}
        onSelectAlert={(id) => {
          setAlertSel(id);
          setView("alertas");
        }}
        duelSel={duelSel}
        topSel={topSel}
        onSelectTop={(id) => {
          setTopSel(id);
          setView("tops");
        }}
        onSelectDuel={(id) => {
          setDuelSel(id);
          setView("duelos");
        }}
      />

      <main
        style={{
          flex: 1,
          padding: "32px 40px 60px",
          display: "flex",
          flexDirection: "column",
          boxSizing: "border-box",
          minWidth: 0,
          minHeight: 0,
          overflowY: "auto",
        }}
      >
        {view === "inicio" && <InicioView client={client} onGoJuegos={() => setView("juegos")} />}
        {view === "juegos" && (
          <ModsLibrary catalog={catalog} onOpenMod={() => setView("juego-detalle")} />
        )}
        {view === "juego-detalle" && (
          <ModDetalle
            catalog={catalog}
            catalogSource={catalogSource}
            client={client}
            onBack={() => setView("juegos")}
            onGestionarPerfiles={() => setView("gestionar-perfiles")}
          />
        )}
        {view === "gestionar-perfiles" && (
          <GestionarPerfiles client={client} onBack={() => setView("juego-detalle")} />
        )}
        {view === "overlays" && <OverlaysView client={client} onOpenWins={() => setView("wins")} />}
        {view === "temporizador" && <TemporizadorView client={client} />}
        {view === "wins" && <WinsView client={client} onCustomize={() => setView("overlays")} />}
        {view === "metas" && <MetasView client={client} selected={metaSel} />}
        {view === "alertas" && <AlertasView client={client} selected={alertSel} />}
        {view === "duelos" && <DuelosView client={client} selected={duelSel} />}
        {view === "tops" && <TopsView client={client} selected={topSel} />}
        {view === "agente" && <AgenteView client={client} />}
        {view === "stickers" && <StickersView client={client} catalog={catalog} />}
        {view === "puntos" && <PuntosView client={client} />}
      </main>
      {audioPlayer.error && (
        <div
          role="alert"
          style={{
            position: "fixed",
            right: 20,
            bottom: 20,
            maxWidth: 360,
            zIndex: 300,
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            padding: "10px 14px",
            background: "#17181D",
            border: "1px solid #B3261E",
            borderRadius: 10,
            color: "#F4F4F5",
            fontSize: 12,
            lineHeight: 1.5,
            boxShadow: "0 12px 40px #00000080",
          }}
        >
          <span style={{ flex: 1 }}>{audioPlayer.error}</span>
          <button
            type="button"
            onClick={audioPlayer.dismiss}
            style={{ background: "none", border: "none", color: "#9A9CA5", cursor: "pointer", fontSize: 14 }}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
