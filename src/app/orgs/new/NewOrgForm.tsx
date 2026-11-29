"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getChainReader, getChainSigner } from "@/chain/registry";
import type { TreasuryRef } from "@/chain/port";
import { ConnectWalletButton, SolanaWalletProvider, useWalletPort } from "@/chain/solana/wallet";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";
import { proveWallet } from "@/lib/walletProof.client";

const CONFIG = { solana: { rpcUrl: SOLANA_RPC_URL, cluster: "devnet" as const } };

function Form({ defaultMint }: { defaultMint: string }) {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const wallet = useWalletPort();
  const reader = useMemo(() => getChainReader("solana", CONFIG), []);
  const signer = useMemo(() => getChainSigner("solana", CONFIG), []);

  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  // "later": start with only your wallet and add admins 2 and 3 by email afterwards. "full": you already have all three wallets.
  const [team, setTeam] = useState<"later" | "full">("later");
  const [others, setOthers] = useState(["", ""]);
  const [mint, setMint] = useState(defaultMint);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState<TreasuryRef | null>(null);

  const members = wallet ? (team === "later" ? [wallet.address] : [wallet.address, ...others.map((o) => o.trim())]) : [];
  const problem = !wallet ? t("Connect Phantom first.")
    : !name.trim() || !displayName.trim() ? t("Add the organization name and your name.")
    : !reader.validateAddress(mint.trim()) ? t("The asset mint is not a valid address.")
    : members.some((m) => !reader.validateAddress(m)) ? t("Each member needs a valid wallet address.")
    : team === "full" && new Set(members).size !== members.length ? t("The three wallets must be different.")
    : "";

  async function register(ref: { multisigRef: string }) {
    setStep(t("Approve in Phantom: sign a message to prove this wallet is yours (no funds move)..."));
    const proof = await proveWallet(wallet!, "register-organization");
    setStep(t("Checking the multisig on-chain..."));
    // The multisig can take a few seconds to be readable right after creation; the server does not burn the proof in that case.
    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await fetch("/api/orgs", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, displayName, multisigRef: ref.multisigRef, wallet: wallet!.address, asset: { code: "USDC", id: mint.trim(), decimals: 6 }, team, proof }),
      });
      const body = (await res.json()) as { id?: string; error?: string; code?: string };
      if (res.ok && body.id) { toast.success(t("Organization created")); return router.push(`/orgs/${body.id}`); }
      if (body.code === "not_found" && attempt < 5) { await new Promise((r) => setTimeout(r, 2000)); continue; }
      throw new Error(t(body.error ?? "Could not register the organization"));
    }
  }

  async function create() {
    if (problem || !wallet) return;
    setBusy(true); setError("");
    try {
      let ref = created;
      if (!ref) {
        setStep(team === "later" ? t("Approve in Phantom: creating your shared account...") : t("Approve in Phantom: creating the 2-of-3 multisig..."));
        ref = await signer.createTreasury({ members, threshold: team === "later" ? 1 : 2, asset: { code: "USDC", id: mint.trim(), decimals: 6 } }, wallet);
        setCreated(ref);
      }
      await register(ref);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false); setStep("");
    }
  }

  const input = "input";
  return (
    <div className="page page-narrow">
      <h1 className="page-title">{t("Create your organization")}</h1>
      <p className="page-lead">{t("A shared 2-of-3 account is set up on Solana devnet. Two of the three admins must approve every payment.")}</p>
      <ConnectWalletButton />
      <div className="card card-pad flex flex-col gap-4">
      <input className={input} placeholder={t("Organization name (e.g. Orbit Community)")} aria-label={t("Organization name")} value={name} onChange={(e) => setName(e.target.value)} />
      <input className={input} placeholder={t("Your name")} aria-label={t("Your name")} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      <div className="flex flex-col gap-2" role="group" aria-label={t("How do you want to set up your admins?")}>
        <span className="label">{t("Your admins")}</span>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={team === "later"} onClick={() => setTeam("later")} className={`btn btn-sm ${team === "later" ? "btn-primary" : "btn-outline"}`}>{t("Just me for now")}</button>
          <button type="button" aria-pressed={team === "full"} onClick={() => setTeam("full")} className={`btn btn-sm ${team === "full" ? "btn-primary" : "btn-outline"}`}>{t("I have all three wallets")}</button>
        </div>
        {team === "later" && <p className="hint !text-sm">{t("You start alone. Add admins 2 and 3 by email later: they sign in and get a wallet, no extension needed. Payments stay off until the team is complete.")}</p>}
        <span className="label">{t("Admin wallets")}</span>
        <input className={`${input} font-mono text-xs`} readOnly aria-label={t("Admin 1 wallet")} value={wallet?.address ?? t("Connect Phantom: this is admin 1")} />
        {team === "full" && others.map((o, i) => (
          <input key={i} className={`${input} font-mono text-xs`} placeholder={t("Admin {n} wallet address", { n: i + 2 })} aria-label={t("Admin {n} wallet address", { n: i + 2 })} value={o}
            onChange={(e) => setOthers(others.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
      </div>
      <label className="flex flex-col gap-1">
        <span className="label">{t("Asset: USDC (devnet) mint")}</span>
        <input className={`${input} font-mono text-xs`} value={mint} onChange={(e) => setMint(e.target.value)} />
      </label>
      {created && <p className="notice notice-warn">{t("The multisig exists on-chain ({ref}). Retrying only registers it.", { ref: created.multisigRef })}</p>}
      {problem && <p className="hint !text-sm">{problem}</p>}
      {step && <p className="notice motion-safe:animate-pulse" role="status">{step}</p>}
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
      <button onClick={create} disabled={!!problem || busy} aria-busy={busy} className="btn btn-primary">
        {busy ? t("Working...") : created ? t("Retry registration") : t("Create organization")}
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
