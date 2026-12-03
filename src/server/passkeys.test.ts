import { describe, expect, it } from "vitest";
import { CHALLENGE_TTL_MS, MAX_PASSKEYS_PER_USER, PasskeyError, loginOptions, loginWithPasskey, registerPasskey, registrationOptions, type Deps, type Rp } from "./passkeys";
import { resolveRp } from "./passkeyRp";
import { MemoryChallengeStore, MemoryPasskeyStore, SoftAuthenticator } from "./passkeyTesting";

const rp: Rp = { id: "samehereapp.vercel.app", origin: "https://samehereapp.vercel.app", name: "samehere" };
const ANA = { id: "11111111-1111-4111-8111-111111111111", email: "ana@example.com" };
const setup = (start = 0) => {
  let t = 1_000_000;
  const challenges = new MemoryChallengeStore(() => t);
  const deps: Deps = { challenges, passkeys: new MemoryPasskeyStore() };
  return { deps, challenges, advance: (ms: number) => { t += ms; }, key: new SoftAuthenticator(start) };
};
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof PasskeyError ? e.code : `other:${(e as Error).message}`));

async function enroll(s: ReturnType<typeof setup>, rpUsed: Rp = rp) {
  const o = await registrationOptions(s.deps, rpUsed, ANA);
  return registerPasskey(s.deps, rpUsed, ANA, s.key.create({ challenge: o.challenge, rpId: rpUsed.id, origin: rpUsed.origin }));
}

describe("registration", () => {
  it("stores the credential (public key, counter, transports) after verifying our one-time challenge", async () => {
    const s = setup();
    const { credentialId } = await enroll(s);
    const [row] = await s.deps.passkeys.forUser(ANA.id);
    expect(row).toMatchObject({ credentialId, userId: ANA.id, counter: 0, transports: ["internal"] });
    expect(row.publicKey.length).toBeGreaterThan(40);
  });
  it("asks for a discoverable credential (no email needed to sign in) and excludes credentials the user already has", async () => {
    const s = setup();
    const first = await registrationOptions(s.deps, rp, ANA);
    expect(first.authenticatorSelection).toMatchObject({ residentKey: "required" });
    expect(first.excludeCredentials).toEqual([]);
    await registerPasskey(s.deps, rp, ANA, s.key.create({ challenge: first.challenge, rpId: rp.id, origin: rp.origin }));
    expect((await registrationOptions(s.deps, rp, ANA)).excludeCredentials).toHaveLength(1);
  });
  it("refuses the same credential twice, and more than the per-user maximum", async () => {
    const s = setup();
    await enroll(s);
    const o = await registrationOptions(s.deps, rp, ANA);
    expect(await code(registerPasskey(s.deps, rp, ANA, s.key.create({ challenge: o.challenge, rpId: rp.id, origin: rp.origin })))).toBe("duplicate");
    for (let i = 0; i < MAX_PASSKEYS_PER_USER; i++) await s.deps.passkeys.add({ userId: ANA.id, credentialId: `x${i}`, publicKey: "k", counter: 0, transports: [] });
    expect(await code(registrationOptions(s.deps, rp, ANA))).toBe("limit");
  });
  it("a challenge works once, expires, and cannot be used by another user", async () => {
    const s = setup();
    const o = await registrationOptions(s.deps, rp, ANA);
    const response = s.key.create({ challenge: o.challenge, rpId: rp.id, origin: rp.origin });
    expect(await code(registerPasskey(s.deps, rp, { id: "someone-else" }, response))).toBe("invalid"); // not their challenge
    // (that attempt did not consume it for the owner)
    expect(await code(registerPasskey(s.deps, rp, ANA, response))).toBe("ok");
    expect(await code(registerPasskey(s.deps, rp, ANA, response))).toBe("invalid"); // reused
    const late = await registrationOptions(s.deps, rp, ANA);
    s.advance(CHALLENGE_TTL_MS + 1);
    expect(await code(registerPasskey(s.deps, rp, ANA, new SoftAuthenticator().create({ challenge: late.challenge, rpId: rp.id, origin: rp.origin })))).toBe("invalid"); // expired
  });
  it("refuses a response made for another origin or RP ID, and a challenge we never issued", async () => {
    const s = setup();
    const o = await registrationOptions(s.deps, rp, ANA);
    expect(await code(registerPasskey(s.deps, rp, ANA, s.key.create({ challenge: o.challenge, rpId: rp.id, origin: "https://evil.example" })))).toBe("invalid");
    const o2 = await registrationOptions(s.deps, rp, ANA);
    expect(await code(registerPasskey(s.deps, rp, ANA, s.key.create({ challenge: o2.challenge, rpId: "evil.example", origin: rp.origin })))).toBe("invalid");
    expect(await code(registerPasskey(s.deps, rp, ANA, s.key.create({ challenge: "bogus-challenge", rpId: rp.id, origin: rp.origin })))).toBe("invalid");
    expect(await s.deps.passkeys.forUser(ANA.id)).toEqual([]);
  });
});

describe("login", () => {
  it("verifies the assertion against our challenge and the stored key, returns the user and moves the counter forward", async () => {
    const s = setup(); await enroll(s);
    const o = await loginOptions(s.deps, rp);
    expect(o.allowCredentials ?? []).toEqual([]); // discoverable: no email, no list
    const r = await loginWithPasskey(s.deps, rp, s.key.get({ challenge: o.challenge, rpId: rp.id, origin: rp.origin }));
    expect(r).toEqual({ userId: ANA.id });
    expect((await s.deps.passkeys.forUser(ANA.id))[0].counter).toBe(1);
    const o2 = await loginOptions(s.deps, rp);
    await loginWithPasskey(s.deps, rp, s.key.get({ challenge: o2.challenge, rpId: rp.id, origin: rp.origin }));
    expect((await s.deps.passkeys.forUser(ANA.id))[0].counter).toBe(2);
  });
  it("a used challenge cannot be replayed, and an expired one fails", async () => {
    const s = setup(); await enroll(s);
    const o = await loginOptions(s.deps, rp);
    const assertion = s.key.get({ challenge: o.challenge, rpId: rp.id, origin: rp.origin });
    await loginWithPasskey(s.deps, rp, assertion);
    expect(await code(loginWithPasskey(s.deps, rp, assertion))).toBe("invalid"); // the same bytes again
    const o2 = await loginOptions(s.deps, rp);
    s.advance(CHALLENGE_TTL_MS + 1);
    expect(await code(loginWithPasskey(s.deps, rp, s.key.get({ challenge: o2.challenge, rpId: rp.id, origin: rp.origin })))).toBe("invalid");
  });
  it("a challenge issued for REGISTRATION cannot be used to sign in", async () => {
    const s = setup(); await enroll(s);
    const reg = await registrationOptions(s.deps, rp, ANA);
    expect(await code(loginWithPasskey(s.deps, rp, s.key.get({ challenge: reg.challenge, rpId: rp.id, origin: rp.origin })))).toBe("invalid");
  });
  it("the signature counter must go up: a repeated or lower counter is refused (cloned authenticator)", async () => {
    const s = setup(5); await enroll(s); // enrolled at counter 5
    const ok = await loginOptions(s.deps, rp);
    await loginWithPasskey(s.deps, rp, s.key.get({ challenge: ok.challenge, rpId: rp.id, origin: rp.origin, counter: 9 }));
    for (const counter of [9, 3]) {
      const o = await loginOptions(s.deps, rp);
      expect(await code(loginWithPasskey(s.deps, rp, s.key.get({ challenge: o.challenge, rpId: rp.id, origin: rp.origin, counter }))), `counter ${counter}`).toBe("invalid");
    }
    expect((await s.deps.passkeys.forUser(ANA.id))[0].counter).toBe(9); // the refused ones did not touch it
  });
  it("user verification is REQUIRED: options ask for it and an assertion or registration without the UV flag is refused", async () => {
    const s = setup();
    expect((await registrationOptions(s.deps, rp, ANA)).authenticatorSelection?.userVerification).toBe("required");
    expect((await loginOptions(s.deps, rp)).userVerification).toBe("required");
    const o = await registrationOptions(s.deps, rp, ANA);
    expect(await code(registerPasskey(s.deps, rp, ANA, s.key.create({ challenge: o.challenge, rpId: rp.id, origin: rp.origin, flags: 0x41 })))).toBe("invalid"); // UP + AT, no UV
    await enroll(s);
    const l = await loginOptions(s.deps, rp);
    expect(await code(loginWithPasskey(s.deps, rp, s.key.get({ challenge: l.challenge, rpId: rp.id, origin: rp.origin, flags: 0x01 })))).toBe("invalid"); // UP only
    const l2 = await loginOptions(s.deps, rp);
    expect(await code(loginWithPasskey(s.deps, rp, s.key.get({ challenge: l2.challenge, rpId: rp.id, origin: rp.origin })))).toBe("ok");
  });
  it("platform passkeys that always report counter 0 still work", async () => {
    const s = setup(); s.key.zeroCounter = true; await enroll(s);
    for (let i = 0; i < 2; i++) {
      const o = await loginOptions(s.deps, rp);
      await loginWithPasskey(s.deps, rp, s.key.get({ challenge: o.challenge, rpId: rp.id, origin: rp.origin }));
    }
  });
  it("refuses an unknown credential, another key's signature, a tampered response and the wrong origin or RP ID", async () => {
    const s = setup(); await enroll(s);
    const o = async () => (await loginOptions(s.deps, rp)).challenge;
    expect(await code(loginWithPasskey(s.deps, rp, new SoftAuthenticator().get({ challenge: await o(), rpId: rp.id, origin: rp.origin })))).toBe("unknown_credential");
    // another authenticator claiming to be ours: same credential id, different private key
    const impostor = new SoftAuthenticator(); Object.assign(impostor, { credentialId: s.key.credentialId });
    expect(await code(loginWithPasskey(s.deps, rp, impostor.get({ challenge: await o(), rpId: rp.id, origin: rp.origin })))).toBe("invalid");
    const good = s.key.get({ challenge: await o(), rpId: rp.id, origin: rp.origin });
    const tampered = { ...good, response: { ...good.response, clientDataJSON: Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: "other", origin: rp.origin })).toString("base64url") } };
    expect(await code(loginWithPasskey(s.deps, rp, tampered))).toBe("invalid");
    expect(await code(loginWithPasskey(s.deps, rp, s.key.get({ challenge: await o(), rpId: rp.id, origin: "https://evil.example" })))).toBe("invalid");
    expect(await code(loginWithPasskey(s.deps, rp, s.key.get({ challenge: await o(), rpId: "evil.example", origin: rp.origin })))).toBe("invalid");
  });
});

describe("resolveRp: where passkeys may work", () => {
  it("allows production, this project's previews and localhost, with the right scheme", () => {
    expect(resolveRp("samehereapp.vercel.app")).toMatchObject({ id: "samehereapp.vercel.app", origin: "https://samehereapp.vercel.app" });
    expect(resolveRp("samehere-git-passkeys-mlo-aas-projects.vercel.app")).toMatchObject({ id: "samehere-git-passkeys-mlo-aas-projects.vercel.app" });
    expect(resolveRp("samehere-5up3pmwxo-mlo-aas-projects.vercel.app")).not.toBeNull();
    expect(resolveRp("localhost:3000")).toMatchObject({ id: "localhost", origin: "http://localhost:3000" });
  });
  it("refuses any other host (a spoofed Host header cannot pick an RP ID)", () => {
    for (const h of [null, "", "evil.example", "samehereapp.vercel.app.evil.example", "evilsamehere-mlo-aas-projects.vercel.app", "other-mlo-aas-projects.vercel.app", "samehere-x-someone-else.vercel.app"]) expect(resolveRp(h), String(h)).toBeNull();
  });
  it("PASSKEY_ALLOWED_HOSTS adds hosts, and PASSKEY_RP_ID may only widen to a real parent domain", () => {
    expect(resolveRp("app.example.org", { PASSKEY_ALLOWED_HOSTS: "app.example.org" })).toMatchObject({ id: "app.example.org" });
    expect(resolveRp("app.example.org", { PASSKEY_ALLOWED_HOSTS: "app.example.org", PASSKEY_RP_ID: "example.org" })).toMatchObject({ id: "example.org", origin: "https://app.example.org" });
    expect(resolveRp("app.example.org", { PASSKEY_ALLOWED_HOSTS: "app.example.org", PASSKEY_RP_ID: "other.org" })?.id).toBe("app.example.org");
  });
});
