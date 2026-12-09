"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getChainSigner } from "@/chain/registry";
import type { TreasuryRef } from "@/chain/port";
import { CHAIN_CONFIG } from "@/lib/chainConfig";
import { useWallet } from "@/chain/stellar/pollar/PollarWallet";
import { useToast } from "@/components/ui/Toaster";
import { useT } from "@/i18n/client";
import InviteLinkCard, { type InviteLinkInfo } from "@/components/InviteLinkCard";
import { TEAM_REFRESH } from "./teamEvents";

interface Person { wallet: string; name: string | null }
interface Proposal { id: string; kind: "replace" | "upgrade"; status: "activa" | "aprobada" | "ejecutada" | "rechazada" | "fallida"; approvals: string[]; rejections: string[]; old?: Person; to?: Person; wasmHash?: string; stale: boolean; /** a replacement of an incomplete team: cannot be approved or applied */ blocked?: boolean }
interface Control {
  version: number; now?: number; declared?: { threshold: number; members: number }; threshold?: number; owner?: Person | null; members?: Person[]; proposals?: Proposal[];
  recovery?: { admins: Person[]; threshold: number; readyAt: number } | null; candidates?: Person[];
}
const short = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;
const who = (p: Person | undefined) => (p ? p.name ?? short(p.wallet) : "");

/** Changing the team of a shared account made with contract v2: replace an admin (by the team's approvals) and, as a last resort, the owner's emergency recovery. */
export default function TeamRotation({ orgId, treasury }: { orgId: string; treasury: TreasuryRef }) {
  const t = useT();
  const toast = useToast();
  const cw = useWallet();
  const wallet = cw.port;
  const signer = useMemo(() => getChainSigner(treasury.chain, CHAIN_CONFIG), [treasury.chain]);
  const [ctl, setCtl] = useState<Control | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [shown, setShown] = useState<InviteLinkInfo | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  const load = useCallback(async () => {
    const res = await fetch(`/api/orgs/${orgId}/team/control`, { method: "POST" });
    const body = (await res.json()) as Control & { error?: string };
    if (!res.ok) throw new Error(t(body.error ?? "Could not read the team"));
    setCtl(body);
  }, [orgId, t]);
  useEffect(() => {
    const first = setTimeout(() => { load().catch((e) => setError((e as Error).message)); }, 0);
    const again = setInterval(() => { if (document.visibilityState === "visible") load().catch(() => undefined); }, 20_000);
    return () => { clearTimeout(first); clearInterval(again); };
  }, [load]);

  const tell = () => window.dispatchEvent(new Event(TEAM_REFRESH)); // the invitations list above looks again
  async function act(key: string, fn: () => Promise<void>, done: string) {
    setBusy(key); setError("");
    try { await fn(); toast.success(done); await load(); tell(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }
  const needWallet = () => { if (!wallet) throw new Error(t("Your wallet is not ready yet.")); return wallet; };

  if (!ctl) return error ? <p role="alert" className="notice notice-danger break-words">{error}</p> : null;
  if (ctl.version < 2) {
    return (
      <section id="rotation" className="card card-pad flex flex-col gap-2">
        <div className="label">{t("Change the team")}</div>
        <p role="status" className="notice notice-warn">{t("This shared account was created with the first contract version, so its admins cannot be changed. Create a new shared account to be able to replace admins.")}</p>
      </section>
    );
  }

  const me = wallet?.address ?? "";
  const members = ctl.members ?? [];
  const isMember = members.some((m) => m.wallet === me);
  const isOwner = ctl.owner?.wallet === me;
  const proposals = (ctl.proposals ?? []).filter((p) => p.kind === "replace");
  const openFor = (w: string) => proposals.some((p) => p.old?.wallet === w && (p.status === "activa" || p.status === "aprobada") && !p.stale);
  const need = ctl.threshold ?? 2;
  // A replacement is for a complete team: until every declared seat is filled, people are added from "Admins of the shared account".
  const complete = members.length >= (ctl.declared?.members ?? 3);

  const replace = (old: string) => act(`replace:${old}`, async () => {
    const res = await fetch(`/api/orgs/${orgId}/admins`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ replaces: old }) });
    const json = (await res.json().catch(() => ({}))) as { error?: string; link?: string; code?: string; org?: string; expiresAt?: string };
    if (!res.ok) throw new Error(t(json.error ?? "Something went wrong."));
    if (json.link) setShown({ link: json.link, org: json.org ?? "", code: json.code, expiresAt: json.expiresAt });
  }, t("Invitation created"));
  // The server reads the chain again and refuses to approve or apply a replacement while the team is incomplete (contract v2 would let one signature do it).
  const allowed = async (p: Proposal, action: "approve" | "apply") => {
    const res = await fetch(`/api/orgs/${orgId}/team/vote-check`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ proposalId: p.id, action }) });
    if (!res.ok) { const json = (await res.json().catch(() => ({}))) as { error?: string }; throw new Error(t(json.error ?? "Something went wrong.")); }
  };
  const vote = (p: Proposal, kind: "approve" | "reject") => act(`${kind}:${p.id}`, async () => { if (kind === "approve") await allowed(p, "approve"); await signer[kind](treasury, { chainRef: p.id }, needWallet()); }, kind === "approve" ? t("Approval sent") : t("Rejection sent"));
  const apply = (p: Proposal) => act(`apply:${p.id}`, async () => { await allowed(p, "apply"); await signer.execute(treasury, { chainRef: p.id }, needWallet()); }, t("The team was updated"));

  const statusText = (p: Proposal) => p.stale ? t("Outdated: the team was reset after it was opened")
    : p.blocked && (p.status === "activa" || p.status === "aprobada") ? t("It cannot be executed until the team is complete")
    : p.status === "activa" ? t("Waiting for approvals ({have} of {need})", { have: p.approvals.length, need })
    : p.status === "aprobada" ? t("Approved. Apply it to make the change")
    : p.status === "ejecutada" ? t("Done") : t("Rejected");

  const rec = ctl.recovery;
  const declaredMembers = ctl.declared?.members ?? 3;
  const ready = rec ? (ctl.now ?? 0) >= rec.readyAt : false; // the server's clock at the last read (refreshed every 20 s)
  const startRecovery = () => act("recovery:start", async () => {
    if (!signer.startRecovery) throw new Error(t("This chain cannot do that."));
    await signer.startRecovery(treasury, { admins: picked, threshold: ctl.declared?.threshold ?? 2 }, needWallet());
    setPicked([]);
  }, t("Recovery started. It can be cancelled by any admin for 7 days"));
  const cancelRecovery = () => act("recovery:cancel", async () => { await signer.cancelRecovery?.(treasury, needWallet()); }, t("Recovery cancelled"));
  const finishRecovery = () => act("recovery:finish", async () => { await signer.finishRecovery?.(treasury, needWallet()); }, t("The new team is in charge"));

  return (
    <section id="rotation" className="card card-pad flex flex-col gap-4">
      <div>
        <div className="label">{t("Change the team")}</div>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">{t("Replace an admin")}</h2>
        <p className="hint mt-1">{t("If an admin lost their device or left, invite their replacement. The other admins approve the change with their wallets, like a payment.")}</p>
      </div>
      {!complete && <p role="status" className="notice notice-warn">{t("The team is not complete yet. Add the missing admins from the list above first; an admin can only be replaced once every seat is filled.")}</p>}
      {complete && (
      <ul className="flex flex-col gap-2">
        {members.map((m) => (
          <li key={m.wallet} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone bg-white px-3 py-2 text-sm">
            <span className="min-w-0"><span className="block break-all font-medium">{who(m)}</span><span className="hint font-mono">{short(m.wallet)}{m.wallet === me ? ` · ${t("You")}` : ""}</span></span>
            <button onClick={() => replace(m.wallet)} disabled={!!busy || openFor(m.wallet) || m.wallet === me} title={m.wallet === me ? t("You cannot replace yourself. Another admin has to propose it.") : undefined} className="btn btn-outline btn-sm" aria-busy={busy === `replace:${m.wallet}`}>{busy === `replace:${m.wallet}` ? t("Working...") : t("Replace")}</button>
          </li>
        ))}
      </ul>
      )}
      {shown && <InviteLinkCard info={shown} onClose={() => setShown(null)} />}
      {proposals.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t("Replacement proposals")}>
          {proposals.map((p) => {
            const voted = p.approvals.includes(me) || p.rejections.includes(me);
            const live = p.status === "activa" && !p.stale;
            const blocked = !!p.blocked; // incomplete team: only rejecting (cancelling) is allowed
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone bg-white px-3 py-2 text-sm">
                <span className="min-w-0"><span className="block font-medium">{t("Replace {old} with {next}", { old: who(p.old), next: who(p.to) })}</span><span className="hint">{statusText(p)}</span></span>
                <span className="flex gap-2">
                  {live && !blocked && isMember && !voted && <button onClick={() => vote(p, "approve")} disabled={!!busy || !wallet} className="btn btn-primary btn-sm" aria-busy={busy === `approve:${p.id}`}>{busy === `approve:${p.id}` ? t("Working...") : t("Approve")}</button>}
                  {live && isMember && !voted && <button onClick={() => vote(p, "reject")} disabled={!!busy || !wallet} className="btn btn-outline btn-sm">{t("Reject")}</button>}
                  {p.status === "aprobada" && !p.stale && !blocked && isMember && <button onClick={() => apply(p)} disabled={!!busy || !wallet} className="btn btn-primary btn-sm" aria-busy={busy === `apply:${p.id}`}>{busy === `apply:${p.id}` ? t("Working...") : t("Apply the change")}</button>}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <details className="rounded-2xl border border-stone p-3 text-sm" data-testid="recovery">
        <summary className="cursor-pointer font-medium">{t("Emergency recovery")}</summary>
        <div className="mt-3 flex flex-col gap-3">
          <p className="notice notice-warn">{t("Only for when so many admins lost their keys that the approvals can no longer be reached. The owner names a new team; after 7 days, if no current admin cancels it, that team takes over the shared account and every open request stops. Whoever controls the owner's wallet can start this, so keep it safe.")}</p>
          {rec ? (
            <div className="flex flex-col gap-2">
              <p role="status" className="notice">{t("Recovery in progress. The new team takes over on {date}.", { date: new Date(rec.readyAt * 1000).toLocaleString() })}</p>
              <p className="hint">{t("New team: {names}", { names: rec.admins.map(who).join(", ") })}</p>
              <div className="flex flex-wrap gap-2">
                {isMember && <button onClick={cancelRecovery} disabled={!!busy || !wallet} className="btn btn-outline btn-sm">{t("Cancel the recovery")}</button>}
                {isOwner && ready && <button onClick={finishRecovery} disabled={!!busy || !wallet} className="btn btn-primary btn-sm">{t("Complete the recovery")}</button>}
              </div>
            </div>
          ) : isOwner ? (
            <div className="flex flex-col gap-2">
              <p className="hint">{t("Choose the {n} people of the new team (they need a wallet already linked to samehere).", { n: declaredMembers })}</p>
              <ul className="flex flex-col gap-1">
                {(ctl.candidates ?? []).map((c) => (
                  <li key={c.wallet}><label className="flex items-center gap-2"><input type="checkbox" checked={picked.includes(c.wallet)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c.wallet] : p.filter((x) => x !== c.wallet)))} />{who(c)} <span className="hint font-mono">{short(c.wallet)}</span></label></li>
                ))}
              </ul>
              <button onClick={startRecovery} disabled={!!busy || !wallet || picked.length !== declaredMembers} className="btn btn-outline btn-sm self-start" aria-busy={busy === "recovery:start"}>{busy === "recovery:start" ? t("Working...") : t("Start the recovery")}</button>
            </div>
          ) : (
            <p className="hint">{t("Only the owner ({name}) can start a recovery.", { name: who(ctl.owner ?? undefined) })}</p>
          )}
        </div>
      </details>
      {error && <p role="alert" className="notice notice-danger break-words">{error}</p>}
    </section>
  );
}
