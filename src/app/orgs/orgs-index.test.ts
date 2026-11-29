import { describe, expect, it, vi } from "vitest";

const redirect = vi.fn((to: string) => { throw new Error(`REDIRECT:${to}`); });
vi.mock("next/navigation", () => ({ redirect }));

describe("/orgs", () => {
  it("never 404s: it redirects to the dashboard", async () => {
    const { default: OrgsIndex } = await import("./page");
    expect(() => OrgsIndex()).toThrow("REDIRECT:/app");
  });
});
