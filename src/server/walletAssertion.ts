// Server side of "this person controls this passkey wallet": checks ONE WebAuthn assertion (what the passkey signs when it is used) against the
// public key saved when the wallet was created. The challenge is the server's own, single use (see walletChallenges.ts). Nothing here trusts the browser:
// the rp id, the origin, the challenge and the key all come from the server. Pure functions over node:crypto, so they are easy to test.
import { createHash, createPublicKey, verify } from "node:crypto";

export interface AssertionJson {
  id: string;
  rawId?: string;
  type?: string;
  response: { clientDataJSON: string; authenticatorData: string; signature: string; userHandle?: string | null };
}
export type AssertionFailure = "bad_input" | "client_data" | "type" | "challenge" | "origin" | "rp_id" | "user_presence" | "key" | "signature";
export type AssertionResult = { ok: true; counter: number } | { ok: false; reason: AssertionFailure };

const b64u = (s: string) => Buffer.from(s, "base64url");
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest();

/** Raw 65-byte uncompressed P-256 key (0x04 || X || Y) -> a Node key object. */
function publicKeyOf(raw: Uint8Array) {
  if (raw.length !== 65 || raw[0] !== 4) throw new Error("not an uncompressed P-256 key");
  const jwk = { kty: "EC", crv: "P-256", x: Buffer.from(raw.subarray(1, 33)).toString("base64url"), y: Buffer.from(raw.subarray(33, 65)).toString("base64url") };
  return createPublicKey({ key: jwk, format: "jwk" });
}

/** Verifies a fresh assertion. `expectedChallenge` is the server's base64url challenge; `publicKeyHex` the 65-byte key saved at creation. */
export function verifyWalletAssertion(input: {
  assertion: AssertionJson; expectedChallenge: string; expectedCredentialId: string; publicKeyHex: string; rpId: string; origin: string;
}): AssertionResult {
  const { assertion, expectedChallenge, expectedCredentialId, publicKeyHex, rpId, origin } = input;
  try {
    if (!assertion?.response || assertion.id !== expectedCredentialId) return { ok: false, reason: "key" };
    const clientDataBytes = b64u(assertion.response.clientDataJSON);
    const authData = b64u(assertion.response.authenticatorData);
    const signature = b64u(assertion.response.signature);
    if (authData.length < 37 || clientDataBytes.length === 0 || clientDataBytes.length > 4096 || signature.length === 0 || signature.length > 80) return { ok: false, reason: "bad_input" };
    let client: { type?: unknown; challenge?: unknown; origin?: unknown };
    try { client = JSON.parse(clientDataBytes.toString("utf8")); } catch { return { ok: false, reason: "client_data" }; }
    if (client.type !== "webauthn.get") return { ok: false, reason: "type" };
    if (typeof client.challenge !== "string" || client.challenge !== expectedChallenge) return { ok: false, reason: "challenge" };
    if (client.origin !== origin) return { ok: false, reason: "origin" };
    if (!authData.subarray(0, 32).equals(sha256(Buffer.from(rpId)))) return { ok: false, reason: "rp_id" };
    if ((authData[32] & 0x01) === 0) return { ok: false, reason: "user_presence" };
    const key = publicKeyOf(Buffer.from(publicKeyHex, "hex"));
    const signed = Buffer.concat([authData, sha256(clientDataBytes)]);
    if (!verify("sha256", signed, key, signature)) return { ok: false, reason: "signature" };
    return { ok: true, counter: authData.readUInt32BE(33) };
  } catch {
    return { ok: false, reason: "bad_input" };
  }
}
