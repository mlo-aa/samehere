import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

let user: { email: string; email_confirmed_at: string | null } | null = null;
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser: async () => ({ data: { user } }) } }) }));
vi.mock("@/lib/supabase/env", () => ({ getSupabaseEnv: () => ({ url: "https://x.supabase.co", anonKey: "k" }) }));

import { proxy } from "./proxy";

const call = (path: string, cookie = true) => proxy(new NextRequest(`https://samehereapp.vercel.app${path}`, cookie ? { headers: { cookie: "sb-abc-auth-token=1" } } : {}));
const rewrittenTo404 = (r: Response) => r.headers.get("x-middleware-rewrite")?.endsWith("/__not_found") === true;

describe("proxy: /admin is a 404 for everyone not on the list", () => {
  process.env.METRICS_ALLOWED_EMAILS = "boss@x.com";
  it("no session -> rewritten to the 404 page (not a login redirect)", async () => {
    const r = await call("/admin/metrics", false);
    expect(rewrittenTo404(r)).toBe(true);
    expect(r.status).not.toBe(307);
  });
  it("signed in, not on the list -> 404 for the page and for the export", async () => {
    user = { email: "member@x.com", email_confirmed_at: "2026-01-01" };
    expect(rewrittenTo404(await call("/admin/metrics"))).toBe(true);
    expect(rewrittenTo404(await call("/admin/metrics/export?range=all"))).toBe(true);
  });
  it("on the list -> passes through", async () => {
    user = { email: "boss@x.com", email_confirmed_at: "2026-01-01" };
    const r = await call("/admin/metrics");
    expect(rewrittenTo404(r)).toBe(false);
    expect(r.status).toBe(200);
  });
});
