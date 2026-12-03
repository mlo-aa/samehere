import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyOtp = vi.fn();
const find = vi.fn();
const limit = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdmin: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServer: async () => ({ auth: { verifyOtp } }) }));
vi.mock("@/server/inviteLookup", () => ({ findInviteByToken: (...a: unknown[]) => find(...a) }));
vi.mock("@/server/sharedRateLimit", () => ({ takeRateLimit: (...a: unknown[]) => limit(...a) }));
const { POST } = await import("./route");

const call = (body: unknown) => POST(new Request("http://x/api/invite-link/verify", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => { vi.clearAllMocks(); find.mockResolvedValue({ email: "invited@org.test" }); limit.mockResolvedValue("ok"); verifyOtp.mockResolvedValue({ error: null }); });

describe("POST /api/invite-link/verify", () => {
  it("verifies the code against the INVITED address, never one sent by the client", async () => {
    const res = await call({ token: "t".repeat(43), code: "123456", email: "attacker@evil.test" });
    expect(res.status).toBe(200);
    expect(verifyOtp).toHaveBeenCalledWith({ email: "invited@org.test", token: "123456", type: "email" });
  });
  it("rejects anything that is not 6 digits before touching Supabase", async () => {
    for (const code of ["12345", "1234567", "abcdef", "12 456"]) expect((await call({ token: "t", code })).status).toBe(400);
    expect(verifyOtp).not.toHaveBeenCalled();
  });
  it("404 for an unknown invitation, 429 when tried too often", async () => {
    find.mockResolvedValueOnce(null);
    expect((await call({ token: "t", code: "123456" })).status).toBe(404);
    limit.mockResolvedValueOnce("limited");
    const res = await call({ token: "t", code: "123456" });
    expect(res.status).toBe(429);
    expect(verifyOtp).not.toHaveBeenCalled();
  });
  it("a wrong or expired code is a 400 with Supabase's code, so the page can explain it", async () => {
    verifyOtp.mockResolvedValue({ error: { message: "Token has expired or is invalid", code: "otp_expired" } });
    const res = await call({ token: "t", code: "123456" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "otp_expired" });
  });
});
