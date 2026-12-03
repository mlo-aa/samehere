"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PollarActivate from "@/components/PollarActivate";
import { activationOf } from "@/app/orgs/new/createOrgFlow";
import { PollarWalletProvider, pollarConfigured, usePollarWallet } from "@/chain/solana/pollarWallet";
import PendingInviteNotice from "@/components/PendingInviteNotice";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";

type Stage = "needs_wallet" | "waiting_for_admin" | "wallet_service_unavailable" | "chain_unavailable" | "active";
interface Status { orgId: string; chain?: "solana" | "stellar"; stage: Stage; wallet?: string }

const TEXT: Record<Stage, string> = {
  needs_wallet: "Create your wallet with this email. It takes a minute and needs no extension or seed phrase.",
  waiting_for_admin: "Your wallet is ready. An admin now has to add you to the shared account. This page updates by itself.",
  wallet_service_unavailable: "The wallet service is not available right now. Try again in a moment.",
  chain_unavailable: "We could not read the shared account right now. Try again in a moment.",
  active: "You are an admin now.",
};

/** A Solana-only session (or a Stellar account still being set up) can get its Stellar wallet here, with the same states as everywhere. */
function StellarSetup({ pollar }: { pollar: ReturnType<typeof usePollarWallet> }) {
  const t = useT();
  return <PollarActivate activation={activationOf({ ready: pollar.ready, stellarStatus: pollar.stellarStatus })} reason={pollar.stellarReason} onActivate={pollar.createStellarWallet} idleLabel={t("Create my Stellar account")} />;
}

function Flow({ email }: { email: string }) {
  const router = useRouter();
  const toast = useToast();
  const t = useT();
  const pollar = usePollarWallet();
  const [statuses, setStatuses] = useState<Status[] | null>(null);
  const [needsLink, setNeedsLink] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin-invites/mine", { method: "POST" });
      const body = (await res.json()) as { statuses?: Status[]; error?: string };
      if (res.status === 403) { setNeedsLink(true); return; }
      if (!res.ok) throw new Error(t(body.error ?? "Could not check your invitation"));
      setNeedsLink(false);
      setStatuses(body.statuses ?? []);
      const done = body.statuses?.find((s) => s.stage === "active");
      if (done) { toast.success(t("You are an admin now")); router.push(`/orgs/${done.orgId}`); }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [router, toast, t]);

  useEffect(() => {
    const t = setTimeout(() => void check(), 0); // first read, outside the effect body
    return () => clearTimeout(t);
  }, [check]);
  // While waiting for an admin to add us, look again every ~10 s (only while the tab is visible).
  useEffect(() => {
    if (!statuses?.some((s) => s.stage === "waiting_for_admin")) return;
    const id = setInterval(() => { if (document.visibilityState === "visible") void check(); }, 10_000);
    return () => clearInterval(id);
  }, [statuses, check]);

  // A Pollar session for ANOTHER email would create a wallet that the invitation can never use: say so instead of waiting forever.
  // Only an invitation to a Stellar organization needs a Stellar account: a Solana invitation never asks for one.
  const needsStellar = !!statuses?.some((s) => s.chain === "stellar" && s.stage !== "active");
  const wrongEmail = !!pollar.email && !!email && pollar.email !== email.trim().toLowerCase();
  const step = !pollar.signedIn ? 1 : statuses?.some((s) => s.stage === "waiting_for_admin") ? 3 : 2;
  return (
    <div className="page page-narrow">
      <h1 className="page-title">{t("Set up your admin wallet")}</h1>
      <p className="page-lead">{t("An admin invited {email}. You sign in with that email, we create your wallet, and they add it to the shared account.", { email })}</p>
      {needsLink && <PendingInviteNotice email={email} />}
      <ol className="card card-pad flex flex-col gap-4 text-sm">
        <li className="flex flex-col gap-2">
          <span className="label">{t("1. Create your wallet")}</span>
          {wrongEmail && (
            <div role="alert" className="notice notice-warn flex flex-col gap-2">
              <span>{t("You are signed in to the wallet service as {pollarEmail}, but the invitation is for {email}. A wallet created with another email cannot be used for this invitation.", { pollarEmail: pollar.email ?? "", email })}</span>
              <button onClick={pollar.logout} className="btn btn-outline btn-sm self-start">{t("Sign out of the wallet service")}</button>
            </div>
          )}
          {pollar.signedIn && (pollar.address || pollar.stellarAddress) && !wrongEmail ? (
            <span className="flex flex-col gap-1">
              {pollar.address && <span>{t("Wallet ready:")} <span className="break-all font-mono text-xs">{pollar.address}</span> <span className="chip">Solana</span></span>}
              {pollar.stellarAddress && <span>{t("Wallet ready:")} <span className="break-all font-mono text-xs">{pollar.stellarAddress}</span> <span className="chip">Stellar</span></span>}
              {pollar.signedIn && !pollar.stellarAddress && needsStellar && <StellarSetup pollar={pollar} />}
            </span>
          ) : (
            <>
              <span>{t("Sign in with {email}. Use the same email as this invitation.", { email })}</span>
              <PollarActivate activation={activationOf({ ready: pollar.ready, stellarStatus: pollar.stellarStatus, configError: pollar.configError })} reason={pollar.stellarReason} onActivate={pollar.signedIn ? pollar.createStellarWallet : pollar.openLogin} onRetryConfig={pollar.retryConfig} idleLabel={t("Create my wallet")} />
            </>
          )}
        </li>
        <li className="flex flex-col gap-2">
          <span className="label">{t("2. Tell us it is ready")}</span>
          <button onClick={() => void check()} disabled={busy} className="btn btn-outline self-start" aria-busy={busy}>{busy ? t("Checking...") : t("Check my invitation")}</button>
        </li>
        <li className="flex flex-col gap-2">
          <span className="label">{t("3. An admin adds you")}</span>
          <span className="hint">{t("Until then nothing is asked of you.")}</span>
        </li>
      </ol>
      <p className="hint">{t("Step {n} of {total}", { n: step, total: 3 })}</p>
      {statuses?.length === 0 && <p className="notice">{t("There is no pending invitation for {email}. If an admin just sent it, check again in a moment.", { email })}</p>}
      {(statuses ?? []).map((s) => <p key={s.orgId} role="status" className="notice">{t(TEXT[s.stage])}</p>)}
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
      <p className="hint">{t("Prefer Phantom? Ask an admin to add your Phantom address instead, then use")} <Link className="link" href="/orgs/join">{t("Join as admin")}</Link>.</p>
    </div>
  );
}

function NotConfigured() {
  const t = useT();
  return (
    <div className="page page-narrow">
      <h1 className="page-title">{t("Set up your admin wallet")}</h1>
      <p className="notice notice-warn">{t("Email wallets are not set up on this server yet. Use Phantom instead:")} <Link className="link" href="/orgs/join">{t("Join as admin")}</Link>.</p>
    </div>
  );
}

export default function AdminInviteFlow({ email }: { email: string }) {
  if (!pollarConfigured) return <NotConfigured />;
  return <PollarWalletProvider><Flow email={email} /></PollarWalletProvider>;
}
