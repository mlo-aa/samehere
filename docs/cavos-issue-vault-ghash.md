# Issue for Cavos: `enrollPasskeyDefault()` fails with "aes/gcm: invalid ghash tag" (vault on, own sign-in)

Ready to paste. No secrets: the app id, app salt and tokens are left out on purpose.
Note: the wallet-passkey UI that triggered this was removed from samehere afterwards (commit after 3c85cb0); the report describes the build where it existed.

## Versions
- `@cavos/kit` **0.7.0** (`@cavos/kit/react`), Stellar testnet
- Next.js 16 (App Router, client component loaded with `dynamic(..., { ssr: false })`), React 19
- Browser: Chrome (desktop), version <add>; Vercel *preview* deployment (HTTPS)

## Config (what `<CavosProvider>` receives)
```ts
config = {
  appId: "<cav_… of the development environment>",   // set
  chains: ["stellar"], network: "testnet",
  appSalt: "<fixed, never changed>",                   // set
  environment: "development",                          // preview/local; "production" on production
  deviceApproval: "passkey",                           // no socialRecovery, no socialRecoveryAttestation, no `vault` key
}
modal = { appName: "samehere" }
identity = { userId: <Supabase user id = token `sub`>, email }   // "Your own sign-in" (Supabase: issuer …/auth/v1, JWKS, aud "authenticated")
identityToken = () => <current Supabase access_token>
```
`config` is one frozen object, the same for every render. The provider is mounted once (one `<CavosProvider>` in the page).
`vault` is not set, so `vaultSetting(config)` = `Boolean(appId)` = **on**.

## Steps
1. Sign up a brand-new user (new Supabase user id), sign in. The provider connects: the wallet is created (`wallet.create()`), funded, address shown.
2. Call `useCavos().enrollPasskeyDefault()` from a button ("Add passkey").
3. The promise rejects with **`aes/gcm: invalid ghash tag`** (no passkey prompt appeared: it fails before the browser is asked).

Expected: the passkey prompt, then `walletStatus.hasPasskey === true`.

## What we checked
From the code (`connect2` and `enrollPasskeyDefault` in `dist/react/index.js`) both calls take `userId`, `appSalt` and `environment` from the same provider state and config. The app also logs, at runtime, the two lines below so they can be compared (real run on a Vercel preview, brand-new user, wallet created and funded, then "Add passkey"):
```
[cavos] provider started        { starts: 1 }
[cavos] wallet connected with   { environment: "development", appSaltFp: "37d6b569", deviceApproval: "passkey", chains: "stellar", appIdSet: true }
[cavos] adding a passkey with   { same userId, environment and appSaltFp, providerStarts: 1 }
[cavos] adding a passkey failed Error: aes/gcm: invalid ghash tag   (thrown from the vault message handler, e.settle / e.onmessage)
```
One provider only: our app did not restart it, so two overlapping connects from our side are not the cause in this run.:
- `[cavos] wallet connected with { userId, environment, appSaltFp, … }` and `[cavos] adding a passkey with { … }` carry the same `userId` (= token `sub`), the same `environment` and the same app-salt fingerprint (first 4 bytes of SHA-256, not the salt).
- `connect2` passes `environment`, `appSalt`, `appId`, `vault: true`; `enrollPasskeyDefault` passes `userId`, `appSalt`, `environment`, `authToken` to `VaultClient.enrollPasskey`.

## Where we think it fails (reading `dist/vault-browser/vault-host.global.js`)
`enrollPasskey` in the vault host calls `readDek({ chain, userId, appSalt, address, keyScope: appId })`, which does:
```
wrap   = Fd(keyScope).get(userId)                                   // IndexedDB "cavos-kit-dek-wrap", key `${appId}|${userId}`
devKey = Nc.load({ keyId: `${appId}|${userId}:${appSalt}` })         // device key, a different IndexedDB record
dek    = await Qy(devKey).unwrap(wrap)                               // ECDH + AES-GCM  -> "invalid ghash tag"
```
The tag fails when the stored wrap was made for a different device public key than the one `Nc.load` returns now. The two records have **different keys** (`appId|userId` for the wrap, `appId|userId:appSalt` for the device key) and are written separately, so they can disagree, for example:
- two concurrent first connects (`Nc.loadOrCreate` is `load() ?? create()`, not atomic) leave a wrap for key A and a device key B;
- one of the two records is cleared or evicted (storage partitioning of the vault iframe, "clear site data") and the other is not.

We could not tell which one happens here. Questions: (1) is `loadOrCreate` safe against two simultaneous calls from the vault iframe? (2) should the wrap record be keyed by `appSalt` too? (3) is there a supported way to detect this state and recreate the DEK wrap (the wallet itself is deterministic from `userId` + `appSalt`)?

## Workaround we use for a test user
Clear the vault origin's site data (IndexedDB `cavos-kit-dek-wrap` and the device-key store) and sign in again.
