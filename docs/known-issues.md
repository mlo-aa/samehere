# Known issues

## Device keys (Cavos)

- **The wallet's key lives in the browser profile where the wallet was created** (Cavos vault storage). Closing an incognito window, clearing site data or switching browser deletes it. Another browser or device reaches the same address but is "not authorized yet" and cannot sign.
- **There is no wallet passkey and no recovery.** The wallet-passkey UI (offer, "Add passkey", the admin step) was removed: adding it fails in the vault with `aes/gcm: invalid ghash tag` even on a fresh wallet with a single provider start (see `docs/cavos-issue-vault-ghash.md`). The samehere sign-in passkey (WebAuthn, `/login`, `/app/settings`) is separate and unchanged.
- **Why no enclave recovery (`deviceApproval: "enclave"`)**: in `@cavos/kit` 0.7.0 the enclave only takes a raw Google or Apple `id_token`, or a token minted by Cavos' own email-code, GitHub or Telegram login (`isSocialRecoveryIssuer`). Our Supabase token is only the *identity* (the vault and registry authenticate the user with it); it is not a recovery credential, and the kit refuses to create the wallet while recovery is on and no such credential exists. `NEXT_PUBLIC_CAVOS_RECOVERY=on` turns it on for experiments only.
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
