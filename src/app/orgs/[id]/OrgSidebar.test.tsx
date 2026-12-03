// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/orgs/o1/expenses", useRouter: () => ({ refresh: () => undefined }) }));
const { default: OrgSidebar } = await import("./OrgSidebar");
const { I18nProvider } = await import("@/i18n/client");

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("OrgSidebar on phones", () => {
  it("scrolls the current tab into view and lists 'All organizations' first", () => {
    const spy = vi.fn();
    Element.prototype.scrollIntoView = spy as never;
    globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as never;
    render(<I18nProvider locale="en"><OrgSidebar orgId="o1" orgName="Orbit" isAdmin /></I18nProvider>);
    const current = document.querySelector('[aria-current="page"]');
    expect(current?.textContent).toBe("Requests");
    expect(spy).toHaveBeenCalledWith({ inline: "center", block: "nearest" });
    expect(spy.mock.instances[0]).toBe(current);
    const links = screen.getAllByRole("link").map((a) => a.textContent);
    expect(links[0]).toBe("All organizations");
  });

  it("shows the logo (or the initials) and gives admins a Community settings tab", () => {
    Element.prototype.scrollIntoView = vi.fn() as never;
    globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as never;
    const { unmount } = render(<I18nProvider locale="en"><OrgSidebar orgId="o1" orgName="Orbit Community" isAdmin logoUrl="https://x.test/l.png" /></I18nProvider>);
    expect(screen.getByTestId("org-logo").getAttribute("src")).toBe("https://x.test/l.png");
    expect(screen.getByRole("link", { name: "Community settings" }).getAttribute("href")).toBe("/orgs/o1/settings");
    unmount();
    render(<I18nProvider locale="en"><OrgSidebar orgId="o1" orgName="Orbit Community" isAdmin={false} /></I18nProvider>);
    expect(screen.getByTestId("org-initials").textContent).toBe("OC");
    expect(screen.queryByRole("link", { name: "Community settings" })).toBeNull();
  });
});
