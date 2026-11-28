import { NextResponse } from "next/server";
import { safeNext } from "@/lib/authForm";
import { createSupabaseServer } from "@/lib/supabase/server";

// Magic link landing: exchanges the code for a session cookie, then goes to `next` (same-origin paths only).
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"), origin);
  const supabase = await createSupabaseServer();
  if (supabase && code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${next}`);
  }
  return NextResponse.redirect(`${origin}/login?error=auth`);
}
