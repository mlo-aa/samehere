import { describe, expect, it, vi } from "vitest";
import { Address, Keypair, scValToNative } from "@stellar/stellar-sdk";
import type { WalletPort } from "../port";
import { callOp, invoke, scU32 } from "./common";
import { StellarSigner } from "./signer";

const C = (b: number) => Address.contract(Buffer.alloc(32, b)).toString();

describe("passkey (smart) wallets in the Stellar adapter", () => {
  it("invoke() sends the call through the wallet's own method and decodes the returned value; it never builds a transaction", async () => {
    const ret = scU32(7).toXDR("base64");
    const wallet: WalletPort = { address: C(1), signTransaction: vi.fn(), signMessage: vi.fn(), invokeOperation: vi.fn(async () => ({ hash: "abc", returnValue: ret })) };
    const srv = { getAccount: vi.fn() } as never;
    const r = await invoke(srv, wallet, callOp(C(2), "approve", []));
    expect(wallet.invokeOperation).toHaveBeenCalledOnce();
    expect(typeof (wallet.invokeOperation as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBe("string");
    expect(r.hash).toBe("abc");
    expect(r.returnValue ? scValToNative(r.returnValue) : null).toBe(7);
    expect((srv as unknown as { getAccount: ReturnType<typeof vi.fn> }).getAccount).not.toHaveBeenCalled();
    expect(wallet.signTransaction).not.toHaveBeenCalled();
  });
  it("accepts C addresses as admins (the treasury is signed by `require_auth`, which a contract account satisfies)", async () => {
    const signer = new StellarSigner({ rpcUrl: "https://soroban-testnet.stellar.org", wasmHash: "a".repeat(64) });
    const me = C(1);
    const deployTreasury = vi.fn(async () => { throw new Error("stop here: validation passed"); });
    const wallet: WalletPort = { address: me, signTransaction: vi.fn(), signMessage: vi.fn(), deployTreasury };
    const asset = { code: "USDC", id: `USDC-${Keypair.random().publicKey()}`, decimals: 7 };
    await expect(signer.createTreasury({ members: [me, C(2), Keypair.random().publicKey()], threshold: 2, asset }, wallet)).rejects.toThrow("validation passed");
    expect(deployTreasury).toHaveBeenCalledOnce(); // the sponsor deploys it: the wallet cannot
  });
  it("still refuses an invalid admin address", async () => {
    const signer = new StellarSigner({ rpcUrl: "https://soroban-testnet.stellar.org", wasmHash: "a".repeat(64) });
    const wallet: WalletPort = { address: C(1), signTransaction: vi.fn(), signMessage: vi.fn(), deployTreasury: vi.fn() };
    const asset = { code: "USDC", id: `USDC-${Keypair.random().publicKey()}`, decimals: 7 };
    await expect(signer.createTreasury({ members: [C(1), "nope"], threshold: 1, asset }, wallet)).rejects.toThrow(/G \(account\) or C/);
  });
});
