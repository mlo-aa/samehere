"use client";

import { useWallet } from "@/chain/stellar/pollar/PollarWallet";
import { STEP_TEXT } from "@/chain/stellar/pollar/prepare";
import { useT } from "@/i18n/client";

/**
 * The state of the person's wallet, in words: "Preparing your wallet…" while it opens, a clear sentence and a retry button when it fails.
 * Renders nothing when the wallet is ready, when nobody is signed in, or (with `quiet`) when the app has no wallet settings.
 */
export default function WalletPreparing({ compact = false }: { compact?: boolean }) {
  const w = useWallet();
  const t = useT();
  if (w.phase === "ready" || w.phase === "signed_out") return null;
  if (w.phase === "off") return compact ? null : <p role="status" className="notice notice-warn">{t("Wallets are not set up on this server yet.")}</p>;
  if (w.phase === "needs_login") {
    return (
      <div role="status" className="notice flex flex-wrap items-center justify-between gap-2" data-testid="wallet-needs-login">
        <span>{t("Open your wallet with the email code we send to your samehere email.")}</span>
        <button type="button" onClick={w.openLogin} className="btn btn-outline btn-sm">{t("Open my wallet")}</button>
      </div>
    );
  }
  if (w.phase === "failed") {
    return (
      <div role="alert" className="notice notice-danger flex flex-wrap items-center justify-between gap-2">
        <span>{t(w.error ?? "We could not prepare your wallet. Try again.")}{w.errorCode && <code className="ml-2 text-xs opacity-70" data-testid="wallet-error-code">[{w.errorCode}]</code>}{w.errorDetail && <code className="mt-1 block break-all text-xs opacity-80" data-testid="wallet-debug">{w.errorDetail}</code>}</span>
        {w.wrongMethod
          ? <button type="button" onClick={w.switchMethod ?? w.logout} className="btn btn-outline btn-sm" data-testid="wallet-other-method">{t("Use the other method")}</button>
          : <button type="button" onClick={w.retry} className="btn btn-outline btn-sm">{t("Retry")}</button>}
      </div>
    );
  }
  const text = STEP_TEXT[w.step ?? "connect"];
  return <p role="status" aria-live="polite" className="notice" data-testid="wallet-preparing">{t(text)}</p>;
}
