import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { createSupabaseServer } from "@/lib/supabase/server";
import InvitePanel from "./InvitePanel";
import AdminsPanel from "./AdminsPanel";
import { treasuryOf, type OrgRow } from "@/server/context";
import PageHeader from "@/components/ui/PageHeader";
import { getT } from "@/i18n/server";
import { PageSkeleton } from "@/components/ui/Skeleton";

export default function InvitePage(props: PageProps<"/orgs/[id]/invite">) {
  return <Suspense fallback={<PageSkeleton narrow />}><Content params={props.params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/orgs/[id]/invite">["params"] }) {
  const { id } = await params;
  const t = await getT();
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) notFound();
  const { data: org } = await supabase.from("organizations").select("*").eq("id", id).maybeSingle();
  const { data: me } = await supabase.from("members").select("role").eq("org_id", id).eq("user_id", user.id).maybeSingle();
  if (!org || me?.role !== "admin") notFound();

  // Read with the admin's own session: RLS only returns this organization's invitations, and only to its admins.
  const { data: invites } = await supabase.from("pending_invites").select("id, email, role, invited_by").eq("org_id", id).order("created_at");
  return (
    <div className="page">
      <Link href={`/orgs/${id}`} className="back-link">{t("Back")}</Link>
      <AdminsPanel orgId={id} treasury={treasuryOf(org as unknown as OrgRow)} />
      <PageHeader title={t("Invitations")} help={t("Add an email and a role for {name}. You get a link to copy or share on WhatsApp, and we email it when emails are set up. The person joins when they open the sign-in link sent to their address.", { name: org.name })} />
      <InvitePanel orgId={id} invites={(invites ?? []).map((i) => ({ id: i.id, email: i.email, role: i.role, mine: i.invited_by === user.id }))} />
    </div>
  );
}
