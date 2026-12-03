"use client";

import Link from "next/link";
import { useState } from "react";
import { whatsappShareUrl } from "@/domain/inviteLink";
import { useToast } from "@/components/ui/Toaster";
import { useLocale, useT } from "@/i18n/client";

export interface FundFlag { id: string; name: string; isPublic: boolean }

/** Community settings: the public profile (off = the page does not exist), its link, and WHICH funds appear on it. */
export default function PublicPageCard({ orgId, orgName, initial, funds }: { orgId: string; orgName: string; initial: { enabled: boolean; slug: string | null }; funds: FundFlag[] }) {
  const t = useT();
  const locale = useLocale();
  const toast = useToast();
  const [state, setState] = useState(initial);
  const [flags, setFlags] = useState(funds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const link = state.slug && typeof window !== "undefined" ? `${window.location.origin}/c/${state.slug}` : state.slug ? `/c/${state.slug}` : "";

  async function call(url: string, body: unknown) {
    const res = await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
    if (!res.ok) throw new Error(t(data.error ?? "Something went wrong."));
    return data;
  }
  async function toggle() {
    setBusy(true); setError("");
    try {
      const body = (await call(`/api/orgs/${orgId}/public-page`, { enabled: !state.enabled })) as { enabled?: boolean; slug?: string | null };
      setState({ enabled: body.enabled === true, slug: body.slug ?? null });
      toast.success(body.enabled ? t("Public profile is on") : t("Public profile is off"));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function toggleFund(f: FundFlag) {
    setBusy(true); setError("");
    try {
      const body = (await call(`/api/orgs/${orgId}/funds/${f.id}/public`, { publicProfile: !f.isPublic })) as { publicProfile?: boolean };
      setFlags((all) => all.map((x) => (x.id === f.id ? { ...x, isPublic: body.publicProfile === true } : x)));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); toast.success(t("Link copied")); } catch { toast.error(t("Could not copy. Select the link and copy it.")); }
  }
  async function share() {
    const text = t("Public profile of {org}", { org: orgName });
    if (typeof navigator !== "undefined" && navigator.share) { try { await navigator.share({ title: text, url: link }); } catch { /* closed by the person */ } return; }
    window.open(whatsappShareUrl(locale, orgName, link), "_blank", "noopener,noreferrer");
  }

  return (
    <section className="card card-pad flex flex-col gap-4" aria-labelledby="public-page-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="public-page-title" className="text-xl font-semibold tracking-tight">{t("Public profile")}</h2>
          <p className="hint mt-1">{t("Anyone with the link sees your logo, name, description and links, and only the funds you mark as public. Never your total balance, receipt files, emails or people's names.")}</p>
        </div>
        <button type="button" role="switch" aria-checked={state.enabled} aria-label={t("Public profile")} onClick={toggle} disabled={busy} className={`btn btn-sm ${state.enabled ? "btn-primary" : "btn-outline"}`}>
          {state.enabled ? t("On") : t("Off")}
        </button>
      </div>
      {!state.enabled && <p className="hint">{t("It is off: the page does not exist for anyone.")}</p>}
      {state.enabled && state.slug && (
        <div className="flex flex-col gap-2">
          <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="input input-sm" aria-label={t("Public profile link")} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copy} className="btn btn-outline btn-sm">{t("Copy link")}</button>
            <button type="button" onClick={share} className="btn btn-outline btn-sm">{t("Share")}</button>
            <a href={`/c/${state.slug}`} target="_blank" rel="noreferrer" className="btn btn-sm">{t("Open page")}</a>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <h3 className="label">{t("Funds on the public profile")}</h3>
        {flags.length === 0 && <p className="hint">{t("You have no funds yet.")}</p>}
        <ul className="flex flex-col gap-2">
          {flags.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone p-3">
              <div className="min-w-0">
                <div className="truncate font-medium">{f.name}</div>
                <Link href={`/orgs/${orgId}/funds/${f.id}`} className="link text-sm">{t("Edit photos and metrics")}</Link>
              </div>
              <button type="button" role="switch" aria-checked={f.isPublic} aria-label={`${f.name}: ${t("Public")}`} onClick={() => toggleFund(f)} disabled={busy} className={`btn btn-sm ${f.isPublic ? "btn-primary" : "btn-outline"}`}>
                {f.isPublic ? t("Public") : t("Private")}
              </button>
            </li>
          ))}
        </ul>
        <p className="hint">{t("A fund that is not marked public never appears, even when the profile is on.")}</p>
      </div>
      {error && <p role="alert" className="notice notice-danger">{error}</p>}
    </section>
  );
}
