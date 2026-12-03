import { NETWORK_MODE } from "@/lib/networkMode";

/** The only place the app says it runs on a test network. Hidden when the deployment is live. */
export default function TestModeBadge({ label, title }: { label: string; title: string }) {
  if (NETWORK_MODE !== "test") return null;
  return <span title={title} className="chip !px-2.5 !py-0.5 !text-[11px] whitespace-nowrap" data-testid="test-mode">{label}</span>;
}
