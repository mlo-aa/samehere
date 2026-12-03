"use client";

import { useState } from "react";
import { whatsappShareUrl } from "@/domain/inviteLink";
import { useToast } from "@/components/ui/Toaster";
import { useLocale, useT } from "@/i18n/client";

/** Community settings: turn the public transparency page on, then copy or share its link. Off means the page is a 404. */
export default function PublicPageCard({ orgId, orgName, initial }: { orgId: string; orgName: string; initial: { enabled: boolean; slug: string | null } }) {
  const t = useT();
  const locale = useLocale();
  const toast = useToast();
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const link = state.slug && typeof window !== "undefined" ? `${window.location.origin}/c/${state.slug}` : state.slug ? `/c/${state.slug}` : "";

  async function toggle() {
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/orgs/${orgId}/public-page`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: !state.enabled }) });
      const body = (await res.json().catch(() => ({}))) as { enabled?: boolean; slug?: string | null; error?: string };
      if (!res.ok) throw new Error(t(body.error ?? "Something went wrong."));
      setState({ enabled: body.enabled === true, slug: body.slug ?? null });
      toast.success(body.enabled ? t("Public page is on") : t("Public page is off"));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); toast.success(t("Link copied")); } catch { toast.error(t("Could not copy. Select the link and copy it.")); }
  }
  async function share() {
    const text = t("Transparency of {org}", { org: orgName });
    if (typeof navigator !== "undefined" && navigator.share) { try { await navigator.share({ title: text, url: link }); } catch { /* closed by the person */ } return; }
    window.open(whatsappShareUrl(locale, orgName, link), "_blank", "noopener,noreferrer");
  }

  return (
    <section className="card card-pad flex flex-col gap-3" aria-labelledby="public-page-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="public-page-title" className="text-xl font-semibold tracking-tight">{t("Public transparency page")}</h2>
          <p className="hint mt-1">{t("Anyone with the link sees your logo, description, totals and verified payments. Never receipt files, emails or people's names.")}</p>
        </div>
        <button type="button" role="switch" aria-checked={state.enabled} onClick={toggle} disabled={busy} className={`btn btn-sm ${state.enabled ? "btn-primary" : "btn-outline"}`}>
          {state.enabled ? t("On") : t("Off")}
        </button>
      </div>
      {state.enabled && state.slug && (
        <div className="flex flex-col gap-2">
          <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="input input-sm" aria-label={t("Public page link")} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copy} className="btn btn-outline btn-sm">{t("Copy link")}</button>
            <button type="button" onClick={share} className="btn btn-outline btn-sm">{t("Share")}</button>
            <a href={`/c/${state.slug}`} target="_blank" rel="noreferrer" className="btn btn-sm">{t("Open page")}</a>
          </div>
        </div>
      )}
      {!state.enabled && <p className="hint">{t("It is off: the page does not exist for anyone.")}</p>}
      {error && <p role="alert" className="notice notice-danger">{error}</p>}
    </section>
  );
}
