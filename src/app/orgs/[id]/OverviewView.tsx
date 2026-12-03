import Link from "next/link";
import type { ReactNode } from "react";
import { StatusChip } from "@/components/BrandShapes";
import EmptyState from "@/components/EmptyState";
import OrgAvatar from "@/components/OrgAvatar";
import type { ExpenseStatus } from "@/domain/expense";
import type { T } from "@/i18n";

export interface AttentionItem { key: string; to: string; title: string; meta: string; cta: string; status: ExpenseStatus; statusLabel: string }
export interface OverviewData {
  id: string; orgName: string; logoUrl?: string | null; description?: string | null; assetCode: string; role: string; isAdmin: boolean; seesAll: boolean; canRequest: boolean;
  multisigUrl: string; vaultUrl: string; vaultAddress: string;
  chain: { threshold: number; members: { wallet: string; name?: string }[] } | null;
  verifiedAdmin: boolean; waitingOnMe: number | null;
  money: { free: string; reserved: string; paid: string; received: string; unassigned: string; hasUnassigned: boolean };
  counts: Record<ExpenseStatus, number>; fresh: boolean;
  attention: AttentionItem[]; events: { id: string; label: string; when: string }[];
}

/** The organization dashboard: presentation only. The page prepares every figure and label; this lays them out. */
export default function OverviewView({ view: v, t, banner }: { view: OverviewData; t: T; banner?: ReactNode }) {
  // Balance cards: glass with a different wash each, a big number and the asset as a chip.
  const stat = (label: string, value: string, tone = "", hint = "") => (
    <div className={`card card-pad tex flex flex-col gap-2 ${tone}`}>
      <div className="label">{label}</div>
      {/* One line, always: the size follows the card's width and the length of the figure ("10 USDC" is big, "1,234,567.89 USDC" shrinks). */}
      <div className="stat-fit"><div className="tabular font-heading font-semibold tracking-[-0.04em]" style={{ fontSize: `min(3rem, calc(100cqi / ${Math.max(5, value.length) * 0.56}))` }}>{value}</div></div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
  const roleName = v.role === "admin" ? t("Admin") : v.role === "solicitante" ? t("Requester") : t("Reader");
  return (
    <div className="page page-fill stagger">
      <div className="card card-hero tex relative overflow-hidden p-6 sm:p-8">
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="label">{v.assetCode}</div>
            <div className="flex items-center gap-3">
              <OrgAvatar name={v.orgName} src={v.logoUrl} size="lg" />
              <h1 className="page-title min-w-0 break-words">{v.orgName}</h1>
            </div>
            {v.description && <p className="max-w-xl text-ink-500">{v.description}</p>}
            <div className="mt-1 flex flex-wrap gap-2 text-sm">
              <span className="chip">{t("Approvals needed")}: <b className="tabular">{v.chain ? t("{n} of {total}", { n: v.chain.threshold, total: v.chain.members.length }) : t("unavailable")}</b></span>
              <span className="chip">{t("Your role")}: {roleName}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {v.canRequest && <Link href={`/orgs/${v.id}/expenses#new-request`} className="btn btn-primary">{t("New request")}</Link>}
            <Link href={`/orgs/${v.id}/incomes`} className="btn btn-outline">{t("Incomes and funds")}</Link>
          </div>
        </div>
      </div>
      {banner}
      <p className="page-help -mt-2">{t("The overview: what the organization has, what is waiting for a decision, and what just happened.")}</p>

      {v.seesAll ? (
        <section aria-label={t("Balance")} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {stat(t("Free to request"), v.money.free, "card-tint glass-aurora", t("Assigned to funds, not paid or reserved."))}
          {stat(t("Reserved by requests"), v.money.reserved, "glass-lilac", t("Open requests hold this money."))}
          {stat(t("Paid"), v.money.paid, "glass-mint", t("Only payments verified on-chain."))}
          {stat(t("Received"), v.money.received, "glass-blue", v.money.hasUnassigned ? t("{amount} still unassigned.", { amount: v.money.unassigned }) : t("Everything is assigned to a fund."))}
        </section>
      ) : (
        <p className="notice">{t("Balances are shown to administrators and readers. Here you see your own requests.")}</p>
      )}

      {v.fresh && v.isAdmin && (
        <section className="card card-pad card-tint flex flex-col gap-3">
          <h2 className="text-xl font-semibold tracking-tight">{t("Getting started")}</h2>
          <ol className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {[t("Deposit test tokens to the vault address shown below."), t("Create a fund for what the money is for."), t("Assign the deposit to the fund."), t("Create the first request with its receipt.")].map((s, i) => (
              <li key={s} className="flex gap-3 rounded-2xl bg-white/80 p-3"><span className="tabular grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-xs text-white">{i + 1}</span><span>{s}</span></li>
            ))}
          </ol>
        </section>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <section className="card card-pad flex flex-col gap-3 xl:col-span-2" aria-labelledby="attn">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="attn" className="text-xl font-semibold tracking-tight">{v.seesAll ? t("Needs attention") : t("Your open requests")}</h2>
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="chip">{t("To review")}: <b className="tabular">{v.counts.solicitado}</b></span>
              <span className="chip">{t("Waiting for approvals")}: <b className="tabular">{v.counts.propuesto}</b></span>
              <span className="chip">{t("Ready to execute")}: <b className="tabular">{v.counts.aprobado}</b></span>
            </div>
          </div>
          {v.verifiedAdmin && v.waitingOnMe !== null && <p className="hint">{v.waitingOnMe > 0 ? t("{n} proposals wait for your approval.", { n: v.waitingOnMe }) : t("No proposal waits for your approval.")}</p>}
          {v.isAdmin && v.counts.propuesto > 0 && v.waitingOnMe === null && <p className="hint">{t("Your approvals could not be checked on-chain right now.")}</p>}
          {v.money.hasUnassigned && v.isAdmin && (
            <Link href={`/orgs/${v.id}/incomes`} className="card-link rounded-2xl border border-sky bg-sky-100 p-3 text-sm"><b>{v.money.unassigned}</b> {t("arrived and waits for a fund.")} <span className="link">{t("Assign it")}</span></Link>
          )}
          {v.attention.length === 0 ? (
            <EmptyState title={t("Nothing needs attention")}>{t("When a request needs a review, an approval or an execution, it appears here with a button.")}</EmptyState>
          ) : (
            <ul className="flex flex-col gap-2">
              {v.attention.map((a) => (
                <li key={a.key}>
                  <Link href={a.to} className="card-link flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone bg-white p-3">
                    <span className="min-w-0"><span className="block truncate font-medium">{a.title}</span><span className="hint tabular">{a.meta}</span></span>
                    <span className="flex items-center gap-3"><StatusChip status={a.status} label={a.statusLabel} /><span className="btn btn-outline btn-sm">{a.cta}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card card-pad flex flex-col gap-3" aria-labelledby="recent">
          <h2 id="recent" className="text-xl font-semibold tracking-tight">{t("Recent activity")}</h2>
          {v.events.length === 0 ? <p className="hint">{t("Nothing has happened yet.")}</p> : (
            <ol className="flex flex-col gap-3 text-sm">
              {v.events.map((e) => (
                <li key={e.id} className="flex gap-3"><span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-ocean-400" /><span><span className="block">{e.label}</span><span className="hint">{e.when}</span></span></li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card card-pad flex flex-col gap-3 text-sm">
          <div className="label">{t("Shared account")}</div>
          <a className="link break-all" href={v.multisigUrl} target="_blank" rel="noreferrer">{t("Multisig on the explorer")}</a>
          <a className="link break-all" href={v.vaultUrl} target="_blank" rel="noreferrer">{t("Deposit address (vault) on the explorer")}</a>
          <div className="break-all rounded-2xl bg-off p-3 font-mono text-xs text-ink-500">{v.vaultAddress}</div>
        </section>
        <section className="card card-pad flex flex-col gap-3 text-sm">
          <div className="label">{t("Members read from the chain")}</div>
          {v.chain ? (
            <ul className="flex flex-col gap-2">
              {v.chain.members.map((m) => (
                <li key={m.wallet} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-off px-3 py-2"><span className="break-all font-mono text-xs">{m.wallet}</span>{m.name && <span className="chip">{m.name}</span>}</li>
              ))}
            </ul>
          ) : <p className="notice notice-warn">{t("Could not read the multisig right now.")}</p>}
          <p className={`notice ${v.verifiedAdmin ? "!bg-ink !text-white" : ""}`}>{v.verifiedAdmin ? t("Admin verified: the wallet is one of the multisig's on-chain members.") : t("Admin status is checked against the multisig on-chain.")}</p>
        </section>
      </div>
    </div>
  );
}
