import { NextResponse } from "next/server";
import { getChainReader } from "@/chain/registry";
import type { ChainName } from "@/chain/port";
import { CHAIN_CONFIG } from "@/lib/chainConfig";
import { PollarSignInError } from "./pollarSignIn";
import { TeamError } from "./adminTeam";
import { ChainUnavailableError, ForbiddenError } from "./auth";
import { OrgVerificationError } from "./orgs";
import { ProposalError } from "./proposals";
import { SyncTooLargeError } from "./syncIncomes";
import { WalletProofError } from "./walletProof";

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "HttpError";
  }
}

export const solanaReader = () => getChainReader("solana", CHAIN_CONFIG);
/** The reader of the organization's chain (solana or stellar). */
export const readerFor = (chain: ChainName) => getChainReader(chain, CHAIN_CONFIG);

/** The domain the wallet is asked to sign for: the host this server is actually serving. */
export function requestDomain(request: Request): string {
  return request.headers.get("x-forwarded-host") ?? new URL(request.url).host;
}

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof ProposalError) return NextResponse.json({ error: e.message, code: e.code, ...(e.details ? { details: e.details } : {}) }, { status: e.status });
  if (e instanceof TeamError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof SyncTooLargeError) return NextResponse.json({ error: e.message, code: "sync_too_large" }, { status: 413 });
  if (e instanceof PollarSignInError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  if (e instanceof WalletProofError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.code === "invalid_input" ? 422 : 401 });
  if (e instanceof OrgVerificationError) {
    const status = e.code === "not_a_member" ? 403 : e.code === "not_found" ? 404 : 422;
    return NextResponse.json({ error: e.message, code: e.code }, { status });
  }
  if (e instanceof ForbiddenError) return NextResponse.json({ error: e.message, code: "forbidden" }, { status: 403 });
  if (e instanceof ChainUnavailableError) return NextResponse.json({ error: e.message, code: "chain_unavailable" }, { status: 502 });
  return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
}
