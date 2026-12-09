// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";
import type { TreasuryRef } from "@/chain/port";

const h = vi.hoisted(() => ({
  signer: { createPaymentProposal: vi.fn(async (...args: unknown[]) => { void args; return { chainRef: "7" }; }), approve: vi.fn(async (...args: unknown[]) => { void args; }), reject: vi.fn(async (...args: unknown[]) => { void args; }), execute: vi.fn(async (...args: unknown[]) => { void args; return { signature: "sig1" }; }) },
  wallet: { address: "" },
  order: [] as string[],
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/chain/registry", () => ({ getChainSigner: () => h.signer, getChainReader: () => ({ explorerUrl: () => "https://x" }) }));
vi.mock("@/chain/stellar/pollar/PollarWallet", () => ({ useWallet: () => ({ port: h.wallet, phase: "ready" }) }));
vi.mock("@/components/WalletPreparing", () => ({ default: () => null }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }) }));

const A = "G" + "A".repeat(55), B = "G" + "B".repeat(55);
const treasury = (threshold: number) => ({ chain: "stellar", multisigRef: "C" + "X".repeat(55), treasuryAddress: "C" + "X".repeat(55), asset: { code: "USDC", id: "USDC-G", decimals: 7 }, threshold, members: [A, B] }) as TreasuryRef;
const base = { orgId: "o1", expenseId: "e1", isAdmin: true, hasReceipt: true, decimals: 7, assetCode: "USDC", chainMembers: [A, B], names: {}, paymentsOff: null, paid: null };
const posts: string[] = [];
beforeEach(() => {
  h.wallet.address = A; Object.values(h.signer).forEach((f) => f.mockClear()); posts.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    posts.push(url.split("/expenses/e1/")[1] ?? url);
    return { ok: true, json: async () => ({ request: { r: 1 }, paid: { paid: true }, expense: "propuesto" }) };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const mount = async (props: Record<string, unknown>) => {
  const { default: ExpenseActions } = await import("./ExpenseActions");
  const all = { ...base, ...props } as unknown as Parameters<typeof ExpenseActions>[0];
  return render(<I18nProvider locale="en"><ExpenseActions {...all} /></I18nProvider>);
};

describe("payments: the proposer's vote and the last approval", () => {
  it("proposing also approves with the proposer's wallet (2 of 3: stays waiting for the others, no execute)", async () => {
    await mount({ status: "solicitado", treasury: treasury(2), chainRef: null, chain: null });
    fireEvent.click(screen.getByRole("button", { name: "Propose the payment" }));
    await waitFor(() => expect(h.signer.approve).toHaveBeenCalledOnce());
    expect(h.signer.createPaymentProposal).toHaveBeenCalledOnce();
    expect(h.signer.approve.mock.calls[0][1]).toEqual({ chainRef: "7" });
    expect(h.signer.execute).not.toHaveBeenCalled();
  });
  it("the proposal is registered (checked against the request) before anything is approved", async () => {
    await mount({ status: "solicitado", treasury: treasury(2), chainRef: null, chain: null });
    fireEvent.click(screen.getByRole("button", { name: "Propose the payment" }));
    await waitFor(() => expect(h.signer.approve).toHaveBeenCalled());
    expect(posts.indexOf("propose/register")).toBeGreaterThan(-1);
  });
  it("with a threshold of 1 the proposer's own approval is enough and the payment is executed in the same action", async () => {
    await mount({ status: "solicitado", treasury: treasury(1), chainRef: null, chain: null });
    fireEvent.click(screen.getByRole("button", { name: "Propose the payment" }));
    await waitFor(() => expect(h.signer.execute).toHaveBeenCalledOnce());
    expect(h.signer.approve).toHaveBeenCalledOnce();
  });
  it("an approval that is NOT the last one only approves", async () => {
    await mount({ status: "propuesto", treasury: treasury(2), chainRef: "7", chain: { status: "activa", approvals: [], rejections: [], threshold: 2 }, chainMembers: [A, B] });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(h.signer.approve).toHaveBeenCalledOnce());
    expect(h.signer.execute).not.toHaveBeenCalled();
  });
  it("the LAST approval (2 of 2) executes the payment in the same action: no second button", async () => {
    await mount({ status: "propuesto", treasury: treasury(2), chainRef: "7", chain: { status: "activa", approvals: [B], rejections: [], threshold: 2 }, chainMembers: [A, B] });
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(h.signer.execute).toHaveBeenCalledOnce());
    expect(h.signer.approve).toHaveBeenCalledOnce();
    expect(h.signer.approve.mock.invocationCallOrder[0]).toBeLessThan(h.signer.execute.mock.invocationCallOrder[0]);
  });
});
