"use client";

import { useSyncExternalStore, useState } from "react";
import { useWallet } from "@/chain/stellar/passkey/PasskeyWallet";
import { BUILD_SHA, getWalletLog, subscribeWalletLog, walletDebugEnabled } from "@/chain/stellar/passkey/diag";
import { useT } from "@/i18n/client";

const NO_LINES: string[] = [];
/** Preview/development only (no DevTools on a phone): the build, the last wallet steps and the raw errors behind them. Never shown in production. */
export function WalletDiagnostics() {
  const lines = useSyncExternalStore(subscribeWalletLog, getWalletLog, () => NO_LINES);
  const [copied, setCopied] = useState(false);
  const text = `build ${BUILD_SHA || "local"}\n${lines.join("\n")}`;
  return (
    <details open className="rounded border border-dashed p-2 text-xs" data-testid="wallet-diagnostics">
      <summary className="cursor-pointer font-mono">diagnostics · build {BUILD_SHA || "local"}</summary>
      <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono">{lines.length ? lines.join("\n") : "(no wallet steps yet)"}</pre>
      <button type="button" className="btn btn-outline mt-1" onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? "copied" : "copy"}</button>
    </details>
  );
}

/**
 * Asks for the passkey with a tap. Browsers only show the Face ID / fingerprint prompt after a tap, so when the wallet could not open by itself this
 * dialog is the way in. `create`: first time. `open`: this person already has a wallet (maybe made on another device): if this device does not hold
 * the passkey, "use my phone" opens the QR option.
 */
export default function WalletDialog() {
  const w = useWallet();
  const t = useT();
  if (w.phase !== "needs_passkey" || !w.mode) return null;
  const create = w.mode === "create";
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" data-testid="wallet-dialog">
      <div role="dialog" aria-modal="true" aria-labelledby="wallet-dialog-title" className="card card-pad flex w-full max-w-md flex-col gap-3">
        <h2 id="wallet-dialog-title" className="text-xl font-semibold tracking-tight">{create ? t("Create your wallet") : t("Open your wallet")}</h2>
        <p className="text-sm">{create ? t("Your wallet is protected by a passkey: your face, fingerprint or screen lock. There is nothing to write down and no fees to pay.") : t("Use your passkey to open your wallet on this device.")}</p>
        {!create && <p className="hint">{t("If this device does not have your passkey, use your phone: you will see a QR code to scan.")}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" onClick={w.start} data-testid="wallet-dialog-start">{create ? t("Create wallet") : t("Open wallet")}</button>
          {!create && <button type="button" className="btn btn-outline" onClick={w.usePhone} data-testid="wallet-dialog-phone">{t("Use my phone (QR)")}</button>}
        </div>
        {walletDebugEnabled() && w.errorDetail && <p className="hint break-words font-mono text-xs" data-testid="wallet-dialog-detail">{w.errorDetail}</p>}
        {walletDebugEnabled() && <WalletDiagnostics />}
      </div>
    </div>
  );
}
