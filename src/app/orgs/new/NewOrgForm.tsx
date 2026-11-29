"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getChainReader, getChainSigner } from "@/chain/registry";
import type { TreasuryRef } from "@/chain/port";
import { ConnectWalletButton, SolanaWalletProvider, useWalletPort } from "@/chain/solana/wallet";
import { useToast } from "@/components/ui/Toaster";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";
import { proveWallet } from "@/lib/walletProof.client";

const CONFIG = { solana: { rpcUrl: SOLANA_RPC_URL, cluster: "devnet" as const } };

function Form({ defaultMint }: { defaultMint: string }) {
  const router = useRouter();
  const toast = useToast();
  const wallet = useWalletPort();
  const reader = useMemo(() => getChainReader("solana", CONFIG), []);
  const signer = useMemo(() => getChainSigner("solana", CONFIG), []);

  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [others, setOthers] = useState(["", ""]);
  const [mint, setMint] = useState(defaultMint);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState<TreasuryRef | null>(null);

  const members = wallet ? [wallet.address, ...others.map((o) => o.trim())] : [];
  const problem = !wallet ? "Connect Phantom first."
    : !name.trim() || !displayName.trim() ? "Add the organization name and your name."
    : !reader.validateAddress(mint.trim()) ? "The asset mint is not a valid address."
    : members.some((m) => !reader.validateAddress(m)) ? "Each member needs a valid wallet address."
    : new Set(members).size !== members.length ? "The three wallets must be different."
    : "";

  async function register(ref: { multisigRef: string }) {
    setStep("Approve in Phantom: sign a message to prove this wallet is yours (no funds move)...");
    const proof = await proveWallet(wallet!, "register-organization");
    setStep("Checking the multisig on-chain...");
    // The multisig can take a few seconds to be readable right after creation; the server does not burn the proof in that case.
    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await fetch("/api/orgs", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, displayName, multisigRef: ref.multisigRef, wallet: wallet!.address, asset: { code: "USDC", id: mint.trim(), decimals: 6 }, proof }),
      });
      const body = (await res.json()) as { id?: string; error?: string; code?: string };
      if (res.ok && body.id) { toast.success("Organization created"); return router.push(`/orgs/${body.id}`); }
      if (body.code === "not_found" && attempt < 5) { await new Promise((r) => setTimeout(r, 2000)); continue; }
      throw new Error(body.error ?? "Could not register the organization");
    }
  }

  async function create() {
    if (problem || !wallet) return;
    setBusy(true); setError("");
    try {
      let ref = created;
      if (!ref) {
        setStep("Approve in Phantom: creating your 2-of-3 multisig...");
        ref = await signer.createTreasury({ members, threshold: 2, asset: { code: "USDC", id: mint.trim(), decimals: 6 } }, wallet);
        setCreated(ref);
      }
      await register(ref);
    } catch (e) {
      setError((e as Error).message);
      toast.error((e as Error).message);
    } finally {
      setBusy(false); setStep("");
    }
  }

  const input = "input";
  return (
    <div className="page page-narrow">
      <h1 className="page-title">Create your organization</h1>
      <p className="page-lead">We set up a shared 2-of-3 account on Solana devnet. Two of the three admins must approve every payment.</p>
      <ConnectWalletButton />
      <div className="card card-pad flex flex-col gap-4">
      <input className={input} placeholder="Organization name (e.g. Orbit Community)" value={name} onChange={(e) => setName(e.target.value)} />
      <input className={input} placeholder="Your name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      <div className="flex flex-col gap-2">
        <span className="label">Admin wallets</span>
        <input className={`${input} font-mono text-xs`} readOnly value={wallet?.address ?? "Connect Phantom: this is admin 1"} />
        {others.map((o, i) => (
          <input key={i} className={`${input} font-mono text-xs`} placeholder={`Admin ${i + 2} wallet address`} value={o}
            onChange={(e) => setOthers(others.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
      </div>
      <label className="flex flex-col gap-1">
        <span className="label">Asset: USDC (devnet) mint</span>
        <input className={`${input} font-mono text-xs`} value={mint} onChange={(e) => setMint(e.target.value)} />
      </label>
      {created && <p className="notice notice-warn">Your multisig exists on-chain ({created.multisigRef}). Retrying only registers it.</p>}
      {problem && <p className="hint !text-sm">{problem}</p>}
      {step && <p className="notice animate-pulse" role="status">{step}</p>}
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
      <button onClick={create} disabled={!!problem || busy} aria-busy={busy} className="btn btn-primary">
        {busy ? "Working..." : created ? "Retry registration" : "Create organization"}
      </button>
      </div>
    </div>
  );
}

export default function NewOrgForm({ defaultMint }: { defaultMint: string }) {
  return (
    <SolanaWalletProvider rpcUrl={SOLANA_RPC_URL}>
      <Form defaultMint={defaultMint} />
    </SolanaWalletProvider>
  );
}
