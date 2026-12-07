"use client";

import { paymentErrorText } from "@/chain/stellar/pollar/prepare";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getChainReader, getChainSigner } from "@/chain/registry";
import type { TreasuryRef } from "@/chain/port";
import { ApprovalStepper, Shape } from "@/components/BrandShapes";
import { useWallet } from "@/chain/stellar/pollar/PollarWallet";
import WalletPreparing from "@/components/WalletPreparing";
import { CHAIN_CONFIG } from "@/lib/chainConfig";
import type { ExpenseStatus } from "@/domain/expense";
import { formatUnits } from "@/domain/money";
import { useToast } from "@/components/ui/Toaster";
import { useLocale, useT } from "@/i18n/client";
import { formatUtc } from "@/lib/format";
import { executeOutcomes, verifyOutcome, type Outcome } from "@/lib/expenseUi";

export interface ChainView { status: "activa" | "aprobada" | "ejecutada" | "rechazada" | "fallida"; approvals: string[]; rejections: string[]; threshold: number }
interface Props {
  orgId: string; expenseId: string; status: ExpenseStatus; isAdmin: boolean; hasReceipt: boolean; decimals: number; assetCode: string;
  treasury: TreasuryRef; chainRef: string | null; chain: ChainView | null; chainMembers: string[] | null; names: Record<string, string>;
  /** Why payments are off (the team is not complete), already translated, or null when they are on. The server enforces it too. */
  paymentsOff: string | null;
  paid: { signature: string; verifiedAt: string; url: string } | null;
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const CONFIG = CHAIN_CONFIG;

function Panel(p: Props) {
  const router = useRouter();
  // The person's own wallet (Pollar): it opens after sign-in (see PollarWallet). Null until it is ready.
  const wallet = useWallet().port;
  const explorer = useMemo(() => getChainReader(p.treasury.chain, CONFIG), [p.treasury.chain]);
  const signer = useMemo(() => getChainSigner(p.treasury.chain, CONFIG), [p.treasury.chain]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const toast = useToast();
  const t = useT();
  const locale = useLocale();

  const post = async (path: string, body?: unknown) => {
    const res = await fetch(`/api/orgs/${p.orgId}/expenses/${p.expenseId}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
    const json = (await res.json()) as Record<string, unknown> & { error?: string; details?: { fundFreeUnits?: string; treasuryFreeUnits?: string; reasons?: string[] } };
    return { ok: res.ok, json };
  };
  const refreshChain = async (signature?: string) => (await post("refresh", signature ? { signature } : undefined)).json as { paid?: { paid: boolean; reason?: string }; expense?: string };

  async function run(label: string, fn: () => Promise<Outcome | Outcome[] | void>) {
    setBusy(label); setError(""); setNote("");
    try {
      const out = await fn();
      for (const o of out ? [out].flat() : []) toast[o.kind](t(o.message)); // errors stay inline, below; toasts are for successes and info
    } catch (e) { const m = (e as Error).message; const known = paymentErrorText(m); setError(known ? t(known) : m); } finally { setBusy(""); setNote(""); router.refresh(); } // progress notes only live while the action runs
  }

  // While the request is waiting on the chain, check it every ~10 s (other admins may have voted).
  useEffect(() => {
    if (p.status !== "propuesto" && p.status !== "aprobado") return;
    let stopped = false;
    const tick = async () => {
      if (stopped || document.visibilityState !== "visible") return;
      const r = await fetch(`/api/orgs/${p.orgId}/expenses/${p.expenseId}/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((x) => x.json()).catch(() => null) as { expense?: string } | null;
      if (!stopped && r?.expense && r.expense !== p.status) router.refresh();
      else if (!stopped) router.refresh();
    };
    const id = setInterval(tick, 10_000);
    return () => { stopped = true; clearInterval(id); };
  }, [p.status, p.orgId, p.expenseId, router]);

  const isMember = !!(wallet && p.chainMembers?.includes(wallet.address));
  const voted = !!(wallet && p.chain && (p.chain.approvals.includes(wallet.address) || p.chain.rejections.includes(wallet.address)));
  const canVote = !p.paymentsOff && isMember && !voted && p.chain?.status === "activa";
  const canExecute = !p.paymentsOff && isMember && p.chain?.status === "aprobada";
  const ref = p.chainRef ? { chainRef: p.chainRef } : null;

  // Executes an approved payment and has the server verify it. Shared by the "Execute" button and by the approval that reaches the threshold.
  const executeNow = async (): Promise<Outcome[]> => {
    if (!wallet || !ref) return [];
    setNote(t("Signing with your wallet: executing the payment..."));
    const { signature } = await signer.execute(p.treasury, ref, wallet);
    setNote(t("Executed. Verifying the payment on the chain..."));
    const r = await refreshChain(signature);
    if (r.paid && r.paid.paid === false) throw new Error(t("Executed on the chain, but it is NOT marked as paid: {reason}", { reason: t(r.paid.reason ?? "") }));
    return executeOutcomes(r.paid); // executed for sure; "verified" only if the server said paid === true
  };
  // Whoever proposes also votes yes (the contract does not count the proposer by itself, so the app sends the approval right after the proposal is
  // registered). When that vote already reaches the threshold (1 of 1), the payment is executed in the same action.
  const propose = () => run("propose", async () => {
    if (!wallet) return;
    const prep = await post("propose/prepare");
    if (!prep.ok) {
      const d = prep.json.details;
      const fmt = (u?: string) => (u ? ` (${t("free after this request: {amount}", { amount: `${formatUnits(u, p.decimals)} ${p.assetCode}` })})` : "");
      throw new Error(`${t(String(prep.json.error))}${d?.reasons?.includes("fund") ? fmt(d.fundFreeUnits) : fmt(d?.treasuryFreeUnits)}`);
    }
    setNote(t("Signing with your wallet: creating the payment proposal..."));
    const created = await signer.createPaymentProposal(p.treasury, prep.json.request as never, wallet);
    setNote(t("Checking on the chain that the proposal pays exactly what was requested..."));
    const reg = await post("propose/register", { chainRef: created.chainRef });
    if (!reg.ok) throw new Error(`${t(reg.json.error ?? "Could not register the proposal")} (${t("it exists on the chain as #{ref}; do not approve it", { ref: created.chainRef })})`);
    setNote(t("Signing with your wallet: approving your own proposal..."));
    try { await signer.approve(p.treasury, { chainRef: created.chainRef }, wallet); } catch { await refreshChain(); return { kind: "info", message: "Proposal created, but your approval was not sent. Approve it below." }; }
    await refreshChain();
    if (p.treasury.threshold <= 1) { const done = await signer.execute(p.treasury, { chainRef: created.chainRef }, wallet); setNote(t("Executed. Verifying the payment on the chain...")); const r = await refreshChain(done.signature); return executeOutcomes(r.paid); }
    return { kind: "success", message: "Proposal created and approved" };
  });
  const vote = (kind: "approve" | "reject") => run(kind, async () => {
    if (!wallet || !ref) return;
    const reaches = kind === "approve" && !!p.chain && p.chain.approvals.length + 1 >= p.chain.threshold; // this vote is the last one needed
    setNote(t("Signing with your wallet..."));
    await signer[kind](p.treasury, ref, wallet);
    await refreshChain();
    if (reaches) return executeNow(); // the last approval pays in the same action
    return { kind: "success", message: kind === "approve" ? "Approval sent" : "Rejection sent" };
  });
  const execute = () => run("execute", executeNow);
  const verify = () => run("verify", async () => {
    const r = await refreshChain();
    if (r.paid && r.paid.paid === false) throw new Error(t("Not marked as paid: {reason}", { reason: t(r.paid.reason ?? "") }));
    return verifyOutcome(r.paid);
  });
  const decline = () => run("decline", async () => {
    const r = await post("decline");
    if (!r.ok) throw new Error(t(r.json.error ?? "Could not decline"));
    return { kind: "success", message: "Request declined" };
  });

  return (
    <section className="card card-pad flex flex-col gap-4 text-sm">
      <div className="label">{t("Approvals")}</div>

      {p.status === "pagado" && p.paid && (
        <div className="flex flex-col gap-1 rounded-2xl bg-ink p-4 text-white">
          <b className="inline-flex items-center gap-2"><Shape width={18} fill="#fff" />{t("Paid · verified on-chain")}</b>
          <span>{t("Verified")} {formatUtc(p.paid.verifiedAt, locale)}</span>
          <a href={p.paid.url} target="_blank" rel="noreferrer" className="break-all underline underline-offset-4">{t("{sig} on the explorer", { sig: short(p.paid.signature) })}</a>
        </div>
      )}
      {p.status === "rechazado" && <p className="notice !bg-stone">{t("This request was rejected. No payment will be made.")}</p>}

      {p.status === "solicitado" && (
        <div className="flex flex-col gap-2">
          {!p.hasReceipt && <p className="notice notice-warn">{t("The receipt is not attached yet, so a payment cannot be proposed.")}</p>}
          {p.isAdmin ? (
            <>
              {p.paymentsOff && <p role="status" className="notice notice-warn">{p.paymentsOff}</p>}
              <p className="hint !text-sm">{t("An administrator proposes the payment. Then the admins approve it on the chain.")}</p>
              <div className="flex flex-wrap gap-3">
                <button onClick={propose} disabled={!wallet || !p.hasReceipt || !!busy || !!p.paymentsOff} className="btn btn-primary" aria-busy={busy === "propose"}>{busy === "propose" ? t("Working...") : t("Propose the payment")}</button>
                <button onClick={decline} disabled={!!busy} className="btn btn-outline">{t("Decline")}</button>
              </div>
            </>
          ) : <p className="hint !text-sm">{t("Waiting for an administrator to review this request.")}</p>}
        </div>
      )}

      {p.chainRef && (
        <div className="notice flex flex-col gap-1 !text-xs">
          <div><b>{t("On-chain proposal #{ref}", { ref: p.chainRef })}</b></div>
          <div className="break-all">{t("Multisig")} <span className="font-mono">{p.treasury.multisigRef}</span></div>
          <a className="link" href={explorer.explorerUrl("address", p.treasury.multisigRef)} target="_blank" rel="noreferrer">{t("View the multisig on the explorer")}</a>
        </div>
      )}

      {p.chain && p.chainMembers && (
        <>
          <div className="tabular text-lg font-semibold tracking-tight">{t("{n} of {total} approvals", { n: p.chain.approvals.length, total: p.chain.threshold })}{p.chain.status === "rechazada" ? ` · ${t("rejected")}` : ""}</div>
          <ApprovalStepper total={p.chainMembers.length} approved={p.chain.approvals.length} executed={p.chain.status === "ejecutada"} label={t("{n} of {total} approvals", { n: p.chain.approvals.length, total: p.chainMembers.length }) + (p.chain.status === "ejecutada" ? `, ${t("executed")}` : "")} />
          <ul className="flex flex-col gap-2">
            {p.chainMembers.map((m) => {
              const a = p.chain!.approvals.includes(m), r = p.chain!.rejections.includes(m);
              return (
                <li key={m} className="flex items-center justify-between gap-2 rounded-2xl bg-off px-3 py-2">
                  <span>{p.names[m] ?? short(m)}{wallet?.address === m ? ` (${t("you")})` : ""}</span>
                  <span className={`chip ${a ? "!bg-ink !text-white" : r ? "!bg-stone" : ""}`}>{a ? t("Voted yes") : r ? t("Voted no") : t("Waiting")}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {(p.status === "propuesto" || p.status === "aprobado") && (
        <div className="flex flex-col gap-2">
          {p.paymentsOff && <p role="status" className="notice notice-warn">{p.paymentsOff}</p>}
          <WalletPreparing />
          {wallet && <p className="hint !text-sm">{t("Signing with your wallet:")} <span className="font-mono">{short(wallet.address)}</span></p>}
          {wallet && p.chainMembers && !isMember && <p className="hint !text-sm">{t("Your wallet is not an admin of the shared account, so it cannot vote.")}</p>}
          <div className="flex flex-wrap gap-3">
            {p.chain?.status === "activa" && (
              <>
                <button onClick={() => vote("approve")} disabled={!canVote || !!busy} className="btn btn-primary" aria-busy={busy === "approve"}>{busy === "approve" ? t("Working...") : t("Approve")}</button>
                <button onClick={() => vote("reject")} disabled={!canVote || !!busy} className="btn btn-outline" aria-busy={busy === "reject"}>{busy === "reject" ? t("Working...") : t("Reject")}</button>
              </>
            )}
            {p.chain?.status === "aprobada" && (
              <button onClick={execute} disabled={!canExecute || !!busy} className="btn btn-ocean" aria-busy={busy === "execute"}>{busy === "execute" ? t("Working...") : t("Execute the payment")}</button>
            )}
            {p.chain?.status === "ejecutada" && <button onClick={verify} disabled={!!busy} className="btn btn-outline" aria-busy={busy === "verify"}>{busy === "verify" ? t("Verifying...") : t("Verify the payment")}</button>}
          </div>
          {p.chain?.status === "aprobada" && <p className="hint !text-sm">{t("Approved by {n} admins. Any multisig member can execute it. It only counts as paid after the server verifies it on the chain.", { n: p.chain.threshold })}</p>}
          {p.chain?.status === "ejecutada" && <p className="hint !text-sm">{t("Executed on the chain. It will show as paid only after the server verifies the transaction.")}</p>}
        </div>
      )}
      {note && <p role="status" className="notice motion-safe:animate-pulse">{note}</p>}
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
    </section>
  );
}

export default function ExpenseActions(props: Props) {
  return <Panel {...props} />;
}
