// Test XLM for a person's wallet on Stellar TESTNET (friendbot hands out worthless coins, so there is no risk in funding any new address).
//
// Order of the wallet preparation: fund -> link. Link needs the account to exist on Horizon (it checks the signer there) and the account only
// exists after friendbot, so fund can NOT require the wallet to be in the database yet. Rules:
//  - the address may come from the browser, but only while the account does not exist on testnet yet (Horizon 404);
//  - an account that already exists is never funded again ("exists": the step is skipped);
//  - if this person already has a linked wallet, only that one can be funded.
// Every failure says its exact cause in the log (`reason`) and a stable `code` in the answer.

export const FRIENDBOT = "https://friendbot.stellar.org";
export const HORIZON = "https://horizon-testnet.stellar.org";

export type FundReason = "bad_address" | "wallet_mismatch" | "horizon_unreachable" | "horizon_error" | "friendbot_unreachable" | "friendbot_rejected";
export type FundResult =
  | { ok: true; funded: boolean; exists: boolean }
  | { ok: false; status: number; code: "bad_address" | "wallet_mismatch" | "network_unavailable" | "faucet_unavailable"; reason: FundReason; detail: string };

export interface FundDeps { /** Address check (the route passes the chain reader's, which also checks the checksum). */ validate?: (a: string) => boolean; fetcher?: (url: string) => Promise<Response>; log?: (line: string, extra: Record<string, unknown>) => void }

const get = (u: string) => fetch(u, { signal: AbortSignal.timeout(20_000) });

/** `linked` = the wallet already stored for this person (or null); `requested` = the address the browser sent (or null to use `linked`). */
export async function fundWallet(input: { userId: string; linked: string | null; requested: string | null }, deps: FundDeps = {}): Promise<FundResult> {
  const f = deps.fetcher ?? get;
  const log = deps.log ?? ((line, extra) => console.error(`[wallet/fund] ${line}`, extra));
  const fail = (status: number, code: Extract<FundResult, { ok: false }>["code"], reason: FundReason, detail: string): FundResult => {
    log(reason, { userId: input.userId, detail });
    return { ok: false, status, code, reason, detail };
  };

  const wallet = input.requested ?? input.linked;
  if (!wallet || !(deps.validate ?? ((a) => /^G[A-Z2-7]{55}$/.test(a)))(wallet)) return fail(400, "bad_address", "bad_address", wallet ? "not a G address" : "no address and no linked wallet");
  if (input.linked && input.linked !== wallet) return fail(409, "wallet_mismatch", "wallet_mismatch", `linked ${input.linked} differs from requested ${wallet}`);

  let account: Response;
  try { account = await f(`${HORIZON}/accounts/${wallet}`); }
  catch (e) { return fail(502, "network_unavailable", "horizon_unreachable", String(e)); }
  if (account.ok) return { ok: true, funded: false, exists: true }; // already on the chain: nothing to fund
  if (account.status !== 404) return fail(502, "network_unavailable", "horizon_error", `Horizon answered ${account.status}`);

  let res: Response;
  try { res = await f(`${FRIENDBOT}/?addr=${encodeURIComponent(wallet)}`); }
  catch (e) { return fail(502, "faucet_unavailable", "friendbot_unreachable", String(e)); }
  if (res.ok) return { ok: true, funded: true, exists: false };
  const body = await res.text().catch(() => "");
  if (/already funded/i.test(body)) return { ok: true, funded: false, exists: true }; // raced with another request
  return fail(502, "faucet_unavailable", "friendbot_rejected", `friendbot answered ${res.status}: ${body.slice(0, 300)}`);
}
