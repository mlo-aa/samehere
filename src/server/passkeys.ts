// Passkeys (WebAuthn) ceremonies. Pure of Next and Supabase: the stores are injected, so the whole thing is tested with a software
// authenticator. The server decides everything: the challenge is ours and used once, the origin and RP ID come from the request host
// (checked against an allow-list), and the signature counter may only go up.
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type AuthenticatorTransport, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON, type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";

export type Purpose = "register" | "login";
export interface Rp { id: string; origin: string; name: string }
/** Short on purpose: a challenge is only useful while the person is looking at the prompt. */
export const CHALLENGE_TTL_MS = 120_000;
export const MAX_PASSKEYS_PER_USER = 10;

export interface ChallengeStore {
  save(challenge: string, purpose: Purpose, userId: string | null, ttlMs: number): Promise<void>;
  /** true exactly once per saved challenge, and only before it expires (and, for 'register', for the same user). */
  consume(challenge: string, purpose: Purpose, userId: string | null): Promise<boolean>;
}
export interface PasskeyRow { id?: string; userId: string; credentialId: string; publicKey: string; counter: number; transports: AuthenticatorTransport[] }
export interface PasskeyStore {
  forUser(userId: string): Promise<PasskeyRow[]>;
  byCredential(credentialId: string): Promise<PasskeyRow | null>;
  /** Throws an error with code "23505" when the credential already exists. */
  add(row: PasskeyRow): Promise<void>;
  touch(credentialId: string, counter: number, at: Date): Promise<void>;
  remove(userId: string, rowId: string): Promise<boolean>;
}
export interface Deps { challenges: ChallengeStore; passkeys: PasskeyStore; now?: () => Date }

export class PasskeyError extends Error {
  constructor(message: string, readonly status: number, readonly code: "invalid" | "unknown_credential" | "limit" | "duplicate" | "unverified") {
    super(message);
    this.name = "PasskeyError";
  }
}

const utf8 = (s: string) => new TextEncoder().encode(s);

/** Step 1 of adding a passkey (the user is signed in). Existing credentials are excluded so the same one is not added twice. */
export async function registrationOptions(deps: Deps, rp: Rp, user: { id: string; email: string }): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const existing = await deps.passkeys.forUser(user.id);
  if (existing.length >= MAX_PASSKEYS_PER_USER) throw new PasskeyError("You already have the maximum number of passkeys. Remove one first.", 409, "limit");
  const options = await generateRegistrationOptions({
    rpName: rp.name, rpID: rp.id, userName: user.email, userDisplayName: user.email, userID: utf8(user.id),
    attestationType: "none", timeout: 60_000,
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
    // discoverable credential: the login button needs no email
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  await deps.challenges.save(options.challenge, "register", user.id, CHALLENGE_TTL_MS);
  return options;
}

/** Step 2: verifies the attestation against OUR one-time challenge and stores the credential. */
export async function registerPasskey(deps: Deps, rp: Rp, user: { id: string }, response: RegistrationResponseJSON): Promise<{ credentialId: string }> {
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: false,
      expectedChallenge: (c) => deps.challenges.consume(c, "register", user.id),
    });
  } catch {
    throw new PasskeyError("The passkey could not be verified. Start again.", 400, "invalid");
  }
  if (!verification.verified || !verification.registrationInfo) throw new PasskeyError("The passkey could not be verified. Start again.", 400, "invalid");
  const { credential } = verification.registrationInfo;
  try {
    await deps.passkeys.add({ userId: user.id, credentialId: credential.id, publicKey: isoBase64URL.fromBuffer(credential.publicKey as Uint8Array<ArrayBuffer>), counter: credential.counter, transports: (credential.transports ?? response.response.transports ?? []) as AuthenticatorTransport[] });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new PasskeyError("That passkey is already registered.", 409, "duplicate");
    throw e;
  }
  return { credentialId: credential.id };
}

/** Step 1 of signing in: no email, no allow-list (discoverable credentials): the authenticator offers the passkeys it holds for this site. */
export async function loginOptions(deps: Deps, rp: Rp): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: "preferred", timeout: 60_000 });
  await deps.challenges.save(options.challenge, "login", null, CHALLENGE_TTL_MS);
  return options;
}

/**
 * Step 2: who is this? Verifies the assertion against OUR one-time challenge and the stored public key, and moves the counter forward.
 * Returns the user id; creating the session is the caller's job.
 */
export async function loginWithPasskey(deps: Deps, rp: Rp, response: AuthenticationResponseJSON): Promise<{ userId: string }> {
  const row = await deps.passkeys.byCredential(response.id);
  if (!row) throw new PasskeyError("This passkey is not registered here.", 401, "unknown_credential");
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response, expectedOrigin: rp.origin, expectedRPID: rp.id, requireUserVerification: false,
      expectedChallenge: (c) => deps.challenges.consume(c, "login", null),
      credential: { id: row.credentialId, publicKey: isoBase64URL.toBuffer(row.publicKey) as Uint8Array<ArrayBuffer>, counter: row.counter, transports: row.transports },
    });
  } catch {
    // wrong/expired/reused challenge, wrong origin or RP, bad signature, or a counter that did not move forward
    throw new PasskeyError("The passkey could not be verified. Try again.", 401, "invalid");
  }
  if (!verification.verified) throw new PasskeyError("The passkey could not be verified. Try again.", 401, "invalid");
  await deps.passkeys.touch(row.credentialId, verification.authenticationInfo.newCounter, (deps.now ?? (() => new Date()))());
  return { userId: row.userId };
}
