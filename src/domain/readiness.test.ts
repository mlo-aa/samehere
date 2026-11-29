import { describe, expect, it } from "vitest";
import { DEFAULT_TEAM, nextTeamStep, paymentReadiness } from "./readiness";

describe("paymentReadiness (declared 2 of 3)", () => {
  it("is ready only when the chain has all members and the declared threshold", () => {
    expect(paymentReadiness(DEFAULT_TEAM, { threshold: 2, members: 3 })).toEqual({ ready: true });
  });
  it("refuses a lone creator with threshold 1", () => {
    const r = paymentReadiness(DEFAULT_TEAM, { threshold: 1, members: 1 });
    expect(r.ready).toBe(false);
    expect(r).toMatchObject({ reason: "needs_members", missingMembers: 2 });
  });
  it("refuses 2 members at threshold 1, and 3 members at threshold 1", () => {
    expect(paymentReadiness(DEFAULT_TEAM, { threshold: 1, members: 2 })).toMatchObject({ ready: false, missingMembers: 1 });
    expect(paymentReadiness(DEFAULT_TEAM, { threshold: 1, members: 3 })).toMatchObject({ ready: false, reason: "threshold_too_low" });
  });
  it("allows a stricter chain than declared", () => {
    expect(paymentReadiness(DEFAULT_TEAM, { threshold: 3, members: 3 })).toEqual({ ready: true });
  });
  it("fails closed on nonsense", () => {
    for (const bad of [{ threshold: 0, members: 3 }, { threshold: 2, members: 0 }, { threshold: NaN, members: 3 }, { threshold: 1.5, members: 3 }]) {
      expect(paymentReadiness(DEFAULT_TEAM, bad)).toMatchObject({ ready: false, reason: "invalid" });
    }
    expect(paymentReadiness({ threshold: 4, members: 3 }, { threshold: 4, members: 3 })).toMatchObject({ ready: false });
  });
});

describe("nextTeamStep", () => {
  it("keeps the threshold until the last seat, then raises it with that member", () => {
    expect(nextTeamStep(DEFAULT_TEAM, { threshold: 1, members: 1 })).toEqual({ addMember: true, newThreshold: null });
    expect(nextTeamStep(DEFAULT_TEAM, { threshold: 1, members: 2 })).toEqual({ addMember: true, newThreshold: 2 });
  });
  it("does nothing when the team is full", () => {
    expect(nextTeamStep(DEFAULT_TEAM, { threshold: 2, members: 3 })).toEqual({ addMember: false, newThreshold: null });
  });
});
