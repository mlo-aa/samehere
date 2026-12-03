"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getChainReader, getChainSigner } from "@/chain/registry";
import type { ChainName, TreasuryRef } from "@/chain/port";
import { PollarWalletProvider, pollarConfigured, usePollarWallet } from "@/chain/solana/pollarWallet";
import { usdcTestnetAsset } from "@/chain/stellar";
import { CHAIN_CONFIG } from "@/lib/chainConfig";
import { ConnectWalletButton, SolanaWalletProvider, useWalletPort } from "@/chain/solana/wallet";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";
import { proveWallet } from "@/lib/walletProof.client";

function Form({ defaultMint }: { defaultMint: string }) {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const [chain, setChain] = useState<ChainName>("solana");
  const phantom = useWalletPort();
  const pollar = usePollarWallet();
  // Solana: the creator signs with Phantom. Stellar: with the embedded Stellar wallet that Pollar creates (testnet).
  const wallet = chain === "stellar" ? pollar.stellarPort : phantom;
  const reader = useMemo(() => getChainReader(chain, CHAIN_CONFIG), [chain]);
  const signer = useMemo(() => getChainSigner(chain, CHAIN_CONFIG), [chain]);

  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  // "later": start with only your wallet and add admins 2 and 3 by email afterwards. "full": you already have all three wallets.
  const [team, setTeam] = useState<"later" | "full">("later");
  const [others, setOthers] = useState(["", ""]);
  const [mint, setMint] = useState(defaultMint);
  const asset = chain === "stellar" ? usdcTestnetAsset() : { code: "USDC", id: mint.trim(), decimals: 6 };
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState<TreasuryRef | null>(null);

  const members = wallet ? (team === "later" ? [wallet.address] : [wallet.address, ...others.map((o) => o.trim())]) : [];
  const problem = !wallet ? (chain === "stellar" ? t("Sign in with Pollar to create your Stellar wallet first.") : t("Connect Phantom first."))
    : !name.trim() || !displayName.trim() ? t("Add the organization name and your name.")
    : chain === "solana" && !reader.validateAddress(mint.trim()) ? t("The asset mint is not a valid address.")
    : members.some((m) => !reader.validateAddress(m)) ? t("Each member needs a valid wallet address.")
    : team === "full" && new Set(members).size !== members.length ? t("The three wallets must be different.")
    : "";

  async function register(ref: { multisigRef: string }) {
    setStep(t("Approve in Phantom: sign a message to prove this wallet is yours (no funds move)..."));
    const proof = await proveWallet(wallet!, "register-organization", chain);
    setStep(t("Checking the multisig on-chain..."));
    // The multisig can take a few seconds to be readable right after creation; the server does not burn the proof in that case.
    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await fetch("/api/orgs", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, displayName, multisigRef: ref.multisigRef, wallet: wallet!.address, asset, chain, team, proof }),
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
        setStep(chain === "stellar" ? t("Approve in your Pollar wallet: creating the treasury contract...") : team === "later" ? t("Approve in Phantom: creating your shared account...") : t("Approve in Phantom: creating the 2-of-3 multisig..."));
        ref = await signer.createTreasury({ members, threshold: team === "later" ? 1 : 2, asset, declared: { threshold: 2, members: 3 } }, wallet);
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
      {chain === "solana" && <ConnectWalletButton />}
      <div className="card card-pad flex flex-col gap-4">
      <div className="flex flex-col gap-2" role="group" aria-label={t("Which blockchain?")}>
        <span className="label">{t("Blockchain")}</span>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={chain === "solana"} onClick={() => setChain("solana")} className={`btn btn-sm ${chain === "solana" ? "btn-primary" : "btn-outline"}`}>{t("Solana devnet")}</button>
          <button type="button" aria-pressed={chain === "stellar"} onClick={() => setChain("stellar")} disabled={!pollarConfigured} className={`btn btn-sm ${chain === "stellar" ? "btn-primary" : "btn-outline"}`}>{t("Stellar testnet")}</button>
        </div>
        {chain === "stellar" && (
          <div className="flex flex-col gap-2">
            <p className="hint !text-sm">{t("The creator's wallet is a Stellar wallet that Pollar creates when you sign in with Google or an email code. It needs a little test XLM for fees.")}</p>
            {pollar.stellarAddress ? <p className="hint !text-sm">{t("Stellar wallet:")} <span className="break-all font-mono">{pollar.stellarAddress}</span></p>
              : <button type="button" onClick={pollar.openLogin} className="btn btn-outline btn-sm self-start">{t("Sign in with Pollar")}</button>}
          </div>
        )}
        {!pollarConfigured && <p className="hint !text-sm">{t("Stellar needs Pollar keys on this server.")}</p>}
      </div>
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
        <input className={`${input} font-mono text-xs`} readOnly aria-label={t("Admin 1 wallet")} value={wallet?.address ?? (chain === "stellar" ? t("Sign in with Pollar: this is admin 1") : t("Connect Phantom: this is admin 1"))} />
        {team === "full" && others.map((o, i) => (
          <input key={i} className={`${input} font-mono text-xs`} placeholder={t("Admin {n} wallet address", { n: i + 2 })} aria-label={t("Admin {n} wallet address", { n: i + 2 })} value={o}
            onChange={(e) => setOthers(others.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
      </div>
      {chain === "solana" ? (
        <label className="flex flex-col gap-1">
          <span className="label">{t("Asset: USDC (devnet) mint")}</span>
          <input className={`${input} font-mono text-xs`} value={mint} onChange={(e) => setMint(e.target.value)} />
        </label>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="label">{t("Asset: USDC (Stellar testnet)")}</span>
          <input className={`${input} font-mono text-xs`} readOnly value={asset.id} aria-label={t("Asset: USDC (Stellar testnet)")} />
          <p className="hint !text-sm">{t("Circle's testnet USDC. The recipient needs a trustline, and test USDC comes from faucet.circle.com.")}</p>
        </div>
      )}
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
      <PollarWalletProvider><Form defaultMint={defaultMint} /></PollarWalletProvider>
    </SolanaWalletProvider>
  );
}
