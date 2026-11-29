"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Invite = { id: string; email: string; role: string; account: "none" | "unconfirmed" | "confirmed" };
const field = "rounded-full border border-stone bg-off px-4 py-2 text-sm";

export default function InvitePanel({ orgId, invites }: { orgId: string; invites: Invite[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"solicitante" | "lector">("solicitante");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function call(key: string, url: string, init: RequestInit) {
    setBusy(key); setError("");
    try {
      const res = await fetch(url, init);
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Something went wrong.");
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
    if (await call("add", `/api/orgs/${orgId}/invites`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, role }) })) setEmail("");
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={add} className="flex flex-col gap-3 rounded-3xl border border-stone bg-off p-4">
        <input type="email" required className={field} placeholder="person@community.org" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email to invite" />
        <select className={field} value={role} onChange={(e) => setRole(e.target.value as "solicitante" | "lector")} aria-label="Role">
          <option value="solicitante">Requester (can ask for spending)</option>
          <option value="lector">Reader (can only read)</option>
        </select>
        <button disabled={busy !== "" || !email.trim()} className="rounded-full bg-lime px-5 py-3 font-medium text-ink disabled:opacity-40">{busy === "add" ? "Adding..." : "Add invitation"}</button>
        <p className="text-xs text-ink-500">Admins are not invited here: they join by proving they control a multisig wallet.</p>
      </form>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold tracking-tight">Pending invitations</h2>
        {invites.length === 0 ? <p className="text-sm text-ink-500">No pending invitations.</p> : (
          <ul className="flex flex-col gap-2">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-col gap-2 rounded-3xl border border-stone bg-off p-4 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="break-all font-medium">{i.email}</span>
                  <span className="label">{i.role === "lector" ? "Reader" : "Requester"}</span>
                </div>
                {i.account === "unconfirmed" && <p className="rounded-2xl bg-lime-200 p-2">This person has an account but has not confirmed their email. Approve to let them in now, or wait for them to confirm.</p>}
                {i.account === "confirmed" && <p className="text-ink-500">Has a confirmed account: they join the next time they open the app.</p>}
                <div className="flex gap-2">
                  {i.account === "unconfirmed" && (
                    <button onClick={() => call(`a${i.id}`, `/api/orgs/${orgId}/invites/${i.id}/approve`, { method: "POST" })} disabled={busy !== ""} className="rounded-full bg-lime px-4 py-2 font-medium text-ink disabled:opacity-40">
                      {busy === `a${i.id}` ? "Approving..." : "Approve"}
                    </button>
                  )}
                  <button onClick={() => call(`r${i.id}`, `/api/orgs/${orgId}/invites/${i.id}`, { method: "DELETE" })} disabled={busy !== ""} className="rounded-full border border-stone px-4 py-2 font-medium disabled:opacity-40">
                    {busy === `r${i.id}` ? "Revoking..." : "Revoke"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
