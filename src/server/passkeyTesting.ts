// Test helpers: in-memory stores and a SOFTWARE AUTHENTICATOR (ES256, "none" attestation) that produces real WebAuthn responses, so the
// verification code is exercised end to end without a browser.
import crypto from "node:crypto";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";
import type { ChallengeStore, PasskeyRow, PasskeyStore, Purpose } from "./passkeys";

export class MemoryChallengeStore implements ChallengeStore {
  items = new Map<string, { purpose: Purpose; userId: string | null; expires: number }>();
  constructor(public now: () => number = Date.now) {}
  async save(challenge: string, purpose: Purpose, userId: string | null, ttlMs: number) { this.items.set(challenge, { purpose, userId, expires: this.now() + ttlMs }); }
  async consume(challenge: string, purpose: Purpose, userId: string | null) {
    const c = this.items.get(challenge);
    if (!c || c.purpose !== purpose || c.expires < this.now() || (purpose === "register" && c.userId !== userId)) return false;
    this.items.delete(challenge); // once
    return true;
  }
}

export class MemoryPasskeyStore implements PasskeyStore {
  rows: PasskeyRow[] = [];
  async forUser(userId: string) { return this.rows.filter((r) => r.userId === userId); }
  async byCredential(id: string) { return this.rows.find((r) => r.credentialId === id) ?? null; }
  async add(row: PasskeyRow) {
    if (this.rows.some((r) => r.credentialId === row.credentialId)) throw Object.assign(new Error("duplicate"), { code: "23505" });
    this.rows.push({ ...row, id: `row${this.rows.length + 1}` });
  }
  async touch(credentialId: string, counter: number) { const r = this.rows.find((x) => x.credentialId === credentialId); if (r) r.counter = counter; }
  async remove(userId: string, rowId: string) { const n = this.rows.length; this.rows = this.rows.filter((r) => !(r.userId === userId && r.id === rowId)); return this.rows.length < n; }
}

const b64 = (b: Uint8Array | Buffer) => isoBase64URL.fromBuffer(new Uint8Array(b) as Uint8Array<ArrayBuffer>);
const sha256 = (b: Uint8Array | Buffer | string) => crypto.createHash("sha256").update(b).digest();

export class SoftAuthenticator {
  readonly credentialId = crypto.randomBytes(32);
  private readonly keys = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  counter: number;
  constructor(counterStart = 0) { this.counter = counterStart; }

  private cose(): Uint8Array {
    const jwk = this.keys.publicKey.export({ format: "jwk" });
    return isoCBOR.encode(new Map<number, number | Uint8Array>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, "base64url")], [-3, Buffer.from(jwk.y!, "base64url")]]));
  }
  private clientData(type: "webauthn.create" | "webauthn.get", challenge: string, origin: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }

  create(opts: { challenge: string; rpId: string; origin: string; flags?: number }): RegistrationResponseJSON {
    const credId = this.credentialId;
    const len = Buffer.alloc(2); len.writeUInt16BE(credId.length);
    const counter = Buffer.alloc(4); counter.writeUInt32BE(this.counter);
    const authData = Buffer.concat([sha256(opts.rpId), Buffer.from([opts.flags ?? 0x45]), counter, Buffer.alloc(16), len, credId, Buffer.from(this.cose())]); // UP | UV | AT
    const attestationObject = isoCBOR.encode(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]) as never);
    return {
      id: b64(credId), rawId: b64(credId), type: "public-key", clientExtensionResults: {},
      response: { clientDataJSON: b64(this.clientData("webauthn.create", opts.challenge, opts.origin)), attestationObject: b64(attestationObject), transports: ["internal"] },
    };
  }

  /** `advance` false = reuse the current counter (a replayed/cloned authenticator); `counter` forces a value. */
  get(opts: { challenge: string; rpId: string; origin: string; advance?: boolean; counter?: number; userHandle?: string; flags?: number }): AuthenticationResponseJSON {
    if (opts.counter !== undefined) this.counter = opts.counter; else if (opts.advance !== false && this.counter >= 0 && !this.zeroCounter) this.counter += 1;
    const counter = Buffer.alloc(4); counter.writeUInt32BE(this.counter);
    const authData = Buffer.concat([sha256(opts.rpId), Buffer.from([opts.flags ?? 0x05]), counter]); // UP | UV
    const clientDataJSON = this.clientData("webauthn.get", opts.challenge, opts.origin);
    const signature = crypto.sign("sha256", Buffer.concat([authData, sha256(clientDataJSON)]), this.keys.privateKey); // DER, as ES256 authenticators send
    return {
      id: b64(this.credentialId), rawId: b64(this.credentialId), type: "public-key", clientExtensionResults: {},
      response: { clientDataJSON: b64(clientDataJSON), authenticatorData: b64(authData), signature: b64(signature), ...(opts.userHandle ? { userHandle: opts.userHandle } : {}) },
    };
  }
  /** Platform passkeys (Apple) always report counter 0. */
  zeroCounter = false;
}
