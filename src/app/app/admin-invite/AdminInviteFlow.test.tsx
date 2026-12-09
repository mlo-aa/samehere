// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const wal = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
const toastSuccess = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: toastSuccess, error: vi.fn() }) }));
vi.mock("@/chain/stellar/pollar/PollarWallet", () => ({ useWallet: () => wal.state }));

const wallet = (over: Record<string, unknown> = {}) => ({ phase: "ready", address: "G" + "A".repeat(55), port: {}, step: null, error: null, retry: vi.fn(), logout: vi.fn(), ...over });
const mount = async (statuses: unknown[] = [{ orgId: "o1", chain: "stellar", stage: "waiting_for_admin" }], status = 200, orgId?: string) => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: status === 200, status, json: async () => ({ statuses }) })));
  const { default: Flow } = await import("./AdminInviteFlow");
  return render(<I18nProvider locale="en"><Flow email="ana@example.com" orgId={orgId} /></I18nProvider>);
};

beforeEach(() => { push.mockClear(); vi.resetModules(); wal.state = wallet(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("AdminInviteFlow (Pollar)", () => {
  it("shows the wallet address and that an admin has to add the person", async () => {
    await mount();
    expect(await screen.findByText(/An admin now has to add you/)).toBeTruthy();
    expect(screen.getByText("G" + "A".repeat(55))).toBeTruthy();
  });
  it("says the wallet is getting ready while it opens, with no sign-in step", async () => {
    wal.state = wallet({ phase: "preparing", address: null, step: "create" });
    await mount([{ orgId: "o1", chain: "stellar", stage: "needs_wallet" }]);
    expect(await screen.findAllByText(/Creating your wallet/)).not.toHaveLength(0);
    expect(screen.queryByText(/Create my wallet/)).toBeNull();
    expect(screen.queryByText(/Phantom|Google/)).toBeNull();
  });
  it("asks for the invitation link when this account never accepted one", async () => {
    await mount([], 403);
    expect(await screen.findByText(/Open the invitation link/)).toBeTruthy();
  });
  it("lets the person check again by hand", async () => {
    await mount([]);
    fireEvent.click(await screen.findByRole("button", { name: /Check my invitation/ }));
    expect((globalThis.fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBeGreaterThan(1);
  });
  it("a failed wallet shows the error with Retry and the debug line instead of 'getting ready' for ever", async () => {
    const retry = vi.fn();
    wal.state = wallet({ phase: "failed", address: null, port: null, error: "We could not prepare your wallet. Try again.", errorDetail: "unknown: Horizon answered 503 | step=fund", retry });
    await mount([{ orgId: "o1", chain: "stellar", stage: "needs_wallet" }]);
    expect((await screen.findAllByTestId("wallet-debug"))[0].textContent).toContain("Horizon answered 503");
    expect(screen.queryByText(/Your wallet is getting ready/)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Retry" })[0]);
    expect(retry).toHaveBeenCalled();
  });
  it("'Check my invitation' answers visibly: a toast and a 'last checked' line", async () => {
    await mount([{ orgId: "o1", chain: "stellar", stage: "waiting_for_admin" }]);
    await screen.findByText(/An admin now has to add you/);
    fireEvent.click(screen.getByRole("button", { name: /Check my invitation/ }));
    expect(await screen.findAllByTestId("checked-at")).not.toHaveLength(0);
    expect(toastSuccess).toHaveBeenCalledWith("Checked. Nothing new yet.");
  });
  it("never asks for a passkey: the invitation is checked as soon as the wallet is open", async () => {
    await mount([]);
    expect(screen.queryByTestId("passkey-step")).toBeNull();
    expect(screen.queryByText(/passkey/i)).toBeNull();
    expect((screen.getByRole("button", { name: /Check my invitation/ }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("goes to the organization of the invitation just accepted, never to an older organization that is also active", async () => {
    await mount([{ orgId: "old-org", chain: "stellar", stage: "active" }, { orgId: "new-org", chain: "stellar", stage: "active" }], 200, "new-org");
    await screen.findByText(/An admin invited/);
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/orgs/new-org"));
    expect(push).not.toHaveBeenCalledWith("/orgs/old-org");
    const body = JSON.parse(String((globalThis.fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0][1].body));
    expect(body).toEqual({ orgId: "new-org" });
  });
});
