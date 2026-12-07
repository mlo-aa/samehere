# Architecture

samehere is a Next.js app that coordinates three systems: **Supabase** (identity, data, receipts), **passkey smart wallets** (each person's wallet, controlled by their own passkey) and a **Soroban treasury contract** on Stellar testnet (the money and the approvals).

```mermaid
flowchart LR
  B["Browser"] -->|"screens, API calls"| N["Next.js on Vercel<br/>(App Router + route handlers)"]
  N -->|"Auth, Postgres + RLS, Storage"| S["Supabase"]
  B -->|"passkey signs the wallet's authorization"| P["Passkey<br/>(Face ID / fingerprint / phone)"]
  B -->|"signed call"| N
  N -->|"sponsor pays the fee, sends"| R["Soroban RPC<br/>(testnet)"]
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

## Identity and wallets (passkey smart wallets)

Sign-in is Supabase (passkey via WebAuthn, or email + password). The wallet is separate: a **Stellar smart wallet** (a `C…` contract account from `passkey-kit`, fixed wallet WASM) whose signer is a **secp256r1 passkey** the person creates on their device. samehere never holds a key.

- **Create** (registration or first sign-in without a wallet): the browser makes the passkey and the kit prepares the deployment (`src/chain/stellar/passkey/kit.ts`). `POST /api/wallet/create` checks the deployment field by field (fixed wallet WASM, the kit's public deployer, salt = hash of the credential id, address, first signer = this credential), then deploys it **paid by the sponsor** (`src/server/sponsor.ts`). The `C…` address, the credential id and its public key are saved in `user_wallets`.
- **Prove control**: `POST /api/wallet/challenge` issues a single-use server challenge; the passkey signs it; `POST /api/wallet/link` verifies the WebAuthn assertion against the saved public key (`src/server/walletAssertion.ts`, rp id from `resolveRp`), burns the challenge atomically (`consume_wallet_challenge`) and only then marks the wallet verified. Nothing on-chain is needed.
- **Another device**: the app already knows the wallet (Supabase), so it only asks for the passkey. A passkey synced by iCloud/Google opens the same wallet with no codes. If the device has no passkey, the dialog offers "use my phone (QR)". Mercury/indexers are not used: the kit gets the wallet's birth data from our own database.
- **Second passkey** (Settings): added as another signer of the same wallet (`kit.addSecp256r1`), recorded in `wallet_signers`.
- **Calls and fees**: a contract call is simulated in the browser, the wallet's authorization entry is signed with the passkey, and `POST /api/wallet/sponsor` rebuilds the transaction with the **sponsor** as source and fee payer. The sponsor refuses anything that is not an `invokeContract` call, any authorization entry that is not an address credential, and any entry authorized by itself, so it can never spend its own funds on a caller's behalf. People never see gas.
- **Treasury deploy**: a passkey wallet cannot be a contract deployer through the kit, so the sponsor deploys an empty treasury and the wallet calls `initialize`.
- The kit needs `@stellar/stellar-sdk` 16 while the app uses 17: `.pnpmfile.cjs` pins the kit's own copy and the app aliases it as `stellar-sdk-16`. Objects never cross between the two: only base64 XDR strings.

## Treasury contract v2

One contract instance per organization (`contracts/treasury`). Admins are `G` accounts or `C` passkey wallets (the contract uses `Address::require_auth`, which both satisfy); every state change is `require_auth` by the caller.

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

The asset is Circle's testnet USDC (`USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, 7 decimals). The treasury is a contract account: deposits and payments go through the asset's Stellar Asset Contract (`transfer`), not a classic payment. A **person's wallet** is a passkey smart wallet (`C…`), which keeps its USDC in the asset contract and needs no trustline. A classic **G** payee does need one: without it, executing a payment fails with `Error(Contract, #13)`; the app shows a plain message, and the new-request form warns when the payee has none.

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

**Replace an admin (v2).** Any admin invites the replacement (link + code) from *Invitations → Change the team*. The newcomer opens their wallet; an admin signs `propose_replace`; other admins approve; any admin applies it. The seat is swapped on-chain and roles are synced.

**Emergency recovery.** The owner picks the declared number of people with verified wallets and starts the recovery; any admin may cancel for 7 days; afterwards the owner completes it.

## Data

Supabase Postgres with RLS on every table; only server routes with the service role write verified facts (wallet links, paid status, roles from the chain). Receipts live in a private bucket. Main tables: `organizations`, `members`, `funds`, `incomes`, `expenses`, `proposals`, `invites`, `admin_invites`, `user_wallets`, `user_passkeys`, `events` (append-only). Migrations: `supabase/migrations/0001 … 0015`.
