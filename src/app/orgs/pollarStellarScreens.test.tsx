// @vitest-environment jsdom
// AdminsPanel and ExpenseActions on a Stellar org, for a Pollar session that cannot sign yet (for example Solana-only): both reuse the
// same shared states instead of a sign-in button that does nothing.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pollar = vi.hoisted(() => ({ state: {} as Record<string, unknown>, openLogin: vi.fn(), create: vi.fn(), retryConfig: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/chain/registry", () => ({ getChainSigner: () => ({}), getChainReader: () => ({ explorerUrl: (_k: string, v: string) => `https://stellar.expert/explorer/testnet/contract/${v}` }) }));
vi.mock("@/chain/solana/wallet", () => ({
  SolanaWalletProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ConnectWalletButton: () => <button type="button">Select Wallet</button>,
  useWalletPort: () => null,
}));
vi.mock("@/chain/solana/pollarWallet", () => ({
  PollarWalletProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  pollarConfigured: true,
  usePollarWallet: () => pollar.state,
}));

const treasury = { chain: "stellar", multisigRef: "C1", treasuryAddress: "C1", asset: { code: "USDC", id: "USDC:G", decimals: 7 }, threshold: 1, members: ["GADMIN"] } as never;
const base = () => ({
  configured: true, ready: true, signedIn: true, address: "SOLADDR", email: "ana@example.com", stellarAddress: null, stellarPort: null,
  stellarStatus: "missing", stellarReason: null, configError: false, retryConfig: pollar.retryConfig,
  openLogin: pollar.openLogin, logout: vi.fn(), createStellarWallet: pollar.create, port: null,
});
const team = { readiness: { ready: false }, chain: { members: 1, threshold: 1 }, declared: { threshold: 2, members: 3 }, walletService: "ok", invites: [{ id: "i1", email: "b@x.com", stage: "ready_to_add" }] };

const panel = async () => { const { default: C } = await import("./[id]/invite/AdminsPanel"); return render(<C orgId="o1" treasury={treasury} />); };
const expense = async () => {
  const { default: C } = await import("./[id]/expenses/[eid]/ExpenseActions");
  return render(<C orgId="o1" expenseId="e1" status="propuesto" isAdmin hasReceipt decimals={7} assetCode="USDC" treasury={treasury} chainRef="x" chain={null} chainMembers={["GADMIN"]} names={{}} paymentsOff={null} paid={null} />);
};

beforeEach(() => {
  vi.resetModules(); pollar.openLogin.mockReset(); pollar.create.mockReset(); pollar.retryConfig.mockReset(); pollar.state = base();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => team })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe.each([["AdminsPanel", panel, true], ["ExpenseActions", expense, false]] as const)("%s with a session that cannot sign on Stellar", (_n, mount, waitsForTeam) => {
  const ready = async () => { if (waitsForTeam) await waitFor(() => screen.getByText("Wallet ready. Add them to the shared account")); };
  it("signed in without a Stellar wallet: the button creates it (it does not reopen the login)", async () => {
    await mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: "Sign in with email instead" }));
    expect(pollar.create).toHaveBeenCalledTimes(1);
    expect(pollar.openLogin).not.toHaveBeenCalled();
  });
  it("signed out: the same button opens Pollar's sign-in", async () => {
    pollar.state = { ...base(), signedIn: false, address: null, stellarStatus: "signed_out" };
    await mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: "Sign in with email instead" }));
    expect(pollar.openLogin).toHaveBeenCalledTimes(1);
    expect(pollar.create).not.toHaveBeenCalled();
  });
  it("creating shows 'Creating your account…' with Pollar's reason", async () => {
    pollar.state = { ...base(), stellarStatus: "creating", stellarReason: "Your Stellar account is being prepared." };
    await mount(); await ready();
    expect(screen.getByText("Creating your account…")).toBeTruthy();
    expect(screen.getByText("Your Stellar account is being prepared.")).toBeTruthy();
  });
  it("failed and timeout show a short error with a retry that tries again", async () => {
    for (const [status, text] of [["failed", "We could not set up your Stellar account. Try again."], ["timeout", "Your account is taking longer than expected. Try again."]] as const) {
      cleanup(); vi.resetModules(); pollar.create.mockReset();
      pollar.state = { ...base(), stellarStatus: status };
      await mount(); await ready();
      expect(screen.getByRole("alert").textContent).toContain(text);
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(pollar.create).toHaveBeenCalledTimes(1);
    }
  });
  it("config error: a retry that calls retryConfig", async () => {
    pollar.state = { ...base(), signedIn: false, address: null, stellarStatus: "signed_out", configError: true };
    await mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(pollar.retryConfig).toHaveBeenCalledTimes(1);
  });
  it("Stellar not enabled: says so (without pointing to a screen that is not here)", async () => {
    pollar.state = { ...base(), stellarStatus: "unavailable" };
    await mount(); await ready();
    expect(screen.getByText("Stellar accounts are not available in this app yet.")).toBeTruthy();
  });
});
