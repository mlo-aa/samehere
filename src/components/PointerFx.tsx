"use client";

import { useEffect } from "react";

// One delegated pointer layer for the whole site (landing and app). No per-component handlers, no library: a few passive listeners on
// `document`, one rAF per frame, and only the element under the finger or mouse is touched. It writes CSS variables that the styles in
// src/styles/surfaces.css read:
//   --mx / --my   pointer position inside the element, in %   (glow, buttons, section light)
//   --tx / --ty   tilt in degrees, for `.fx-tilt`
//   data-fx="on"  while the element is hovered (mouse) or touched (finger / pen)
//   data-pressed  while it is pressed (works for touch too, where :active is unreliable)
// Touch: the glow and tilt follow the finger while it is down; when a scroll starts the browser cancels the pointer, so scrolling is
// never fought. Reduced motion: only the press state remains.
const TARGET = ".glass-card, .card, .btn, .fx-tilt, .field";
const TILT_MAX = 7;

export default function PointerFx() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let current: HTMLElement | null = null;
    let raf = 0;
    let last: { el: HTMLElement; x: number; y: number } | null = null;

    const clear = (el: HTMLElement | null) => {
      if (!el) return;
      el.removeAttribute("data-fx");
      el.style.removeProperty("--tx");
      el.style.removeProperty("--ty");
    };
    const paint = () => {
      raf = 0;
      if (!last) return;
      const { el, x, y } = last;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const px = Math.min(1, Math.max(0, (x - r.left) / r.width)), py = Math.min(1, Math.max(0, (y - r.top) / r.height));
      el.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
      el.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
      el.dataset.fx = "on";
      if (el.classList.contains("fx-tilt")) {
        // Big blocks tilt less, so a wide section never swings like a card.
        const k = r.width > 640 ? 0.35 : 1;
        el.style.setProperty("--tx", `${((0.5 - py) * TILT_MAX * 2 * k).toFixed(2)}deg`);
        el.style.setProperty("--ty", `${((px - 0.5) * TILT_MAX * 2 * k).toFixed(2)}deg`);
      }
    };
    const queue = (el: HTMLElement, e: PointerEvent) => {
      if (current && current !== el) clear(current);
      current = el;
      last = { el, x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const target = (e: Event) => (e.target instanceof Element ? (e.target.closest(TARGET) as HTMLElement | null) : null);

    const move = (e: PointerEvent) => {
      if (reduced.matches) return;
      // A mouse hovers; a finger only counts while it is down (buttons === 1).
      if (e.pointerType !== "mouse" && e.buttons === 0) return;
      const el = target(e);
      if (el) queue(el, e); else if (current) { clear(current); current = null; }
    };
    const down = (e: PointerEvent) => {
      const el = target(e);
      if (!el) return;
      if (el.classList.contains("btn")) el.dataset.pressed = "true";
      if (!reduced.matches) queue(el, e);
    };
    const release = () => {
      document.querySelectorAll<HTMLElement>("[data-pressed]").forEach((n) => n.removeAttribute("data-pressed"));
      // Fingers leave no hover: let the glow fade out. A mouse keeps its hover until it moves away.
      if (current && !current.matches(":hover")) { clear(current); current = null; }
    };
    const out = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && current && !e.relatedTarget) { clear(current); current = null; }
    };

    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerdown", down, { passive: true });
    document.addEventListener("pointerup", release, { passive: true });
    document.addEventListener("pointercancel", release, { passive: true });
    document.addEventListener("pointerout", out, { passive: true });
    document.addEventListener("touchstart", () => undefined, { passive: true }); // iOS Safari only applies :active when a touch listener exists
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", release);
      document.removeEventListener("pointercancel", release);
      document.removeEventListener("pointerout", out);
      cancelAnimationFrame(raf);
      clear(current);
    };
  }, []);
  return null;
}
