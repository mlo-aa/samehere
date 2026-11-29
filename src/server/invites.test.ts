import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const rpc = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdmin: () => ({ rpc }) }));
const { claimInvitesFor } = await import("./invites");

const confirmed = { id: "u1", email_confirmed_at: "2026-01-01T00:00:00Z" };
beforeEach(() => { rpc.mockReset(); rpc.mockResolvedValue({ data: 2, error: null }); });

describe("claimInvitesFor", () => {
  it("with a password session it does not claim and does not touch the database", async () => {
    expect(await claimInvitesFor(confirmed, [{ method: "password", timestamp: 1 }])).toBe(0);
    expect(await claimInvitesFor(confirmed, undefined)).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("an unconfirmed email never reaches the database, even from a link", async () => {
    expect(await claimInvitesFor({ id: "u1", email_confirmed_at: null }, [{ method: "otp" }])).toBe(0);
    expect(await claimInvitesFor({ id: "u1" }, [{ method: "otp" }])).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("with an OTP or magic-link session it claims, once, for that user only", async () => {
    expect(await claimInvitesFor(confirmed, [{ method: "otp", timestamp: 1 }])).toBe(2);
    expect(await claimInvitesFor(confirmed, [{ method: "magiclink", timestamp: 1 }])).toBe(2);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith("accept_invites_for_user", { _user: "u1" });
  });
  it("a database failure returns 0 and never throws (signing in must not break)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await claimInvitesFor(confirmed, [{ method: "otp" }])).toBe(0);
    spy.mockRestore();
  });
});
