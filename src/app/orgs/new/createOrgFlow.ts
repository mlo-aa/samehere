// Pure rules of the "create your community" flow, kept apart from the screen so they can be tested without wallets.
type Tr = (key: string, vars?: Record<string, string | number>) => string;

export interface CreateInputs { name: string; displayName: string; walletReady: boolean; threshold: number; admins: number }
export const MAX_ADMINS = 7;

/** What blocks the Create button, or null. */
export function createProblem(i: CreateInputs): { kind: "name" | "wallet" | "team"; key: string } | null {
  if (!i.name.trim() || !i.displayName.trim()) return { kind: "name", key: "Add a name for your community and your name." };
  if (!Number.isInteger(i.admins) || i.admins < 1 || i.admins > MAX_ADMINS) return { kind: "team", key: "Choose between 1 and 7 admins." };
  if (!Number.isInteger(i.threshold) || i.threshold < 1 || i.threshold > i.admins) return { kind: "team", key: "The approvals needed cannot be more than the number of admins." };
  if (!i.walletReady) return { kind: "wallet", key: "Your wallet is getting ready. It only takes a moment." };
  return null;
}

export const STELLAR_FUNDING_HINT = "A Stellar account needs test XLM for fees and a USDC trustline. Get both at faucet.circle.com.";

/** Failures that usually mean the Stellar account has no test XLM for fees, or no USDC trustline yet. */
export const isFundingError = (e: unknown): boolean =>
  /fee|insufficient|underfunded|low_reserve|trustline|no_trust|not.{0,10}funded|account.{0,12}(not found|does not exist)|op_no_destination|resource limit/i.test(e instanceof Error ? e.message : typeof e === "string" ? e : "");

/** One short, human sentence. Server messages that are already short and readable pass through; anything technical becomes a generic one. */
export function humanError(e: unknown, t: Tr): string {
  const msg = e instanceof Error ? e.message.trim() : "";
  if (/reject|denied|declin|cancel|closed|refused/i.test(msg)) return t("You cancelled the approval. Try again when you are ready.");
  if (msg && msg.length <= 90 && !/[{}[\]]|0x|\bat \w|Error:|RPC|simulat/i.test(msg)) return msg;
  return t("We could not create it right now. Try again in a moment.");
}
