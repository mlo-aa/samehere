<p align="center"><img src="docs/assets/banner.png" alt="samehere" width="100%"></p>

# samehere

**Shared money, shared decisions.** A shared treasury for teams and communities, held in a Soroban contract on Stellar, where every expense needs M-of-N admin approval and is paid in USDC.

- Pitch deck: <https://docs.google.com/presentation/d/1aiW8xaRMGRYxZ3SeL_IVqx315JBJJlEEZ3ANbCjZe2U/edit?usp=sharing>
- App: <https://samehereapp.vercel.app> (Stellar testnet, test USDC)

## Problem

In most teams and communities, one or two people control the shared money. Everyone else has to trust them, and anyone who funds the group gets reports they cannot verify. When that person loses a key or disappears, the funds go with them. A plain multisig protects the keys, but it does not tell members what each payment was for.

## Solution

samehere puts the team's money in a shared account (a Soroban smart contract) with an approval rule, 2 of 3 by default. Every expense carries a receipt, needs the required approvals, and is paid in USDC straight from the contract. The app shows **Paid** only after its server has read the transaction on Stellar and checked the recipient, the amount and the receipt fingerprint. If an admin loses access, the team replaces them by approval.

## How it works

1. **Create an organization.** A person signs up and opens a Pollar wallet with an email code (no extension, no seed phrase). Admin 1 creates the organization, which deploys a treasury contract for it with a declared team (2 of 3 by default).
2. **Multisig treasury on Soroban.** Admins join by an app-generated link and code. Payments stay off until the team on-chain matches the declared team.
3. **M-of-N approvals.** Members file a spending request with a receipt. An admin proposes the payment (this counts as their approval) and the other admins approve until the threshold is reached.
4. **Payment execution.** The approval that reaches the threshold executes the payment: the contract transfers USDC through the asset contract, once.
5. **On-chain verification.** The server reads the transaction, checks it against the request and only then marks it paid. Every payment links to its transaction on [Stellar Expert](https://stellar.expert/explorer/testnet).
6. **Admin replacement.** `propose_replace` swaps an admin by approval. The owner also has an emergency recovery with a 7-day delay that any admin can cancel.

## Architecture

```mermaid
flowchart LR
  B["Browser"] --> N["Next.js on Vercel"]
  N --> S["Supabase<br/>Auth, Postgres + RLS, Storage"]
  B --> P["Pollar<br/>email wallets, signing"]
  B -->|"signed transaction"| R["Soroban RPC<br/>(Stellar testnet)"]
  N -->|"reads and verifies"| R
  R --- C["Treasury contract<br/>+ USDC"]
```

- **Next.js on Vercel**: screens and route handlers (App Router).
- **Supabase**: identity, organizations, requests, receipts and reports, with row-level security.
- **Pollar email wallets**: each person's Stellar wallet is opened with an email code and signs transactions. A SEP-53 signature links the wallet to the account.
- **Soroban treasury contract**: the money and the approvals.
- **USDC on Stellar testnet**: Circle's test USDC, 7 decimals.

More detail: [`docs/architecture.md`](docs/architecture.md). Known limits: [`docs/known-issues.md`](docs/known-issues.md).

## Infrastructure and tech stack

| Layer | Technology |
| --- | --- |
| App | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, English and Spanish UI |
| Data | Supabase: Auth, Postgres with row-level security, private Storage for receipts |
| Chain | Stellar testnet, Soroban smart contract in Rust (`soroban-sdk`), `@stellar/stellar-sdk` |
| Wallets | Pollar embedded wallets (`@pollar/react`), passkeys (`@simplewebauthn`) as an alternative sign-in |
| Asset | Circle USDC on Stellar testnet |
| AI | Anthropic SDK, only to pre-fill receipt fields; a person confirms every field |
| Hosting | Vercel (preview per branch, `main` is production) |
| Tests | Vitest (including RLS tests on in-memory Postgres), `cargo test` for the contract |

## Smart contract

Source: [`contracts/treasury`](contracts/treasury/src/lib.rs), with tests. Interface and errors: [`contracts/README.md`](contracts/README.md).

| Function | Who | What |
| --- | --- | --- |
| `initialize(admins, threshold, asset, declared_threshold, declared_members)` | first admin | Runs once. Sets the admins, the threshold, the USDC asset and the team the organization declares (for example 2 of 3). |
| `add_member(caller, member, new_threshold)` | an admin | Builds the team while the threshold is 1. The last seat comes together with the declared threshold. |
| `propose(creator, to, amount, memo)` | an admin | Creates a payment proposal. `memo` is the SHA-256 of the receipt. Refused until the declared team is in place. |
| `approve(caller, id)` | an admin | One vote per admin. The proposal is approved when the threshold is reached. |
| `execute(caller, id)` | an admin | Pays `to` through the asset contract, once, only if approved and the team is ready. Emits an `executed` event. |
| `propose_replace(creator, old, new)` | an admin | Proposes swapping an admin. It is approved and executed like a payment. |

The contract also has `set_threshold`, `reject`, `propose_upgrade`, an owner emergency recovery (`start_recovery`, `cancel_recovery`, `finish_recovery`) and read functions (`get_config`, `get_proposal`, `proposal_count`, `version`).

The contract is unaudited and runs on testnet only.

**Verify it yourself.** Build the contract and compare its hash with the one in `contracts/README.md`:

```bash
cd contracts
rustup target add wasm32v1-none
cargo build --release --target wasm32v1-none -p samehere-treasury
sha256sum target/wasm32v1-none/release/samehere_treasury.wasm
```

## Run locally

Requirements: Node 22+, pnpm 10, a Supabase project, a Pollar app in Test mode with Stellar enabled. Rust and the `wasm32v1-none` target are only needed if you change the contract.

```bash
pnpm install
cp .env.example .env.local     # fill in the variables below
# apply supabase/migrations in order (Supabase SQL editor)
pnpm dev                       # http://localhost:3000
```

Environment variables (names only; values go in `.env.local` and in Vercel, never in git):

| Name | Scope | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client | Supabase project |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | privileged database access |
| `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` | client | Pollar app key, Test mode |
| `NEXT_PUBLIC_POLLAR_LOGIN_METHOD` | client | the Pollar sign-in method the app expects (`email` by default) |
| `NEXT_PUBLIC_STELLAR_RPC_URL` | client | Soroban RPC (testnet) |
| `NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH` | client | hash of the uploaded treasury contract that new organizations deploy |
| `TESTNET_FUNDER_SECRET` | server only | optional: throwaway testnet account that tops up wallets with test XLM |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | server only | optional: receipt reading |
| `PASSKEY_RP_ID`, `PASSKEY_ALLOWED_HOSTS` | server only | optional: passkey settings |
| `RESEND_API_KEY`, `INVITE_EMAIL_FROM` | server only | optional: invitation emails |
| `METRICS_ALLOWED_EMAILS` | server only | emails allowed to open the private metrics dashboard |
| `DEMO_ADMIN_EMAIL`, `NEXT_PUBLIC_APP_URL` | scripts | only for `pnpm seed:demo` |

Quality gate:

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm build && pnpm check:prerender
cd contracts && cargo test     # only if the contract changed
```

## Team

- Tamara Ortega
- Emilio Alfaro
- Sebastián Ceciliano

## SoW

https://docs.google.com/document/d/1GhOBhcCkD_o78675cdV0dVg_uGnXl4V7OaIwTHoObRM/edit?usp=sharing


Based in Costa Rica, building on Stellar.

## Links

- Pitch deck: <https://docs.google.com/presentation/d/1aiW8xaRMGRYxZ3SeL_IVqx315JBJJlEEZ3ANbCjZe2U/edit?usp=sharing>
- App: <https://samehereapp.vercel.app>

## License

MIT.
