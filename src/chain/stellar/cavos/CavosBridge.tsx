"use client";

// The ONLY module that imports the Cavos SDK. It is loaded on demand (see CavosWallet.tsx), and only for a signed-in person, so the landing
// and the public pages never download it.
//
// <CavosProvider> gets the person from samehere's own session ("Your own sign-in" in the Cavos dashboard, Supabase as the provider): `identity`
// is the Supabase user (userId = the token's `sub`) and `identityToken` returns the CURRENT Supabase access token, which Cavos verifies against
// Supabase's JWKS. Cavos skips its own login (no second sign-in, the modal never opens). The identity is not persisted. The wallet address comes from the user id + NEXT_PUBLIC_CAVOS_APP_SALT, so it is the same on every device and every return.
import { useCallback, useEffect, useRef, useState } from "react";
import { CavosProvider, useCavos } from "@cavos/kit/react";
import type { WalletPort } from "../../port";
import { CAVOS_MODAL, cavosConfig, cavosDebugEnabled } from "./config";
import { MIN_BALANCE_STROOPS, USDC_TRUSTLINE, bytesToBase64, hasUsdcTrustline, walletErrorText, type PrepStep, type WalletPhase } from "./prepare";

export interface BridgeState {
  phase: WalletPhase; address: string | null; port: WalletPort | null; step: PrepStep | null; error: string | null;
  retry: () => void; logout: () => void;
  /** Once per person: adds a Cavos passkey so another device can restore the wallet (see "Create your passkey"). */
  passkeyReady: boolean;
  /** This browser/device can create a platform passkey. */
  passkeySupported: boolean;
  /** Adds the wallet's passkey (Cavos `enrollPasskeyDefault`). Rejects with Cavos' own error. */
  enrollPasskey: () => Promise<void>;
  errorCode: string | null;
  /** "code: message" exactly as Cavos reported it. Only in non-production builds and on previews (cavosDebugEnabled); null otherwise. */
  errorDetail: string | null;
  /** The first connect failed with a transient vault error (aes/gcm "invalid ghash tag") that a fresh start clears: the provider restarts it once by itself. */
  retryable: boolean;
}

/** Cavos' own error code and message, whatever shape the error has. */
function describeError(e: unknown): { code: string; message: string } {
  const o = (e && typeof e === "object" ? e : {}) as { code?: unknown; message?: unknown; name?: unknown };
  return { code: String(o.code ?? o.name ?? "unknown"), message: String(o.message ?? (typeof e === "string" ? e : "")) };
}

/** "outer ← cause ← root cause": the whole chain, so one line on a phone says where it started. */
export function errorChain(e: unknown): string {
  const parts: string[] = [];
  for (let cur: unknown = e, i = 0; cur && i < 5; i++) {
    parts.push(describeError(cur).message || String(cur));
    cur = typeof cur === "object" ? (cur as { cause?: unknown }).cause : undefined;
  }
  return parts.join(" ← ");
}

/** What the wallet is keyed by, without secrets: the user id, the environment, and a short fingerprint of the app salt. Logged at connect and at enroll so they can be compared. */
async function keyingFingerprint(userId: string) {
  const cfg = cavosConfig();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cfg.appSalt));
  const saltFp = Array.from(new Uint8Array(digest).slice(0, 4), (x) => x.toString(16).padStart(2, "0")).join("");
  return { userId, environment: cfg.environment, appIdSet: !!cfg.appId, appSaltFp: saltFp, deviceApproval: cfg.deviceApproval, chains: cfg.chains.join(",") };
}

/**
 * The vault's review sheet only arms its Approve button while it is fully visible (IntersectionObserver v2: any opacity/filter/backdrop-filter
 * on an ancestor, or anything painted over it, counts as hidden). The kit mounts its iframe straight under <body> with z-index 2147483647.
 * While that iframe is shown we mark <html data-cavos-open> so globals.css can hide anything of ours or of the host (preview toolbars)
 * that could sit above it, and we warn in the console if the iframe is not a direct child of <body>.
 */
function useCavosReviewMarker() {
  useEffect(() => {
    const html = document.documentElement;
    const frames = () => Array.from(document.querySelectorAll<HTMLIFrameElement>("iframe[aria-label='Cavos']"));
    const sync = () => {
      const open = frames().some((f) => f.style.display !== "none");
      if (open) html.setAttribute("data-cavos-open", ""); else html.removeAttribute("data-cavos-open");
      for (const f of frames()) if (f.parentElement !== document.body) console.warn("[cavos] the vault iframe is not a direct child of <body>: Approve may never arm", f.parentElement);
    };
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    sync();
    return () => { observer.disconnect(); html.removeAttribute("data-cavos-open"); };
  }, []);
}

const SHOW_CODE = cavosDebugEnabled();

async function json<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: T }> {
  const res = await fetch(url, init);
  return { ok: res.ok, status: res.status, body: (await res.json().catch(() => ({}))) as T };
}
const post = (url: string, body?: unknown) => json<Record<string, string>>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });

/** How many Cavos providers this page has started (restarts included). Two connects at once are the one way WE can make the vault's device key and its wrap disagree, so it goes in the logs. */
let providerStarts = 0;

function Inner({ onState, userId, onLinked }: { onState: (s: BridgeState) => void; userId: string; onLinked: () => void }) {
  const cavos = useCavos();
  const { wallet, isLoading, authError, logout, walletStatus } = cavos;
  const [attempt, setAttempt] = useState(0);
  const [step, setStepState] = useState<PrepStep | null>("connect");
  const stepRef = useRef<PrepStep | null>("connect");
  const setStep = (v: PrepStep | null) => { stepRef.current = v; setStepState(v); };
  const statusRef = useRef<unknown>(null);
  useEffect(() => { statusRef.current = walletStatus; });
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [linked, setLinked] = useState<string | null>(null);
  const running = useRef<string | null>(null);
  const onLinkedRef = useRef(onLinked);
  useEffect(() => { onLinkedRef.current = onLinked; }, [onLinked]);
  useCavosReviewMarker();
  useEffect(() => { providerStarts += 1; console.info("[cavos] provider started", { starts: providerStarts }); }, []);
  const stellar = wallet && wallet.chain === "stellar" ? wallet : null;
  const address = stellar?.address ?? null;
  const enroll = cavos.enrollPasskeyDefault;
  const enrollPasskey = useCallback(async () => {
    const fp = await keyingFingerprint(userId);
    console.info("[cavos] adding a passkey with", { ...fp, providerStarts }, { address }); // compare with the "[cavos] wallet connected" line
    try { await enroll(); }
    catch (e) { const d = describeError(e); console.error("[cavos] adding a passkey failed", { ...fp, providerStarts, address, code: d.code, message: d.message, error: e }); throw e; }
  }, [enroll, userId, address]);
  useEffect(() => {
    if (address) void keyingFingerprint(userId).then((fp) => console.info("[cavos] wallet connected with", fp, { address }));
  }, [address, userId]);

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
          const r = await post("/api/wallet/fund", { wallet: stellar.address });
          if (!r.ok) throw Object.assign(new Error(r.body.code === "network_unavailable" ? "network" : "faucet"), { code: r.body.code ?? `fund_${r.status}` });
        }
        setStep("trustline");
        try { // never blocks the wallet: without it the person can still use the app, they just cannot be paid in USDC yet
          if (!(await hasUsdcTrustline(stellar.address))) await stellar.addTrustline(USDC_TRUSTLINE);
        } catch (e) { console.error("[cavos] USDC trustline failed", describeError(e)); }
        setStep("link");
        const mine = await json<{ wallet?: string | null }>("/api/wallet/link");
        const firstLink = mine.body.wallet !== stellar.address;
        if (firstLink) {
          const ch = await post("/api/wallet/challenge", { chain: "stellar", wallet: stellar.address, purpose: "link-wallet" });
          if (!ch.ok || !ch.body.message) throw new Error("challenge");
          const signed = await stellar.signMessage(ch.body.message);
          const done = await post("/api/wallet/link", { wallet: stellar.address, controlKey: signed.publicKey, nonce: ch.body.nonce, signature: bytesToBase64(signed.signature) });
          if (!done.ok) throw new Error(done.body.error ?? "link");
        }
        if (!cancelled) { setLinked(stellar.address); setStep(null); if (firstLink) onLinkedRef.current(); } // the wallet card is rendered by the server: refresh it
      } catch (e) {
        const d = describeError(e);
        console.error("[cavos] wallet preparation failed", { code: d.code, message: d.message, chain: errorChain(e), step: stepRef.current, walletStatus: JSON.stringify(statusRef.current), error: e });
        if (!cancelled) { setError(walletErrorText(e)); setErrorCode(d.code); setErrorMessage(`${errorChain(e)} | step=${stepRef.current ?? "?"} status=${JSON.stringify(statusRef.current)}`); setStep(null); }
      }
    })();
    return () => { cancelled = true; running.current = null; };
    // `cavos` and `walletStatus` change on every status tick; one run per wallet + attempt is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stellar?.address, isLoading, attempt]);

  const ready = !!stellar && linked === stellar.address && !error;
  useEffect(() => {
    if (!authError) return;
    const d = describeError(authError);
    console.error("[cavos] sign-in error", { code: d.code, message: d.message, error: authError });
  }, [authError]);
  // The kit retries its own connect in the background, which flips `authError` off and `isLoading` on again: without remembering the failure the
  // screen went back to "getting ready" forever. Keep the first one until a wallet appears or the person retries.
  const [authFail, setAuthFail] = useState<{ code: string; message: string } | null>(null);
  if (authError && !authFail && !stellar) setAuthFail(describeError(authError)); // set during render, guarded: React re-renders at once
  const authDetail = authFail && !stellar ? authFail : null;
  const statusJson = JSON.stringify(walletStatus);
  const shownCode = errorCode ?? authDetail?.code ?? null;
  const detail = errorMessage !== null ? `${errorCode ?? "unknown"}: ${errorMessage}` : authDetail ? `${authDetail.code}: ${authDetail.message} | status=${statusJson}` : null;
  const failed = !!error || !!authDetail;
  const retryable = !stellar && !!authDetail && /ghash/i.test(authDetail.message);
  useEffect(() => {
    if (failed) console.error("[cavos] wallet failed", { code: errorCode ?? authDetail?.code ?? "unknown", message: errorMessage ?? authDetail?.message ?? "", step, walletStatus: JSON.stringify(statusRef.current), authError, authChain: errorChain(authError) });
  }, [failed, errorCode, errorMessage, authDetail, step, authError]);
  useEffect(() => {
    const port: WalletPort | null = ready && stellar ? {
      address: stellar.address,
      signTransaction: (xdr: unknown) => stellar.signXdr(String(xdr)),
      signMessage: async (m: Uint8Array) => (await stellar.signMessage(m)).signature,
    } : null;
    onState({
      phase: ready ? "ready" : failed ? "failed" : "preparing", address, port, step: ready ? null : step,
      error: error ?? (authDetail ? walletErrorText(authDetail.message) : null),
      retry: () => { setError(null); setErrorCode(null); setErrorMessage(null); setAuthFail(null); setStep("connect"); setLinked(null); setAttempt((n) => n + 1); },
      logout, passkeyReady: walletStatus.hasPasskey, passkeySupported: cavos.passkeySupported, enrollPasskey, errorCode: SHOW_CODE ? shownCode : null, errorDetail: SHOW_CODE ? detail : null, retryable,
    });
  }, [ready, failed, retryable, address, step, error, shownCode, detail, statusJson, authDetail, authError, onState, logout, stellar, walletStatus.hasPasskey, cavos.passkeySupported, enrollPasskey]);
  return null;
}

export default function CavosBridge({ identity, getToken, onState, onLinked }: { identity: { userId: string; email?: string }; getToken: () => Promise<string>; onState: (s: BridgeState) => void; onLinked: () => void }) {
  return <CavosProvider config={cavosConfig()} modal={CAVOS_MODAL} identity={identity} identityToken={getToken}><Inner onState={onState} userId={identity.userId} onLinked={onLinked} /></CavosProvider>;
}
