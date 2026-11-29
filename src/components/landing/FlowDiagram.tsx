// The flow as nodes and animated lines. `active` is the step (0 to 2) that is on screen: earlier nodes are done (sky), the current
// one is white, later ones wait. Lines carry a moving dash while they lead to the current step.
const NODES = [
  { label: "Organization", step: 0 },
  { label: "Receipt", step: 1 },
  { label: "AI reads", step: 1 },
  { label: "Approvals", step: 2 },
  { label: "Paid", step: 2 },
] as const;

export default function FlowDiagram({ active, dark = true }: { active: number; dark?: boolean }) {
  return (
    <ol className="flex items-start pb-6" aria-label="Flow: organization, receipt, AI reading, approvals, paid">
      {NODES.map((n, i) => {
        const state = n.step < active ? "done" : n.step === active ? "now" : "next";
        return (
          <li key={n.label} className="flex min-w-0 flex-1 items-start last:flex-none">
            <div className="relative h-10 w-10 shrink-0 sm:h-11 sm:w-11">
              <span className={`flow-node flow-${state} grid h-full w-full place-items-center rounded-full border text-xs font-semibold ${dark ? "" : "flow-light"}`}>{state === "done" ? "\u2713\uFE0E" : i + 1}</span>
              <span className={`absolute left-1/2 top-full mt-2 -translate-x-1/2 whitespace-nowrap text-[10px] leading-none sm:text-xs ${state === "next" ? "opacity-55" : ""}`}>{n.label}</span>
            </div>
            {i < NODES.length - 1 && <span aria-hidden="true" className={`flow-line mt-5 flex-1 sm:mt-[22px] ${n.step < active || NODES[i + 1].step === active ? "flow-line-on" : ""}`} />}
          </li>
        );
      })}
    </ol>
  );
}
