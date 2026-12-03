import { NETWORK_MODE } from "@/lib/networkMode";

/** The only place the app says it runs on a test network. Hidden when the deployment is live. */
export default function TestModeBadge({ label, title }: { label: string; title: string }) {
  if (NETWORK_MODE !== "test") return null;
  // On very narrow phones only a dot stays visible (the label remains for screen readers) so the header never overflows.
  return (
    <span title={title} className="chip !px-2.5 !py-0.5 !text-[11px] whitespace-nowrap max-[420px]:!px-2" data-testid="test-mode">
      <span aria-hidden="true" className="hidden size-2 rounded-full bg-ocean max-[420px]:inline-block" />
      <span className="max-[420px]:sr-only">{label}</span>
    </span>
  );
}
