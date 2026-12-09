"use client";

// The wallet of the signed-in person, for the whole app: a Stellar (G…) wallet from Pollar, the only wallet provider. This file does NOT import
// the Pollar SDK: PollarBridge does, and it is loaded only when someone is signed in and the app has a Pollar Test mode key. Everything else
// reads `useWallet()`.
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import type { WalletPort } from "../../port";
import { pollarConfigured } from "./config";
import type { BridgeState } from "./PollarBridge";
import type { PrepStep, WalletPhase } from "./prepare";

export interface WalletState {
  phase: WalletPhase;
  /** The G… address once the wallet is open (it may still be preparing). */
  address: string | null;
  /** Signs Soroban transactions and messages with the person's Pollar wallet. Only when `phase` is "ready". */
  port: WalletPort | null;
  step: PrepStep | null;
  error: string | null;
  retry: () => void;
  logout: () => void;
  switchMethod?: () => void;
  /** Opens Pollar's sign-in window (an email code). The person uses the same email as their samehere account. */
  openLogin: () => void;
  /** The wallet service's error code. Only outside production (for debugging); never shown to people in production. */
  errorCode: string | null;
  /** Signed in with another method than the one that linked the wallet: Retry cannot fix it, the person signs out and uses the other method. */
  wrongMethod?: boolean;
  /** The raw reason for the on-screen debug line. Previews and development only. */
  errorDetail: string | null;
}

const NOOP = () => undefined;
const base = (phase: WalletPhase): WalletState => ({ phase, address: null, port: null, step: null, error: null, retry: NOOP, logout: NOOP, switchMethod: NOOP, openLogin: NOOP, errorCode: null, errorDetail: null });
const Ctx = createContext<WalletState>(base(pollarConfigured ? "signed_out" : "off"));
export const useWallet = (): WalletState => useContext(Ctx);

const Bridge = dynamic(() => import("./PollarBridge"), { ssr: false, loading: () => null });

type Identity = { userId: string; email: string } | null;

/** The person from samehere's own session (cookie, no network call). `undefined` until the first read. */
function useIdentity(): Identity | undefined {
  const [identity, setIdentity] = useState<Identity | undefined>(undefined);
  useEffect(() => {
    let auth: ReturnType<typeof createSupabaseBrowser>["auth"];
    try { auth = createSupabaseBrowser().auth; } catch { return; } // Supabase is not configured in this environment
    const pick = (u?: { id: string; email?: string } | null): Identity => (u && u.email ? { userId: u.id, email: u.email.trim().toLowerCase() } : null);
    void auth.getSession().then(({ data }) => setIdentity((cur) => (cur === undefined ? pick(data.session?.user) : cur)));
    const { data } = auth.onAuthStateChange((_e, session) => setIdentity((cur) => {
      const next = pick(session?.user);
      return cur?.userId === next?.userId ? cur : next; // token refreshes keep the same person: do not remount the wallet
    }));
    return () => data.subscription.unsubscribe();
  }, []);
  return identity;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const identity = useIdentity();
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  const [live, setLive] = useState<{ userId: string; state: BridgeState } | null>(null);
  const userId = identity?.userId ?? "";
  const report = useCallback((state: BridgeState) => setLive({ userId, state }), [userId]);
  const mine = live && live.userId === userId ? live.state : null; // never show the previous person's wallet while the next one opens
  const value: WalletState = !pollarConfigured ? base("off") : !identity ? base("signed_out") : mine ?? { ...base("preparing"), step: "connect" };
  return (
    <Ctx.Provider value={value}>
      {pollarConfigured && identity && <Bridge key={identity.userId} email={identity.email} onState={report} onLinked={refresh} />}
      {children}
    </Ctx.Provider>
  );
}
