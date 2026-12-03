import { StrKey } from "@stellar/stellar-sdk";

/** A Stellar account (G...) or contract (C...) address, checksum included. */
export const isValidStellarAddress = (a: string): boolean => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a);
