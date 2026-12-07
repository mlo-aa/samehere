// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BridgeState } from "./CavosBridge";

// The dynamic Bridge is replaced by a stub that reports whatever state the test wants; every mount of it is counted.
const h = vi.hoisted(() => ({ mounts: 0, next: [] as Array<Partial<BridgeState>> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createSupabaseBrowser: () => ({ auth: {
  getSession: async () => ({ data: { session: { user: { id: "u1", email: "a@x.test" }, access_token: "t" } } }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
} }) }));
vi.mock("./config", () => ({ cavosConfigured: true, cavosDebugEnabled: () => false }));
vi.mock("next/dynamic", async () => {
  const React = await import("react");
  return { default: () => function Bridge({ onState }: { onState: (s: BridgeState) => void }) {
    React.useEffect(() => {
      h.mounts += 1;
      const s = h.next.shift() ?? {};
      onState({ phase: "failed", address: null, port: null, step: null, error: "We could not prepare your wallet. Try again.", retry: () => undefined, logout: () => undefined,
        errorCode: null, errorDetail: null, retryable: false, ...s } as BridgeState);
    }, [onState]);
    return null;
  } };
});
const { CavosWalletProvider, CONNECT_WATCHDOG_MS, PREP_WATCHDOG_MS, useCavosWallet } = await import("./CavosWallet");
const Probe = () => { const w = useCavosWallet(); return <p data-testid="phase">{w.phase}</p>; };
beforeEach(() => { h.mounts = 0; h.next = []; });
afterEach(cleanup);

describe("CavosWalletProvider", () => {
  it("restarts the Cavos provider ONCE when the first connect fails with a transient 'invalid ghash tag'", async () => {
    h.next = [{ retryable: true }, { phase: "ready", address: "G" + "A".repeat(55), error: null }];
    await act(async () => { render(<CavosWalletProvider><Probe /></CavosWalletProvider>); });
    expect(h.mounts).toBe(2);
    expect(screen.getByTestId("phase").textContent).toBe("ready");
  });
  it("does not loop: a second retryable failure is shown (with its Retry) instead of restarting again", async () => {
    h.next = [{ retryable: true }, { retryable: true }, { retryable: true }];
    await act(async () => { render(<CavosWalletProvider><Probe /></CavosWalletProvider>); });
    expect(h.mounts).toBe(2);
    expect(screen.getByTestId("phase").textContent).toBe("failed");
  });
  it("any other failure is shown at once, no restart", async () => {
    await act(async () => { render(<CavosWalletProvider><Probe /></CavosWalletProvider>); });
    expect(h.mounts).toBe(1);
    expect(screen.getByTestId("phase").textContent).toBe("failed");
  });
  it("a first connect that stays silent is started over twice, then shown as a failure with Retry", async () => {
    vi.useFakeTimers();
    try {
      const silent = { phase: "preparing" as const, step: "connect" as const, error: null };
      h.next = [silent, silent, silent, { phase: "ready", address: "G" + "A".repeat(55), error: null }];
      await act(async () => { render(<CavosWalletProvider><Probe /></CavosWalletProvider>); });
      expect(h.mounts).toBe(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(CONNECT_WATCHDOG_MS + 10); });
      expect(h.mounts).toBe(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(CONNECT_WATCHDOG_MS + 10); });
      expect(h.mounts).toBe(3);
      expect(screen.getByTestId("phase").textContent).toBe("preparing");
      await act(async () => { await vi.advanceTimersByTimeAsync(CONNECT_WATCHDOG_MS + 10); });
      expect(screen.getByTestId("phase").textContent).toBe("failed");
      expect(h.mounts).toBe(3);
    } finally { vi.useRealTimers(); }
  });
  it("never restarts the provider while a code is being checked (a restart forgets it and mails another code)", async () => {
    vi.useFakeTimers();
    try {
      h.next = [{ phase: "preparing", step: "connect", error: null, holdWatchdog: true }];
      await act(async () => { render(<CavosWalletProvider><Probe /></CavosWalletProvider>); });
      await act(async () => { await vi.advanceTimersByTimeAsync(CONNECT_WATCHDOG_MS * 4); });
      expect(h.mounts).toBe(1);
    } finally { vi.useRealTimers(); }
  });
  it("an address that never becomes ready (stuck after the vault answered) is also started over", async () => {
    vi.useFakeTimers();
    try {
      const stuck = { phase: "preparing" as const, step: "connect" as const, address: "G" + "A".repeat(55), error: null };
      h.next = [stuck, { phase: "ready", address: "G" + "A".repeat(55), error: null }];
      await act(async () => { render(<CavosWalletProvider><Probe /></CavosWalletProvider>); });
      await act(async () => { await vi.advanceTimersByTimeAsync(CONNECT_WATCHDOG_MS + 10); });
      expect(h.mounts).toBe(2); // still on "connect": same 20 s allowance as with no address
      expect(screen.getByTestId("phase").textContent).toBe("ready");
    } finally { vi.useRealTimers(); }
  });
  it("a later step (fund) gets the longer allowance before it is started over", async () => {
    vi.useFakeTimers();
    try {
      const slow = { phase: "preparing" as const, step: "fund" as const, address: "G" + "A".repeat(55), error: null };
      h.next = [slow, { phase: "ready", address: "G" + "A".repeat(55), error: null }];
      await act(async () => { render(<CavosWalletProvider><Probe /></CavosWalletProvider>); });
      await act(async () => { await vi.advanceTimersByTimeAsync(CONNECT_WATCHDOG_MS + 10); });
      expect(h.mounts).toBe(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(PREP_WATCHDOG_MS); });
      expect(h.mounts).toBe(2);
    } finally { vi.useRealTimers(); }
  });
  it("a wallet that opens in time is never restarted", async () => {
    vi.useFakeTimers();
    try {
      h.next = [{ phase: "ready", address: "G" + "A".repeat(55), error: null }];
      await act(async () => { render(<CavosWalletProvider><Probe /></CavosWalletProvider>); });
      await act(async () => { await vi.advanceTimersByTimeAsync(CONNECT_WATCHDOG_MS * 3); });
      expect(h.mounts).toBe(1);
      expect(screen.getByTestId("phase").textContent).toBe("ready");
    } finally { vi.useRealTimers(); }
  });
});
