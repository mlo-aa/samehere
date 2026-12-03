import { describe, expect, it } from "vitest";
import { activationOf } from "@/app/orgs/new/createOrgFlow";
import { classifyCreateError, stellarStatusOf, type StellarStatusInput } from "./pollarStellar";

const base: StellarStatusInput = { authenticated: true, wallet: null, notReady: false, creating: false, unavailable: false, createFailed: false };

describe("stellarStatusOf", () => {
  it("no session is signed_out; a session without a STELLAR wallet is missing (the Solana-only login)", () => {
    expect(stellarStatusOf({ ...base, authenticated: false })).toBe("signed_out");
    expect(stellarStatusOf(base)).toBe("missing");
  });
  it("while the wallet is being created, or its account is still being set up, it is creating", () => {
    expect(stellarStatusOf({ ...base, creating: true })).toBe("creating");
    expect(stellarStatusOf({ ...base, wallet: { provisioning: "CREATING" }, notReady: true })).toBe("creating");
  });
  it("a usable wallet is ready; provisioning FAILED is failed even if it has an address", () => {
    expect(stellarStatusOf({ ...base, wallet: { provisioning: "READY" } })).toBe("ready");
    expect(stellarStatusOf({ ...base, wallet: {} })).toBe("ready"); // older sessions carry no provisioning field
    expect(stellarStatusOf({ ...base, wallet: { provisioning: "FAILED" }, notReady: true })).toBe("failed");
  });
  it("after a failed attempt: unavailable when the app cannot create it, failed otherwise", () => {
    expect(stellarStatusOf({ ...base, unavailable: true })).toBe("unavailable");
    expect(stellarStatusOf({ ...base, createFailed: true })).toBe("failed");
  });
  it("classifies createWallet errors by Pollar's code", () => {
    expect(classifyCreateError({ code: "SDK_WALLET_PROVISIONING_DISABLED" })).toBe("unavailable");
    expect(classifyCreateError({ code: "SDK_WALLET_PROVISIONING_UNSUPPORTED" })).toBe("unavailable");
    expect(classifyCreateError({ code: "NETWORK" })).toBe("failed");
    expect(classifyCreateError(new Error("boom"))).toBe("failed");
    expect(classifyCreateError(null)).toBe("failed");
  });
});

describe("activationOf (what step 2 shows)", () => {
  it("loading until the SDK is ready, whatever the status", () => {
    for (const s of ["signed_out", "missing", "creating", "ready", "failed", "unavailable"] as const) expect(activationOf({ ready: false, stellarStatus: s })).toBe("loading");
  });
  it("then maps creating, failed and unavailable, and everything else is the plain button", () => {
    expect(activationOf({ ready: true, stellarStatus: "creating" })).toBe("creating");
    expect(activationOf({ ready: true, stellarStatus: "failed" })).toBe("failed");
    expect(activationOf({ ready: true, stellarStatus: "unavailable" })).toBe("unavailable");
    expect(activationOf({ ready: true, stellarStatus: "signed_out" })).toBe("idle");
    expect(activationOf({ ready: true, stellarStatus: "missing" })).toBe("idle");
  });
});
