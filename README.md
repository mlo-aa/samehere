# samehere

**Shared money. Shared decisions.**

> **TL;DR:** samehere is a shared treasury for communities and small teams, running on **Stellar testnet**. The money sits in a 2-of-3 shared account (our own Soroban contract). Everyone gets a **Cavos wallet** automatically when they sign in (no extension, no seed phrase, no second login), and signs in with a **passkey** (or email + password as backup). Admin 1 creates the organization; admins 2 and 3 are invited **by email** and their Cavos wallets are added on-chain; payments stay off until the declared 2-of-3 team is complete. Deposits arrive on-chain, members file spending requests with a receipt (an AI model pre-fills the fields, a person confirms), admins approve on-chain, and the server only marks a request **Paid** after it verifies the transaction on the blockchain. UI in English and Spanish. **Demo video (3-minute pitch):** <https://youtu.be/K04pfDCQuAI> · Live demo: <https://samehereapp.vercel.app> · How it works: <https://samehereapp.vercel.app/docs>. Testnet only, test keys only, not custody.

## What it is and the problem it solves

Communities, associations, startups and DAOs handle shared money with tools that don't fit: a spreadsheet anyone can edit, a chat where "someone approved", receipt photos that get lost, and one person holding the key to everything. The result: nobody knows how much money is free, how much is committed, or who authorized what, and reporting to the people who contributed the money is manual work.

**samehere** puts the rules in the system:

1. The money lives in a **2-of-3 shared account** (a Soroban contract): no single person can move it alone. Whoever creates the organization can start **alone** and add admins 2 and 3 later, **by email**; while the team is incomplete, payments are off.
2. Every income is detected **on-chain** and assigned to a **fund**; a request can't spend more than its fund has free.
3. Every expense carries a **receipt** with a SHA-256 fingerprint; the AI only **suggests** the fields, a person confirms them.
4. Administrators **approve on-chain** and the payment is executed in USDC.
5. A **server verifies the transaction** (token, amount, recipient, memo) before showing "Paid · verified on-chain". Neither the browser nor an administrator can mark it by hand.
6. The **fund report** builds itself and can be published as a read-only page, without names or files.

> Testnet and test keys only. Not custody, not tax or accounting advice, not a mainnet product.

## Live demo

- **App:** <https://samehereapp.vercel.app>
- **Demo video (3-minute pitch):** <https://youtu.be/K04pfDCQuAI>
- **Launch video:** also on the landing, right after the hero: <https://samehereapp.vercel.app> (file `/video/samehere-demo.mp4`).
- **How it works (in the app, English and Spanish):** <https://samehereapp.vercel.app/docs>
- **Repository:** <https://github.com/mlo-aa/samehere>
- **X:** [@trysamehere](https://x.com/trysamehere)

## Screenshots

| | |
| --- | --- |
| ![Landing: hero with floating cards](docs/screenshots/landing-hero.jpg) | ![Landing on a phone](docs/screenshots/landing-mobile.jpg) |
| ![How it works: a request with an AI-read receipt](docs/screenshots/landing-how-it-works.jpg) | ![Rules and verifiable numbers](docs/screenshots/landing-bento.jpg) |

## Features

- **Passkeys (optional)**: sign in with a fingerprint, face or device PIN (WebAuthn, discoverable credentials: no email to type). Add or remove passkeys in *Account settings* (`/app/settings`); the sign-in button is on `/login`. The server verifies the assertion against a one-time challenge (2-minute life), checks the origin and RP ID against an allow-list and that the signature counter only goes up, and then creates the Supabase session itself (the service role never reaches the browser). A passkey session cannot claim email invitations: that still needs a real email link. Password and magic link work exactly as before. Needs migration `0006`.
- **Community profile (optional)**: a short description (up to 280 characters) and a logo, edited by admins in *Community settings* (`/orgs/<id>/settings`). Not asked when creating the community; after creating, the invite checklist suggests it. Shown in the overview, the sidebar, the finance dashboard and the CSV/PDF reports; without a logo the initials appear on the brand color. Uploads (PNG, JPG or WebP, up to 1 MB) are checked by their real content, cropped to a square, resized to 512 px and stored as PNG. SVG is not accepted: it is a document that can carry scripts and references.
- **Email and password sign-in** (at least 8 characters) with sign-up on the same screen, and an email **code** as a secondary option: `/login` (and `/invite/<token>`, with the invited address locked) emails a 6-digit code with `signInWithOtp` (`shouldCreateUser: false` on login) and verifies it with `verifyOtp({ type: 'email' })`; resend waits 60 s, and the same email still carries the magic link. A code counts like a link for claiming invitations (`/auth/claim`). **The Supabase email template must include `{{ .Token }}`** (Authentication → Emails → Magic Link); the app never changes Auth settings. With "Confirm email" turned off in Supabase, sign-up goes straight in.
- **Organizations with a 2-of-3 shared account (Soroban contract)**: admin 1 creates it from their Cavos wallet. The default is **"Just me for now"**: the contract starts with a single member, the organization declares 2-of-3 (configurable: 1–7 admins and the number of approvals) and **payments stay off** until the team is complete; with **"I have all the wallets"** it is created with the whole team from the start. The contract itself refuses payments until the declared team is in place. Members are read from the chain and re-checked on every admin action. Contract id, WASM hash and interface: [`contracts/README.md`](contracts/README.md).
- **Invitations without emails** (`/orgs/<id>/invite`, migration `0012_app_invites.sql`): "Invitar" creates a single-use invitation valid for 7 days and shows the admin a link (built from the current deployment host, see `src/lib/appUrl.ts`) plus an 8-character code, with "Copiar link" and "Compartir por WhatsApp". Only SHA-256 hashes are stored. The invited person opens `/invite/<token>` (or types the code at `/invite`), creates an account or signs in with email + password (the server creates the account already confirmed: the invitation is the proof, Supabase sends no email) and lands inside the organization. The old email/magic-link invite code is still in the repo but no screen uses it. Admin invitations ("Invite admin", the shared-account signers) use the same link + code (migration `0013_admin_app_invites.sql`): accepting one binds the account's email to the invitation, and the steps after that are unchanged (the wallet opens by itself, an existing admin adds it to the shared account with one signature, then it activates).
- **Admins by email, with Cavos wallets**: an administrator invites the email; the person signs in to samehere with that same email (their Cavos wallet is prepared automatically) and an existing administrator adds that wallet to the shared account on-chain. Once the team is complete the threshold becomes 2 and payments turn on. Cavos keeps the keys in a device enclave protected by a passkey (no social recovery: sign-in is samehere's own): easy access, not a hardware wallet. Details at <https://samehereapp.vercel.app/docs>.
- **Login**: **"Sign in with a passkey"** is the main path (hidden if the browser has no passkey support). Backup: email + password (Supabase Auth) with "Forgot my password" (`/reset`). After the first password login the app offers once to create your passkey. No Google, no "connect wallet".
- **Finance dashboard (admins)** at `/orgs/<id>/dashboard` (also `/app/<id>/dashboard`), the treasury balance read from the chain (cached for 30 s), deposits and Paid payments for this and last month, average monthly spend and runway, and a chart of the last 6 months; the **approval queue** (oldest first, days waiting, a badge after 3 days, which admins still have to sign, direct Approve/Execute link); and **exports**: pick a date range and download a **CSV** or a **PDF** (date, requester, category/description, amount, status, receipt link, explorer link, with the organization, network, treasury address and totals in the header). Only administrators can export, and receipt links open the request page, which hands out the file only to people who may see it. Aggregates run on the server; the chain is read once for the balance, once for the team and at most 12 times for votes, never once per row.
- **Incomes and funds**: the server detects deposits to the vault, an administrator assigns them to a fund, and the app shows Assigned, Paid, Reserved and Free. A proposal that would exceed what is free is blocked.
- **Invitations**: an administrator invites an email as requester or reader. The invitation is claimed only when that person opens a link sent to their email (signing up is not enough). No automatic emails and no custom tokens.
- **Requests with an AI-read receipt**: upload a JPG, PNG or PDF (up to 5 MB); an Anthropic model **suggests** provider, amount, currency, date and category, and the person confirms or corrects. If the amount read differs from the amount requested, there is an alert. If the AI fails, the manual form works the same.
- **Changing the team (contract v2)**: *Invitations → Change the team*. Any admin can invite the replacement of an admin who lost their device or left (the same link + code); the replacement opens their wallet, an admin signs the proposal and the other admins approve it like a payment; applying it swaps the seat on-chain and the app turns the old admin into a reader and the newcomer into an admin. Treasuries made with the first contract (v1) cannot do this and say so. Admins must also add a **passkey** (when `NEXT_PUBLIC_CAVOS_PASSKEY=1`) before their invitation completes. **Emergency recovery** (owner only, 7-day wait, any admin can cancel) exists for when too many admins lost their keys: it is a deliberate back door, read the risk in [`contracts/README.md`](contracts/README.md). Note: closing an incognito window deletes the device key of that wallet; without a passkey, a new session cannot sign.
- **Payments in USDC**: proposal, approvals and execution signed with each administrator's Cavos wallet, and on-chain verification before marking "Paid". With an incomplete team the server records no proposals and moves nothing to "approved" or "paid". Asset: Circle's testnet USDC (`USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, 7 decimals, trustline required, faucet <https://faucet.circle.com/>); deposits to the treasury (a `C...` contract) go through the asset's SAC, **not** a classic Payment.
- **Fund report**, internal, and a **public read-only page** (`/r/<fund>`), with totals, categories, links to the transactions and receipt fingerprints. It never shows files, names, concepts or personal wallets.
- **Landing** and **UI** that are responsive and accessible, honoring `prefers-reduced-motion`.
- **`/app` dashboard:** when signed in, `/` and `/orgs` go to `/app`, which lists the organizations; inside each one there is a sidebar, a full-screen overview and an optional first-run tour.
- **English and Spanish:** UI and landing with an EN/ES switch (cookie `samehere-lang`, defaulting to the browser language); the landing is served per language at `/l/en` and `/l/es`.
- **Landing with the launch video** right after the hero, and a public documentation page at `/docs`.

## Architecture

```mermaid
flowchart LR
  U["Person (browser)"] -->|"HTTPS"| N["Next.js 16 on Vercel<br/>screens + route handlers"]
  U -->|"passkey + enclave (Cavos)"| P["Cavos wallet<br/>(G... account)"]
  P -->|"transactions"| S[("Stellar testnet<br/>Soroban treasury + USDC")]

  N -->|"Auth, Postgres with RLS, private Storage"| DB[("Supabase")]
  N -->|"reads incomes, verifies payments"| S
  N -->|"receipt reading (server only)"| A["Anthropic API"]
  U -->|"uploads the receipt with their session"| DB
```

The path of a payment, and who trusts what:

```mermaid
sequenceDiagram
  participant R as Requester
  participant W as App (Next.js)
  participant D as Supabase (RLS)
  participant C as Stellar (Soroban)
  participant A as Anthropic
  R->>W: uploads the receipt
  W->>A: reads the file (server only)
  A-->>W: suggestion (validated with zod)
  W-->>R: pre-filled, editable fields
  R->>D: request + receipt (SHA-256 hash)
  Note over W,C: Admin 1 proposes, Admin 2 approves, anyone executes
  W->>C: reads the proposal and checks that it pays what was requested
  C-->>W: executed transaction
  W->>C: verifies token, amount, recipient and memo
  W->>D: marks "paid" (only the server's verifier)
```

Design decisions the code enforces (with tests):

- **Money as integers**: minimum units stored as text and computed with `BigInt`; never `number`.
- **"Paid" is only marked by the server's verifier**, and a database trigger also enforces it.
- **The AI suggests, never acts**: `src/ai` cannot import chain, server or database code (ESLint rule). A receipt's text is treated as data, not as an instruction.
- **Only `src/chain/<name>/**` imports chain SDKs** (`@stellar/*`, and the dormant `@solana/*`), also by ESLint rule. Everything else talks to the `src/chain/port.ts` port (which is why the chain can be swapped).
- **Administrator = member of the shared account on the chain.** Each person's wallet is linked once, after they sign a test message with their Cavos key and the server checks on Horizon that this key is a signer of the account (`/api/wallet/link`). An admin is activated only when the chain lists that linked wallet (never a wallet sent by the browser).
- **No payments without the full team**: the organization declares 2-of-3 and the server compares it with the multisig on the chain before proposing, registering or approving (with a test, even if the chain said "approved" with a single vote).

## Stack

Next.js 16 (App Router, strict TypeScript) and Tailwind v4 on Vercel · Supabase (Auth, Postgres with RLS, private Storage) · Stellar testnet with a Soroban contract (Rust, `soroban-sdk`) and `@stellar/stellar-sdk` · Cavos (`@cavos/kit`) wallets with passkeys (WebAuthn, `@simplewebauthn`) · Anthropic SDK for receipt reading · `zod`, Vitest, ESLint, pnpm · Inter Tight, DM Sans and DM Mono typefaces.

## How to try it as a judge

### Quick path (3 minutes, nothing to install, no wallet)

Watch the **demo video** first (3-minute pitch): <https://youtu.be/K04pfDCQuAI>.

1. Open <https://samehereapp.vercel.app>. Walk through the landing: the hero, the **launch video** (right after it), "How it works" (the flow animates as you scroll) and the security section. The how-it-works guide, including the "Wallets with Cavos" block, is at <https://samehereapp.vercel.app/docs>.
3. You land on `/app` and see "You are not in an organization yet": ask an admin to add you, or create a community of your own.
4. Open **Create your organization**: the default is "Just me for now"; your wallet is prepared automatically ("Preparing your wallet…") and the shared account is created from it.
4. Open **Create your organization**: the default is "Just me for now"; your wallet is prepared automatically ("Preparing your wallet…") and the shared account is created from it.
5. **Sample public report** (`/r/<fund>`, the end result without an account): there is none published yet; it will be added here when it exists. Meanwhile, the guided demo generates one.

### Full path (Stellar testnet)

You need nothing installed: sign in, and your Cavos wallet is created and funded with testnet XLM (friendbot). For the payment you need testnet USDC (<https://faucet.circle.com/>).

1. **Create your organization**: choose the admins (1–7) and the approvals needed (default 2 of 3), and sign the creation of the shared account; or leave **"Just me for now"** and add admins 2 and 3 by email from *Invitations* (payments turn on once the team is complete).
2. Deposit testnet USDC to the treasury address the organization shows. In **Incomes and funds** it appears within seconds as an unassigned income.
3. Create a fund and assign the income.
4. In **Spending requests**, create a request: upload a receipt (the AI pre-fills the fields if configured; otherwise fill them by hand) and submit it.
5. Open the request → **Propose the payment** (signature 1) → another admin **Approve** (signature 2) → **Execute the payment** (signature 3). After executing, the app verifies on-chain and shows **Paid · verified on-chain**.
6. In the fund open **Report** → **Make public** and open the link in a private window.

To see everything without preparing wallets, run the **guided demo** (below): a single command leaves the organization ready.

## Install and run locally

Requirements: Node 22+, pnpm 10, a Supabase project (migrations `0001`–`0015` applied) and a Cavos app (testnet) with its app id and salt.

```bash
pnpm install
cp .env.example .env.local      # fill in the values (names in the table below)
pnpm dev                        # http://localhost:3000
```

### Environment variables (`.env.local`, not committed)

Only names are listed: values are requested from each service and never written in the repository, in issues or in chat.

| Variable | What for | Where |
| --- | --- | --- |
| `NEXT_PUBLIC_CAVOS_APP_ID` | id of your Cavos app (testnet), from the Cavos dashboard | client |
| `NEXT_PUBLIC_CAVOS_APP_SALT` | app salt of that Cavos app: with the user id it determines each person's wallet address. Do not change it after launch | client |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | client and server |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public (anon) key | client and server |
| `SUPABASE_SERVICE_ROLE_KEY` | service key. **Server only**: registers organizations, syncs incomes, verifies payments, claims invitations, public pages | server |
| `DEMO_ADMIN_EMAIL` | only for `seed:demo`: the email you sign in with | scripts |
| `NEXT_PUBLIC_APP_URL` | optional: the base URL the seed prints (defaults to <https://samehereapp.vercel.app>) | scripts |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | receipt reading with AI. Without a key the form is filled by hand; `AI_MODEL` defaults to `claude-sonnet-5-5`. The AI summary of the report is still disabled | server only, never `NEXT_PUBLIC_` |
| `PASSKEY_RP_ID` | optional: widen the passkey RP ID to a parent domain (it must be a suffix of the request host). Default: the request host | server only |
| `PASSKEY_ALLOWED_HOSTS` | optional: extra hosts, comma separated, where passkeys may be used (production `samehereapp.vercel.app`, this project's Vercel previews and `localhost` are always allowed) | server only |
| `NEXT_PUBLIC_STELLAR_RPC_URL` | Soroban RPC for Stellar **testnet** (defaults to `https://soroban-testnet.stellar.org`) | client and server |
| `NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH` | hash of the uploaded treasury contract that new Stellar organizations deploy (public; value in `contracts/README.md`) | client |
| `NEXT_PUBLIC_CAVOS_PASSKEY` | `1` shows the wallet-passkey UI ("Add passkey" button and the one-time passkey offer). Off by default while the vault's `invalid ghash tag` error is with Cavos; the code stays | client |
| `NEXT_PUBLIC_CAVOS_RECOVERY` | `on` turns social recovery + enclave approval on. Off by default: with the Supabase login the kit has no social credential and refuses to create the wallet. On Vercel previews (never production) a wallet error shows Cavos' real `code: message` on screen | client |
| `TESTNET_FUNDER_SECRET` | **secret** key (`S...`) of a throwaway Stellar **testnet** account that tops up people's wallets with 10 test XLM when they have less than 5 (Cavos creates accounts with sponsored reserves and 0 XLM, and friendbot does not fund existing accounts). Optional: without it only new accounts get friendbot. Never real funds | server only, never `NEXT_PUBLIC_` |
| `RESEND_API_KEY` | **secret** Resend key. With `INVITE_EMAIL_FROM` it turns on the invitation email ("Te invitaron a un nuevo espacio en samehere"); without them nothing is emailed and the admin copies or shares the link | server only, never `NEXT_PUBLIC_` |
| `INVITE_EMAIL_FROM` | sender of that email, an address on a domain verified in Resend, e.g. `samehere <hola@your-domain>` | server only |

In Supabase:

- **Authentication → URL Configuration**: set the site URL and add `<your-url>/auth/callback` to the redirect URLs.
- **Authentication → Providers → Email**: leave "Confirm email" turned off so password sign-up goes straight in. That is why invitations are **not** claimed with the password, but with an email link.

### Migrations

In the Supabase SQL Editor, in this order (each one after the previous):

1. `supabase/migrations/0001_init.sql`: schema, RLS, private `receipts` bucket, server functions.
2. `supabase/migrations/0002_demo_purge.sql`: allows deleting **only** organizations whose name ends in "(demo)" (used by the demo reset).
3. `supabase/migrations/0003_pending_invites.sql`: simple invitations (`pending_invites` table and server-only functions). Without it the "Invite people" screen fails.
4. `supabase/migrations/0004_invites_server_only.sql`: invitations are written only from the server, approving unconfirmed accounts is removed, and `accept_invites_for_user` is replaced. Can be applied more than once.
5. `supabase/migrations/0005_org_admins_later.sql`: declared team (2-of-3) per organization, admin invitations by email and their activation (server only). Idempotent; it must be applied before using "Just me for now".

6. `supabase/migrations/0006_passkeys.sql`: `user_passkeys` (the owner reads and deletes their own; only the server writes) and one-time `webauthn_challenges` with an atomic `consume_webauthn_challenge`. Idempotent; needed for passkeys.
7. `supabase/migrations/0007_passkey_sessions_rate_limits.sql`: `passkey_sessions` (which Supabase sessions were created by a passkey, so they never claim email invitations; server-only) and `rate_limits` with an atomic `take_rate_limit` (the passkey limit, 30 per minute, shared by every instance). Idempotent; needed for passkeys.
8. `supabase/migrations/0008_org_profile.sql`: `organizations.description` (up to 280) and `logo_path` (exactly `<org id>/logo-<12 hex>.png`, which also rules out `..` and other folders), and the public-read `org-logos` bucket (PNG, 1 MB; only that organization's admins add or delete, through `is_admin`). Idempotent. Not applied automatically: until you apply it, the profile fields are simply empty and saving a profile fails with a short message.

9. `supabase/migrations/0014_pending_admin_invite_active.sql`: the "you were invited to be an admin" notice goes away once the account is an admin of that organization.
10. `supabase/migrations/0015_team_rotation.sql`: `admin_invites.replaces_wallet` and the server-only `sync_team_roles()` (roles follow the chain after a replacement or a recovery). Needed for *Change the team*.

`supabase/dev-reset.sql` deletes everything samehere owns so you can reapply from scratch (**destructive, development only**).

### Tests and quality

```bash
pnpm lint && pnpm typecheck && pnpm test   # all green before pushing
pnpm build
```

The suite includes domain and money, the chain adapters' contract, the RLS policies against a real in-memory Postgres database (PGlite) with the migrations (0001 to 0011), the receipt reader with a fake client (including a prompt-injection test), invitations and claiming, and that the README quotes the demo's exact figures. The tests against devnet and against the real Anthropic API are optional and skipped when there is no configuration: `RUN_DEVNET_INTEGRATION=1 pnpm vitest run src/chain/solana` spends test SOL.

## Scripts (`scripts/`)

Run with `pnpm tsx scripts/<name>.ts`. Keys live in `.keys/` (ignored by Git: never committed).

| Script | What it does |
| --- | --- |
| `reset.sh` / `reset.sql` | **empties** the database (public tables, auth users, storage objects) keeping schema, RLS and the buckets. Makes a `pg_dump` backup first and asks you to type the project ref. **The pull request never runs it** |
| `seed-demo.ts` | the demo seed (below) |
| `stellar-deploy.ts` | deploys the treasury contract to Stellar testnet |
| `check-storage-rls.ts` | tests the bucket policies against your real Supabase with two temporary users |
| `gen-keys.ts`, `create-test-token.ts`, `c0-*`, `c3-*`, `c5-*` | the original Solana devnet experiments; the Solana adapter is kept dormant (no screen uses it) |

`pnpm check:prerender` builds, serves the session-reading pages against a fake Supabase and fails on any "unstable value ... while prerendering" error.

Tests against Stellar testnet (optional): `RUN_STELLAR_INTEGRATION=1 STELLAR_WASM_HASH=<hash> pnpm vitest run src/chain/stellar`.

### Starting from clean data

```bash
scripts/reset.sh      # backup (pg_dump) + empties public tables, auth users and storage objects; asks for confirmation
```

Then apply migrations if needed (`0011_user_wallets.sql` is new) and run `pnpm seed:demo`.

## Guided demo

The story: a **sponsor** pays 3000 USDC to an **organization** for an event. The app detects the income and it is assigned to the **Community Event** fund. A **requester** paid 1000 USDC for the venue and files a request with a receipt. Two of three administrators approve, it is executed, verified, and the report updates. All names are generic and fictional (no real people, companies or emails) and carry the "(demo)" mark: Orbit Community (demo), Acme Sponsor (demo), Community Event (demo), Requester (demo), Admin A, B and C (demo).

### Prepare (once per rehearsal, no manual steps)

```bash
pnpm seed:demo         # resets the previous demo and creates Orbit Community (demo), its 3 admins, the fund and the requester's request with its receipt
pnpm reset:demo        # only deletes the demo (organization, request and receipt)
```

`seed:demo` runs on Stellar testnet with throwaway keys in `.keys/orbit-*.json` (funded by friendbot): it creates a real 2-of-3 shared account with `admin-a`, `admin-b` and `admin-c`, and makes the sponsor pay a real **3000 USDC** (a demo token issued by a throwaway account, because Circle's USDC cannot be minted) into it. The requester's request waits. The three admins of the demo are those keys: to *sign* in the app, create a real organization with your own Cavos wallet.

### 3-minute demo

What each screen shows, with the exact figure. The quoted texts are the interface's.

| Time | What you do | What should be visible |
| --- | --- | --- |
| 0:00 | Open the organization **Orbit Community (demo)** | "Approvals needed: **2 of 3**"; three members read from the chain; "Admin verified" |
| 0:20 | Open **Incomes and funds** | an **unassigned** income of **3000 USDC** (the sponsor's real payment) with a link to the explorer |
| 0:45 | Look at the fund **Community Event (demo)** and go to **Spending requests → the requester's request** → **Propose the payment** | Fund: Assigned **0 USDC**, Reserved by requests **1000 USDC**, Free **-1000 USDC**. The proposal is **blocked**: "Not enough free money in this fund (free after this request: -1000 USDC)" |
| 1:05 | In **Incomes and funds**, assign the income to the fund (label "Acme Sponsor (demo)") | Assigned **3000 USDC**, Paid **0 USDC**, Reserved **1000 USDC**, Free **2000 USDC** |
| 1:25 | Open the request | **1000 USDC**, receipt from "Venue Demo SA" (2026-01-15, venue), SHA-256 **adedf02992a11efbca34f71e19dd218483ee35480d28498bef4314aad7f0583f**, "Open the receipt file" opens the PDF |
| 1:45 | **Propose the payment** and sign with your Cavos wallet (1st signature) | "Awaiting approvals", "On-chain proposal #…", **0 of 2 approvals** |
| 2:10 | **Approve** and sign (2nd signature, a second admin) | **1 of 2 approvals** and then **2 of 2 approvals**; status "Approved · ready to pay" |
| 2:30 | **Execute the payment** and sign (3rd signature) | "Executed. Verifying the payment on the chain..." and then **"Paid · verified on-chain"** with the verification time and the link to the transaction |
| 2:50 | Back in **Incomes and funds**, open **Report** → **Make public** → open the link in a private window | Fund: Assigned **3000 USDC**, Paid **1000 USDC**, Reserved **0 USDC**, Free **2000 USDC**. Public report: Received **3000**, Paid **1000**, Reserved **0**, Balance **2000**, Free to request **2000** (all in USDC); no names or files |

Summary the report shows (computed from the figures, **not** AI-generated, so without the AI label):

> This fund received 3000 USDC and has paid 1000 USDC in 1 verified payment. No money is reserved by open requests. 2000 USDC is still free. The largest spending category is venue (1000 USDC).

The vault ends with **2000 USDC**. Signing the approvals needs the demo admins' wallets: the three signatures come from the Cavos wallets of real admins of a real organization, or from the throwaway keys in `.keys/` with the testnet integration script.

If the demo breaks: `pnpm reset:demo && pnpm seed:demo` and start over (a new shared account is created each time).

## Security and limits

**What protects today**

- **RLS on every table** in Supabase. Each member only reads their organization; a requester only sees their own requests; invitations are only readable by administrators and only written by the server. The policies are tested against the real migration.
- **Private receipts bucket**: upload and read go through Storage policies; the server reads the real bytes, validates the type and size (5 MB) and computes the SHA-256 itself. File links last 2 minutes.
- **Administrators**: membership in the shared account checked on the chain, repeated on every admin action. A person's wallet is linked only after a Cavos signature is verified server side and the signing key is confirmed as a signer of that account on Horizon; email-based activation also needs the samehere session from an email link.
- **Bounded AI**: the model has no tools, its output is validated with `zod` (extra keys are dropped), the amount is converted with `BigInt` on the server, and everything read is an editable suggestion. There is a cap of 20 reads per user per hour.
- **Payments**: a payment only counts after verifying token, amount, recipient and memo on the chain; the income syncer has a single flight at a time and a size limit.
- **Public pages** with an allow-list of fields: no names, concepts, providers, personal wallets or files.
- **Secrets**: the service key and the Anthropic key are server-only; the throwaway testnet keys of the seed live in `.keys/`, ignored by Git.

**Known risks and limits**

- It is **testnet** with test keys: there is no audit or independent security review, and it must not be used with real money.
- With "Confirm email" turned off, having a confirmed email proves nothing: that is why invitations require an email link. A requester or reader who came in through an invitation has no wallet; being an administrator requires being in the multisig on the chain (with the Cavos wallet linked to a verified email).
- **Cavos sign-in:** Cavos trusts Supabase as "Your own sign-in" (Dashboard → App → Environments): issuer `<supabase url>/auth/v1`, the project's JWKS URL and audience `authenticated`. The app passes the Supabase access token (`identityToken`, always the current one) and the user id is the token's `sub`; with no valid session the wallet is not connected. Needs `@cavos/kit` 0.7+.
- **Cavos wallets:** the app passkey (login) and the Cavos passkey (wallet approval, held at `vault.cavos.xyz`) are different WebAuthn credentials: you may be asked for a passkey twice. A Cavos wallet is a pure function of the user id and `NEXT_PUBLIC_CAVOS_APP_SALT`: changing the salt changes every address. This was exercised with unit tests and the testnet contract suite; it depends on your Cavos app (testnet) being configured.
- **Shared account:** while the team is incomplete (threshold 1) a single admin key could move funds directly on the chain without going through samehere: it is best not to receive funds until the team is complete. Soroban RPC keeps about a week of events and the app scans about a day of them to find deposits.
- The AI read cap lives in each Vercel instance's memory: it is a cost brake, not a strict limit.
- If a payment's verification fails, the request stays "approved" and the reason is recorded, but there is no screen to resolve it. A registered and rejected proposal is left orphaned on the chain.
- The public Soroban RPC may rate-limit (set your own in `NEXT_PUBLIC_STELLAR_RPC_URL`).
- Receipt reading only runs on files up to 4 MB (Vercel's body limit); a larger one is typed by hand.

## Structure

```
src/config/              name and tagline (brand.ts) and metadata (seo.ts): a single place
src/domain/              pure TS: money, liquidity, states, hash, report, invitations (no chain imports)
src/chain/               port + adapters (stellar is the one in use; solana is kept dormant; two fakes and the contract suite)
contracts/               the Soroban treasury contract (Rust) and its tests
src/server/              dashboard and export data, PDF report, income syncer, proposals, verifier, public report, invitations, demo seed
src/ai/                  receipt reading with Anthropic and summary (interfaces; the summary has no provider)
src/app/                 Next.js screens and routes (App Router)
src/components/          shared UI (logo, shapes, toasts, skeletons, landing)
supabase/migrations/     schema, RLS and functions
scripts/                 reset, seed and testnet scripts
docs/screenshots/        screenshots used by this README
```

## Roadmap

- AI summary of the report (today the report uses a deterministic summary).
- A screen to resolve a failed payment verification and clean up orphaned proposals.
- Sending invitation emails and member management (change role, remove).
- Stellar adapter (the port is there; the adapter is a skeleton) and assets other than USDC.
- Budgets per category and exports (CSV, accounting).
- AI read cap shared across instances, and observability.
- Independent security review before even thinking about mainnet.

## License

MIT. See [`LICENSE`](LICENSE).

## Team

- **Emilio**: product and development.

Made for the **dev3pack** hackathon. Sky photos: Kaiya Inouye (Pexels License), CHUTTERSNAP (Unsplash License) and Dinkum (CC0, Wikimedia Commons).
