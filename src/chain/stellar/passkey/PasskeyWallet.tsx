"use client";

// The wallet of the signed-in person, for the whole app: a Stellar smart wallet (C…) controlled by their OWN passkey (Face ID / fingerprint / phone).
// Everything else reads `useWallet()`. The passkey-kit code lives in ./kit.ts; this file is only the state machine:
//   no wallet yet → create one (passkey + deployment paid by samehere) → prove to the server we hold the passkey → ready
//   wallet saved  → open it with the passkey (same synced passkey on another device = same wallet) → ready
// Browsers only show a passkey prompt after a tap. We try once by ourselves (works on most browsers); if the browser says no, the person gets a button.
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import type { WalletPort } from "../../port";
import { describeError, loadServerState, makeKit, openPasskeyWallet, createPasskeyWallet, proveControl, sendAsWallet, deployTreasury, addSecondPasskey, type Rp, type StoredWallet } from "./kit";
import { rawError, walletDebugEnabled, walletLog } from "./diag";
import { walletErrorText, type PrepStep, type WalletPhase } from "./prepare";
import type { PasskeyKit } from "passkey-kit";

export interface WalletState {
  phase: WalletPhase;
  /** The C… address once the wallet is open. */
  address: string | null;
  /** Signs Soroban calls with the person's passkey. Only when `phase` is "ready". */
  port: WalletPort | null;
  step: PrepStep | null;
  error: string | null;
  retry: () => void;
  logout: () => void;
  /** Raw error for the on-screen debug line. Previews and development only; never shown to people in production. */
  errorDetail: string | null;
  /** phase "needs_passkey": what the button does. `open` = this person already has a wallet (maybe made on another device). */
  mode: "create" | "open" | null;
  /** Runs the passkey prompt now (a tap). */
  start: () => void;
  /** "My passkey is on my phone": open the QR / nearby-device option. */
  usePhone: () => void;
  /** Settings: add another passkey (for example the phone) as a signer of the same wallet. */
  addPasskey: (label: string) => Promise<void>;
}

const NOOP = () => undefined;
const base = (phase: WalletPhase): WalletState => ({ phase, address: null, port: null, step: null, error: null, retry: NOOP, logout: NOOP, errorDetail: null, mode: null, start: NOOP, usePhone: NOOP, addPasskey: async () => undefined });
const Ctx = createContext<WalletState>(base("signed_out"));
export const useWallet = (): WalletState => useContext(Ctx);

type Identity = { userId: string; email?: string } | null;
function useIdentity(): Identity | undefined {
  const [identity, setIdentity] = useState<Identity | undefined>(undefined);
  useEffect(() => {
    let auth: ReturnType<typeof createSupabaseBrowser>["auth"];
    try { auth = createSupabaseBrowser().auth; } catch { return; } // Supabase is not configured in this environment
    const pick = (u?: { id: string; email?: string } | null): Identity => (u ? { userId: u.id, email: u.email ?? undefined } : null);
    void auth.getSession().then(({ data }) => setIdentity((cur) => (cur === undefined ? pick(data.session?.user) : cur)));
    const { data } = auth.onAuthStateChange((_e, session) => setIdentity((cur) => {
      const next = pick(session?.user);
      return cur?.userId === next?.userId ? cur : next; // token refreshes keep the same person
    }));
    return () => data.subscription.unsubscribe();
  }, []);
  return identity;
}

const DEBUG = walletDebugEnabled();
const cancelled = (e: unknown) => /cancel|denied|declin|NotAllowed|abort|timed out or was not allowed/i.test(e instanceof Error ? `${e.name} ${e.message}` : String(e));

class PasskeyPort implements WalletPort {
  constructor(readonly address: string, private readonly kit: PasskeyKit) {}
  async signTransaction(): Promise<never> { throw new Error("A passkey wallet signs contract calls, not transactions"); }
  async signMessage(): Promise<never> { throw new Error("A passkey wallet does not sign messages"); }
  async invokeOperation(opXdr: string) { const r = await sendAsWallet(this.kit, this.address, opXdr); return { hash: r.hash, returnValue: r.returnValue }; }
  deployTreasury() { return deployTreasury(); }
}

type Live = { userId: string; state: Pick<WalletState, "phase" | "address" | "step" | "error" | "errorDetail" | "mode"> & { port: WalletPort | null } };

export function PasskeyWalletProvider({ children }: { children: ReactNode }) {
  const identity = useIdentity();
  const router = useRouter();
  const userId = identity?.userId ?? "";
  const email = identity?.email;
  const [live, setLive] = useState<Live | null>(null);
  const [attempt, setAttempt] = useState(0);
  const running = useRef(false);
  const kitRef = useRef<{ kit: PasskeyKit; rp: Rp; stored: StoredWallet | null } | null>(null);
  const autoTried = useRef<string | null>(null);

  const publish = useCallback((state: Live["state"]) => setLive({ userId, state }), [userId]);

  const run = useCallback(async (opts: { phone: boolean; interactive: boolean }) => {
    if (running.current || !userId) return;
    running.current = true;
    let step: PrepStep = "connect";
    try {
      publish({ phase: "preparing", address: null, port: null, step, error: null, errorDetail: null, mode: null });
      const server = await loadServerState();
      const kit = await makeKit(server.rp, { phone: opts.phone });
      kitRef.current = { kit, rp: server.rp, stored: server.stored };
      const mode: "create" | "open" = server.stored ? "open" : "create";
      if (!opts.interactive && autoTried.current === `${userId}:${mode}`) { publish({ phase: "needs_passkey", address: server.stored?.wallet ?? null, port: null, step: null, error: null, errorDetail: null, mode }); return; }
      autoTried.current = `${userId}:${mode}`;
      let stored = server.stored;
      step = stored ? "open" : "create";
      publish({ phase: "preparing", address: stored?.wallet ?? null, port: null, step, error: null, errorDetail: null, mode });
      if (!stored) stored = await createPasskeyWallet(kit, email ?? "samehere");
      else await openPasskeyWallet(kit, stored);
      if (!server.verified || !server.stored) { step = "link"; publish({ phase: "preparing", address: stored.wallet, port: null, step, error: null, errorDetail: null, mode }); await proveControl(server.rp, stored.credentialId); }
      kitRef.current = { kit, rp: server.rp, stored };
      publish({ phase: "ready", address: stored.wallet, port: new PasskeyPort(stored.wallet, kit), step: null, error: null, errorDetail: null, mode });
      if (!server.verified) router.refresh(); // the server now knows the wallet: pages that show it can read it
    } catch (e) {
      walletLog(`failed at ${step}`, rawError(e), "error");
      const mode = kitRef.current ? (kitRef.current.stored ? "open" : "create") : null;
      if (cancelled(e) && mode) publish({ phase: "needs_passkey", address: kitRef.current?.stored?.wallet ?? null, port: null, step: null, error: null, errorDetail: DEBUG ? describeError(e) : null, mode });
      else publish({ phase: "failed", address: kitRef.current?.stored?.wallet ?? null, port: null, step, error: walletErrorText(e), errorDetail: DEBUG ? describeError(e) : null, mode });
    } finally {
      running.current = false;
    }
  }, [userId, email, publish, router]);

  // Runs by itself once per person (and again when "Retry" bumps `attempt`).
  useEffect(() => {
    if (!userId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts the async wallet preparation; state is only set after awaits
    void run({ phone: false, interactive: false });
  }, [userId, attempt, run]);

  const mine = live && live.userId === userId ? live.state : null;
  const addPasskey = useCallback(async (label: string) => {
    const k = kitRef.current;
    if (!k) throw new Error("Open your wallet first");
    await addSecondPasskey(k.kit, label);
  }, []);
  const value = useMemo<WalletState>(() => {
    if (!identity) return base("signed_out");
    const s = mine ?? { phase: "preparing" as const, address: null, port: null, step: "connect" as const, error: null, errorDetail: null, mode: null };
    return {
      ...base(s.phase), ...s,
      retry: () => { autoTried.current = null; setLive(null); setAttempt((n) => n + 1); },
      logout: () => { autoTried.current = null; kitRef.current?.kit.disconnect(); setLive(null); },
      start: () => { void run({ phone: false, interactive: true }); },
      usePhone: () => { void run({ phone: true, interactive: true }); },
      addPasskey,
    };
  }, [identity, mine, run, addPasskey]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
