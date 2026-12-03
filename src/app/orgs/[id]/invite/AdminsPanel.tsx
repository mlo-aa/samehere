"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getChainSigner } from "@/chain/registry";
import type { TreasuryRef } from "@/chain/port";
import { CHAIN_CONFIG } from "@/lib/chainConfig";
import PollarActivate from "@/components/PollarActivate";
import { activationOf } from "@/app/orgs/new/createOrgFlow";
import { PollarWalletProvider, pollarConfigured, usePollarWallet } from "@/chain/solana/pollarWallet";
import { ConnectWalletButton, SolanaWalletProvider, useWalletPort } from "@/chain/solana/wallet";
import { useToast } from "@/components/ui/Toaster";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";
import { paymentReadiness } from "@/domain/readiness";
import { readinessText } from "@/lib/readinessText";
import { useT } from "@/i18n/client";
import InviteLinkCard, { type InviteLinkInfo } from "@/components/InviteLinkCard";

type Stage = "needs_wallet" | "ready_to_add" | "on_chain" | "active";
interface TeamState {
  readiness: { ready: boolean; message?: string };
  chain: { members: number; threshold: number };
  declared: { threshold: number; members: number };
  walletService: "off" | "ok" | "unavailable";
  invites: { id: string; email: string; stage: Stage }[];
}
const CONFIG = CHAIN_CONFIG;
const STAGE_TEXT: Record<Stage, string> = {
  needs_wallet: "Waiting for them to sign in with this email and create their wallet",
  ready_to_add: "Wallet ready. Add them to the shared account",
  on_chain: "On the shared account. Waiting for them to confirm",
  active: "Admin",
};

function Panel({ orgId, treasury }: { orgId: string; treasury: TreasuryRef }) {
  const toast = useToast();
  const t = useT();
  const phantom = useWalletPort();
  const pollar = usePollarWallet();
  const stellar = treasury.chain === "stellar";
  const wallet = stellar ? pollar.stellarPort : (phantom ?? pollar.port);
  const signer = useMemo(() => getChainSigner(treasury.chain, CONFIG), [treasury.chain]);
  const [state, setState] = useState<TeamState | null>(null);
  const [email, setEmail] = useState("");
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
    const json = (await res.json().catch(() => ({}))) as { error?: string; plan?: { member?: string; newThreshold?: number }; link?: string; org?: string; emailed?: InviteLinkInfo["emailed"] };
    if (!res.ok) throw new Error(t(json.error ?? "Something went wrong."));
    return json;
  };

  const invite = () => act("invite", async () => {
    const sent = email.trim().toLowerCase();
    const r = await post(`/api/orgs/${orgId}/admins`, "POST", { email });
    if (r.link) setShown({ link: r.link, org: r.org ?? "", emailed: r.emailed ?? "disabled", email: sent });
    setEmail("");
  }, t("Invitation saved"));
  const renew = (inviteId: string, to: string) => act(`link:${inviteId}`, async () => {
    const r = await post(`/api/orgs/${orgId}/admins`, "PATCH", { inviteId });
    if (r.link) setShown({ link: r.link, org: r.org ?? "", emailed: r.emailed ?? "disabled", email: to });
  }, t("New link created"));
  const revoke = (inviteId: string) => act(`revoke:${inviteId}`, async () => { await post(`/api/orgs/${orgId}/admins`, "DELETE", { inviteId }); }, t("Invitation removed"));
  const add = (inviteId: string) => act(`add:${inviteId}`, async () => {
    if (!wallet) throw new Error(t("Connect your admin wallet first."));
    const { plan } = await post(`/api/orgs/${orgId}/admins/prepare`, "POST", { inviteId }); // the server says exactly what to sign
    if (!plan) throw new Error(t("The server did not return a plan."));
    await signer.addMember(treasury, { ...plan, declared: state!.declared }, wallet);
  }, t("Added to the shared account"));
  const finish = () => act("finish", async () => {
    if (!wallet) throw new Error(t("Connect your admin wallet first."));
    const { plan } = await post(`/api/orgs/${orgId}/admins/prepare`, "POST", { finish: true });
    if (!plan) throw new Error(t("The server did not return a plan."));
    await signer.addMember(treasury, { ...plan, declared: state!.declared }, wallet);
  }, t("Approvals updated"));
  const stuck = !!state && state.chain.members === state.declared.members && state.chain.threshold < state.declared.threshold;

  const seatsLeft = state ? Math.max(0, state.declared.members - state.chain.members - state.invites.filter((i) => i.stage !== "on_chain" && i.stage !== "active").length) : 0;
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
          {!stellar && <ConnectWalletButton />}
          <button onClick={finish} disabled={!!busy || !wallet} className="btn btn-primary self-start" aria-busy={busy === "finish"}>{busy === "finish" ? t("Working...") : t("Set approvals to {n}", { n: state.declared.threshold })}</button>
        </div>
      )}
      {state && state.walletService === "off" && <p className="notice">{t("Email wallets are not set up on this server, so people cannot join by email yet. Phantom still works: use “Join as admin”.")}</p>}
      {state && state.walletService === "unavailable" && <p className="notice notice-warn">{t("The wallet service is not answering right now. Wallets will show up when it is back.")}</p>}

      {state && state.invites.length > 0 && (
        <ul className="flex flex-col gap-2">
          {state.invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone bg-white px-3 py-2 text-sm">
              <span className="min-w-0"><span className="block break-all font-medium">{i.email}</span><span className="hint">{t(STAGE_TEXT[i.stage])}</span></span>
              <span className="flex gap-2">
                {i.stage === "ready_to_add" && <button onClick={() => add(i.id)} disabled={!!busy || !wallet} className="btn btn-primary btn-sm" aria-busy={busy === `add:${i.id}`}>{busy === `add:${i.id}` ? t("Working...") : t("Add to the shared account")}</button>}
                {(i.stage === "needs_wallet" || i.stage === "ready_to_add") && <button onClick={() => renew(i.id, i.email)} disabled={!!busy} className="btn btn-outline btn-sm" aria-busy={busy === `link:${i.id}`}>{busy === `link:${i.id}` ? t("Working...") : t("New link")}</button>}
                {(i.stage === "needs_wallet" || i.stage === "ready_to_add") && <button onClick={() => revoke(i.id)} disabled={!!busy} className="btn btn-outline btn-sm">{t("Remove")}</button>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {state && state.chain.threshold === 1 && seatsLeft > 0 && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void invite(); }}>
          <input className="input input-sm min-w-0 flex-1" type="email" required placeholder={t("email of the next admin")} value={email} onChange={(e) => setEmail(e.target.value)} aria-label={t("Email of the next admin")} />
          <button disabled={!!busy || !email.trim()} className="btn btn-outline btn-sm" aria-busy={busy === "invite"}>{t("Invite admin")}</button>
        </form>
      )}
      {shown && <InviteLinkCard info={shown} onClose={() => setShown(null)} />}
      {state && state.invites.some((i) => i.stage === "ready_to_add") && (
        <div className="flex flex-col gap-2">
          {!stellar && <ConnectWalletButton />}
          {pollarConfigured && (stellar ? !pollar.stellarAddress : !phantom && !pollar.address) && (stellar
            ? <PollarActivate activation={activationOf({ ready: pollar.ready, stellarStatus: pollar.stellarStatus, configError: pollar.configError })} reason={pollar.stellarReason} onActivate={pollar.signedIn ? pollar.createStellarWallet : pollar.openLogin} onRetryConfig={pollar.retryConfig} idleLabel={t("Sign in with email instead")} />
            : <button onClick={pollar.openLogin} className="btn btn-outline btn-sm self-start">{t("Sign in with email instead")}</button>)}
          <p className="hint !text-sm">{t("The wallet you sign with must already be on the shared account. Adding a person is one signature, and it takes effect right away.")}</p>
        </div>
      )}
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
    </section>
  );
}

export default function AdminsPanel(props: { orgId: string; treasury: TreasuryRef }) {
  return (
    <SolanaWalletProvider rpcUrl={SOLANA_RPC_URL}>
      <PollarWalletProvider><Panel {...props} /></PollarWalletProvider>
    </SolanaWalletProvider>
  );
}
