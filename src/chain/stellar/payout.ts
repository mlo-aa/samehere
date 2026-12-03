// Can this Stellar address receive the organization's asset? A G account needs to exist and hold a trustline to it. A C (contract)
// address keeps its balance in the asset contract and needs neither. Anything we cannot read is "unknown", never "invalid".
import { Asset, StrKey, rpc } from "@stellar/stellar-sdk";
import type { PayoutStatus } from "@/chain/payoutAddress";
import { parseAssetId } from "./common";

export interface PayoutReader {
  getAccountEntry(address: string): Promise<unknown>;
  getTrustline(account: string, asset: Asset): Promise<unknown>;
}

const notFound = (e: unknown) => /not found|does not exist|no such/i.test(e instanceof Error ? e.message : String(e));

export async function stellarPayoutStatus(address: string, assetId: string, reader: PayoutReader): Promise<PayoutStatus> {
  if (StrKey.isValidContract(address)) return "ok";
  if (!StrKey.isValidEd25519PublicKey(address)) return "unknown";
  const a = parseAssetId(assetId);
  try { await reader.getAccountEntry(address); } catch (e) { return notFound(e) ? "no_account" : "unknown"; }
  try { await reader.getTrustline(address, new Asset(a.code, a.issuer)); return "ok"; } catch (e) { return notFound(e) ? "no_trustline" : "unknown"; }
}

export const payoutReaderFor = (rpcUrl: string): PayoutReader => new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") }) as unknown as PayoutReader;
