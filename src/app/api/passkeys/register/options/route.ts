import { NextResponse } from "next/server";
import { createSupabaseServer } from "@/lib/supabase/server";
import { registrationOptions } from "@/server/passkeys";
import { passkeyContext, passkeyError } from "@/server/passkeyHttp";

// A signed-in user asks to add a passkey: we issue a one-time challenge tied to them.
export async function POST(request: Request) {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!user?.email) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const ctx = await passkeyContext(request, `user:${user.id}`);
  if (ctx instanceof NextResponse) return ctx;
  try {
    return NextResponse.json(await registrationOptions(ctx.deps, ctx.rp, { id: user.id, email: user.email }));
  } catch (e) { return passkeyError(e); }
}
