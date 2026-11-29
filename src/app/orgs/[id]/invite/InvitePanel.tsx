"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";

type Invite = { id: string; email: string; role: string; mine: boolean };
const field = "input input-sm";

export default function InvitePanel({ orgId, invites }: { orgId: string; invites: Invite[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"solicitante" | "lector">("solicitante");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const toast = useToast();
  const t = useT();

  async function call(key: string, url: string, init: RequestInit, done: string) {
    setBusy(key); setError("");
    try {
      const res = await fetch(url, init);
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(t(body.error ?? "Something went wrong."));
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
    if (await call("add", `/api/orgs/${orgId}/invites`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, role }) }, t("Invitation added"))) setEmail("");
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={add} className="card card-pad flex flex-col gap-3">
        <input type="email" required className={field} placeholder={t("person@community.org")} value={email} onChange={(e) => setEmail(e.target.value)} aria-label={t("Email to invite")} />
        <select className={field} value={role} onChange={(e) => setRole(e.target.value as "solicitante" | "lector")} aria-label={t("Role")}>
          <option value="solicitante">{t("Requester (can ask for spending)")}</option>
          <option value="lector">{t("Reader (can only read)")}</option>
        </select>
        <button disabled={busy !== "" || !email.trim()} aria-busy={busy === "add"} className="btn btn-primary">{busy === "add" ? t("Adding...") : t("Add invitation")}</button>
        <p className="hint">{t("Admins are not invited here: they join by proving they control a multisig wallet.")}</p>
      </form>
      {error && <p role="alert" className="notice notice-danger">{error}</p>}

      <section className="section-gap">
        <h2 className="text-xl font-semibold tracking-tight">{t("Pending invitations")}</h2>
        {invites.length === 0 ? <p className="notice">{t("No pending invitations.")}</p> : (
          <ul className="stagger flex flex-col gap-2">
            {invites.map((i) => (
              <li key={i.id} className="card card-pad flex flex-col gap-2 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="break-all font-medium">{i.email}</span>
                  <span className="label">{i.role === "lector" ? t("Reader") : t("Requester")}</span>
                </div>
                {i.mine ? (
                  <div className="flex gap-2">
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
