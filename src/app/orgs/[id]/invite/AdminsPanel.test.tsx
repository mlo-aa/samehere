// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";
import type { TreasuryRef } from "@/chain/port";

const h = vi.hoisted(() => ({ signer: { addMember: vi.fn(async () => undefined), proposeReplace: vi.fn(async () => undefined) }, wallet: { address: "G" + "A".repeat(55) } }));
vi.mock("@/chain/registry", () => ({ getChainSigner: () => h.signer }));
vi.mock("@/chain/stellar/pollar/PollarWallet", () => ({ useWallet: () => ({ port: h.wallet, phase: "ready" }) }));
vi.mock("@/components/WalletPreparing", () => ({ default: () => null }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

const A = "G" + "A".repeat(55), B = "G" + "B".repeat(55), N = "G" + "N".repeat(55);
const treasury = { chain: "stellar", multisigRef: "C" + "X".repeat(55), treasuryAddress: "C" + "X".repeat(55), asset: { code: "USDC", id: "USDC-G", decimals: 7 }, threshold: 1, members: [A, B] } as TreasuryRef;
let team: Record<string, unknown>;
let plan: Record<string, unknown>;
const calls: { url: string; body?: unknown }[] = [];
const mount = async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/admins/sync")) return { ok: true, json: async () => team };
    if (url.endsWith("/admins/prepare")) return { ok: true, json: async () => ({ plan }) };
    return { ok: true, json: async () => ({}) };
  }));
  const { default: AdminsPanel } = await import("./AdminsPanel");
  return render(<I18nProvider locale="en"><AdminsPanel orgId="o1" treasury={treasury} /></I18nProvider>);
};
// Japan 2027: declared 3 of 3, on the chain 2 admins and threshold 1; the invitation was made as a replacement of Beto.
const japan = (members: number) => ({ readiness: { ready: false }, chain: { members, threshold: 1 }, declared: { threshold: 3, members: 3 }, replaceAllowed: members >= 3,
  invites: [{ id: "i1", email: "nuevo@x.test", accepted: true, stage: "ready_to_add", replaces: B }] });

beforeEach(() => { vi.resetModules(); calls.length = 0; h.signer.addMember.mockClear(); h.signer.proposeReplace.mockClear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("AdminsPanel: add or replace follows the team on the chain", () => {
  it("incomplete team: shows 'Add to the shared account', never 'Propose the replacement', and signs add_member with the declared threshold", async () => {
    team = japan(2); plan = { member: N, newThreshold: 3 };
    await mount();
    const add = await screen.findByRole("button", { name: "Add to the shared account" });
    expect(screen.queryByText(/Propose the replacement/)).toBeNull();
    expect(screen.getByText("Wallet ready. Add them to the shared account")).toBeTruthy();
    fireEvent.click(add);
    await waitFor(() => expect(h.signer.addMember).toHaveBeenCalledWith(treasury, { member: N, newThreshold: 3, declared: { threshold: 3, members: 3 } }, h.wallet));
    expect(h.signer.proposeReplace).not.toHaveBeenCalled();
    expect(calls.some((c) => c.url.endsWith("/admins/prepare") && JSON.stringify(c.body) === JSON.stringify({ inviteId: "i1" }))).toBe(true);
    // after signing the panel looks at the chain again: that sync is what accepts the invitation and creates the member (seat_admin_invites)
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith("/admins/sync")).length).toBeGreaterThanOrEqual(2));
  });
  it("complete team: the same invitation is a replacement proposal", async () => {
    team = japan(3); plan = { replace: { old: B, next: N } };
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Propose the replacement" }));
    await waitFor(() => expect(h.signer.proposeReplace).toHaveBeenCalledWith(treasury, { old: B, next: N }, h.wallet));
    expect(h.signer.addMember).not.toHaveBeenCalled();
  });
});
