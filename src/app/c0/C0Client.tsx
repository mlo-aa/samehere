"use client";

import "@solana/wallet-adapter-react-ui/styles.css";
import { useEffect, useMemo, useState } from "react";
import { clusterApiUrl, PublicKey, Transaction } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import { ConnectionProvider, WalletProvider, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider, WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";

const RPC = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || clusterApiUrl("devnet");
const DEFAULT_MULTISIG = "8whzxjpnhqTPdBdRYQJAF7VAWJdFJn9csZmRYwPzRy5o";
const DEFAULT_INDEX = "4";

type View = { status: string; approved: string[]; threshold: number } | null;

function Panel() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [ms, setMs] = useState(DEFAULT_MULTISIG);
  const [index, setIndex] = useState(DEFAULT_INDEX);
  const [view, setView] = useState<View>(null);
  const [log, setLog] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const multisigPda = new PublicKey(ms);
        const m = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
        const [pda] = multisig.getProposalPda({ multisigPda, transactionIndex: BigInt(index) });
        const p = await multisig.accounts.Proposal.fromAccountAddress(connection, pda);
        if (!cancelled) setView({ status: p.status.__kind, approved: p.approved.map((k) => k.toBase58()), threshold: m.threshold });
      } catch (e) {
        if (!cancelled) {
          setView(null);
          setLog(`Could not read proposal: ${(e as Error).message}`);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connection, ms, index, tick]);

  async function approve() {
    if (!publicKey) return;
    setBusy(true);
    setLog("Waiting for Phantom...");
    try {
      const ix = multisig.instructions.proposalApprove({
        multisigPda: new PublicKey(ms),
        transactionIndex: BigInt(index),
        member: publicKey,
      });
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
      const tx = new Transaction({ feePayer: publicKey, blockhash, lastValidBlockHeight }).add(ix);
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
      setLog(`Approved. https://explorer.solana.com/tx/${sig}?cluster=devnet`);
      setTick((t) => t + 1);
    } catch (e) {
      setLog(`Error: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-6">
      <h1 className="text-3xl font-semibold tracking-tight">C0 · Approve with Phantom</h1>
      <p className="font-mono text-xs uppercase tracking-widest text-ink-500">Devnet only · test keys</p>
      <WalletMultiButton />
      <label className="flex flex-col gap-1 text-sm">
        Multisig
        <input className="rounded-xl border border-stone px-3 py-2 font-mono text-xs" value={ms} onChange={(e) => setMs(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Transaction index
        <input className="rounded-xl border border-stone px-3 py-2 font-mono text-xs" value={index} onChange={(e) => setIndex(e.target.value)} />
      </label>
      <div className="rounded-3xl border border-stone bg-off p-4 text-sm">
        <div>Connected: <span className="font-mono text-xs">{publicKey?.toBase58() ?? "not connected"}</span></div>
        {view ? (
          <>
            <div>Proposal status: <b>{view.status}</b></div>
            <div>Approvals: {view.approved.length} of {view.threshold}</div>
            <ul className="font-mono text-xs">{view.approved.map((a) => <li key={a}>{a}</li>)}</ul>
          </>
        ) : (
          <div>No proposal loaded.</div>
        )}
      </div>
      <button
        onClick={approve}
        disabled={!publicKey || busy || view?.status !== "Active"}
        className="rounded-full bg-lime px-5 py-3 font-medium text-ink disabled:opacity-40"
      >
        {busy ? "Approving..." : "Approve"}
      </button>
      {log && <p className="break-all text-sm">{log}</p>}
    </main>
  );
}

export default function C0Client() {
  const wallets = useMemo(() => [new PhantomWalletAdapter()], []);
  return (
    <ConnectionProvider endpoint={RPC}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <Panel />
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
