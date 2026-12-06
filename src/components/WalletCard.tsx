"use client";

import { useState } from "react";
import { cavosPasskeyEnabled } from "@/chain/stellar/cavos/config";
import { useCavosWallet } from "@/chain/stellar/cavos/CavosWallet";
import { STEP_TEXT } from "@/chain/stellar/cavos/prepare";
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
  const w = useCavosWallet();
  const address = serverAddress ?? w.address; // a failed preparation never hides a wallet that is already open
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [passkeyError, setPasskeyError] = useState("");
  async function addPasskey() {
    setBusy(true); setPasskeyError("");
    try { await w.enrollPasskey(); setAdded(true); }
    catch (e) { setPasskeyError(e instanceof Error && e.message ? e.message : t("We could not add your passkey. Try again.")); } // Cavos' own message, as it is
    finally { setBusy(false); }
  }
  const ready = w.phase === "ready";
  async function copy() {
    if (!address) return;
    try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked: the full address is in the title */ }
  }
  const stepText = STEP_TEXT[w.step ?? "connect"];
  const status = w.phase === "failed" ? "failed" : w.phase === "preparing" ? "preparing" : null;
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
      {status === "preparing" && <p role="status" aria-live="polite" className="hint w-full" data-testid="wallet-preparing">{t(stepText)}</p>}
      {status === "failed" && (
        <p role="alert" className="hint w-full text-[color:var(--color-danger)]" data-testid="wallet-error">
          {t(w.error ?? "We could not prepare your wallet. Try again.")}{w.errorCode && <code className="ml-2 text-xs opacity-70" data-testid="cavos-error-code">[{w.errorCode}]</code>}{w.errorDetail && <code className="mt-1 block break-all text-xs opacity-80" data-testid="cavos-debug">{w.errorDetail}</code>}{" "}
          <button type="button" onClick={w.retry} className="link">{t("Retry")}</button>
        </p>
      )}
      {cavosPasskeyEnabled() && ready && w.passkeySupported && (
        <div className="flex w-full flex-col gap-2 border-t pt-3 text-sm" data-testid="wallet-passkey">
          {w.passkeyReady || added ? (
            <p role="status">{t("Passkey active")}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={addPasskey} disabled={busy} aria-busy={busy} className="btn btn-outline btn-sm">{busy ? t("Working...") : t("Add passkey")}</button>
              <span className="hint">{t("Protects your wallet and lets you restore it on another device.")}</span>
            </div>
          )}
          {added && !w.passkeyReady && <p role="status" className="notice">{t("Passkey added to your wallet")}</p>}
          {passkeyError && <p role="alert" className="notice notice-danger">{passkeyError}</p>}
        </div>
      )}
    </section>
  );
}
