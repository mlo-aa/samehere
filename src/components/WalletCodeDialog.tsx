"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useCavosWallet } from "@/chain/stellar/cavos/CavosWallet";
import { CODE_LENGTH, cleanCode, type CodeMode } from "@/chain/stellar/cavos/prepare";
import { cavosEnvironment } from "@/chain/stellar/cavos/config";
import { BUILD_SHA, getRecoveryLog, subscribeRecoveryLog } from "@/chain/stellar/cavos/recoveryLog";
import { useT } from "@/i18n/client";

const NO_LINES: string[] = [];
/** Diagnostics for the Cavos DEVELOPMENT environment only (no DevTools on a phone): the build, and the last 20 `[cavos] recovery:` lines with the raw Cavos error. Never shown in production. */
function RecoveryDiagnostics() {
  const lines = useSyncExternalStore(subscribeRecoveryLog, getRecoveryLog, () => NO_LINES);
  const [copied, setCopied] = useState(false);
  const text = `build ${BUILD_SHA || "local"}\n${lines.join("\n")}`;
  return (
    <details open className="rounded border border-dashed p-2 text-xs" data-testid="wallet-code-diagnostics">
      <summary className="cursor-pointer font-mono">diagnostics · build {BUILD_SHA || "local"}</summary>
      <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono">{lines.length ? lines.join("\n") : "(no recovery lines yet)"}</pre>
      <button type="button" className="btn btn-outline mt-1" onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? "copied" : "copy"}</button>
    </details>
  );
}

const TITLE: Record<CodeMode, string> = {
  create: "Protect your wallet",
  enroll: "Protect your wallet",
  device: "Open your wallet on this device",
};
const LEAD: Record<CodeMode, string> = {
  create: "We emailed a code to your email ({email}) to protect your wallet.",
  enroll: "We emailed a code to your email ({email}) to protect your wallet.",
  device: "We emailed a code to your email ({email}) to open your wallet on this device.",
};
const WHY: Record<CodeMode, string> = {
  create: "You only do this once. With it you can open the same wallet from another device.",
  enroll: "You only do this once. With it you can open this wallet from another device if you lose this one.",
  device: "This device does not have your wallet yet. You only do this once per device.",
};

/**
 * The emailed-code step of the wallet (Cavos recovery enclave). It is a dialog over the whole app because it can be needed on any screen: when the
 * wallet is created, when it is opened on a device that does not hold its key, and when an older wallet is protected. It is NOT asked at every sign-in.
 * The code goes to the samehere account's own email, which cannot be changed here.
 */
export default function WalletCodeDialog() {
  const w = useCavosWallet();
  const t = useT();
  const c = w.code;
  const [value, setValue] = useState("");
  const [now, setNow] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const open = !!c;
  const resendAt = c?.resendAt ?? 0;
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const first = setTimeout(() => setNow(Date.now()), 0);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearTimeout(first); clearInterval(tick); };
  }, [open, resendAt]);
  if (!c) return null;
  const seconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const sending = c.stage === "sending";
  const verifying = c.stage === "verifying";
  const complete = value.length === CODE_LENGTH;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" data-testid="wallet-code-dialog">
      <form
        role="dialog" aria-modal="true" aria-labelledby="wallet-code-title"
        onSubmit={(e) => { e.preventDefault(); if (complete && !verifying) c.verify(value); }}
        className="card card-pad flex w-full max-w-md flex-col gap-3"
      >
        <h2 id="wallet-code-title" className="text-xl font-semibold tracking-tight">{t(TITLE[c.mode])}</h2>
        <p className="text-sm">{t(LEAD[c.mode], { email: c.email })}</p>
        <p className="hint">{t(WHY[c.mode])}</p>
        <label className="flex flex-col gap-1 text-sm">
          <span className="label">{t("Code")}</span>
          <input
            ref={input} value={value} onChange={(e) => setValue(cleanCode(e.target.value))} disabled={verifying}
            inputMode="text" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} maxLength={32}
            className="input font-mono tracking-widest" aria-describedby="wallet-code-hint" data-testid="wallet-code-input"
          />
          <span id="wallet-code-hint" className="hint">{t("The code has {n} characters.", { n: CODE_LENGTH })}</span>
        </label>
        {sending && <p role="status" className="hint">{t("Sending the code…")}</p>}
        {c.stage === "sent" && !c.error && <p role="status" className="hint">{t("Code sent. It can take a minute to arrive; look in spam too.")}</p>}
        {c.error && <p role="alert" className="notice notice-danger">{t(c.error)}</p>}
        {c.error && c.detail && <p className="hint break-words font-mono text-xs" data-testid="wallet-code-detail">{c.detail}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className="btn btn-primary" disabled={!complete || verifying || sending} aria-busy={verifying}>{verifying ? t("Checking…") : t("Confirm")}</button>
          <button type="button" className="btn btn-outline" onClick={() => { setValue(""); c.resend(); }} disabled={sending || verifying || seconds > 0}>
            {seconds > 0 ? t("Resend in {s} s", { s: seconds }) : t("Resend code")}
          </button>
          {c.cancel && <button type="button" className="btn btn-outline" onClick={c.cancel} disabled={verifying}>{t("Not now")}</button>}
        </div>
        {cavosEnvironment() === "development" && <RecoveryDiagnostics />}
      </form>
    </div>
  );
}
