import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { FaintShape } from "@/components/BrandShapes";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { getChainReader } from "@/chain/registry";
import { createSupabaseServer } from "@/lib/supabase/server";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";

export default function OrgPage(props: PageProps<"/orgs/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <OrgContent params={props.params} />
    </Suspense>
  );
}

async function OrgContent({ params }: { params: PageProps<"/orgs/[id]">["params"] }) {
  const { id } = await params;
  const supabase = await createSupabaseServer();
  if (!supabase) notFound();
  const user = (await supabase.auth.getUser()).data.user;
  if (!user) notFound();

  // RLS: this returns nothing unless the signed-in user is a member of the organization.
  const { data: org } = await supabase.from("organizations").select("*").eq("id", id).maybeSingle();
  if (!org) notFound();
  const { data: members } = await supabase.from("members").select("id, user_id, display_name, role, wallet").eq("org_id", id);

  const reader = getChainReader("solana", { solana: { rpcUrl: SOLANA_RPC_URL, cluster: "devnet" } });
  let chain: Awaited<ReturnType<typeof reader.getTreasuryConfig>> | null = null;
  try {
    chain = await reader.getTreasuryConfig(org.multisig_ref);
  } catch {
    chain = null;
  }
  const me = (members ?? []).find((m) => m.user_id === user.id);
  const verifiedAdmin = !!(chain && me?.role === "admin" && me.wallet && chain.members.includes(me.wallet));
  const known = new Map((members ?? []).filter((m) => m.wallet).map((m) => [m.wallet as string, m.display_name]));

  return (
    <div className="page stagger">
      <Link href="/" className="back-link">Dashboard</Link>
      <div className="card card-hero relative overflow-hidden p-6 sm:p-8">
        <FaintShape className="-right-20 -top-8 !opacity-[0.12]" />
        <div className="relative flex flex-col gap-2">
          <div className="label !text-white/70">Solana devnet · {org.asset.code} (devnet)</div>
          <h1 className="page-title">{org.name}</h1>
          <div className="mt-2 flex flex-wrap gap-2 text-sm">
            <span className="chip !bg-white/15 !text-white">Approvals needed: <b className="tabular">{chain ? `${chain.threshold} of ${chain.members.length}` : "unavailable"}</b></span>
            <span className="chip !bg-white/15 !text-white">Your role: {me?.role ?? "none"}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Link href={`/orgs/${id}/incomes`} className="card card-link card-pad"><div className="label">Money in</div><div className="mt-1 text-xl font-semibold tracking-tight">Incomes and funds</div><p className="hint mt-1">Assign deposits to funds and see what is free.</p></Link>
        <Link href={`/orgs/${id}/expenses`} className="card card-link card-pad"><div className="label">Money out</div><div className="mt-1 text-xl font-semibold tracking-tight">Spending requests</div><p className="hint mt-1">Ask, review and approve with a receipt.</p></Link>
        {me?.role === "admin" && <Link href={`/orgs/${id}/invite`} className="card card-link card-pad sm:col-span-2"><div className="label">People</div><div className="mt-1 text-xl font-semibold tracking-tight">Invite people</div><p className="hint mt-1">Let requesters and readers join this organization.</p></Link>}
      </div>

      <section className="card card-pad flex flex-col gap-3 text-sm">
        <div className="label">Shared account</div>
        <a className="link break-all" href={reader.explorerUrl("address", org.multisig_ref)} target="_blank" rel="noreferrer">Multisig on the explorer</a>
        <a className="link break-all" href={reader.explorerUrl("address", org.treasury_address)} target="_blank" rel="noreferrer">Deposit address (vault) on the explorer</a>
        <div className="break-all rounded-2xl bg-off p-3 font-mono text-xs text-ink-500">{org.treasury_address}</div>
      </section>

      <section className="card card-pad flex flex-col gap-3 text-sm">
        <div className="label">Members read from the chain</div>
        {chain ? (
          <ul className="flex flex-col gap-2">
            {chain.members.map((w) => (
              <li key={w} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-off px-3 py-2">
                <span className="break-all font-mono text-xs">{w}</span>
                {known.get(w) && <span className="chip">{known.get(w)}</span>}
              </li>
            ))}
          </ul>
        ) : <p className="notice notice-warn">Could not read the multisig right now.</p>}
      </section>

      <p className={`notice ${verifiedAdmin ? "!bg-ink !text-white" : ""}`}>
        {verifiedAdmin ? "Admin verified: your wallet is one of the multisig's on-chain members." : `Your role: ${me?.role ?? "none"}. Admin status is checked against the multisig on-chain.`}
      </p>
    </div>
  );
}
