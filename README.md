<p align="center"><img src="docs/assets/banner.png" alt="samehere" width="100%"></p>

# samehere

**Shared money, shared decisions.** samehere is a treasury for communities and small teams. The funds sit in a shared account (a Soroban smart contract on **Stellar testnet**) where admins approve every payment: no single person can move the money, and every payment is checked on the chain before the app calls it paid. Test keys and test USDC only; not custody, not mainnet.

## The problem

Communities, DAOs, collectives and small teams handle shared money with one person's wallet or a spreadsheet. Whoever holds the key can spend alone, nobody can prove what a payment was for, and when that person disappears the funds go with them. samehere puts the money in a shared account with an approval rule (2 of 3 by default), ties each payment to a receipt, and lets the team replace an admin who lost access.

## Live demo

- App: <https://samehereapp.vercel.app> (testnet; sign up, open a wallet with an email code, create an organization)
- Guide: <https://samehereapp.vercel.app/docs> · Video: <https://youtu.be/K04pfDCQuAI>

| | |
| --- | --- |
| ![Landing](docs/screenshots/landing-hero.jpg) | ![How it works](docs/screenshots/landing-how-it-works.jpg) |
| ![Features](docs/screenshots/landing-bento.jpg) | ![Mobile](docs/screenshots/landing-mobile.jpg) |

## How it works

1. A person signs up (passkey or email + password) and opens a **Pollar** wallet with an email code: no extension, no seed phrase.
2. Admin 1 creates an organization. Its shared account is a treasury contract deployed for that organization (default 2 of 3). Payments stay off until the team is complete.
3. Admins and members join with an app-generated link and code.
4. USDC deposits arrive on-chain and are assigned to funds. Members file spending requests with a receipt; an AI model only suggests the fields, a person confirms.
5. An admin proposes the payment (that counts as their approval); other admins approve; the approval that reaches the threshold also executes it.
6. The server marks the request **paid** only after it reads the transaction on the chain and checks recipient, amount and receipt fingerprint.
7. If an admin loses their wallet, the team replaces them by approvals (`propose_replace`). The owner also has an emergency recovery with a 7-day delay that any admin can cancel.

## Architecture

```mermaid
flowchart LR
  B["Browser"] --> N["Next.js 16 on Vercel"]
  N --> S["Supabase<br/>Auth, Postgres + RLS, Storage"]
  B --> P["Pollar<br/>wallet + signing"]
  B -->|"signed tx"| R["Soroban RPC (testnet)"]
  N -->|"reads + verifies"| R
  R --- C["Treasury contract v2<br/>+ USDC"]
```

| Layer | Technology |
| --- | --- |
| App | Next.js 16 (App Router), React 19, TypeScript strict, Tailwind v4, English and Spanish UI |
| Data | Supabase: Auth, Postgres with row-level security, private Storage for receipts |
| Chain | Soroban smart contract in Rust (`soroban-sdk` 23) on Stellar testnet, Circle test USDC |
| Wallets | Pollar embedded wallets (`@pollar/react`), SEP-53 signature to link a wallet to an account |
| AI | Anthropic SDK, only to pre-fill receipt fields |

Details: [`docs/architecture.md`](docs/architecture.md) · Known limits: [`docs/known-issues.md`](docs/known-issues.md) · Contract: [`contracts/README.md`](contracts/README.md)

## On-chain verification

The treasury contract source is in [`contracts/treasury`](contracts/treasury/src/lib.rs) with its tests. Anyone can check that what runs on testnet is this code.

| | |
| --- | --- |
| Contract version | v2 (`version()` returns 2) |
| WASM hash | `b067acd12c11961b2849742b067b3fd837e294237eea4bc0d3beff1226c910fe` |
| Network | Stellar testnet |
| Example transaction | [`edf83d79…8d36` on stellar.expert](https://stellar.expert/explorer/testnet/tx/edf83d791d189d02bae0886910ce52df6c32a36eda1c3b614172bc0df8bc8d36) |

**Verify it yourself**

1. Build the contract and hash it. The result must equal the WASM hash above:

   ```bash
   cd contracts
   rustup target add wasm32v1-none
   cargo build --release --target wasm32v1-none -p samehere-treasury
   sha256sum target/wasm32v1-none/release/samehere_treasury.wasm
   ```

2. Open the example transaction on [stellar.expert (testnet)](https://stellar.expert/explorer/testnet/tx/edf83d791d189d02bae0886910ce52df6c32a36eda1c3b614172bc0df8bc8d36): the invoked contract, the function called, the signers and the asset transfer are all public.
3. On stellar.expert (testnet) open the contract address shown in that transaction and check its code hash against the WASM hash above.
4. Every payment in the app links to its transaction ("Multisig on the explorer"); the app shows **Paid** only after its server verified that transaction.

## What is our own code and what is a library

**Written for samehere (this repository)**

- The **treasury contract** (`contracts/treasury`): multisig with team building, `propose` / `approve` / `reject` / `execute`, **admin rotation** by threshold (`propose_replace`), contract upgrade proposals, and owner emergency recovery. 22 unit tests (`cd contracts && cargo test`).
- The **approvals flow** (`src/chain/stellar`, `src/server`): proposal, proposer's approval, last approval executes, server-side verification of the transaction before a request is marked paid, deposit sync from chain events.
- Roles kept in step with the chain (`sync_team_roles`), invitations, wallet linking with SEP-53, receipts and reports, row-level security policies and their tests (`supabase/migrations`, Vitest on in-memory Postgres).

**Libraries we use (not ours)**: Next.js, React, Tailwind, Supabase, `@stellar/stellar-sdk`, `soroban-sdk`, Pollar (`@pollar/react`) for the wallet, `@simplewebauthn` for passkeys, the Anthropic SDK, Circle's USDC.

## Traction / building in public

> Placeholders for the team to fill in with real data. Nothing here is measured yet.

- Users / sign-ups: TODO
- Organizations created: TODO
- Payments proposed / executed on testnet: TODO
- Communities or teams piloting samehere: TODO
- Public updates (X posts, threads, demo videos, talks): TODO (X: <https://x.com/trysamehere>)
- Feedback received and what changed because of it: TODO
- Commit history: <https://github.com/mlo-aa/samehere/commits/main>

## Run locally

Requirements: Node 22+, pnpm 10, a Supabase project, a Pollar app (Test mode, Stellar enabled). Rust and `wasm32v1-none` only if you touch the contract.

```bash
pnpm install
cp .env.example .env.local     # fill in the variables below (no secrets are committed)
# apply supabase/migrations/0001 … 0019 in order (Supabase SQL editor)
pnpm dev                       # http://localhost:3000
```

Quality gate:

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm build && pnpm check:prerender
cd contracts && cargo test     # only if the contract changed
```

## Environment variables

Names only; values live in `.env.local` (never committed) and in Vercel.

| Name | Scope | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client | Supabase project |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | privileged database access (server routes, scripts) |
| `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` | client | Pollar app, Test mode key (`pub_testnet_...`). Without it there are no wallets; a Live key is ignored |
| `NEXT_PUBLIC_POLLAR_LOGIN_METHOD` | client | The one Pollar sign-in method the app expects: `email` (default), `google`, `github` or `oidc`. A person who comes back with another method is told which one to use. Turn the other methods off in the Pollar dashboard to hide them |
| `POLLAR_SECRET_KEY` | server only | Pollar Test mode secret key (`sec_testnet_...`). It lets the server ask Pollar which email owns a wallet, so the email code also signs people in to samehere. Without it the "Enter with the email code" button fails safely and the password and passkey keep working. A Live key is refused |
| `NEXT_PUBLIC_STELLAR_RPC_URL` | client | Soroban RPC (testnet). Default: the public testnet RPC |
| `NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH` | client | hash of the uploaded treasury contract that new organizations deploy (see `contracts/README.md`). Inlined at build time: redeploy after changing it |
| `TESTNET_FUNDER_SECRET` | server only | optional: secret key of a throwaway **testnet** account that tops up wallets with test XLM |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | server only | receipt reading (optional; without a key the form is filled by hand) |
| `PASSKEY_RP_ID`, `PASSKEY_ALLOWED_HOSTS` | server only | optional: widen the WebAuthn RP ID / allowed hosts |
| `RESEND_API_KEY`, `INVITE_EMAIL_FROM` | server only | optional, legacy email notice for invitations |
| `METRICS_ALLOWED_EMAILS` | server only | comma-separated emails allowed to open the private `/admin/metrics` dashboard (404 for everyone else). Empty = nobody |
| `DEMO_ADMIN_EMAIL`, `NEXT_PUBLIC_APP_URL` | scripts | only for `seed:demo` |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | client | Solana adapter (not part of the Stellar setup; leave empty) |
| `RUN_STELLAR_INTEGRATION`, `STELLAR_WASM_HASH` | tests | opt-in real-testnet tests (below) |

Set by the platform, not by you: `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`. `next.config.ts` turns them into `NEXT_PUBLIC_APP_BASE_URL`, and `NEXT_PUBLIC_DEPLOY_ENV` (previews show the wallet diagnostics panel; invitation links are built from the current deployment host).

## Scripts

Run with `pnpm <name>` or `pnpm tsx scripts/<file>`. Keys live in `.keys/` (git-ignored).

| Command | What it does |
| --- | --- |
| `pnpm dev` / `build` / `start` | Next.js |
| `pnpm lint` / `typecheck` / `test` | ESLint / `next typegen` + `tsc` / Vitest (includes RLS tests on in-memory Postgres) |
| `pnpm check:prerender` | builds, serves session pages against a fake Supabase, fails on prerender time/random errors |
| `pnpm seed:demo` / `reset:demo` | creates / removes the demo organization (3 admins, fund, request) on testnet |
| `scripts/stellar-upload-wasm.ts` | uploads the built contract WASM to testnet and prints its hash |
| `scripts/stellar-deploy.ts` | uploads the WASM and creates one reference treasury |
| `scripts/reset.sh` / `reset.sql` | **destructive**: empties the database after a `pg_dump` backup and a typed confirmation |
| `scripts/check-storage-rls.ts` | tests the storage bucket policies against a real Supabase |

Real-testnet tests (opt-in, about a minute, test funds only):

```bash
RUN_STELLAR_INTEGRATION=1 STELLAR_WASM_HASH=<hash> pnpm vitest run src/chain/stellar
```

Build the contract: `cd contracts && rustup target add wasm32v1-none && cargo build --release --target wasm32v1-none -p samehere-treasury`.

## Deploy

The project deploys from GitHub to Vercel: every branch gets a preview, `main` is production. `NEXT_PUBLIC_*` values are baked in at build, so redeploy after changing one. Migrations are applied by hand in Supabase. After a contract change: build the WASM, run `pnpm tsx scripts/stellar-upload-wasm.ts`, set `NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH` to the printed hash and redeploy; existing treasuries keep the code they were created with.

## Repository layout

```
src/app/         screens and API route handlers (App Router)
src/domain/      pure TypeScript: money (bigint), readiness, invites, validation
src/chain/       chain port + adapters: stellar/ (active, with pollar/ wallet), solana/ (legacy adapter, not used by the Stellar setup), testing/
src/server/      server-only logic: verifier, team, invites, receipts
src/i18n/        English keys + Spanish dictionary
contracts/       Soroban treasury contract (Rust), tests and README
supabase/        migrations (0001 … 0019) and dev-reset.sql
docs/            architecture, known issues, screenshots
scripts/         testnet seed and deploy, reset, checks
```

## License

MIT.
