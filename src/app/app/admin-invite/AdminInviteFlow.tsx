"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@/chain/stellar/pollar/PollarWallet";
import WalletPreparing from "@/components/WalletPreparing";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";

type Stage = "needs_wallet" | "waiting_for_admin" | "chain_unavailable" | "active";
interface Status { orgId: string; chain?: "solana" | "stellar"; stage: Stage; wallet?: string }

const TEXT: Record<Stage, string> = {
  needs_wallet: "Your wallet is not open yet. Open it with the email code; this page updates when it is ready.",
  waiting_for_admin: "Your wallet is ready. An admin now has to add you to the shared account. This page updates by itself.",
  chain_unavailable: "We could not read the shared account right now. Try again in a moment.",
  active: "You are an admin now.",
};

function Flow({ email, orgId }: { email: string; orgId?: string }) {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const wallet = useWallet();
  const [statuses, setStatuses] = useState<Status[] | null>(null);
  const [needsLink, setNeedsLink] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  const check = useCallback(async (manual = false) => {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin-invites/mine", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId }) });
      const body = (await res.json()) as { statuses?: Status[]; error?: string };
      if (res.status === 403) { setNeedsLink(true); return; }
      if (!res.ok) throw new Error(t(body.error ?? "Could not check your invitation"));
      setNeedsLink(false);
      setStatuses(body.statuses ?? []);
      setCheckedAt(new Date().toLocaleTimeString());
      if (manual && !body.statuses?.some((s) => s.stage === "active")) toast.success(t("Checked. Nothing new yet."));
      const done = body.statuses?.find((s) => s.stage === "active" && (!orgId || s.orgId === orgId)); // the organization of THIS invitation, never an older one
      if (done) { toast.success(t("You are an admin now")); router.refresh(); /* the "invited to be an admin" banner lives in the layout */ router.push(`/orgs/${done.orgId}`); }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [router, toast, t, orgId]);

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

  const total = 3;
  const step = wallet.phase !== "ready" ? 1 : statuses?.some((s) => s.stage === "waiting_for_admin") ? total : total - 1;
  return (
    <div className="page page-narrow">
      <h1 className="page-title">{t("Set up your admin wallet")}</h1>
      <p className="page-lead">{t("An admin invited {email} to join the shared account. You open your wallet with an email code sent to that address, and they add it to the shared account.", { email })}</p>
      {wallet.phase === "failed" && <WalletPreparing />}
      {needsLink && <p role="alert" className="notice notice-warn">{t("Open the invitation link an admin shared with you (or type its code at /invite) to continue.")}</p>}
      <ol className="card card-pad flex flex-col gap-4 text-sm">
        <li className="flex flex-col gap-2">
          <span className="label">{t("1. Open your wallet")}</span>
          <WalletPreparing />
          {wallet.address && wallet.phase === "ready" && <span>{t("Wallet ready:")} <span className="break-all font-mono text-xs">{wallet.address}</span></span>}
        </li>
        <li className="flex flex-col gap-2">
          <span className="label">{t("2. Tell us it is ready")}</span>
          <button onClick={() => void check(true)} disabled={busy} className="btn btn-outline self-start" aria-busy={busy}>{busy ? t("Checking...") : t("Check my invitation")}</button>
        </li>
        <li className="flex flex-col gap-2">
          <span className="label">{t("3. An admin adds you")}</span>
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

export default function AdminInviteFlow({ email, orgId }: { email: string; orgId?: string }) {
  return <Flow email={email} orgId={orgId} />;
}
