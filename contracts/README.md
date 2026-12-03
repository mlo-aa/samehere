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

Errors: `AlreadyInitialized 1, NotInitialized 2, InvalidConfig 3, NotAdmin 4, TeamNotReady 5, InvalidAmount 6, NoSuchProposal 7, NotActive 8, AlreadyVoted 9, NotApproved 10, NotBootstrap 11, AlreadyMember 12, NoFreeSeat 13, InvalidTeamChange 14`.

## Build, test, deploy

```bash
cd contracts
cargo test                                                            # 11 tests, native
rustup target add wasm32v1-none
cargo build --release --target wasm32v1-none -p samehere-treasury     # target/wasm32v1-none/release/samehere_treasury.wasm
cd .. && pnpm tsx scripts/stellar-deploy.ts                           # uploads the WASM and creates a reference instance (testnet, throwaway key in .keys/)
```

`Cargo.lock` pins `ed25519-dalek` 2.2.0 (3.0.0 does not build with soroban-sdk 23 test utilities).
