"use client";

// Embedded wallets with Pollar (login with Google or an email code creates a Solana wallet, no extension, no seed phrase).
// Lives under chain/solana because it speaks Solana instructions. Phantom stays the other option: this module is optional and
// does nothing unless NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY is a Test mode key (pub_testnet_...).
//
// What this wallet CANNOT do, by Pollar's design: hand out raw signatures. A managed wallet signs only program calls that the app
// allowlisted in the Pollar dashboard (Wallets > Signing rules > Solana programs), so it sends instructions (`sendInstructions`)
// instead of `signTransaction`. See docs/progress.md for the exact dashboard setup.
import { PollarProvider, usePollar } from "@pollar/react";
import type { TransactionInstruction } from "@solana/web3.js";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { WalletPort } from "../port";

const KEY = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY?.trim() ?? "";
/** Devnet only (CLAUDE.md rule 4): a publishable key for Live (`pub_mainnet_`) is ignored. */
export const pollarConfigured = KEY.startsWith("pub_testnet_");

export interface PollarWalletState {
  configured: boolean;
  signedIn: boolean;
  /** The Solana wallet Pollar created for this person, once it exists. */
  address: string | null;
  /** Opens Pollar's own sign-in window (Google, an email code, or a wallet extension). */
  openLogin: () => void;
  logout: () => void;
  /** A WalletPort that signs through Pollar. Null until the Solana wallet exists. */
  port: WalletPort | null;
}

const OFF: PollarWalletState = { configured: false, signedIn: false, address: null, openLogin: () => undefined, logout: () => undefined, port: null };
const Ctx = createContext<PollarWalletState>(OFF);
export const usePollarWallet = (): PollarWalletState => useContext(Ctx);

export const POLLAR_NO_PROGRAM_CALLS =
  "This version of the wallet service cannot sign shared-account actions yet. Use Phantom, or ask the organization owner to update it.";

function Bridge({ children }: { children: ReactNode }) {
  const p = usePollar();
  const address = useMemo(() => p.wallets.find((w) => w.chain === "SOLANA")?.address ?? null, [p.wallets]);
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
    return { configured: true, signedIn: p.isAuthenticated, address, openLogin: () => p.openLoginModal(), logout: () => p.logout(), port };
  }, [p, address]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Mounts Pollar only when configured; otherwise the children render as before and `usePollarWallet()` says "not configured". */
export function PollarWalletProvider({ children }: { children: ReactNode }) {
  if (!pollarConfigured) return <>{children}</>;
  return <PollarProvider client={{ apiKey: KEY }}><Bridge>{children}</Bridge></PollarProvider>;
}
