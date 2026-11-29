"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Shape } from "@/components/BrandShapes";
import { useT } from "@/i18n/client";

type Kind = "success" | "error" | "info";
type Item = { id: number; kind: Kind; message: string };
type Api = { success: (m: string) => void; error: (m: string) => void; info: (m: string) => void };

const NOOP: Api = { success: () => undefined, error: () => undefined, info: () => undefined };
const Ctx = createContext<Api>(NOOP);

/**
 * `toast.success("Saved")` / `toast.info(...)`. Toasts are for successes and information; errors are shown inline next to what failed
 * (one place), so the app does not call `toast.error`. Outside a provider (tests) every call is a no-op.
 */
export const useToast = (): Api => useContext(Ctx);

const LIFETIME_MS: Record<Kind, number> = { success: 4500, info: 6000, error: 8000 };

/** One toast. Its countdown stops while the pointer is over it or focus is inside it, and resumes with the time it had left. */
function ToastCard({ item, onDone }: { item: Item; onDone: (id: number) => void }) {
  const t = useT();
  const left = useRef(LIFETIME_MS[item.kind]);
  const since = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const start = useCallback(() => {
    if (timer.current !== undefined) return;
    since.current = Date.now();
    timer.current = window.setTimeout(() => onDone(item.id), left.current);
  }, [item.id, onDone]);
  const stop = useCallback(() => {
    if (timer.current === undefined) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    left.current = Math.max(1500, left.current - (Date.now() - since.current)); // never vanish the instant the pointer leaves
  }, []);
  useEffect(() => { start(); return stop; }, [start, stop]);

  return (
    <div
      role={item.kind === "error" ? "alert" : "status"} className={`toast toast-${item.kind}`}
      onMouseEnter={stop} onMouseLeave={start} onFocus={stop} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) start(); }}
    >
      <Shape width={20} fill={item.kind === "error" ? "var(--color-danger)" : item.kind === "success" ? "#fff" : "var(--color-ocean)"} className="mt-1 shrink-0" />
      <span className="min-w-0 flex-1 break-words">{item.message}</span>
      <button onClick={() => onDone(item.id)} aria-label={t("Dismiss")} className="-mr-1 rounded-full px-2 text-lg leading-none opacity-70 transition-opacity hover:opacity-100">×</button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const next = useRef(0);
  const dismiss = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), []);
  const push = useCallback((kind: Kind, message: string) => {
    const id = ++next.current;
    setItems((all) => [...all.slice(-3), { id, kind, message: message.length > 240 ? `${message.slice(0, 237)}...` : message }]);
  }, []);
  const api = useMemo<Api>(() => ({ success: (m) => push("success", m), error: (m) => push("error", m), info: (m) => push("info", m) }), [push]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toast-region" aria-live="polite">
        {items.map((t) => <ToastCard key={t.id} item={t} onDone={dismiss} />)}
      </div>
    </Ctx.Provider>
  );
}
