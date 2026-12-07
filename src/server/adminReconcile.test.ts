import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { reconcileAdminInvites } from "./adminReconcile";

const client = (result: { data: unknown; error: unknown } | Error) => ({ rpc: vi.fn(async () => { if (result instanceof Error) throw result; return result; }) });

describe("reconcileAdminInvites", () => {
  it("asks the database to finish the invitations of this user and reports how many", async () => {
    const c = client({ data: 2, error: null });
    expect(await reconcileAdminInvites(c as never, "u1")).toBe(2);
    expect(c.rpc).toHaveBeenCalledWith("reconcile_admin_invites", { _user: "u1" });
  });
  it("never breaks the page: no service key, an error or a throw all mean zero", async () => {
    expect(await reconcileAdminInvites(null, "u1")).toBe(0);
    expect(await reconcileAdminInvites(client({ data: null, error: { message: "boom" } }) as never, "u1")).toBe(0);
    expect(await reconcileAdminInvites(client(new Error("network")) as never, "u1")).toBe(0);
  });
});
