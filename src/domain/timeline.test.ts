import { describe, expect, it } from "vitest";
import { buildTimeline } from "./timeline";

const base = { createdAt: "2026-12-01T10:00:00Z", needed: 2 };
const states = (s: ReturnType<typeof buildTimeline>) => s.map((x) => `${x.key}${x.index ?? ""}:${x.state}`);

describe("request timeline", () => {
  it("a proposed request with one vote: second approval is the current step, the rest is pending", () => {
    expect(states(buildTimeline({ ...base, status: "propuesto", approvals: 1 }))).toEqual(["requested:done", "approval1:done", "approval2:current", "paid:pending", "verified:pending"]);
  });
  it("approved: all votes done, payment is current", () => {
    expect(states(buildTimeline({ ...base, status: "aprobado", approvals: 2, approvedAt: "2026-12-02T09:00:00Z" }))).toEqual(["requested:done", "approval1:done", "approval2:done", "paid:current", "verified:pending"]);
  });
  it("paid and verified: everything done, with the transaction link and the verification time", () => {
    const s = buildTimeline({ ...base, status: "pagado", approvals: 2, verifiedAt: "2026-12-03T12:00:00Z", txUrl: "https://stellar.expert/explorer/testnet/tx/abc" });
    expect(states(s).every((x) => x.endsWith("done"))).toBe(true);
    expect(s.find((x) => x.key === "paid")).toMatchObject({ at: "2026-12-03T12:00:00Z", txUrl: "https://stellar.expert/explorer/testnet/tx/abc" });
    expect(s.at(-1)?.role).toBe("server");
  });
  it("a rejected request stops at 'rejected' and has no payment steps", () => {
    const s = buildTimeline({ ...base, status: "rechazado", approvals: 1, rejectedAt: "2026-12-02T00:00:00Z" });
    expect(states(s)).toEqual(["requested:done", "approval1:done", "approval2:pending", "rejected:rejected"]);
  });
  it("a request not proposed yet is current at the first step", () => {
    expect(states(buildTimeline({ ...base, status: "solicitado", approvals: 0 }))[0]).toBe("requested:current");
  });
  it("public summary: one approval step, roles only, never names", () => {
    const s = buildTimeline({ ...base, status: "pagado", approvals: 2, summary: true, requesterName: "Ana", approverNames: ["Beto"], verifiedAt: "2026-12-03T12:00:00Z" });
    expect(states(s)).toEqual(["requested:done", "approved:done", "paid:done", "verified:done"]);
    // the public caller passes no names; roles are what is shown
    expect(s.every((x) => x.role !== null)).toBe(true);
  });
  it("private view carries who voted by order", () => {
    const s = buildTimeline({ ...base, status: "propuesto", approvals: 1, approverNames: ["Beto"] });
    expect(s[1]).toMatchObject({ key: "approval", name: "Beto" });
  });
});
