import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let chain: "stellar" | "solana" = "stellar";
const inserted: Record<string, unknown>[] = [];
vi.mock("@/server/context", () => ({
  getOrgContext: vi.fn(async () => ({
    org: { id: "o1", chain, asset: { code: "USDC", decimals: 7 } }, member: { id: "m1", role: "solicitante" },
    supabase: { from: () => ({ insert: (row: Record<string, unknown>) => { inserted.push(row); return { select: () => ({ single: async () => ({ data: { id: "e1" }, error: null }) }) }; } }) },
  })),
}));
const { POST } = await import("./route");

const G = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const SOL = "11111111111111111111111111111111";
const body = (over: Record<string, unknown> = {}) => ({
  fundId: "7b0f8c3e-6a45-4c0e-8f77-0f6b5f6e9a11", concept: "Venue", amountUnits: "100000000", payoutAddress: G,
  receipt: { fileName: "r.pdf", fileType: "application/pdf", fileSize: 1000, fields: { provider: "Salón", amountUnits: "100000000", currency: "USDC", date: "2026-01-02", category: "venue" } },
  ...over,
});
const post = (b: unknown) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(b) }), { params: Promise.resolve({ id: "o1" }) } as never);

beforeEach(() => { inserted.length = 0; chain = "stellar"; });

describe("POST /expenses: the payout address belongs to the organization's network", () => {
  it("a valid Stellar G address is accepted on a Stellar organization (it used to be rejected)", async () => {
    const res = await post(body());
    expect(res.status).toBe(201);
    expect(inserted[0]).toMatchObject({ payout_address: G });
  });
  it("a Solana address is refused on a Stellar organization, and a G address on a Solana one", async () => {
    expect((await post(body({ payoutAddress: SOL }))).status).toBe(422);
    chain = "solana";
    expect((await post(body())).status).toBe(422);
    expect((await post(body({ payoutAddress: SOL }))).status).toBe(201);
  });
  it("a receipt in another currency is compared in USDC with the rate sent, and not compared at all without one", async () => {
    const crc = { amountUnits: "31000000000", currency: "CRC" };
    const f = (over: Record<string, unknown>) => ({ ...body().receipt, fields: { ...body().receipt.fields, ...crc }, ...over });
    await post(body({ amountUnits: "62000000", receipt: f({}), fx: { rate: "0.002", source: "open.er-api.com", date: "2026-12-02" } })); // 3100 CRC x 0.002 = 6.2
    expect(inserted[0].ai_extraction).toMatchObject({ amount_matches_request: true, fx: { rate: "0.002" } });
    await post(body({ amountUnits: "62000000", receipt: f({}) }));
    expect(inserted[1].ai_extraction).not.toHaveProperty("amount_matches_request");
    await post(body({ amountUnits: "100000000", receipt: f({}), fx: { rate: "0.002", source: "manual", date: "2026-12-02" } }));
    expect(inserted[2].ai_extraction).toMatchObject({ amount_matches_request: false });
  });
});
