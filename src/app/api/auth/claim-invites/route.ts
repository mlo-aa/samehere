import { NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { claimInvitesFor } from "@/server/invites";

// Called by the login page right after a password sign-in (the magic-link route does the same on the server).
export async function POST() {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!user) return NextResponse.json({ joined: 0 });
  return NextResponse.json({ joined: await claimInvitesFor(user) });
}
