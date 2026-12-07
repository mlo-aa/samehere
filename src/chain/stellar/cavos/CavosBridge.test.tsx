// @vitest-environment jsdom
// Create the wallet, then add its passkey, through the real bridge with a fake Cavos kit. The kit's own storage (the vault iframe) cannot run here, so
// what this pins down is OUR side: the wallet is prepared once and the same app id, salt and environment reach
// both the connect and the enroll; Cavos' own failure ("aes/gcm: invalid ghash tag") comes out untouched for the screen to explain.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BridgeState } from "./CavosBridge";

const ADDRESS = "G" + "A".repeat(55);
const kit = vi.hoisted(() => ({
  providerMounts: 0, configs: [] as unknown[],
  create: vi.fn(async () => undefined), enroll: vi.fn(async () => undefined),
  walletStatus: { needsDeviceApproval: false, isUndeployed: true, hasPasskey: false },
}));
vi.mock("@cavos/kit/react", () => ({
  CavosProvider: ({ config, children }: { config: unknown; children: React.ReactNode }) => { kit.providerMounts += 1; kit.configs.push(config); return <>{children}</>; },
  useCavos: () => ({
    wallet: { chain: "stellar", address: ADDRESS, create: kit.create, balance: async () => 100_000_000n, addTrustline: async () => undefined, signMessage: async () => ({ publicKey: "GK", signature: new Uint8Array([1, 2]) }), signXdr: async () => "xdr" },
    isLoading: false, authError: null, logout: () => undefined, walletStatus: kit.walletStatus, passkeySupported: true,
    enrollPasskeyDefault: kit.enroll, authorizeDevice: async () => undefined,
  }),
}));
vi.mock("./prepare", async (orig) => ({ ...(await orig<typeof import("./prepare")>()), hasUsdcTrustline: async () => true }));
vi.mock("./config", async (orig) => ({ ...(await orig<typeof import("./config")>()), cavosConfig: () => ({ appId: "cav_test", appSalt: "salt", environment: "development", chains: ["stellar"], network: "testnet", deviceApproval: "passkey" }), cavosDebugEnabled: () => true }));
const { default: CavosBridge } = await import("./CavosBridge");

const calls: string[] = [];
beforeEach(() => {
  kit.providerMounts = 0; kit.configs = []; kit.create.mockClear(); kit.enroll.mockReset(); kit.enroll.mockResolvedValue(undefined); calls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    const body = url.endsWith("/api/wallet/link") && !init?.method ? { wallet: null } : url.endsWith("/challenge") ? { message: "m", nonce: "n" } : {};
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function openWallet() {
  const states: BridgeState[] = [];
  await act(async () => { render(<CavosBridge identity={{ userId: "user-1", email: "a@b.c" }} getToken={async () => "jwt"} onState={(s) => states.push(s)} onLinked={() => undefined} />); });
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  return states;
}

describe("CavosBridge: create the wallet, then add its passkey", () => {
  it("prepares the wallet once (create, link), then adds the passkey with the same config", async () => {
    const states = await openWallet();
    const ready = states.at(-1)!;
    expect(ready.phase).toBe("ready");
    expect(ready.address).toBe(ADDRESS);
    expect(kit.create).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.startsWith("POST /api/wallet/link"))).toHaveLength(1);
    await act(async () => { await ready.enrollPasskey(); });
    expect(kit.enroll).toHaveBeenCalledTimes(1);
    expect(new Set(kit.configs).size).toBe(1); // connect and enroll see one and the same frozen config
  });
  it("hands Cavos' own error to the screen untouched", async () => {
    kit.enroll.mockRejectedValue(new Error("aes/gcm: invalid ghash tag"));
    const ready = (await openWallet()).at(-1)!;
    await expect(ready.enrollPasskey()).rejects.toThrow("aes/gcm: invalid ghash tag");
  });
});
