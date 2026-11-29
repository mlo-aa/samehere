import Link from "next/link";
import { paymentReadiness, type DeclaredTeam } from "@/domain/readiness";
import { readinessText } from "@/lib/readinessText";
import type { T } from "@/i18n";

/**
 * The real state of the shared account next to what the organization promises (for example 2 of 3). Shown whenever payments are
 * off, so nobody has to guess why "Propose the payment" or "Approve" is disabled. Renders nothing when the team is complete.
 */
export default function TeamStatus({ orgId, isAdmin, declared, chain, t }: {
  orgId: string; isAdmin: boolean; declared: DeclaredTeam; chain: { members: number; threshold: number } | null; t: T;
}) {
  if (!chain) {
    return <p role="status" className="notice notice-warn">{t("We could not read the shared account right now, so payments are paused until we can.")}</p>;
  }
  const r = paymentReadiness(declared, chain);
  if (r.ready) return null;
  return (
    <section role="status" aria-label={t("Team status")} className="card card-pad flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="label">{t("Team status")}</span>
        <span className="chip tabular">{t("On the shared account: {admins} admins, {approvals} approvals", { admins: chain.members, approvals: chain.threshold })}</span>
        <span className="chip tabular">{t("This organization requires: {threshold} of {members}", { threshold: declared.threshold, members: declared.members })}</span>
      </div>
      <p className="font-medium">{readinessText(r, chain, declared, t)}</p>
      {isAdmin && r.reason === "needs_members" && (
        <div><Link href={`/orgs/${orgId}/invite#admins`} className="btn btn-primary">{t("Add the other admins")}</Link></div>
      )}
    </section>
  );
}
