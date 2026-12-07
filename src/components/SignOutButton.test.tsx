// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
const logout = vi.hoisted(() => vi.fn());
vi.mock("@/chain/stellar/pollar/PollarWallet", () => ({ useWallet: () => ({ logout }) }));
const { default: SignOutButton } = await import("./SignOutButton");

afterEach(() => { cleanup(); localStorage.clear(); logout.mockClear(); });

describe("SignOutButton", () => {
  it("posts to the sign-out route and clears the wallet service's session from this browser", () => {
    localStorage.setItem("pollar:pub_testnet_k:session", "{}");
    localStorage.setItem("pollar:pub_testnet_k:dpopNonce", "n");
    localStorage.setItem("keep", "1");
    const { container } = render(<SignOutButton label="Sign out" className="btn" />);
    const form = container.querySelector("form")!;
    expect(form.getAttribute("action")).toBe("/auth/signout");
    expect(form.method).toBe("post");
    form.addEventListener("submit", (e) => e.preventDefault()); // jsdom cannot navigate
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(logout).toHaveBeenCalledOnce(); // Pollar's own logout
    expect(localStorage.getItem("pollar:pub_testnet_k:session")).toBeNull();
    expect(localStorage.getItem("pollar:pub_testnet_k:dpopNonce")).toBeNull();
    expect(localStorage.getItem("keep")).toBe("1");
  });
});
