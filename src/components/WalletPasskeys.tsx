"use client";

import { useState } from "react";
import { useWallet } from "@/chain/stellar/passkey/PasskeyWallet";
import { walletErrorText } from "@/chain/stellar/passkey/prepare";
import { useT } from "@/i18n/client";

/** Settings: add a second passkey (for example the phone) as a signer of the SAME wallet, so losing one device never means losing the wallet. */
export default function WalletPasskeys() {
  const w = useWallet();
  const t = useT();
  const [state, setState] = useState<"idle" | "working" | "done" | "failed">("idle");
  const [error, setError] = useState<string | null>(null);
  if (w.phase !== "ready") return null;
  async function add() {
    setState("working"); setError(null);
    try { await w.addPasskey("Second passkey"); setState("done"); }
    catch (e) { setError(walletErrorText(e)); setState("failed"); }
  }
  return (
    <section aria-label={t("Wallet passkeys")} className="card flex flex-col gap-2 p-4" data-testid="wallet-passkeys">
      <h2 className="text-sm font-medium">{t("Wallet passkeys")}</h2>
      <p className="hint">{t("Add a second passkey (for example your phone) so you can open this same wallet from another device. Your first passkey keeps working.")}</p>
      <div><button type="button" className="btn btn-outline btn-sm" onClick={add} disabled={state === "working"} aria-busy={state === "working"}>{state === "working" ? t("Adding…") : t("Add another passkey")}</button></div>
      {state === "done" && <p role="status" className="hint">{t("Second passkey added to your wallet.")}</p>}
      {state === "failed" && error && <p role="alert" className="notice notice-danger">{t(error)}</p>}
    </section>
  );
}
