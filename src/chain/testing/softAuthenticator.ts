// A software WebAuthn authenticator (ES256, "none" attestation) for tests: it can register a credential and answer assertions, like a phone or a
// laptop would. Test code only; never imported by the app.
import { createHash, createSign, generateKeyPairSync, randomBytes, type KeyObject } from "node:crypto";

const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest();
const head = (major: number, n: number) => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]));
type Cbor = number | string | Buffer | Map<Cbor, Cbor>;
const cbor = (v: Cbor): Buffer => {
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === "string") { const b = Buffer.from(v); return Buffer.concat([head(3, b.length), b]); }
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
};

export interface SoftCredential { privateKey: KeyObject; publicKey: Buffer; counter: number }
export function softAuthenticator(cfg: { rpId: string; origin: string }) {
  const creds = new Map<string, SoftCredential>();
  return {
    creds,
    async startRegistration({ optionsJSON }: { optionsJSON: { challenge: string } }) {
      const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
      const raw = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
      const id = randomBytes(32);
      creds.set(b64u(id), { privateKey, publicKey: raw, counter: 0 });
      const cose = cbor(new Map<Cbor, Cbor>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]));
      const idLen = Buffer.alloc(2); idLen.writeUInt16BE(id.length);
      const authData = Buffer.concat([sha256(Buffer.from(cfg.rpId)), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), idLen, id, cose]);
      const attestationObject = cbor(new Map<Cbor, Cbor>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
      const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.create", challenge: optionsJSON.challenge, origin: cfg.origin, crossOrigin: false }));
      return {
        id: b64u(id), rawId: b64u(id), type: "public-key", authenticatorAttachment: "platform", clientExtensionResults: {},
        response: { clientDataJSON: b64u(clientDataJSON), attestationObject: b64u(attestationObject), authenticatorData: b64u(authData), publicKey: b64u(publicKey.export({ format: "der", type: "spki" })), publicKeyAlgorithm: -7, transports: ["internal"] },
      };
    },
    async startAuthentication({ optionsJSON }: { optionsJSON: { challenge: string; rpId?: string; allowCredentials?: { id: string }[] } }) {
      const id = optionsJSON.allowCredentials?.[0]?.id ?? [...creds.keys()][0];
      const c = creds.get(id);
      if (!c) throw new Error(`NotAllowedError: no credential ${id}`);
      c.counter += 1;
      const counter = Buffer.alloc(4); counter.writeUInt32BE(c.counter);
      const authData = Buffer.concat([sha256(Buffer.from(optionsJSON.rpId ?? cfg.rpId)), Buffer.from([0x05]), counter]);
      const clientDataJSON = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: optionsJSON.challenge, origin: cfg.origin, crossOrigin: false }));
      const sig = createSign("sha256").update(Buffer.concat([authData, sha256(clientDataJSON)])).sign(c.privateKey);
      return {
        id, rawId: id, type: "public-key", authenticatorAttachment: "platform", clientExtensionResults: {},
        response: { clientDataJSON: b64u(clientDataJSON), authenticatorData: b64u(authData), signature: b64u(sig), userHandle: b64u(randomBytes(16)) },
      };
    },
  };
}
