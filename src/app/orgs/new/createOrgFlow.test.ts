import { describe, expect, it } from "vitest";
import { createProblem, humanError, isFundingError } from "./createOrgFlow";

const ok = { name: "Orbit", displayName: "Ana", walletReady: true, threshold: 2, admins: 3 };
const t = (k: string) => k;

describe("createProblem", () => {
  it("lets a complete form through (2 of 3 by default)", () => expect(createProblem(ok)).toBeNull());
  it("asks for the names first", () => {
    expect(createProblem({ ...ok, name: "  " })?.kind).toBe("name");
    expect(createProblem({ ...ok, displayName: "" })?.kind).toBe("name");
  });
  it("waits for the wallet to be ready", () => expect(createProblem({ ...ok, walletReady: false })?.kind).toBe("wallet"));
  it("refuses a team that makes no sense", () => {
    expect(createProblem({ ...ok, threshold: 4 })?.kind).toBe("team");
    expect(createProblem({ ...ok, threshold: 0 })?.kind).toBe("team");
    expect(createProblem({ ...ok, admins: 0, threshold: 0 })?.kind).toBe("team");
    expect(createProblem({ ...ok, admins: 8 })?.kind).toBe("team");
    expect(createProblem({ ...ok, admins: 1, threshold: 1 })).toBeNull();
  });
});

describe("errors", () => {
  it("recognises a funding problem", () => {
    expect(isFundingError(new Error("tx_insufficient_balance"))).toBe(true);
    expect(isFundingError(new Error("nope"))).toBe(false);
  });
  it("never shows technical text", () => {
    expect(humanError(new Error("HostError: Error(Contract, #3) at simulate"), t)).toBe("We could not create it right now. Try again in a moment.");
    expect(humanError(new Error("User rejected the request"), t)).toMatch(/cancelled/);
    expect(humanError(new Error("That community already exists"), t)).toBe("That community already exists");
  });
});
