import { createSupabaseServer } from "@/lib/supabase/server";
import AdminInviteFlow from "./AdminInviteFlow";

export const metadata = { title: "Set up your admin wallet" };

export default async function AdminInvitePage({ searchParams }: PageProps<"/app/admin-invite">) {
  const org = (await searchParams).org;
  const orgId = typeof org === "string" && /^[0-9a-f-]{36}$/i.test(org) ? org : undefined;
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  return <AdminInviteFlow email={user?.email ?? ""} orgId={orgId} />;
}
