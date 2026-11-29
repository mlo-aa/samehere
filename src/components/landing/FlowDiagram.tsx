import { useT } from "@/i18n/client";
// The flow as nodes and animated lines. `active` is the step (0 to 2) that is on screen: earlier nodes are done (sky), the current
// one is white, later ones wait. Lines carry a moving dash while they lead to the current step.
const NODE_STEPS = [0, 1, 1, 2, 2] as const;
const nodeLabels = (t: (k: string) => string) => [t("Organization"), t("Receipt"), t("AI reads"), t("Approvals"), t("Paid")];

export default function FlowDiagram({ active, dark = true, compact = false }: { active: number; dark?: boolean; compact?: boolean }) {
  const t = useT();
  const labels = nodeLabels(t);
  const NODES = labels.map((label, i) => ({ label, step: NODE_STEPS[i] }));
  return (
    <ol className={`flex items-start ${compact ? "" : "pb-6"}`} aria-label={t("Flow: organization, receipt, AI reading, approvals, paid")}>
      {NODES.map((n, i) => {
        const state = n.step < active ? "done" : n.step === active ? "now" : "next";
        const size = compact ? "h-6 w-6" : "h-10 w-10 sm:h-11 sm:w-11";
        return (
          <li key={n.label} className="flex min-w-0 flex-1 items-start last:flex-none">
            <div className={`relative shrink-0 ${size}`}>
              <span className={`flow-node flow-${state} grid h-full w-full place-items-center rounded-full border font-semibold ${compact ? "text-[10px]" : "text-xs"} ${dark ? "" : "flow-light"}`}>{state === "done" ? "\u2713\uFE0E" : i + 1}</span>
              {compact
                ? <span className="sr-only">{n.label}</span>
                : <span className={`absolute left-1/2 top-full mt-2 -translate-x-1/2 whitespace-nowrap text-[10px] leading-none sm:text-xs ${state === "next" ? "opacity-55" : ""}`}>{n.label}</span>}
            </div>
            {i < NODES.length - 1 && <span aria-hidden="true" className={`flow-line flex-1 ${compact ? "mt-3" : "mt-5 sm:mt-[22px]"} ${n.step < active || NODES[i + 1].step === active ? "flow-line-on" : ""}`} />}
          </li>
        );
      })}
    </ol>
  );
}
