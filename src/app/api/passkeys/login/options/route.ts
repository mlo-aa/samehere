import { NextResponse } from "next/server";
import { loginOptions } from "@/server/passkeys";
import { clientKey, passkeyContext, passkeyError } from "@/server/passkeyHttp";

// Public: signing in has no session yet. Discoverable credentials: no email is asked.
export async function POST(request: Request) {
  const ctx = await passkeyContext(request, clientKey(request));
  if (ctx instanceof NextResponse) return ctx;
  try { return NextResponse.json(await loginOptions(ctx.deps, ctx.rp)); } catch (e) { return passkeyError(e); }
}
