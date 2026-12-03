import type { TimelineStep } from "@/domain/timeline";
import type { Locale } from "@/i18n";
import { formatUtc } from "@/lib/format";

type T = (key: string, vars?: Record<string, string | number>) => string;

const ROLE: Record<NonNullable<TimelineStep["role"]>, string> = { requester: "Requester", admin: "Admin", server: "Verified by the server" };

function label(s: TimelineStep, t: T): string {
  switch (s.key) {
    case "requested": return t("Requested");
    case "approval": return t("Approval {n} of {total}", { n: s.index ?? 1, total: s.of ?? 1 });
    case "approved": return t("Approved ({total} approvals)", { total: s.of ?? 1 });
    case "paid": return t("Paid");
    case "verified": return t("Verified on-chain");
    case "rejected": return t("Rejected");
  }
}

/** Vertical shipping-style tracker. Pending steps are grey, the current one pulses (not with reduced motion). Presentation only. */
export default function RequestTimeline({ steps, t, locale = "en", compact = false }: { steps: TimelineStep[]; t: T; locale?: Locale; compact?: boolean }) {
  return (
    <ol className={`timeline ${compact ? "timeline-compact" : ""}`} aria-label={t("Request progress")}>
      {steps.map((s) => (
        <li key={`${s.key}${s.index ?? ""}`} className="timeline-step" data-state={s.state} aria-current={s.state === "current" ? "step" : undefined}>
          <span className="timeline-dot" aria-hidden="true" />
          <div className="timeline-body">
            <div className="timeline-title">{label(s, t)}</div>
            <div className="timeline-meta">
              {s.at && <time dateTime={s.at}>{formatUtc(s.at, locale)}</time>}
              {s.role && s.state === "done" && <span>{t(ROLE[s.role])}{s.name ? ` · ${s.name}` : ""}</span>}
              {s.state === "current" && <span>{t("In progress")}</span>}
              {s.state === "pending" && <span>{t("Pending")}</span>}
              {s.txUrl && <a className="link" href={s.txUrl} target="_blank" rel="noreferrer">{t("View transaction")}</a>}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
