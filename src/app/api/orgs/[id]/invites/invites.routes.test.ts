import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
type Row = { id: string; org_id: string; created_by: string; email: string | null };
let rows: Row[] = [];
let isMember = false;
const calls: string[] = [];

// A tiny fake of the service-role client: records the filters used and applies them to an in-memory table.
function deleteChain(table: string) {
  const filters: Record<string, string> = {};
  const chain = {
    eq(col: string, val: string) { filters[col] = val; return chain; },
    is() { return chain; }, // used_at is null
    select() {
      // Only the app "invites" table has rows here; the legacy table is empty.
      const hit = table === "invites" ? rows.filter((r) => Object.entries(filters).every(([k, v]) => (r as unknown as Record<string, string>)[k] === v)) : [];
      calls.push(`delete:${table}:${Object.keys(filters).sort().join(",")}`);
      rows = rows.filter((r) => !hit.includes(r));
      return Promise.resolve({ data: hit.map((h) => ({ id: h.id })), error: null });
    },
  };
  return chain;
}
const admin = {
  rpc: vi.fn(async () => ({ data: isMember, error: null })),
  from: (table: string) => ({
    delete: () => deleteChain(table),
    insert: (row: Record<string, unknown>) => { calls.push(`insert:${Object.keys(row).sort().join(",")}`); rows.push({ id: `i${rows.length + 1}`, ...row } as unknown as Row); return Promise.resolve({ error: null }); },
  }),
};
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdmin: () => admin }));
vi.mock("@/server/context", () => ({ getAdminContext: vi.fn(async (org: string) => ({ user: { id: "admin-1" }, org: { id: org, name: "Casa" } })) }));

const { POST } = await import("./route");
const { DELETE } = await import("./[inviteId]/route");
const ctx = (id: string, inviteId?: string) => ({ params: Promise.resolve({ id, inviteId }) }) as never;
const post = (org: string, body: unknown) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), ctx(org));

beforeEach(() => { rows = [{ id: "inv-b", org_id: "orgB", created_by: "admin-1", email: "x@x.co" }, { id: "inv-a", org_id: "orgA", created_by: "admin-1", email: "y@x.co" }, { id: "inv-a2", org_id: "orgA", created_by: "other-admin", email: null }]; isMember = false; calls.length = 0; admin.rpc.mockClear(); });

describe("DELETE /invites/[inviteId]", () => {
  it("an invitation id from ANOTHER organization is 404 and nothing is deleted", async () => {
    const res = await DELETE(new Request("http://x", { method: "DELETE" }), ctx("orgA", "inv-b"));
    expect(res.status).toBe(404);
    expect(rows.map((r) => r.id).sort()).toEqual(["inv-a", "inv-a2", "inv-b"]);
  });
  it("always filters by organization and by the admin who made it; another admin's invitation is 404 too", async () => {
    expect((await DELETE(new Request("http://x", { method: "DELETE" }), ctx("orgA", "inv-a2"))).status).toBe(404);
    expect((await DELETE(new Request("http://x", { method: "DELETE" }), ctx("orgA", "inv-a"))).status).toBe(200);
    // each revoke looks in the app invitations first (org + admin who made it), then in the legacy table
    expect(calls).toEqual(["delete:invites:created_by,id,org_id", "delete:pending_invites:id,invited_by,org_id", "delete:invites:created_by,id,org_id"]);
    expect(rows.map((r) => r.id).sort()).toEqual(["inv-a2", "inv-b"]);
  });
});

describe("POST /invites", () => {
  it("creates the invitation through the server with org and inviter set by the server", async () => {
    const res = await post("orgA", { email: "New@X.co", role: "lector" });
    expect(res.status).toBe(200);
    expect(rows.at(-1)).toMatchObject({ org_id: "orgA", created_by: "admin-1", email: "new@x.co" });
    expect(calls).toContain("insert:code_hash,created_by,email,expires_at,org_id,role,token_hash");
  });
  it("the email is optional: without it the invitation is for anyone with the link", async () => {
    expect((await post("orgA", { role: "solicitante", email: "" })).status).toBe(200);
    expect(rows.at(-1)).toMatchObject({ email: null });
    expect(admin.rpc).not.toHaveBeenCalled();
  });
  it("returns a link on the current host plus the code, and stores only hashes, never the token", async () => {
    const body = await (await post("orgA", { role: "lector" })).json() as { link: string; org: string; code: string; expiresAt: string };
    const token = body.link.split("/invite/")[1];
    expect(body.link.startsWith("http://x/invite/")).toBe(true);
    expect(body.org).toBe("Casa");
    expect(body.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(token.startsWith(body.code.replace("-", ""))).toBe(true);
    expect(new Date(body.expiresAt).getTime() - Date.now()).toBeGreaterThan(6.9 * 86400000);
    const stored = rows.at(-1) as unknown as { token_hash: string; code_hash: string };
    expect(stored.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.code_hash).toMatch(/^[0-9a-f]{64}$/);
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
