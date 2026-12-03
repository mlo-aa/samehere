"use client";

// The screen of "create your community", without any wallet logic: everything it shows comes in as props, so it can be tested and
// photographed on its own. Two steps for a non-technical person; blockchain, wallets and the asset live under "Advanced options".
import type { ReactNode } from "react";
import type { ChainName } from "@/chain/port";
import { useT } from "@/i18n/client";
import type { Activation } from "./createOrgFlow";

export interface NewOrgViewProps {
  name: string; onName: (v: string) => void;
  displayName: string; onDisplayName: (v: string) => void;
  chain: ChainName; onChain: (c: ChainName) => void; stellarAvailable: boolean;
  advancedOpen: boolean; onAdvancedToggle: (open: boolean) => void;
  team: "later" | "full"; onTeam: (t: "later" | "full") => void;
  others: string[]; onOther: (i: number, v: string) => void;
  mint: string; onMint: (v: string) => void;
  adminAddress: string | null;
  /** Step 2 state: `account` is a human label (an email) or null while nobody signed in. */
  account: { active: boolean; label: string | null };
  onActivate: () => void; activation: Activation;
  /** Phantom's own button; it is only ever rendered inside "Advanced options". */
  phantomSlot: ReactNode;
  problem: { kind: "name" | "wallet" | "advanced"; text: string } | null;
  busy: boolean; step: string; error: string; registeredOnChain: boolean;
  onCreate: () => void;
}

const StepTitle = ({ n, children }: { n: number; children: ReactNode }) => (
  <div className="flex items-center gap-3">
    <span className="chip tabular" aria-hidden>{n}</span>
    <h2 className="text-xl">{children}</h2>
  </div>
);

const Spinner = () => <span aria-hidden="true" className="inline-block h-4 w-4 shrink-0 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin" />;

/** Step 2 on Stellar. Every state says something: nothing is ever a button that silently does nothing. */
function Activate({ activation, onActivate }: { activation: Activation; onActivate: () => void }) {
  const t = useT();
  if (activation === "creating") return <p className="notice flex items-center gap-2" role="status"><Spinner />{t("Creating your account…")}</p>;
  if (activation === "unavailable") return <p className="notice notice-warn" role="alert">{t("Stellar accounts are not available in this app yet. Choose Solana in Advanced options.")}</p>;
  const loading = activation === "loading";
  return (
    <div className="flex flex-col gap-2">
      {activation === "failed" && <p className="notice notice-danger" role="alert">{t("We could not set up your Stellar account. Try again.")}</p>}
      <button type="button" onClick={onActivate} disabled={loading} aria-busy={loading} className="btn btn-outline inline-flex items-center gap-2 self-start">
        {loading && <Spinner />}{activation === "failed" ? t("Try again") : t("Continue with Google or email")}
      </button>
    </div>
  );
}

export default function NewOrgView(p: NewOrgViewProps) {
  const t = useT();
  const solana = p.chain === "solana";
  return (
    <div className="page page-narrow">
      <h1 className="page-title">{t("Create your community")}</h1>
      <p className="page-lead">{t("Two quick steps. You can invite the rest of the team afterwards.")}</p>

      <section aria-labelledby="step1" className="card card-pad flex flex-col gap-4">
        <StepTitle n={1}><span id="step1">{t("Create your community")}</span></StepTitle>
        <label className="flex flex-col gap-1">
          <span className="label">{t("Community name")}</span>
          <input className="input" placeholder={t("e.g. Orbit Community")} value={p.name} onChange={(e) => p.onName(e.target.value)} autoComplete="organization" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">{t("Your name")}</span>
          <input className="input" value={p.displayName} onChange={(e) => p.onDisplayName(e.target.value)} autoComplete="name" />
        </label>

        <details open={p.advancedOpen} onToggle={(e) => p.onAdvancedToggle((e.currentTarget as HTMLDetailsElement).open)} className="rounded-2xl border border-stone p-3" data-testid="advanced">
          <summary className="cursor-pointer select-none font-medium">{t("Advanced options")}</summary>
          <div className="mt-3 flex flex-col gap-4">
            <div className="flex flex-col gap-2" role="group" aria-label={t("Network")}>
              <span className="label">{t("Network")}</span>
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={p.chain === "stellar"} disabled={!p.stellarAvailable} onClick={() => p.onChain("stellar")} className={`btn btn-sm ${p.chain === "stellar" ? "btn-primary" : "btn-outline"}`}>{t("Stellar testnet")}</button>
                <button type="button" aria-pressed={solana} onClick={() => p.onChain("solana")} className={`btn btn-sm ${solana ? "btn-primary" : "btn-outline"}`}>{t("Solana devnet")}</button>
              </div>
              {p.chain === "stellar" && <p className="hint !text-sm" data-testid="stellar-hint">{t("A Stellar account needs test XLM for fees and a USDC trustline. Get both at faucet.circle.com.")}</p>}
              {!p.stellarAvailable && <p className="hint !text-sm">{t("Sign-in with Google or email is not set up on this server, so only Solana is available.")}</p>}
            </div>
            {solana && (
              <div className="flex flex-col gap-2">
                <span className="label">{t("Wallet (Phantom)")}</span>
                {p.phantomSlot}
                <label className="flex flex-col gap-1">
                  <span className="label">{t("USDC (devnet) mint")}</span>
                  <input className="input font-mono text-xs" value={p.mint} onChange={(e) => p.onMint(e.target.value)} />
                </label>
              </div>
            )}
            <div className="flex flex-col gap-2" role="group" aria-label={t("Your admins")}>
              <span className="label">{t("Your admins")}</span>
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={p.team === "later"} onClick={() => p.onTeam("later")} className={`btn btn-sm ${p.team === "later" ? "btn-primary" : "btn-outline"}`}>{t("Just me for now")}</button>
                <button type="button" aria-pressed={p.team === "full"} onClick={() => p.onTeam("full")} className={`btn btn-sm ${p.team === "full" ? "btn-primary" : "btn-outline"}`}>{t("I already have all three wallets")}</button>
              </div>
              {p.team === "full" && (
                <>
                  <input className="input font-mono text-xs" readOnly aria-label={t("Admin 1 wallet")} value={p.adminAddress ?? ""} placeholder={t("Admin 1 wallet")} />
                  {p.others.map((o, i) => (
                    <input key={i} className="input font-mono text-xs" placeholder={t("Admin {n} wallet address", { n: i + 2 })} aria-label={t("Admin {n} wallet address", { n: i + 2 })} value={o} onChange={(e) => p.onOther(i, e.target.value)} />
                  ))}
                </>
              )}
            </div>
            {p.problem?.kind === "advanced" && <p className="notice notice-warn" role="status">{p.problem.text}</p>}
          </div>
        </details>
      </section>

      <section aria-labelledby="step2" className="card card-pad flex flex-col gap-3">
        <StepTitle n={2}><span id="step2">{t("Activate the shared account")}</span></StepTitle>
        <p className="hint !text-sm">{t("It is where your community's money will live. Sign in once and we set it up for you: no extensions, no seed phrases.")}</p>
        {p.account.active ? (
          <p className="notice flex items-center gap-2" role="status"><span aria-hidden>✓</span>{p.account.label ? t("Account active: {who}", { who: p.account.label }) : t("Account active")}</p>
        ) : solana ? (
          <p className="hint !text-sm">{t("Connect your wallet in Advanced options.")}</p>
        ) : (
          <Activate activation={p.activation} onActivate={p.onActivate} />
        )}
      </section>

      {p.registeredOnChain && <p className="notice notice-warn">{t("Your account was already created. Retrying only finishes the setup.")}</p>}
      {p.step && <p className="notice motion-safe:animate-pulse" role="status">{p.step}</p>}
      {p.error && <p role="alert" className="notice notice-danger break-words">{p.error}</p>}
      <button type="button" onClick={p.onCreate} disabled={!!p.problem || p.busy} aria-busy={p.busy} className="btn btn-primary">
        {p.busy ? t("Working...") : p.registeredOnChain ? t("Retry") : t("Create community")}
      </button>
      {p.problem && p.problem.kind !== "advanced" && <p className="hint !text-sm" data-testid="missing">{p.problem.text}</p>}
    </div>
  );
}
