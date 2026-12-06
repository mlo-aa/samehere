// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const cavos = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/components/PendingInviteNotice", () => ({ default: () => <p>needs link</p> }));
vi.mock("@/chain/stellar/cavos/CavosWallet", () => ({ useCavosWallet: () => cavos.state }));

const wallet = (over: Record<string, unknown> = {}) => ({ phase: "ready", address: "G" + "A".repeat(55), port: {}, step: null, error: null, retry: vi.fn(), logout: vi.fn(), passkeyReady: false, ...over });
const mount = async (statuses: unknown[] = [{ orgId: "o1", chain: "stellar", stage: "waiting_for_admin" }], status = 200) => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: status === 200, status, json: async () => ({ statuses }) })));
  const { default: Flow } = await import("./AdminInviteFlow");
  return render(<I18nProvider locale="en"><Flow email="ana@example.com" /></I18nProvider>);
};

beforeEach(() => { vi.resetModules(); cavos.state = wallet(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("AdminInviteFlow (Cavos)", () => {
  it("shows the wallet address and that an admin has to add the person", async () => {
    await mount();
    expect(await screen.findByText(/An admin now has to add you/)).toBeTruthy();
    expect(screen.getByText("G" + "A".repeat(55))).toBeTruthy();
  });
  it("says the wallet is getting ready while it opens, with no sign-in step", async () => {
    cavos.state = wallet({ phase: "preparing", address: null, step: "create" });
    await mount([{ orgId: "o1", chain: "stellar", stage: "needs_wallet" }]);
    expect(await screen.findAllByText(/Creating your wallet/)).not.toHaveLength(0);
    expect(screen.queryByText(/Create my wallet/)).toBeNull();
    expect(screen.queryByText(/Phantom|Pollar|Google/)).toBeNull();
  });
  it("asks for the email link when the session does not prove the mailbox", async () => {
    await mount([], 403);
    expect(await screen.findByText("needs link")).toBeTruthy();
  });
  it("lets the person check again by hand", async () => {
    await mount([]);
    fireEvent.click(await screen.findByRole("button", { name: /Check my invitation/ }));
    expect((globalThis.fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBeGreaterThan(1);
  });
});
