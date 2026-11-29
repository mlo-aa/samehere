"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** Fades and lifts its content in once, when it scrolls into view (`mountOnView`: also starts its content's own animations only then). Without JavaScript or with reduced motion it is simply visible. */
export default function Reveal({ children, delay = 0, className = "", mountOnView = false }: { children: ReactNode; delay?: number; className?: string; mountOnView?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setShown(true); io.disconnect(); }
    }, { rootMargin: "0px 0px -10% 0px", threshold: 0.12 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} data-in={shown} className={`reveal ${className}`} style={{ "--d": `${delay}ms` } as React.CSSProperties}>{mountOnView && !shown ? <div className="min-h-64" /> : children}</div>;
}
