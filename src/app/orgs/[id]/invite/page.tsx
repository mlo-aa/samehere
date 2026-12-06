import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { createSupabaseServer } from "@/lib/supabase/server";
import InvitePanel from "./InvitePanel";
import AdminsPanel from "./AdminsPanel";
import TeamRotation from "./TeamRotation";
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

  // Read with the admin's own session: RLS only returns this organization's invitations, and only to its admins. Used and expired ones are not "pending".
  const { data: invites } = await supabase.from("invites").select("id, email, role, created_by, expires_at").eq("org_id", id).is("used_at", null).gt("expires_at", new Date().toISOString()).order("created_at");
  return (
    <div className="page">
      <Link href={`/orgs/${id}`} className="back-link">{t("Back")}</Link>
      <AdminsPanel orgId={id} treasury={treasuryOf(org as unknown as OrgRow)} />
      {org.chain === "stellar" && <TeamRotation orgId={id} treasury={treasuryOf(org as unknown as OrgRow)} />}
      <PageHeader title={t("Invitations")} help={t("Pick a role for {name} and press Invite. You get a link and an 8-character code, valid for 7 days and for one person. Share them by WhatsApp or however you like: nothing is emailed.", { name: org.name })} />
      <InvitePanel orgId={id} invites={(invites ?? []).map((i) => ({ id: i.id, email: i.email, role: i.role, mine: i.created_by === user.id, expiresAt: i.expires_at }))} />
    </div>
  );
}
