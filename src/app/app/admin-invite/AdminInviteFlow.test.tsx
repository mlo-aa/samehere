// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const cavos = vi.hoisted(() => ({ state: {} as Record<string, unknown> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: toastSuccess, error: vi.fn() }) }));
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
    cavos.state = wallet({ phase: "failed", address: null, port: null, error: "We could not prepare your wallet. Try again.", errorDetail: "unknown: aes/gcm: invalid ghash tag", retry });
    await mount([{ orgId: "o1", chain: "stellar", stage: "needs_wallet" }]);
    expect((await screen.findAllByTestId("cavos-debug"))[0].textContent).toContain("invalid ghash tag");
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
  it("with passkeys on, the invitation cannot be completed before a passkey is added", async () => {
    vi.stubEnv("NEXT_PUBLIC_CAVOS_PASSKEY", "1");
    const enroll = vi.fn(async () => undefined);
    cavos.state = wallet({ passkeySupported: true, enrollPasskey: enroll });
    await mount([]);
    expect(await screen.findByTestId("passkey-step")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Check my invitation/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled(); // nothing is checked before the passkey
    fireEvent.click(screen.getByRole("button", { name: "Add passkey" }));
    expect(await screen.findByText("Passkey active")).toBeTruthy();
    expect(enroll).toHaveBeenCalledTimes(1);
    expect((screen.getByRole("button", { name: /Check my invitation/ }) as HTMLButtonElement).disabled).toBe(false);
    vi.unstubAllEnvs();
  });
  it("a device that cannot make a passkey is told so, not left waiting", async () => {
    vi.stubEnv("NEXT_PUBLIC_CAVOS_PASSKEY", "1");
    cavos.state = wallet({ passkeySupported: false });
    await mount([]);
    expect(await screen.findByText(/cannot create a passkey/)).toBeTruthy();
    vi.unstubAllEnvs();
  });
});
