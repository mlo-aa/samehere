"use client";

import { useEffect, useRef } from "react";

/** A statement whose words turn from grey to ink as it scrolls through the screen. Reduced motion: all ink. */
export default function ScrollText({ text, className = "" }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const words = text.split(" ");
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const spans = Array.from(el.querySelectorAll<HTMLElement>("[data-w]"));
    let raf = 0;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (window.innerHeight * 0.85 - r.top) / (window.innerHeight * 0.55 + r.height * 0.6)));
      const lit = p * spans.length;
      spans.forEach((w, i) => { w.dataset.on = String(i < lit); });
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    el.dataset.live = "true";
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); cancelAnimationFrame(raf); };
  }, []);
  return <p ref={ref} className={`scroll-text ${className}`}>{words.map((w, i) => <span key={i} data-w data-on="true">{w}{i < words.length - 1 ? " " : ""}</span>)}</p>;
}
