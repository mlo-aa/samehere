import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServer } from "@/lib/supabase/server";
import { registerPasskey } from "@/server/passkeys";
import { passkeyContext, passkeyError } from "@/server/passkeyHttp";

const Body = z.object({ response: z.object({ id: z.string().max(1400), rawId: z.string().max(1400), type: z.literal("public-key"), response: z.object({ clientDataJSON: z.string().max(4000), attestationObject: z.string().max(20_000), transports: z.array(z.string()).optional() }).passthrough(), clientExtensionResults: z.record(z.string(), z.unknown()).default({}), authenticatorAttachment: z.string().optional() }).passthrough() });

export async function POST(request: Request) {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const ctx = await passkeyContext(request, `user:${user.id}`);
  if (ctx instanceof NextResponse) return ctx;
  try {
    await registerPasskey(ctx.deps, ctx.rp, { id: user.id }, parsed.data.response as never);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) { return passkeyError(e); }
}
