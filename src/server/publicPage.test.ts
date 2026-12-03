import { describe, expect, it } from "vitest";
import type { PublicDb } from "./publicReport";
import { loadPublicPage, slugFor } from "./publicPage";

type Row = Record<string, unknown>;
// A tiny fake of the service-role client that applies eq/in/not and records which columns each query asked for.
function fakeDb(tables: Record<string, Row[]>, asked: Record<string, string> = {}): PublicDb {
  return {
    from(table: string) {
      return {
        select(cols: string) {
          asked[table] = cols;
          let rows = tables[table] ?? [];
          const q = {
            eq(c: string, v: string) { rows = rows.filter((r) => String(r[c]) === v); return q; },
            in(c: string, v: string[]) { rows = rows.filter((r) => v.includes(r[c] as string)); return q; },
            not(c: string) { rows = rows.filter((r) => r[c] !== null && r[c] !== undefined); return q; },
            maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
            then: (ok: (v: { data: Row[]; error: null }) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
          };
          return q as never;
        },
      };
    },
  };
}
const org = { id: "o1", name: "Casa Común", description: "Un espacio", logo_path: "o1/logo-abc123abc123.png", asset: { code: "USDC", decimals: 7 }, chain: "stellar", public_page: true, declared_threshold: 2, slug: "casa-comun-a1b2" };
const tables = () => ({
  organizations: [org],
  incomes: [{ org_id: "o1", amount_units: "30000000000" }, { org_id: "o1", amount_units: "10000000000" }, { org_id: "o2", amount_units: "5" }],
  expenses: [
    { id: "e1", org_id: "o1", status: "pagado", amount_units: "10000000000", category: "venue", receipt_sha256: "ab".repeat(32), ai_extraction: { provider: "Salón SA", note: "secret" }, created_at: "2026-12-01T10:00:00Z", concept: "PRIVATE concept", payout_address: "GPRIVATE", requester_id: "m1" },
    { id: "e2", org_id: "o1", status: "propuesto", amount_units: "5", created_at: "2026-12-02T00:00:00Z" },
  ],
  proposals: [{ expense_id: "e1", execute_signature: "TX1", verified_at: "2026-12-03T12:00:00Z" }],
});
const explorer = (c: string, s: string) => `https://stellar.expert/explorer/testnet/tx/${s}`;

describe("public transparency page", () => {
  it("is null for an unknown slug, a bad slug, and a community that did not turn it on", async () => {
    expect(await loadPublicPage(fakeDb(tables()), "nope-xxxx", explorer)).toBeNull();
    expect(await loadPublicPage(fakeDb(tables()), "../etc", explorer)).toBeNull();
    const off = tables(); off.organizations = [{ ...org, public_page: false }];
    expect(await loadPublicPage(fakeDb(off), "casa-comun-a1b2", explorer)).toBeNull();
  });
  it("shows totals, verified payments and the explorer link, from this organization only", async () => {
    const p = await loadPublicPage(fakeDb(tables()), "casa-comun-a1b2", explorer, "https://x.supabase.co");
    expect(p?.totals).toEqual({ receivedUnits: "40000000000", paidUnits: "10000000000", availableUnits: "30000000000" });
    expect(p?.payments).toHaveLength(1);
    expect(p?.payments[0]).toMatchObject({ provider: "Salón SA", category: "venue", explorerUrl: "https://stellar.expert/explorer/testnet/tx/TX1", needed: 2 });
    expect(p?.logoUrl).toContain("/org-logos/o1/logo-abc123abc123.png");
  });
  it("never carries concepts, addresses, requester ids, notes, emails or files: only an allowlist of fields, receipt as hash", async () => {
    const asked: Record<string, string> = {};
    const p = await loadPublicPage(fakeDb(tables(), asked), "casa-comun-a1b2", explorer);
    const json = JSON.stringify(p);
    for (const secret of ["PRIVATE concept", "GPRIVATE", "m1", "secret", "@"]) expect(json).not.toContain(secret);
    expect(json).toContain("ab".repeat(32));
    expect(asked.expenses).not.toMatch(/concept|payout_address|requester|receipt_path/);
    expect(asked.organizations).not.toMatch(/created_by|multisig|email/);
  });
  it("slugs are readable, accent-free and valid", () => {
    expect(slugFor("Casa Común!", () => "a1b2")).toBe("casa-comun-a1b2");
    expect(slugFor("¡¡¡", () => "z")).toBe("community-z000");
  });
});
