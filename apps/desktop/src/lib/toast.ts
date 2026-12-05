import { useSyncExternalStore } from "react";

/**
 * Avisos globales (abajo a la derecha): cualquier parte del programa llama a `toast.success(...)`,
 * `toast.error(...)`, etc. y el aviso sale al mismo tiempo que ocurre lo avisado (ADR 0029).
 * Un mismo aviso repetido mientras sigue visible no se apila: sube su contador («×3») y se renueva su tiempo.
 */
export type ToastKind = "success" | "info" | "warning" | "error";

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  /** Veces que se repitió el mismo aviso mientras estaba visible. */
  count: number;
}

/** Cuánto dura cada tipo en pantalla (ms): los errores se quedan más para que dé tiempo a leerlos. */
export const TOAST_DURATION_MS: Record<ToastKind, number> = {
  success: 3000,
  info: 3500,
  warning: 5500,
  error: 8000,
};

/** Máximo de avisos a la vez: al llegar otro, se va el más viejo. */
export const TOAST_MAX_VISIBLE = 4;

let toasts: Toast[] = [];
let nextId = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function arm(id: number, ms: number) {
  const prev = timers.get(id);
  if (prev) clearTimeout(prev);
  timers.set(id, setTimeout(() => dismiss(id), ms));
}

export function dismiss(id: number): void {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
  const next = toasts.filter((x) => x.id !== id);
  if (next.length === toasts.length) return;
  toasts = next;
  emit();
}

/** Mientras el cursor está encima, el aviso no se va. */
export function holdToast(id: number): void {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.delete(id);
}

/** Al quitar el cursor, el aviso se despide enseguida. */
export function releaseToast(id: number): void {
  if (toasts.some((x) => x.id === id)) arm(id, 1500);
}

function push(kind: ToastKind, message: string): number {
  const same = toasts.find((x) => x.kind === kind && x.message === message);
  if (same) {
    toasts = toasts.map((x) => (x.id === same.id ? { ...x, count: x.count + 1 } : x));
    arm(same.id, TOAST_DURATION_MS[kind]);
    emit();
    return same.id;
  }
  const id = nextId++;
  let next = [...toasts, { id, kind, message, count: 1 }];
  while (next.length > TOAST_MAX_VISIBLE) {
    const old = next[0];
    const t = timers.get(old.id);
    if (t) clearTimeout(t);
    timers.delete(old.id);
    next = next.slice(1);
  }
  toasts = next;
  arm(id, TOAST_DURATION_MS[kind]);
  emit();
  return id;
}

export const toast = {
  success: (message: string) => push("success", message),
  info: (message: string) => push("info", message),
  warning: (message: string) => push("warning", message),
  error: (message: string) => push("error", message),
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(subscribe, () => toasts);
}
