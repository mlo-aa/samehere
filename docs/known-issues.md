# Known issues

## Passkey wallets

- **Passkeys are bound to the host they were created on** (WebAuthn rp id). A wallet created on a Vercel preview opens only on that same preview host; production has its own. Setting `PASSKEY_RP_ID` to a shared parent domain would let subdomains share them.
- **A wallet needs its passkey.** A synced passkey (iCloud Keychain, Google Password Manager) opens it on other devices; otherwise add a second passkey in Settings or use "use my phone (QR)". Losing every passkey loses the wallet: the team can replace that admin by approvals, and the owner has the emergency recovery.
- **Browsers ask for a tap before showing Face ID / fingerprint.** The app tries once by itself; if the browser refuses, a dialog with one button appears.
- **Fees are paid by a testnet sponsor account** (`TESTNET_FUNDER_SECRET`). If it runs out of test XLM, creating wallets and sending calls fails with "not available right now": refill it with friendbot.
- **`passkey-kit` is unaudited and needs stellar-sdk 16** (the app uses 17). See `docs/architecture.md`.
- Tested end to end on testnet with a software authenticator (wallet, treasury v2 initialize/propose/approve/execute signed by the passkey wallet, a second device from stored data). Real Face ID / fingerprint / QR prompts are untested here: try them on the preview.

## USDC

- A payee that is a classic `G` account needs the USDC **trustline** (a `C` passkey wallet does not). The app warns before a payment to one without it.
- Only Circle's testnet USDC is supported. Test funds only.

## Why Cavos and Pollar were removed

- **Cavos**: with an external login (our Supabase account) the wallet has no social credential, so recovery on a new device is impossible without an extra emailed-code login through its vault, and the vault failed on fresh browsers with `aes/gcm: invalid ghash tag`. Adding a wallet passkey failed the same way. We could not make "same wallet on another device" reliable.
- **Pollar**: payments need credits on its side, which we could not provide for every person's payment.
- Old organizations and wallets made with them are not migrated (the clean data reset removes them).

## Treasury contract v1 (first version)

- v1 treasuries **cannot change their admins**: team changes work only while the threshold is 1 (building the team). After that the team is frozen. The app shows a notice on the team screen; create a new organization to get v2.
- v1 has no `version()`, no replace, no upgrade and no recovery. Existing contracts cannot be upgraded.
- v2 (`NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH` = the v2 hash) applies only to organizations created after the variable changes.

## Contract v2

- The emergency recovery is a deliberate back door (see `docs/architecture.md`). A single remaining admin who is not watching cannot stop a malicious recovery, and a lone admin can also cancel a legitimate one.
- A replaced admin's earlier approvals on open proposals still count; only an emergency recovery makes open proposals stale.
- `propose_upgrade` has no screen yet (the signer method exists). Upgrading to an uploaded WASM that does not exist makes `execute` fail.

## Other

- Supabase's own emails cannot be customized without custom SMTP; invitations therefore use app links and codes, not email.
- Soroban RPC keeps about 7 days of events. Deposit sync looks back 17,280 ledgers (about one day) and reads them in windows of 4,000 ledgers, so deposits are picked up only if the sync runs at least daily.
- Receipt reading runs only on files up to 4 MB (4,000,000 bytes); larger files are filled in by hand. Its hourly cap is kept in each server instance's memory, so it is a cost brake, not a strict limit (the wallet funding endpoint and other limits use a shared table).
- The Solana adapter is still in the code and the chain registry (the organizations API accepts `chain: "solana"`), but the app, the contract and the wallets are built and tested for Stellar only.
