// Server side of "this person controls this Cavos wallet". A Cavos Stellar wallet is a classic G account whose own (master) key is switched
// off: it is operated by a CONTROL key that is one of its signers. So the message is signed by the control key, not by the G address, and
// the proof has two halves: (1) the signature is valid for the control key, (2) the control key really is a signer of that G account
// on Stellar. Together they say the signer of the message can move that account. Testnet only.
import { Keypair, StrKey } from "@stellar/stellar-sdk";

/** The text Cavos puts in front of every message it signs: PREFIX + byte length + "\n" + message. */
export const CAVOS_MESSAGE_PREFIX = "Cavos Signed Message:\n";
export const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";

export function cavosMessageBytes(message: Uint8Array): Uint8Array {
  const head = new TextEncoder().encode(`${CAVOS_MESSAGE_PREFIX}${message.length}\n`);
  const out = new Uint8Array(head.length + message.length);
  out.set(head, 0);
  out.set(message, head.length);
  return out;
}

export interface HorizonSigner { key: string; weight: number; type?: string }
export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** True when `controlKey` is a signer (weight > 0) of the account. Throws when Horizon cannot answer (the caller says "try again"). */
export async function isSignerOf(wallet: string, controlKey: string, fetcher: Fetcher = (u) => fetch(u, { signal: AbortSignal.timeout(10_000) }), horizon = HORIZON_TESTNET): Promise<boolean> {
  const res = await fetcher(`${horizon}/accounts/${wallet}`);
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const body = (await res.json()) as { signers?: HorizonSigner[] };
  return (body.signers ?? []).some((s) => s.key === controlKey && s.weight > 0);
}

/** A reader-shaped verifier for walletProof.ts: valid Cavos signature by `controlKey`, and `controlKey` is a signer of `wallet`. Never throws. */
export function cavosProofReader(controlKey: string, fetcher?: Fetcher) {
  return {
    validateAddress: (a: string) => StrKey.isValidEd25519PublicKey(a),
    async verifyMessageSignature(wallet: string, message: Uint8Array, signature: Uint8Array): Promise<boolean> {
      try {
        if (!StrKey.isValidEd25519PublicKey(controlKey) || signature.length !== 64) return false;
        if (!Keypair.fromPublicKey(controlKey).verify(Buffer.from(cavosMessageBytes(message)), Buffer.from(signature))) return false;
        return await isSignerOf(wallet, controlKey, fetcher);
      } catch {
        return false;
      }
    },
  };
}
