"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getChainSigner } from "@/chain/registry";
import type { TreasuryRef } from "@/chain/port";
import { usdcTestnetAsset } from "@/chain/stellar";
import { useCavosWallet } from "@/chain/stellar/cavos/CavosWallet";
import WalletPreparing from "@/components/WalletPreparing";
import { CHAIN_CONFIG } from "@/lib/chainConfig";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";
import NewOrgView from "./NewOrgView";
import { STELLAR_FUNDING_HINT, createProblem, humanError, isFundingError } from "./createOrgFlow";

export default function NewOrgForm() {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const wallet = useCavosWallet().port; // the person's own wallet, opened by itself after sign-in
  const signer = useMemo(() => getChainSigner("stellar", CHAIN_CONFIG), []);

  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [admins, setAdmins] = useState(3);
  const [threshold, setThreshold] = useState(2);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [created, setCreated] = useState<TreasuryRef | null>(null);

  const found = createProblem({ name, displayName, walletReady: !!wallet, threshold, admins });
  const problem = found ? { kind: found.kind, text: t(found.key) } : null;
  const declared = { threshold, members: admins };

  async function register(ref: { multisigRef: string }) {
    setStep(t("Checking your account..."));
    // The shared account can take a few seconds to be readable right after creation; the server does not burn anything in that case.
    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await fetch("/api/orgs", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, displayName, multisigRef: ref.multisigRef, wallet: wallet!.address, asset: usdcTestnetAsset(), chain: "stellar", team: "later", declared }),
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
        setStep(t("Setting up your shared account..."));
        // Start alone with one approval; the other admins are added one by one and the threshold rises to the declared one.
        ref = await signer.createTreasury({ members: [wallet.address], threshold: 1, asset: usdcTestnetAsset(), declared }, wallet);
        setCreated(ref);
      }
      await register(ref);
    } catch (e) {
      console.error("create community failed", e);
      setError(isFundingError(e) ? `${t("We could not create it. The account may be short on funds.")} ${t(STELLAR_FUNDING_HINT)}` : humanError(e, t));
    } finally {
      setBusy(false); setStep("");
    }
  }

  return (
    <NewOrgView
      name={name} onName={setName} displayName={displayName} onDisplayName={setDisplayName}
      admins={admins} onAdmins={(n) => { setAdmins(n); if (threshold > n) setThreshold(Math.max(1, n)); }} threshold={threshold} onThreshold={setThreshold}
      walletSlot={<WalletPreparing />} walletAddress={wallet?.address ?? null}
      problem={problem} busy={busy} step={step} error={error} registeredOnChain={!!created} onCreate={create}
    />
  );
}
