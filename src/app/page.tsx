import { Suspense } from "react";
import Link from "next/link";
import { ApprovalStepper, FaintShape, StatusChip } from "@/components/BrandShapes";
import EmptyState from "@/components/EmptyState";
import { BRAND } from "@/config/brand";
import { createSupabaseServer } from "@/lib/supabase/server";
import { claimInvitesFor, getSessionAmr } from "@/server/invites";

export default function Home() {
  return (
    <>
      {/* TODO: replace this provisional gradient with the real sky photograph (public/sky.jpg) under an ocean tint. */}
      <section className="relative overflow-hidden bg-gradient-to-b from-sky to-off">
        <FaintShape className="-right-32 top-16" />
        <div className="relative mx-auto grid w-full max-w-5xl items-center gap-12 px-6 pb-24 pt-10 lg:grid-cols-[1.05fr_1fr]">
          <div className="flex flex-col gap-5">
            <p className="label !text-ink">Solana devnet · 2-of-3 shared account</p>
            <h1>Shared money. <span className="text-ocean">Shared decisions.</span></h1>
            <p className="max-w-md text-lg text-ink">Upload the receipt. Your team approves. We check the payment on-chain.</p>
            <Suspense fallback={<div className="h-12" />}><Actions /></Suspense>
          </div>

          <div className="tilt-stage relative flex flex-col gap-4" aria-label="Example of the flow">
            <p className="label !text-ink">Example</p>
            <div className="tilt-a rounded-3xl bg-off/95 p-5 shadow-xl">
              <div className="label">Receipt</div>
              <div className="mt-1 text-lg font-semibold tracking-tight">Venue for the community event</div>
              <div className="tabular text-2xl font-semibold tracking-tight">1,000 USDC (devnet)</div>
              <div className="mt-2 break-all font-mono text-xs text-ink-500">SHA-256 a4f1…9c2e</div>
            </div>
            <div className="tilt-b ml-6 rounded-3xl bg-off/95 p-5 shadow-xl">
              <div className="label">Proposal · 2 of 3</div>
              <div className="my-3"><ApprovalStepper total={3} approved={2} /></div>
              <div className="flex flex-wrap gap-2 text-sm">
                <span className="rounded-full bg-sky-100 px-3 py-1">Admin A approved</span>
                <span className="rounded-full bg-sky-100 px-3 py-1">Admin B approved</span>
              </div>
            </div>
            <div className="tilt-a ml-2 flex items-center justify-between gap-3 rounded-3xl bg-off/95 p-5 shadow-xl">
              <StatusChip status="pagado" />
              <span className="font-mono text-xs text-ink-500">Tx 5Ax1…7xsz</span>
            </div>
          </div>
        </div>
      </section>

      <Suspense fallback={null}><YourOrganizations /></Suspense>
      <Footer />
    </>
  );
}

async function Actions() {
  const supabase = await createSupabaseServer();
  if (!supabase) return <p className="max-w-md rounded-2xl bg-off p-3 text-sm text-ink-500">Supabase is not configured in this environment.</p>;
  const user = (await supabase.auth.getUser()).data.user;
  if (!user) return <Link href="/login" className="w-fit rounded-full bg-lime px-6 py-3 font-medium text-ink">Sign in</Link>;
  return (
    <div className="flex flex-wrap gap-3">
      <Link href="/orgs/new" className="rounded-full bg-lime px-6 py-3 font-medium text-ink">Create an organization</Link>
      <Link href="/orgs/join" className="rounded-full border border-ink/20 bg-off px-6 py-3 font-medium">Join as admin</Link>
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
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-3 px-6 pb-10">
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

/** The wordmark, huge and cropped by the bottom edge. */
function Footer() {
  return (
    <footer className="relative mt-16 overflow-hidden">
      <p className="mx-auto max-w-5xl px-6 text-sm text-ink-500">{BRAND.tagline} Built for the dev3pack hackathon on Solana devnet. Not custody, not tax or accounting advice.</p>
      <div aria-hidden="true" className="select-none whitespace-nowrap text-center font-heading font-semibold leading-none text-ink" style={{ fontSize: "clamp(72px, 20vw, 260px)", letterSpacing: "-0.05em", marginBottom: "-0.2em", marginTop: "0.1em" }}>
        SameHere
      </div>
    </footer>
  );
}
