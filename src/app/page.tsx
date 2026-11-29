import { Suspense } from "react";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import HowItWorks from "@/components/landing/HowItWorks";
import { Bento, FinalCta, Hero, IdeasWithPattern, Security, SiteFooter, Stack, Statement } from "@/components/landing/Sections";
import { createSupabaseServer } from "@/lib/supabase/server";
import { claimInvitesFor, getSessionAmr } from "@/server/invites";

export default function Home() {
  return (
    <>
      <noscript><style>{".reveal{opacity:1!important;transform:none!important}"}</style></noscript>
      <Hero actions={<Suspense fallback={<div className="h-12" />}><Actions /></Suspense>} />
      <Suspense fallback={null}><YourOrganizations /></Suspense>
      <Statement />
      <Bento />
      <IdeasWithPattern />
      <HowItWorks />
      <Security />
      <Stack />
      <FinalCta actions={<Suspense fallback={<div className="h-12" />}><Actions /></Suspense>} />
      <SiteFooter />
    </>
  );
}

async function Actions() {
  const supabase = await createSupabaseServer();
  if (!supabase) return <p className="glass max-w-md rounded-2xl p-3 text-sm">Supabase is not configured in this environment.</p>;
  const user = (await supabase.auth.getUser()).data.user;
  if (!user) {
    return (
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/login" className="btn btn-primary">Create an account</Link>
        <Link href="#how" className="btn btn-ghost">See how it works</Link>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap justify-center gap-3">
      <Link href="/orgs/new" className="btn btn-primary">Create an organization</Link>
      <Link href="/orgs/join" className="btn btn-ghost">Join as admin</Link>
    </div>
  );
}

async function YourOrganizations() {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return null;
  // Only when something is pending (one cheap call) and only for a session that came from an email link.
  const { data: pending } = await supabase.rpc("has_pending_invite");
  if (pending === true) await claimInvitesFor(user, await getSessionAmr(supabase));
  const { data: orgs } = await supabase.from("organizations").select("id, name").order("created_at");
  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-6 pt-12">
      <h2>Your organizations</h2>
      {(orgs ?? []).length === 0 ? (
        <EmptyState title="No organization yet" action={<Link href="/orgs/new" className="rounded-full bg-lime px-5 py-3 font-medium text-ink">Create one</Link>}>
          Create a shared 2-of-3 account for your community, or join one if you are already a member of its multisig.
        </EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {(orgs ?? []).map((o) => (
            <li key={o.id}><Link href={`/orgs/${o.id}`} className="block rounded-3xl border border-stone bg-off p-5 text-lg font-semibold tracking-tight">{o.name}</Link></li>
          ))}
        </ul>
      )}
    </section>
  );
}
