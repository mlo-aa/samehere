import { describe, expect, it, vi } from "vitest";
import type { PollarDirectory, PollarLookup } from "./pollarDirectory";
import { PollarSignInError, confirmPollarIdentity } from "./pollarSignIn";

vi.mock("server-only", () => ({}));
const G = "G" + "A".repeat(55), OTHER = "G" + "B".repeat(55);
const dir = (r: PollarLookup): PollarDirectory => ({ byEmail: async () => r });
const found = (over: Partial<Extract<PollarLookup, { status: "found" }>> = {}): PollarLookup => ({ status: "found", email: "ana@example.com", wallet: G, verified: true, providers: ["email"], ...over });
const code = async (p: Promise<unknown>) => { try { await p; return "ok"; } catch (e) { return e instanceof PollarSignInError ? e.code : "other"; } };

describe("confirmPollarIdentity: the email the browser claims is only believed when Pollar says it owns that wallet", () => {
  it("returns the normalized email when Pollar verified it and it owns this very wallet", async () => {
    expect(await confirmPollarIdentity(dir(found()), "  Ana@Example.com ", G)).toBe("ana@example.com");
  });
  it("another person's email with my wallet is refused (wallet_mismatch)", async () => {
    expect(await code(confirmPollarIdentity(dir(found({ wallet: OTHER })), "ana@example.com", G))).toBe("wallet_mismatch");
  });
  it("an email Pollar did not verify (GitHub, wallet) is refused", async () => {
    expect(await code(confirmPollarIdentity(dir(found({ verified: false, providers: ["email", "github"] })), "ana@example.com", G))).toBe("email_unverified");
  });
  it("unknown to Pollar, or Pollar unreachable, or no secret key: each has its own code and none signs anyone in", async () => {
    expect(await code(confirmPollarIdentity(dir({ status: "not_found" }), "ana@example.com", G))).toBe("not_found");
    expect(await code(confirmPollarIdentity(dir({ status: "unavailable" }), "ana@example.com", G))).toBe("unavailable");
    expect(await code(confirmPollarIdentity(null, "ana@example.com", G))).toBe("not_configured");
  });
  it("an invalid email never reaches Pollar", async () => {
    const byEmail = vi.fn();
    expect(await code(confirmPollarIdentity({ byEmail } as unknown as PollarDirectory, "not-an-email", G))).toBe("invalid_email");
    expect(byEmail).not.toHaveBeenCalled();
  });
});
