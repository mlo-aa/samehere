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
      <header className="sticky top-0 z-40 border-b border-transparent bg-off/95 transition-colors supports-[backdrop-filter]:md:bg-off/80 md:backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-6 py-3">
          <Link href="/" aria-label="samehere, home" className="rounded-full transition-opacity hover:opacity-80"><Logo size={22} /></Link>
          <Suspense fallback={<div aria-hidden="true" className="skeleton h-9 w-28 rounded-full" />}><UserMenu /></Suspense>
        </div>
      </header>
      <Suspense fallback={null}><EmailNotice /></Suspense>
    </>
  );
}

async function UserMenu() {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase) return null;
  if (!user) return <Link href="/login" className="btn btn-outline btn-sm">Sign in</Link>;
  const initial = (user.email ?? "?").charAt(0).toUpperCase();
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-ocean-400 to-ocean text-xs font-semibold text-white">{initial}</span>
        <span className="hidden max-w-48 truncate text-ink-500 sm:inline">{user.email}</span>
      </span>
      <form action="/auth/signout" method="post"><button className="btn btn-outline btn-sm">Sign out</button></form>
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
