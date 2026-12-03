import { describe, expect, it } from "vitest";
import { createProblem, defaultChain, humanError, type CreateInputs } from "./createOrgFlow";

const ok: CreateInputs = { name: "Orbit", displayName: "Ana", hasWallet: true, chain: "stellar", mint: "", mintValid: false, team: "later", memberAddresses: ["G1"], addressValid: () => true };
const t = (k: string) => k;

describe("create community: what blocks the button", () => {
  it("is Stellar testnet by default, Solana only when Google/email sign-in is not configured", () => {
    expect(defaultChain(true)).toBe("stellar");
    expect(defaultChain(false)).toBe("solana");
  });
  it("needs the two names and a wallet, in that order", () => {
    expect(createProblem(ok)).toBeNull();
    expect(createProblem({ ...ok, name: "  " })?.kind).toBe("name");
    expect(createProblem({ ...ok, displayName: "" })?.kind).toBe("name");
    expect(createProblem({ ...ok, hasWallet: false })?.kind).toBe("wallet");
    expect(createProblem({ ...ok, name: "", hasWallet: false })?.kind).toBe("name");
  });
  it("Stellar never asks for a mint; Solana needs a valid one", () => {
    expect(createProblem({ ...ok, mintValid: false })).toBeNull();
    expect(createProblem({ ...ok, chain: "solana", mintValid: false })).toEqual({ kind: "advanced", key: "The USDC mint is not valid." });
    expect(createProblem({ ...ok, chain: "solana", mintValid: true })).toBeNull();
  });
  it("with all three wallets, each must be valid and different (advanced)", () => {
    const full = { ...ok, team: "full" as const };
    expect(createProblem({ ...full, memberAddresses: ["A", "B", "C"] })).toBeNull();
    expect(createProblem({ ...full, memberAddresses: ["A", "B", "bad"], addressValid: (a) => a !== "bad" })?.kind).toBe("advanced");
    expect(createProblem({ ...full, memberAddresses: ["A", "B", "A"] })?.kind).toBe("advanced");
  });
});

describe("humanError", () => {
  it("turns a cancelled approval into a friendly sentence", () => {
    expect(humanError(new Error("User rejected the request."), t)).toBe("You cancelled the approval. Try again when you are ready.");
  });
  it("keeps short readable server messages and hides technical ones", () => {
    expect(humanError(new Error("That name is already taken."), t)).toBe("That name is already taken.");
    expect(humanError(new Error("Simulation failed: {\"err\":{\"InstructionError\":[0,\"Custom\"]}}"), t)).toBe("We could not create it right now. Try again in a moment.");
    expect(humanError(new Error("x".repeat(200)), t)).toBe("We could not create it right now. Try again in a moment.");
    expect(humanError("weird", t)).toBe("We could not create it right now. Try again in a moment.");
  });
});
