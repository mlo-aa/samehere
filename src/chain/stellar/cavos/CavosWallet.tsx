"use client";

// The wallet of the signed-in person, for the whole app. It does NOT import the Cavos SDK: CavosBridge does, and it is loaded only when
// someone is signed in and the app has its Cavos settings. Everything else reads `useCavosWallet()`.
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import type { WalletPort } from "../../port";
import { cavosConfigured, cavosDebugEnabled } from "./config";
import type { CodeState, PrepStep, WalletPhase } from "./prepare";
import type { BridgeState } from "./CavosBridge";

export interface CavosWalletState {
  phase: WalletPhase;
  /** The G… address once the wallet is open (it may still be preparing). */
  address: string | null;
  /** Signs Soroban transactions and messages with the person's Cavos wallet. Only when `phase` is "ready". */
  port: WalletPort | null;
  step: PrepStep | null;
  error: string | null;
  retry: () => void;
  logout: () => void;
  /** Cavos' error code. Only outside production (for debugging); never shown to people in production. */
  errorCode: string | null;
  /** Cavos' "code: message" for the on-screen debug line. Previews and development only. */
  errorDetail: string | null;
  retryable: boolean;
  /** The emailed-code step (to create the wallet, open it on a new device, or protect an older wallet). Null when nothing is being asked. */
  code: CodeState | null;
  /** The wallet is open but has no recovery copy yet: show "Protect it". */
  recoveryOffer: boolean;
  startRecovery: () => void;
}

const NOOP = () => undefined;
const base = (phase: WalletPhase): CavosWalletState => ({ phase, address: null, port: null, step: null, error: null, retry: NOOP, logout: NOOP, errorCode: null, errorDetail: null, retryable: false, code: null, recoveryOffer: false, startRecovery: NOOP });
const Ctx = createContext<CavosWalletState>(base(cavosConfigured ? "signed_out" : "off"));
export const useCavosWallet = (): CavosWalletState => useContext(Ctx);

const Bridge = dynamic(() => import("./CavosBridge"), { ssr: false, loading: () => null });

type Identity = { userId: string; email?: string } | null;

/** The person from samehere's own session (cookie, no network call). `undefined` until the first read. */
function useIdentity(): Identity | undefined {
  const [identity, setIdentity] = useState<Identity | undefined>(undefined);
  useEffect(() => {
    let auth: ReturnType<typeof createSupabaseBrowser>["auth"];
    try { auth = createSupabaseBrowser().auth; } catch { return; } // Supabase is not configured in this environment
    const pick = (u?: { id: string; email?: string } | null): Identity => (u ? { userId: u.id, email: u.email ?? undefined } : null);
    void auth.getSession().then(({ data }) => setIdentity((cur) => (cur === undefined ? pick(data.session?.user) : cur)));
    const { data } = auth.onAuthStateChange((_e, session) => setIdentity((cur) => {
      const next = pick(session?.user);
      return cur?.userId === next?.userId ? cur : next; // token refreshes keep the same person: do not remount the wallet
    }));
    return () => data.subscription.unsubscribe();
  }, []);
  return identity;
}

/**
 * The current Supabase access token, for Cavos' `identityToken`. If the session is not there yet (the client is still restoring or refreshing
 * it) it waits for onAuthStateChange before giving up, so Cavos never gets an empty or expired token. No session = no token = no wallet.
 */
async function currentToken(): Promise<string> {
  const { auth } = createSupabaseBrowser();
  const first = (await auth.getSession()).data.session?.access_token;
  if (first) return first;
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => { sub.unsubscribe(); reject(new Error("no session")); }, 8000);
    const { data } = auth.onAuthStateChange((_e, session) => {
      if (!session?.access_token) return;
      clearTimeout(timer); sub.unsubscribe(); resolve(session.access_token);
    });
    const sub = data.subscription;
  });
}

const SHOW_CODE = cavosDebugEnabled();
/** How long the "connect" step (no address yet, or an address but still connecting) may stay silent before it is started over. */
export const CONNECT_WATCHDOG_MS = 20_000;
// The later steps (fund, trustline, link) are slower and can legitimately take a while: give each one this long before treating it as stuck.
export const PREP_WATCHDOG_MS = 60_000;

export function CavosWalletProvider({ children }: { children: ReactNode }) {
  const identity = useIdentity();
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  const [live, setLive] = useState<{ userId: string; state: BridgeState } | null>(null);
  const [attempt, setAttempt] = useState(0); // bumping it remounts the Cavos provider: the only way to run a failed first connect again
  const userId = identity?.userId ?? "";
  const autoRetried = useRef(false);
  const report = useCallback((state: BridgeState) => {
    // A transient vault error on the very first connect (aes/gcm "invalid ghash tag") goes away on a fresh start: do that once, by ourselves.
    if (state.retryable && !state.address && !autoRetried.current) { autoRetried.current = true; setLive(null); setAttempt((n) => n + 1); return; }
    if (state.phase === "ready") autoRetried.current = false;
    setLive({ userId, state });
  }, [userId]);
  // Some first connects never answer at all (no error, so nothing above fires): after CONNECT_WATCHDOG_MS without an address, start over,
  // up to twice; a third silence is shown as a failure with Retry instead of an endless "getting ready".
  const [timedOut, setTimedOut] = useState(false);
  const watchdogRuns = useRef(0);
  const mineNow = live && live.userId === userId ? live.state : null;
  const noAddress = !mineNow?.address;
  // Also covers "address known but never ready" (e.g. waiting on the device authorization): the timer restarts whenever the step changes.
  const waiting = cavosConfigured && !!identity && !timedOut && (!mineNow || mineNow.phase === "preparing") && !mineNow?.holdWatchdog; // never restart while a code is being checked: the new provider would mail another one
  const progress = `${mineNow?.address ?? ""}:${mineNow?.step ?? ""}`;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      if (watchdogRuns.current < 2) { watchdogRuns.current += 1; console.warn("[cavos] the wallet did not open in time: starting over", { run: watchdogRuns.current }); setLive(null); setAttempt((n) => n + 1); }
      else { console.error("[cavos] the wallet did not open after two restarts"); setTimedOut(true); }
    }, noAddress || (mineNow?.step ?? "connect") === "connect" ? CONNECT_WATCHDOG_MS : PREP_WATCHDOG_MS);
    return () => clearTimeout(timer);
  }, [waiting, attempt, noAddress, progress, mineNow?.step]);
  useEffect(() => { if (live?.state.address) watchdogRuns.current = 0; }, [live]);
  const mineRaw = live && live.userId === userId ? live.state : null; // never show the previous person's wallet while the next one opens
  // "Retry" with no wallet yet means the connect itself failed (nothing inside the provider re-runs it): start the provider over.
  const mine = mineRaw && !mineRaw.address ? { ...mineRaw, retry: () => { setLive(null); setAttempt((n) => n + 1); } } : mineRaw;
  const timeoutState: CavosWalletState = { ...base("failed"), error: "We could not reach your wallet in time. Try again.", errorCode: SHOW_CODE ? "timeout" : null, errorDetail: SHOW_CODE ? "timeout: no answer from the wallet after 3 tries" : null,
    retry: () => { watchdogRuns.current = 0; setTimedOut(false); setLive(null); setAttempt((n) => n + 1); } };
  const value: CavosWalletState = !cavosConfigured ? base("off") : !identity ? base("signed_out") : timedOut ? timeoutState : mine ?? { ...base("preparing"), step: "connect" };
  return (
    <Ctx.Provider value={value}>
      {cavosConfigured && identity && <Bridge key={`${identity.userId}:${attempt}`} identity={identity} getToken={currentToken} onState={report} onLinked={refresh} />}
      {children}
    </Ctx.Provider>
  );
}
