// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";
import type { TreasuryRef } from "@/chain/port";

const h = vi.hoisted(() => ({ signer: { approve: vi.fn(async () => undefined), reject: vi.fn(async () => undefined), execute: vi.fn(async () => ({ signature: "s" })), startRecovery: vi.fn(async () => undefined), cancelRecovery: vi.fn(async () => undefined), finishRecovery: vi.fn(async () => undefined) }, wallet: { address: "" } }));
vi.mock("@/chain/registry", () => ({ getChainSigner: () => h.signer }));
vi.mock("@/chain/stellar/pollar/PollarWallet", () => ({ useWallet: () => ({ port: h.wallet, phase: "ready" }) }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

const A = "G" + "A".repeat(55), B = "G" + "B".repeat(55), C = "G" + "C".repeat(55), N = "G" + "N".repeat(55);
const p = (wallet: string, name: string) => ({ wallet, name });
const treasury = { chain: "stellar", multisigRef: "C" + "X".repeat(55), treasuryAddress: "C" + "X".repeat(55), asset: { code: "USDC", id: "USDC-G", decimals: 7 }, threshold: 2, members: [A, B, C] } as TreasuryRef;
let control: Record<string, unknown>;
let refuse = false;
const calls: { url: string; body?: unknown }[] = [];
const mount = async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.endsWith("/team/control")) return { ok: true, json: async () => control };
    if (url.endsWith("/team/vote-check") && refuse) return { ok: false, json: async () => ({ error: "The team is not complete yet. Add the missing admins first; an admin can only be replaced once every seat is filled.", code: "team_incomplete" }) };
    return { ok: true, json: async () => ({ link: "https://x.test/invite/abc", code: "ABCD2345", org: "Org", expiresAt: "2030-01-01" }) };
  }));
  const { default: TeamRotation } = await import("./TeamRotation");
  return render(<I18nProvider locale="en"><TeamRotation orgId="o1" treasury={treasury} /></I18nProvider>);
};
beforeEach(() => {
  vi.resetModules(); refuse = false; calls.length = 0; Object.values(h.signer).forEach((f) => f.mockClear());
  h.wallet.address = A;
  control = { version: 2, now: 1000, declared: { threshold: 2, members: 3 }, threshold: 2, owner: p(A, "Ana"), members: [p(A, "Ana"), p(B, "Beto"), p(C, "Carla")], proposals: [], recovery: null, candidates: [p(A, "Ana"), p(B, "Beto"), p(C, "Carla"), p(N, "Nico")] };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("TeamRotation", () => {
  it("a treasury made with the first contract says it cannot change its admins", async () => {
    control = { version: 1 };
    await mount();
    expect(await screen.findByText(/first contract version/)).toBeTruthy();
    expect(screen.queryByText("Replace")).toBeNull();
  });
  it("Replace asks the server for an invitation FOR THAT admin and shows the link and the code", async () => {
    await mount();
    const buttons = await screen.findAllByRole("button", { name: "Replace" });
    fireEvent.click(buttons[2]);
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/admins") && JSON.stringify(c.body) === JSON.stringify({ replaces: C }))).toBe(true));
    expect(await screen.findByText(/ABCD 2345|ABCD2345/)).toBeTruthy();
  });
  it("an open proposal can be approved by an admin who has not voted, and applied once approved", async () => {
    control = { ...control, proposals: [{ id: "4", kind: "replace", status: "activa", approvals: [B], rejections: [], old: p(C, "Carla"), to: p(N, "Nico"), stale: false }] };
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(() => expect(h.signer.approve).toHaveBeenCalledWith(treasury, { chainRef: "4" }, h.wallet));
  });
  it("an approved proposal is applied with execute; a stale one offers nothing", async () => {
    control = { ...control, proposals: [{ id: "5", kind: "replace", status: "aprobada", approvals: [A, B], rejections: [], old: p(C, "Carla"), to: p(N, "Nico"), stale: false }, { id: "3", kind: "replace", status: "activa", approvals: [], rejections: [], old: p(B, "Beto"), to: p(N, "Nico"), stale: true }] };
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Apply the change" }));
    await waitFor(() => expect(h.signer.execute).toHaveBeenCalledWith(treasury, { chainRef: "5" }, h.wallet));
    expect(screen.getByText(/Outdated/)).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: "Approve" })).toHaveLength(0);
  });
  it("only the owner can start the emergency recovery, with exactly the declared number of people", async () => {
    h.wallet.address = B;
    await mount();
    expect(await screen.findByText(/Only the owner \(Ana\) can start a recovery/)).toBeTruthy();
    cleanup(); vi.resetModules(); h.wallet.address = A;
    await mount();
    const start = await screen.findByRole("button", { name: "Start the recovery" });
    expect((start as HTMLButtonElement).disabled).toBe(true);
    for (const n of ["Ana", "Beto", "Nico"]) fireEvent.click(screen.getByLabelText(new RegExp(n)));
    expect((start as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(start);
    await waitFor(() => expect(h.signer.startRecovery).toHaveBeenCalledWith(treasury, { admins: [A, B, N], threshold: 2 }, h.wallet));
  });
  it("a pending recovery can be cancelled by any admin and completed by the owner only after the wait", async () => {
    control = { ...control, recovery: { admins: [p(A, "Ana"), p(B, "Beto"), p(N, "Nico")], threshold: 2, readyAt: 2000 } };
    await mount();
    expect(await screen.findByText(/Recovery in progress/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Complete the recovery" })).toBeNull(); // now (1000) < readyAt (2000)
    fireEvent.click(screen.getByRole("button", { name: "Cancel the recovery" }));
    await waitFor(() => expect(h.signer.cancelRecovery).toHaveBeenCalledTimes(1));
  });
  it("the owner completes it once the 7 days passed", async () => {
    control = { ...control, now: 3000, recovery: { admins: [p(A, "Ana"), p(B, "Beto"), p(N, "Nico")], threshold: 2, readyAt: 2000 } };
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Complete the recovery" }));
    await waitFor(() => expect(h.signer.finishRecovery).toHaveBeenCalledTimes(1));
  });
});

describe("TeamRotation with an incomplete team", () => {
  it("offers no Replace button while fewer admins than declared are on the chain, and says what to do", async () => {
    control = { ...control, declared: { threshold: 3, members: 3 }, threshold: 1, members: [p(A, "Ana"), p(B, "Beto")] };
    await mount();
    expect(await screen.findByText(/The team is not complete yet/)).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: "Replace" })).toHaveLength(0);
  });
});

describe("TeamRotation: a replacement that was opened before the team was complete", () => {
  const open = { id: "7", kind: "replace", status: "activa", approvals: [], rejections: [], old: p(B, "Beto"), to: p(N, "Nico"), stale: false, blocked: true };
  it("is shown as not executable, offers no Approve or Apply, and can still be rejected (cancelled)", async () => {
    control = { ...control, threshold: 1, members: [p(A, "Ana")], proposals: [open, { ...open, id: "8", status: "aprobada", approvals: [A] }] };
    await mount();
    expect((await screen.findAllByText("It cannot be executed until the team is complete")).length).toBe(2);
    expect(screen.queryAllByRole("button", { name: "Approve" })).toHaveLength(0);
    expect(screen.queryAllByRole("button", { name: "Apply the change" })).toHaveLength(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Reject" })[0]);
    await waitFor(() => expect(h.signer.reject).toHaveBeenCalledWith(treasury, { chainRef: "7" }, h.wallet));
  });
  it("approving asks the server first; if it refuses (team_incomplete) nothing is signed", async () => {
    control = { ...control, proposals: [{ ...open, blocked: false }] };
    refuse = true;
    await mount();
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(await screen.findByText(/The team is not complete yet/)).toBeTruthy();
    expect(calls.some((c) => c.url.endsWith("/team/vote-check") && JSON.stringify(c.body) === JSON.stringify({ proposalId: "7", action: "approve" }))).toBe(true);
    expect(h.signer.approve).not.toHaveBeenCalled();
  });
  it("an admin cannot start the replacement of themselves", async () => {
    await mount();
    const buttons = await screen.findAllByRole("button", { name: "Replace" });
    expect((buttons[0] as HTMLButtonElement).disabled).toBe(true); // Ana is the signed-in admin
    expect((buttons[1] as HTMLButtonElement).disabled).toBe(false);
  });
});
