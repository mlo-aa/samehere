import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Shape } from "@/components/BrandShapes";
import EmptyState from "@/components/EmptyState";
import Tour, { TourButton } from "@/components/Tour";
import PageHeader from "@/components/ui/PageHeader";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { getT } from "@/i18n/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { InstallPrompt } from "@/components/PwaSetup";
import WalletCard from "@/components/WalletCard";
import { readerFor } from "@/server/http";
import { walletInfoFor } from "@/server/walletInfo";
import { claimInvitesFor, getSessionAmr } from "@/server/invites";
import { reconcileForRequest } from "@/server/adminReconcile";

export const metadata: Metadata = { title: "Dashboard", robots: { index: false, follow: false } };

export default function AppHome() {
  return <Suspense fallback={<PageSkeleton />}><Content /></Suspense>;
}

async function Content() {
  await connection(); // the session is per request: never read it (Date.now()) while prerendering
  const t = await getT();
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) redirect("/login?next=%2Fapp");
  // Only when something is pending (one cheap call) and only for a session that came from an email link.
  const { data: pending } = await supabase.rpc("has_pending_invite");
  if (pending === true) await claimInvitesFor(user, await getSessionAmr(supabase));
  await reconcileForRequest(user.id); // an admin who is on the shared account but has no members row yet gets it now (before the list below is read)

  const [wallet, { data: orgs }, { data: mine }, { data: expenses }] = await Promise.all([
    walletInfoFor(supabase, user.id),
    supabase.from("organizations").select("id, name").order("created_at"),
    supabase.from("members").select("org_id, role").eq("user_id", user.id),
    supabase.from("expenses").select("org_id, status"), // RLS: only what this person may see
  ]);
  const role = new Map((mine ?? []).map((m) => [m.org_id, m.role as string]));
  const count = (org: string, ...st: string[]) => (expenses ?? []).filter((e) => e.org_id === org && st.includes(e.status)).length;
  const roleLabel = (r?: string) => (r === "admin" ? t("Admin") : r === "solicitante" ? t("Requester") : r === "lector" ? t("Reader") : "");

  return (
    <div className="mx-auto flex w-full max-w-[90rem] flex-col gap-8 px-4 py-6 sm:px-6 sm:py-8">
      <PageHeader
        eyebrow={t("Dashboard")} title={t("Your organizations")} help={t("Pick an organization to see its money, requests and approvals. Each one has its own shared account.")}
        actions={<>
          <Link href="/orgs/new" className="btn btn-primary">{t("New organization")}</Link>
          <TourButton className="btn btn-outline" />
        </>}
      />
      {/* At most ONE notice above the content. Wallet problems live inside the wallet card, not here. */}
      {(orgs ?? []).length > 0 && <InstallPrompt />}
      <WalletCard address={wallet?.address ?? null} xlm={wallet?.xlm ?? null} explorerUrl={wallet ? readerFor("stellar").explorerUrl("address", wallet.address) : null} />
      {(orgs ?? []).length === 0 ? (
        <EmptyState title={t("You are not in an organization yet")} action={<Link href="/orgs/new" className="btn btn-outline">{t("Create one")}</Link>}>
          {t("Ask an admin to add you, or create a community of your own.")}
        </EmptyState>
      ) : (
        <ul className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {(orgs ?? []).map((o) => {
            const toReview = count(o.id, "solicitado"), waiting = count(o.id, "propuesto", "aprobado");
            return (
              <li key={o.id}>
                <Link href={`/orgs/${o.id}`} className="card card-link card-tint group flex h-full flex-col gap-4 p-5 sm:p-6">
                  <div className="flex items-center gap-4">
                    <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white shadow-sm transition-transform duration-300 group-hover:rotate-[-6deg]"><Shape width={30} fill="var(--color-ocean)" /></span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-lg font-semibold tracking-tight">{o.name}</span>{roleLabel(role.get(o.id)) && <span className="label">{roleLabel(role.get(o.id))}</span>}</span>
                    <span aria-hidden="true" className="text-ink-500 transition-transform duration-300 group-hover:translate-x-1">&rarr;</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-2xl bg-white/80 p-3"><div className="tabular text-2xl font-semibold">{toReview}</div><div className="hint">{t("requests to review")}</div></div>
                    <div className="rounded-2xl bg-white/80 p-3"><div className="tabular text-2xl font-semibold">{waiting}</div><div className="hint">{t("waiting for approvals")}</div></div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <Tour />
    </div>
  );
}
