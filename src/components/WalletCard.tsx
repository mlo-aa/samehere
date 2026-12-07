"use client";

import { useState } from "react";
import { useWallet } from "@/chain/stellar/pollar/PollarWallet";
import { STEP_TEXT } from "@/chain/stellar/pollar/prepare";
import { useT } from "@/i18n/client";

export const shortAddress = (a: string) => (a.length > 13 ? `${a.slice(0, 6)}…${a.slice(-6)}` : a);
const formatXlm = (x: string) => Number(x).toLocaleString("en-US", { maximumFractionDigits: 4 });

/**
 * The person's own wallet: short address with a copy button, test XLM balance and a link to stellar.expert (testnet).
 * Without an address yet (first sign-in) it still shows the card, with the wallet's state as ONE small line inside it: "Preparando tu wallet…",
 * or the error with a "Reintentar" link. Wallet problems never become a banner above the page.
 */
export default function WalletCard({ address: serverAddress, xlm, explorerUrl }: { address: string | null; xlm: string | null; explorerUrl: string | null }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const w = useWallet();
  const address = serverAddress ?? w.address; // a failed preparation never hides a wallet that is already open
  async function copy() {
    if (!address) return;
    try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked: the full address is in the title */ }
  }
  const stepText = STEP_TEXT[w.step ?? "connect"];
  const status = w.phase === "failed" ? "failed" : w.phase === "preparing" ? "preparing" : w.phase === "needs_login" ? "needs_login" : null;
  if (!address && !status) return null; // signed out, no wallet settings, or ready (the server will send the address on the next refresh)
  return (
    <section aria-label={t("Your wallet")} className="card flex flex-wrap items-center justify-between gap-3 p-4" data-testid="wallet-card">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-sm font-medium">{t("Your wallet")}</h2>
        {address && <div className="flex items-center gap-2">
          <code title={address} className="font-mono text-sm" data-testid="wallet-address">{shortAddress(address)}</code>
          <button type="button" onClick={copy} className="btn btn-outline btn-sm" aria-label={t("Copy address")}>{copied ? t("Copied") : t("Copy")}</button>
        </div>}
      </div>
      {address && explorerUrl && (
        <div className="flex flex-col items-end gap-1 text-sm">
          <span data-testid="wallet-balance">{xlm === null ? t("Balance not available") : t("{amount} XLM (test)", { amount: formatXlm(xlm) })}</span>
          <a href={explorerUrl} target="_blank" rel="noopener noreferrer" className="link">{t("View on stellar.expert")}</a>
        </div>
      )}
      {status === "needs_login" && (
        <div className="flex w-full flex-wrap items-center gap-3 text-sm" data-testid="wallet-needs-login">
          <span className="hint">{t("Open your wallet with the email code we send to your samehere email.")}</span>
          <button type="button" onClick={w.openLogin} className="btn btn-outline btn-sm">{t("Open my wallet")}</button>
        </div>
      )}
      {status === "preparing" && <p role="status" aria-live="polite" className="hint w-full" data-testid="wallet-preparing">{t(stepText)}</p>}
      {status === "failed" && (
        <p role="alert" className="hint w-full text-[color:var(--color-danger)]" data-testid="wallet-error">
          {t(w.error ?? "We could not prepare your wallet. Try again.")}{w.errorCode && <code className="ml-2 text-xs opacity-70" data-testid="wallet-error-code">[{w.errorCode}]</code>}{w.errorDetail && <code className="mt-1 block break-all text-xs opacity-80" data-testid="wallet-debug">{w.errorDetail}</code>}{" "}
          <button type="button" onClick={w.retry} className="link">{t("Retry")}</button>
        </p>
      )}
    </section>
  );
}
