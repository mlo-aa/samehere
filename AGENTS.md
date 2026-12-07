<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Rules for AI agents working on this repo

Self-contained: everything you need is on this page.

## Naming
- The product name is **samehere**, always lowercase: in code, copy, docs, commits and PRs, including at the start of a sentence or a heading. Never "Samehere" or "SameHere".

## Git
- **Never push to `main`**, never force-push, never merge to `main`. It is production.
- Work on a `feat/<topic>` branch (or `fix/<topic>`). Push only that branch: `git push -u origin feat/<topic>`.
- Do not open a pull request unless asked. Small, focused commits in English.
- Never commit secrets: no `.env*` files, no `.keys/`, no tokens, private keys or service-role keys, not even in tests or docs. Env vars appear as **names only**.

## Before every push
```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm build && pnpm check:prerender          # when screens or routes changed
cd contracts && cargo test                   # when the contract changed
```
All must be green. Fix the cause; do not skip or weaken tests.

## Validate on the preview
- A push to a branch creates a Vercel preview. Check the change there (the branch alias), not only locally. NEXT_PUBLIC_* variables are baked at build time: redeploy after changing one.
- Supabase migrations are applied by hand in the Supabase SQL editor; say which ones a change needs. A new migration must be added to the list in `src/db/rls.test.ts`.

## Never do
- Run `scripts/reset.sh` or `reset.sql` (they empty the database).
- Use mainnet or real funds. Stellar **testnet** and test keys only.
- Let the sponsor (`TESTNET_FUNDER_SECRET`) authorize anything: it may only be the source and fee payer of a transaction.

## Code rules
- TypeScript strict. Money is integer minimum units as text, computed with `bigint`; never `number` for amounts.
- `src/domain/` is pure TypeScript with no chain SDK imports. `@stellar/*` only inside `src/chain/stellar`; the rest of the app uses the port in `src/chain/port.ts` (ESLint enforces it).
- The AI only suggests; it never creates proposals, approves, signs or moves money.
- A request is "paid" only when the server verifier has checked the transaction on the chain. The chain, not the database, decides who is an admin.
- Every UI string needs English and Spanish: a `t("…")` literal plus an entry in `src/i18n/es.ts` (no duplicate keys). Server error messages shown on screen are translated too. Tests fail otherwise.
- Pages that read the session need `await connection()` before creating the Supabase client (cacheComponents is on); `pnpm check:prerender` guards this.
- Add tests with the change. RLS and migrations are tested against in-memory Postgres (`src/db/rls.test.ts`); the contract has native tests (`contracts/treasury/src/test.rs`).

## Where things are
- Product and flows: `README.md`, `docs/architecture.md`; known problems: `docs/known-issues.md`; contract interface: `contracts/README.md`.
- Contract change checklist: edit `contracts/treasury/src/lib.rs` and tests, `cargo test`, build the WASM, run `pnpm tsx scripts/stellar-upload-wasm.ts`, update the hash in `contracts/README.md`, set `NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH` in Vercel, redeploy.

## Working with the user
- Reply in Spanish with voseo ("vos") in chat; code, comments and commits in English.
- Prefer ready-to-run commands and prompts over conceptual explanations.
