"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConnectWalletButton, SolanaWalletProvider, useWalletPort } from "@/chain/solana/wallet";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";
import { proveWallet } from "@/lib/walletProof.client";

function Form() {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const wallet = useWalletPort();
  const [multisig, setMultisig] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function join() {
    if (!wallet) return;
    setBusy(true); setError("");
    try {
      const proof = await proveWallet(wallet, "claim-admin");
      const res = await fetch("/api/orgs/claim-admin", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ multisigRef: multisig.trim(), displayName, wallet: wallet.address, proof }),
      });
      const body = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !body.id) throw new Error(t(body.error ?? "Could not join"));
      toast.success(t("You joined the organization"));
      router.push(`/orgs/${body.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const input = "input";
  return (
    <div className="page page-narrow">
      <h1 className="page-title">{t("Join as admin")}</h1>
      <p className="page-lead">{t("The wallet must be one of the multisig's members. A message is signed to prove it is yours. No funds move.")}</p>
      <ConnectWalletButton />
      <div className="card card-pad flex flex-col gap-4">
      <input className={`${input} font-mono text-xs`} placeholder={t("Multisig address")} aria-label={t("Multisig address")} value={multisig} onChange={(e) => setMultisig(e.target.value)} />
      <input className={input} placeholder={t("Your name")} aria-label={t("Your name")} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
      <button onClick={join} disabled={!wallet || !multisig.trim() || !displayName.trim() || busy} aria-busy={busy} className="btn btn-primary">
        {busy ? t("Working...") : t("Join organization")}
      </button>
      </div>
    </div>
  );
}

export default function JoinForm() {
  return (
    <SolanaWalletProvider rpcUrl={SOLANA_RPC_URL}>
      <Form />
    </SolanaWalletProvider>
  );
}
