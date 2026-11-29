"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getChainSigner } from "@/chain/registry";
import type { TreasuryRef } from "@/chain/port";
import { PollarWalletProvider, pollarConfigured, usePollarWallet } from "@/chain/solana/pollarWallet";
import { ConnectWalletButton, SolanaWalletProvider, useWalletPort } from "@/chain/solana/wallet";
import { useToast } from "@/components/ui/Toaster";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";

type Stage = "needs_wallet" | "ready_to_add" | "on_chain" | "active";
interface TeamState {
  readiness: { ready: boolean; message?: string };
  chain: { members: number; threshold: number };
  declared: { threshold: number; members: number };
  walletService: "off" | "ok" | "unavailable";
  invites: { id: string; email: string; stage: Stage }[];
}
const CONFIG = { solana: { rpcUrl: SOLANA_RPC_URL, cluster: "devnet" as const } };
const STAGE_TEXT: Record<Stage, string> = {
  needs_wallet: "Waiting for them to sign in with this email and create their wallet",
  ready_to_add: "Wallet ready. Add them to the shared account",
  on_chain: "On the shared account. Waiting for them to confirm",
  active: "Admin",
};

function Panel({ orgId, treasury }: { orgId: string; treasury: TreasuryRef }) {
  const toast = useToast();
  const phantom = useWalletPort();
  const pollar = usePollarWallet();
  const wallet = phantom ?? pollar.port;
  const signer = useMemo(() => getChainSigner("solana", CONFIG), []);
  const [state, setState] = useState<TeamState | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const sync = useCallback(async () => {
    const res = await fetch(`/api/orgs/${orgId}/admins/sync`, { method: "POST" });
    const body = (await res.json()) as TeamState & { error?: string };
    if (!res.ok) throw new Error(body.error ?? "Could not read the team");
    setState(body);
  }, [orgId]);

  useEffect(() => {
    const t = setTimeout(() => { sync().catch((e) => setError((e as Error).message)); }, 0); // first read, outside the effect body
    return () => clearTimeout(t);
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
    const json = (await res.json().catch(() => ({}))) as { error?: string; plan?: { member?: string; newThreshold?: number } };
    if (!res.ok) throw new Error(json.error ?? "Something went wrong.");
    return json;
  };

  const invite = () => act("invite", async () => { await post(`/api/orgs/${orgId}/admins`, "POST", { email }); setEmail(""); }, "Invitation saved");
  const revoke = (inviteId: string) => act(`revoke:${inviteId}`, async () => { await post(`/api/orgs/${orgId}/admins`, "DELETE", { inviteId }); }, "Invitation removed");
  const add = (inviteId: string) => act(`add:${inviteId}`, async () => {
    if (!wallet) throw new Error("Connect your admin wallet first.");
    const { plan } = await post(`/api/orgs/${orgId}/admins/prepare`, "POST", { inviteId }); // the server says exactly what to sign
    if (!plan) throw new Error("The server did not return a plan.");
    await signer.addMember(treasury, { ...plan, declared: state!.declared }, wallet);
  }, "Added to the shared account");
  const finish = () => act("finish", async () => {
    if (!wallet) throw new Error("Connect your admin wallet first.");
    const { plan } = await post(`/api/orgs/${orgId}/admins/prepare`, "POST", { finish: true });
    if (!plan) throw new Error("The server did not return a plan.");
    await signer.addMember(treasury, { ...plan, declared: state!.declared }, wallet);
  }, "Approvals updated");
  const stuck = !!state && state.chain.members === state.declared.members && state.chain.threshold < state.declared.threshold;

  const seatsLeft = state ? Math.max(0, state.declared.members - state.chain.members - state.invites.filter((i) => i.stage !== "on_chain" && i.stage !== "active").length) : 0;
  return (
    <section id="admins" className="card card-pad flex flex-col gap-4">
      <div>
        <div className="label">Team</div>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">Admins of the shared account</h2>
        {state && <p className="hint mt-1 tabular">Now: {state.chain.members} admin{state.chain.members === 1 ? "" : "s"}, {state.chain.threshold} approval{state.chain.threshold === 1 ? "" : "s"}. Required: {state.declared.threshold} of {state.declared.members}.</p>}
      </div>
      {state && !state.readiness.ready && <p role="status" className="notice notice-warn">{state.readiness.message}</p>}
      {state?.readiness.ready && <p role="status" className="notice">The team is complete. Payments are on.</p>}
      {stuck && (
        <div className="flex flex-col gap-2">
          <p className="notice notice-warn">Every admin is on the shared account, but it still asks for {state.chain.threshold} approval{state.chain.threshold === 1 ? "" : "s"}. One signature sets it to {state.declared.threshold}.</p>
          <ConnectWalletButton />
          <button onClick={finish} disabled={!!busy || !wallet} className="btn btn-primary self-start" aria-busy={busy === "finish"}>{busy === "finish" ? "Working..." : `Set approvals to ${state.declared.threshold}`}</button>
        </div>
      )}
      {state && state.walletService === "off" && <p className="notice">Email wallets are not set up on this server, so people cannot join by email yet. Phantom still works: use “Join as admin”.</p>}
      {state && state.walletService === "unavailable" && <p className="notice notice-warn">The wallet service is not answering right now. Wallets will show up when it is back.</p>}

      {state && state.invites.length > 0 && (
        <ul className="flex flex-col gap-2">
          {state.invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone bg-white px-3 py-2 text-sm">
              <span className="min-w-0"><span className="block break-all font-medium">{i.email}</span><span className="hint">{STAGE_TEXT[i.stage]}</span></span>
              <span className="flex gap-2">
                {i.stage === "ready_to_add" && <button onClick={() => add(i.id)} disabled={!!busy || !wallet} className="btn btn-primary btn-sm" aria-busy={busy === `add:${i.id}`}>{busy === `add:${i.id}` ? "Working..." : "Add to the shared account"}</button>}
                {(i.stage === "needs_wallet" || i.stage === "ready_to_add") && <button onClick={() => revoke(i.id)} disabled={!!busy} className="btn btn-outline btn-sm">Remove</button>}
              </span>
            </li>
          ))}
        </ul>
      )}

      {state && state.chain.threshold === 1 && seatsLeft > 0 && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void invite(); }}>
          <input className="input input-sm min-w-0 flex-1" type="email" required placeholder="email of the next admin" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email of the next admin" />
          <button disabled={!!busy || !email.trim()} className="btn btn-outline btn-sm" aria-busy={busy === "invite"}>Invite admin</button>
        </form>
      )}
      {state && state.invites.some((i) => i.stage === "ready_to_add") && (
        <div className="flex flex-col gap-2">
          <ConnectWalletButton />
          {pollarConfigured && !phantom && !pollar.address && <button onClick={pollar.openLogin} className="btn btn-outline btn-sm self-start">Sign in with email instead</button>}
          <p className="hint !text-sm">The wallet you sign with must already be on the shared account. Adding a person is one signature, and it takes effect right away.</p>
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
