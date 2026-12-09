# samehere treasury contract (Soroban, Stellar **testnet** only)

The shared account of a samehere organization on Stellar: admins approve, nobody moves money alone.

| | |
| --- | --- |
| Network | Stellar **testnet** (`Test SDF Network ; September 2015`). Never mainnet. |
| Reference instance (v1, kept as it was) | `CCVDMQDBCGDJNPLZKUSUC4TZ7BHAXGANWE7OOCER5ZT2VFNMTDR6UJ3F` ([stellar.expert](https://stellar.expert/explorer/testnet/contract/CCVDMQDBCGDJNPLZKUSUC4TZ7BHAXGANWE7OOCER5ZT2VFNMTDR6UJ3F)) |
| WASM hash (what new treasuries deploy today) | `b067acd12c11961b2849742b067b3fd837e294237eea4bc0d3beff1226c910fe` (contract **v2**, as on `main`) → `NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH`. The first contract (v1, `8e784c1f…cb33`) cannot change its admins; treasuries made with it show a notice to create a new one. **This branch adds `__check_auth`**, so a build of this source is not that hash and must not be uploaded until a Soroban review says so. |
| Asset | Circle USDC **testnet**: `USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` (7 decimals) |
| Asset contract (SAC) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` |

The WASM hash is of the build made for this repository; rebuilding on another toolchain can give another hash. Deposits to the
treasury (a contract account, `C...`) go through the asset's SAC (`transfer`), **not** a classic Payment. Test USDC: <https://faucet.circle.com/>.

## Interface

| Function | Who | What |
| --- | --- | --- |
| `initialize(admins: Vec<Address>, threshold: u32, asset: Address, declared_threshold: u32, declared_members: u32)` | first admin signs | once. The team can start with one admin at threshold 1. `declared_*` is the team the organization promises (for example 2 of 3). |
| `add_member(caller, member, new_threshold: Option<u32>)` | an admin | only while `threshold == 1`; no seat beyond the declared team; the **last** seat must come with the declared threshold. |
| `set_threshold(caller, new_threshold)` | an admin | finishes a stuck setup: every seat filled, threshold still low. Only to the declared threshold. |
| `propose(creator, to, amount: i128, memo: BytesN<32>) -> u64` | an admin | `memo` is the SHA-256 of the receipt. **Refused until the declared team is in place** (`members >= declared_members` and `threshold >= declared_threshold`). |
| `approve(caller, id)` / `reject(caller, id)` | an admin | one vote each. Approved at `threshold` approvals; rejected once the threshold can no longer be reached. |
| `execute(caller, id)` | an admin | pays `to` through the asset's SAC, once, only if approved and the team is ready. Emits `executed(id) -> (to, amount, memo)`. |
| `get_config()`, `get_proposal(id)`, `proposal_count()` | anyone | reads. Proposal status: 0 active, 1 approved, 2 executed, 3 rejected. |

### v2: changing the team, upgrading, emergency recovery

| Function | Who | What |
| --- | --- | --- |
| `propose_replace(creator, old, new) -> u64` | any admin | opens a proposal to swap admin `old` for `new`. Same `approve` / `reject` as a payment; `execute` applies it. The threshold and the declared team do not change. Checked again at `execute` (the team may have changed). If `old` was the owner, the ownership moves to `new`. |
| `propose_upgrade(creator, wasm_hash) -> u64` | any admin | opens a proposal to run other contract code (`memo` holds the hash of an uploaded WASM). Applied by `execute`. |
| `start_recovery(owner, admins, threshold)` | the owner only | EMERGENCY (see the risk below). Names the declared team (exactly `declared_members` admins and `declared_threshold`) that takes over after **7 days**. |
| `cancel_recovery(caller)` | any current admin | stops a pending recovery. |
| `finish_recovery(owner)` | the owner only, after the wait | the named team replaces the admins and the threshold; `epoch` goes up, so every proposal opened before is `Stale` (cannot be voted or executed). |
| `get_recovery()`, `version()` | anyone | the pending recovery (or none); `2`. A v1 treasury has no `version()`: that is how the app tells them apart. |
| `propose_auth(creator, escrow, token, amount, expiration) -> u64` | an admin, team ready | opens a one-time authorization of Trustless Work `fund_escrow` for that escrow, token and amount. `expiration` is the first ledger sequence on which it is no longer valid. The stored calls are exactly the escrow invocation and the SAC `transfer` inside it. |
| `approve_auth(caller, id)` / `reject_auth(caller, id)` | an admin | same threshold as a payment. A vote on a proposal from an older `epoch` is `Stale`. |
| `get_auth_proposal(id)` | anyone | reads it. Status 4 means `__check_auth` already consumed it. |
| `__check_auth(signature_payload, signature, auth_contexts)` | the host | `signature` is the auth proposal id. Authorizes only that exact tree, once. Rejects a different amount, destination, token or function, an extra context, a replay, fewer than `threshold` approvals, an expired proposal, an owner or recovery that did not pass the threshold, a proposal from an older `epoch`, and a proposal whose approvers are no longer all seated. |

Proposal fields added in v2: `kind` (0 pay, 1 replace, 2 upgrade), `old` (the admin leaving), `epoch`. Config fields: `owner` (the first admin; follows the seat when replaced) and `epoch`.
New errors: `Stale 15, NotOwner 16, RecoveryPending 17, NoRecovery 18, TooEarly 19, InvalidRecovery 20`. Auth proposals add `AuthMismatch 21, Expired 22, Consumed 23`.

`propose_upgrade` on this branch is the one from `main`: `(creator, wasm_hash)`, applied by `execute` with the same 2 of 3. It has no expiration argument. The expiration lives on `propose_auth`. v1 still has neither function.

`__check_auth` does not replace the payment path. `execute` of a payment is still the SAC transfer, and the treasury is the direct caller, so that path does not go through `__check_auth`. A fund authorization and a team change are different proposals. Replacing an admin needs the threshold (`propose_replace` → `approve` → `execute`). If one of the admins who approved a fund is then replaced, that fund authorization becomes `Stale` and is not consumed. Finishing a recovery bumps `epoch` and does the same. Replacing an admin who did not approve leaves the fund usable. The owner and `start_recovery` / `finish_recovery` cannot authorize a fund by themselves.

**The emergency recovery is a risk, on purpose isolated.** It is a back door for one case: so many admins lost their keys that the threshold can never be reached again (for example 2 of 3 lost). It is not governed by the threshold. What limits it: only the owner can start it; nothing happens for 7 days; any current admin can cancel it during that time; it can only install the declared team shape (same number of admins and threshold); and proposals opened before it become stale. What it does not limit: whoever controls the owner's wallet, if nobody cancels in 7 days, takes the treasury (a single remaining admin that is not watching is enough for that). Keep the owner's wallet safe, give it a passkey, and cancel any recovery you did not start.
A lone admin can also cancel a legitimate recovery; that is the price of the safeguard.

Errors: `AlreadyInitialized 1, NotInitialized 2, InvalidConfig 3, NotAdmin 4, TeamNotReady 5, InvalidAmount 6, NoSuchProposal 7, NotActive 8, AlreadyVoted 9, NotApproved 10, NotBootstrap 11, AlreadyMember 12, NoFreeSeat 13, InvalidTeamChange 14`.

## Build, test, deploy

```bash
cd contracts
cargo test                                                            # 33 tests, native (also 33 with --features v3; one test swaps)
rustup target add wasm32v1-none
cargo build --release --target wasm32v1-none -p samehere-treasury     # target/wasm32v1-none/release/samehere_treasury.wasm
cd .. && pnpm tsx scripts/stellar-upload-wasm.ts                       # uploads the WASM and prints its hash (testnet, throwaway key in .keys/)
pnpm tsx scripts/stellar-deploy.ts                           # uploads the WASM and creates a reference instance
```

`Cargo.lock` pins `ed25519-dalek` 2.2.0 (3.0.0 does not build with soroban-sdk 23 test utilities).

## Reproducible build

On `main`, building the source gives the exact WASM that is on testnet: `sha256sum target/wasm32v1-none/release/samehere_treasury.wasm` prints `b067acd12c11961b2849742b067b3fd837e294237eea4bc0d3beff1226c910fe`. That statement is for the deployed v2, which does not include `__check_auth`. This branch's source will not hash to that value. Do not upload a build of this branch, and do not change `NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH`, until a Soroban review accepts it. Use the committed `Cargo.lock` and `cargo build --release --target wasm32v1-none -p samehere-treasury` when that review happens.

## v3 (next version, not deployed)

`cargo build --release --target wasm32v1-none -p samehere-treasury --features v3` builds the next contract version (`version()` returns 3). The feature flag only changes one thing: `propose_replace` fails with `TeamNotReady` while the team has fewer admins than it declared (`admins.len() < declared_members`); the seats are filled with `add_member` instead (no approvals while the threshold is 1). On `main`, the default build (no feature) is byte-for-byte the deployed v2, hash `b067acd1…10fe`, and the local v3 hash is `ac1f873b1ec437e66e339f02f1e6fb0dfc082bb38ab8caaf3bbafbd04600e9f7`. Neither hash matches a build of this branch, because `__check_auth` is in both. `cargo test --features v3` runs the v3 test. Nothing here is on the network.
