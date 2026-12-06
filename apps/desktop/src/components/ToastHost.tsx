import { dismiss, holdToast, releaseToast, useToasts, type ToastKind } from "../lib/toast";

const STYLE: Record<ToastKind, { bg: string; border: string; color: string; icon: string }> = {
  success: { bg: "#14231C", border: "#1F6B4A", color: "#9BE3C2", icon: "✓" },
  info: { bg: "#121B2E", border: "#2B4A9E", color: "#9DB4FF", icon: "i" },
  warning: { bg: "#2A2112", border: "#6B4E12", color: "#F5A524", icon: "!" },
  error: { bg: "#2A1416", border: "#E23A57", color: "#F4A5B4", icon: "×" },
};

/** Dibuja los avisos globales (ver `lib/toast.ts`). Va una sola vez, al final de la app. */
export function ToastHost() {
  const toasts = useToasts();
  if (toasts.length === 0) return null;
  return (
    <>
      <style>{`@keyframes st-toast-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}@media (prefers-reduced-motion:reduce){.st-toast{animation:none!important}}`}</style>
      <div
        style={{
          position: "fixed",
          right: 20,
          bottom: 20,
          zIndex: 2000,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          width: 340,
          maxWidth: "calc(100vw - 40px)",
          pointerEvents: "none",
        }}
      >
        {toasts.map((t) => {
          const s = STYLE[t.kind];
          return (
            <div
              key={t.id}
              className="st-toast"
              role={t.kind === "error" ? "alert" : "status"}
              onMouseEnter={() => holdToast(t.id)}
              onMouseLeave={() => releaseToast(t.id)}
              style={{
                pointerEvents: "auto",
                display: "flex",
                alignItems: "flex-start",
                gap: 10,
                padding: "10px 12px",
                background: s.bg,
                border: `1px solid ${s.border}`,
                borderRadius: 10,
                boxShadow: "0 8px 24px #00000066",
                color: s.color,
                fontSize: 12.5,
                lineHeight: 1.45,
                animation: "st-toast-in 160ms ease-out",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  flexShrink: 0,
                  width: 18,
                  height: 18,
                  borderRadius: "50%",
                  border: `1px solid ${s.color}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 11,
                  fontWeight: 700,
                  marginTop: 1,
                }}
              >
                {s.icon}
              </span>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                {t.message}
                {t.count > 1 && <b style={{ marginLeft: 6, fontWeight: 700 }}>×{t.count}</b>}
              </span>
              <button
                type="button"
                aria-label="Cerrar aviso"
                onClick={() => dismiss(t.id)}
                style={{ background: "none", border: "none", color: s.color, cursor: "pointer", fontSize: 15, lineHeight: 1, padding: 0, opacity: 0.8 }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
