import { Suspense } from "react";
import Tour from "@/components/Tour";
import { logoUrlOf } from "@/domain/orgProfile";
import { createSupabaseServer } from "@/lib/supabase/server";
import { getSupabaseEnv } from "@/lib/supabase/env";
import OrgFade from "./OrgFade";
import OrgSidebar from "./OrgSidebar";

// App layout of an organization: sidebar (tabs on phones) + content. The only data read here is the organization's name and the
// viewer's role, to label the sidebar and show "Invitations" to admins.
export default async function OrgLayout({ children, params }: LayoutProps<"/orgs/[id]">) {
  const { id } = await params;
  return (
    <div className="app-shell">
      <Suspense fallback={<div aria-hidden="true" className="app-side"><div className="skeleton h-10 w-full" /></div>}><Sidebar id={id} /></Suspense>
      <div className="app-main"><OrgFade>{children}</OrgFade></div>
      <Tour />
    </div>
  );
}

async function Sidebar({ id }: { id: string }) {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return <div className="app-side" />;
  const [{ data: org }, { data: me }] = await Promise.all([
    supabase.from("organizations").select("*").eq("id", id).maybeSingle(),
    supabase.from("members").select("role").eq("org_id", id).eq("user_id", user.id).maybeSingle(),
  ]);
  return <OrgSidebar orgId={id} orgName={org?.name ?? ""} isAdmin={me?.role === "admin"} logoUrl={logoUrlOf(getSupabaseEnv()?.url, org?.logo_path)} />;
}
