# samehere

Shared money, shared decisions. samehere is a treasury for communities and small teams on **Stellar testnet**: the funds sit in a shared account (a Soroban contract) where admins approve payments and no single person can move money. Test keys and test USDC only; not custody, not mainnet.

- Live: <https://samehereapp.vercel.app> · Guide in the app: `/docs` · Video: <https://youtu.be/K04pfDCQuAI>
- How it is built: [`docs/architecture.md`](docs/architecture.md) · Known problems: [`docs/known-issues.md`](docs/known-issues.md) · Contract: [`contracts/README.md`](contracts/README.md)

## What it does

1. A person signs up (passkey or email + password). A **Cavos** wallet is created for them automatically: no extension, no seed phrase.
2. Admin 1 creates an organization. Its shared account is a treasury contract with a declared team (default 2 of 3). Payments stay off until the team is complete.
3. Admins and members are invited with an app-generated **link + 8-character code** (nothing is emailed).
4. Deposits (USDC) arrive on-chain and are assigned to funds. Members file spending requests with a receipt; an AI model only suggests the fields.
5. Admins approve on-chain with their wallets. The server marks a request **paid** only after verifying the transaction on the chain.
6. The team can later replace an admin (by approvals), and has an emergency recovery for the worst case.

## Stack

Next.js 16 (App Router, TypeScript strict) · React 19 · Tailwind v4 · Supabase (Auth, Postgres with RLS, private Storage) · Stellar testnet + Soroban contract (Rust, `soroban-sdk` 23) · `@stellar/stellar-sdk` · Cavos (`@cavos/kit`) · WebAuthn (`@simplewebauthn`) · Anthropic SDK (receipt reading) · Vitest, ESLint, pnpm · English and Spanish UI.

## Run locally

Requirements: Node 22+, pnpm 10, a Supabase project, a Cavos app (testnet). Rust + `wasm32v1-none` only if you touch the contract.

```bash
pnpm install
cp .env.example .env.local     # fill in the variables below
# apply supabase/migrations/0001 … 0015 in order (Supabase SQL editor)
pnpm dev                       # http://localhost:3000
```

Quality gate (all green before pushing):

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
| `NEXT_PUBLIC_CAVOS_APP_ID`, `NEXT_PUBLIC_CAVOS_APP_SALT` | client | Cavos app. The salt derives every wallet address: never change it after launch |
| `NEXT_PUBLIC_CAVOS_PASSKEY` | client | `1` shows the wallet-passkey UI and makes a passkey required for invited admins |
| `NEXT_PUBLIC_CAVOS_RECOVERY` | client | `on` enables Cavos social recovery. Leave empty (see `docs/known-issues.md`) |
| `NEXT_PUBLIC_STELLAR_RPC_URL` | client | Soroban RPC (testnet). Default: the public testnet RPC |
| `NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH` | client | hash of the uploaded treasury contract that new organizations deploy (see `contracts/README.md`). Inlined at build time: redeploy after changing it |
| `TESTNET_FUNDER_SECRET` | server only | optional: secret key of a throwaway **testnet** account that tops up wallets with test XLM |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | server only | receipt reading (optional; without a key the form is filled by hand) |
| `PASSKEY_RP_ID`, `PASSKEY_ALLOWED_HOSTS` | server only | optional: widen the WebAuthn RP ID / allowed hosts |
| `RESEND_API_KEY`, `INVITE_EMAIL_FROM` | server only | optional, legacy email notice for invitations |
| `DEMO_ADMIN_EMAIL`, `NEXT_PUBLIC_APP_URL` | scripts | only for `seed:demo` |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | client | Solana adapter (not part of the Stellar setup; leave empty) |
| `RUN_STELLAR_INTEGRATION`, `STELLAR_WASM_HASH` | tests | opt-in real-testnet tests (below) |

Set by the platform, not by you: `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`. `next.config.ts` turns them into `NEXT_PUBLIC_APP_BASE_URL`, `NEXT_PUBLIC_DEPLOY_ENV` and `NEXT_PUBLIC_CAVOS_ENV` (previews use the Cavos development environment; invitation links are built from the current deployment host).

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

## Deploy: Vercel preview

- The project deploys from GitHub. Every push to a branch creates a **preview**; the branch alias is `https://<project>-git-<branch>-<team>.vercel.app`. `main` is production: it changes only through a reviewed merge.
- Work on `feat/*` branches and validate on that branch's preview, not only locally.
- Variables are scoped per environment (and can be scoped to one branch). `NEXT_PUBLIC_*` values are baked in at build: change one, then redeploy.
- Database migrations are applied by hand in Supabase (SQL editor); a preview and production may point at different projects.
- After a contract change: build the WASM, run `scripts/stellar-upload-wasm.ts`, set `NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH` to the printed hash, redeploy. Existing treasuries keep the code they were created with.

## Repository layout

```
src/app/         screens and API route handlers (App Router)
src/domain/      pure TypeScript: money (bigint), readiness, invites, validation (no chain SDK imports)
src/chain/       chain port + adapters: stellar/ (active, incl. cavos/ wallet), solana/ (kept, not used by the Stellar setup), testing/
src/server/      server-only logic: verifier, team, invites, receipts
src/i18n/        English keys + Spanish dictionary (every UI string needs both)
contracts/       Soroban treasury contract (Rust) + its tests and README
supabase/        migrations (0001 … 0015) and dev-reset.sql
docs/            architecture, known issues
scripts/         seeds, deploy, reset, checks
```

## License

MIT.
