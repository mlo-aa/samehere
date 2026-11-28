import { Suspense } from "react";
import Link from "next/link";
import { BRAND } from "@/config/brand";
import { createSupabaseServer } from "@/lib/supabase/server";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-6xl font-semibold tracking-tighter">
        Same<span className="text-ocean">Here</span>
      </h1>
      <p className="text-ink-500">{BRAND.tagline}</p>
      <p className="font-mono text-xs uppercase tracking-widest text-ink-500">Under construction (devnet)</p>
      <Suspense fallback={<p className="text-sm text-ink-500">Loading...</p>}>
        <Session />
      </Suspense>
    </main>
  );
}

async function Session() {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  const orgs = supabase && user ? (await supabase.from("organizations").select("id, name").order("created_at")).data ?? [] : [];

  return (
    <>
      {!supabase && <p className="rounded-2xl bg-lime-200 p-3 text-sm">Supabase is not configured in this environment.</p>}
      {supabase && !user && (
        <Link href="/login" className="w-fit rounded-full bg-lime px-5 py-3 font-medium text-ink">Sign in</Link>
      )}
      {user && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-500">Signed in as {user.email}</p>
          {orgs.length > 0 && (
            <ul className="flex flex-col gap-2">
              {orgs.map((o) => (
                <li key={o.id}><Link href={`/orgs/${o.id}`} className="block rounded-3xl border border-stone bg-off p-4 font-medium">{o.name}</Link></li>
              ))}
            </ul>
          )}
          <div className="flex gap-3">
            <Link href="/orgs/new" className="rounded-full bg-lime px-5 py-3 font-medium text-ink">Create an organization</Link>
            <Link href="/orgs/join" className="rounded-full border border-stone px-5 py-3">Join as admin</Link>
            <form action="/auth/signout" method="post"><button className="rounded-full border border-stone px-5 py-3">Sign out</button></form>
          </div>
        </div>
      )}
    </>
  );
}
