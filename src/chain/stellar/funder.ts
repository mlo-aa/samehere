// A throwaway TESTNET account that tops up people's wallets with test XLM when friendbot cannot (friendbot only funds accounts that do not
// exist yet; Pollar creates accounts with sponsored reserves, so they exist with 0 XLM). Server only: the secret is TESTNET_FUNDER_SECRET.
import { Asset, BASE_FEE, Horizon, Keypair, Operation, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { TESTNET_PASSPHRASE } from "./common";

export const HORIZON_TESTNET_URL = "https://horizon-testnet.stellar.org";

/** Sends `amountXlm` test XLM from the funder to `destination`. Returns the transaction hash. Testnet only: the network is fixed here. */
export async function payFromFunder(secret: string, destination: string, amountXlm: string, horizonUrl = HORIZON_TESTNET_URL): Promise<string> {
  if (!/^S[A-Z2-7]{55}$/.test(secret)) throw new Error("TESTNET_FUNDER_SECRET is not a Stellar secret key");
  if (!StrKey.isValidEd25519PublicKey(destination)) throw new Error("destination is not a G address");
  if (!horizonUrl.includes("testnet")) throw new Error("Refusing to run: the funder is for the Stellar TESTNET only");
  const kp = Keypair.fromSecret(secret);
  const server = new Horizon.Server(horizonUrl);
  const source = await server.loadAccount(kp.publicKey());
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: TESTNET_PASSPHRASE })
    .addOperation(Operation.payment({ destination, asset: Asset.native(), amount: amountXlm })).setTimeout(60).build();
  tx.sign(kp);
  return (await server.submitTransaction(tx)).hash;
}
