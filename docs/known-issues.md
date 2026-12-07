# Known issues

## Wallets (Pollar)

- **Not verified end to end in this branch**: the code was ported from the Pollar integration that works on `main` and checked with unit tests; the testnet run (login, create org, 3 admins, 2-of-3 payment) is the preview's job. Pollar must have the Stellar chain enabled in its dashboard for the app, and the publishable key must be a Test mode key (`pub_testnet_...`).
- **The wallet is a second sign-in.** The first time in a browser (and after signing out) the person opens it with an email code sent by Pollar. It must be the same email as the samehere account: another email is closed and ignored.
- **Pollar's session lives in `localStorage`** (`pollar:<appId>:session`, `pollar:<appId>:dpopNonce`). Signing out of samehere removes it. A person who clears site data just signs in to the wallet again; the address does not change (it belongs to their Pollar account).
- **If Pollar loses or changes a person's wallet**, the address linked in `user_wallets` no longer matches and linking is refused (`wallet_conflict`): that account needs an operator.
- **Consequence for admins:** an admin who loses access to their Pollar login (their mailbox) loses their seat. That is why the team can replace an admin by approvals, and why the owner has the 7-day emergency recovery.
- Pollar's `pollar-*` modal styles load only with the SDK chunk.

## Wallets and USDC

- A new wallet may start with **0 XLM**. It is funded by friendbot or by `TESTNET_FUNDER_SECRET`; without them, network fees fail.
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
