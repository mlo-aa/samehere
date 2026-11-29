"use client";

import { useRef, type ReactNode } from "react";
import { MARK_LIME_PATH } from "@/components/Logo";

// A field of tiny brand shapes (same lime form as the logo) fading out downward. A brighter copy of the pattern shows only
// around the pointer or finger, like a light passing over it. Static when the user prefers reduced motion.
const tile = (fill: string, opacity: number) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='-20 40 140 54'><path d='${MARK_LIME_PATH}' fill='${fill}' fill-opacity='${opacity}'/></svg>`)}")`;
const BASE = tile("#ffffff", 0.16), LIT = tile("#cbea4e", 1);

export default function PatternField({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--px", `${e.clientX - r.left}px`);
    el.style.setProperty("--py", `${e.clientY - r.top}px`);
  };
  return (
    <div ref={ref} onPointerMove={move} onPointerDown={move} className={`relative isolate overflow-clip ${className}`} style={{ touchAction: "pan-y" }}>
      <div aria-hidden="true" className="pattern-layer -z-20" style={{ backgroundImage: BASE }} />
      <div aria-hidden="true" className="pattern-layer pattern-lit -z-10" style={{ backgroundImage: LIT }} />
      {children}
    </div>
  );
}
