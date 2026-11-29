import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { createSupabaseServer } from "@/lib/supabase/server";
import InvitePanel from "./InvitePanel";

export default function InvitePage(props: PageProps<"/orgs/[id]/invite">) {
  return <Suspense fallback={<p className="p-6 text-sm text-ink-500">Loading...</p>}><Content params={props.params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/orgs/[id]/invite">["params"] }) {
  const { id } = await params;
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) notFound();
  const { data: org } = await supabase.from("organizations").select("id, name").eq("id", id).maybeSingle();
  const { data: me } = await supabase.from("members").select("role").eq("org_id", id).eq("user_id", user.id).maybeSingle();
  if (!org || me?.role !== "admin") notFound();

  // Read with the admin's own session: RLS only returns this organization's invitations, and only to its admins.
  const { data: invites } = await supabase.from("pending_invites").select("id, email, role, invited_by").eq("org_id", id).order("created_at");
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-6">
      <Link href={`/orgs/${id}`} className="label">Back</Link>
      <h1 className="text-4xl font-semibold tracking-tighter">Invite people</h1>
      <p className="text-ink-500">Add an email and a role for {org.name}. Nothing is sent: when that person opens a sign-in link sent to the email, they join automatically.</p>
      <InvitePanel orgId={id} invites={(invites ?? []).map((i) => ({ id: i.id, email: i.email, role: i.role, mine: i.invited_by === user.id }))} />
    </div>
  );
}
