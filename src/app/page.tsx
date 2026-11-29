import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Shape } from "@/components/BrandShapes";
import EmptyState from "@/components/EmptyState";
import HowItWorks from "@/components/landing/HowItWorks";
import { Bento, FinalCta, Hero, IdeasWithPattern, Security, SiteFooter, Stack, Statement } from "@/components/landing/Sections";
import { openGraphBase } from "@/config/seo";
import { createSupabaseServer } from "@/lib/supabase/server";
import { claimInvitesFor, getSessionAmr } from "@/server/invites";

// Only the home page declares the canonical link and og:url (the rest of the site is behind sign-in or is a shared report).
export const metadata: Metadata = { alternates: { canonical: "/" }, openGraph: { ...openGraphBase, url: "/" } };

export default function Home() {
  return (
    <>
      <noscript><style>{".reveal{opacity:1!important;transform:none!important}"}</style></noscript>
      {/* Signed in: the dashboard comes first (the section renders nothing when signed out, so the hero keeps its place). */}
      <Suspense fallback={null}><YourOrganizations /></Suspense>
      <Hero actions={<Suspense fallback={<div className="h-12" />}><Actions /></Suspense>} />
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
    <section aria-labelledby="orgs-title" className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-6 pb-6 pt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><div className="label">Dashboard</div><h2 id="orgs-title" className="mt-1 text-3xl">Your organizations</h2></div>
        <div className="flex flex-wrap gap-2">
          <Link href="/orgs/new" className="btn btn-outline btn-sm">New organization</Link>
          <Link href="/orgs/join" className="btn btn-outline btn-sm">Join as admin</Link>
        </div>
      </div>
      {(orgs ?? []).length === 0 ? (
        <EmptyState title="No organization yet" action={<Link href="/orgs/new" className="btn btn-outline">Create one</Link>}>
          Create a shared 2-of-3 account for your community, or join one if you are already a member of its multisig.
        </EmptyState>
      ) : (
        <ul className="stagger grid gap-3 sm:grid-cols-2">
          {(orgs ?? []).map((o) => (
            <li key={o.id}>
              <Link href={`/orgs/${o.id}`} className="card card-link card-tint group flex items-center gap-4 p-5">
                <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white shadow-sm transition-transform duration-300 group-hover:rotate-[-6deg]"><Shape width={30} fill="var(--color-ocean)" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-lg font-semibold tracking-tight">{o.name}</span><span className="label">Open</span></span>
                <span aria-hidden="true" className="text-ink-500 transition-transform duration-300 group-hover:translate-x-1">&rarr;</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
