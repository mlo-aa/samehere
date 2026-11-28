"use client";

// Phantom / wallet-standard provider. Lives here because wallet-adapter is a Solana SDK (CLAUDE.md section 4).
import "@solana/wallet-adapter-react-ui/styles.css";
import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider, WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import type { Transaction } from "@solana/web3.js";
import type { WalletPort } from "../port";

export function SolanaWalletProvider({ rpcUrl, children }: { rpcUrl: string; children: ReactNode }) {
  const wallets = useMemo(() => [new PhantomWalletAdapter()], []);
  return (
    <ConnectionProvider endpoint={rpcUrl}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

export function ConnectWalletButton() {
  return <WalletMultiButton />;
}

/** The connected wallet as a chain-agnostic WalletPort (null while disconnected). */
export function useWalletPort(): WalletPort | null {
  const { publicKey, signTransaction, signMessage } = useWallet();
  return useMemo(() => {
    if (!publicKey || !signTransaction) return null;
    return {
      address: publicKey.toBase58(),
      signTransaction: (tx: unknown) => signTransaction(tx as Transaction),
      signMessage: async (message: Uint8Array) => {
        if (!signMessage) throw new Error("This wallet cannot sign messages");
        return signMessage(message);
      },
    };
  }, [publicKey, signTransaction, signMessage]);
}
