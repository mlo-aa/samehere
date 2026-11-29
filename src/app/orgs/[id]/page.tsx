import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { getChainReader } from "@/chain/registry";
import { createSupabaseServer } from "@/lib/supabase/server";
import { SOLANA_RPC_URL } from "@/lib/supabase/env";

export default function OrgPage(props: PageProps<"/orgs/[id]">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-ink-500">Loading...</p>}>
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
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-6">
      <Link href="/" className="font-mono text-xs uppercase tracking-widest text-ink-500">Back</Link>
      <h1 className="text-4xl font-semibold tracking-tighter">{org.name}</h1>
      <p className="font-mono text-xs uppercase tracking-widest text-ink-500">Solana devnet · {org.asset.code} (devnet)</p>

      <section className="flex flex-col gap-2 rounded-3xl border border-stone bg-off p-4 text-sm">
        <div>Approvals needed: <b>{chain ? `${chain.threshold} of ${chain.members.length}` : "unavailable"}</b></div>
        <a className="break-all text-ocean underline" href={reader.explorerUrl("address", org.multisig_ref)} target="_blank" rel="noreferrer">
          Multisig on the explorer
        </a>
        <a className="break-all text-ocean underline" href={reader.explorerUrl("address", org.treasury_address)} target="_blank" rel="noreferrer">
          Deposit address (vault) on the explorer
        </a>
        <div className="break-all font-mono text-xs text-ink-500">{org.treasury_address}</div>
      </section>

      <section className="flex flex-col gap-2 rounded-3xl border border-stone bg-off p-4 text-sm">
        <div className="font-mono text-xs uppercase tracking-widest text-ink-500">Members read from the chain</div>
        {chain ? (
          <ul className="flex flex-col gap-1">
            {chain.members.map((w) => (
              <li key={w} className="break-all"><span className="font-mono text-xs">{w}</span>{known.get(w) ? ` · ${known.get(w)}` : ""}</li>
            ))}
          </ul>
        ) : <p>Could not read the multisig right now.</p>}
      </section>

      <div className="flex flex-wrap gap-3">
        <Link href={`/orgs/${id}/incomes`} className="w-fit rounded-full bg-lime px-5 py-3 font-medium text-ink">Incomes and funds</Link>
        <Link href={`/orgs/${id}/expenses`} className="w-fit rounded-full border border-stone px-5 py-3 font-medium">Spending requests</Link>
        {me?.role === "admin" && <Link href={`/orgs/${id}/invite`} className="w-fit rounded-full border border-stone px-5 py-3 font-medium">Invite people</Link>}
      </div>

      <p className={`rounded-2xl p-3 text-sm ${verifiedAdmin ? "bg-lime text-ink" : "bg-sky-100"}`}>
        {verifiedAdmin ? "Admin verified: your wallet is one of the multisig's on-chain members." : `Your role: ${me?.role ?? "none"}. Admin status is checked against the multisig on-chain.`}
      </p>
    </div>
  );
}
