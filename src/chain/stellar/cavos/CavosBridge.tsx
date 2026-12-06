"use client";

// The ONLY module that imports the Cavos SDK. It is loaded on demand (see CavosWallet.tsx), and only for a signed-in person, so the landing
// and the public pages never download it.
//
// <CavosProvider> gets the person from samehere's own session ("Your own sign-in" in the Cavos dashboard, Supabase as the provider): `identity`
// is the Supabase user (userId = the token's `sub`) and `identityToken` returns the CURRENT Supabase access token, which Cavos verifies against
// Supabase's JWKS. Cavos skips its own login (no second sign-in, the modal never opens). The identity is not persisted. The wallet address comes from the user id + NEXT_PUBLIC_CAVOS_APP_SALT, so it is the same on every device and every return.
import { useEffect, useRef, useState } from "react";
import { CavosProvider, useCavos } from "@cavos/kit/react";
import type { WalletPort } from "../../port";
import { CAVOS_MODAL, cavosConfig } from "./config";
import { MIN_BALANCE_STROOPS, bytesToBase64, walletErrorText, type PrepStep, type WalletPhase } from "./prepare";

export interface BridgeState {
  phase: WalletPhase; address: string | null; port: WalletPort | null; step: PrepStep | null; error: string | null;
  retry: () => void; logout: () => void;
  /** Once per person: adds a Cavos passkey so another device can restore the wallet (see "Create your passkey"). */
  passkeyReady: boolean;
}

async function json<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: T }> {
  const res = await fetch(url, init);
  return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as T };
}
const post = (url: string, body?: unknown) => json<Record<string, string>>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

function Inner({ onState }: { onState: (s: BridgeState) => void }) {
  const cavos = useCavos();
  const { wallet, isLoading, authError, logout, walletStatus } = cavos;
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState<PrepStep | null>("connect");
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const running = useRef<string | null>(null);
  const stellar = wallet && wallet.chain === "stellar" ? wallet : null;
  const address = stellar?.address ?? null;

  useEffect(() => {
    if (!stellar || isLoading) return;
    const key = `${stellar.address}:${attempt}`;
    if (running.current === key) return; // StrictMode / re-render: never run the same attempt twice
    running.current = key;
    let cancelled = false;
    (async () => {
      try {
        setError(null);
        if (walletStatus.needsDeviceApproval) await cavos.authorizeDevice();
        if (walletStatus.isUndeployed) { setStep("create"); await stellar.create(); }
        setStep("fund");
        if ((await stellar.balance()) < MIN_BALANCE_STROOPS) {
          const r = await post("/api/wallet/fund");
          if (!r.ok) throw new Error("faucet");
        }
        setStep("link");
        const mine = await json<{ wallet?: string | null }>("/api/wallet/link");
        if (mine.body.wallet !== stellar.address) {
          const ch = await post("/api/wallet/challenge", { chain: "stellar", wallet: stellar.address, purpose: "link-wallet" });
          if (!ch.ok || !ch.body.message) throw new Error("challenge");
          const signed = await stellar.signMessage(ch.body.message);
          const done = await post("/api/wallet/link", { wallet: stellar.address, controlKey: signed.publicKey, nonce: ch.body.nonce, signature: bytesToBase64(signed.signature) });
          if (!done.ok) throw new Error(done.body.error ?? "link");
        }
        if (!cancelled) { setLinked(stellar.address); setStep(null); }
      } catch (e) {
        console.error("wallet preparation failed", e);
        if (!cancelled) { setError(walletErrorText(e)); setStep(null); }
      }
    })();
    return () => { cancelled = true; running.current = null; };
    // `cavos` and `walletStatus` change on every status tick; one run per wallet + attempt is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stellar?.address, isLoading, attempt]);

  const ready = !!stellar && linked === stellar.address && !error;
  const failed = !!error || (!!authError && !stellar && !isLoading);
  useEffect(() => {
    const port: WalletPort | null = ready && stellar ? {
      address: stellar.address,
      signTransaction: (xdr: unknown) => stellar.signXdr(String(xdr)),
      signMessage: async (m: Uint8Array) => (await stellar.signMessage(m)).signature,
    } : null;
    onState({
      phase: ready ? "ready" : failed ? "failed" : "preparing", address, port, step: ready ? null : step,
      error: error ?? (failed ? walletErrorText(authError) : null),
      retry: () => { setError(null); setStep("connect"); setLinked(null); setAttempt((n) => n + 1); },
      logout, passkeyReady: walletStatus.hasPasskey,
    });
  }, [ready, failed, address, step, error, authError, onState, logout, stellar, walletStatus.hasPasskey]);
  return null;
}

export default function CavosBridge({ identity, getToken, onState }: { identity: { userId: string; email?: string }; getToken: () => Promise<string>; onState: (s: BridgeState) => void }) {
  return <CavosProvider config={cavosConfig()} modal={CAVOS_MODAL} identity={identity} identityToken={getToken}><Inner onState={onState} /></CavosProvider>;
}
