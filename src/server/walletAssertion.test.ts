import { describe, expect, it } from "vitest";
import { softAuthenticator } from "@/chain/testing/softAuthenticator";
import { verifyWalletAssertion } from "./walletAssertion";

const rpId = "samehere.test";
const origin = "https://samehere.test";
async function setup() {
  const a = softAuthenticator({ rpId, origin });
  const reg = await a.startRegistration({ optionsJSON: { challenge: "reg" } });
  const publicKeyHex = a.creds.get(reg.id)!.publicKey.toString("hex");
  const challenge = Buffer.from("server-challenge-0123456789abcdef").toString("base64url");
  const assertion = await a.startAuthentication({ optionsJSON: { challenge, allowCredentials: [{ id: reg.id }] } });
  return { a, id: reg.id, publicKeyHex, challenge, assertion };
}

describe("verifyWalletAssertion", () => {
  it("accepts a real assertion for the saved key, the server's challenge, the rp id and the origin", async () => {
    const s = await setup();
    expect(verifyWalletAssertion({ assertion: s.assertion, expectedChallenge: s.challenge, expectedCredentialId: s.id, publicKeyHex: s.publicKeyHex, rpId, origin })).toMatchObject({ ok: true });
  });
  it("refuses another challenge (replay of an old one), another origin and another rp id", async () => {
    const s = await setup();
    const base = { assertion: s.assertion, expectedCredentialId: s.id, publicKeyHex: s.publicKeyHex };
    expect(verifyWalletAssertion({ ...base, expectedChallenge: "other", rpId, origin })).toEqual({ ok: false, reason: "challenge" });
    expect(verifyWalletAssertion({ ...base, expectedChallenge: s.challenge, rpId, origin: "https://evil.test" })).toEqual({ ok: false, reason: "origin" });
    expect(verifyWalletAssertion({ ...base, expectedChallenge: s.challenge, rpId: "evil.test", origin })).toEqual({ ok: false, reason: "rp_id" });
  });
  it("refuses a signature made by another key, another credential id, and a tampered signature", async () => {
    const s = await setup();
    const other = await setup();
    const base = { assertion: s.assertion, expectedChallenge: s.challenge, expectedCredentialId: s.id, rpId, origin };
    expect(verifyWalletAssertion({ ...base, publicKeyHex: other.publicKeyHex })).toEqual({ ok: false, reason: "signature" });
    expect(verifyWalletAssertion({ ...base, publicKeyHex: s.publicKeyHex, expectedCredentialId: other.id })).toEqual({ ok: false, reason: "key" });
    const bad = { ...s.assertion, response: { ...s.assertion.response, signature: Buffer.alloc(70, 1).toString("base64url") } };
    expect(verifyWalletAssertion({ ...base, assertion: bad, publicKeyHex: s.publicKeyHex })).toMatchObject({ ok: false });
  });
  it("never throws on garbage", () => {
    expect(verifyWalletAssertion({ assertion: {} as never, expectedChallenge: "x", expectedCredentialId: "y", publicKeyHex: "zz", rpId, origin })).toMatchObject({ ok: false });
  });
});
