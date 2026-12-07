import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let user: { email: string; email_confirmed_at: string | null } | null = null;
const adminDb = vi.fn((): object | null => null);
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServer: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdmin: () => adminDb() }));
const loadMetrics = vi.fn();
vi.mock("@/server/metricsData", () => ({ loadMetrics: (...a: unknown[]) => loadMetrics(...a) }));
const notFound = vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); });
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({ notFound: () => notFound() }));

import { GET } from "./export/route";
import { getMetricsViewer } from "@/server/metricsAccess";

const req = (q = "") => new Request(`https://samehereapp.vercel.app/admin/metrics/export${q}`);

beforeEach(() => {
  user = null; loadMetrics.mockReset(); notFound.mockClear(); adminDb.mockReset(); adminDb.mockReturnValue(null);
  process.env.METRICS_ALLOWED_EMAILS = "boss@x.com, second@x.com";
});

describe("metrics access: not authorized = 404", () => {
  it("nobody signed in -> 404 and no data read", async () => {
    const r = await GET(req());
    expect(r.status).toBe(404);
    expect(await r.text()).not.toMatch(/section|summary/);
    expect(loadMetrics).not.toHaveBeenCalled();
  });
  it("signed in but not on the list -> 404, not 403", async () => {
    user = { email: "member@x.com", email_confirmed_at: "2026-01-01" };
    const r = await GET(req("?range=all"));
    expect(r.status).toBe(404);
    expect(loadMetrics).not.toHaveBeenCalled();
  });
  it("unconfirmed email on the list -> 404", async () => {
    user = { email: "boss@x.com", email_confirmed_at: null };
    expect((await GET(req())).status).toBe(404);
  });
  it("list missing or empty -> nobody gets in, not even a would-be admin", async () => {
    user = { email: "boss@x.com", email_confirmed_at: "2026-01-01" };
    delete process.env.METRICS_ALLOWED_EMAILS;
    expect((await GET(req())).status).toBe(404);
    process.env.METRICS_ALLOWED_EMAILS = " , ";
    expect((await GET(req())).status).toBe(404);
    expect(await getMetricsViewer()).toBeNull();
  });
  it("an allowed email passes the gate (case-insensitive); without a service key the route says 503, not data", async () => {
    user = { email: "Boss@X.com", email_confirmed_at: "2026-01-01" };
    expect(await getMetricsViewer()).not.toBeNull();
    expect((await GET(req())).status).toBe(503);
  });
  it("an allowed email gets a CSV that is never cached", async () => {
    user = { email: "boss@x.com", email_confirmed_at: "2026-01-01" };
    adminDb.mockReturnValue({});
    loadMetrics.mockResolvedValue({ generatedAt: "2026-12-09T12:00:00.000Z", range: "7d", includeTests: true, asset: { code: "USDC", decimals: 7 }, contracts: { total: 0, inRange: 0, v2: 0, v1: 0, estimated: 0, items: [] }, tx: { payments: 0, deposits: 0, rotations: 0, approvalsMin: 0, items: [] }, volume: { paidUnits: "0", depositedUnits: "0", totalUnits: "0" }, people: { users: 0, usersInRange: 0, wallets: 0, walletsInRange: 0, admins: 0, orgs: 0, orgsInRange: 0, perOrg: [] }, activity: { active7: 0, active30: 0, activeOrgs: 0 }, growth: { users: [], orgs: [], weeks: 4 } });
    const r = await GET(req("?range=7d&tests=1"));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/csv");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-disposition")).toContain("samehere-metrics-7d-2026-12-09.csv");
    expect(loadMetrics).toHaveBeenCalledWith("7d", true, expect.anything());
  });
});
