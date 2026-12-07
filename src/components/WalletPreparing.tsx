"use client";

import { useCavosWallet } from "@/chain/stellar/cavos/CavosWallet";
import { STEP_TEXT } from "@/chain/stellar/cavos/prepare";
import { useT } from "@/i18n/client";

/**
 * The state of the person's wallet, in words: "Preparing your wallet…" while it opens, a clear sentence and a retry button when it fails.
 * Renders nothing when the wallet is ready, when nobody is signed in, or (with `quiet`) when the app has no wallet settings.
 */
export default function WalletPreparing({ compact = false }: { compact?: boolean }) {
  const w = useCavosWallet();
  const t = useT();
  if (w.phase === "ready" || w.phase === "signed_out") return null;
  if (w.phase === "off") return compact ? null : <p role="status" className="notice notice-warn">{t("Wallets are not set up on this server yet.")}</p>;
  if (w.phase === "needs_code") return <p role="status" className="notice" data-testid="wallet-needs-code">{t("Waiting for the code we emailed you…")}</p>;
  if (w.phase === "failed") {
    return (
      <div role="alert" className="notice notice-danger flex flex-wrap items-center justify-between gap-2">
        <span>{t(w.error ?? "We could not prepare your wallet. Try again.")}{w.errorCode && <code className="ml-2 text-xs opacity-70" data-testid="cavos-error-code">[{w.errorCode}]</code>}{w.errorDetail && <code className="mt-1 block break-all text-xs opacity-80" data-testid="cavos-debug">{w.errorDetail}</code>}</span>
        <button type="button" onClick={w.retry} className="btn btn-outline btn-sm">{t("Retry")}</button>
      </div>
    );
  }
  const text = STEP_TEXT[w.step ?? "connect"];
  return <p role="status" aria-live="polite" className="notice" data-testid="wallet-preparing">{t(text)}</p>;
}
