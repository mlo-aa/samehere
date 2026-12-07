# Known issues

## Device keys (Cavos, passkey mode)

- **A wallet's key lives in the browser profile where it was created** (Cavos vault storage). Closing an incognito window, clearing site data or changing browser deletes it. A new session then reaches the same wallet address but cannot sign: the wallet is `needs-device-approval`.
- **Authorizing another device needs a passkey** on the wallet. Without one, the app shows "This device is not authorized yet" and nothing can be done from that device.
- **Social recovery is off.** With an external (Supabase) identity the kit has no Google/Apple/Cavos credential to recover with, and turning it on blocks the first wallet creation. `NEXT_PUBLIC_CAVOS_RECOVERY=on` exists but is not usable today.
- **Consequence for admins:** an admin who loses the device key without a passkey loses their seat. That is why a passkey is required for invited admins, and why the team can replace an admin by approvals. If more admins are lost than the threshold allows, only the owner's emergency recovery remains (7-day wait).
- Do not change `NEXT_PUBLIC_CAVOS_APP_SALT`: every wallet address would change.

## `aes/gcm: invalid ghash tag`

- Cavos' vault sometimes fails the **first connect on a fresh browser** with this error. A reload connects fine.
- The app starts the connect over once by itself when it sees it. A watchdog also starts the wallet over when it does not get ready: after 20 s while connecting (no address yet, or the connect step), and after 60 s on a later step (fund, trustline, link). It restarts up to twice, then shows a failure with **Retry**.
- Adding a second passkey (`enrollPasskeyDefault`) can still hit it. Details and a ready-to-send report: `docs/cavos-issue-vault-ghash.md`.
- **Adding the wallet's passkey can fail with the same error** on a wallet that was just created. The vault keeps two records in two IndexedDB stores of its own origin: the device key (`<userId>:<appSalt>`) and the wrap of the wallet key made for it (`<appId>|<userId>`). The error means the wrap was made for a different device key than the one stored now. Our code cannot read or repair either store (another origin). The screen explains it in plain words (the raw text stays only on previews, in brackets); the console logs `[cavos] provider started` with a counter and the same counter on the enroll line, to tell whether more than one provider ran in that tab.
- **Is such a wallet recoverable?** Only while the vault still holds the key in this browser profile. Without a passkey or social recovery nothing else can restore it, and the address is fixed by the user id and the app salt (which must not change). For test accounts: use a new account. Funds on testnet are not real.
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
