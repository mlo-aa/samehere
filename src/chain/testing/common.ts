import type { AssetRef, TreasuryRef, WalletPort } from "../port";

/** A wallet whose "signature" is just the signer's address attached to the payload. */
export interface FakeSigned { payload: unknown; signedBy: string }
const enc = new TextEncoder();
/** Fake "signature": only the owner of `address` can produce it for a given message. */
export const fakeSign = (address: string, message: Uint8Array): Uint8Array => {
  const prefix = enc.encode(`fakesig|${address}|`);
  const out = new Uint8Array(prefix.length + message.length);
  out.set(prefix, 0);
  out.set(message, prefix.length);
  return out;
};
export const fakeVerify = (address: string, message: Uint8Array, signature: Uint8Array): boolean => {
  const expected = fakeSign(address, message);
  return expected.length === signature.length && expected.every((b, i) => b === signature[i]);
};

export class FakeWallet implements WalletPort {
  constructor(public readonly address: string) {}
  async signMessage(message: Uint8Array): Promise<Uint8Array> {
    return fakeSign(this.address, message);
  }
  async signTransaction(tx: unknown): Promise<FakeSigned> {
    return { payload: tx, signedBy: this.address };
  }
}

export async function signWith(wallet: WalletPort, op: string, data: Record<string, unknown>): Promise<string> {
  const signed = (await wallet.signTransaction({ op, ...data })) as FakeSigned;
  if (!signed || typeof signed.signedBy !== "string") throw new Error("Wallet returned an unsigned transaction");
  return signed.signedBy;
}

export const FAKE_ADDRESS_RE = /^[A-Za-z0-9]{8,64}$/;
export const isFakeAddress = (a: string) => typeof a === "string" && FAKE_ADDRESS_RE.test(a);

let counter = 0;
export const nextId = (prefix: string) => `${prefix}${(++counter).toString().padStart(8, "0")}`;

export function assertPositiveUnits(amountUnits: string): bigint {
  if (!/^[1-9][0-9]*$/.test(amountUnits)) throw new Error(`Invalid amount "${amountUnits}": must be a positive integer in minimum units`);
  return BigInt(amountUnits);
}

export function assertTreasuryInput(
  input: { members: string[]; threshold: number; asset: AssetRef },
  validateAddress: (a: string) => boolean,
) {
  const { members, threshold } = input;
  if (members.length < 1) throw new Error("A treasury needs at least one member");
  if (new Set(members).size !== members.length) throw new Error("Duplicate members");
  for (const m of members) if (!validateAddress(m)) throw new Error(`Invalid member address ${m}`);
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > members.length) {
    throw new Error(`Threshold must be an integer between 1 and ${members.length}`);
  }
}

/** A proposal is rejected once the threshold can no longer be reached. */
export const rejectionCutoff = (t: Pick<TreasuryRef, "members" | "threshold">) => t.members.length - t.threshold + 1;
