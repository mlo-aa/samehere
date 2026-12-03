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
import TestModeBadge from "./TestModeBadge";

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
  return <Link href="/" aria-label={label} className="inline-flex min-h-11 items-center rounded-full transition-opacity hover:opacity-80"><Logo size={22} /></Link>;
}

async function TranslatedHomeLink() {
  return <HomeLink label={translator(await getLocale())("samehere, home")} />;
}

async function HeaderRight() {
  const locale = await getLocale();
  const t = translator(locale);
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  return (
    <div className="flex items-center gap-2 text-sm sm:gap-3">
      <TestModeBadge label={t("Test mode")} title={t("No real money moves. Amounts are test USDC.")} />
      <I18nProvider locale={locale}><LangToggle /></I18nProvider>
      {supabase && !user && <Link href="/login" className="btn btn-outline btn-sm">{t("Sign in")}</Link>}
      {user && <AccountControls email={user.email ?? ""} t={t} />}
    </div>
  );
}

/**
 * Signed-in controls. On phones everything but the avatar folds into its menu (Dashboard, email, Sign out) so the header never
 * exceeds the screen, whatever the language; from `sm` up they sit in the row as before.
 */
export function AccountControls({ email, t }: { email: string; t: (s: string) => string }) {
  const initial = (email || "?").charAt(0).toUpperCase();
  const avatar = <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-ocean-400 to-ocean text-xs font-semibold text-white">{initial}</span>;
  return (
    <>
      <details className="account-menu relative sm:hidden">
        <summary aria-label={t("Account menu")} className="grid cursor-pointer list-none place-items-center rounded-full [&::-webkit-details-marker]:hidden">{avatar}</summary>
        <div className="card absolute right-0 top-10 z-50 flex w-56 max-w-[calc(100vw-2rem)] flex-col gap-2 p-3 text-sm shadow-[var(--shadow-lift)]">
          <span className="truncate text-ink-500">{email}</span>
          <Link href="/app" className="btn btn-outline btn-sm">{t("Dashboard")}</Link>
          <Link href="/app/settings" className="btn btn-outline btn-sm">{t("Account settings")}</Link>
          <form action="/auth/signout" method="post"><button className="btn btn-outline btn-sm w-full">{t("Sign out")}</button></form>
        </div>
      </details>
      <div className="hidden items-center gap-3 sm:flex">
        <Link href="/app" className="btn btn-outline btn-sm">{t("Dashboard")}</Link>
        <Link href="/app/settings" aria-label={t("Account settings")} className="flex items-center gap-2">{avatar}<span className="hidden max-w-48 truncate text-ink-500 lg:inline">{email}</span></Link>
        <form action="/auth/signout" method="post"><button className="btn btn-outline btn-sm">{t("Sign out")}</button></form>
      </div>
    </>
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
  // An admin invitation by email (migration 0005, applied). Quiet if the call fails.
  const { data: adminPending } = await supabase.rpc("has_pending_admin_invite");
  if (adminPending === true) {
    const t = translator(locale);
    return (
      <div className="px-6">
        <div role="status" className="notice notice-warn mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3">
          <span className="font-medium">{t("You were invited to be an admin of a shared account.")}</span>
          <Link href="/app/admin-invite" className="btn btn-outline btn-sm !py-1">{t("Set up my wallet")}</Link>
        </div>
      </div>
    );
  }
  if (user.email_confirmed_at) return null;
  return <div className="px-6"><I18nProvider locale={locale}><ConfirmEmailNotice email={user.email} /></I18nProvider></div>;
}
