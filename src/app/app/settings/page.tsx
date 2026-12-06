import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PasskeyManager } from "@/components/PasskeyButtons";
import PageHeader from "@/components/ui/PageHeader";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { getLocale, getT } from "@/i18n/server";
import { createSupabaseServer } from "@/lib/supabase/server";

export default function SettingsPage() {
  return <Suspense fallback={<PageSkeleton narrow />}><Content /></Suspense>;
}

async function Content() {
  await connection(); // the session is per request: never read it (Date.now()) while prerendering
  const t = await getT();
  const locale = await getLocale();
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) notFound();
  // RLS: only this user's own rows come back (and never the public key: it is not selected).
  const { data } = await supabase.from("user_passkeys").select("id, created_at, last_used_at, transports").order("created_at");
  const items = (data ?? []).map((p) => ({ id: p.id as string, createdAt: p.created_at as string, lastUsedAt: (p.last_used_at as string | null) ?? null, transports: (p.transports as string[]) ?? [] }));
  return (
    <div className="page page-narrow">
      <PageHeader title={t("Account settings")} help={t("Signed in as {email}.", { email: user.email ?? "" })} />
      <PasskeyManager items={items} locale={locale} />
    </div>
  );
}
