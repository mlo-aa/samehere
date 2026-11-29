import { Suspense } from "react";
import Link from "next/link";
import { createSupabaseServer } from "@/lib/supabase/server";
import ConfirmEmailNotice from "./ConfirmEmailNotice";
import PendingInviteNotice from "./PendingInviteNotice";
import { signedInByEmailLink } from "@/domain/invites";
import { getSessionAmr } from "@/server/invites";
import { translator } from "@/i18n";
import { I18nProvider } from "@/i18n/client";
import { getLocale } from "@/i18n/server";
import LangToggle from "./LangToggle";
import Logo from "./Logo";

export default function AppHeader() {
  return (
    <>
      <header className="sticky top-0 z-40 border-b border-transparent bg-off transition-colors md:bg-off/85 md:backdrop-blur-md">
        <div className="mx-auto flex h-[var(--header-h)] w-full max-w-[90rem] items-center justify-between gap-4 px-4 sm:px-6">
          <Suspense fallback={<HomeLink label="samehere, home" />}><TranslatedHomeLink /></Suspense>
          <Suspense fallback={<div aria-hidden="true" className="skeleton h-9 w-40 rounded-full" />}><HeaderRight /></Suspense>
        </div>
      </header>
      <Suspense fallback={null}><EmailNotice /></Suspense>
    </>
  );
}

function HomeLink({ label }: { label: string }) {
  return <Link href="/" aria-label={label} className="rounded-full transition-opacity hover:opacity-80"><Logo size={22} /></Link>;
}

async function TranslatedHomeLink() {
  return <HomeLink label={translator(await getLocale())("samehere, home")} />;
}

async function HeaderRight() {
  const locale = await getLocale();
  const t = translator(locale);
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  const initial = (user?.email ?? "?").charAt(0).toUpperCase();
  return (
    <div className="flex items-center gap-2 text-sm sm:gap-3">
      <I18nProvider locale={locale}><LangToggle /></I18nProvider>
      {supabase && !user && <Link href="/login" className="btn btn-outline btn-sm">{t("Sign in")}</Link>}
      {user && (
        <>
          <Link href="/app" className="btn btn-outline btn-sm hidden sm:inline-flex">{t("Dashboard")}</Link>
          <span className="flex items-center gap-2">
            <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-ocean-400 to-ocean text-xs font-semibold text-white">{initial}</span>
            <span className="hidden max-w-48 truncate text-ink-500 lg:inline">{user.email}</span>
          </span>
          <form action="/auth/signout" method="post"><button className="btn btn-outline btn-sm">{t("Sign out")}</button></form>
        </>
      )}
    </div>
  );
}

async function EmailNotice() {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user?.email) return null;
  // With "Confirm email" off, a confirmed address proves nothing: an invitation is accepted only from a session that came from an email link.
  const { data: pending } = await supabase.rpc("has_pending_invite");
  const locale = await getLocale();
  if (pending === true && !signedInByEmailLink(await getSessionAmr(supabase))) return <div className="px-6"><I18nProvider locale={locale}><PendingInviteNotice email={user.email} /></I18nProvider></div>;
  if (user.email_confirmed_at) return null;
  return <div className="px-6"><I18nProvider locale={locale}><ConfirmEmailNotice email={user.email} /></I18nProvider></div>;
}
