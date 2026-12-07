import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn(), signIn = vi.fn(), createUser = vi.fn(), rpc = vi.fn(), find = vi.fn(), limit = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdmin: () => ({ rpc: (...a: unknown[]) => rpc(...a), auth: { admin: { createUser } } }) }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServer: async () => ({ auth: { getUser, signInWithPassword: signIn } }) }));
vi.mock("@/server/appInvites", () => ({ findAppInvite: (...a: unknown[]) => find(...a), clientIp: () => "1.2.3.4" }));
vi.mock("@/server/sharedRateLimit", () => ({ takeRateLimit: (...a: unknown[]) => limit(...a) }));
const { POST } = await import("./route");

const call = (body: unknown) => POST(new Request("http://x/api/invites/accept", { method: "POST", body: JSON.stringify(body) }));
const creds = { email: "Ana@X.test", password: "supersecret" };
beforeEach(() => {
  vi.clearAllMocks();
  find.mockResolvedValue({ id: "inv-1", orgId: "org-1", email: null });
  limit.mockResolvedValue("ok");
  getUser.mockResolvedValue({ data: { user: null } });
  createUser.mockResolvedValue({ error: null });
  signIn.mockResolvedValue({ data: { user: { id: "u1", email: "ana@x.test" } }, error: null });
  rpc.mockResolvedValue({ data: "org-1", error: null });
});

describe("POST /api/invites/accept", () => {
  it("sign up: creates a CONFIRMED account on the server (no email is sent), signs in and redeems for that user", async () => {
    const res = await call({ input: "ABCD2345", mode: "signup", ...creds });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, orgId: "org-1", next: "/orgs/org-1" });
    expect(createUser).toHaveBeenCalledWith({ email: "ana@x.test", password: "supersecret", email_confirm: true });
    expect(rpc).toHaveBeenCalledWith("accept_app_invite", { _invite: "inv-1", _user: "u1" });
  });
  it("an unknown, used or expired invitation is a 404 and nothing is created", async () => {
    find.mockResolvedValueOnce(null);
    expect((await call({ input: "ABCD2345", mode: "signup", ...creds })).status).toBe(404);
    expect(createUser).not.toHaveBeenCalled();
  });
  it("an invitation locked to another email is refused before any account is created", async () => {
    find.mockResolvedValueOnce({ id: "inv-1", orgId: "org-1", email: "someone@else.test" });
    expect((await call({ input: "ABCD2345", mode: "signup", ...creds })).status).toBe(403);
    expect(createUser).not.toHaveBeenCalled();
  });
  it("an existing account is told to sign in (409), a wrong password is a 401", async () => {
    createUser.mockResolvedValueOnce({ error: { code: "email_exists", message: "already registered" } });
    expect((await call({ input: "ABCD2345", mode: "signup", ...creds })).status).toBe(409);
    signIn.mockResolvedValueOnce({ data: { user: null }, error: { message: "bad" } });
    expect((await call({ input: "ABCD2345", mode: "signin", ...creds })).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("signed in already: redeems for the current user without asking for a password", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u9", email: "bea@x.test" } } });
    expect((await call({ input: "ABCD2345" })).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("accept_app_invite", { _invite: "inv-1", _user: "u9" });
    expect(createUser).not.toHaveBeenCalled();
  });
  it("logged out without credentials is a 401; a code taken a moment ago (rpc returns nothing) is a 410; too many tries is a 429", async () => {
    expect((await call({ input: "ABCD2345" })).status).toBe(401);
    rpc.mockResolvedValueOnce({ data: null, error: null });
    expect((await call({ input: "ABCD2345", mode: "signin", ...creds })).status).toBe(410);
    limit.mockResolvedValueOnce("limited");
    expect((await call({ input: "ABCD2345", mode: "signin", ...creds })).status).toBe(429);
  });
  it("an ADMIN invitation binds the account (accept_admin_invite) and sends the person to the wallet steps, not into the org", async () => {
    find.mockResolvedValueOnce({ kind: "admin", id: "adm-1", orgId: "org-1", email: null });
    const res = await call({ input: "ABCD2345", mode: "signup", ...creds });
    expect(await res.json()).toEqual({ ok: true, orgId: "org-1", next: "/app/admin-invite?org=org-1" });
    expect(rpc).toHaveBeenCalledWith("accept_admin_invite", { _invite: "adm-1", _user: "u1" });
    expect(rpc).not.toHaveBeenCalledWith("accept_app_invite", expect.anything());
  });
});
