"use client";

// The ONLY file that imports the Pollar SDK. It is loaded on demand by pollarWallet.tsx, and only when a Test mode key exists, so
// without keys the SDK chunk is never requested.
import { PollarProvider, usePollar } from "@pollar/react";
import type { TransactionInstruction } from "@solana/web3.js";
import { useEffect, useMemo } from "react";
import type { WalletPort } from "../port";
import type { PollarWalletState } from "./pollarWallet";

export const POLLAR_NO_PROGRAM_CALLS =
  "This version of the wallet service cannot sign shared-account actions yet. Use Phantom, or ask the organization owner to update it.";

function Reporter({ onState }: { onState: (s: PollarWalletState) => void }) {
  const p = usePollar();
  const address = useMemo(() => p.wallets.find((w) => w.chain === "SOLANA")?.address ?? null, [p.wallets]);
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
    return { configured: true, ready: true, signedIn: p.isAuthenticated, address, email, openLogin: () => p.openLoginModal(), logout: () => p.logout(), port };
  }, [p, address, email]);
  useEffect(() => { onState(value); }, [value, onState]);
  return null;
}

export default function PollarBridge({ apiKey, onState }: { apiKey: string; onState: (s: PollarWalletState) => void }) {
  return <PollarProvider client={{ apiKey }}><Reporter onState={onState} /></PollarProvider>;
}
