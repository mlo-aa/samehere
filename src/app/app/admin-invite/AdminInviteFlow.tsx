"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useCavosWallet } from "@/chain/stellar/cavos/CavosWallet";
import { cavosPasskeyEnabled } from "@/chain/stellar/cavos/config";
import { walletPasskeyErrorText } from "@/components/PasskeyButtons";
import WalletPreparing from "@/components/WalletPreparing";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";

type Stage = "needs_wallet" | "waiting_for_admin" | "chain_unavailable" | "active";
interface Status { orgId: string; chain?: "solana" | "stellar"; stage: Stage; wallet?: string }

const TEXT: Record<Stage, string> = {
  needs_wallet: "Your wallet is getting ready. It opens by itself; this page updates when it is.",
  waiting_for_admin: "Your wallet is ready. An admin now has to add you to the shared account. This page updates by itself.",
  chain_unavailable: "We could not read the shared account right now. Try again in a moment.",
  active: "You are an admin now.",
};

function Flow({ email }: { email: string }) {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const wallet = useCavosWallet();
  const [statuses, setStatuses] = useState<Status[] | null>(null);
  const [needsLink, setNeedsLink] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  // An admin must be able to recover the wallet on another device: a passkey is required before the invitation can be completed.
  const passkeyRequired = cavosPasskeyEnabled();
  const [added, setAdded] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState("");
  const passkeyOk = !passkeyRequired || wallet.passkeyReady || added;
  async function addPasskey() {
    setPasskeyBusy(true); setPasskeyError("");
    try { await wallet.enrollPasskey(); setAdded(true); }
    catch (e) { setPasskeyError(walletPasskeyErrorText(e, t)); }
    finally { setPasskeyBusy(false); }
  }

  const check = useCallback(async (manual = false) => {
    if (!passkeyOk) return; // not before the passkey: the invitation is completed only with a wallet that can be recovered
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin-invites/mine", { method: "POST" });
      const body = (await res.json()) as { statuses?: Status[]; error?: string };
      if (res.status === 403) { setNeedsLink(true); return; }
      if (!res.ok) throw new Error(t(body.error ?? "Could not check your invitation"));
      setNeedsLink(false);
      setStatuses(body.statuses ?? []);
      setCheckedAt(new Date().toLocaleTimeString());
      if (manual && !body.statuses?.some((s) => s.stage === "active")) toast.success(t("Checked. Nothing new yet."));
      const done = body.statuses?.find((s) => s.stage === "active");
      if (done) { toast.success(t("You are an admin now")); router.refresh(); /* the "invited to be an admin" banner lives in the layout */ router.push(`/orgs/${done.orgId}`); }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [router, toast, t, passkeyOk]);

  // Look again when the wallet turns ready (that is what an invitation waits for), and every ~10 s while an admin has to add us.
  useEffect(() => {
    const timer = setTimeout(() => void check(), 0);
    return () => clearTimeout(timer);
  }, [check, wallet.phase]);
  useEffect(() => {
    if (!statuses?.some((s) => s.stage === "waiting_for_admin")) return;
    const id = setInterval(() => { if (document.visibilityState === "visible") void check(); }, 10_000);
    return () => clearInterval(id);
  }, [statuses, check]);

  const total = passkeyRequired ? 4 : 3;
  const step = wallet.phase !== "ready" ? 1 : !passkeyOk ? 2 : statuses?.some((s) => s.stage === "waiting_for_admin") ? total : total - 1;
  return (
    <div className="page page-narrow">
      <h1 className="page-title">{t("Set up your admin wallet")}</h1>
      <p className="page-lead">{t("An admin invited {email} to join the shared account. Your wallet opens by itself with your samehere account, and they add it to the shared account.", { email })}</p>
      {wallet.phase === "failed" && <WalletPreparing />}
      {needsLink && <p role="alert" className="notice notice-warn">{t("Open the invitation link an admin shared with you (or type its code at /invite) to continue.")}</p>}
      <ol className="card card-pad flex flex-col gap-4 text-sm">
        <li className="flex flex-col gap-2">
          <span className="label">{t("1. Open your wallet")}</span>
          <WalletPreparing />
          {wallet.address && wallet.phase === "ready" && <span>{t("Wallet ready:")} <span className="break-all font-mono text-xs">{wallet.address}</span></span>}
        </li>
        {passkeyRequired && (
          <li className="flex flex-col gap-2" data-testid="passkey-step">
            <span className="label">{t("2. Add a passkey")}</span>
            {passkeyOk ? <span role="status">{t("Passkey active")}</span> : wallet.phase !== "ready" ? <span className="hint">{t("After your wallet is open.")}</span> : wallet.passkeySupported ? (
              <>
                <span className="hint">{t("Admins need a passkey: if you lose this device, it is how you get your wallet back. It is required to finish.")}</span>
                <button onClick={() => void addPasskey()} disabled={passkeyBusy} aria-busy={passkeyBusy} className="btn btn-primary self-start">{passkeyBusy ? t("Working...") : t("Add passkey")}</button>
                {passkeyError && <p role="alert" className="notice notice-danger break-words">{passkeyError}</p>}
              </>
            ) : <span role="alert" className="notice notice-warn">{t("This device or browser cannot create a passkey. Open this page on a phone or computer that supports passkeys.")}</span>}
          </li>
        )}
        <li className="flex flex-col gap-2">
          <span className="label">{passkeyRequired ? t("3. Tell us it is ready") : t("2. Tell us it is ready")}</span>
          <button onClick={() => void check(true)} disabled={busy || !passkeyOk} className="btn btn-outline self-start" aria-busy={busy}>{busy ? t("Checking...") : t("Check my invitation")}</button>
        </li>
        <li className="flex flex-col gap-2">
          <span className="label">{passkeyRequired ? t("4. An admin adds you") : t("3. An admin adds you")}</span>
          <span className="hint">{t("Until then nothing is asked of you.")}</span>
        </li>
      </ol>
      <p className="hint">{t("Step {n} of {total}", { n: step, total })}</p>
      {statuses?.length === 0 && <p className="notice">{t("There is no pending invitation for {email}. If an admin just sent it, check again in a moment.", { email })}</p>}
      {/* A failed wallet is the problem to show (with Retry, above in step 1): never also say "getting ready". */}
      {wallet.phase !== "failed" && (statuses ?? []).map((s) => <p key={s.orgId} role="status" className="notice">{t(TEXT[s.stage])}</p>)}
      {checkedAt && <p className="hint" data-testid="checked-at">{t("Last checked at {time}", { time: checkedAt })}</p>}
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
    </div>
  );
}

export default function AdminInviteFlow({ email }: { email: string }) {
  return <Flow email={email} />;
}
