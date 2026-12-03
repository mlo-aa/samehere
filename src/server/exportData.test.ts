import { describe, expect, it } from "vitest";
import { buildExportRows, depositsIn, type RawExpense } from "./exportData";

const range = { fromDate: new Date("2026-12-01T00:00:00Z"), toExclusive: new Date("2027-01-01T00:00:00Z") };
const links = { origin: "https://app.test", orgId: "o1", explorerTx: (s: string) => `https://explorer.test/tx/${s}` };
const e = (o: Partial<RawExpense> & { id: string }): RawExpense => ({ concept: "Venue", amount_units: "100", status: "solicitado", category: "venue", created_at: "2026-12-05T10:00:00Z", receipt_path: "o1/e/f.pdf", requester: { display_name: "Ana" }, proposals: null, ...o });

describe("buildExportRows", () => {
  it("dates Paid requests by the verified payment and the rest by the request date, filtered to the range", () => {
    const rows = buildExportRows([
      e({ id: "a", status: "pagado", created_at: "2026-11-20T00:00:00Z", proposals: { execute_signature: "sigA", verified_at: "2026-12-03T09:00:00Z" } }), // created before, paid inside
      e({ id: "b", status: "pagado", created_at: "2026-12-10T00:00:00Z", proposals: { execute_signature: "sigB", verified_at: "2027-01-02T00:00:00Z" } }), // paid after: out
      e({ id: "c", created_at: "2026-12-31T23:59:59Z" }),   // last second: in
      e({ id: "d", created_at: "2027-01-01T00:00:00Z" }),   // next instant: out
      e({ id: "e", created_at: "2026-11-30T23:59:59Z" }),   // before: out
    ], range, links);
    expect(rows.map((r) => [r.date, r.status])).toEqual([["2026-12-03", "pagado"], ["2026-12-31", "solicitado"]]);
  });
  it("links: the request page only when there is a receipt, the explorer only for verified payments", () => {
    const [paid, open, none] = buildExportRows([
      e({ id: "p", status: "pagado", created_at: "2026-12-02T00:00:00Z", proposals: [{ execute_signature: "sigP", verified_at: "2026-12-04T00:00:00Z" }] }),
      e({ id: "o", created_at: "2026-12-06T00:00:00Z", status: "propuesto", proposals: { execute_signature: "sigNotYet", verified_at: null } }),
      e({ id: "n", created_at: "2026-12-07T00:00:00Z", receipt_path: null }),
    ], range, links);
    expect(paid).toMatchObject({ receiptUrl: "https://app.test/orgs/o1/expenses/p", txUrl: "https://explorer.test/tx/sigP" });
    expect(open).toMatchObject({ receiptUrl: "https://app.test/orgs/o1/expenses/o", txUrl: null });
    expect(none).toMatchObject({ receiptUrl: null, txUrl: null });
  });
  it("de-duplicates requests that come from both queries, orders by date then id, and tolerates a missing requester", () => {
    const rows = buildExportRows([e({ id: "z", created_at: "2026-12-09T00:00:00Z", requester: null }), e({ id: "z", created_at: "2026-12-09T00:00:00Z" }), e({ id: "b", created_at: "2026-12-09T00:00:00Z" }), e({ id: "a", created_at: "2026-12-01T00:00:00Z" })], range, links);
    expect(rows.map((r) => r.date)).toEqual(["2026-12-01", "2026-12-09", "2026-12-09"]);
    expect(rows[1].requester).toBe("Ana");
    expect(buildExportRows([e({ id: "q", requester: null })], range, links)[0].requester).toBe("—");
  });
});

describe("depositsIn", () => {
  it("uses the block time (or detection time) and the same half-open range", () => {
    const sum = depositsIn([
      { amount_units: "3000", block_time: "2026-12-02T00:00:00Z", detected_at: "2026-12-02T00:00:05Z" },
      { amount_units: "10", block_time: null, detected_at: "2026-12-31T23:59:59Z" },
      { amount_units: "999", block_time: "2026-11-30T23:59:59Z", detected_at: "2026-12-01T00:00:05Z" }, // block time wins: before the range
      { amount_units: "5", block_time: "2027-01-01T00:00:00Z", detected_at: "2027-01-01T00:00:05Z" },
    ], range);
    expect(sum).toBe(3010n);
  });
});
