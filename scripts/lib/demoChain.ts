// Real Stellar TESTNET chain for the seed: a new 2-of-3 treasury (our Soroban contract) with three throwaway admin keys,
// the demo asset "USDC" issued by a throwaway issuer (Circle's USDC cannot be minted here), and the sponsor's real payment.
// Keys live in .keys/ (ignored by Git). Never mainnet.
import fs from "node:fs";
import path from "node:path";
import { Asset, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import type { TreasuryRef } from "@/chain/port";
import { DEFAULT_SOROBAN_RPC, TESTNET_PASSPHRASE, callOp, invoke, sacAddress, scAddress, scI128, server } from "@/chain/stellar/common";
import { KeypairStellarWallet } from "@/chain/stellar/keypairWallet";
import { StellarSigner } from "@/chain/stellar/signer";
import type { DemoChain } from "@/server/demo/plan";
import { STORY } from "@/server/demo/story";

export const KEYS_DIR = path.resolve(process.cwd(), ".keys");
const NAMES = ["orbit-admin-a", "orbit-admin-b", "orbit-admin-c", "orbit-requester", "orbit-sponsor"] as const;
type Name = (typeof NAMES)[number];
const D = { threshold: 2, members: 3 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function key(name: Name): Keypair {
  const file = path.join(KEYS_DIR, `${name}.json`);
  fs.mkdirSync(KEYS_DIR, { recursive: true });
  if (fs.existsSync(file)) return Keypair.fromSecret(JSON.parse(fs.readFileSync(file, "utf8")).secret);
  const kp = Keypair.random();
  fs.writeFileSync(file, JSON.stringify({ public: kp.publicKey(), secret: kp.secret() }), { mode: 0o600 });
  return kp;
}

async function friendbot(address: string) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${address}`);
  if (!r.ok && r.status !== 400) throw new Error(`friendbot ${r.status}`); // 400 = already funded
}

export function realDemoChain(): DemoChain & { ensureFunds(): Promise<void> } {
  const rpcUrl = process.env.NEXT_PUBLIC_STELLAR_RPC_URL || DEFAULT_SOROBAN_RPC;
  const wasmHash = process.env.NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH;
  if (!rpcUrl.includes("testnet")) throw new Error("Refusing to run: the seed is for the Stellar TESTNET only");
  if (!wasmHash) throw new Error("NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH is missing (see contracts/README.md)");
  const cfg = { rpcUrl, wasmHash };
  const srv = server(cfg);
  const signer = new StellarSigner(cfg);
  const kp = Object.fromEntries(NAMES.map((n) => [n, key(n)])) as Record<Name, Keypair>;
  const w = (n: Name) => new KeypairStellarWallet(kp[n]);
  const asset = new Asset(STORY.asset.code, kp["orbit-sponsor"].publicKey()); // the sponsor issues the demo token and pays with it
  const assetId = `${asset.getCode()}-${asset.getIssuer()}`;
  const map = { "admin-a": "orbit-admin-a", "admin-b": "orbit-admin-b", "admin-c": "orbit-admin-c", recipient: "orbit-requester" } as const;

  return {
    address: (k) => kp[map[k]].publicKey(),
    ensureFunds: async () => {
      for (const n of NAMES) await friendbot(kp[n].publicKey());
      await sleep(1500);
      // the requester is paid with the asset: a classic account needs its trustline
      const acc = await srv.getAccount(kp["orbit-requester"].publicKey());
      const has = (await fetch(`https://horizon-testnet.stellar.org/accounts/${kp["orbit-requester"].publicKey()}`).then((r) => r.json()) as { balances: { asset_code?: string; asset_issuer?: string }[] })
        .balances.some((b) => b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer());
      if (!has) {
        const t = new TransactionBuilder(acc, { fee: "100000", networkPassphrase: TESTNET_PASSPHRASE }).addOperation(Operation.changeTrust({ asset })).setTimeout(60).build();
        t.sign(kp["orbit-requester"]);
        await srv.sendTransaction(t);
        await sleep(6000);
      }
      try { await invoke(srv, w("orbit-sponsor"), Operation.createStellarAssetContract({ asset })); }
      catch (e) { if (!/exist/i.test(String(e))) throw e; } // the asset contract is created once
    },
    createTreasury: async (): Promise<TreasuryRef> => {
      const [a, b, c] = [w("orbit-admin-a"), w("orbit-admin-b"), w("orbit-admin-c")];
      // the creator starts alone at threshold 1 and the organization declares 2-of-3; the team is completed on the chain
      const t = await signer.createTreasury({ members: [a.address], threshold: 1, asset: { code: STORY.asset.code, id: assetId, decimals: STORY.asset.decimals }, declared: D }, a);
      await signer.addMember(t, { member: b.address, declared: D }, a);
      await signer.addMember(t, { member: c.address, newThreshold: 2, declared: D }, b);
      return { ...t, threshold: 2, members: [a.address, b.address, c.address] };
    },
    fundTreasury: async (t, units) => {
      const sponsor = w("orbit-sponsor");
      return (await invoke(srv, sponsor, callOp(sacAddress(assetId), "transfer", [scAddress(sponsor.address), scAddress(t.treasuryAddress), scI128(units)]))).hash;
    },
  };
}
