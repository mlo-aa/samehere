"use client";

import { useState, useSyncExternalStore } from "react";
import { useWallet } from "@/chain/stellar/pollar/PollarWallet";
import { BUILD_SHA, getWalletLog, subscribeWalletLog } from "@/chain/stellar/pollar/walletLog";

const NO_LINES: string[] = [];
/** The browser has no DevTools on a phone: on a Vercel PREVIEW only (never in production or local builds) a small panel shows the build, the wallet's phase and step, and the last wallet lines. */
export default function WalletDiagnostics() {
  const lines = useSyncExternalStore(subscribeWalletLog, getWalletLog, () => NO_LINES);
  const w = useWallet();
  const [copied, setCopied] = useState(false);
  if (process.env.NEXT_PUBLIC_DEPLOY_ENV !== "preview" || w.phase === "signed_out" || w.phase === "off") return null;
  const head = `build ${BUILD_SHA || "local"} · phase ${w.phase}${w.step ? ` · step ${w.step}` : ""}${w.address ? ` · ${w.address.slice(0, 6)}…${w.address.slice(-4)}` : ""}${w.errorCode ? ` · ${w.errorCode}` : ""}`;
  const text = `${head}\n${w.errorDetail ?? ""}\n${lines.join("\n")}`;
  return (
    <details className="fixed bottom-2 right-2 z-50 max-w-[min(92vw,28rem)] rounded border border-dashed bg-white p-2 text-xs shadow" data-testid="wallet-diagnostics">
      <summary className="cursor-pointer font-mono">wallet · {w.phase}{w.step ? ` · ${w.step}` : ""}</summary>
      <p className="mt-1 break-all font-mono">{head}</p>
      {w.errorDetail && <p className="mt-1 break-all font-mono" data-testid="wallet-diagnostics-error">{w.errorDetail}</p>}
      <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono">{lines.length ? lines.join("\n") : "(no wallet lines yet)"}</pre>
      <button type="button" className="btn btn-outline mt-1" onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? "copied" : "copy"}</button>
    </details>
  );
}
