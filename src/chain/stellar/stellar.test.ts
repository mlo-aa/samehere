import { Address, Keypair, nativeToScVal } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { USDC_TESTNET, fromScVal, parseAssetId, sacAddress, scMemo, usdcTestnetAsset } from "./common";
import { KeypairStellarWallet } from "./keypairWallet";
import { StellarReader, executedOf, teamProposalOf, transfersOf, type DecodedEvent } from "./reader";

const reader = new StellarReader({ rpcUrl: "https://soroban-testnet.stellar.org" });
const TREASURY = "CCVDMQDBCGDJNPLZKUSUC4TZ7BHAXGANWE7OOCER5ZT2VFNMTDR6UJ3F";
const SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const TO = "GAMTSZTTFACUXEXD2ACDF3Y745TPWA3S4ZUWYEEBMNC6635T2JWMIQZD";

describe("Stellar testnet USDC", () => {
  it("is Circle's testnet issuer with 7 decimals, and its SAC address is derived from code and issuer", () => {
    expect(USDC_TESTNET.issuer).toBe("GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
    expect(usdcTestnetAsset()).toEqual({ code: "USDC", id: `USDC-${USDC_TESTNET.issuer}`, decimals: 7 });
    expect(sacAddress(usdcTestnetAsset().id)).toBe(SAC);
  });
  it("parses CODE-ISSUER and refuses anything else", () => {
    expect(parseAssetId(`USDC-${USDC_TESTNET.issuer}`)).toEqual({ code: "USDC", issuer: USDC_TESTNET.issuer });
    for (const bad of ["USDC", "USDC-", "USDC-GABC", `-${USDC_TESTNET.issuer}`, "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"]) expect(() => parseAssetId(bad), bad).toThrow();
  });
});

describe("memo", () => {
  it("is exactly the 32 bytes of the receipt hash (zeros when there is none)", () => {
    expect(Buffer.from(fromScVal(scMemo("ab".repeat(32))) as Uint8Array).toString("hex")).toBe("ab".repeat(32));
    expect(Buffer.from(fromScVal(scMemo()) as Uint8Array).toString("hex")).toBe("0".repeat(64));
    for (const bad of ["xyz", "ab", "AB".repeat(32), "ab".repeat(33)]) expect(() => scMemo(bad), bad).toThrow();
  });
});

describe("what a payment transaction must contain (pure decoding of events)", () => {
  const transfer = (from: string, to: string, amount: bigint, contractId = SAC): DecodedEvent => ({ contractId, topics: ["transfer", from, to, "USDC:G..."], data: amount });
  const executed = (id: bigint, to: string, amount: bigint, memoHex: string): DecodedEvent => ({ contractId: TREASURY, topics: ["executed", id], data: [to, amount, Buffer.from(memoHex, "hex")] });

  it("reads SAC transfers (plain and muxed amounts) and ignores other contracts and other events", () => {
    const evs: DecodedEvent[] = [transfer(TREASURY, TO, 10n), { contractId: SAC, topics: ["transfer", TREASURY, TO, "x"], data: { amount: 7n, to_muxed_id: 1n } }, transfer(TREASURY, TO, 5n, TREASURY), { contractId: SAC, topics: ["mint", TO, "x"], data: 1n }];
    expect(transfersOf(evs, SAC)).toEqual([{ from: TREASURY, to: TO, amount: 10n }, { from: TREASURY, to: TO, amount: 7n }]);
  });
  it("reads the treasury's own `executed` event with its memo", () => {
    const memo = "cd".repeat(32);
    expect(executedOf([transfer(TREASURY, TO, 10n), executed(3n, TO, 10n, memo)], TREASURY)).toEqual({ id: 3n, to: TO, amount: 10n, memo });
    expect(executedOf([executed(3n, TO, 10n, memo)], "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA")).toBeNull(); // another contract's event
    expect(executedOf([], TREASURY)).toBeNull();
  });
});

describe("SEP-53 message proof", () => {
  it("a message signed with an account key verifies for that account only", async () => {
    const kp = Keypair.random();
    const wallet = new KeypairStellarWallet(kp);
    const msg = new TextEncoder().encode("samehere wants to verify this wallet: nonce 42");
    const sig = await wallet.signMessage(msg);
    expect(await reader.verifyMessageSignature(kp.publicKey(), msg, sig)).toBe(true);
    expect(await reader.verifyMessageSignature(Keypair.random().publicKey(), msg, sig)).toBe(false);
    expect(await reader.verifyMessageSignature(kp.publicKey(), new TextEncoder().encode("another message"), sig)).toBe(false);
    expect(await reader.verifyMessageSignature(TREASURY, msg, sig)).toBe(false); // a contract has no key
    expect(await reader.verifyMessageSignature("not an address", msg, sig)).toBe(false);
  });
});

describe("sanity of the ScVal helpers", () => {
  it("round-trips addresses and amounts the way the contract expects", () => {
    expect(fromScVal(new Address(TO).toScVal())).toBe(TO);
    expect(fromScVal(nativeToScVal(5n, { type: "i128" }))).toBe(5n);
  });
});

describe("team proposals (contract v2)", () => {
  const A = "GAMTSZTTFACUXEXD2ACDF3Y745TPWA3S4ZUWYEEBMNC6635T2JWMIQZD";
  const raw = (over: Record<string, unknown>) => ({ kind: 0, to: A, old: null, memo: new Uint8Array(32), approvals: [], rejections: [], status: 0, epoch: 0, ...over }) as Parameters<typeof teamProposalOf>[1];
  it("a payment is not a team proposal", () => expect(teamProposalOf(1, raw({}), 0)).toBeNull());
  it("a replacement says who leaves and who arrives, and when it is stale", () => {
    const old = Keypair.random().publicKey();
    expect(teamProposalOf(4n, raw({ kind: 1, old, status: 1, approvals: [A] }), 0)).toEqual({ id: "4", kind: "replace", status: "aprobada", approvals: [A], rejections: [], old, to: A, stale: false });
    expect(teamProposalOf(4n, raw({ kind: 1, old, epoch: 0 }), 1)?.stale).toBe(true);
  });
  it("an upgrade carries the hash of the code", () => {
    expect(teamProposalOf(2, raw({ kind: 2, memo: Buffer.from("ab".repeat(32), "hex") }), 0)).toMatchObject({ kind: "upgrade", wasmHash: "ab".repeat(32) });
  });
});
