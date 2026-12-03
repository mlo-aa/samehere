// Pure rules of the "create your community" flow, kept apart from the screen so they can be tested without wallets.
import type { ChainName } from "@/chain/port";
import type { StellarStatus } from "@/chain/solana/pollarStellar";

type Tr = (key: string, vars?: Record<string, string | number>) => string;

/** Stellar testnet unless Pollar (Google / email sign-in) is not configured on this server: then Solana + Phantom is the only way in. */
export const defaultChain = (pollarConfigured: boolean): ChainName => (pollarConfigured ? "stellar" : "solana");

export interface CreateInputs {
  name: string; displayName: string; hasWallet: boolean;
  chain: ChainName; mint: string; mintValid: boolean;
  team: "later" | "full"; memberAddresses: string[]; addressValid: (a: string) => boolean;
}

/** What blocks the Create button. `advanced` problems live inside "Advanced options" and are shown there. */
export function createProblem(i: CreateInputs): { kind: "name" | "wallet" | "advanced"; key: string } | null {
  if (!i.name.trim() || !i.displayName.trim()) return { kind: "name", key: "Add a name for your community and your name." };
  if (!i.hasWallet) return { kind: "wallet", key: "Activate the shared account to continue." };
  if (i.chain === "solana" && !i.mintValid) return { kind: "advanced", key: "The USDC mint is not valid." };
  if (i.team === "full") {
    if (i.memberAddresses.some((a) => !i.addressValid(a))) return { kind: "advanced", key: "Each admin needs a valid wallet address." };
    if (new Set(i.memberAddresses).size !== i.memberAddresses.length) return { kind: "advanced", key: "The three wallets must be different." };
  }
  return null;
}

/** Failures that usually mean the Stellar account has no test XLM for fees, or no USDC trustline yet. */
export const isFundingError = (e: unknown): boolean =>
  /fee|insufficient|underfunded|low_reserve|trustline|no_trust|not.{0,10}funded|account.{0,12}(not found|does not exist)|op_no_destination|resource limit/i.test(e instanceof Error ? e.message : typeof e === "string" ? e : "");

/** The hint under the advanced Stellar options, and added to the error when creation fails for funding reasons. */
export const STELLAR_FUNDING_HINT = "A Stellar account needs test XLM for fees and a USDC trustline. Get both at faucet.circle.com.";

/** One short, human sentence. Server messages that are already short and readable pass through; anything technical becomes a generic one. */
export function humanError(e: unknown, t: Tr): string {
  const msg = e instanceof Error ? e.message.trim() : "";
  if (/reject|denied|declin|cancel|closed|refused/i.test(msg)) return t("You cancelled the approval. Try again when you are ready.");
  if (msg && msg.length <= 90 && !/[{}[\]]|0x|\bat \w|Error:|RPC|simulat/i.test(msg)) return msg;
  return t("We could not create it right now. Try again in a moment.");
}

/** What step 2 shows for Stellar: the sign-in button, the same button while Pollar loads, "creating", or a clear error. */
export type Activation = "idle" | "loading" | "config_error" | "creating" | "timeout" | "failed" | "unavailable";

export function activationOf(p: { ready: boolean; stellarStatus: StellarStatus; configError?: boolean }): Activation {
  if (!p.ready) return "loading"; // a click now would be lost: the SDK is not ready
  // Pollar's config failed to load: signing in or creating a wallet cannot work until a retry succeeds.
  if (p.configError && (p.stellarStatus === "signed_out" || p.stellarStatus === "missing")) return "config_error";
  if (p.stellarStatus === "timeout") return "timeout";
  if (p.stellarStatus === "creating") return "creating";
  if (p.stellarStatus === "failed") return "failed";
  if (p.stellarStatus === "unavailable") return "unavailable";
  return "idle"; // signed_out or missing: the button signs in, or creates the missing Stellar wallet
}
