import Link from "next/link";
import { paymentReadiness, type DeclaredTeam } from "@/domain/readiness";
import { readinessText } from "@/lib/readinessText";
import type { T } from "@/i18n";

/**
 * The real state of the shared account next to what the organization promises (for example 2 of 3). Shown whenever payments are
 * off, so nobody has to guess why "Propose the payment" or "Approve" is disabled. Renders nothing when the team is complete.
 */
export default function TeamStatus({ orgId, isAdmin, declared, chain, t, profileMissing = false }: {
  orgId: string; isAdmin: boolean; declared: DeclaredTeam; chain: { members: number; threshold: number } | null; t: T; profileMissing?: boolean;
}) {
  if (!chain) {
    return <p role="status" className="notice notice-warn">{t("We could not read the shared account right now, so payments are paused until we can.")}</p>;
  }
  const r = paymentReadiness(declared, chain);
  if (r.ready) return null;
  if (isAdmin && r.reason === "needs_members") return <InviteChecklist orgId={orgId} have={chain.members} need={declared.members} t={t} profileMissing={profileMissing} />;
  return (
    <section role="status" aria-label={t("Team status")} className="card card-pad flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="label">{t("Team status")}</span>
        <span className="chip tabular">{t("On the shared account: {admins} admins, {approvals} approvals", { admins: chain.members, approvals: chain.threshold })}</span>
        <span className="chip tabular">{t("This organization requires: {threshold} of {members}", { threshold: declared.threshold, members: declared.members })}</span>
      </div>
      <p className="font-medium">{readinessText(r, chain, declared, t)}</p>
    </section>
  );
}

/** The first thing an admin sees after creating the community: how many admins are in (1/3) and the one button that moves it forward. */
function InviteChecklist({ orgId, have, need, t, profileMissing }: { orgId: string; have: number; need: number; t: T; profileMissing: boolean }) {
  const missing = Math.max(1, need - have);
  return (
    <section role="status" aria-label={t("Team status")} className="card card-pad flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl">{missing === 1 ? t("Invite 1 admin to turn on payments") : t("Invite {n} admins to turn on payments", { n: missing })}</h2>
        <span className="chip tabular" data-testid="progress-label">{have}/{need}</span>
      </div>
      <div role="progressbar" aria-label={t("Admins on the shared account")} aria-valuemin={0} aria-valuemax={need} aria-valuenow={have} className="h-2 w-full overflow-hidden rounded-full bg-stone">
        <div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, Math.round((have / need) * 100))}%` }} />
      </div>
      <ol className="flex flex-col gap-1 text-sm">
        {Array.from({ length: need }, (_, i) => (
          <li key={i} className={i < have ? "text-ink" : "text-ink-500"}>
            <span aria-hidden>{i < have ? "✓" : "○"}</span> {i === 0 ? t("You") : t("Admin {n}", { n: i + 1 })}
          </li>
        ))}
      </ol>
      {profileMissing && (
        <p className="text-sm text-ink-500">
          <span aria-hidden>○</span> <Link href={`/orgs/${orgId}/settings`} className="link">{t("Add a logo and description")}</Link> <span className="chip">{t("Optional")}</span>
        </p>
      )}
      <div><Link href={`/orgs/${orgId}/invite#admins`} className="btn btn-primary">{t("Invite by email")}</Link></div>
    </section>
  );
}
