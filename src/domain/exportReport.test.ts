import { describe, expect, it } from "vitest";
import { buildCsv, csvCell, parseRange, totalsOf, type ExportHeader, type ExportLabels, type ExportRow } from "./exportReport";

const L: ExportLabels = {
  organization: "Organization", network: "Network", treasury: "Treasury", asset: "Asset", period: "Period", generated: "Generated", deposits: "Deposits",
  totalRequests: "Requests", totalRequested: "Requested", totalPaid: "Paid", totalPending: "Pending", totalRejected: "Rejected",
  date: "Date", requester: "Requester", category: "Category", description: "Description", amount: "Amount", status: "Status", receipt: "Receipt", transaction: "Transaction",
  statuses: { solicitado: "Requested", propuesto: "Awaiting approvals", aprobado: "Approved", pagado: "Paid", rechazado: "Rejected" },
};
const H: ExportHeader = { orgName: "Orbit, Community", network: "Solana devnet", treasuryAddress: "Vault111", assetCode: "USDC", decimals: 6, from: "2026-12-01", to: "2026-12-31", generatedAt: "2026-12-15T10:00:00Z", depositsUnits: "3000000000" };
const row = (o: Partial<ExportRow> = {}): ExportRow => ({ date: "2026-12-02", requester: "Ana", category: "venue", description: "Venue", amountUnits: "1000000000", status: "pagado", receiptUrl: "https://x.test/orgs/o/expenses/e", txUrl: "https://explorer.test/tx/abc", ...o });

describe("totalsOf", () => {
  it("separates paid, pending (any open status) and rejected, and sums everything requested", () => {
    const t = totalsOf([row(), row({ status: "solicitado", amountUnits: "5" }), row({ status: "propuesto", amountUnits: "7" }), row({ status: "aprobado", amountUnits: "11" }), row({ status: "rechazado", amountUnits: "13" })]);
    expect(t).toEqual({ count: 5, requested: 1000000036n, paid: 1000000000n, pending: 23n, rejected: 13n });
  });
  it("is exact beyond 2^53", () => {
    expect(totalsOf([row({ amountUnits: "9007199254740993" }), row({ amountUnits: "9007199254740993" })]).paid).toBe(18014398509481986n);
  });
});

describe("csvCell", () => {
  it("quotes commas, quotes and newlines", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(42)).toBe("42");
  });
  it("defuses spreadsheet formulas typed into a description", () => {
    for (const evil of ["=HYPERLINK(\"http://evil\")", "+1+1", "-2+3", "@SUM(A1)", "\t=1", "\r=1"]) expect(csvCell(evil).replace(/^"/, "")).toMatch(/^'/);
    expect(csvCell("Venue = 100")).toBe("Venue = 100"); // only a LEADING character matters
  });
});

describe("buildCsv", () => {
  const csv = buildCsv(H, [row(), row({ date: "2026-12-03", status: "solicitado", receiptUrl: null, txUrl: null, category: null, description: "=1+1", amountUnits: "250000" })], L);
  const lines = csv.replace(/^﻿/, "").split("\r\n");
  it("starts with a BOM, then the header block with the organization, network, treasury and totals", () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(lines.slice(0, 12)).toEqual([
      '"Orbit, Community"'.replace(/^/, "Organization,"), "Network,Solana devnet", "Treasury,Vault111", "Asset,USDC", "Period,2026-12-01 / 2026-12-31", "Generated,2026-12-15T10:00:00Z", "Deposits,3000",
      "Requests,2", "Requested,1000.25", "Paid,1000", "Pending,0.25", "Rejected,0",
    ]);
  });
  it("then a blank line, the column header and one row per request with translated status and both links", () => {
    expect(lines[12]).toBe("");
    expect(lines[13]).toBe("Date,Requester,Category,Description,Amount (USDC),Status,Receipt,Transaction");
    expect(lines[14]).toBe("2026-12-02,Ana,venue,Venue,1000,Paid,https://x.test/orgs/o/expenses/e,https://explorer.test/tx/abc");
    expect(lines[15]).toBe("2026-12-03,Ana,,'=1+1,0.25,Requested,,");
  });
  it("uses CRLF line ends and ends with one", () => { expect(csv.endsWith("\r\n")).toBe(true); expect(csv.split("\n").length).toBe(lines.length + 0); });
});

describe("parseRange", () => {
  const now = new Date("2026-12-15T12:00:00Z");
  it("accepts real dates in order and returns an exclusive end", () => {
    expect(parseRange("2026-12-01", "2026-12-31", now)).toMatchObject({ from: "2026-12-01", to: "2026-12-31", toExclusive: new Date("2027-01-01T00:00:00Z") });
    expect(parseRange("2026-12-05", "2026-12-05", now)).toMatchObject({ toExclusive: new Date("2026-12-06T00:00:00Z") });
  });
  it("refuses bad, reversed, huge and future ranges", () => {
    for (const [f, t] of [[null, "2026-12-01"], ["2026-02-30", "2026-03-01"], ["2026-13-01", "2026-12-01"], ["12/01/2026", "2026-12-31"], ["2026-12-10", "2026-12-01"], ["2025-01-01", "2026-12-31"], ["2027-06-01", "2027-06-10"]] as const) {
      expect(parseRange(f, t, now), `${f} ${t}`).toHaveProperty("error");
    }
  });
});

describe("buildCsv with the community profile", () => {
  it("adds the description under the organization when there is one, and nothing when there is not", () => {
    const withDesc = buildCsv({ ...H, description: "Neighbors, helping neighbors" }, [row()], L).split("\r\n");
    expect(withDesc[0]).toContain("Organization");
    expect(withDesc[1]).toBe('Description,"Neighbors, helping neighbors"');
    const without = buildCsv({ ...H, description: null }, [row()], L).split("\r\n");
    expect(without[1]).toContain("Network");
    expect(buildCsv(H, [row()], L)).toBe(buildCsv({ ...H, description: null }, [row()], L));
  });
  it("a description that looks like a formula is defused like any other cell", () => {
    expect(buildCsv({ ...H, description: "=HYPERLINK(\"x\")" }, [row()], L)).toContain("Description,\"'=HYPERLINK(\"\"x\"\")\"");
  });
});
