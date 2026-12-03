// Shared by the passkey routes: the RP of this request, the service-role stores, and a small rate limit.
import "server-only";
import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createRateLimiter } from "./rateLimit";
import { PasskeyError, type Deps, type Rp } from "./passkeys";
import { resolveRp } from "./passkeyRp";
import { supabaseChallengeStore, supabasePasskeyStore } from "./passkeyStores";

const limiter = createRateLimiter(30, 60_000);

export function passkeyContext(request: Request, key: string): { rp: Rp; deps: Deps } | NextResponse {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const rp = resolveRp(host);
  if (!rp) return NextResponse.json({ error: "Passkeys are not available on this address.", code: "invalid" }, { status: 400 });
  const admin = createSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
  if (!limiter.take(key)) return NextResponse.json({ error: "Too many attempts. Wait a minute and try again." }, { status: 429 });
  return { rp, deps: { challenges: supabaseChallengeStore(admin), passkeys: supabasePasskeyStore(admin) } };
}
export const clientKey = (request: Request) => `ip:${(request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown"}`;

export function passkeyError(e: unknown): NextResponse {
  if (e instanceof PasskeyError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
}
