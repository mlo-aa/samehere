// Pieces derived from the isotype. The shape is the lime (lower) form of the master, used as a state glyph,
// a faint pattern and the approvals stepper. Same path as the logo; only its fill and size change.
import { MARK_LIME_PATH } from "./Logo";
import type { ExpenseStatus } from "@/domain/expense";
import { STATUS_LABEL, STATUS_STYLE } from "@/lib/expenseUi";

const SHAPE_VIEWBOX = "0 46 100 42"; // the lime form's own bounds

export function Shape({ fill = "var(--color-lime)", stroke, width = 20, className }: { fill?: string; stroke?: string; width?: number; className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={SHAPE_VIEWBOX} width={width} height={(width * 42) / 100} className={className} aria-hidden="true" focusable="false">
      <path d={MARK_LIME_PATH} fill={stroke ? "none" : fill} stroke={stroke} strokeWidth={stroke ? 3 : undefined} strokeLinejoin="round" />
    </svg>
  );
}

const GLYPH: Record<ExpenseStatus, string> = {
  solicitado: "var(--color-ocean)", propuesto: "var(--color-ocean)", aprobado: "var(--color-ocean)", pagado: "#fff", rechazado: "var(--color-ink-500)",
};

/** A request's state, with the shape as its glyph. "Paid" is only ever shown for a request the server verified on-chain. */
export function StatusChip({ status, label }: { status: ExpenseStatus; label?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${STATUS_STYLE[status]}`}>
      <Shape fill={GLYPH[status]} width={16} />
      {label ?? STATUS_LABEL[status]}
    </span>
  );
}

/** Approvals as shapes: filled = approved, outline = pending, lime = executed. */
export function ApprovalStepper({ total, approved, executed = false, label }: { total: number; approved: number; executed?: boolean; label?: string }) {
  const n = Math.max(1, Math.min(total, 9));
  return (
    <div className="flex items-center gap-2" role="img" aria-label={label ?? `${approved} of ${total} approvals${executed ? ", executed" : ""}`}>
      {Array.from({ length: n }, (_, i) => {
        const done = i < approved;
        return done ? <Shape key={i} width={36} fill={executed ? "var(--color-lime)" : "var(--color-ink)"} /> : <Shape key={i} width={36} stroke="var(--color-ink)" />;
      })}
    </div>
  );
}

/** The faint background pattern: at most ONE lime form, at 8 to 12% opacity. */
export function FaintShape({ className }: { className?: string }) {
  return <Shape width={560} className={`pointer-events-none absolute opacity-10 ${className ?? ""}`} />;
}
