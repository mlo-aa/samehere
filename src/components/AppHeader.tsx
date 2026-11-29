import { Suspense } from "react";
import Link from "next/link";
import { createSupabaseServer } from "@/lib/supabase/server";
import ConfirmEmailNotice from "./ConfirmEmailNotice";
import PendingInviteNotice from "./PendingInviteNotice";
import { signedInByEmailLink } from "@/domain/invites";
import { getSessionAmr } from "@/server/invites";
import Logo from "./Logo";

export default function AppHeader() {
  return (
    <>
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-6 py-4">
        <Link href="/" aria-label="samehere, home" className="rounded-full"><Logo size={22} /></Link>
        <Suspense fallback={null}><UserMenu /></Suspense>
      </header>
      <Suspense fallback={null}><EmailNotice /></Suspense>
    </>
  );
}

async function UserMenu() {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase) return null;
  if (!user) return <Link href="/login" className="rounded-full border border-stone bg-off px-4 py-2 text-sm font-medium">Sign in</Link>;
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="hidden text-ink-500 sm:inline">{user.email}</span>
      <form action="/auth/signout" method="post"><button className="rounded-full border border-stone bg-off px-4 py-2 font-medium">Sign out</button></form>
    </div>
  );
}

async function EmailNotice() {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user?.email) return null;
  // With "Confirm email" off, a confirmed address proves nothing: an invitation is accepted only from a session that came from an email link.
  const { data: pending } = await supabase.rpc("has_pending_invite");
  if (pending === true && !signedInByEmailLink(await getSessionAmr(supabase))) return <div className="px-6"><PendingInviteNotice email={user.email} /></div>;
  if (user.email_confirmed_at) return null;
  return <div className="px-6"><ConfirmEmailNotice email={user.email} /></div>;
}
