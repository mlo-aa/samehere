"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConnectWalletButton, SolanaWalletProvider, useWalletPort } from "@/chain/solana/wallet";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";
import { proveWallet } from "@/lib/walletProof.client";

function Form() {
  const router = useRouter();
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
      if (!res.ok || !body.id) throw new Error(body.error ?? "Could not join");
      router.push(`/orgs/${body.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const input = "rounded-full border border-stone bg-off px-5 py-3";
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-4 p-6">
      <h1 className="text-4xl font-semibold tracking-tighter">Join as admin</h1>
      <p className="text-ink-500">Your wallet must be one of the multisig&apos;s members. You sign a message to prove it is yours. No funds move.</p>
      <ConnectWalletButton />
      <input className={`${input} font-mono text-xs`} placeholder="Multisig address" value={multisig} onChange={(e) => setMultisig(e.target.value)} />
      <input className={input} placeholder="Your name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      {error && <p className="break-words text-sm text-red-700">{error}</p>}
      <button onClick={join} disabled={!wallet || !multisig.trim() || !displayName.trim() || busy} className="rounded-full bg-lime px-5 py-3 font-medium text-ink disabled:opacity-40">
        {busy ? "Working..." : "Join organization"}
      </button>
    </main>
  );
}

export default function JoinForm() {
  return (
    <SolanaWalletProvider rpcUrl={SOLANA_RPC_URL}>
      <Form />
    </SolanaWalletProvider>
  );
}
