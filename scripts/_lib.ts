import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import fs from "node:fs";
import path from "node:path";

export const KEYS_DIR = path.resolve(process.cwd(), ".keys");
export const RPC_URL = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";
export const connection = new Connection(RPC_URL, "confirmed");

export function keyPath(name: string) {
  return path.join(KEYS_DIR, `${name}.json`);
}

export function loadKey(name: string): Keypair {
  const raw = JSON.parse(fs.readFileSync(keyPath(name), "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

export function loadOrCreateKey(name: string): Keypair {
  fs.mkdirSync(KEYS_DIR, { recursive: true });
  if (fs.existsSync(keyPath(name))) return loadKey(name);
  const kp = Keypair.generate();
  fs.writeFileSync(keyPath(name), JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return kp;
}

export const tx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const addr = (a: PublicKey | string) =>
  `https://explorer.solana.com/address/${a.toString()}?cluster=devnet`;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const STATE_PATH = path.join(KEYS_DIR, "c0-state.json");
export function readState(): Record<string, string> {
  return fs.existsSync(STATE_PATH) ? JSON.parse(fs.readFileSync(STATE_PATH, "utf8")) : {};
}
export function writeState(patch: Record<string, string>) {
  fs.writeFileSync(STATE_PATH, JSON.stringify({ ...readState(), ...patch }, null, 2));
}
