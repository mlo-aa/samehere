"use client";

// The ONLY module that imports the Cavos SDK. It is loaded on demand (see CavosWallet.tsx), and only for a signed-in person, so the landing
// and the public pages never download it.
//
// <CavosProvider> gets the person from samehere's own session ("Your own sign-in" in the Cavos dashboard, Supabase as the provider): `identity`
// is the Supabase user (userId = the token's `sub`) and `identityToken` returns the CURRENT Supabase access token, which Cavos verifies against
// Supabase's JWKS. Cavos skips its own login (no second sign-in, the modal never opens). The identity is not persisted. The wallet address comes from the user id + NEXT_PUBLIC_CAVOS_APP_SALT, so it is the same on every device and every return.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CavosAuth, VaultClient } from "@cavos/kit";
import { CavosProvider, useCavos } from "@cavos/kit/react";
import type { WalletPort } from "../../port";
import { CAVOS_MODAL, CAVOS_APP_ID, cavosConfig, cavosDebugEnabled, cavosRecoveryEnabled } from "./config";
import {
  CODE_ERROR_TEXT, CODE_LENGTH, CODE_NOT_ACCEPTED, CODE_SEND_FAILED, MIN_BALANCE_STROOPS, RESEND_COOLDOWN_MS, USDC_TRUSTLINE, bytesToBase64, cleanCode, codeErrorKind, hasUsdcTrustline,
  isRecoveryRequired, walletErrorText, type CodeMode, type CodeStage, type CodeState, type PrepStep, type WalletPhase,
} from "./prepare";

export interface BridgeState {
  phase: WalletPhase; address: string | null; port: WalletPort | null; step: PrepStep | null; error: string | null;
  retry: () => void; logout: () => void;
  /** The emailed-code step (see "Recovery by email code" in prepare.ts). Null when nothing is being asked. */
  code: CodeState | null;
  /** The wallet is open but has no recovery copy yet (made before recovery existed): offer to add it. */
  recoveryOffer: boolean;
  /** Starts the code step for `recoveryOffer`. */
  startRecovery: () => void;
  errorCode: string | null;
  /** "code: message" exactly as Cavos reported it. Only in non-production builds and on previews (cavosDebugEnabled); null otherwise. */
  errorDetail: string | null;
  /** The first connect failed with a transient vault error (aes/gcm "invalid ghash tag") that a fresh start clears: the provider restarts it once by itself. */
  retryable: boolean;
  /** The bridge is checking a code or waiting for the kit to accept it: the provider must NOT be restarted meanwhile (a restart forgets it and mails another code). */
  holdWatchdog: boolean;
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

/** The kit keeps the emailed-code login in sessionStorage; it is only the recovery proof for us (the identity stays the samehere user), so do not leave it behind. */
function tidyKitStorage() {
  try { for (const k of ["identity", "token", "login-nonce"]) window.sessionStorage.removeItem(`cavos-kit:${k}:${CAVOS_APP_ID}`); } catch { /* storage blocked: nothing to tidy */ }
}
import { clearMemo, getMemo, rawError, recoveryLog, setMemo } from "./recoveryLog";
const RECOVERY = cavosRecoveryEnabled();
/** What is public about a JWT (never the token itself): enough to see who issued it, for whom and how old it is. */
function tokenClaims(jwt: string): Record<string, unknown> {
  try {
    const c = JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;
    return { iss: c.iss, aud: c.aud, sub: typeof c.sub === "string" ? `${c.sub.slice(0, 6)}…` : c.sub, iat: c.iat, exp: c.exp, ageSeconds: typeof c.iat === "number" ? Math.round(Date.now() / 1000 - c.iat) : null, hasNonce: typeof c.nonce === "string" };
  } catch { return { unreadable: true }; }
}
/**
 * The email login MUST run through the same vault iframe the wallet uses: the enclave binds the proof to a login key, and with the vault on that key lives
 * in the vault's origin (the kit's own provider does exactly this). A login made with a key held in OUR page's storage produces a proof the vault can never
 * present, so the enclave refuses it.
 */
const vaultLogin = () => {
  const vault = () => VaultClient.attach({ appId: CAVOS_APP_ID });
  return { start: () => vault().loginStart(), verify: (r: Parameters<ReturnType<typeof vault>["loginVerify"]>[0]) => vault().loginVerify(r), end: () => vault().loginEnd() };
};
/** A reconnect that has not produced a new session after this long is treated as "the wallet did not accept the code". */
const RECONNECT_TIMEOUT_MS = 60_000;

function Inner({ onState, userId, email, onLinked }: { onState: (s: BridgeState) => void; userId: string; email: string; onLinked: () => void }) {
  const cavos = useCavos();
  const { wallet, isLoading, authError, logout, walletStatus } = cavos;
  const cavosRef = useRef(cavos);
  useEffect(() => { cavosRef.current = cavos; });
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
  useEffect(() => {
    if (address) void keyingFingerprint(userId).then((fp) => console.info("[cavos] wallet connected with", fp, { address }));
  }, [address, userId]);

  // ---- recovery by email code ------------------------------------------------------------------------------------------------------------------
  const [needsCodeFromPrep, setNeedsCodeFromPrep] = useState(false); // the kit asked for the proof while creating the wallet
  const [hadWallet, setHadWallet] = useState<boolean | null>(null); // does this account already own a wallet (so this is a NEW device)?
  const [memo0] = useState(() => getMemo(userId)); // the provider can be remounted (watchdog): what was already mailed / refused is remembered, never repeated
  const [codeStage, setCodeStage] = useState<CodeStage>(memo0?.sent ? "sent" : "sending");
  const [codeError, setCodeError] = useState<string | null>(memo0?.error ?? null);
  const [codeDetail, setCodeDetail] = useState<string | null>(memo0?.detail ?? null);
  const rejectedRef = useRef(false); // a proof was already handed over: any later `needs the code` is a REFUSAL to show, never a reason to mail another code
  const [resendAt, setResendAt] = useState(memo0?.resendAt ?? 0);
  const [enrolling, setEnrolling] = useState(false); // the person asked to protect a wallet that was made before recovery existed
  const [offerDismissed, setOfferDismissed] = useState(false);
  const [reconnecting, setReconnecting] = useState(false); // the enclave's token was handed to the kit: waiting for the new connection
  const mailer = useRef<CavosAuth | null>(null);
  const codeModeRef = useRef<CodeMode | null>(null);
  const modeAtSubmit = useRef<CodeMode | null>(null);
  const addressRef = useRef<string | null>(null);
  const addressAtSubmit = useRef<string | null>(null);
  const [authFail, setAuthFail] = useState<{ code: string; message: string } | null>(null);
  const sentRef = useRef(memo0?.sent ?? false);

  const sendCode = useCallback(async () => {
    setCodeError(null); setCodeDetail(null); setCodeStage("sending");
    try {
      mailer.current ??= new CavosAuth({ appId: CAVOS_APP_ID, persistSession: false, login: vaultLogin() });
      recoveryLog("asking Cavos to email a code (login key in the vault)", { to: email }); setMemo(userId, { sent: true, error: null, detail: null });
      await mailer.current.sendOtp(email);
      recoveryLog("Cavos accepted the request: the code is on its way");
      setCodeStage("sent"); setResendAt(Date.now() + RESEND_COOLDOWN_MS);
    } catch (e) {
      recoveryLog("could not send the code", rawError(e), "error");
      const msg = codeErrorKind(e) === "rate_limited" ? CODE_ERROR_TEXT.rate_limited : CODE_SEND_FAILED; const det = SHOW_CODE ? `${describeError(e).code}: ${describeError(e).message}` : null;
      setCodeError(msg); setCodeDetail(det); setMemo(userId, { error: msg, detail: det });
      setCodeStage("sent"); setResendAt(Date.now() + 5_000);
    }
  }, [email, userId]);

  const verifyCode = useCallback(async (raw: string) => {
    const code = cleanCode(raw);
    if (code.length < CODE_LENGTH) { setCodeError(CODE_ERROR_TEXT.invalid); return; }
    const auth = mailer.current;
    if (!auth) { setCodeError(CODE_ERROR_TEXT.expired); return; }
    setCodeError(null); setCodeStage("verifying");
    let idToken: string;
    try {
      recoveryLog("checking the code in the enclave");
      await auth.verifyOtp(email, code); // checked inside the Cavos enclave; the identity it returns is NOT used: the wallet stays the samehere user's
      idToken = auth.consumeSocialRecoveryCredential().idToken;
      recoveryLog("the enclave accepted the code and issued a proof", tokenClaims(idToken));
    } catch (e) {
      const kind = codeErrorKind(e);
      recoveryLog("the code was rejected", { kind, ...rawError(e) }, "error");
      const det = SHOW_CODE ? `${kind}: ${describeError(e).message}` : null;
      setCodeError(CODE_ERROR_TEXT[kind]); setCodeDetail(det); setCodeStage("sent"); setMemo(userId, { error: CODE_ERROR_TEXT[kind], detail: det });
      return;
    }
    tidyKitStorage();
    mailer.current = null; sentRef.current = true; rejectedRef.current = true; // from now on, "the wallet needs the proof" means the proof was REFUSED
    setEnrolling(false); setNeedsCodeFromPrep(false); setAuthFail(null); setError(null); setErrorCode(null); setErrorMessage(null);
    modeAtSubmit.current = codeModeRef.current;
    addressAtSubmit.current = addressRef.current;
    setReconnecting(true);
    cavosRef.current.clearAuthError();
    recoveryLog("handing the proof to the kit, which reconnects the same identity", { mode: modeAtSubmit.current, hadAddress: !!addressAtSubmit.current });
    cavosRef.current.submitSocialRecoveryToken(idToken); // reconnects the SAME samehere identity, now with the recovery proof
  }, [email, userId]);

  const sessionAtSubmit = useRef(cavos.session);
  useEffect(() => { if (!reconnecting) sessionAtSubmit.current = cavos.session; }, [reconnecting, cavos.session]);
  useEffect(() => { // new session after the token was handed over = the kit accepted it: prepare the wallet again
    if (!reconnecting) return;
    const now = cavos.session;
    if (!now || now === sessionAtSubmit.current) return;
    const timer = setTimeout(() => {
      recoveryLog("the kit reconnected with the proof (new session)", { status: JSON.stringify(statusRef.current) });
      rejectedRef.current = true; // from here on, a recovery-required error means the proof was refused
      setReconnecting(false);
      if (addressAtSubmit.current) { setStep("connect"); setLinked(null); setAttempt((n) => n + 1); } // the wallet was already there (a new device, or a failed create): run the preparation again. A wallet that only appears now starts it by itself.
    }, 0);
    return () => clearTimeout(timer);
  }, [cavos.session, reconnecting]);
  useEffect(() => { // the kit refused it, or never answered
    if (!reconnecting) return;
    const giveUp = () => { // back to the code step, with the reason (an `enroll` goes back to the offer's dialog; the other two are blocking)
      const real = authError ? describeError(authError) : null;
      recoveryLog("the kit did not accept the proof", real ? { ...rawError(authError), message: real.message } : { reason: `no answer after ${RECONNECT_TIMEOUT_MS / 1000} s` }, "error");
      sentRef.current = true; // NEVER mail another code by itself: the person asks for it with Resend
      setReconnecting(false); setCodeError(CODE_NOT_ACCEPTED); setCodeStage("sent"); setResendAt(Date.now() + RESEND_COOLDOWN_MS);
      const det = SHOW_CODE ? (real ? `${real.code}: ${real.message}` : "no answer from the kit") : null;
      setCodeDetail(det); setMemo(userId, { sent: true, error: CODE_NOT_ACCEPTED, detail: det, resendAt: Date.now() + RESEND_COOLDOWN_MS });
      if (modeAtSubmit.current === "enroll") setEnrolling(true); else setNeedsCodeFromPrep(true);
    };
    const timer = setTimeout(giveUp, authError ? 0 : RECONNECT_TIMEOUT_MS); // refused by the kit: now; never answered: after a minute
    return () => clearTimeout(timer);
  }, [reconnecting, authError, userId]);

  useEffect(() => {
    if (!stellar || isLoading) return;
    if (RECOVERY && walletStatus.needsDeviceApproval) return; // see above: wait for the emailed code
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
        if (RECOVERY && isRecoveryRequired(d.message)) { // the kit wants the recovery proof before it creates or restores this wallet: ask for the emailed code
          if (rejectedRef.current) { // the proof was already given and the kit still wants one: that is a refusal, not a new request
            recoveryLog("the wallet still asks for the proof after it was handed over", { step: stepRef.current, ...rawError(e), walletStatus: JSON.stringify(statusRef.current) }, "error");
            setMemo(userId, { sent: true, error: CODE_NOT_ACCEPTED, detail: SHOW_CODE ? `${d.code}: ${d.message}` : null, resendAt: Date.now() + RESEND_COOLDOWN_MS });
            sentRef.current = true; mailer.current = null; rejectedRef.current = false;
            if (!cancelled) { setCodeError(CODE_NOT_ACCEPTED); setCodeStage("sent"); setResendAt(Date.now() + RESEND_COOLDOWN_MS); setCodeDetail(SHOW_CODE ? `${d.code}: ${d.message}` : null); setNeedsCodeFromPrep(true); setStep("connect"); }
            return;
          }
          recoveryLog("the wallet needs the emailed code", { step: stepRef.current });
          if (!cancelled) { setNeedsCodeFromPrep(true); setStep("connect"); }
          return;
        }
        console.error("[cavos] wallet preparation failed", { code: d.code, message: d.message, chain: errorChain(e), step: stepRef.current, walletStatus: JSON.stringify(statusRef.current), error: e });
        if (!cancelled) { setError(walletErrorText(e)); setErrorCode(d.code); setErrorMessage(`${errorChain(e)} | step=${stepRef.current ?? "?"} status=${JSON.stringify(statusRef.current)}`); setStep(null); }
      }
    })();
    return () => { cancelled = true; running.current = null; };
    // `cavos` and `walletStatus` change on every status tick; one run per wallet + attempt (+ "this device got its key") is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stellar?.address, isLoading, attempt, walletStatus.needsDeviceApproval]);

  const ready = !!stellar && linked === stellar.address && !error;
  useEffect(() => {
    if (!authError) return;
    const d = describeError(authError);
    console.error("[cavos] sign-in error", { code: d.code, message: d.message, error: authError });
  }, [authError]);
  // The kit retries its own connect in the background, which flips `authError` off and `isLoading` on again: without remembering the failure the
  // screen went back to "getting ready" forever. Keep the first one until a wallet appears or the person retries.
  if (authError && !authFail && !stellar && !reconnecting) setAuthFail(describeError(authError)); // set during render, guarded: React re-renders at once
  const authDetail = authFail && !stellar ? authFail : null;

  // Is the emailed code needed right now? Only to create the wallet or to open it on a device that has no key: a normal sign-in on a device that
  // holds the key never gets here. `enroll` (a wallet made before recovery existed) is the one the person chooses.
  const blocked = RECOVERY && !reconnecting && (needsCodeFromPrep || (!!authDetail && isRecoveryRequired(authDetail.message)) || (!!stellar && walletStatus.needsDeviceApproval));
  const codeMode: CodeMode | null = blocked ? ((stellar && walletStatus.needsDeviceApproval) || hadWallet ? "device" : "create") : enrolling && !reconnecting ? "enroll" : null;
  useEffect(() => { codeModeRef.current = codeMode; addressRef.current = address; });
  useEffect(() => { // this account already has a wallet on the server? then this is a new device
    if (!blocked || hadWallet !== null) return;
    let cancelled = false;
    void json<{ wallet?: string | null }>("/api/wallet/link").then((r) => { if (!cancelled) setHadWallet(!!r.body.wallet); }).catch(() => { if (!cancelled) setHadWallet(false); });
    return () => { cancelled = true; };
  }, [blocked, hadWallet]);
  useEffect(() => { // send the code once when the step opens (Resend is the person's call)
    if (!codeMode) return; // `sentRef` is only cleared when the step is closed on purpose (cancel) or the wallet is ready: never by a re-render
    if (sentRef.current) return;
    if (blocked && hadWallet === null && !(stellar && walletStatus.needsDeviceApproval)) return; // wait to know which text to show
    const timer = setTimeout(() => { if (sentRef.current) return; sentRef.current = true; void sendCode(); }, 0);
    return () => clearTimeout(timer);
  }, [codeMode, blocked, hadWallet, stellar, walletStatus.needsDeviceApproval, sendCode]);
  const cancelEnroll = useCallback(() => { clearMemo(); setEnrolling(false); setOfferDismissed(true); sentRef.current = false; mailer.current = null; setCodeError(null); setCodeDetail(null); }, []);
  useEffect(() => { if (ready) { sentRef.current = false; rejectedRef.current = false; clearMemo(); } }, [ready]);
  const code = useMemo<CodeState | null>(() => codeMode ? {
    mode: codeMode, email, stage: codeStage, error: codeError, detail: codeDetail, resendAt,
    resend: () => { sentRef.current = true; void sendCode(); },
    verify: (c: string) => { void verifyCode(c); },
    cancel: codeMode === "enroll" ? cancelEnroll : null,
  } : null, [codeMode, email, codeStage, codeError, codeDetail, resendAt, sendCode, verifyCode, cancelEnroll]);

  // A wallet that was made before recovery existed, on the device that holds its key: offer to protect it (the kit says `protected: false` until its lookup answers, hence the wait).
  const unprotected = RECOVERY && ready && walletStatus.recovery?.protected === false;
  const [offerWaited, setOfferWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOfferWaited(unprotected), unprotected ? 5_000 : 0);
    return () => clearTimeout(timer);
  }, [unprotected]);
  const recoveryOffer = unprotected && offerWaited && !offerDismissed && !enrolling && !reconnecting;
  const startRecovery = useCallback(() => { clearMemo(); setCodeError(null); setCodeDetail(null); sentRef.current = false; setEnrolling(true); }, []);

  const statusJson = JSON.stringify(walletStatus);
  const shownCode = errorCode ?? authDetail?.code ?? null;
  const detail = errorMessage !== null ? `${errorCode ?? "unknown"}: ${errorMessage}` : authDetail ? `${authDetail.code}: ${authDetail.message} | status=${statusJson}` : null;
  const failed = !!error || (!!authDetail && !(RECOVERY && isRecoveryRequired(authDetail.message)));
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
    const asking = !!code && code.mode !== "enroll";
    onState({
      phase: asking ? "needs_code" : ready ? "ready" : failed ? "failed" : "preparing", address, port, step: ready ? null : step,
      error: asking ? null : error ?? (authDetail ? walletErrorText(authDetail.message) : null),
      retry: () => { setError(null); setErrorCode(null); setErrorMessage(null); setAuthFail(null); setNeedsCodeFromPrep(false); setStep("connect"); setLinked(null); setAttempt((n) => n + 1); },
      logout, code, recoveryOffer, startRecovery, holdWatchdog: reconnecting || codeStage === "verifying", errorCode: SHOW_CODE ? shownCode : null, errorDetail: SHOW_CODE ? detail : null, retryable,
    });
  }, [ready, failed, retryable, address, step, error, reconnecting, codeStage, shownCode, detail, statusJson, authDetail, authError, onState, logout, stellar, code, recoveryOffer, startRecovery]);
  return null;
}

export default function CavosBridge({ identity, getToken, onState, onLinked }: { identity: { userId: string; email?: string }; getToken: () => Promise<string>; onState: (s: BridgeState) => void; onLinked: () => void }) {
  return <CavosProvider config={cavosConfig()} modal={CAVOS_MODAL} identity={identity} identityToken={getToken}><Inner onState={onState} userId={identity.userId} email={identity.email ?? ""} onLinked={onLinked} /></CavosProvider>;
}
