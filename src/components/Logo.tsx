// The approved master isotype. The two paths below are the exact master SVG (viewBox 100 x 87.47): do not redraw,
// simplify or rebuild them. Variants change ONLY the fill. Never an outline, shadow or gradient.
export const MARK_VIEWBOX = "0 0 100 87.47";
export const MARK_LIME_PATH = "M44.14 46.58C33.77 47.68 31.19 51.06 24.31 58.48L12.17 70.98C8.09 75.19 5.72 76.21 4.59 81.46C5.17 85.95 5.3 85.76 9.66 87.47L59.69 87.41C68.52 86.27 71.56 83.99 77.75 77.63L96.21 58.7C99.78 53.5 100.79 49.5 94.16 46.48L44.14 46.58Z";
export const MARK_BLUE_PATH = "M49.21 0C38.91 1.05 35.15 4.17 28.31 11.61L6.17 34.53C2.2 38.44 0.98 38.8 0 44.05C0.49 48.84 0.85 49.17 5.38 50.69L30.73 50.5C36.49 44.28 37.45 41.36 45.94 39.47L65.99 38.97C74.88 37.16 76.88 33.85 83.07 27.27L98.43 10.93C101.02 5.46 100.66 3.17 95.4 0.12L49.21 0Z";

export type LogoVariant = "primary" | "mono" | "negative" | "mark";
type Tone = "primary" | "mono" | "negative";

// Fill per tone. "mono" uses currentColor so the parent decides ink, white or ink-on-lime (both forms the same color).
const FILLS: Record<Tone, { lime: string; blue: string; word: string }> = {
  primary: { lime: "#CBEA4E", blue: "#1257A6", word: "#101116" },
  mono: { lime: "currentColor", blue: "currentColor", word: "currentColor" },
  negative: { lime: "#CBEA4E", blue: "#FAFAF8", word: "#FAFAF8" },
};
export const MIN_LOGO_PX = 16;

/** Just the isotype. `height` is in px and never goes under 16. */
export function LogoMark({ tone = "primary", height = 32, className, label }: { tone?: Tone; height?: number; className?: string; label?: string }) {
  const h = Math.max(MIN_LOGO_PX, height);
  const f = FILLS[tone];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={MARK_VIEWBOX} height={h} width={(h * 100) / 87.47} className={className} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
      <path d={MARK_LIME_PATH} fill={f.lime} />
      <path d={MARK_BLUE_PATH} fill={f.blue} />
    </svg>
  );
}

/**
 * Isotype + the wordmark "samehere" in Inter Tight SemiBold, tracking -5%, one word. `size` is the text size in px;
 * the gap between mark and wordmark is 0.26 x that size and the mark is centred on the text.
 */
export default function Logo({ variant = "primary", size = 24, className }: { variant?: LogoVariant; size?: number; className?: string }) {
  const s = Math.max(MIN_LOGO_PX, size);
  const tone: Tone = variant === "mark" ? "primary" : variant;
  if (variant === "mark") return <LogoMark tone="primary" height={s} className={className} label="samehere" />;
  return (
    <span className={`inline-flex items-center ${className ?? ""}`} style={{ gap: `${(0.26 * s).toFixed(2)}px`, color: variant === "mono" ? undefined : FILLS[tone].word }}>
      <LogoMark tone={tone} height={s * 1.1} />
      <span className="font-heading font-semibold leading-none" style={{ fontSize: `${s}px`, letterSpacing: "-0.05em", color: FILLS[tone].word }}>samehere</span>
    </span>
  );
}
