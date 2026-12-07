"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getChainSigner } from "@/chain/registry";
import type { TreasuryRef } from "@/chain/port";
import { CHAIN_CONFIG } from "@/lib/chainConfig";
import { useWallet } from "@/chain/stellar/pollar/PollarWallet";
import WalletPreparing from "@/components/WalletPreparing";
import { useToast } from "@/components/ui/Toaster";
import { paymentReadiness } from "@/domain/readiness";
import { readinessText } from "@/lib/readinessText";
import { useT } from "@/i18n/client";
import InviteLinkCard, { type InviteLinkInfo } from "@/components/InviteLinkCard";
import { TEAM_REFRESH } from "./teamEvents";

type Stage = "needs_wallet" | "ready_to_add" | "on_chain" | "active" | "replaced";
interface TeamState {
  readiness: { ready: boolean; message?: string };
  chain: { members: number; threshold: number };
  declared: { threshold: number; members: number };
  invites: { id: string; email: string | null; accepted: boolean; stage: Stage; replaces?: string | null }[];
}
const CONFIG = CHAIN_CONFIG;
const STAGE_TEXT: Record<Stage, string> = {
  needs_wallet: "Waiting for them to sign in to samehere with this email",
  ready_to_add: "Wallet ready. Add them to the shared account",
  replaced: "Replaced: now a reader",
  on_chain: "On the shared account. Waiting for them to confirm",
  active: "Admin",
};

function Panel({ orgId, treasury }: { orgId: string; treasury: TreasuryRef }) {
  const toast = useToast();
  const t = useT();
  const wallet = useWallet().port; // the person's own wallet; null until it is ready
  const signer = useMemo(() => getChainSigner(treasury.chain, CONFIG), [treasury.chain]);
  const [state, setState] = useState<TeamState | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [shown, setShown] = useState<InviteLinkInfo | null>(null);

  const sync = useCallback(async () => {
    const res = await fetch(`/api/orgs/${orgId}/admins/sync`, { method: "POST" });
    const body = (await res.json()) as TeamState & { error?: string };
    if (!res.ok) throw new Error(t(body.error ?? "Could not read the team"));
    setState(body);
  }, [orgId, t]);

  useEffect(() => {
    const timer = setTimeout(() => { sync().catch((e) => setError((e as Error).message)); }, 0); // first read, outside the effect body
    return () => clearTimeout(timer);
  }, [sync]);
  useEffect(() => { // another panel changed the team (a replacement was invited or applied)
    const again = () => { sync().catch(() => undefined); };
    window.addEventListener(TEAM_REFRESH, again);
    return () => window.removeEventListener(TEAM_REFRESH, again);
  }, [sync]);
  // People finish their side on their own time: look again every ~15 s while there are open invitations.
  useEffect(() => {
    if (!state?.invites.some((i) => i.stage !== "active")) return;
    const id = setInterval(() => { if (document.visibilityState === "visible") sync().catch(() => undefined); }, 15_000);
    return () => clearInterval(id);
  }, [state, sync]);

  async function act(key: string, fn: () => Promise<void>, done: string) {
    setBusy(key); setError("");
    try { await fn(); toast.success(done); await sync(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }
  const post = async (url: string, method: string, body: unknown) => {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as { error?: string; plan?: { member?: string; newThreshold?: number; replace?: { old: string; next: string } }; link?: string; code?: string; org?: string; expiresAt?: string };
    if (!res.ok) throw new Error(t(json.error ?? "Something went wrong."));
    return json;
  };

  const invite = () => act("invite", async () => {
    const r = await post(`/api/orgs/${orgId}/admins`, "POST", {});
    if (r.link) setShown({ link: r.link, org: r.org ?? "", code: r.code, expiresAt: r.expiresAt });
  }, t("Invitation created"));
  const renew = (inviteId: string) => act(`link:${inviteId}`, async () => {
    const r = await post(`/api/orgs/${orgId}/admins`, "PATCH", { inviteId });
    if (r.link) setShown({ link: r.link, org: r.org ?? "", code: r.code, expiresAt: r.expiresAt });
  }, t("New link created"));
  const revoke = (inviteId: string) => act(`revoke:${inviteId}`, async () => { await post(`/api/orgs/${orgId}/admins`, "DELETE", { inviteId }); }, t("Invitation removed"));
  const add = (inviteId: string) => act(`add:${inviteId}`, async () => {
    if (!wallet) throw new Error(t("Your wallet is not ready yet."));
    const { plan } = await post(`/api/orgs/${orgId}/admins/prepare`, "POST", { inviteId }); // the server says exactly what to sign
    if (!plan) throw new Error(t("The server did not return a plan."));
    if (plan.replace) { // swapping an admin of a full team: it is a proposal the other admins approve (see "Change the team")
      if (!signer.proposeReplace) throw new Error(t("This chain cannot do that."));
      await signer.proposeReplace(treasury, plan.replace, wallet);
      return;
    }
    await signer.addMember(treasury, { ...plan, declared: state!.declared }, wallet);
  }, t("Added to the shared account"));
  const finish = () => act("finish", async () => {
    if (!wallet) throw new Error(t("Your wallet is not ready yet."));
    const { plan } = await post(`/api/orgs/${orgId}/admins/prepare`, "POST", { finish: true });
    if (!plan) throw new Error(t("The server did not return a plan."));
    await signer.addMember(treasury, { ...plan, declared: state!.declared }, wallet);
  }, t("Approvals updated"));
  // A replacement (propose_replace) is for a complete team (as many admins on the chain as declared). Until then a person is ADDED (add_member).
  const canReplace = !!state && state.chain.members >= state.declared.members;
  const stuck = !!state && state.chain.members === state.declared.members && state.chain.threshold < state.declared.threshold;

  const seatsLeft = state ? Math.max(0, state.declared.members - state.chain.members - state.invites.filter((i) => i.stage !== "on_chain" && i.stage !== "active" && i.stage !== "replaced").length) : 0;
  return (
    <section id="admins" className="card card-pad flex flex-col gap-4">
      <div>
        <div className="label">{t("Team")}</div>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">{t("Admins of the shared account")}</h2>
        {state && <p className="hint mt-1 tabular">{state.declared.threshold === 1 ? t("{ready} of {members} admins ready · 1 approval needed", { ready: state.chain.members, members: state.declared.members }) : t("{ready} of {members} admins ready · {need} approvals needed", { ready: state.chain.members, members: state.declared.members, need: state.declared.threshold })}</p>}
      </div>
      {state && !state.readiness.ready && <p role="status" className="notice notice-warn">{readinessText(paymentReadiness(state.declared, { threshold: state.chain.threshold, members: state.chain.members }), state.chain, state.declared, t)}</p>}
      {state?.readiness.ready && <p role="status" className="notice">{t("The team is complete. Payments are on.")}</p>}
      {stuck && (
        <div className="flex flex-col gap-2">
          <p className="notice notice-warn">{t("Every admin is on the shared account, but it still asks for {have} approvals. One signature sets it to {need}.", { have: state.chain.threshold, need: state.declared.threshold })}</p>
          <WalletPreparing />
          <button onClick={finish} disabled={!!busy || !wallet} className="btn btn-primary self-start" aria-busy={busy === "finish"}>{busy === "finish" ? t("Working...") : t("Set approvals to {n}", { n: state.declared.threshold })}</button>
        </div>
      )}
      {state && state.invites.length > 0 && (
        <ul className="flex flex-col gap-2">
          {state.invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone bg-white px-3 py-2 text-sm">
              <span className="min-w-0"><span className="block break-all font-medium">{i.email ?? t("Anyone with the link")}</span><span className="hint">{t(i.accepted ? (i.replaces && canReplace && i.stage === "ready_to_add" ? "Wallet ready. Propose the replacement" : STAGE_TEXT[i.stage]) : "Waiting for them to open the link")}</span></span>
              <span className="flex gap-2">
                {i.stage === "ready_to_add" && <button onClick={() => add(i.id)} disabled={!!busy || !wallet} className="btn btn-primary btn-sm" aria-busy={busy === `add:${i.id}`}>{busy === `add:${i.id}` ? t("Working...") : i.replaces && canReplace ? t("Propose the replacement") : t("Add to the shared account")}</button>}
                {!i.accepted && i.stage === "needs_wallet" && <button onClick={() => renew(i.id)} disabled={!!busy} className="btn btn-outline btn-sm" aria-busy={busy === `link:${i.id}`}>{busy === `link:${i.id}` ? t("Working...") : t("New link")}</button>}
                {(i.stage === "needs_wallet" || i.stage === "ready_to_add") && <button onClick={() => revoke(i.id)} disabled={!!busy} className="btn btn-outline btn-sm">{t("Remove")}</button>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {state && state.chain.threshold === 1 && seatsLeft > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void invite()} disabled={!!busy} className="btn btn-outline btn-sm" aria-busy={busy === "invite"}>{busy === "invite" ? t("Creating...") : t("Invite admin")}</button>
          <span className="hint">{t("You get a link and a code to share. Nothing is emailed.")}</span>
        </div>
      )}
      {shown && <InviteLinkCard info={shown} onClose={() => setShown(null)} />}
      {state && state.invites.some((i) => i.stage === "ready_to_add") && (
        <div className="flex flex-col gap-2">
          <WalletPreparing />
          <p className="hint !text-sm">{t("The wallet you sign with must already be on the shared account. Adding a person is one signature, and it takes effect right away.")}</p>
        </div>
      )}
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
    </section>
  );
}

export default function AdminsPanel(props: { orgId: string; treasury: TreasuryRef }) {
  return <Panel {...props} />;
}
