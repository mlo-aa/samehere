// A WalletPort backed by a secret key held in memory. For scripts and integration tests on TESTNET only; never used by the app.
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import type { WalletPort } from "../port";
import { TESTNET_PASSPHRASE } from "./common";

export class KeypairStellarWallet implements WalletPort {
  readonly address: string;
  constructor(private readonly kp: Keypair) { this.address = kp.publicKey(); }
  async signTransaction(tx: unknown): Promise<string> {
    const t = TransactionBuilder.fromXDR(String(tx), TESTNET_PASSPHRASE);
    t.sign(this.kp);
    return t.toXDR();
  }
  async signMessage(message: Uint8Array): Promise<Uint8Array> {
    const { hash } = await import("@stellar/stellar-sdk");
    return this.kp.sign(hash(Buffer.concat([Buffer.from("Stellar Signed Message:\n"), Buffer.from(message)])));
  }
}
export const randomKeypair = () => Keypair.random();
export { Keypair };
