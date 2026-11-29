import type { Readiness } from "@/domain/readiness";

type T = (key: string, vars?: Record<string, string | number>) => string;

/** The readiness verdict in the reader's language. The domain keeps its English `message` for logs and tests; screens use this. */
export function readinessText(r: Readiness, chain: { members: number; threshold: number }, declared: { members: number; threshold: number }, t: T): string {
  if (r.ready) return "";
  if (r.reason === "needs_members") {
    return t("Payments are off until the team is complete: {have} of {need} admins are on the shared account.", { have: chain.members, need: declared.members });
  }
  if (r.reason === "threshold_too_low") {
    return t("Payments are off: the shared account asks for {have} approvals but this organization requires {need}.", { have: chain.threshold, need: declared.threshold });
  }
  return t("The organization's approval rules could not be checked.");
}
