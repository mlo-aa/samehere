// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";

const push = vi.fn();
const pollar = vi.hoisted(() => ({ state: {} as Record<string, unknown>, configured: true, openLogin: vi.fn(), createWallet: vi.fn(), retryConfig: vi.fn() }));
const phantomPort = vi.hoisted(() => ({ value: null as unknown }));
const signer = vi.hoisted(() => ({ createTreasury: vi.fn(async () => ({ multisigRef: "REF1" })) }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/ui/Toaster", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/walletProof.client", () => ({ proveWallet: vi.fn(async () => ({ proof: "p" })) }));
vi.mock("@/chain/registry", () => ({
  getChainReader: () => ({ validateAddress: (a: string) => a.length > 3 }),
  getChainSigner: () => signer,
}));
vi.mock("@/chain/stellar", () => ({ usdcTestnetAsset: () => ({ code: "USDC", id: "USDC:GISSUER", decimals: 7 }) }));
vi.mock("@/chain/solana/wallet", () => ({
  SolanaWalletProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  ConnectWalletButton: () => <button type="button">Select Wallet</button>,
  useWalletPort: () => phantomPort.value,
}));
vi.mock("@/chain/solana/pollarWallet", () => ({
  PollarWalletProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  get pollarConfigured() { return pollar.configured; },
  usePollarWallet: () => pollar.state,
}));

const load = async () => (await import("./NewOrgForm")).default;
const mount = async () => { const Form = await load(); return render(<I18nProvider locale="en"><Form defaultMint="MINT123" /></I18nProvider>); };
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const createBtn = () => screen.getByRole("button", { name: /Create community|Working|Retry/ }) as HTMLButtonElement;

beforeEach(() => {
  vi.resetModules(); push.mockReset(); pollar.openLogin.mockReset(); pollar.createWallet.mockReset(); pollar.retryConfig.mockReset(); signer.createTreasury.mockClear();
  pollar.configured = true;
  pollar.state = { ready: true, signedIn: false, stellarStatus: "signed_out", createStellarWallet: pollar.createWallet, stellarReason: null, configError: false, retryConfig: pollar.retryConfig, openLogin: pollar.openLogin, email: null, stellarPort: null, stellarAddress: null };
  phantomPort.value = null;
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ id: "org-1" }) })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("create community (Stellar by default)", () => {
  it("shows two steps in plain words and keeps the technical parts inside collapsed Advanced options", async () => {
    await mount();
    expect(screen.getByRole("heading", { name: "Activate the shared account" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue with Google or email" })).toBeTruthy();
    const advanced = screen.getByTestId("advanced") as HTMLDetailsElement;
    expect(advanced.open).toBe(false);
    // the technical vocabulary never appears outside the advanced box
    const outside = document.body.cloneNode(true) as HTMLElement;
    outside.querySelector("[data-testid=advanced]")?.remove();
    for (const word of [/mint/i, /issuer/i, /trustline/i, /XLM/, /faucet/i, /Circle/i, /Phantom/, /USDC/, /Wallets? de los administradores/i, /already have all three/i, /G[A-Z0-9]{20,}/]) expect(outside.textContent, String(word)).not.toMatch(word);
    expect(within(advanced, "Stellar testnet").getAttribute("aria-pressed")).toBe("true");
  });

  it("the button stays off until there is a name, your name and an active account; then it creates and goes to the org", async () => {
    const { rerender } = await mount();
    expect(createBtn().disabled).toBe(true);
    expect(screen.getByTestId("missing").textContent).toBe("Add a name for your community and your name.");
    type("Community name", "Orbit"); type("Your name", "Ana");
    expect(createBtn().disabled).toBe(true);
    expect(screen.getByTestId("missing").textContent).toBe("Activate the shared account to continue.");
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google or email" }));
    expect(pollar.openLogin).toHaveBeenCalledTimes(1);

    pollar.state = { ...pollar.state, email: "ana@example.com", stellarAddress: "GADDR", stellarPort: { address: "GADDR" } };
    const Form = await load();
    rerender(<I18nProvider locale="en"><Form defaultMint="" /></I18nProvider>);
    await waitFor(() => expect(screen.getByText("Account active: ana@example.com")).toBeTruthy());
    expect(document.body.textContent).not.toContain("GADDR");
    type("Community name", "Orbit"); type("Your name", "Ana");
    expect(createBtn().disabled).toBe(false);
    await act(async () => { fireEvent.click(createBtn()); });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/orgs/org-1"));
    const call = signer.createTreasury.mock.calls[0] as unknown as [{ members: string[]; threshold: number; declared: unknown }];
    expect(call[0].members).toEqual(["GADDR"]);
    expect(call[0].threshold).toBe(1);
    expect(call[0].declared).toEqual({ threshold: 2, members: 3 });
    const body = JSON.parse(((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as { body: string }).body);
    expect(body).toMatchObject({ name: "Orbit", displayName: "Ana", chain: "stellar", team: "later", wallet: "GADDR" });
  });

  it("Advanced options carry the Stellar funding hint, and a fee/trustline failure shows it in the error", async () => {
    pollar.state = { ...pollar.state, email: "a@b.co", stellarAddress: "GADDR", stellarPort: { address: "GADDR" } };
    signer.createTreasury.mockRejectedValueOnce(new Error("tx_insufficient_balance"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await mount();
    const hint = "A Stellar account needs test XLM for fees and a USDC trustline. Get both at faucet.circle.com.";
    expect(screen.getByTestId("advanced").contains(screen.getByTestId("stellar-hint"))).toBe(true);
    expect(screen.getByTestId("stellar-hint").textContent).toBe(hint);
    type("Community name", "Orbit"); type("Your name", "Ana");
    await act(async () => { fireEvent.click(createBtn()); });
    expect((await screen.findByRole("alert")).textContent).toBe(`We could not create it. The account may be short on funds. ${hint}`);
  });

  it("a failure shows one short human sentence and keeps what was typed", async () => {
    pollar.state = { ...pollar.state, email: "a@b.co", stellarAddress: "GADDR", stellarPort: { address: "GADDR" } };
    signer.createTreasury.mockRejectedValueOnce(new Error('Simulation failed: {"err":{"InstructionError":[0,"Custom"]}} at Object.send'));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await mount();
    type("Community name", "Orbit"); type("Your name", "Ana");
    await act(async () => { fireEvent.click(createBtn()); });
    expect((await screen.findByRole("alert")).textContent).toBe("We could not create it right now. Try again in a moment.");
    expect(screen.getByRole("alert").textContent).not.toContain("faucet"); // only funding failures get the hint
    expect((screen.getByLabelText("Community name") as HTMLInputElement).value).toBe("Orbit");
    expect(push).not.toHaveBeenCalled();
  });
});

describe("step 2 on Stellar never swallows a click", () => {
  const button = () => screen.getByRole("button", { name: /Continue with Google or email|Try again/ }) as HTMLButtonElement;
  const status = (patch: Record<string, unknown>) => { pollar.state = { ...pollar.state, ...patch }; };

  it("1) while Pollar is not ready the button is disabled and busy (a spinner), and clicking does nothing", async () => {
    status({ ready: false });
    await mount();
    expect(button().disabled).toBe(true);
    expect(button().getAttribute("aria-busy")).toBe("true");
    expect(button().querySelector("span[aria-hidden]")).toBeTruthy(); // the spinner
    fireEvent.click(button());
    expect(pollar.openLogin).not.toHaveBeenCalled();
    expect(pollar.createWallet).not.toHaveBeenCalled();
  });
  it("1b) once ready, a signed-out visitor gets Pollar's sign-in window", async () => {
    await mount();
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(pollar.openLogin).toHaveBeenCalledTimes(1);
    expect(pollar.createWallet).not.toHaveBeenCalled();
  });
  it("2) signed in with only a Solana wallet: the click creates the Stellar wallet (it does not reopen the login), then shows 'Creating your account…' and no button", async () => {
    status({ signedIn: true, stellarStatus: "missing" });
    const { rerender } = await mount();
    fireEvent.click(button());
    expect(pollar.createWallet).toHaveBeenCalledTimes(1);
    expect(pollar.openLogin).not.toHaveBeenCalled();
    status({ stellarStatus: "creating" });
    const Form = await load();
    rerender(<I18nProvider locale="en"><Form defaultMint="" /></I18nProvider>);
    expect(screen.getByRole("status").textContent).toContain("Creating your account…");
    expect(screen.queryByRole("button", { name: "Continue with Google or email" })).toBeNull();
    expect(createBtn().disabled).toBe(true); // no account yet
    status({ stellarStatus: "ready", email: "ana@example.com", stellarAddress: "GADDR", stellarPort: { address: "GADDR" } });
    rerender(<I18nProvider locale="en"><Form defaultMint="" /></I18nProvider>);
    await waitFor(() => expect(screen.getByText("Account active: ana@example.com")).toBeTruthy());
  });
  it("3) a failed setup shows a short error and a retry that tries again; Spanish too", async () => {
    status({ signedIn: true, stellarStatus: "failed" });
    await mount();
    expect(screen.getByRole("alert").textContent).toBe("We could not set up your Stellar account. Try again.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(pollar.createWallet).toHaveBeenCalledTimes(1);
    cleanup();
    const Form = await load();
    const { I18nProvider: Es } = await import("@/i18n/client"); // same module instance as the form (modules are reset per test)
    render(<Es locale="es"><Form defaultMint="" /></Es>);
    expect(screen.getByRole("alert").textContent).toBe("No pudimos preparar tu cuenta Stellar. Probá de nuevo.");
  });
  it("2b) 'Creating your account…' shows Pollar's reason, and after the timeout it offers a retry", async () => {
    status({ signedIn: true, stellarStatus: "creating", stellarReason: "Your Stellar account is being prepared." });
    const { rerender } = await mount();
    expect(screen.getByRole("status").textContent).toContain("Your Stellar account is being prepared.");
    status({ stellarStatus: "timeout" });
    const Form = await load();
    rerender(<I18nProvider locale="en"><Form defaultMint="" /></I18nProvider>);
    expect(screen.getByRole("alert").textContent).toContain("Your account is taking longer than expected. Try again.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(pollar.createWallet).toHaveBeenCalledTimes(1);
  });
  it("5) when Pollar's config failed to load, it shows a retry that calls retryConfig", async () => {
    status({ configError: true });
    await mount();
    expect(screen.getByRole("alert").textContent).toBe("We could not load the sign-in service. Try again.");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(pollar.retryConfig).toHaveBeenCalledTimes(1);
    expect(pollar.openLogin).not.toHaveBeenCalled();
  });
  it("3b) when the app has no Stellar enabled it says so and points to Solana, with no dead button", async () => {
    status({ signedIn: true, stellarStatus: "unavailable" });
    await mount();
    expect(screen.getByRole("alert").textContent).toBe("Stellar accounts are not available in this app yet. Choose Solana in Advanced options.");
    expect(screen.queryByRole("button", { name: /Continue with Google or email|Try again/ })).toBeNull();
    expect(createBtn().disabled).toBe(true);
  });
});

describe("create community (Solana still works, from Advanced options)", () => {
  it("switching the network shows Phantom and the mint only inside Advanced options, and creates on Solana", async () => {
    phantomPort.value = { address: "PHANTOMADDR" };
    await mount();
    const advanced = screen.getByTestId("advanced") as HTMLDetailsElement;
    fireEvent.click(within(advanced, "Solana devnet"));
    expect(screen.getByText("Account active")).toBeTruthy(); // Phantom is connected; no Google/email button for Solana
    expect(screen.queryByRole("button", { name: "Continue with Google or email" })).toBeNull();
    expect(advanced.contains(screen.getByRole("button", { name: "Select Wallet" }))).toBe(true);
    expect((screen.getByLabelText("USDC (devnet) mint") as HTMLInputElement).value).toBe("MINT123");
    type("Community name", "Orbit"); type("Your name", "Ana");
    expect(createBtn().disabled).toBe(false); // Phantom connected: name + wallet
    type("USDC (devnet) mint", "no"); // invalid mint blocks, and says why inside Advanced options
    expect(createBtn().disabled).toBe(true);
    expect(advanced.textContent).toContain("The USDC mint is not valid.");
    type("USDC (devnet) mint", "VALIDMINT");
    await act(async () => { fireEvent.click(createBtn()); });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/orgs/org-1"));
    const body = JSON.parse(((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as { body: string }).body);
    expect(body).toMatchObject({ chain: "solana", wallet: "PHANTOMADDR", asset: { code: "USDC", id: "VALIDMINT", decimals: 6 } });
  });

  it("on Solana with no wallet connected, step 2 points to Advanced options", async () => {
    await mount();
    fireEvent.click(within(screen.getByTestId("advanced"), "Solana devnet"));
    expect(screen.getByText("Connect your wallet in Advanced options.")).toBeTruthy();
    expect(createBtn().disabled).toBe(true);
  });

  it("without Pollar keys it starts on Solana with Advanced options open and Stellar disabled", async () => {
    pollar.configured = false;
    await mount();
    const advanced = screen.getByTestId("advanced") as HTMLDetailsElement;
    expect(advanced.open).toBe(true);
    expect((within(advanced, "Stellar testnet") as HTMLButtonElement).disabled).toBe(true);
    expect(within(advanced, "Solana devnet").getAttribute("aria-pressed")).toBe("true");
  });

  it("'I already have all three wallets' lives in Advanced options and asks for the other two addresses", async () => {
    await mount();
    const advanced = screen.getByTestId("advanced") as HTMLDetailsElement;
    fireEvent.click(within(advanced, "I already have all three wallets"));
    expect(screen.getByLabelText("Admin 2 wallet address")).toBeTruthy();
    expect(advanced.contains(screen.getByLabelText("Admin 3 wallet address"))).toBe(true);
  });
});

function within(root: HTMLElement, name: string) {
  return Array.from(root.querySelectorAll("button")).find((b) => b.textContent === name) as HTMLButtonElement;
}
