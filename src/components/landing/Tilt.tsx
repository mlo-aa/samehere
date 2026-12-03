import type { ReactNode } from "react";

/** A card that tilts and lights up under the pointer or finger. The behaviour is the site-wide PointerFx layer (the `fx-tilt` class); this is only the markup. */
export default function Tilt({ children, className = "" }: { children: ReactNode; className?: string; max?: number }) {
  return <div className={`fx-tilt glass-card ${className}`}>{children}</div>;
}
