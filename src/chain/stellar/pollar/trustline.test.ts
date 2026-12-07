import { Keypair, TransactionBuilder, Networks, type Operation, type Transaction } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { USDC_TRUSTLINE } from "./prepare";
import { addUsdcTrustline } from "./trustline";

const G = Keypair.random().publicKey();
const okJson = (body: unknown) => ({ ok: true, status: 200, json: async () => body });

describe("addUsdcTrustline", () => {
  it("builds a changeTrust for Circle's testnet USDC with the account's next sequence, has it signed, and submits the signed XDR to Horizon", async () => {
    const posted: { url: string; body: string }[] = [];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") { posted.push({ url, body: String(init.body) }); return okJson({}); }
      return okJson({ sequence: "41" });
    }) as unknown as typeof fetch;
    let built = "";
    await addUsdcTrustline(G, async (xdr) => { built = xdr; return `${xdr}`; }, fetcher);
    const tx = TransactionBuilder.fromXDR(built, Networks.TESTNET) as Transaction;
    expect(tx.source).toBe(G);
    expect(tx.sequence).toBe("42");
    const op = tx.operations[0] as Operation.ChangeTrust;
    expect(op.type).toBe("changeTrust");
    expect((op.line as { code: string; issuer: string }).code).toBe(USDC_TRUSTLINE.code);
    expect((op.line as { code: string; issuer: string }).issuer).toBe(USDC_TRUSTLINE.issuer);
    expect(posted).toHaveLength(1);
    expect(posted[0].url).toBe("https://horizon-testnet.stellar.org/transactions");
    expect(decodeURIComponent(posted[0].body.replace(/^tx=/, ""))).toBe(built);
  });
  it("fails when Horizon cannot answer for the account, or refuses the transaction", async () => {
    await expect(addUsdcTrustline(G, async (x) => x, (async () => ({ ok: false, status: 503, json: async () => ({}) })) as unknown as typeof fetch)).rejects.toThrow(/503/);
    const refuse = (async (_u: string, init?: RequestInit) => (init?.method === "POST" ? { ok: false, status: 400, json: async () => ({}) } : okJson({ sequence: "1" }))) as unknown as typeof fetch;
    await expect(addUsdcTrustline(G, async (x) => x, refuse)).rejects.toThrow(/400/);
  });
});
