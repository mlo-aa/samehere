import { createSupabaseServer } from "@/lib/supabase/server";
import AdminInviteFlow from "./AdminInviteFlow";

export const metadata = { title: "Set up your admin wallet" };

export default async function AdminInvitePage() {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  return <AdminInviteFlow email={user?.email ?? ""} />;
}
