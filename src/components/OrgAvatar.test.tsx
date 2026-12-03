// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import OrgAvatar from "./OrgAvatar";

afterEach(cleanup);

describe("OrgAvatar", () => {
  it("shows the logo when there is one (decorative: the name is written next to it)", () => {
    render(<OrgAvatar name="Orbit Community" src="https://x.test/logo.png" />);
    const img = screen.getByTestId("org-logo");
    expect(img.getAttribute("src")).toBe("https://x.test/logo.png");
    expect(img.getAttribute("alt")).toBe("");
    expect(screen.queryByTestId("org-initials")).toBeNull();
  });
  it("falls back to the initials on the brand color, hidden from screen readers", () => {
    render(<OrgAvatar name="Orbit Community" />);
    const box = screen.getByTestId("org-initials");
    expect(box.textContent).toBe("OC");
    expect(box.getAttribute("aria-hidden")).toBe("true");
    expect(box.getAttribute("style")).toContain("var(--color-ocean)");
  });
  it("treats an empty or null logo as no logo, and copes with odd names", () => {
    const { rerender } = render(<OrgAvatar name="samehere" src="" />);
    expect(screen.getByTestId("org-initials").textContent).toBe("S");
    rerender(<OrgAvatar name="   " src={null} />);
    expect(screen.getByTestId("org-initials").textContent).toBe("?");
  });
});
