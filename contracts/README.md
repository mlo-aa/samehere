# samehere treasury contract (Soroban, Stellar **testnet** only)

The shared account of a samehere organization on Stellar: admins approve, nobody moves money alone.

| | |
| --- | --- |
| Network | Stellar **testnet** (`Test SDF Network ; September 2015`). Never mainnet. |
| Reference instance | `CCVDMQDBCGDJNPLZKUSUC4TZ7BHAXGANWE7OOCER5ZT2VFNMTDR6UJ3F` ([stellar.expert](https://stellar.expert/explorer/testnet/contract/CCVDMQDBCGDJNPLZKUSUC4TZ7BHAXGANWE7OOCER5ZT2VFNMTDR6UJ3F)) |
| WASM hash (what new treasuries deploy) | `8e784c1fa9d47589ea8722089efd23b3079e010627cf18f4075e48453e94cb33` → `NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH` |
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

### v2 — contract account (this source). Not deployed. Needs a Soroban review before it holds real funds.

The WASM hash in the table above is **v1**. That instance (`CCVD…`) has no `__check_auth` and no `propose_upgrade`. It cannot be upgraded in place. A treasury deployed from this source is v2: later WASM changes go through `propose_upgrade` and keep the same address.

| Function | Who | What |
| --- | --- | --- |
| `propose_auth(creator, escrow, token, amount, expiration) -> u64` | an admin, team ready | stores exactly two calls: `fund_escrow` on `escrow`, then SAC `transfer` of `token` from this treasury to that escrow, for `amount`. `token` must be the treasury asset. `expiration` is the first ledger sequence on which it is no longer valid. |
| `approve_auth` / `reject_auth` | an admin | same voting rules as a payment. |
| `__check_auth(payload, proposal_id, contexts)` | the Soroban host | authorizes only when that proposal is approved by `threshold` admins, not expired, and not used yet, and every context matches the stored calls in order. Then marks it consumed (status 4). No owner and no emergency key: a single admin cannot pass. |
| `propose_upgrade(creator, wasm_hash, expiration)` | an admin, team ready | opens a WASM swap. The blob must already be uploaded. |
| `approve_upgrade` / `reject_upgrade` / `execute_upgrade` | an admin | `execute_upgrade` needs `threshold` approvals, once, before `expiration`, then `update_current_contract_wasm`. |

`__check_auth` does not check an ed25519 signature. The admins already signed `approve_auth` with their G accounts. The host still binds `signature_payload` to the auth entry. This contract only checks the stored proposal.

What is matched on `fund_escrow`: the contract, the function name, three arguments, `signer` = this treasury, `amount`, and `expected_escrow.trustline.address` = the approved token. The rest of the Trustless Work `Escrow` struct is checked by that contract against its own storage. The `transfer` context must be `(treasury, escrow, amount)` on that same token. Any other context, function, or argument shape is rejected.

Errors: `AlreadyInitialized 1, NotInitialized 2, InvalidConfig 3, NotAdmin 4, TeamNotReady 5, InvalidAmount 6, NoSuchProposal 7, NotActive 8, AlreadyVoted 9, NotApproved 10, NotBootstrap 11, AlreadyMember 12, NoFreeSeat 13, InvalidTeamChange 14, AuthMismatch 15, Expired 16, Consumed 17`.

## Build, test, deploy

```bash
cd contracts
cargo test                                                            # 21 tests, native. Needs rustc 1.88 or newer (the lockfile does).
rustup target add wasm32v1-none
cargo build --release --target wasm32v1-none -p samehere-treasury     # target/wasm32v1-none/release/samehere_treasury.wasm
cd .. && pnpm tsx scripts/stellar-deploy.ts                           # uploads the WASM and creates a reference instance (testnet, throwaway key in .keys/)
```

`Cargo.lock` pins `ed25519-dalek` 2.2.0 (3.0.0 does not build with soroban-sdk 23 test utilities).
