"use client";

// The ONLY file that imports the Pollar SDK. It is loaded on demand by PollarWallet.tsx, and only for a signed-in person with a Test mode key,
// so the landing and the public pages never download it.
//
// Pollar keeps its own session (email code or Google). The person signs in to it once with the SAME email as samehere; a Pollar session with
// another email is closed and ignored. Once Pollar has a usable Stellar wallet for them, this file prepares it (test XLM, USDC trustline) and
// links its G address to the samehere account with a SEP-53 signature.
import { PollarProvider, usePollar, walletNotReadyReason } from "@pollar/react";
// The SDK ships its modal styles separately and does not inject them: without this sheet the login modal renders unstyled. It lives here, not in
// the root layout, so the sheet loads with the SDK chunk instead of weighing on every page.
import "@pollar/react/styles.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WalletPort } from "../../port";
import { POLLAR_KEY, pollarDebugEnabled } from "./config";
import { STELLAR_CREATE_TIMEOUT_MS, classifyCreateError, stellarStatusOf, waitForStellarWallet } from "./pollarStellar";
import { WRONG_METHOD_CODE, WRONG_METHOD_TEXT, isLoginMethod, loginMethodVerdict, sessionMethod, type LoginMethod } from "./loginMethod";
import { forgetPollarSession, pollarEmailMismatch } from "./pollarSession";
import { MIN_BALANCE_STROOPS, USDC_TRUSTLINE, bytesToBase64, hasUsdcTrustline, nativeBalanceStroops, walletErrorText, type PrepStep, type WalletPhase } from "./prepare";
import { addUsdcTrustline } from "./trustline";
import { walletLog } from "./walletLog";

export interface BridgeState {
  phase: WalletPhase; address: string | null; port: WalletPort | null; step: PrepStep | null; error: string | null;
  retry: () => void; logout: () => void;
  /** Real Pollar sign-out, then reopens the sign-in window so the person can choose the method again. */
  switchMethod?: () => void;
  /** Opens Pollar's own sign-in window (an email code, or Google). */
  openLogin: () => void;
  errorCode: string | null;
  /** The person signed in with another Pollar method than the one that linked their wallet: Retry cannot fix it, they must sign out and use the other method. */
  wrongMethod?: boolean;
  /** The raw reason, only in non-production builds and on previews (pollarDebugEnabled); null otherwise. */
  errorDetail: string | null;
}

const SHOW_DETAIL = pollarDebugEnabled();

/** The sentence for a person who signed in with another method (our own check, or the server refusing to relink a wallet that is already a member). Null for any other error. */
function wrongMethodText(e: unknown): string | null {
  const o = (e && typeof e === "object" ? e : {}) as { code?: unknown; use?: unknown; linkedMethod?: unknown };
  if (o.code === WRONG_METHOD_CODE) return WRONG_METHOD_TEXT[isLoginMethod(o.use) ? o.use : "unknown"];
  if (o.code === "wallet_is_member") return WRONG_METHOD_TEXT[isLoginMethod(o.linkedMethod) ? o.linkedMethod : "unknown"];
  return null;
}

function describeError(e: unknown): { code: string; message: string } {
  const o = (e && typeof e === "object" ? e : {}) as { code?: unknown; message?: unknown; name?: unknown };
  return { code: String(o.code ?? o.name ?? "unknown"), message: String(o.message ?? (typeof e === "string" ? e : "")) };
}

async function json<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: T }> {
  const res = await fetch(url, init);
  return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as T };
}
const post = (url: string, body?: unknown) => json<Record<string, string>>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

function Inner({ onState, email, onLinked }: { onState: (s: BridgeState) => void; email: string; onLinked: () => void }) {
  const p = usePollar();
  const pRef = useRef(p);
  useEffect(() => { pRef.current = p; });
  const onLinkedRef = useRef(onLinked);
  useEffect(() => { onLinkedRef.current = onLinked; }, [onLinked]);

  const pollarEmail = p.isAuthenticated ? p.getClient().getUserProfile()?.mail?.trim().toLowerCase() || null : null;
  const stranger = p.isAuthenticated && pollarEmailMismatch(pollarEmail, email);
  const stellarWallet = useMemo(() => (stranger ? null : p.wallets.find((w) => w.chain === "STELLAR") ?? null), [p.wallets, stranger]);
  // How this Pollar session signed in (Google, email code…): Pollar gives a different wallet per method.
  const method = sessionMethod(stellarWallet && stellarWallet.custody === "internal" ? stellarWallet.provider : null);
  const stellarReason = stellarWallet ? walletNotReadyReason(stellarWallet, "STELLAR") : null;

  // A session left in this browser by another person: close it and forget it, then ask for the login again.
  const { logout: pollarLogout } = p;
  useEffect(() => {
    if (!stranger) return;
    walletLog("the wallet session belongs to another email: closing it");
    void Promise.resolve(pollarLogout()).catch(() => undefined);
    forgetPollarSession();
  }, [stranger, pollarLogout]);

  // Creating a Stellar wallet for a session that has none. Progress is part of the state we report.
  const [creating, setCreating] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [createFailed, setCreateFailed] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const stellarStatus = stellarStatusOf({ authenticated: p.isAuthenticated && !stranger, wallet: stellarWallet, notReady: stellarReason !== null, creating, unavailable, createFailed, timedOut });
  const waiting = stellarStatus === "creating" || stellarStatus === "timeout";
  useEffect(() => {
    if (!waiting) return;
    const id = setTimeout(() => setTimedOut(true), STELLAR_CREATE_TIMEOUT_MS);
    return () => { clearTimeout(id); setTimedOut(false); };
  }, [waiting, attempt]);

  const { createWallet, getClient } = p;
  const attemptRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => { attemptRef.current += 1; abortRef.current?.abort(); }, []);
  const createStellarWallet = useCallback(() => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    const mine = ++attemptRef.current;
    const live = () => attemptRef.current === mine && !ac.signal.aborted;
    walletLog("creating the Stellar wallet");
    setCreating(true); setUnavailable(false); setCreateFailed(false); setTimedOut(false); setAttempt((n) => n + 1);
    createWallet()
      .then(async () => { const found = await waitForStellarWallet(() => getClient().getWallets(), { signal: ac.signal }); if (live() && !found) setUnavailable(true); })
      .catch((e: unknown) => { if (!live()) return; walletLog("creating the wallet failed", describeError(e), "error"); if (classifyCreateError(e) === "unavailable") setUnavailable(true); else setCreateFailed(true); })
      .finally(() => { if (live()) setCreating(false); });
  }, [createWallet, getClient]);
  // A signed-in person with no Stellar wallet gets one by itself, once (a failure shows Retry; it never loops).
  const autoCreated = useRef(false);
  useEffect(() => {
    if (stellarStatus !== "missing" || autoCreated.current) return;
    autoCreated.current = true;
    const id = setTimeout(createStellarWallet, 0);
    return () => clearTimeout(id);
  }, [stellarStatus, createStellarWallet]);

  const address = stellarStatus === "ready" ? stellarWallet?.address ?? null : null;
  const port = useMemo<WalletPort | null>(() => address ? {
    address,
    // The wallet is the transaction SOURCE, so the contract's require_auth is satisfied by the transaction signature. Pollar signs, samehere submits.
    async signTransaction(xdr) {
      const out = await pRef.current.getClient().signTx(String(xdr), { skipSponsorship: true });
      if (out.status === "signed") return out.signedXdr;
      throw new Error(out.status === "error" ? `The wallet service refused to sign${out.code ? ` (${out.code})` : ""}.` : "The action needs one more confirmation in the wallet.");
    },
    async signMessage(message) {
      const proof = await pRef.current.getClient().stellar.sep53.signMessage(new TextDecoder().decode(message));
      return Uint8Array.from(Buffer.from((proof as unknown as { signature: string }).signature, "base64"));
    },
  } : null, [address]);

  // ---- prepare the wallet: test XLM, USDC trustline, link to the account -------------------------------------------------------------------------
  const [step, setStep] = useState<PrepStep | null>("connect");
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [wrongMethod, setWrongMethod] = useState(false);
  const [linked, setLinked] = useState<string | null>(null);
  const [prep, setPrep] = useState(0);
  const running = useRef<string | null>(null);
  useEffect(() => {
    if (!address || !port) return;
    const key = `${address}:${prep}`;
    if (running.current === key) return; // StrictMode / re-render: never run the same attempt twice
    running.current = key;
    let cancelled = false;
    (async () => {
      try {
        setError(null); setWrongMethod(false);
        // The account may be linked to ANOTHER wallet than the one Pollar gives now (a new Pollar account, a reset test account): sort that out first,
        // because funding is only for the linked wallet. The server replaces the link only when the old wallet is a member of no shared account.
        setStep("link");
        const known = await json<{ wallet?: string | null; method?: string | null }>("/api/wallet/link");
        let linkedNow = known.body.wallet ?? null;
        const linkedMethod: LoginMethod | null = isLoginMethod(known.body.method) ? known.body.method : null;
        // The method matters only when the wallet cannot settle it (see loginMethodVerdict): old rows with no method accept any method.
        const verdict = loginMethodVerdict({ current: method, linkedWallet: linkedNow, linkedMethod, address });
        if (!verdict.ok) throw Object.assign(new Error("other login method"), { code: WRONG_METHOD_CODE, use: verdict.use });
        const linkAddress = async (replace: boolean) => {
          const ch = await post("/api/wallet/challenge", { chain: "stellar", wallet: address, purpose: "link-wallet" });
          if (!ch.ok || !ch.body.message) throw new Error("challenge");
          const signature = await port.signMessage(new TextEncoder().encode(ch.body.message));
          const done = await post("/api/wallet/link", { wallet: address, nonce: ch.body.nonce, signature: bytesToBase64(signature), ...(replace ? { replace: true } : {}), ...(method ? { method } : {}) });
          if (!done.ok) throw Object.assign(new Error(done.body.error ?? "link"), { code: done.body.code, linkedMethod: done.body.linkedMethod });
        };
        if (linkedNow && linkedNow !== address) {
          walletLog("the account is linked to another wallet: asking to replace the link", { linked: linkedNow, current: address });
          await linkAddress(true);
          linkedNow = address;
        }
        // Old rows have no method: the wallet matches, so record the method that opened it (a signed link, idempotent for the same wallet).
        if (verdict.backfill && method && linkedNow === address) {
          try { await linkAddress(false); } catch (e) { walletLog("could not record the sign-in method (not blocking)", describeError(e), "error"); }
        }
        setStep("fund");
        if ((await nativeBalanceStroops(address)) < MIN_BALANCE_STROOPS) {
          walletLog("asking the testnet funder for XLM", { address });
          const r = await post("/api/wallet/fund", { wallet: address });
          if (!r.ok) throw Object.assign(new Error(r.body.code === "network_unavailable" ? "network" : r.body.code === "wallet_mismatch" ? "wallet_mismatch" : "faucet"), { code: r.body.code ?? `fund_${r.status}` });
        }
        setStep("trustline");
        try { // never blocks the wallet: without it the person can still use the app, they just cannot be paid in USDC yet
          if (!(await hasUsdcTrustline(address))) { walletLog("opening the USDC trustline", { asset: USDC_TRUSTLINE.code }); await addUsdcTrustline(address, (xdr) => port.signTransaction(xdr) as Promise<string>); }
        } catch (e) { walletLog("the USDC trustline failed (not blocking)", describeError(e), "error"); }
        setStep("link");
        if (linkedNow !== address) await linkAddress(false);
        const changed = known.body.wallet !== address; // first link or a replaced link: the server-rendered wallet card must refresh
        if (!cancelled) { walletLog("wallet ready", { address }); setLinked(address); setStep(null); if (changed) onLinkedRef.current(); }
      } catch (e) {
        const d = describeError(e);
        walletLog("the wallet preparation failed", { ...d, step }, "error");
        if (!cancelled) { setError(wrongMethodText(e) ?? walletErrorText(e)); setWrongMethod(wrongMethodText(e) !== null); setErrorCode(d.code); setErrorMessage(`${d.message} | step=${step ?? "?"}`); setStep(null); }
      }
    })();
    return () => { cancelled = true; running.current = null; };
    // One run per wallet + attempt; `port` only changes with the address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, prep]);

  const ready = !!address && linked === address && !error;
  const signedIn = p.isAuthenticated && !stranger;
  const configError = p.configStatus === "error";
  const stellarProblem = stellarStatus === "failed" || stellarStatus === "timeout" || stellarStatus === "unavailable";

  const { openLoginModal, retryConfig } = p;
  useEffect(() => {
    const clearError = () => { setError(null); setWrongMethod(false); setErrorCode(null); setErrorMessage(null); setLinked(null); setStep("connect"); };
    const logout = () => {
      void Promise.resolve(pollarLogout()).catch(() => undefined);
      forgetPollarSession();
      clearError();
    };
    // Real logout of Pollar's session, then reopen the modal so the person can pick the method again.
    const switchMethod = () => {
      walletLog("switch method");
      running.current = null;
      logout();
      setTimeout(() => { try { openLoginModal(); } catch { /* the modal opens on the next render otherwise */ } }, 250);
    };
    const retry = () => {
      walletLog("retry");
      if (wrongMethod) { switchMethod(); return; }
      clearError();
      if (configError) { retryConfig(); return; }
      if (stellarProblem) { autoCreated.current = true; createStellarWallet(); return; }
      setPrep((n) => n + 1);
    };
    const reason = stellarReason && SHOW_DETAIL ? stellarReason : null;
    const failedText = error ?? (configError ? "We could not load the sign-in service. Try again." : stellarStatus === "unavailable" ? "Stellar accounts are not available in this app yet." : stellarStatus === "failed" ? "We could not set up your Stellar account. Try again." : stellarStatus === "timeout" ? "Your account is taking longer than expected. Try again." : null);
    const phase: WalletPhase = ready ? "ready" : failedText ? "failed" : p.configStatus === "loading" ? "preparing" : !signedIn ? "needs_login" : "preparing";
    onState({
      phase, address, port: ready ? port : null, step: ready ? null : phase === "preparing" ? (stellarStatus === "ready" ? step : stellarStatus === "creating" ? "create" : "connect") : step,
      error: failedText, wrongMethod: wrongMethod && !!error, retry, logout, switchMethod, openLogin: () => openLoginModal(),
      errorCode: SHOW_DETAIL ? errorCode ?? (stellarProblem ? stellarStatus : configError ? "config" : null) : null,
      errorDetail: SHOW_DETAIL ? errorMessage ?? reason : null,
    });
  }, [ready, error, wrongMethod, errorCode, errorMessage, configError, stellarProblem, stellarStatus, stellarReason, signedIn, address, port, step, p.configStatus, createStellarWallet, pollarLogout, openLoginModal, retryConfig, onState]);
  return null;
}

export default function PollarBridge({ email, onState, onLinked }: { email: string; onState: (s: BridgeState) => void; onLinked: () => void }) {
  return <PollarProvider client={{ apiKey: POLLAR_KEY }}><Inner onState={onState} email={email} onLinked={onLinked} /></PollarProvider>;
}
