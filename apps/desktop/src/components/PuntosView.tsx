import { useState } from "react";
import { usuarioKey, type Usuario } from "@streamtok/shared";
import type { SidecarClient } from "../lib/ws-client";
import { matchesQuery } from "../lib/search";
import { useUsuarios } from "../lib/use-usuarios";
import { Pagination, usePagination } from "./Pagination";
import { usuarioSearchText } from "./UsuarioPicker";

const ACCENT = "#E23A57";

function fecha(ms: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString("es", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * Pantalla «Puntos». Por ahora solo muestra los usuarios que han pasado por tus LIVE (ADR 0027);
 * los puntos llegarán después. La lista se llena sola, y «Importar de grabaciones» suma a quienes
 * ya estaban en tus grabaciones anteriores.
 */
export function PuntosView({ client }: { client: SidecarClient | null }) {
  const { usuarios, importResult } = useUsuarios(client);
  const [search, setSearch] = useState("");
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<{ handle: string; apodo: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const filtered = usuarios.filter((u) => matchesQuery(usuarioSearchText(u), search.startsWith("@") ? search.slice(1) : search));
  const paging = usePagination(filtered, search);

  function importar() {
    if (!client) return;
    setImporting(true);
    client.send("usuarios", { kind: "import-recordings" });
  }
  // el resultado llega por el hook: se apaga el "importando" cuando aparece uno nuevo
  const [lastSeenResult, setLastSeenResult] = useState(importResult);
  if (importResult !== lastSeenResult) {
    setLastSeenResult(importResult);
    setImporting(false);
  }

  function saveApodo() {
    if (!editing) return;
    client?.send("usuarios", { kind: "set-apodo", handle: usuarioKey(editing.handle), apodo: editing.apodo });
    setEditing(null);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18, padding: "28px 32px", maxWidth: 1180 }}>
      <div>
        <span style={eyebrowStyle}>COMUNIDAD</span>
        <h1 style={titleStyle}>Puntos</h1>
        <p style={descStyle}>
          Los usuarios que han pasado por tus LIVE. Se guardan su <b>@usuario</b> y su nombre de pila de TikTok (el nombre se actualiza solo si lo cambian; el @ se mantiene).
          Aquí irán después los puntos de cada uno. Esta lista es la misma que aparece al crear un Evento para «Un Usuario Específico».
        </p>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={importar}
            disabled={importing || !client}
            style={{ ...createButtonStyle, opacity: importing || !client ? 0.6 : 1 }}
            title="Lee tus grabaciones anteriores del LIVE y suma a todos los usuarios que aparecen en ellas"
          >
            {importing ? "Importando…" : "Importar de grabaciones"}
          </button>
          <span style={{ fontSize: 12, color: "#9A9CA5" }}>{usuarios.length} usuario(s)</span>
        </div>
        <div style={searchBoxStyle}>
          <span style={{ color: "#5B5D66", fontSize: 12, marginRight: 6 }}>⌕</span>
          <input style={searchInputStyle} value={search} placeholder="Buscar usuario…" onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {importResult && (
        <div
          role="status"
          style={{
            padding: "10px 12px",
            background: importResult.ok ? "#14231C" : "#2A1416",
            border: `1px solid ${importResult.ok ? "#1F6B4A" : ACCENT}`,
            borderRadius: 8,
            color: importResult.ok ? "#9BE3C2" : "#F4A5B4",
            fontSize: 12.5,
          }}
        >
          {importResult.message}
        </div>
      )}

      <div style={tableContainerStyle}>
        <table style={{ ...tableStyle, minWidth: 820 }}>
          <colgroup>
            <col style={{ width: "24%" }} />
            <col style={{ width: "20%" }} />
            <col style={{ width: "20%" }} />
            <col style={{ width: "17%" }} />
            <col style={{ width: "17%" }} />
            <col style={{ width: "2%" }} />
          </colgroup>
          <thead>
            <tr style={headerRowStyle}>
              <th style={thStyle}>Nombre</th>
              <th style={thStyle}>Usuario</th>
              <th style={thStyle}>Apodo</th>
              <th style={thStyle}>Primera vez</th>
              <th style={thStyle}>Última vez</th>
              <th style={thStyle} />
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} style={emptyStyle}>
                  {usuarios.length === 0
                    ? "Aún no hay usuarios. Aparecen solos cuando alguien entra, comenta o regala en tu LIVE; o usa «Importar de grabaciones»."
                    : "Ningún usuario coincide con la búsqueda."}
                </td>
              </tr>
            ) : (
              paging.pageItems.map((u: Usuario) => (
                <tr key={u.handle}>
                  <td style={{ ...tdStyle, fontWeight: 600, whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{u.nombre}</td>
                  <td style={{ ...tdStyle, color: "#9A9CA5", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>@{u.handle}</td>
                  <td style={tdStyle}>
                    {editing?.handle === u.handle ? (
                      <input
                        autoFocus
                        value={editing.apodo}
                        maxLength={40}
                        placeholder="Apodo (opcional)"
                        onChange={(e) => setEditing({ handle: u.handle, apodo: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveApodo();
                          if (e.key === "Escape") setEditing(null);
                        }}
                        onBlur={saveApodo}
                        style={apodoInputStyle}
                      />
                    ) : (
                      <button type="button" title="Editar apodo" onClick={() => setEditing({ handle: u.handle, apodo: u.apodo ?? "" })} style={apodoButtonStyle}>
                        {u.apodo ?? <span style={{ color: "#5B5D66" }}>—</span>} <span style={{ color: "#5B7CFA" }}>✎</span>
                      </button>
                    )}
                  </td>
                  <td style={{ ...tdStyle, color: "#9A9CA5", fontSize: 11.5, whiteSpace: "nowrap" }}>{fecha(u.primera)}</td>
                  <td style={{ ...tdStyle, color: "#9A9CA5", fontSize: 11.5, whiteSpace: "nowrap" }}>{fecha(u.ultima)}</td>
                  <td style={tdStyle}>
                    {confirmDelete === u.handle ? (
                      <span style={{ display: "flex", gap: 6, whiteSpace: "nowrap" }}>
                        <button
                          type="button"
                          onClick={() => {
                            client?.send("usuarios", { kind: "delete", handle: u.handle });
                            setConfirmDelete(null);
                          }}
                          style={{ ...iconButtonStyle, color: "#E5484D", fontWeight: 700 }}
                        >
                          Borrar
                        </button>
                        <button type="button" onClick={() => setConfirmDelete(null)} style={{ ...iconButtonStyle, color: "#9A9CA5" }}>
                          Cancelar
                        </button>
                      </span>
                    ) : (
                      <button type="button" title="Quitar del registro (si vuelve a un LIVE, se anota de nuevo)" onClick={() => setConfirmDelete(u.handle)} style={{ ...iconButtonStyle, color: "#E5484D" }}>
                        🗑
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Pagination page={paging.page} pageCount={paging.pageCount} onChange={paging.setPage} />
    </div>
  );
}

const eyebrowStyle: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: "#5B7CFA", letterSpacing: "0.06em" };
const titleStyle: React.CSSProperties = { margin: "4px 0 0", fontFamily: "'Space Grotesk', sans-serif", fontSize: 26, fontWeight: 700 };
const descStyle: React.CSSProperties = { margin: "8px 0 0", fontSize: 12.5, color: "#9A9CA5", lineHeight: 1.6, maxWidth: 760 };
const createButtonStyle: React.CSSProperties = {
  padding: "0 14px",
  height: 34,
  background: ACCENT,
  color: "#FFFFFF",
  borderRadius: 8,
  fontSize: 12,
  fontWeight: 700,
  whiteSpace: "nowrap",
  cursor: "pointer",
  border: "none",
};
const searchBoxStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  background: "#0E0F12",
  border: "1px solid #2A2C33",
  borderRadius: 8,
  padding: "0 12px",
  height: 32,
  width: 220,
  boxSizing: "border-box",
};
const searchInputStyle: React.CSSProperties = {
  flex: 1,
  background: "transparent",
  border: "none",
  color: "#F4F4F5",
  fontSize: 11.5,
  padding: 0,
  minWidth: 0,
  outline: "none",
  fontFamily: "'Manrope', sans-serif",
};
const tableContainerStyle: React.CSSProperties = { border: "1px solid #2A2C33", borderRadius: 10, overflow: "hidden", overflowX: "auto", background: "#17181D" };
const tableStyle: React.CSSProperties = { width: "100%", borderCollapse: "collapse", tableLayout: "fixed" };
const headerRowStyle: React.CSSProperties = { background: "#0E0F12" };
const thStyle: React.CSSProperties = {
  textAlign: "left",
  fontSize: 10,
  fontWeight: 700,
  color: "#6B6D76",
  textTransform: "uppercase",
  letterSpacing: "0.03em",
  padding: "9px 12px",
  whiteSpace: "nowrap",
  boxSizing: "border-box",
};
const tdStyle: React.CSSProperties = {
  fontSize: 12,
  padding: "10px 12px",
  borderTop: "1px solid #22242B",
  overflow: "hidden",
  boxSizing: "border-box",
  verticalAlign: "middle",
};
const emptyStyle: React.CSSProperties = { padding: 22, color: "#5B5D66", fontSize: 12.5, textAlign: "center" };
const iconButtonStyle: React.CSSProperties = { background: "none", border: "none", color: "#5B7CFA", fontSize: 12, cursor: "pointer", padding: "0 2px" };
const apodoButtonStyle: React.CSSProperties = { background: "none", border: "none", color: "#F4F4F5", fontSize: 12, cursor: "pointer", padding: 0, fontFamily: "inherit" };
const apodoInputStyle: React.CSSProperties = {
  width: "100%",
  background: "#0E0F12",
  border: "1px solid #2A2C33",
  borderRadius: 6,
  color: "#F4F4F5",
  fontSize: 12,
  padding: "4px 8px",
  outline: "none",
  boxSizing: "border-box",
  fontFamily: "inherit",
};
