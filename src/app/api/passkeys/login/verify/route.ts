import { NextResponse } from "next/server";
import { z } from "zod";
import { loginWithPasskey } from "@/server/passkeys";
import { clientKey, passkeyContext, passkeyError } from "@/server/passkeyHttp";
import { startSessionFor } from "@/server/passkeySession";

const Body = z.object({ response: z.object({ id: z.string().max(1400), rawId: z.string().max(1400), type: z.literal("public-key"), response: z.object({ clientDataJSON: z.string().max(4000), authenticatorData: z.string().max(4000), signature: z.string().max(2000), userHandle: z.string().max(400).optional() }).passthrough(), clientExtensionResults: z.record(z.string(), z.unknown()).default({}), authenticatorAttachment: z.string().optional() }).passthrough() });

// The server verifies the assertion, then creates the Supabase session of that user itself (cookies are set on this response).
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const ctx = await passkeyContext(request, clientKey(request));
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { userId } = await loginWithPasskey(ctx.deps, ctx.rp, parsed.data.response as never);
    await startSessionFor(userId);
    return NextResponse.json({ ok: true });
  } catch (e) { return passkeyError(e); }
}
