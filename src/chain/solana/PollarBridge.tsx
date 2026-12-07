"use client";

// The ONLY file that imports the Pollar SDK. It is loaded on demand by pollarWallet.tsx, and only when a Test mode key exists, so
// without keys the SDK chunk is never requested.
import { PollarProvider, usePollar, walletNotReadyReason } from "@pollar/react";
// The SDK ships its modal styles separately and does not inject them: without this sheet the login modal renders unstyled at the end of
// <body> (static, no z-index, giant logo). It lives here, not in the root layout, so the sheet loads with the SDK chunk (only when a Test
// mode key exists) instead of weighing on every page. Its rules are unlayered and prefixed `.pollar-*`, so they win over Tailwind's layered
// preflight and do not touch our classes.
import "@pollar/react/styles.css";
import type { TransactionInstruction } from "@solana/web3.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WalletPort } from "../port";
import { STELLAR_CREATE_TIMEOUT_MS, classifyCreateError, stellarStatusOf, waitForStellarWallet } from "./pollarStellar";
import type { PollarWalletState } from "./pollarWallet";
import { forgetPollarSession } from "./pollarSession";

export const POLLAR_NO_PROGRAM_CALLS =
  "This version of the wallet service cannot sign shared-account actions yet. Use Phantom, or ask the organization owner to update it.";

function Reporter({ onState }: { onState: (s: PollarWalletState) => void }) {
  const p = usePollar();
  const address = useMemo(() => p.wallets.find((w) => w.chain === "SOLANA")?.address ?? null, [p.wallets]);
  const stellarWallet = useMemo(() => p.wallets.find((w) => w.chain === "STELLAR") ?? null, [p.wallets]);
  // Creating a Stellar wallet for a session that has none (for example a Solana-only login). Progress is part of the state we report.
  const [creating, setCreating] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const stellarReason = stellarWallet ? walletNotReadyReason(stellarWallet, "STELLAR") : null;
  const stellarStatus = stellarStatusOf({
    authenticated: p.isAuthenticated, wallet: stellarWallet, notReady: stellarReason !== null,
    creating, unavailable, createFailed, timedOut,
  });
  // "Creating…" must not spin forever: past the limit it becomes "timeout" (a retry), and a new attempt restarts the clock.
  const waiting = stellarStatus === "creating" || stellarStatus === "timeout";
  useEffect(() => {
    if (!waiting) return;
    const id = setTimeout(() => setTimedOut(true), STELLAR_CREATE_TIMEOUT_MS);
    return () => { clearTimeout(id); setTimedOut(false); };
  }, [waiting, attempt]);
  const { createWallet, getClient } = p;
  // One token per attempt: a createWallet() that finishes late (an old attempt, or after the screen is gone) must not touch the state
  // of the attempt that is running now. Unmounting aborts the wait and invalidates the running attempt.
  const attemptRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => { attemptRef.current += 1; abortRef.current?.abort(); }, []);
  const createStellarWallet = useCallback(() => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const mine = ++attemptRef.current;
    const live = () => attemptRef.current === mine && !ac.signal.aborted;
    setCreating(true); setUnavailable(false); setCreateFailed(false); setTimedOut(false); setAttempt((n) => n + 1);
    createWallet()
      // Created, but the session may take a moment to list it: look a few times before deciding the app does not serve Stellar.
      .then(async () => { const found = await waitForStellarWallet(() => getClient().getWallets(), { signal: ac.signal }); if (live() && !found) setUnavailable(true); })
      .catch((e: unknown) => { if (!live()) return; if (classifyCreateError(e) === "unavailable") setUnavailable(true); else setCreateFailed(true); })
      .finally(() => { if (live()) setCreating(false); });
  }, [createWallet, getClient]);
  // Only a wallet Pollar says is usable gets a port: signing before its account exists would just fail.
  const stellarAddress = stellarStatus === "ready" ? stellarWallet?.address ?? null : null;
  const email = p.isAuthenticated ? p.getClient().getUserProfile()?.mail?.trim().toLowerCase() || null : null;
  const value = useMemo<PollarWalletState>(() => {
    const port: WalletPort | null = address ? {
      address,
      signTransaction: async () => { throw new Error("Email wallets do not hand out raw signatures: they send the action through the wallet service."); },
      signMessage: async () => { throw new Error("Email wallets cannot sign messages. They are recognised by the verified email instead."); },
      async sendInstructions(instructions) {
        const client = p.getClient();
        // `solana.callProgram` exists in the 0.12.1 pre-release of the SDK; the stable 0.12.0 has no such method.
        if (!client.solana?.callProgram) throw new Error(POLLAR_NO_PROGRAM_CALLS);
        const out = await client.solana.callProgram({ instructions: instructions as TransactionInstruction[] });
        if (out.status === "success" || out.status === "pending") return out.hash;
        throw new Error(out.status === "error" ? `The wallet service refused the action${"code" in out && out.code ? ` (${String(out.code)})` : ""}.` : "The action needs one more confirmation in the wallet.");
      },
    } : null;
    // Stellar: the transaction SOURCE is the wallet itself, so the contract's require_auth is satisfied by the transaction signature
    // (no separate auth entry). Pollar signs custodial Stellar transactions with signTx; samehere submits them to Soroban RPC.
    const stellarPort: WalletPort | null = stellarAddress ? {
      address: stellarAddress,
      async signTransaction(xdrBase64) {
        const out = await p.getClient().signTx(String(xdrBase64), { skipSponsorship: true });
        if (out.status === "signed") return out.signedXdr;
        throw new Error(out.status === "error" ? `The wallet service refused to sign${out.code ? ` (${out.code})` : ""}.` : "The action needs one more confirmation in the wallet.");
      },
      async signMessage(message) {
        const proof = await p.getClient().stellar.sep53.signMessage(new TextDecoder().decode(message));
        return Uint8Array.from(Buffer.from((proof as unknown as { signature: string }).signature, "base64"));
      },
    } : null;
    return { configured: true, ready: p.configStatus !== "loading", signedIn: p.isAuthenticated, address, email, openLogin: () => p.openLoginModal(), logout: () => { void Promise.resolve(p.logout()).catch(() => undefined).finally(() => { forgetPollarSession(); }); }, port, stellarAddress, stellarPort, stellarStatus, createStellarWallet, stellarReason, configError: p.configStatus === "error", retryConfig: () => p.retryConfig() };
  }, [p, address, email, stellarAddress, stellarStatus, createStellarWallet, stellarReason]);
  useEffect(() => { onState(value); }, [value, onState]);
  return null;
}

export default function PollarBridge({ apiKey, onState }: { apiKey: string; onState: (s: PollarWalletState) => void }) {
  return <PollarProvider client={{ apiKey }}><Reporter onState={onState} /></PollarProvider>;
}
