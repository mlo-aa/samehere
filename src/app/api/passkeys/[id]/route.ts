import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { supabasePasskeyStore } from "@/server/passkeyStores";

// Removes one of the signed-in user's own passkeys (the delete is scoped to their user id; RLS says the same).
export async function DELETE(_req: Request, ctx: RouteContext<"/api/passkeys/[id]">) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const supabase = await createSupabaseServer();
  const admin = createSupabaseAdmin();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!user || !admin) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const removed = await supabasePasskeyStore(admin).remove(user.id, id);
  return removed ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Passkey not found" }, { status: 404 });
}
