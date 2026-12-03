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
import NewOrgView from "./NewOrgView";
import { STELLAR_FUNDING_HINT, activationOf, createProblem, defaultChain, humanError, isFundingError } from "./createOrgFlow";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";
import { proveWallet } from "@/lib/walletProof.client";

function Form({ defaultMint }: { defaultMint: string }) {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const [chain, setChain] = useState<ChainName>(defaultChain(pollarConfigured));
  const [advancedOpen, setAdvancedOpen] = useState(!pollarConfigured); // Phantom is the only way in without Pollar, so show it
  const phantom = useWalletPort();
  const pollar = usePollarWallet();
  // Stellar (default): the embedded wallet Pollar creates with Google or an email code. Solana: Phantom, under "Advanced options".
  const wallet = chain === "stellar" ? pollar.stellarPort : phantom;
  const reader = useMemo(() => getChainReader(chain, CHAIN_CONFIG), [chain]);
  const signer = useMemo(() => getChainSigner(chain, CHAIN_CONFIG), [chain]);

  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  // "later": start with only your wallet and invite admins 2 and 3 by email afterwards. "full": you already have all three wallets.
  const [team, setTeam] = useState<"later" | "full">("later");
  const [others, setOthers] = useState(["", ""]);
  const [mint, setMint] = useState(defaultMint);
  const asset = chain === "stellar" ? usdcTestnetAsset() : { code: "USDC", id: mint.trim(), decimals: 6 };
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState<TreasuryRef | null>(null);

  const members = wallet ? (team === "later" ? [wallet.address] : [wallet.address, ...others.map((o) => o.trim())]) : [];
  const found = createProblem({
    name, displayName, hasWallet: !!wallet, chain, mint, mintValid: reader.validateAddress(mint.trim()),
    team, memberAddresses: members, addressValid: (a) => reader.validateAddress(a),
  });
  const problem = found ? { kind: found.kind, text: t(found.key) } : null;

  async function register(ref: { multisigRef: string }) {
    setStep(chain === "solana" ? t("Approve in Phantom: sign a message to prove this wallet is yours (no funds move)...") : t("Confirming your account..."));
    const proof = await proveWallet(wallet!, "register-organization", chain);
    setStep(t("Checking your account..."));
    // The shared account can take a few seconds to be readable right after creation; the server does not burn the proof in that case.
    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await fetch("/api/orgs", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, displayName, multisigRef: ref.multisigRef, wallet: wallet!.address, asset, chain, team, proof }),
      });
      const body = (await res.json()) as { id?: string; error?: string; code?: string };
      if (res.ok && body.id) { toast.success(t("Community created")); return router.push(`/orgs/${body.id}`); }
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
        setStep(chain === "solana" ? t("Approve in Phantom: creating your shared account...") : t("Setting up your shared account..."));
        ref = await signer.createTreasury({ members, threshold: team === "later" ? 1 : 2, asset, declared: { threshold: 2, members: 3 } }, wallet);
        setCreated(ref);
      }
      await register(ref);
    } catch (e) {
      console.error("create community failed", e);
      setError(chain === "stellar" && isFundingError(e) ? `${t("We could not create it. The account may be short on funds.")} ${t(STELLAR_FUNDING_HINT)}` : humanError(e, t));
    } finally {
      setBusy(false); setStep("");
    }
  }

  return (
    <NewOrgView
      name={name} onName={setName} displayName={displayName} onDisplayName={setDisplayName}
      chain={chain} onChain={setChain} stellarAvailable={pollarConfigured}
      advancedOpen={advancedOpen} onAdvancedToggle={setAdvancedOpen}
      team={team} onTeam={setTeam} others={others} onOther={(i, v) => setOthers(others.map((x, j) => (j === i ? v : x)))}
      mint={mint} onMint={setMint} adminAddress={wallet?.address ?? null}
      account={{ active: !!wallet, label: chain === "stellar" ? pollar.email : null }}
      activation={activationOf({ ready: pollar.ready, stellarStatus: pollar.stellarStatus, configError: pollar.configError })}
      activationReason={pollar.stellarReason} onRetryConfig={pollar.retryConfig}
      onActivate={() => {
        if (!pollar.ready) return;                                   // the button is disabled then; never lose a click silently
        if (!pollar.signedIn) return pollar.openLogin();             // no session: Pollar's own sign-in window
        pollar.createStellarWallet();                                // session without a Stellar wallet (or a retry): create it
      }}
      phantomSlot={<ConnectWalletButton />}
      problem={problem} busy={busy} step={step} error={error} registeredOnChain={!!created} onCreate={create}
    />
  );
}

export default function NewOrgForm({ defaultMint }: { defaultMint: string }) {
  return (
    <SolanaWalletProvider rpcUrl={SOLANA_RPC_URL}>
      <PollarWalletProvider><Form defaultMint={defaultMint} /></PollarWalletProvider>
    </SolanaWalletProvider>
  );
}
