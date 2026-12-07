import { describe, expect, it } from "vitest";
import { Address, Keypair, xdr } from "stellar-sdk-16";
import { SponsorError, assertSafeAuth, sponsorInvoke, funderFromEnv } from "./sponsor";

const entry = (who: string | null) => new xdr.SorobanAuthorizationEntry({
  credentials: who === null ? xdr.SorobanCredentials.sorobanCredentialsSourceAccount()
    : xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(who).toScAddress(), nonce: xdr.Int64.fromString("1"), signatureExpirationLedger: 10, signature: xdr.ScVal.scvVoid() })),
  rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({ contractAddress: new Address(who ?? Keypair.random().publicKey()).toScAddress(), functionName: "f", args: [] })), subInvocations: [] }),
});
const sponsor = Keypair.random();
const cfg = { funderSecret: sponsor.secret(), rpcUrl: "https://example.invalid" };

describe("sponsor safety policy", () => {
  it("accepts entries authorized by other addresses", () => {
    expect(() => assertSafeAuth([entry(Keypair.random().publicKey())], sponsor.publicKey())).not.toThrow();
  });
  it("refuses entries authorized by the sponsor itself", () => {
    expect(() => assertSafeAuth([entry(sponsor.publicKey())], sponsor.publicKey())).toThrow(SponsorError);
  });
  it("refuses source-account credentials (they would use the sponsor's signature)", () => {
    expect(() => assertSafeAuth([entry(null)], sponsor.publicKey())).toThrow(SponsorError);
  });
  it("refuses too many entries", () => {
    expect(() => assertSafeAuth(Array.from({ length: 9 }, () => entry(Keypair.random().publicKey())), sponsor.publicKey())).toThrow(SponsorError);
  });
  it("refuses malformed input and non-invoke host functions before touching the network", async () => {
    await expect(sponsorInvoke(cfg, { func: "nope", auth: [] })).rejects.toMatchObject({ code: "refused" });
    const upload = xdr.HostFunction.hostFunctionTypeUploadContractWasm(Buffer.from([0]));
    await expect(sponsorInvoke(cfg, { func: upload.toXDR("base64"), auth: [] })).rejects.toMatchObject({ code: "refused" });
  });
  it("reads the funder only from a well-formed secret", () => {
    expect(funderFromEnv({})).toBeNull();
    expect(funderFromEnv({ TESTNET_FUNDER_SECRET: "bad" })).toBeNull();
    expect(funderFromEnv({ TESTNET_FUNDER_SECRET: sponsor.secret() })?.publicKey()).toBe(sponsor.publicKey());
  });
});
