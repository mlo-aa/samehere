"use client";

import { useState } from "react";
import { whatsappShareUrl } from "@/domain/inviteLink";
import { useLocale, useT } from "@/i18n/client";

export interface InviteLinkInfo { link: string; org: string; emailed?: "sent" | "disabled" | "failed"; email?: string | null; code?: string; expiresAt?: string }

/** Shows the acceptance link of an invitation just created (or renewed) with Copy and WhatsApp buttons. */
export default function InviteLinkCard({ info, onClose }: { info: InviteLinkInfo; onClose: () => void }) {
  const t = useT();
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(info.link); } catch {
      const el = document.getElementById("invite-link-input") as HTMLInputElement | null; // clipboard API blocked: select it for a manual copy
      el?.select();
    }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  }
  return (
    <div role="status" className="notice flex flex-col gap-3">
      <p className="font-medium">{info.email ? t("Invitation link for {email}", { email: info.email }) : t("Invitation link")}</p>
      <input id="invite-link-input" readOnly value={info.link} onFocus={(e) => e.currentTarget.select()} className="input input-sm" aria-label={t("Invitation link")} />
      {info.code && <p className="text-sm">{t("Code")}: <code className="font-mono text-base font-semibold tracking-wider" data-testid="invite-code">{info.code}</code></p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} className="btn btn-outline btn-sm">{copied ? t("Copied") : t("Copy link")}</button>
        <a href={whatsappShareUrl(locale, info.org, info.link)} target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-sm">{t("Share on WhatsApp")}</a>
        <button type="button" onClick={onClose} className="btn btn-sm">{t("Close")}</button>
      </div>
      {info.code ? <p className="hint">{t("Valid for 7 days, one person only. Copy it now: it cannot be shown again.")}</p> : <p className="hint">
        {info.emailed === "sent" ? t("We also emailed it to that address.") : info.emailed === "failed" ? t("The email could not be sent. Share the link yourself.") : t("Emails are not set up on this server. Share the link yourself.")}
        {" "}{t("Copy it now: it cannot be shown again, but you can create a new one.")}
      </p>}
    </div>
  );
}
