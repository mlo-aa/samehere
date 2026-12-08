# Architecture

samehere is a Next.js app that coordinates three systems: **Supabase** (identity, data, receipts), **Pollar** (each person's wallet) and a **Soroban treasury contract** on Stellar testnet (the money and the approvals).

```mermaid
flowchart LR
  B["Browser"] -->|"screens, API calls"| N["Next.js on Vercel<br/>(App Router + route handlers)"]
  N -->|"Auth, Postgres + RLS, Storage"| S["Supabase"]
  B -->|"email-code sign-in"| V["Pollar<br/>holds the wallet and signs"]
  V -->|"signed transactions"| B
  B -->|"signed tx"| R["Soroban RPC / Horizon<br/>(testnet)"]
  N -->|"reads + verifies"| R
  R --- C["Treasury contract<br/>+ USDC (SAC)"]
```

## Principles

- **The chain is the authority** on who the admins are and whether a payment happened. The database mirrors it; it never decides it.
- **"Paid" is set only by the server**, after it reads the transaction and checks recipient, amount and receipt fingerprint. Never by the browser.
- **Money is integers**: minimum units as text, computed with `bigint`. No floats.
- **The AI only suggests.** Receipt reading pre-fills a form; a person confirms. It never proposes, approves or signs.
- **Chain code stays behind a port** (`src/chain/port.ts`). Stellar SDK imports are allowed only in `src/chain/stellar` (enforced by ESLint).
- Every UI string exists in English and Spanish (`src/i18n`); tests fail on a missing translation.

## Identity and wallets (Pollar)

**One-step sign-in (`PollarLoginBridge.tsx`, `/api/auth/pollar`).** The "Enter with the email code" button opens Pollar's code window; Pollar opens the person's Stellar wallet, which signs a one-time challenge (SEP-53, `POST /api/auth/pollar/challenge`, table `login_nonces`, migration 0019). The server verifies the signature, then asks Pollar's server API (`GET /v3/users?q=`, `POLLAR_SECRET_KEY`, server only) whether that email owns that exact wallet and was verified by Pollar (the email code or Google; GitHub or wallet providers do not count). Only then does it mint a magic-link token and redeem it on the spot, which creates the samehere account the first time (or opens the existing one) and sets the session cookie, and it links the wallet. Nothing the browser says about the email is trusted without both proofs, and a Pollar session left in the browser never signs anyone in without a click. Password and passkey sign-in still work.

Sign-in to samehere is Supabase (passkey via WebAuthn, or email + password, or an emailed code). Without the one-step button the wallet is a separate sign-in: **Pollar**, the only wallet provider, creates a Stellar (G…) wallet for the person's email and signs with it when they approve an action. The person opens it once per browser with an email code sent to the same address they use in samehere (`PollarBridge.tsx`, loaded on demand; the SDK is imported nowhere else).

Two rules keep one person's wallet from showing up for another:

- A Pollar session whose email differs from the signed-in samehere user is closed and ignored (the app asks for the wallet login again).
- Signing out of samehere also signs out of Pollar and deletes `pollar:<appId>:*` from `localStorage` (`SignOutButton`, `pollarSession.ts`).

When Pollar has a usable Stellar wallet, the app prepares it (`src/chain/stellar/pollar/`):

```mermaid
flowchart LR
  A["connect<br/>(Pollar session, same email)"] --> B["create<br/>(Pollar makes the Stellar wallet)"]
  B --> C["fund<br/>(the testnet funder)"]
  C --> D["USDC trustline<br/>(signed by Pollar, non-blocking)"]
  D --> E["link<br/>(SEP-53 signature checked by the server)"]
  E --> F["user_wallets"]
```

The link step is what lets the server trust a wallet: the wallet signs a one-time challenge (SEP-53) and the server checks that signature against the G address itself. Admin status is never taken from the browser. Transactions are built by samehere with the wallet as their source, signed by Pollar (`signTx`) and submitted to Soroban RPC.

On Vercel **previews** a small diagnostics panel (`WalletDiagnostics`) shows the build, the wallet's phase and step and the last wallet lines; production never does.

## Treasury contract v2

One contract instance per organization (`contracts/treasury`). Admins are G accounts; every state change is `require_auth` by the caller.

| Function | Who | Effect |
| --- | --- | --- |
| `initialize` | first admin | team = admins given, `threshold`, asset (USDC SAC), declared team (default 2 of 3). The first admin becomes **owner** |
| `add_member`, `set_threshold` | an admin | team building, only while `threshold == 1`; the last seat arrives together with the declared threshold |
| `propose` | an admin | payment proposal (recipient, amount, memo = SHA-256 of the receipt). Refused until the team matches the declaration |
| `propose_replace` | any admin | swap admin `old` for `new` (threshold unchanged) |
| `propose_upgrade` | any admin | run other contract code (`memo` = WASM hash) |
| `approve`, `reject` | an admin | one vote each. Approved at `threshold` approvals; rejected once the threshold is unreachable |
| `execute` | an admin | applies an approved proposal once: pays through the asset contract, swaps the admin, or upgrades. Payments also need the team ready |
| `start_recovery`, `finish_recovery` | owner only | emergency: names the declared team; it takes over after **7 days** |
| `cancel_recovery` | any current admin | stops a pending recovery |
| `get_config`, `get_proposal`, `proposal_count`, `get_recovery`, `version` | anyone | reads (`version` is 2; v1 has none) |

```mermaid
stateDiagram-v2
  [*] --> activa: propose / propose_replace / propose_upgrade
  activa --> aprobada: approvals >= threshold
  activa --> rechazada: threshold unreachable
  aprobada --> ejecutada: execute
  activa --> obsoleta: recovery completed (epoch +1)
  aprobada --> obsoleta: recovery completed (epoch +1)
```

(Proposal states on-chain are 0 active, 1 approved, 2 executed, 3 rejected; an old `epoch` makes a proposal stale and unusable.)

**Emergency recovery** exists for one case: so many admins lost their keys that the threshold can never be reached. It bypasses the threshold on purpose. Limits: only the owner starts it, nothing happens for 7 days, any current admin can cancel, it can only install the declared team shape, and older proposals become stale. Residual risk: whoever controls the owner's wallet takes the treasury if no admin cancels in time. Full interface and errors: `contracts/README.md`.

## USDC and trustlines

The asset is Circle's testnet USDC (`USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, 7 decimals). The treasury is a contract account: deposits and payments go through the asset's Stellar Asset Contract (`transfer`), not a classic payment. A **person's wallet** is a classic G account and needs a **trustline** to receive USDC. Without it, executing a payment fails with `Error(Contract, #13)`; the app shows a plain message instead. The wallet preparation adds the trustline automatically (signed by the person's Pollar wallet, funded by the testnet funder), and the new-request form warns when the payee has none.

## Roles

| Role | Where it comes from | Can |
| --- | --- | --- |
| **owner** | contract: the first admin (creator); follows the seat if replaced | everything an admin can, plus start an emergency recovery |
| **admin** | database role, **proven by the chain** (wallet is a contract member) | create funds, propose, approve, execute, invite, replace admins |
| **requester** (`solicitante`) | invitation | see overview, incomes and **own** requests; file requests with a receipt |
| **reader** (`lector`) | invitation, or a replaced admin | read-only |

A replaced admin keeps read access as a reader. `sync_team_roles()` (server only) keeps roles in step with the chain.

## End-to-end flows

**Sign-up to wallet.** Sign up or sign in → wallet preparation (above) → address saved in `user_wallets`.

**Create an organization.** Admin 1 signs two transactions: deploy the contract from the stored WASM hash, then `initialize` (alone, threshold 1, declared team 2 of 3). Payments stay off.

**Invite people.** An admin creates an invitation: a link plus an 8-character code (alphabet without look-alike characters), valid 7 days, single use. Only SHA-256 hashes are stored. The invited person opens the link (or types the code at `/invite`), creates an account with email + password (no email confirmation needed), and the server accepts the invitation and puts them in the organization.

**Pay a request (v2).** An admin proposes the payment: the proposal already counts as the proposer's approval. Each further admin approves; the approval that reaches the threshold also executes the payment in the same action (the app sends `approve` and then `execute` back to back; the contract is unchanged). The server marks the request paid only after reading the transaction.

**Build the admin team.** Invite an admin the same way; they open their wallet. An existing admin adds that wallet on-chain (`add_member`); the last seat raises the threshold to the declared one and payments turn on.

```mermaid
sequenceDiagram
  participant R as Requester
  participant S as Server
  participant A as Admins (wallets)
  participant C as Contract
  R->>S: request + receipt (AI suggests fields, person confirms)
  A->>C: propose(to, amount, receipt hash)
  A->>C: approve (x threshold)
  A->>C: execute
  C-->>C: USDC transfer to the payee
  S->>C: read the transaction
  S-->>R: marks the request paid (only if it matches)
```

**Deposits.** The server syncs USDC `transfer`/`mint` events whose recipient is the treasury and lists them as incomes to assign to funds.

**Replace an admin (v2).** Only for a complete team (as many admins on the chain as the team declared, read from `get_config`): while seats are free, an invited person is added with `add_member` instead (one signature; the last seat also sets the declared threshold), and the app refuses to open a replacement. Contract v3 (`--features v3`, not deployed) enforces the same rule on chain: `propose_replace` fails with `TeamNotReady` while `admins.len() < declared_members`. Any admin invites the replacement (link + code) from *Invitations → Change the team*. The newcomer opens their wallet; an admin signs `propose_replace`; other admins approve; any admin applies it. The seat is swapped on-chain and roles are synced. Invitation and replace links are built from the origin of the current request (or `NEXT_PUBLIC_APP_URL` in production), never from a branch alias; accepting an invitation always uses the organization of that invitation. After a rotation the new admin is labelled with their email from `admin_invites.wallet`.

**Emergency recovery.** The owner picks the declared number of people with verified wallets and starts the recovery; any admin may cancel for 7 days; afterwards the owner completes it.

## Data

Supabase Postgres with RLS on every table; only server routes with the service role write verified facts (wallet links, paid status, roles from the chain). Receipts live in a private bucket. Main tables: `organizations`, `members`, `funds`, `incomes`, `expenses`, `proposals`, `invites`, `admin_invites`, `user_wallets`, `user_passkeys`, `events` (append-only). Migrations: `supabase/migrations/0001 … 0015`.
