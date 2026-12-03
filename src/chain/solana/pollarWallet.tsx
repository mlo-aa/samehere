"use client";

// Embedded wallets with Pollar (login with Google or an email code creates a Solana wallet, no extension, no seed phrase).
// Lives under chain/solana because it speaks Solana instructions. Phantom stays the other option. This file does NOT import the
// Pollar SDK: PollarBridge.tsx does, and it is loaded on demand only when NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY is a Test mode key
// (pub_testnet_...). Without keys nothing about Pollar is downloaded and `usePollarWallet()` says "not configured".
//
// What this wallet CANNOT do, by Pollar's design: hand out raw signatures. A managed wallet signs only program calls that the app
// allowlisted in the Pollar dashboard (Wallets > Signing rules > Solana programs), so it sends instructions (`sendInstructions`)
// instead of `signTransaction`. See docs/progress.md for the exact dashboard setup.
import dynamic from "next/dynamic";
import { createContext, useContext, useState, type ReactNode } from "react";
import type { WalletPort } from "../port";
import type { StellarStatus } from "./pollarStellar";

const KEY = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY?.trim() ?? "";
/** Devnet only (CLAUDE.md rule 4): a publishable key for Live (`pub_mainnet_`) is ignored. */
export const pollarConfigured = KEY.startsWith("pub_testnet_");

export interface PollarWalletState {
  configured: boolean;
  /** False while the SDK is still loading (only when configured). */
  ready: boolean;
  signedIn: boolean;
  /** The Solana wallet Pollar created for this person, once it exists. */
  address: string | null;
  /** The email of the current Pollar session (lower case), or null. */
  email: string | null;
  /** Opens Pollar's own sign-in window (Google, an email code, or a wallet extension). */
  openLogin: () => void;
  logout: () => void;
  /** A WalletPort that signs through Pollar. Null until the Solana wallet exists. */
  port: WalletPort | null;
  /** The Stellar (G) wallet Pollar created, when the Stellar chain is enabled in the Pollar dashboard. Testnet only. */
  stellarAddress: string | null;
  /** A WalletPort for Stellar: signs Soroban transactions (XDR in, XDR out) and SEP-53 messages through Pollar. */
  stellarPort: WalletPort | null;
  /** Where the Stellar wallet stands (see pollarStellar.ts). `signed_out` while nobody is signed in. */
  stellarStatus: StellarStatus;
  /** For a signed-in user without a Stellar wallet: asks Pollar to create it. Progress shows in `stellarStatus`. */
  createStellarWallet: () => void;
  /** Pollar's own words for why the Stellar account cannot act yet (null when nothing is wrong). */
  stellarReason: string | null;
  /** Pollar's remote app config failed to load: nothing works until `retryConfig` succeeds. */
  configError: boolean;
  retryConfig: () => void;
}

const OFF: PollarWalletState = { configured: false, ready: true, signedIn: false, address: null, email: null, openLogin: () => undefined, logout: () => undefined, port: null, stellarAddress: null, stellarPort: null, stellarStatus: "signed_out", createStellarWallet: () => undefined, stellarReason: null, configError: false, retryConfig: () => undefined };
const LOADING: PollarWalletState = { ...OFF, configured: true, ready: false };
const Ctx = createContext<PollarWalletState>(OFF);
export const usePollarWallet = (): PollarWalletState => useContext(Ctx);

// A separate chunk, requested only when this component renders, which happens only with a key.
const Bridge = dynamic(() => import("./PollarBridge"), { ssr: false, loading: () => null });

/** Without a key the children render as before and nothing is loaded. With one, the SDK loads in the background and the state turns live. */
export function PollarWalletProvider({ children }: { children: ReactNode }) {
  const [live, setLive] = useState<PollarWalletState | null>(null);
  if (!pollarConfigured) return <>{children}</>;
  return <Ctx.Provider value={live ?? LOADING}><Bridge apiKey={KEY} onState={setLive} />{children}</Ctx.Provider>;
}
