import { describe, expect, it } from "vitest";
import type { PublicDb } from "./publicReport";
import { loadPublicFund, loadPublicProfile, slugFor } from "./publicPage";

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
const F1 = "30000000-0000-4000-8000-000000000001", F2 = "30000000-0000-4000-8000-000000000002", F3 = "30000000-0000-4000-8000-000000000003";
const org = { id: "o1", name: "Casa Común", description: "Un espacio", logo_path: "o1/logo-abc123abc123.png", asset: { code: "USDC", decimals: 7 }, chain: "stellar", public_page: true, declared_threshold: 2, slug: "casa-comun-a1b2",
  links: [{ url: "https://casa.org" }, { url: "javascript:alert(1)" }, { url: "https://instagram.com/casa" }] };
const tables = () => ({
  organizations: [org],
  funds: [
    { id: F1, org_id: "o1", name: "Evento", description: "Fiesta", budget_units: "50000000000", public_profile: true, created_at: "2026-01-01" },
    { id: F2, org_id: "o1", name: "SECRET fund", description: "private", budget_units: null, public_profile: false, created_at: "2026-01-02" },
    { id: F3, org_id: "o2", name: "Other org", description: null, budget_units: null, public_profile: true, created_at: "2026-01-03" },
  ],
  incomes: [{ fund_id: F1, amount_units: "30000000000" }, { fund_id: F1, amount_units: "10000000000" }, { fund_id: F2, amount_units: "777" }, { fund_id: null, amount_units: "999" }],
  expenses: [
    { id: "e1", org_id: "o1", fund_id: F1, status: "pagado", amount_units: "10000000000", category: "venue", receipt_sha256: "ab".repeat(32), ai_extraction: { provider: "Salón SA", note: "secret" }, created_at: "2026-12-01T10:00:00Z", concept: "PRIVATE concept", payout_address: "GPRIVATE", requester_id: "m1" },
    { id: "e2", org_id: "o1", fund_id: F1, status: "propuesto", amount_units: "5", created_at: "2026-12-02T00:00:00Z" },
    { id: "e3", org_id: "o1", fund_id: F1, status: "pagado", amount_units: "8", category: "x", created_at: "2026-12-02T00:00:00Z" }, // paid but not verified on the chain
    { id: "e4", org_id: "o1", fund_id: F2, status: "pagado", amount_units: "555", category: "x", created_at: "2026-12-02T00:00:00Z" },
  ],
  proposals: [{ expense_id: "e1", execute_signature: "TX1", verified_at: "2026-12-03T12:00:00Z" }, { expense_id: "e3", execute_signature: "TX3", verified_at: null }, { expense_id: "e4", execute_signature: "TX4", verified_at: "2026-12-03T12:00:00Z" }],
  fund_photos: [{ fund_id: F1, path: "o1/" + F1 + "/photo-0123456789ab.webp", caption: "Cena", created_at: "2026-02-01" }],
  fund_metrics: [{ fund_id: F1, position: 1, value: "3", label: "eventos" }, { fund_id: F1, position: 0, value: "120", label: "personas" }],
});
const explorer = (c: string, s: string) => `https://stellar.expert/explorer/testnet/tx/${s}`;
const URL_ = "https://x.supabase.co";

describe("public profile", () => {
  it("is null for an unknown slug, a bad slug, and a community that did not turn it on", async () => {
    expect(await loadPublicProfile(fakeDb(tables()), "nope-xxxx", explorer)).toBeNull();
    expect(await loadPublicProfile(fakeDb(tables()), "../etc", explorer)).toBeNull();
    const off = tables(); off.organizations = [{ ...org, public_page: false }];
    expect(await loadPublicProfile(fakeDb(off), "casa-comun-a1b2", explorer)).toBeNull();
    expect(await loadPublicFund(fakeDb(off), "casa-comun-a1b2", F1, explorer)).toBeNull();
  });
  it("shows identity, safe links and ONLY the funds marked public, with received and spent (verified only)", async () => {
    const p = await loadPublicProfile(fakeDb(tables()), "casa-comun-a1b2", explorer, URL_);
    expect(p?.orgName).toBe("Casa Común");
    expect(p?.logoUrl).toContain("/org-logos/o1/logo-abc123abc123.png");
    expect(p?.links).toEqual([{ url: "https://casa.org", label: "casa.org" }, { url: "https://instagram.com/casa", label: "Instagram" }]);
    expect(p?.funds).toEqual([{ id: F1, name: "Evento", description: "Fiesta", budgetUnits: "50000000000", receivedUnits: "40000000000", spentUnits: "10000000000", paymentCount: 1 }]);
  });
  it("never reveals the total balance, available funds, unmarked funds or their amounts", async () => {
    const json = JSON.stringify(await loadPublicProfile(fakeDb(tables()), "casa-comun-a1b2", explorer));
    for (const secret of ["SECRET fund", "777", "999", "555", "available", "balance", "Other org"]) expect(json, secret).not.toContain(secret);
  });
});

describe("public fund", () => {
  it("is null for a fund that is not public or belongs to another community; same answer as not found", async () => {
    expect(await loadPublicFund(fakeDb(tables()), "casa-comun-a1b2", F2, explorer)).toBeNull();
    expect(await loadPublicFund(fakeDb(tables()), "casa-comun-a1b2", F3, explorer)).toBeNull();
    expect(await loadPublicFund(fakeDb(tables()), "casa-comun-a1b2", "not-a-uuid", explorer)).toBeNull();
  });
  it("carries figures, verified payments with the explorer link, photos and ordered metrics", async () => {
    const f = await loadPublicFund(fakeDb(tables()), "casa-comun-a1b2", F1, explorer, URL_);
    expect(f?.fund).toMatchObject({ receivedUnits: "40000000000", spentUnits: "10000000000", budgetUnits: "50000000000" });
    expect(f?.payments).toHaveLength(1);
    expect(f?.payments[0]).toMatchObject({ provider: "Salón SA", category: "venue", explorerUrl: "https://stellar.expert/explorer/testnet/tx/TX1", needed: 2 });
    expect(f?.photos).toEqual([{ url: `${URL_}/storage/v1/object/public/fund-photos/o1/${F1}/photo-0123456789ab.webp`, caption: "Cena" }]);
    expect(f?.metrics).toEqual([{ value: "120", label: "personas" }, { value: "3", label: "eventos" }]);
  });
  it("never carries concepts, addresses, requester ids, notes, emails or files: only an allowlist of fields, receipt as hash", async () => {
    const asked: Record<string, string> = {};
    const json = JSON.stringify(await loadPublicFund(fakeDb(tables(), asked), "casa-comun-a1b2", F1, explorer));
    for (const secret of ["PRIVATE concept", "GPRIVATE", "m1", "secret", "@"]) expect(json).not.toContain(secret);
    expect(json).toContain("ab".repeat(32));
    expect(asked.expenses).not.toMatch(/concept|payout_address|requester|receipt_path/);
    expect(asked.organizations).not.toMatch(/created_by|multisig|email/);
    expect(asked.fund_photos).not.toMatch(/org_id|id,/);
  });
});

describe("slugs", () => {
  it("are readable, accent-free and valid", () => {
    expect(slugFor("Casa Común!", () => "a1b2")).toBe("casa-comun-a1b2");
    expect(slugFor("¡¡¡", () => "z")).toBe("community-z000");
  });
});
