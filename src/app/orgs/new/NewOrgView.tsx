"use client";

// The screen of "create your community", without any wallet logic: everything it shows comes in as props, so it can be tested and
// photographed on its own. Step 1: names and team. Step 2: the shared account, created with the person's own wallet.
import type { ReactNode } from "react";
import { useT } from "@/i18n/client";
import { MAX_ADMINS } from "./createOrgFlow";

export interface NewOrgViewProps {
  name: string; onName: (v: string) => void;
  displayName: string; onDisplayName: (v: string) => void;
  admins: number; onAdmins: (n: number) => void;
  threshold: number; onThreshold: (n: number) => void;
  /** Step 2: the wallet status line (<WalletPreparing/>), and the address once ready. */
  walletSlot: ReactNode; walletAddress: string | null;
  problem: { kind: "name" | "wallet" | "team"; text: string } | null;
  busy: boolean; step: string; error: string; registeredOnChain: boolean;
  onCreate: () => void;
}

const StepTitle = ({ n, children }: { n: number; children: ReactNode }) => (
  <div className="flex items-center gap-3">
    <span className="chip tabular" aria-hidden>{n}</span>
    <h2 className="text-xl">{children}</h2>
  </div>
);

export default function NewOrgView(p: NewOrgViewProps) {
  const t = useT();
  return (
    <div className="page page-narrow">
      <h1 className="page-title">{t("Create your community")}</h1>
      <p className="page-lead">{t("Two quick steps. You can invite the rest of the team afterwards.")}</p>

      <section aria-labelledby="step1" className="card card-pad flex flex-col gap-4">
        <StepTitle n={1}><span id="step1">{t("Your community")}</span></StepTitle>
        <label className="flex flex-col gap-1">
          <span className="label">{t("Community name")}</span>
          <input className="input" placeholder={t("e.g. Orbit Community")} value={p.name} onChange={(e) => p.onName(e.target.value)} autoComplete="organization" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">{t("Your name")}</span>
          <input className="input" value={p.displayName} onChange={(e) => p.onDisplayName(e.target.value)} autoComplete="name" />
        </label>
        <fieldset className="flex flex-col gap-2">
          <legend className="label">{t("Who approves payments")}</legend>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="hint !text-sm">{t("Admins")}</span>
              <input className="input tabular" type="number" inputMode="numeric" min={1} max={MAX_ADMINS} value={p.admins} onChange={(e) => p.onAdmins(Number(e.target.value))} aria-label={t("Admins")} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="hint !text-sm">{t("Approvals needed")}</span>
              <input className="input tabular" type="number" inputMode="numeric" min={1} max={p.admins} value={p.threshold} onChange={(e) => p.onThreshold(Number(e.target.value))} aria-label={t("Approvals needed")} />
            </label>
          </div>
          <p className="hint !text-sm" data-testid="team-summary">{t("{need} of {total} admins must approve each payment. You start alone and invite the others by email; payments turn on when the team is complete.", { need: p.threshold, total: p.admins })}</p>
          {p.problem?.kind === "team" && <p className="notice notice-warn" role="status">{p.problem.text}</p>}
        </fieldset>
      </section>

      <section aria-labelledby="step2" className="card card-pad flex flex-col gap-3">
        <StepTitle n={2}><span id="step2">{t("Your shared account")}</span></StepTitle>
        <p className="hint !text-sm">{t("It is where your community's money will live. Your wallet opens by itself with your samehere account: nothing to install and no seed phrase.")}</p>
        {p.walletSlot}
        {p.walletAddress && <p className="notice flex items-center gap-2 break-all" role="status"><span aria-hidden>✓</span><span>{t("Wallet ready")} <span className="font-mono text-xs">{p.walletAddress}</span></span></p>}
      </section>

      {p.registeredOnChain && <p className="notice notice-warn">{t("Your account was already created. Retrying only finishes the setup.")}</p>}
      {p.step && <p className="notice motion-safe:animate-pulse" role="status">{p.step}</p>}
      {p.error && <p role="alert" className="notice notice-danger break-words">{p.error}</p>}
      <button type="button" onClick={p.onCreate} disabled={!!p.problem || p.busy} aria-busy={p.busy} className="btn btn-primary">
        {p.busy ? t("Working...") : p.registeredOnChain ? t("Retry") : t("Create community")}
      </button>
      {p.problem && p.problem.kind !== "team" && <p className="hint !text-sm" data-testid="missing">{p.problem.text}</p>}
    </div>
  );
}
