"use client";

// The wallet of the signed-in person, for the whole app. It does NOT import the Cavos SDK: CavosBridge does, and it is loaded only when
// someone is signed in and the app has its Cavos settings. Everything else reads `useCavosWallet()`.
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import type { WalletPort } from "../../port";
import { cavosConfigured } from "./config";
import type { PrepStep, WalletPhase } from "./prepare";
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
  passkeyReady: boolean;
  passkeySupported: boolean;
  enrollPasskey: () => Promise<void>;
  /** Cavos' error code. Only outside production (for debugging); never shown to people in production. */
  errorCode: string | null;
  /** Cavos' "code: message" for the on-screen debug line. Previews and development only. */
  errorDetail: string | null;
  retryable: boolean;
}

const NOOP = () => undefined;
const base = (phase: WalletPhase): CavosWalletState => ({ phase, address: null, port: null, step: null, error: null, retry: NOOP, logout: NOOP, passkeyReady: false, passkeySupported: false, enrollPasskey: async () => undefined, errorCode: null, errorDetail: null, retryable: false });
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
  const mineRaw = live && live.userId === userId ? live.state : null; // never show the previous person's wallet while the next one opens
  // "Retry" with no wallet yet means the connect itself failed (nothing inside the provider re-runs it): start the provider over.
  const mine = mineRaw && !mineRaw.address ? { ...mineRaw, retry: () => { setLive(null); setAttempt((n) => n + 1); } } : mineRaw;
  const value: CavosWalletState = !cavosConfigured ? base("off") : !identity ? base("signed_out") : mine ?? { ...base("preparing"), step: "connect" };
  return (
    <Ctx.Provider value={value}>
      {cavosConfigured && identity && <Bridge key={`${identity.userId}:${attempt}`} identity={identity} getToken={currentToken} onState={report} onLinked={refresh} />}
      {children}
    </Ctx.Provider>
  );
}
