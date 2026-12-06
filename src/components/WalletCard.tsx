"use client";

import { useState } from "react";
import { useT } from "@/i18n/client";

export const shortAddress = (a: string) => (a.length > 13 ? `${a.slice(0, 6)}…${a.slice(-6)}` : a);
const formatXlm = (x: string) => Number(x).toLocaleString("en-US", { maximumFractionDigits: 4 });

/** The person's own wallet: short address with a copy button, test XLM balance and a link to stellar.expert (testnet). */
export default function WalletCard({ address, xlm, explorerUrl }: { address: string; xlm: string | null; explorerUrl: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked: the full address is in the title */ }
  }
  return (
    <section aria-label={t("Your wallet")} className="card flex flex-wrap items-center justify-between gap-3 p-4" data-testid="wallet-card">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-sm font-medium">{t("Your wallet")}</h2>
        <div className="flex items-center gap-2">
          <code title={address} className="font-mono text-sm" data-testid="wallet-address">{shortAddress(address)}</code>
          <button type="button" onClick={copy} className="btn btn-outline btn-sm" aria-label={t("Copy address")}>{copied ? t("Copied") : t("Copy")}</button>
        </div>
      </div>
      <div className="flex flex-col items-end gap-1 text-sm">
        <span data-testid="wallet-balance">{xlm === null ? t("Balance not available") : t("{amount} XLM (test)", { amount: formatXlm(xlm) })}</span>
        <a href={explorerUrl} target="_blank" rel="noopener noreferrer" className="link">{t("View on stellar.expert")}</a>
      </div>
    </section>
  );
}
