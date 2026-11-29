import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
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

  const { data: invites } = await supabase.from("pending_invites").select("id, email, role, created_at").eq("org_id", id).order("created_at");
  // Is there already an account for each email, and is it confirmed? (service role, only for this admin's own invites)
  const status = new Map<string, boolean>();
  const admin = createSupabaseAdmin();
  if (admin && (invites ?? []).length > 0) {
    const { data } = await admin.rpc("invite_account_status", { _emails: (invites ?? []).map((i) => i.email) });
    for (const r of (data ?? []) as { email: string; confirmed: boolean }[]) status.set(r.email, r.confirmed);
  }
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-6">
      <Link href={`/orgs/${id}`} className="label">Back</Link>
      <h1 className="text-4xl font-semibold tracking-tighter">Invite people</h1>
      <p className="text-ink-500">Add an email and a role for {org.name}. Nothing is sent: the person signs up or signs in with that email and joins on their own once their email is confirmed.</p>
      <InvitePanel
        orgId={id}
        invites={(invites ?? []).map((i) => ({ id: i.id, email: i.email, role: i.role, account: status.has(i.email) ? (status.get(i.email) ? "confirmed" : "unconfirmed") : "none" }))}
      />
    </div>
  );
}
