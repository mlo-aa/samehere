import type { ReactNode } from "react";
import { Shape } from "./BrandShapes";

/** The same card for "nothing here yet" and "something went wrong": one calm look, a clear next step. */
export default function EmptyState({ title, children, action, tone = "empty" }: { title: string; children?: ReactNode; action?: ReactNode; tone?: "empty" | "error" }) {
  const error = tone === "error";
  return (
    <div role={error ? "alert" : undefined} className={`card tex relative flex items-start gap-4 overflow-hidden p-5 sm:p-6 ${error ? "!border-danger" : "card-tint glass-aurora"}`}>
      <span aria-hidden="true" className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/80 bg-white/80 shadow-[var(--shadow-soft)] backdrop-blur`}>
        <Shape width={30} fill={error ? "var(--color-danger)" : "var(--color-ocean)"} />
      </span>
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {children && <div className="text-sm text-ink-500">{children}</div>}
        {action && <div className="mt-1 flex flex-wrap gap-3">{action}</div>}
      </div>
    </div>
  );
}
