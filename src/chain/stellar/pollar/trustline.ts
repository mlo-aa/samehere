// Opens the Circle testnet USDC trustline of a wallet. The transaction is built here and signed by the wallet service (the caller passes `sign`).
import { Account, Asset, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { USDC_TRUSTLINE } from "./prepare";

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";

export async function addUsdcTrustline(address: string, sign: (xdr: string) => Promise<string>, fetcher: typeof fetch = fetch): Promise<void> {
  const acc = await fetcher(`${HORIZON_TESTNET}/accounts/${address}`, { cache: "no-store" });
  if (!acc.ok) throw new Error(`Horizon answered ${acc.status}`);
  const { sequence } = (await acc.json()) as { sequence: string };
  const tx = new TransactionBuilder(new Account(address, sequence), { fee: "100000", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ asset: new Asset(USDC_TRUSTLINE.code, USDC_TRUSTLINE.issuer) }))
    .setTimeout(120)
    .build();
  const signed = await sign(tx.toXDR());
  const sent = await fetcher(`${HORIZON_TESTNET}/transactions`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `tx=${encodeURIComponent(signed)}` });
  if (!sent.ok) throw new Error(`Horizon answered ${sent.status} to the trustline`);
}
