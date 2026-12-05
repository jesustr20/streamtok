import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usuarioKey, type Usuario } from "@streamtok/shared";
import { matchesQuery } from "../lib/search";

/** Texto con el que se busca a un usuario: nombre, @ y apodo (se encuentra por cualquiera de los tres). */
export function usuarioSearchText(u: Usuario): string {
  return `${u.nombre} @${u.handle} ${u.apodo ?? ""}`;
}

/**
 * Lista desplegable de usuarios vistos en los LIVE, con caja «Buscar usuario…» dentro (como el selector de regalos).
 * El valor guardado es el @usuario (sin «@»), así el Evento sigue ligado al usuario aunque cambie su nombre de pila.
 * Si lo que se escribe no está en la lista, se ofrece usarlo tal cual (un usuario que aún no ha aparecido).
 */
export function UsuarioPicker({
  value,
  usuarios,
  onChange,
  placeholder = "Elegir usuario…",
}: {
  value: string;
  usuarios: Usuario[];
  onChange: (handle: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hovered, setHovered] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<React.CSSProperties | null>(null);

  const key = usuarioKey(value);
  const selected = key ? usuarios.find((u) => u.handle === key) : undefined;
  const filtered = usuarios.filter((u) => matchesQuery(usuarioSearchText(u), query));
  const typed = usuarioKey(query);
  const canUseTyped = typed !== "" && !/\s/.test(typed) && !usuarios.some((u) => u.handle === typed);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setPos(null);
    }
  }, [open]);
  useEffect(() => {
    if (pos) inputRef.current?.focus();
  }, [pos]);

  useEffect(() => {
    if (!open) return;
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 12;
    const up = below < 220 && r.top > below;
    const maxHeight = Math.max(140, Math.min(300, (up ? r.top : below) - 8));
    setPos(
      up
        ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 4, maxHeight }
        : { left: r.left, width: r.width, top: r.bottom + 4, maxHeight },
    );
    const close = (e: Event) => {
      if (e.target instanceof Node && listRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  function pick(handle: string) {
    onChange(handle);
    setOpen(false);
  }

  return (
    <div style={{ position: "relative" }}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{ ...triggerStyle, color: key ? "#F4F4F5" : "#5B5D66" }}
      >
        <span style={labelStyle}>
          {key ? (
            <>
              {selected && <span>{selected.apodo ?? selected.nombre} </span>}
              <span style={{ color: "#9A9CA5" }}>@{key}</span>
              {!selected && <span style={{ color: "#5B5D66" }}> (aún no ha aparecido en tus LIVE)</span>}
            </>
          ) : (
            placeholder
          )}
        </span>
        <span style={{ fontSize: 11, color: "#5B5D66" }}>▾</span>
      </button>

      {open && pos && createPortal(
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 1000 }} onClick={() => setOpen(false)} />
          <div ref={listRef} style={{ ...dropdownStyle, ...pos }}>
            <input
              ref={inputRef}
              value={query}
              placeholder="Buscar usuario por nombre o @…"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setOpen(false);
                if (e.key === "Enter") {
                  if (filtered[0]) pick(filtered[0].handle);
                  else if (canUseTyped) pick(typed);
                }
              }}
              style={searchStyle}
            />
            <div style={{ overflowY: "auto", display: "flex", flexDirection: "column" }}>
              {canUseTyped && (
                <button type="button" onClick={() => pick(typed)} style={{ ...optionStyle, color: "#5B7CFA" }}>
                  Usar «@{typed}» tal cual
                </button>
              )}
              {filtered.length === 0 && !canUseTyped ? (
                <div style={{ padding: "8px", fontSize: 11.5, color: "#5B5D66" }}>
                  {usuarios.length === 0
                    ? "Aún no hay usuarios. Aparecen solos cuando entran a tu LIVE, o impórtalos en Puntos."
                    : "Sin resultados"}
                </div>
              ) : (
                filtered.map((u) => {
                  const active = u.handle === key || hovered === u.handle;
                  return (
                    <button
                      key={u.handle}
                      type="button"
                      onMouseEnter={() => setHovered(u.handle)}
                      onMouseLeave={() => setHovered(null)}
                      onClick={() => pick(u.handle)}
                      style={{
                        ...optionStyle,
                        background: active ? "#1E2027" : "transparent",
                        color: active ? "#F4F4F5" : "#C4C5CC",
                      }}
                    >
                      <span style={labelStyle}>
                        {u.apodo ?? u.nombre}
                        {u.apodo && <span style={{ color: "#5B5D66" }}> · {u.nombre}</span>}
                      </span>
                      <span style={{ color: "#9A9CA5", fontSize: 11.5, flexShrink: 0 }}>@{u.handle}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}

const triggerStyle: React.CSSProperties = {
  width: "100%",
  height: 36,
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "0 10px",
  background: "#0E0F12",
  border: "1px solid #2A2C33",
  borderRadius: 7,
  cursor: "pointer",
  boxSizing: "border-box",
  fontFamily: "inherit",
  fontSize: 13,
};

const labelStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  textAlign: "left",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const dropdownStyle: React.CSSProperties = {
  position: "fixed",
  zIndex: 1001,
  display: "flex",
  flexDirection: "column",
  background: "#0E0F12",
  border: "1px solid #2A2C33",
  borderRadius: 8,
  boxShadow: "0 12px 32px #00000080",
  padding: 4,
  gap: 4,
  boxSizing: "border-box",
};

const searchStyle: React.CSSProperties = {
  background: "#17181D",
  border: "1px solid #2A2C33",
  borderRadius: 6,
  color: "#F4F4F5",
  fontSize: 12,
  padding: "6px 8px",
  outline: "none",
  fontFamily: "inherit",
  boxSizing: "border-box",
  width: "100%",
};

const optionStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "7px 8px",
  border: "none",
  borderRadius: 6,
  cursor: "pointer",
  textAlign: "left",
  fontFamily: "inherit",
  fontSize: 12.5,
  background: "transparent",
};
