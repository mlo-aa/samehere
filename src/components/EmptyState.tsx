import type { ReactNode } from "react";
import { Shape } from "./BrandShapes";

/** The same card for "nothing here yet" and "something went wrong": one calm look, a clear next step. */
export default function EmptyState({ title, children, action, tone = "empty" }: { title: string; children?: ReactNode; action?: ReactNode; tone?: "empty" | "error" }) {
  return (
    <div role={tone === "error" ? "alert" : undefined} className={`flex items-start gap-4 rounded-3xl border p-5 ${tone === "error" ? "border-danger bg-off" : "border-stone bg-off"}`}>
      <Shape width={40} fill={tone === "error" ? "var(--color-danger)" : "var(--color-lime)"} className="mt-1 shrink-0" />
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {children && <div className="text-sm text-ink-500">{children}</div>}
        {action && <div className="mt-1 flex flex-wrap gap-3">{action}</div>}
      </div>
    </div>
  );
}
