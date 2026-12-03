import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
type Row = { id: string; org_id: string; invited_by: string; email: string };
let rows: Row[] = [];
let isMember = false;
const calls: string[] = [];

// A tiny fake of the service-role client: records the filters used and applies them to an in-memory table.
function deleteChain() {
  const filters: Record<string, string> = {};
  const chain = {
    eq(col: string, val: string) { filters[col] = val; return chain; },
    select() {
      const hit = rows.filter((r) => Object.entries(filters).every(([k, v]) => (r as unknown as Record<string, string>)[k] === v));
      calls.push(`delete:${Object.keys(filters).sort().join(",")}`);
      rows = rows.filter((r) => !hit.includes(r));
      return Promise.resolve({ data: hit.map((h) => ({ id: h.id })), error: null });
    },
  };
  return chain;
}
const admin = {
  rpc: vi.fn(async () => ({ data: isMember, error: null })),
  from: () => ({
    delete: deleteChain,
    insert: (row: Omit<Row, "id">) => { calls.push(`insert:${Object.keys(row).sort().join(",")}`); rows.push({ id: `i${rows.length + 1}`, ...row }); return Promise.resolve({ error: null }); },
  }),
};
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdmin: () => admin }));
vi.mock("@/server/context", () => ({ getAdminContext: vi.fn(async (org: string) => ({ user: { id: "admin-1" }, org: { id: org, name: "Casa" } })) }));
vi.mock("@/i18n/server", () => ({ getLocale: async () => "es" }));
vi.mock("@/server/inviteEmail", () => ({ sendInviteEmail: vi.fn(async () => "disabled") }));

const { POST } = await import("./route");
const { DELETE } = await import("./[inviteId]/route");
const ctx = (id: string, inviteId?: string) => ({ params: Promise.resolve({ id, inviteId }) }) as never;
const post = (org: string, body: unknown) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), ctx(org));

beforeEach(() => { rows = [{ id: "inv-b", org_id: "orgB", invited_by: "admin-1", email: "x@x.co" }, { id: "inv-a", org_id: "orgA", invited_by: "admin-1", email: "y@x.co" }, { id: "inv-a2", org_id: "orgA", invited_by: "other-admin", email: "z@x.co" }]; isMember = false; calls.length = 0; admin.rpc.mockClear(); });

describe("DELETE /invites/[inviteId]", () => {
  it("an invitation id from ANOTHER organization is 404 and nothing is deleted", async () => {
    const res = await DELETE(new Request("http://x", { method: "DELETE" }), ctx("orgA", "inv-b"));
    expect(res.status).toBe(404);
    expect(rows.map((r) => r.id).sort()).toEqual(["inv-a", "inv-a2", "inv-b"]);
  });
  it("always filters by organization and by the admin who made it; another admin's invitation is 404 too", async () => {
    expect((await DELETE(new Request("http://x", { method: "DELETE" }), ctx("orgA", "inv-a2"))).status).toBe(404);
    expect((await DELETE(new Request("http://x", { method: "DELETE" }), ctx("orgA", "inv-a"))).status).toBe(200);
    expect(calls).toEqual(["delete:id,invited_by,org_id", "delete:id,invited_by,org_id"]);
    expect(rows.map((r) => r.id).sort()).toEqual(["inv-a2", "inv-b"]);
  });
});

describe("POST /invites", () => {
  it("creates the invitation through the server with org and inviter set by the server", async () => {
    const res = await post("orgA", { email: "New@X.co", role: "lector" });
    expect(res.status).toBe(200);
    expect(rows.at(-1)).toMatchObject({ org_id: "orgA", invited_by: "admin-1", email: "new@x.co" });
    expect(calls).toContain("insert:email,invited_by,org_id,role,token_hash");
  });
  it("returns a link built from the request origin and stores only its hash, never the token", async () => {
    const body = await (await post("orgA", { email: "new@x.co", role: "lector" })).json() as { link: string; org: string; emailed: string };
    const token = body.link.split("/invite/")[1];
    expect(body.link.startsWith("http://x/invite/")).toBe(true);
    expect(body).toMatchObject({ org: "Casa", emailed: "disabled" });
    const stored = (rows.at(-1) as unknown as { token_hash: string }).token_hash;
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(token);
  });
  it("someone who already belongs: 409 'Already a member', and nothing is created", async () => {
    isMember = true;
    const res = await post("orgA", { email: "bob@a.test", role: "lector" });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Already a member" });
    expect(calls).toEqual([]);
    expect(admin.rpc).toHaveBeenCalledWith("email_is_member", { _org: "orgA", _email: "bob@a.test" });
  });
  it("role admin and bad emails are rejected before anything runs", async () => {
    expect((await post("orgA", { email: "a@b.co", role: "admin" })).status).toBe(400);
    expect((await post("orgA", { email: "nope", role: "lector" })).status).toBe(400);
    expect(calls).toEqual([]);
  });
});
