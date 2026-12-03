import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const claim = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServer: async () => ({ auth: { getUser } }) }));
vi.mock("@/server/invites", () => ({ claimInvitesFor: (...a: unknown[]) => claim(...a), getSessionAmr: async () => [{ method: "otp" }] }));
const { GET } = await import("./route");

const go = (q: string) => GET(new Request(`https://s.app/auth/claim${q}`));
beforeEach(() => { vi.clearAllMocks(); getUser.mockResolvedValue({ data: { user: { id: "u1", email_confirmed_at: "x" } } }); });

describe("GET /auth/claim", () => {
  it("claims the invitations of the signed-in mailbox with the session's amr, then goes to next", async () => {
    const res = await go("?next=%2Forgs%2F1");
    expect(claim).toHaveBeenCalledWith({ id: "u1", email_confirmed_at: "x" }, [{ method: "otp" }]);
    expect(res.headers.get("location")).toBe("https://s.app/orgs/1");
  });
  it("never redirects off the site", async () => {
    expect((await go("?next=https%3A%2F%2Fevil.test")).headers.get("location")).toBe("https://s.app/");
    expect((await go("?next=%2F%2Fevil.test")).headers.get("location")).toBe("https://s.app/");
  });
  it("without a session goes back to the login with an error and claims nothing", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const res = await go("");
    expect(res.headers.get("location")).toBe("https://s.app/login?error=auth");
    expect(claim).not.toHaveBeenCalled();
  });
});
