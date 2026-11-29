"use client";

import { useRef, type ReactNode } from "react";

/** Mouse hover tilt with a soft light that follows the pointer. Touch and reduced motion get a plain card. */
export default function Tilt({ children, className = "", max = 7 }: { children: ReactNode; className?: string; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--tx", `${((0.5 - y) * max * 2).toFixed(2)}deg`);
    el.style.setProperty("--ty", `${((x - 0.5) * max * 2).toFixed(2)}deg`);
    el.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
  };
  const leave = () => { const el = ref.current; if (el) { el.style.setProperty("--tx", "0deg"); el.style.setProperty("--ty", "0deg"); } };
  return <div ref={ref} onPointerMove={move} onPointerLeave={leave} className={`tilt-card ${className}`}>{children}<span aria-hidden="true" className="tilt-glare" /></div>;
}
