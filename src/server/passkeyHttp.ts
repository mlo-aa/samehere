// Shared by the passkey routes: the RP of this request, the service-role stores, and a rate limit shared by every server instance.
import "server-only";
import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { PasskeyError, type Deps, type Rp } from "./passkeys";
import { resolveRp } from "./passkeyRp";
import { supabaseChallengeStore, supabasePasskeyStore } from "./passkeyStores";
import { takeRateLimit } from "./sharedRateLimit";

export const PASSKEY_RATE_LIMIT = { max: 30, windowSeconds: 60 };

export async function passkeyContext(request: Request, key: string): Promise<{ rp: Rp; deps: Deps } | NextResponse> {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const rp = resolveRp(host);
  if (!rp) return NextResponse.json({ error: "Passkeys are not available on this address.", code: "invalid" }, { status: 400 });
  const admin = createSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  const verdict = await takeRateLimit(admin, `passkey:${key}`, PASSKEY_RATE_LIMIT.max, PASSKEY_RATE_LIMIT.windowSeconds);
  if (verdict === "error") return NextResponse.json({ error: "Try again in a moment." }, { status: 503 }); // cannot count: refuse rather than run unlimited
  if (verdict === "limited") return NextResponse.json({ error: "Too many attempts. Wait a minute and try again." }, { status: 429 });
  return { rp, deps: { challenges: supabaseChallengeStore(admin), passkeys: supabasePasskeyStore(admin) } };
}
export const clientKey = (request: Request) => `ip:${(request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown"}`;

export function passkeyError(e: unknown): NextResponse {
  if (e instanceof PasskeyError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
}
