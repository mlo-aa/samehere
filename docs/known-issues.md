# Known issues

## Device keys (Cavos)

- **The wallet's key lives in the browser profile where the wallet was created** (Cavos vault storage). Closing an incognito window, clearing site data or switching browser deletes it from that device.
- **Recovery by emailed code (enclave) is ON in the Cavos *development* environment and OFF in production** (`deviceApproval: "enclave"` + `socialRecovery`). `NEXT_PUBLIC_CAVOS_RECOVERY=on|off` forces either way; nothing changes in Production unless that variable is set there. With it on, the person types a 9-character code that Cavos mails to the samehere account's own email (prefilled, not editable). The code is asked **only** when the wallet is created, when the wallet is opened on a device that does not hold its key, and when an older wallet is protected from the "Protect it" card; never on a normal sign-in. The identity stays the samehere user id (`sub`), so addresses do not change.
- **Wallets created before recovery** (including invited admins) are not protected. From the device that still holds the key, the wallet card shows "Your wallet is not protected yet" with **Protect it**: it asks for the code once and re-seals the key with the proof. If the key is already lost, that wallet cannot be recovered.
- **The emailed-code login runs through the vault iframe** (`login: VaultClient…` in `CavosBridge.tsx`). The enclave binds the proof to a login key; with the vault on, the kit keeps that key in the vault's origin, so a code requested from our own page (key in page storage) gave a proof the vault could not present and the wallet never got created. The wallet watchdog (20 s) used to remount the Cavos provider while the code was being checked; a fresh provider forgot everything and mailed another code with no error. The watchdog now waits (`holdWatchdog`), and what was sent/refused survives a remount (`recoveryLog.ts`). In the Cavos development environment the code dialog shows a diagnostics panel (build commit + last 20 `[cavos] recovery:` lines with the raw error). The code is never re-mailed by itself: after a refusal the dialog shows the error (and, in preview/dev builds, the real Cavos message) and the person presses Resend. Cavos' `no-reply@cavos.xyz` mails can land in spam (sender domain is Cavos', not ours).\n- **Not verified against the real enclave**: this was built against `@cavos/kit` 0.7.0 without a Cavos app id in the sandbox. Open questions: whether the enclave accepts the proof when our page (not the vault iframe) did the email login; the proof must be fresh (about 5 min), so a slow user may need a new code; and the Cavos dashboard must have email-code sign-in / recovery enabled for the Development environment.
- **No wallet passkey.** The wallet-passkey UI was removed: adding it fails in the vault with `aes/gcm: invalid ghash tag` even on a fresh wallet (see `docs/cavos-issue-vault-ghash.md`). The samehere sign-in passkey (WebAuthn, `/login`, `/app/settings`) is separate and unchanged.
- **Consequence for admins:** an admin who loses the device key loses their seat. That is why the team can replace an admin by approvals, and why the owner has the 7-day emergency recovery.
- Do not change `NEXT_PUBLIC_CAVOS_APP_SALT`: every wallet address would change.

## `aes/gcm: invalid ghash tag`

- Cavos' vault sometimes fails the **first connect on a fresh browser** with this error. A reload connects fine.
- The app starts the connect over once by itself when it sees it. A watchdog also starts the wallet over when it does not get ready: after 20 s while connecting (no address yet, or the connect step), and after 60 s on a later step (fund, trustline, link). It restarts up to twice, then shows a failure with **Retry**.
- The vault keeps two records in two IndexedDB stores of its own origin: the device key and the wrap of the wallet key made for it. The error means the wrap was made for a different device key than the one stored now. Our code cannot read or repair either store (another origin). Console lines: `[cavos] provider started` (with a counter) and `wallet connected with`.
- A wallet that hits it cannot be repaired from samehere and the address cannot change (it comes from the user id and the app salt). For test accounts: use a new account. Testnet funds are not real.
- Previews show Cavos' real `code: message`, the wallet status and the error chain on screen; production never does.

## Wallets and USDC

- A new wallet starts with **0 XLM**. It is funded by friendbot or by `TESTNET_FUNDER_SECRET`; without them, network fees fail.
- A payee needs the USDC **trustline**. It is added automatically when the wallet is prepared; if that step failed (it never blocks the wallet), the payment fails with `Error(Contract, #13)` until the payee opens the app again.
- Only Circle's testnet USDC is supported. Test funds only.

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
