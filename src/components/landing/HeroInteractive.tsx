"use client";

import { useT } from "@/i18n/client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

// The hero reacts to the pointer: mouse position, finger drag, the phone's tilt (DeviceOrientation, with permission on iOS) and the
// scroll. It only writes CSS variables on the root (--rx --ry --sy --lx --ly --lo), which the floating cards read, so React never
// re-renders while it moves. The animation loop runs only while something is changing and the hero is on screen. With
// prefers-reduced-motion nothing is attached: the cards keep a fixed, slight perspective.

type Ripple = { id: number; x: number; y: number };
type OrientationCtor = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export default function HeroInteractive({ children, className = "" }: { children: ReactNode; className?: string }) {
  const t = useT();
  const root = useRef<HTMLElement>(null);
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const s = useRef({
    ptr: { x: 0, y: 0 }, drag: { x: 0, y: 0 }, gyro: { x: 0, y: 0 }, base: null as null | { g: number; b: number },
    cx: 0, cy: 0, lx: 50, ly: 30, clx: 50, cly: 30, lo: 0, clo: 0, scroll: 0, raf: 0, visible: true, reduce: false,
    start: null as null | { x: number; y: number }, id: 0, gyroOn: false,
  });

  const tickRef = useRef<() => void>(() => undefined);
  const kick = useCallback(() => { const t = s.current; if (!t.raf && t.visible && !t.reduce) t.raf = requestAnimationFrame(() => tickRef.current()); }, []);

  const onOrientation = useCallback((e: DeviceOrientationEvent) => {
    const t = s.current;
    if (e.gamma == null || e.beta == null) return;
    t.base ??= { g: e.gamma, b: e.beta }; // whatever way the phone is held when it starts is "centered"
    if (Math.abs(e.gamma - t.base.g) > 60 || Math.abs(e.beta - t.base.b) > 60) t.base = { g: e.gamma, b: e.beta }; // posture changed a lot: recenter
    t.gyro = { x: clamp((e.gamma - t.base.g) / 25, -1, 1), y: clamp((e.beta - t.base.b) / 25, -1, 1) };
    kick();
  }, [kick]);

  useEffect(() => {
    const el = root.current; if (!el) return;
    const t = s.current;
    function tick() {
      const el = root.current; if (!el) return;
      const t = s.current;
      t.raf = 0;
      const tx = clamp(t.ptr.x + t.drag.x + t.gyro.x, -1, 1), ty = clamp(t.ptr.y + t.drag.y + t.gyro.y, -1, 1);
      t.cx += (tx - t.cx) * 0.085; t.cy += (ty - t.cy) * 0.085;
      t.clx += (t.lx - t.clx) * 0.22; t.cly += (t.ly - t.cly) * 0.22; t.clo += (t.lo - t.clo) * 0.1;
      el.style.setProperty("--ry", `${(t.cx * (window.innerWidth < 768 ? 8 : 12)).toFixed(2)}deg`); // narrower swing on phones so the overlapped cards stay readable
      el.style.setProperty("--rx", `${(5 - t.cy * 7 + t.scroll * 9).toFixed(2)}deg`);
      el.style.setProperty("--sy", `${(-t.scroll * 70).toFixed(1)}px`);
      el.style.setProperty("--lx", `${t.clx.toFixed(1)}%`);
      el.style.setProperty("--ly", `${t.cly.toFixed(1)}%`);
      el.style.setProperty("--lo", t.clo.toFixed(3));
      const moving = Math.abs(tx - t.cx) > 0.002 || Math.abs(ty - t.cy) > 0.002 || Math.abs(t.lx - t.clx) > 0.1 || Math.abs(t.ly - t.cly) > 0.1 || Math.abs(t.lo - t.clo) > 0.01;
      if (moving && t.visible) t.raf = requestAnimationFrame(tick);
    }
    tickRef.current = tick;
    t.reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (t.reduce) return;
    const onScroll = () => { t.scroll = clamp(window.scrollY / Math.max(1, el.offsetHeight), 0, 1); kick(); };
    // The sensor listener only lives while the hero is on screen; coming back recalibrates "centered".
    const io = new IntersectionObserver(([e]) => {
      t.visible = e.isIntersecting;
      if (t.visible) { if (t.gyroOn) { t.base = null; window.addEventListener("deviceorientation", onOrientation); } kick(); }
      else window.removeEventListener("deviceorientation", onOrientation);
    });
    io.observe(el);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    // Phones: iOS asks permission from a tap (button below); elsewhere the sensor can simply be listened to.
    if (window.matchMedia("(pointer: coarse)").matches && "DeviceOrientationEvent" in window) {
      if (typeof (DeviceOrientationEvent as OrientationCtor).requestPermission === "function") el.dataset.motion = "ask";
      else { t.gyroOn = true; window.addEventListener("deviceorientation", onOrientation); el.dataset.motion = "on"; }
    }
    return () => { io.disconnect(); window.removeEventListener("scroll", onScroll); window.removeEventListener("deviceorientation", onOrientation); cancelAnimationFrame(t.raf); t.raf = 0; };
  }, [kick, onOrientation]);

  const local = (e: React.PointerEvent) => {
    const r = root.current!.getBoundingClientRect();
    return { nx: ((e.clientX - r.left) / r.width) * 2 - 1, ny: ((e.clientY - r.top) / r.height) * 2 - 1, px: ((e.clientX - r.left) / r.width) * 100, py: ((e.clientY - r.top) / r.height) * 100, w: r.width, ox: e.clientX - r.left, oy: e.clientY - r.top };
  };
  const onMove = (e: React.PointerEvent) => {
    const t = s.current; if (t.reduce || !root.current) return;
    const p = local(e);
    t.lx = p.px; t.ly = p.py; t.lo = 1;
    if (e.pointerType === "mouse") { t.ptr = { x: p.nx, y: p.ny }; }
    else if (t.start) { t.drag = { x: clamp((e.clientX - t.start.x) / (p.w * 0.45), -1.2, 1.2), y: clamp((e.clientY - t.start.y) / 400, -0.5, 0.5) }; }
    kick();
  };
  const onDown = (e: React.PointerEvent) => {
    const t = s.current; if (t.reduce || !root.current) return;
    const p = local(e);
    t.lx = p.px; t.ly = p.py; t.lo = 1;
    if (e.pointerType !== "mouse") t.start = { x: e.clientX, y: e.clientY };
    setRipples((r) => [...r.slice(-4), { id: ++t.id, x: p.ox, y: p.oy }]);
    kick();
  };
  const onUp = (e: React.PointerEvent) => {
    const t = s.current; if (t.reduce) return;
    t.start = null; t.drag = { x: 0, y: 0 };
    if (e.pointerType !== "mouse") window.setTimeout(() => { s.current.lo = 0; kick(); }, 450); else t.lo = 0;
    if (e.type === "pointerleave" || e.pointerType === "mouse") t.ptr = { x: 0, y: 0 };
    kick();
  };
  const enableMotion = () => {
    (DeviceOrientationEvent as OrientationCtor).requestPermission?.().then((r) => {
      if (r === "granted") { s.current.gyroOn = true; s.current.base = null; window.addEventListener("deviceorientation", onOrientation); if (root.current) root.current.dataset.motion = "on"; }
    }).catch(() => undefined);
  };

  return (
    <section ref={root} className={`hero-root relative isolate overflow-hidden ${className}`} style={{ touchAction: "pan-y" }}
      onPointerMove={onMove} onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onUp}>
      {children}
      <div aria-hidden="true" className="hero-light pointer-events-none absolute inset-0 z-[1]" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[1] overflow-hidden">
        {ripples.map((r) => <span key={r.id} className="ripple" style={{ left: r.x, top: r.y }} onAnimationEnd={() => setRipples((all) => all.filter((x) => x.id !== r.id))} />)}
      </div>
      <button type="button" onClick={enableMotion} className="motion-btn absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full px-3 py-1.5 text-xs text-white/85 underline underline-offset-4">
        {t("Tilt with your phone")}
      </button>
    </section>
  );
}
