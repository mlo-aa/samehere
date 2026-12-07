"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";
import InviteLinkCard, { type InviteLinkInfo } from "@/components/InviteLinkCard";

export type Invite = { id: string; email: string | null; role: string; mine: boolean; expiresAt: string };
const field = "input input-sm";

/**
 * "Invitar": the admin picks a role (and, if they want, one email that may accept) and gets a link + an 8-character code to share. Nothing is
 * emailed by samehere or Supabase. The link is shown once (only hashes are stored); a lost one is replaced by revoking and inviting again.
 */
export default function InvitePanel({ orgId, invites }: { orgId: string; invites: Invite[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"solicitante" | "lector">("solicitante");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [shown, setShown] = useState<InviteLinkInfo | null>(null);
  const toast = useToast();
  const t = useT();

  async function call(key: string, url: string, init: RequestInit, done: string) {
    setBusy(key); setError("");
    try {
      const res = await fetch(url, init);
      const body = (await res.json().catch(() => ({}))) as { error?: string; link?: string; code?: string; org?: string; email?: string | null; expiresAt?: string };
      if (!res.ok) throw new Error(t(body.error ?? "Something went wrong."));
      if (body.link) setShown({ link: body.link, org: body.org ?? "", code: body.code, email: body.email, expiresAt: body.expiresAt });
      toast.success(done);
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy("");
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (await call("add", `/api/orgs/${orgId}/invites`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role, email }) }, t("Invitation created"))) setEmail("");
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={add} className="card card-pad flex flex-col gap-3">
        <select className={field} value={role} onChange={(e) => setRole(e.target.value as "solicitante" | "lector")} aria-label={t("Role")}>
          <option value="solicitante">{t("Requester (can ask for spending)")}</option>
          <option value="lector">{t("Reader (can only read)")}</option>
        </select>
        <input type="email" className={field} placeholder={t("Only this email (optional)")} value={email} onChange={(e) => setEmail(e.target.value)} aria-label={t("Only this email (optional)")} />
        <button disabled={busy !== ""} aria-busy={busy === "add"} className="btn btn-primary">{busy === "add" ? t("Creating...") : t("Invite")}</button>
      </form>
      {shown && <InviteLinkCard info={shown} onClose={() => setShown(null)} />}
      {error && <p role="alert" className="notice notice-danger">{error}</p>}

      <section className="section-gap">
        <h2 className="text-xl font-semibold tracking-tight">{t("Pending invitations")}</h2>
        {invites.length === 0 ? <p className="notice">{t("No pending invitations.")}</p> : (
          <ul className="stagger flex flex-col gap-2">
            {invites.map((i) => (
              <li key={i.id} className="card card-pad flex flex-col gap-2 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="break-all font-medium">{i.email ?? t("Anyone with the link")}</span>
                  <span className="label">{i.role === "lector" ? t("Reader") : t("Requester")}</span>
                </div>
                <p className="hint">{t("Expires {date}", { date: new Date(i.expiresAt).toLocaleDateString() })}</p>
                {i.mine ? (
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => call(`r${i.id}`, `/api/orgs/${orgId}/invites/${i.id}`, { method: "DELETE" }, t("Invitation revoked"))} disabled={busy !== ""} aria-busy={busy === `r${i.id}`} className="btn btn-outline btn-sm">
                      {busy === `r${i.id}` ? t("Revoking...") : t("Revoke")}
                    </button>
                  </div>
                ) : <p className="hint">{t("Invited by another admin.")}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
