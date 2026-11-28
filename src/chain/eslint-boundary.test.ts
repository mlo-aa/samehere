// Proves the chain-import rule actually fires (and only where it should).
import { ESLint } from "eslint";
import path from "node:path";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });
async function messages(file: string, code: string) {
  const [r] = await eslint.lintText(code, { filePath: path.join(process.cwd(), file) });
  return r.messages.filter((m) => m.ruleId === "no-restricted-imports" || m.ruleId === "no-restricted-syntax");
}

const OUTSIDE = ["src/app/page.tsx", "src/domain/x.ts", "src/server/x.ts", "src/chain/registry.ts", "src/chain/testing/x.ts", "src/ai/x.ts"];
const SOLANA_IMPORTS = [
  `import { Connection } from "@solana/web3.js";`,
  `import { getAccount } from "@solana/spl-token";`,
  `import * as multisig from "@sqds/multisig";`,
  `import { useWallet } from "@solana/wallet-adapter-react";`,
  `import { Keypair } from "@stellar/stellar-sdk";`,
  `export { PublicKey } from "@solana/web3.js";`,
  `const m = await import("@solana/web3.js");`,
  `const m = require("@sqds/multisig");`,
];

describe("chain import boundary (ESLint)", () => {
  it.each(OUTSIDE.flatMap((f) => SOLANA_IMPORTS.map((c) => [f, c] as const)))("%s rejects: %s", async (file, code) => {
    expect((await messages(file, code)).length).toBeGreaterThan(0);
  }, 30_000);

  it("allows Solana SDKs inside src/chain/solana", async () => {
    for (const code of SOLANA_IMPORTS.slice(0, 4).concat(SOLANA_IMPORTS.slice(5, 8).filter((c) => !c.includes("stellar")))) {
      expect(await messages("src/chain/solana/x.ts", code), code).toEqual([]);
    }
  }, 30_000);

  it("does not let the Solana adapter import Stellar, nor the Stellar adapter import Solana", async () => {
    expect((await messages("src/chain/solana/x.ts", `import { Keypair } from "@stellar/stellar-sdk";`)).length).toBeGreaterThan(0);
    expect((await messages("src/chain/stellar/x.ts", `import { Connection } from "@solana/web3.js";`)).length).toBeGreaterThan(0);
    expect((await messages("src/chain/stellar/x.ts", `import { Keypair } from "@stellar/stellar-sdk";`))).toEqual([]);
  }, 30_000);

  it("scripts/ is the documented exemption", async () => {
    expect(await messages("scripts/x.ts", `import { Connection } from "@solana/web3.js";`)).toEqual([]);
  }, 30_000);

  it("src/ai can never import code that moves money (rule: AI only suggests)", async () => {
    for (const code of [
      `import { getChainSigner } from "@/chain/registry";`,
      `import { x } from "@/chain/port";`,
      `import { verifyAndMarkPaid } from "@/server/verifyPayment";`,
      `import { createSupabaseServer } from "@/lib/supabase/server";`,
      `import { Connection } from "@solana/web3.js";`,
    ]) expect((await messages("src/ai/anything.ts", code)).length, code).toBeGreaterThan(0);
    expect(await messages("src/ai/receiptReader.ts", `import type { ReceiptFields } from "@/domain/receiptFields"; import { z } from "zod";`)).toEqual([]);
  }, 30_000);

  it("does not flag unrelated imports", async () => {
    expect(await messages("src/app/x.ts", `import { z } from "zod"; import fs from "node:fs";`)).toEqual([]);
  }, 30_000);
});
